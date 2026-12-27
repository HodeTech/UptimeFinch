import { Hono, type Context } from 'hono';
import { getCookie, setCookie } from 'hono/cookie';
import { randomToken, sha256Hex, hmacSha256Hex, safeEqualText } from '../../lib/crypto.ts';
import { AppError } from '../../lib/errors.ts';
import { parseStrictJson } from '../../lib/strict-json.ts';
import { readText } from '../../web/http.ts';
import { body, check, field, hidden, ip, minute, type Store } from '../core.ts';
import { languages, locales, type Language } from '../public.ts';
import {
  choices,
  change,
  confirm,
  envelopeAddress,
  managed,
  networkLimit,
  origin,
  activePage,
  pageInfo,
  pending,
  requestProof,
  resolve,
  checkConfirmation,
  type Choices,
  type PageInfo,
} from './consent.ts';
import { applyRemoval, available, Journal, proof, reconcile } from './journal.ts';
import { feedback, type Feedback } from './ledger.ts';
import { brandStyle, copy, fields, screen, style, summary } from './views.ts';
import { effect, oneClickOutcome } from '../telemetry.ts';
import { replacement } from './languages.ts';
export { origin };
type Action = 'confirm' | 'preferences' | 'unsubscribe' | 'deletion';
const key = (action: Action) => '__Host-uf-' + action;
const language = (c: Context, enabled = locales, primary = enabled[0]!) => {
  const value = c.req.query('lang');
  return enabled.find((locale) => locale === value) ?? primary;
};
const path = (route: string, l: Language) => '/' + route + '?lang=' + l;
function saveLanding(journal: Journal, action: Action, digest: string) {
  journal.current();
  return journal.db.transaction(() => {
    check(
      !journal.db.get('SELECT 1 FROM landing WHERE digest=? AND action=? AND expires>? LIMIT 1 OFFSET 15', [
        digest,
        action,
        journal.clock(),
      ]),
      429
    );
    const nonce = randomToken();
    journal.db.run('INSERT INTO landing VALUES(?,?,?,?)', [
      sha256Hex(nonce),
      digest,
      action,
      journal.clock() + 10 * minute,
    ]);
    return nonce;
  });
}
function issue(c: Context, action: Action, nonce: string) {
  setCookie(c, key(action), nonce, { path: '/', secure: true, httpOnly: true, sameSite: 'Lax', maxAge: 600 });
}
function session(c: Context, journal: Journal, action: Action) {
  journal.current();
  const nonce = getCookie(c, key(action)) ?? '';
  const entry = journal.db.get<{ digest: string }>(
    'SELECT digest FROM landing WHERE session=? AND action=? AND expires>?',
    [sha256Hex(nonce), action, journal.clock()]
  );
  check(entry, 410);
  return { digest: entry.digest, csrf: sha256Hex('form/' + action + '/' + nonce) };
}
function strict(f: URLSearchParams, allowed: string[]) {
  for (const k of f.keys()) check(allowed.includes(k) && (k === 'key' || f.getAll(k).length === 1), 422);
}
const preferenceFields = ['mode', 'key', 'locale', 'incident', 'maintenance', 'policy'];
const back = (info: PageInfo, l: Language) =>
  `<a href="https://${info.r.host}/?lang=${l}" rel="noreferrer">← ${copy(l).back}</a>`;
function localeNav(info: PageInfo, l: Language, url: string) {
  const links = info.settings.languages.map(
    (x) =>
      `<a lang="${x}" hreflang="${x}" href="${url}lang=${x}"${x === l ? ' aria-current="page"' : ''}>${languages[x]}</a>`
  );
  return `<nav aria-label="${copy(l).language}">${links.join('')}</nav>`;
}
function enroll(info: PageInfo, l: Language, f = new URLSearchParams(), invalid = false) {
  const { alias, binding } = info.scope;
  return screen(
    l,
    copy(l).subscribe,
    `<form method="post" action="/p/${alias}/requests?lang=${l}">${hidden('binding', binding)}${fields(info, l, f, false, invalid)}</form>`,
    info.brand,
    localeNav(info, l, '/p/' + alias + '/subscribe?binding=' + binding + '&amp;') + back(info, l)
  );
}
function edit(store: Store, digest: string, csrf: string, l: Language, input?: URLSearchParams, confirmed = false) {
  const { info, latest, c, row } = managed(store, digest);
  const w = copy(l);
  const held = replacement(store, row.generation);
  const f = input ?? new URLSearchParams({ mode: c.all ? 'all' : 'selected', locale: c.locale });
  if (held && !input) f.set('locale', '');
  if (!input) {
    for (const k of c.keys) f.append('key', k);
    if (c.incident) f.set('incident', 'on');
    if (c.maintenance) f.set('maintenance', 'on');
  }
  const links = (['unsubscribe', 'deletion'] as const)
    .map(
      (x) =>
        `<a href="/${x}?proof=${proof(store, x, row.generation)}&amp;lang=${l}&amp;page=${info.scope.alias}&amp;site=${sha256Hex(info.r.host)}">${w[x]}</a>`
    )
    .join('');
  const success = confirmed ? `<p role="status">${w.confirmed}</p>` : '';
  const notice = held ? `<p role="status">${w.replacement}</p>` : '';
  return screen(
    l,
    w.preferences,
    `${success}${summary(info, c, l)}${notice}<p>${w.wider}</p>
 <form method="post" action="${path('preferences', l)}&amp;page=${info.scope.alias}">${hidden('csrf', csrf)}${hidden('version', latest.version)}${held ? hidden('replacement', held) : ''}${fields(info, l, f, true, !!input)}</form>
 <footer>${links}</footer>`,
    info.brand,
    localeNav(info, l, '/preferences?') + back(info, l)
  );
}
function pageAlias(c: Context) {
  const pages = c.req.queries('page');
  const value = pages?.length === 1 ? pages[0] : undefined;
  return value && /^p[a-f0-9]{32}$/u.test(value) ? encodeURIComponent(value) : '';
}
function siteHint(c: Context) {
  const values = c.req.queries('site');
  const site = values?.length === 1 ? values[0] : undefined;
  return site && /^[a-f0-9]{64}$/u.test(site) ? encodeURIComponent(site) : '';
}
function aliasParameter(c: Context, html = false) {
  const alias = pageAlias(c);
  if (!alias) return '';
  const site = siteHint(c);
  const separator = html ? '&amp;' : '&';
  return separator + 'page=' + alias + (site ? separator + 'site=' + site : '');
}
function landing(c: Context, journal: Journal, action: Action, validate: (digest: string) => void) {
  const raw = c.req.query('proof');
  if (raw !== undefined) {
    check(c.req.queries('proof')?.length === 1 && /^[a-f0-9]{64}$/u.test(raw), 410);
    const digest = sha256Hex(raw);
    validate(digest);
    issue(c, action, saveLanding(journal, action, digest));
    return c.redirect(path(action, language(c)) + aliasParameter(c), 303);
  }
}
function confirmLanding(store: Store, journal: Journal, digest: string) {
  let nonce = '';
  confirm(store, journal, digest, (generation) => {
    nonce = saveLanding(journal, 'preferences', sha256Hex(proof(store, 'preferences', generation)));
  });
  return nonce;
}
function nextSteps(c: Context, l: Language, store?: Store) {
  const page = pageAlias(c);
  const home = `<a href="https://uptimefinch.com/${l === 'tr' ? 'tr.html' : ''}" rel="noreferrer">UptimeFinch</a>`;
  if (!store && page) {
    const site = siteHint(c);
    const target = site ? `/return/${site}/${page}` : `/p/${page}/status`;
    return `<a href="${target}?lang=${l}" rel="noreferrer">${copy(l).back}</a> ${home}`;
  }
  if (store)
    try {
      const alias = c.req.param('page') ?? page;
      const scope = store.db.get<{ binding: number }>('SELECT binding FROM page_identity WHERE alias=?', [alias]);
      if (scope) {
        const info = resolve(store, alias, String(scope.binding));
        return (
          back(info, l) +
          (available(store)
            ? ` <a href="/p/${info.scope.alias}/subscribe?binding=${scope.binding}&amp;lang=${l}">${copy(l).subscribe}</a>`
            : '')
        );
      }
    } catch {
      /* No unverified return hosts. */
    }
  return home;
}
function oneClickRequest(c: Context) {
  return c.req.method === 'POST' && c.req.path === '/unsubscribe' && !c.req.header('origin');
}
async function oneClickForm(c: Context) {
  const type = c.req.header('content-type') ?? '';
  if (!/^multipart\/form-data\s*;/iu.test(type)) return body(c, 2048);
  check(!c.req.header('content-encoding'), 415);
  const raw = await readText(c, 2048);
  let fields: FormData;
  try {
    fields = await new Response(raw, { headers: { 'Content-Type': type } }).formData();
  } catch {
    throw new AppError(400, 'invalid', 'Invalid form');
  }
  const form = new URLSearchParams();
  for (const [key, value] of fields) {
    check(typeof value === 'string', 422);
    form.append(key, value);
  }
  return form;
}
export function removals(getJournal: () => Journal, store?: Store, held: () => boolean = () => false) {
  const app = new Hono();
  app.onError((e, c) => {
    const code = e instanceof AppError ? e.status : 503;
    if (oneClickRequest(c)) oneClickOutcome(code === 429 || code >= 500 ? 'temporary' : 'invalid');
    const l = language(c),
      w = copy(l);
    const errors: Partial<Record<number, string>> = {
      429: w.rate,
      409: w.conflict,
      503: w.unavailable,
      422: w.invalid,
    };
    const msg = errors[code] ?? w.expired;
    if (code === 429 || code === 503) c.header('Retry-After', code === 429 && e instanceof AppError ? String(e.retryAfterSeconds ?? 3600) : '60');
    return c.html(screen(l, msg, nextSteps(c, l, store)), code as 422);
  });
  app.use('*', async (c, next) => {
    c.header('Cache-Control', 'no-store, private');
    c.header('Referrer-Policy', c.req.query('proof') !== undefined ? 'no-referrer' : 'strict-origin');
    c.header(
      'Content-Security-Policy',
      "default-src 'none'; style-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"
    );
    c.header('Cross-Origin-Opener-Policy', 'same-origin');
    c.header('Cross-Origin-Resource-Policy', 'same-origin');
    c.header('X-Frame-Options', 'DENY');
    c.header('X-Content-Type-Options', 'nosniff');
    check((c.req.header('host') ?? new URL(c.req.url).host) === new URL(origin).host, 403);
    check(['GET', 'HEAD', 'POST'].includes(c.req.method), 405);
    if (c.req.method === 'POST' && c.req.path !== '/events' && !oneClickRequest(c))
      check(c.req.header('origin') === origin, 403);
    await next();
  });
  app.get('/subscriber.css', (c) => c.body(style + brandStyle, 200, { 'Content-Type': 'text/css; charset=utf-8' }));
  app.get('/removed', (c) => {
    const l = language(c);
    return c.html(screen(l, copy(l).removed, nextSteps(c, l, store)));
  });
  for (const action of ['unsubscribe', 'deletion'] as const) {
    app.get('/' + action, (c) => {
      const j = getJournal();
      const redirect = landing(c, j, action, (d) => check(j.lookup(action, d), 410));
      if (redirect) return redirect;
      const { csrf, digest } = session(c, j, action);
      check(j.lookup(action, digest), 410);
      const l = language(c),
        w = copy(l);
      return c.html(
        screen(
          l,
          w[action],
          `<p>${w.stop}</p><form method="post" action="${path(action, l)}${aliasParameter(c, true)}">${hidden('csrf', csrf)}<button>${w[action]}</button></form>`
        )
      );
    });
    app.post('/' + action, async (c) => {
      const oneClick = oneClickRequest(c);
      const f = await (oneClick ? oneClickForm(c) : body(c, 2048)),
        j = getJournal();
      let receipt: ReturnType<Journal['revoke']>;
      if (oneClick) {
        strict(f, ['List-Unsubscribe']);
        const raw = c.req.query('proof');
        check(field(f, 'List-Unsubscribe') === 'One-Click', 403);
        check(raw && c.req.queries('proof')?.length === 1 && /^[a-f0-9]{64}$/u.test(raw), 403);
        receipt = j.revoke('one-click', sha256Hex(raw));
      } else {
        strict(f, ['csrf']);
        const { csrf, digest } = session(c, j, action);
        check(safeEqualText(field(f, 'csrf'), csrf), 403);
        receipt = j.revoke(action, digest);
      }
      if (store && !held()) applyRemoval(store, j, receipt);
      if (oneClick) {
        oneClickOutcome(receipt.repeated ? 'replayed' : 'applied');
        return c.body(null, 204);
      }
      return c.redirect(path('removed', language(c)) + aliasParameter(c), 303);
    });
  }
  return app;
}
export function subscribe(store: Store, journal: Journal, held: () => boolean = () => false) {
  const app = removals(() => journal, store, held);
  if (store.config.profile === 'shared-cx33') {
    app.all('*', (c) => {
      const l = language(c);
      effect('access_held');
      c.header('Retry-After', '3600');
      const help = l === 'tr' ? 'iletisim' : 'contact';
      const privacy = { en: 'Privacy', tr: 'Gizlilik', fr: 'Confidentialité', es: 'Privacidad', de: 'Datenschutz' };
      const links = `<nav><a href="https://uptimefinch.com/${help}.html#privacy">UptimeFinch · ${privacy[l]}</a></nav>`;
      return c.html(screen(l, copy(l).accessPaused, '', undefined, links), 503);
    });
    return app;
  }
  function open() {
    check(!held() && available(store), 503);
  }
  app.get('/p/:page/status', (c) => {
    const alias = c.req.param('page');
    const scope = store.db.get<{ page: string; binding: number }>(
      'SELECT page,binding FROM page_identity WHERE alias=?',
      [alias]
    );
    check(scope, 404);
    const info = activePage(store, scope.page, scope.binding);
    return c.redirect(
      'https://' + info.r.host + '/?lang=' + language(c, info.settings.languages, info.settings.primary),
      303
    );
  });
  app.get('/p/:page/subscribe', (c) => {
    open();
    const info = resolve(store, c.req.param('page'), c.req.query('binding') ?? '');
    return c.html(enroll(info, language(c, info.settings.languages, info.settings.primary)));
  });
  app.post('/p/:page/requests', async (c) => {
    const f = await body(c);
    open();
    networkLimit(store, ip(c));
    const info = resolve(store, c.req.param('page'), f.get('binding') ?? '');
    const l = language(c, info.settings.languages, info.settings.primary);
    try {
      strict(f, [...preferenceFields, 'email', 'binding']);
      requestProof(store, journal, info, envelopeAddress(field(f, 'email')), choices(info, f));
    } catch (e) {
      if (e instanceof AppError && e.status === 422) return c.html(enroll(info, l, f, true), 422);
      throw e;
    }
    return c.redirect(path('check', l) + '&page=' + info.scope.alias, 303);
  });
  for (const route of ['check', 'updated', 'paused'] as const)
    app.get('/' + route, (c) => {
      const l = language(c),
        w = copy(l);
      return c.html(screen(l, w[route], (route === 'check' ? '<p>' + w.expiry + '</p>' : '') + nextSteps(c, l, store)));
    });
  app.get('/confirm', (c) => {
    open();
    const next = landing(c, journal, 'confirm', (d) => pending(store, d));
    if (next) return next;
    const { digest, csrf } = session(c, journal, 'confirm');
    const row = pending(store, digest),
      info = pageInfo(store, row.page, row.binding);
    const l = language(c, info.settings.languages, info.settings.primary),
      w = copy(l),
      v = JSON.parse(row.choices) as Choices;
    checkConfirmation(info, v);
    return c.html(
      screen(
        l,
        w.confirm,
        `<p>${w.purpose}</p>${summary(info, v, l)}<p>${w.terms}</p><form method="post" action="${path('confirm', l)}&amp;page=${info.scope.alias}">${hidden('csrf', csrf)}<button>${w.confirm}</button></form>`,
        info.brand,
        localeNav(info, l, '/confirm?') + back(info, l)
      )
    );
  });
  app.post('/confirm', async (c) => {
    const f = await body(c, 2048);
    open();
    strict(f, ['csrf']);
    const { csrf, digest } = session(c, journal, 'confirm');
    check(safeEqualText(field(f, 'csrf'), csrf), 403);
    const nonce = confirmLanding(store, journal, digest);
    issue(c, 'preferences', nonce);
    return c.redirect(path('preferences', language(c)) + '&confirmed=1' + aliasParameter(c), 303);
  });
  app.get('/preferences', (c) => {
    check(!held(), 503);
    check(reconcile(store, journal), 503);
    const next = landing(c, journal, 'preferences', (d) => managed(store, d));
    if (next) return next;
    const { digest, csrf } = session(c, journal, 'preferences');
    const { info } = managed(store, digest);
    return c.html(
      edit(
        store,
        digest,
        csrf,
        language(c, info.settings.languages, info.settings.primary),
        undefined,
        c.req.query('confirmed') === '1'
      )
    );
  });
  app.post('/preferences', async (c) => {
    const f = await body(c);
    check(!held(), 503);
    const { digest, csrf } = session(c, journal, 'preferences');
    check(safeEqualText(field(f, 'csrf'), csrf), 403);
    store.limit('preference-changes', digest, 30, minute);
    const { info } = managed(store, digest);
    const l = language(c, info.settings.languages, info.settings.primary);
    try {
      strict(f, [...preferenceFields, 'version', 'csrf', 'replacement']);
      return c.redirect(path(change(store, journal, digest, f), l) + '&page=' + info.scope.alias, 303);
    } catch (e) {
      if (e instanceof AppError && e.status === 422) return c.html(edit(store, digest, csrf, l, f), 422);
      throw e;
    }
  });
  app.post('/events', async (c) => {
    check(!c.req.header('content-encoding') && c.req.header('content-type') === 'application/json', 415);
    store.limit('subscriber-event', ip(c), 300, minute);
    const raw = await readText(c, 8192);
    const time = c.req.header('x-event-time') ?? '',
      signature = c.req.header('x-event-signature') ?? '';
    const cfg = store.config.subscribers;
    check(
      cfg &&
        /^\d{13}$/u.test(time) &&
        Math.abs(store.now - Number(time)) < 5 * minute &&
        safeEqualText(signature, hmacSha256Hex(cfg.callback, time + '.' + raw)),
      403
    );
    const result = feedback(store, journal, parseStrictJson(raw, 8192, 2) as Feedback);
    return c.json({ result }, result === 'quarantined' ? 202 : 200);
  });
  return app;
}
