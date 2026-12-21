import { failure } from './telemetry.ts';
import { hostnameFromHostHeader } from '../domain/domains.ts';
import { Hono } from 'hono';
import { networkKey } from '../web/network.ts';
import { createHash } from 'node:crypto';
import { stat, readFile } from 'node:fs/promises';
import { escapeHtml as esc } from '../web/html.ts';
import type { Plan } from '../domain/plans.ts';

export const languages = { en: 'English', tr: 'Türkçe', de: 'Deutsch', fr: 'Français', es: 'Español' };
export type Language = keyof typeof languages;
export const locales = Object.keys(languages) as Language[];
export const colors = { forest: '#1b5948', ocean: '#244f79', plum: '#6c425d', graphite: '#333c45' };
export const kinds = ['incident', 'maintenance', 'resolved', 'notice'] as const;
export type Kind = (typeof kinds)[number];
export interface Setup {
  version: 1;
  title: string;
  host: string;
  plan: Plan;
  services: string[];
  languages: Language[];
  primary: Language;
  color: keyof typeof colors;
}
export interface Notice {
  stale?: Language[];
  id: number;
  kind: Kind;
  service: string;
  at: number;
  edited: number;
  translations: Partial<Record<Language, string>>;
}
export interface Snapshot {
  host: string;
  title: string;
  color: keyof typeof colors;
  primary: Language;
  languages: Language[];
  services: string[];
  items: Notice[];
  expires: number;
  version: number;
}
const words = {
  en: [
    'Service status',
    'Updates',
    'No updates published',
    'No report',
    'Incident',
    'Maintenance',
    'Resolved',
    'Announcement',
    'Last report',
    'Updated',
    'Manually reported · UTC',
  ],
  tr: [
    'Hizmet durumu',
    'Duyurular',
    'Henüz duyuru yok',
    'Bildirim yok',
    'Olay',
    'Bakım',
    'Çözüldü',
    'Duyuru',
    'Son bildirim',
    'Güncellendi',
    'Elle bildirildi · UTC',
  ],
  de: [
    'Dienststatus',
    'Meldungen',
    'Keine Meldungen veröffentlicht',
    'Keine Meldung',
    'Störung',
    'Wartung',
    'Behoben',
    'Mitteilung',
    'Letzte Meldung',
    'Aktualisiert',
    'Manuell gemeldet · UTC',
  ],
  fr: [
    'État des services',
    'Actualités',
    'Aucune publication',
    'Aucun signalement',
    'Incident',
    'Maintenance',
    'Résolu',
    'Annonce',
    'Dernier signalement',
    'Mis à jour',
    'Signalement manuel · UTC',
  ],
  es: [
    'Estado de los servicios',
    'Actualizaciones',
    'No hay publicaciones',
    'Sin información',
    'Incidente',
    'Mantenimiento',
    'Resuelto',
    'Anuncio',
    'Último informe',
    'Actualizado',
    'Informe manual · UTC',
  ],
} as const;
const dates = new Map(
  locales.map((l) => [l, new Intl.DateTimeFormat(l, { timeZone: 'UTC', dateStyle: 'medium', timeStyle: 'short' })])
);
export function renderSnapshot(s: Snapshot, l: Language) {
  const w = words[l],
    kind = (m: Notice) => w[4 + kinds.indexOf(m.kind)],
    date = dates.get(l)!.format;
  const services = s.services
    .map((name) => {
      const last = s.items.find((m) => m.service === name && m.kind !== 'notice');
      return `<li><strong>${esc(name)}</strong><span>${last ? kind(last) + ' · ' + date(last.at) : w[3]}</span></li>`;
    })
    .join('');
  const items = s.items
    .map(
      (m) =>
        `<article><small>${date(m.at)}${m.edited > m.at ? ' · ' + w[9] + ' ' + date(m.edited) : ''}</small><h3>${esc(m.service)} · ${kind(m)}</h3><p>${esc(m.translations[l]!)}</p></article>`
    )
    .join('');
  const languageLinks = s.languages
    .map(
      (code) =>
        `<a lang="${code}" hreflang="${code}" href="/?lang=${code}" ${code === l ? 'aria-current="page"' : ''}>${languages[code]}</a>`
    )
    .join('');
  return `<!doctype html><html lang="${l}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(s.title)} · ${w[0]}</title><style>
 *{box-sizing:border-box}body{--accent:${colors[s.color]};margin:0 auto;padding:2rem clamp(1rem,5vw,3rem);max-width:54rem;background:#fafbf9;color:#152d2a;font:1rem/1.55 system-ui;overflow-wrap:anywhere;border-top:.35rem solid var(--accent)}header,nav,li{display:flex;gap:.7rem 1.15rem;align-items:center;flex-wrap:wrap}header,li{justify-content:space-between}a{color:var(--accent);padding:.6rem 0}a[aria-current]{font-weight:700;text-decoration:none}h1{font:clamp(2.1rem,7vw,3.7rem) Georgia,serif;color:var(--accent);margin:.9em 0 .2em}h2{font-size:1.3rem;margin-top:2rem}h3{margin:.4rem 0;font-size:1.1rem}small,span,footer{color:#52645e;font-size:.91rem}ul{list-style:none;padding:0 1.2rem;border:1px solid #dce4de;border-radius:1rem;background:white}article,li{padding:1.15rem 0;border-bottom:1px solid #dce4de}li:last-child{border:0}p{white-space:pre-wrap;margin:.4rem 0}footer{margin-top:3rem}
 </style></head><body><a href="#main">${w[0]} ↓</a><header><strong>${esc(s.title)}</strong><nav aria-label="${w[0]} · ${languages[l]}">${languageLinks}</nav></header><main id="main" tabindex="-1"><h1>${w[0]}</h1><small>${w[10]}</small><h2>${w[8]}</h2><ul>${services}</ul><h2>${w[1]}</h2>${items || '<p>' + w[2] + '</p>'}</main><footer>UptimeFinch</footer></body></html>`;
}
function budget(rate: number, burst: number, capacity: number) {
  const entries = new Map<string, { at: number; remaining: number }>();
  return (id: string, now: number) => {
    const prior = entries.get(id);
    const remaining = prior ? Math.min(burst, prior.remaining + (Math.max(0, now - prior.at) * rate) / 1000) : burst;
    if (remaining < 1) return false;
    entries.delete(id);
    if (entries.size >= capacity) entries.delete(entries.keys().next().value!);
    entries.set(id, { at: now, remaining: remaining - 1 });
    return true;
  };
}
type Rendered = { html: string; tag: string };
type Projection = { snapshot: Snapshot; views: Map<Language, Rendered> };
function orderedNotice(s: Snapshot, n: Notice, i: number) {
  return n && Number.isSafeInteger(n.id) && n.id > 0 && (i === 0 || n.id < s.items[i - 1]!.id);
}
function validItems(s: Snapshot) {
  return (
    Array.isArray(s.items) &&
    s.items.length <= 80 &&
    s.items.every(
      (n, i) =>
        orderedNotice(s, n, i) &&
        kinds.includes(n.kind) &&
        s.services.includes(n.service) &&
        Number.isSafeInteger(n.at) &&
        Number.isSafeInteger(n.edited) &&
        n.edited >= n.at &&
        s.languages.every((l) => typeof n.translations?.[l] === 'string' && !!n.translations[l]?.trim())
    )
  );
}
function validContent(s: Snapshot) {
  return (
    Number.isSafeInteger(s.version) &&
    s.version > 0 &&
    typeof s.title === 'string' &&
    !!s.title.trim() &&
    Array.isArray(s.services) &&
    s.services.length > 0 &&
    s.services.length <= 50 &&
    new Set(s.services).size === s.services.length &&
    s.services.every((v) => typeof v === 'string' && !!v.trim()) &&
    validItems(s)
  );
}
function snapshots(directory: string) {
  const cache = new Map<string, Promise<Projection>>();
  return async (host: string) => {
    const path = directory + '/' + host + '.json';
    // A rename or unlink must be effective on the next request, even for a conditional GET.
    const file = await stat(path, { bigint: true });
    if (!file.isFile() || file.size > 4 * 1024 * 1024) throw new Error('Invalid projection');
    const key = [host, file.ino, file.ctimeNs, file.size].join('/');
    let entry = cache.get(key);
    if (!entry) {
      if (cache.size >= 16) cache.delete(cache.keys().next().value!);
      entry = readFile(path, 'utf8').then((text) => {
        const snapshot = JSON.parse(text) as Snapshot;
        if (
          snapshot.host !== host ||
          !Number.isSafeInteger(snapshot.expires) ||
          !Object.hasOwn(colors, snapshot.color) ||
          !Array.isArray(snapshot.languages) ||
          !snapshot.languages.includes(snapshot.primary) ||
          new Set(snapshot.languages).size !== snapshot.languages.length ||
          !snapshot.languages.every((l) => locales.includes(l)) ||
          !validContent(snapshot)
        )
          throw new Error('Invalid snapshot');
        return { snapshot, views: new Map<Language, Rendered>() };
      });
      cache.set(key, entry);
      entry.catch(() => cache.delete(key));
    }
    return entry;
  };
}
const unavailable = {
  en: 'Current status unknown',
  tr: 'Güncel durum bilinmiyor',
  de: 'Aktueller Status unbekannt',
  fr: 'État actuel inconnu',
  es: 'Estado actual desconocido',
};
function admittedHost(raw: string, hosts?: readonly string[]) {
  const host = hostnameFromHostHeader(raw);
  if (
    !host ||
    (raw.includes(':') && !raw.endsWith(':443')) ||
    (hosts && !hosts.includes(host)) ||
    !/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/u.test(host) ||
    host.length > 238
  )
    return;
  return host;
}
export function reader(directory: string, clock = Date.now, hosts?: readonly string[]) {
  const app = new Hono();
  const load = snapshots(directory),
    clients = budget(5, 35, 8000),
    sites = budget(100, 200, 1000),
    global = budget(400, 600, 1);
  app.use('*', async (c, next) => {
    c.header('Cache-Control', 'no-store');
    c.header(
      'Content-Security-Policy',
      "default-src 'none';style-src 'unsafe-inline';frame-ancestors 'none';base-uri 'none';form-action 'none'"
    );
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('Referrer-Policy', 'no-referrer');
    await next();
  });
  app.get('/', async (c) => {
    const raw = c.req.header('host') ?? new URL(c.req.url).host;
    const host = admittedHost(raw, hosts);
    if (!host) return c.notFound();
    const now = Date.now();
    let client;
    try {
      client = networkKey(c.req.header('x-real-ip') ?? '127.0.0.1');
    } catch {
      return c.text('Invalid address', 403);
    }
    if (!clients(client, now) || !sites(host, now) || !global('', now)) {
      c.header('Retry-After', '1');
      return c.text('Too many requests', 429);
    }
    const requested = c.req.query('lang') ?? c.req.header('accept-language')?.slice(0, 2).toLowerCase();
    let language = locales.find((l) => l === requested) ?? 'en';
    c.header('Vary', 'Accept-Language');
    try {
      const { snapshot: s, views } = await load(host);
      language = locales.find((code) => code === requested && s.languages.includes(code)) ?? s.primary;
      if (s.expires > clock()) {
        let view = views.get(language);
        if (!view) {
          const html = renderSnapshot(s, language);
          const hash = createHash('sha256')
            .update(JSON.stringify([host, s.version, s.expires, language, html]))
            .digest('base64url');
          view = { html, tag: '"' + hash + '"' };
          views.set(language, view);
        }
        c.header('ETag', view.tag);
        c.header('Cache-Control', 'private, no-cache, must-revalidate');
        if (c.req.header('if-none-match') === view.tag) return c.body(null, 304);
        return c.html(view.html);
      }
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') {
        if (!hosts) return c.notFound();
      } else failure(e);
    }
    c.header('Retry-After', '30');
    c.header('X-Status-State', 'unknown');
    const label = unavailable[language];
    return c.html(
      '<!doctype html><html lang="' +
        language +
        '"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>UptimeFinch · ' +
        label +
        '</title><main><strong>UptimeFinch</strong><h1>' +
        label +
        '</h1><a href="/">↻ ' +
        words[language][0] +
        '</a></main></html>',
      503
    );
  });
  return app;
}
