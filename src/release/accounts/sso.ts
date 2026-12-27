import type { Hono } from 'hono';
import { getCookie, setCookie } from 'hono/cookie';
import { randomToken, sha256Hex } from '../../lib/crypto.ts';
import { body, check, field, ip, lang, link, minute, origins, page, t, type Store } from '../core.ts';
import { capacity, assertion, federation, newChallenge } from '../restricted/federation.ts';
import { metadata, staffLink, staffTrust } from './enterprise.ts';
import { issue, linked, locked } from './sessions.ts';

const cookie = '__Host-uf-staff-sso';
const flags = { ...locked, sameSite: 'None' } as const;
const callback = () => origins.management + '/sso/acs';
const audience = (domain: string) => origins.management + '/sso/sp/' + domain;
const staffRealm = (domain: string) => ({ kind: 'staff' as const, callback: callback(), audience: audience(domain) });
type Attempt = {
  scope: string;
  network: string;
  domain: string;
  pin: string;
  relay: string;
  expires: number;
  challenge: string;
  client: ReturnType<typeof federation>;
  seq: number;
  locale: string;
};

export function sso(app: Hono, store: Store) {
  const pending = new Map<string, Attempt>();
  app.get('/sso/start', async (c) => {
    check(store.config.enterprise && !store.onHold(), 404);
    const tr = t(c),
      domain = c.req.query('domain');
    if (!domain)
      return c.html(
        page(
          c,
          'management',
          tr('Scale staff sign-in', 'Scale ekip girişi'),
          '<form method="get"><input type="hidden" name="confirm" value="1"><label>' +
            tr('Organization domain', 'Kuruluş alan adı') +
            '<input name="domain" required maxlength="238" autocomplete="off"></label><input type="hidden" name="lang" value="' +
            lang(c) +
            '"><button>' +
            tr('Continue', 'Devam et') +
            '</button></form>'
        )
      );
    store.limit('sso-start', ip(c), 30, minute);
    const trust = metadata(store, domain);
    check(trust, 403);
    // Keep the form navigation on this origin. Start the external redirect
    // from a link so form-action 'self' remains in force.
    if (c.req.query('confirm') === '1')
      return c.html(
        page(
          c,
          'management',
          tr('Confirm your organization', 'Kuruluşunuzu doğrulayın'),
          link(
            c,
            '/sso/start?domain=' + encodeURIComponent(domain),
            tr('Continue to ', 'Devam et · ') + new URL(trust.entry).host,
            true
          )
        )
      );
    const network = store.hash('sso-pending', ip(c));
    pending.delete(sha256Hex(getCookie(c, cookie) ?? ''));
    capacity(pending, domain, network, store.now);
    const relay = randomToken(),
      browser = randomToken(),
      challenge = newChallenge();
    const client = federation(trust, challenge, staffRealm(domain));
    const seq = store.db.get<{ seq: number }>('SELECT coalesce(max(seq),0) seq FROM events')!.seq;
    const expires = store.now + 5 * minute;
    const location = await client.getAuthorizeUrlAsync(relay, {});
    capacity(pending, domain, network, store.now);
    check(!store.onHold() && expires > store.now && metadata(store, domain)?.stamp === trust.stamp, 403);
    pending.set(sha256Hex(browser), {
      client,
      scope: domain,
      network,
      domain,
      challenge,
      relay,
      pin: trust.stamp,
      expires,
      seq,
      locale: lang(c),
    });
    setCookie(c, cookie, browser, { ...flags, maxAge: 300 });
    return c.redirect(location, 303);
  });
  app.post('/sso/acs', async (c) => {
    store.limit('sso-response', ip(c), 45, minute);
    const f = await body(c, 96 * 1024);
    const key = sha256Hex(getCookie(c, cookie) ?? '');
    const prior = pending.get(key);
    check(prior && prior.relay === field(f, 'RelayState') && prior.expires > store.now, 403);
    const trust = metadata(store, prior.domain);
    check(trust && trust.stamp === prior.pin && c.req.header('origin') === new URL(trust.entry).origin, 403);
    pending.delete(key);
    setCookie(c, cookie, '', { ...flags, maxAge: 0 });
    try {
      const result = await assertion(
        prior.client,
        trust,
        prior.challenge,
        field(f, 'SAMLResponse'),
        staffRealm(prior.domain)
      );
      check(result.role === 'staff' && result.subject, 403);
      const subject = store.hash('issuer-subject', result.subject);
      store.db.transaction(() => {
        const now = store.now;
        check(
          !store.onHold() &&
            prior.expires > now &&
            result.authenticated > now - 5 * minute &&
            metadata(store, prior.domain)?.stamp === prior.pin,
          403
        );
        const row = store.db.get<{ principal: string }>(
          "SELECT principal FROM account_link WHERE realm='management' AND issuer=? AND subject=? LIMIT 1",
          [trust.issuer, subject]
        );
        check(row, 403);
        const id = row.principal,
          authority = linked(store, id);
        check(
          authority?.realm === 'management' && authority.subject === subject && authority.issuer === trust.issuer,
          403
        );
        const scoped = staffLink(store, id, authority.revision);
        check(scoped?.domain === trust.domain && staffTrust(store, trust.domain, id)?.stamp === scoped.stamp, 403);
        check(
          !store.db.get(
            "SELECT 1 FROM events WHERE entity=? AND seq>? AND (action LIKE 'account_%' OR action IN ('sign_out','recovery_completed')) LIMIT 1",
            [id, prior.seq]
          ),
          403
        );
        const at = Math.min(now, result.authenticated);
        issue(c, store, id, null, at, at, authority.revision, result.expires);
        store.event(id, 'saml_login', id, 'account');
      });
    } catch {
      check(false, 403);
    }
    c.set('ufLoginLocale', prior.locale);
    // Intermediate same-origin navigation activates the Strict session cookie.
    return c.html(
      page(
        c,
        'management',
        prior.locale === 'tr' ? 'Giriş yapıldı' : 'Signed in',
        link(c, '/', prior.locale === 'tr' ? 'Devam et' : 'Continue', true)
      )
    );
  });
}
