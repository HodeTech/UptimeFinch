import { AppError } from '../../lib/errors.ts';
import { Hono, type Context } from 'hono';
import { getCookie, setCookie } from 'hono/cookie';
import { randomToken, safeEqualText, sha256Hex } from '../../lib/crypto.ts';
import { escapeHtml as esc } from '../../web/html.ts';
import { body, button, check, field, form, hidden, ip, lang, link, minute, t, url, type Store } from '../core.ts';
import { approvalWindow, binding, hold, member, reviewAuthority, subjectKey, type Download } from './policy.ts';
import { available, readContent, withdraw } from './storage.ts';
import { capacity, assertion, federation, newChallenge, origin } from './federation.ts';

const cookie = '__Host-uf-private';
const start = '__Host-uf-federation';
const flags = { secure: true, httpOnly: true, path: '/', sameSite: 'Strict' } as const;
interface Session {
  digest: string;
  member: string;
  generation: number;
  started: number;
  lastSeen: number;
  expires: number;
  csrf: string;
}
interface Pending {
  binding: string;
  challenge: string;
  expires: number;
}
function access(c: Context, store: Store, f?: URLSearchParams) {
  const digest = sha256Hex(getCookie(c, cookie) ?? '');
  const s = store.db.get<Session>('SELECT * FROM restricted_session WHERE digest=?', [digest]);
  check(s && s.lastSeen <= store.now && s.lastSeen + 15 * minute > store.now && s.expires > store.now, 403);
  available(store, 'session', digest);
  if (f) check(c.req.header('origin') === origin && safeEqualText(field(f, 'csrf'), s.csrf), 403);
  const b = binding(store, c.req.param('id')!);
  const g = member(store, b, s.member);
  check(s.generation === g.generation, 403);
  store.db.run('UPDATE restricted_session SET lastSeen=? WHERE digest=?', [store.now, digest]);
  return { b, g, s };
}
const css =
    'body{margin:0 auto;max-width:45rem;padding:clamp(1rem,5vw,3rem);font:1.1rem/1.6 system-ui;color:#211c29;overflow-wrap:anywhere;background:#ded4f6}main{padding:clamp(1rem,4vw,2.5rem);background:#fffef6;box-shadow:5px 5px;border:2px solid}h1{line-height:1.2;letter-spacing:-.04em}a{color:#422c65}button{margin-top:1rem;padding:.65rem 1rem;background:#211c29;color:white;border-radius:2rem;border:0;font:inherit}a:focus-visible,button:focus-visible{outline:3px solid #965300;outline-offset:4px}';
function screen(c: Context, content: string) {
  c.header(
    'content-security-policy',
    "default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; style-src 'self'"
  );
  const langCode = lang(c);
  return c.html(
    '<!doctype html><html lang="' +
      langCode +
      '"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>UptimeFinch</title><link rel="stylesheet" href="/restricted.css"></head><body><main>' +
      content +
      '</main></body></html>'
  );
}
function denied(c: Context) {
  c.header('cache-control', 'private, no-store');
  return c.text(
    t(c)('Access unavailable. Contact your administrator.', 'Erişim sağlanamadı. Yöneticinize başvurun.'),
    403
  );
}
export function restrictedReader(store: Store) {
  const app = new Hono();
  const pending = new Map<
    string,
    { scope: string; network: string; browser: string; saml: ReturnType<typeof federation>; roster: number; expires: number }
  >();
  app.onError((error, c) => {
    if (error instanceof AppError && (error.status === 429 || error.status === 503)) {
      c.header('Retry-After', String(error.retryAfterSeconds ?? 60));
      return c.text(t(c)('Please try again later.', 'Lütfen daha sonra tekrar deneyin.'), error.status);
    }
    return denied(c);
  });
  app.notFound(denied);
  app.use('*', async (c, next) => {
    c.header('cache-control', 'private, no-store');
    c.header(
      'content-security-policy',
      "default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"
    );
    c.header('x-robots-tag', 'noindex, nofollow, noarchive');
    c.header('referrer-policy', 'no-referrer');
    c.header('x-content-type-options', 'nosniff');
    c.header('Cross-Origin-Opener-Policy', 'same-origin');
    c.header('Cross-Origin-Resource-Policy', 'same-origin');
    c.header('X-Frame-Options', 'DENY');
    check(store.config.operations === true && !store.onHold() && new URL(c.req.url).origin === origin, 403);
    await next();
  });
  app.get('/restricted.css', (c) => c.body(css, 200, { 'Content-Type': 'text/css; charset=utf-8' }));
  app.get('/signin/:id', async (c) => {
    store.limit('private-signin', ip(c), 30, minute);
    const now = store.now;
    const prior = sha256Hex(getCookie(c, start) ?? '');
    for (const [key, row] of pending)
      if (row.browser === prior) {
        pending.delete(key);
        store.db.run('DELETE FROM restricted_request WHERE relay=?', [key]);
      }
    const network = store.hash('private-pending', ip(c));
    capacity(pending, c.req.param('id'), network, now);
    store.db.run('DELETE FROM restricted_request WHERE expires<=?', [now]);
    store.db.run('DELETE FROM restricted_session WHERE expires<=? OR lastSeen<=?', [now, now - 15 * minute]);
    const b = binding(store, c.req.param('id'));
    const relay = randomToken(),
      browser = randomToken(),
      challenge = newChallenge();
    const saml = federation(b, challenge);
    const location = await saml.getAuthorizeUrlAsync(relay, {});
    check(binding(store, b.id).roster === b.roster, 403);
    capacity(pending, b.id, network, store.now);
    check(store.now < now + approvalWindow, 403);
    const key = sha256Hex(relay);
    store.db.run('INSERT INTO restricted_request VALUES(?,?,?,?,?)', [
      key,
      b.id,
      challenge,
      sha256Hex(browser),
      now + approvalWindow,
    ]);
    pending.set(key, {
      scope: b.id,
      network,
      browser: sha256Hex(browser),
      saml,
      roster: b.roster,
      expires: now + approvalWindow,
    });
    setCookie(c, start, browser, { ...flags, sameSite: 'None', maxAge: 300 });
    return c.redirect(location, 303);
  });
  app.post('/saml/acs', async (c) => {
    store.limit('private-response', ip(c), 45, minute);
    const f = await body(c, 96 * 1024);
    const key = sha256Hex(field(f, 'RelayState'));
    const prior = pending.get(key);
    check(prior, 403);
    const request = store.db.get<Pending>(
      'DELETE FROM restricted_request WHERE relay=? AND browser=? AND expires>? RETURNING *',
      [key, sha256Hex(getCookie(c, start) ?? ''), store.now]
    );
    check(request, 403);
    pending.delete(key);
    setCookie(c, start, '', { ...flags, sameSite: 'None', maxAge: 0 });
    const b = binding(store, request.binding);
    check(c.req.header('origin') === new URL(b.entry).origin, 403);
    const identity = await assertion(prior.saml, b, request.challenge, field(f, 'SAMLResponse'));
    const token = randomToken();
    store.db.transaction(() => {
      const current = binding(store, b.id);
      check(current.digest === b.digest && current.roster === prior.roster && request.expires > store.now, 403);
      const row = store.db.get<{ id: string }>(
        'SELECT id FROM restricted_grant WHERE binding=? AND subject=? AND revoked IS NULL',
        [b.id, subjectKey(store, b, identity.subject)]
      );
      check(row, 403);
      const g = member(store, b, row.id);
      check(identity.role === g.role && identity.expires > store.now, 403);
      const started = Math.min(store.now, identity.authenticated);
      check(started + approvalWindow > store.now, 403);
      store.db.run('DELETE FROM restricted_session WHERE member=?', [g.id]);
      store.db.run('INSERT INTO restricted_session VALUES(?,?,?,?,?,?,?)', [
        sha256Hex(token),
        g.id,
        g.generation,
        started,
        store.now,
        Math.min(g.expires, identity.expires, started + 480 * minute),
        randomToken(),
      ]);
      store.event(g.id, 'restricted-signin', b.id, 'restricted', 'restricted');
    });
    setCookie(c, cookie, token, { ...flags, maxAge: 8 * 3600 });
    // A same-origin landing link establishes the strict cookie after a cross-site POST.
    return screen(c, link(c, '/page/' + b.id, t(c)('Continue', 'Devam et')));
  });
  app.get('/page/:id', (c) => {
    const { b, g, s } = access(c, store);
    const tr = t(c);
    const action = (path: string, label: string) => form(c, path, hidden('csrf', s.csrf) + button(label));
    let content = '';
    if (g.role === 'viewer') {
      const data = readContent(store, b);
      content =
        '<h1>' +
        esc(data.title) +
        '</h1><p>' +
        esc(data.report).replaceAll('\n', '<br>') +
        '</p>' +
        link(c, '/attachment/' + b.id, tr('Download attachment', 'Eki indir'));
      const downloads = store.db.all<Download>(
        'SELECT * FROM restricted_export WHERE member=? AND used IS NULL AND reviewer IS NOT NULL AND expires>? LIMIT 10',
        [g.id, store.now]
      );
      for (const e of downloads)
        content += action('/export/' + b.id + '/' + e.id, tr('Download once', 'Bir kez indir'));
    } else
      content =
        '<h1>' +
        tr('Emergency controls', 'Acil durum kontrolleri') +
        '</h1>' +
        action('/hold/' + b.id, tr('Withdraw page and all grants', 'Sayfayı ve tüm izinleri geri çek'));
    const switchLanguage = '<a href="?lang=' + tr('tr', 'en') + '">' + tr('Türkçe', 'English') + '</a>';
    // Native form POSTs need the page origin. Keep referrers confined to this reader.
    c.header('referrer-policy', 'same-origin');
    return screen(c, switchLanguage + content + action('/logout/' + b.id, tr('Sign out', 'Oturumu kapat')));
  });
  app.get('/attachment/:id', (c) => {
    const { b, g } = access(c, store);
    check(g.role === 'viewer', 403);
    c.header('Content-Disposition', 'attachment; filename="attachment.txt"');
    return c.text(readContent(store, b).attachment);
  });
  app.post('/export/:id/:download', async (c) => {
    const f = await body(c, 1024);
    const data = store.db.transaction(() => {
      const { b, g, s } = access(c, store, f);
      const e = store.db.get<Download>('SELECT * FROM restricted_export WHERE id=? AND member=?', [
        c.req.param('download'),
        g.id,
      ]);
      check(e?.reviewer && s.started + approvalWindow > store.now, 403);
      reviewAuthority(store, e, b, g);
      const data = readContent(store, b);
      withdraw(store, 'export', e.id);
      check(
        store.db.run('UPDATE restricted_export SET used=? WHERE id=? AND used IS NULL', [store.now, e.id]).changes,
        409
      );
      store.event(g.id, 'restricted-export', e.id, 'restricted', 'download');
      return data;
    });
    c.header('Content-Disposition', 'attachment; filename="report.json"');
    return c.json(data);
  });
  app.post('/hold/:id', async (c) => {
    const { b, g, s } = access(c, store, await body(c, 1024));
    check(g.role === 'custodian' && s.started + approvalWindow > store.now, 403);
    store.db.transaction(() => {
      hold(store, b.id);
      store.event(g.id, 'restricted-hold', b.id, 'restricted', 'restricted', 'held');
    });
    setCookie(c, cookie, '', { ...flags, maxAge: 0 });
    return c.redirect(url(c, '/withdrawn'), 303);
  });
  app.post('/logout/:id', async (c) => {
    const { s, g, b } = access(c, store, await body(c, 1024));
    withdraw(store, 'session', s.digest);
    store.db.run('DELETE FROM restricted_session WHERE digest=?', [s.digest]);
    store.event(g.id, 'restricted-logout', b.id, 'restricted', 'restricted');
    setCookie(c, cookie, '', { ...flags, maxAge: 0 });
    return c.redirect(url(c, '/signed-out'), 303);
  });
  app.get('/withdrawn', (c) => screen(c, '<h1>' + t(c)('Page withdrawn', 'Sayfa geri çekildi') + '</h1>'));
  app.get('/signed-out', (c) => screen(c, '<h1>' + t(c)('Signed out', 'Oturum kapatıldı') + '</h1>'));
  return app;
}
