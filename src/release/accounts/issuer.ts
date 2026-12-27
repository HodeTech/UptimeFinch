import { staffLink } from './enterprise.ts';
import * as oidc from 'openid-client';
import type { Hono } from 'hono';
import { getCookie, setCookie } from 'hono/cookie';
import { sha256Hex, randomToken } from '../../lib/crypto.ts';
import type { Plan } from '../../domain/plans.ts';
import { acceptOwner, pendingOwner } from '../admissions/entry.ts';
import { check, device, ip, lang, link, minute, origins, page, plan, t, type Store } from '../core.ts';
import { issue, linked, locked, principal } from './sessions.ts';
import { finishIssuerRecovery } from './recovery.ts';
import type { AccountIssuer, Realm } from './schema.ts';

interface Attempt {
  network: string;
  state: string;
  nonce: string;
  verifier: string;
  until: number;
  lang: 'en' | 'tr';
  plan: Plan | null;
  stamp: string;
  sequence: number;
}
function endpoint(raw?: string) {
  check(raw, 503);
  const url = new URL(raw);
  check(url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash, 503);
  return url.origin;
}
function configuration(store: Store, realm: Realm, trust: AccountIssuer) {
  const other = store.config.accounts?.[realm === 'admin' ? 'management' : 'admin'];
  check(
    !other ||
      (other.clientId !== trust.clientId &&
        other.secret !== trust.secret &&
        other.server.issuer !== trust.server.issuer),
    503
  );
  const issuer = endpoint(trust.server.issuer);
  for (const url of [trust.server.authorization_endpoint, trust.server.token_endpoint, trust.server.jwks_uri])
    check(endpoint(url) === issuer, 503);
  check(trust.clientId && trust.secret && typeof trust.transport === 'function' && /^\S+$/u.test(trust.assurance), 503);
  const client = new oidc.Configuration(
    trust.server,
    trust.clientId,
    { id_token_signed_response_alg: 'RS256' },
    oidc.ClientSecretBasic(trust.secret)
  );
  // Qualification transports are injected, never fall through to platform fetch.
  client[oidc.customFetch] = trust.transport;
  client.timeout = 5;
  oidc.enableNonRepudiationChecks(client);
  return client;
}

export function issuerRoutes(app: Hono, store: Store, realm: Realm) {
  const attempts = new Map<string, Attempt>();
  const binding = '__Host-uf-correlation';
  const callback = origins[realm] + '/identity/callback';
  const stamp = (trust: AccountIssuer) => store.hash('issuer-configuration', JSON.stringify(trust));
  app.get('/identity/start', async (c) => {
    const trust = store.config.accounts?.[realm];
    check(store.config.operations && trust, 404);
    check(!store.onHold(), 503);
    const client = configuration(store, realm, trust);
    store.limit('account-login-' + realm, ip(c), 30);
    const query = c.req.queries('plan');
    check(!query || (realm === 'management' && query.length === 1), 400);
    const intent = query ? plan(query[0]!) : null;
    const token = randomToken();
    const attempt: Attempt = {
      network: store.hash('oidc-pending', ip(c)),
      nonce: oidc.randomNonce(),
      state: oidc.randomState(),
      verifier: oidc.randomPKCECodeVerifier(),
      until: store.now + 5 * minute,
      lang: lang(c),
      plan: intent,
      stamp: stamp(trust),
      sequence: store.db.get<{ seq: number }>('SELECT coalesce(max(seq),0) seq FROM events')!.seq,
    };
    const destination = oidc.buildAuthorizationUrl(client, {
      response_type: 'code',
      redirect_uri: callback,
      scope: 'openid email',
      state: attempt.state,
      nonce: attempt.nonce,
      code_challenge: await oidc.calculatePKCECodeChallenge(attempt.verifier),
      code_challenge_method: 'S256',
      acr_values: trust.assurance,
      max_age: '300',
      ui_locales: attempt.lang,
    });
    check(!store.onHold() && trust === store.config.accounts?.[realm] && stamp(trust) === attempt.stamp, 503);
    attempts.delete(sha256Hex(getCookie(c, binding) ?? ''));
    let sameNetwork = 0;
    for (const [key, row] of attempts) {
      if (row.until <= store.now) attempts.delete(key);
      else if (row.network === attempt.network) sameNetwork++;
    }
    check(sameNetwork < 12 && attempts.size < 512, 429);
    attempts.set(sha256Hex(token), attempt);
    setCookie(c, binding, token, { ...locked, sameSite: 'Lax', maxAge: 300 });
    return c.redirect(destination.toString(), 303);
  });
  app.get('/identity/callback', async (c) => {
    check(!store.onHold(), 503);
    const key = sha256Hex(getCookie(c, binding) ?? '');
    const attempt = attempts.get(key);
    attempts.delete(key);
    setCookie(c, binding, '', { ...locked, sameSite: 'Lax', maxAge: 0 });
    const language = attempt?.lang ?? 'en';
    try {
      const trust = store.config.accounts?.[realm];
      check(store.config.operations && trust && attempt && attempt.until > store.now && attempt.stamp === stamp(trust));
      const url = new URL(callback);
      url.search = new URL(c.req.url).search;
      check(url.search.length <= 4096);
      const tokens = await oidc.authorizationCodeGrant(configuration(store, realm, trust), url, {
        expectedNonce: attempt.nonce,
        expectedState: attempt.state,
        pkceCodeVerifier: attempt.verifier,
        maxAge: 300,
        idTokenExpected: true,
      });
      const claims = tokens.claims();
      const now = store.now;
      check(
        attempt.until > now &&
          store.config.accounts?.[realm] === trust &&
          stamp(trust) === attempt.stamp &&
          claims?.email_verified === true &&
          claims.acr === trust.assurance &&
          typeof claims.auth_time === 'number' &&
          claims.auth_time * 1000 > now - 5 * minute &&
          claims.auth_time * 1000 <= now + 5000
      );
      const subject = store.hash('issuer-subject', claims.sub);
      const destination = store.db.transaction(() => {
        check(!store.onHold(), 503);
        const row = store.db.get<{ principal: string }>(
          'SELECT principal FROM account_link WHERE realm=? AND issuer=? AND subject=? LIMIT 1',
          [realm, claims.iss, subject]
        );
        check(row);
        const p = principal(store, row.principal);
        const authority = linked(store, row.principal);
        check(
          p &&
            p.portal === realm &&
            authority &&
            !staffLink(store, p.id, authority.revision) &&
            authority.subject === subject &&
            authority.issuer === claims.iss &&
            !store.db.get(
              "SELECT 1 FROM events WHERE entity=? AND seq>? AND (action LIKE 'account_%' OR action IN ('sign_out','recovery_completed')) LIMIT 1",
              [p.id, attempt.sequence]
            )
        );
        const staff = store.person(p.email);
        if (realm === 'admin') {
          check(staff?.certificate && device(c, staff), 403);
          if (p.status === 'recovery') finishIssuerRecovery(store, p);
        }
        const application = realm === 'management' && (attempt.plan || pendingOwner(store, p.email));
        if (application) acceptOwner(store, p.id, p.email, attempt.plan, language);
        issue(c, store, p.id, attempt.plan, Math.min(now, claims.auth_time! * 1000), now, authority.revision);
        store.event(p.id, 'issuer_login', p.id, 'account');
        return application ? '/applications' : '/';
      });
      // A same-origin navigation sends the Strict cookie after the external redirect.
      return c.redirect('/identity/complete?lang=' + language + (destination === '/' ? '' : '&resume=1'), 303);
    } catch {
      return c.redirect('/identity/retry?lang=' + language + (attempt?.plan ? '&plan=' + attempt.plan : ''), 303);
    }
  });
  for (const ok of [true, false])
    app.get(ok ? '/identity/complete' : '/identity/retry', (c) => {
      const tr = t(c);
      const offer = c.req.query('plan');
      const retry = '/identity/start' + (offer ? '?plan=' + plan(offer) : '');
      const next = realm === 'management' && c.req.query('resume') === '1' ? '/applications' : '/';
      return c.html(
        page(
          c,
          realm,
          ok ? tr('Signed in', 'Giriş yapıldı') : tr('Sign-in paused', 'Giriş tamamlanamadı'),
          link(c, ok ? next : retry, ok ? tr('Continue', 'Devam edin') : tr('Try again', 'Tekrar deneyin'), true)
        ),
        ok ? 200 : 401
      );
    });
}
