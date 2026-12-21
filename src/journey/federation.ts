import * as oidc from 'openid-client';
import type { Context, Hono } from 'hono';
import { getCookie, setCookie } from 'hono/cookie';
import { sha256Hex } from '../lib/crypto.ts';
import { ensure, plan, type Profile } from './identity.ts';
import { view } from './view.ts';

type Portal = 'workforce' | 'customer';
interface Link {
  subject: string;
  account: string;
  expires: number;
}
export interface Trust {
  portal: Portal;
  origin: string;
  clientId: string;
  server: oidc.ServerMetadata;
  secret: string;
  // Exact issuer-specific assurance profile, qualified by the identity owner.
  assurance: string;
  links: readonly Link[];
}
interface Attempt {
  expires: number;
  state: string;
  verifier: string;
  nonce: string;
  lang: 'en' | 'tr';
  offer?: Profile['plan'];
}
type Issue = (id: string, ageMs: number, offer?: Profile['plan']) => string;
const lifetime = 300;
const credentials = { httpOnly: true, secure: true, path: '/' } as const;
const checked = (raw: string | undefined) => {
  ensure(raw);
  const url = new URL(raw);
  ensure(url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash);
  return url;
};

// Pinned server metadata only. No discovery or issuer choice from a browser request.
// One process per portal is intentional for this reversible migration candidate.
// A restart discards outstanding attempts and browser grants.
export class PortalLogin {
  readonly #client: oidc.Configuration;
  readonly #links = new Map<string, Link>();
  readonly #attempts = new Map<string, Attempt>();
  readonly #sessions = new Map<string, { subject: string; expires: number; local: string }>();
  readonly #redirect: string;
  readonly #assurance: string;
  readonly #portal: Portal;
  readonly #origin: string;
  constructor(trust: Trust, transport?: oidc.CustomFetch) {
    this.#origin = checked(trust.origin).origin;
    this.#portal = trust.portal;
    this.#redirect = this.#origin + '/identity/callback';
    const issuer = checked(trust.server.issuer);
    ensure(
      trust.origin === this.#origin &&
        trust.secret &&
        trust.clientId &&
        trust.assurance.trim() &&
        !/\s/u.test(trust.assurance)
    );
    for (const endpoint of [trust.server.authorization_endpoint, trust.server.token_endpoint, trust.server.jwks_uri]) {
      ensure(checked(endpoint).origin === issuer.origin);
    }
    const accounts = new Set<string>();
    for (const link of trust.links) {
      ensure(
        link.account &&
          link.subject &&
          Number.isSafeInteger(link.expires) &&
          !accounts.has(link.account) &&
          !this.#links.has(link.subject)
      );
      accounts.add(link.account);
      this.#links.set(link.subject, { ...link });
    }
    this.#assurance = trust.assurance;
    this.#client = new oidc.Configuration(
      trust.server,
      trust.clientId,
      { id_token_signed_response_alg: 'RS256' },
      oidc.ClientSecretBasic(trust.secret)
    );
    this.#client.timeout = 5;
    if (transport) this.#client[oidc.customFetch] = transport;
    oidc.enableNonRepudiationChecks(this.#client);
  }
  revoke(subject: string) {
    this.#links.delete(subject);
    for (const [key, s] of this.#sessions) if (s.subject === subject) this.#sessions.delete(key);
  }
  forget(token: string) {
    this.#sessions.delete(sha256Hex(token));
  }
  resolve(token: string) {
    const key = sha256Hex(token);
    const grant = this.#sessions.get(key);
    ensure(grant && grant.expires > Date.now() && this.#links.has(grant.subject), 401);
    return grant.local;
  }
  #prune() {
    const now = Date.now();
    for (const table of [this.#attempts, this.#sessions]) {
      for (const [id, row] of table) if (row.expires <= now) table.delete(id);
    }
    ensure(this.#attempts.size < 512 && this.#sessions.size < 4096, 429);
  }
  async #start(c: Context, cookie: string) {
    const key = oidc.randomState();
    const query = new URL(c.req.url).searchParams;
    const p = query.get('plan') ?? '';
    ensure(query.getAll('lang').length <= 1 && (!query.has('lang') || query.get('lang') === view(c).lang));
    ensure(query.getAll('plan').length <= 1 && (!query.has('plan') || plan(p)));
    this.#attempts.delete(sha256Hex(getCookie(c, cookie) ?? ''));
    this.#prune();
    const attempt: Attempt = {
      state: oidc.randomState(),
      nonce: oidc.randomNonce(),
      verifier: oidc.randomPKCECodeVerifier(),
      expires: Date.now() + lifetime * 1000,
      lang: view(c).lang,
      offer: this.#portal === 'customer' && plan(p) ? p : undefined,
    };
    const challenge = await oidc.calculatePKCECodeChallenge(attempt.verifier);
    const destination = oidc.buildAuthorizationUrl(this.#client, {
      response_type: 'code',
      redirect_uri: this.#redirect,
      scope: 'openid email',
      state: attempt.state,
      nonce: attempt.nonce,
      code_challenge: challenge,
      code_challenge_method: 'S256',
      max_age: String(lifetime),
      ui_locales: attempt.lang,
      acr_values: this.#assurance,
    });
    ensure(this.#attempts.size < 512, 429);
    this.#attempts.set(sha256Hex(key), attempt);
    setCookie(c, cookie, key, { ...credentials, sameSite: 'Lax', maxAge: lifetime });
    return c.redirect(destination.toString(), 303);
  }
  async #finish(c: Context, cookie: string, issue: Issue) {
    const attemptKey = sha256Hex(getCookie(c, cookie) ?? '');
    const attempt = this.#attempts.get(attemptKey);
    this.#attempts.delete(attemptKey);
    setCookie(c, cookie, '', { ...credentials, sameSite: 'Lax', maxAge: 0 });
    const lang = attempt?.lang ?? 'en';
    try {
      const url = new URL(c.req.url);
      ensure(attempt && attempt.expires > Date.now() && url.search.length <= 4096);
      const callback = new URL(this.#redirect);
      callback.search = url.search;
      const result = await oidc.authorizationCodeGrant(this.#client, callback, {
        pkceCodeVerifier: attempt.verifier,
        expectedNonce: attempt.nonce,
        expectedState: attempt.state,
        maxAge: lifetime,
        idTokenExpected: true,
      });
      const claims = result.claims();
      const now = Date.now();
      ensure(claims?.email_verified === true && claims.acr === this.#assurance && attempt.expires > now);
      ensure(
        typeof claims.auth_time === 'number' &&
          claims.auth_time <= Math.floor(now / 1000) + 5 &&
          claims.auth_time * 1000 > now - lifetime * 1000
      );
      const link = this.#links.get(claims.sub);
      ensure(link && link.expires > now && this.#sessions.size < 4096);
      const token = oidc.randomState();
      const local = issue(link.account, Math.max(0, now - claims.auth_time * 1000), attempt.offer);
      this.#sessions.set(sha256Hex(token), {
        local,
        subject: link.subject,
        expires: Math.min(link.expires, now + 1800000),
      });
      return { lang, token };
    } catch {
      // Never render or log authorization parameters, provider errors or identity data.
      return { lang, token: null, offer: attempt?.offer };
    }
  }
  mount(app: Hono, portal: Portal, origin: string, name: string, issue: Issue) {
    ensure(portal === this.#portal && origin === this.#origin && name.startsWith('__Host-'));
    const staff = portal === 'workforce';
    const login = staff ? '/staff/login' : '/signin';
    const destination = staff ? '/staff' : '/resume';
    const cookie = name + '-login';
    app.get(login, (c) => this.#start(c, cookie));
    app.get('/identity/signed-out', (c) => {
      const { page, t, link } = view(c, '', staff);
      return c.html(
        page(
          t('Signed out of UptimeFinch', 'UptimeFinch oturumu kapatıldı'),
          '<p>' +
            t(
              'Your organization may still have an active session. On a shared device, sign out there too.',
              'Kuruluşunuzdaki oturumunuz açık olabilir. Ortak bir cihaz kullanıyorsanız oradan da çıkış yapın.'
            ) +
            '</p>' +
            link(login, t('Sign in again', 'Yeniden giriş yap'), true),
          true
        )
      );
    });
    app.get('/identity/callback', async (c) => {
      const { lang, token, offer } = await this.#finish(c, cookie, issue);
      if (token) setCookie(c, name, token, { ...credentials, sameSite: 'Strict', maxAge: 1800 });
      return c.redirect(
        '/identity/' + (token ? 'complete' : 'retry') + '?lang=' + lang + (offer ? '&plan=' + offer : ''),
        303
      );
    });
    // A same-site navigation sends the Strict session cookie after the external redirect.
    for (const done of [false, true]) {
      app.get(done ? '/identity/complete' : '/identity/retry', (c) => {
        const { page, t, link } = view(c, '', staff);
        const p = c.req.query('plan') ?? '';
        const retry = !staff && plan(p) ? login + '?plan=' + p : login;
        return c.html(
          page(
            done ? t('Continue to the portal', 'Panele devam edin') : t('Sign-in paused', 'Giriş tamamlanamadı'),
            done
              ? link(destination, t('Continue', 'Devam et'), true)
              : '<p>' +
                  t(
                    'Retry with your linked account. If this continues, contact support.',
                    'Bağlı hesabınızla tekrar deneyin. Sorun sürerse destek ekibine başvurun.'
                  ) +
                  '</p>' +
                  link(retry, t('Try again', 'Tekrar dene'), true),
            true
          ),
          done ? 200 : 401
        );
      });
    }
    // No local password, invitation, recovery or factor enrollment fallback in this mode.
    const blocked = staff
      ? ['/staff/login', '/staff/verify', '/staff/enroll', '/staff/recover', '/staff/rotate', '/staff/custody/claim']
      : ['/signup', '/signin', '/prove'];
    for (const path of blocked) app.all(path, (c) => c.notFound());
  }
}
