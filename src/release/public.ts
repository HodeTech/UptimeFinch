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
    'Latest status by service',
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
    'Hizmetlere göre son durum',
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
    'Letzter Status je Dienst',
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
    'Dernier état par service',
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
    'Último estado por servicio',
    'Actualizado',
    'Informe manual · UTC',
  ],
} as const;
const dates = new Map(
  locales.map((l) => [l, new Intl.DateTimeFormat(l, { timeZone: 'UTC', dateStyle: 'medium', timeStyle: 'short' })])
);
const activity = {
  en: [
    'Published activity',
    '30 days to the last update. Only visible reports are marked. Incidents stay marked after resolution. Uptime is not measured.',
    'Read update',
  ],
  tr: [
    'Duyuru takvimi',
    'Son duyuruyla biten 30 gün. İşaretler yalnızca görünen duyuruları gösterir. Çözülen olayların işareti kalır. Çalışma süresi ölçülmez.',
    'Duyuruya git',
  ],
  de: [
    'Meldungskalender',
    '30 Tage bis zur letzten Meldung. Markiert sind nur sichtbare Meldungen. Behobene Störungen bleiben markiert. Die Verfügbarkeit wird nicht gemessen.',
    'Zur Meldung',
  ],
  fr: [
    'Calendrier des publications',
    '30 jours jusqu’à la dernière publication. Seules les publications visibles sont indiquées. Les incidents résolus restent marqués. La disponibilité n’est pas mesurée.',
    'Voir la publication',
  ],
  es: [
    'Calendario de avisos',
    '30 días hasta el último aviso. Solo se marcan los avisos visibles. Los incidentes resueltos siguen marcados. No se mide la disponibilidad.',
    'Ver aviso',
  ],
} as const;
const dayLabels = new Map(
  locales.map((l) => [
    l,
    new Intl.DateTimeFormat(l, { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' }),
  ])
);
const readerCss = `
 *{box-sizing:border-box}
 body{margin:0;background:#f7f9f7;color:#172f2a;font:1rem/1.55 system-ui,sans-serif;overflow-wrap:anywhere}
 .wrap,main,footer{width:min(57rem,91%);margin:auto}
 header{background:white;border-bottom:1px solid #dce4de}
 .wrap,nav,.heading,.meta,li,.range,footer{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:.65rem 1rem}
 .wrap{padding:1.2rem 0}
 .identity{display:flex;align-items:center;gap:.7rem;font-size:1.22rem;letter-spacing:-.035em}
 .mark{display:inline-flex;align-items:center;justify-content:center;flex:none;gap:3px;width:2.25rem;height:2.25rem;background:var(--accent);border-radius:.7rem}
 .mark i{width:3px;height:.6rem;background:white;border-radius:4px}
 .mark i:nth-child(2){height:1.2rem}.mark i:last-child{height:.86rem}
 a{color:var(--accent);text-underline-offset:.24em}
 :focus-visible{outline:3px solid var(--accent);outline-offset:4px}
 .skip:not(:focus){position:absolute;clip-path:inset(50%);width:1px;height:1px;overflow:hidden}
 nav{gap:.2rem;font-size:.87rem}
 nav a{padding:.55rem .72rem;text-decoration:none;border-radius:.6rem}
 nav a:hover,nav a[aria-current]{background:#edf2ef;text-decoration:underline}
 nav a[aria-current]{font-weight:650;text-decoration:none}
 h1,h2,h3,p,ul{margin:0}
 h1{font:400 clamp(2.35rem,5vw,3.65rem)/1.1 Georgia,serif;color:var(--accent);letter-spacing:-.045em}
 h2,h3{font-size:1.22rem;line-height:1.35;letter-spacing:-.025em}
 h3{font-size:1.04rem}
 .heading{padding:clamp(1.7rem,4vw,3rem) 0 1.6rem}
 .heading small{font-size:.87rem}
 .sheet,article{background:white;border:1px solid #dae4de;border-radius:1.1rem;padding:clamp(1.1rem,3.6vw,2rem);box-shadow:0 7px 22px -19px #142f2b38}
 small,time,.range,footer{color:#50635d;font-size:.87rem;font-variant-numeric:tabular-nums}
 ul{padding:0;margin-top:1.2rem;list-style:none}
 li{border-top:1px solid #e3e9e5;padding:1rem 0}
 li span:first-child{flex:1 1 8rem}
 li time{display:block;margin-top:.2rem}
 .kind{display:inline-flex;align-items:center;gap:.55rem;font-size:.91rem;font-weight:600;color:#4b6059}
 .kind::before{content:"";width:.64rem;height:.64rem;border-radius:50%;background:var(--tone,#acb9b3)}
 .incident{--tone:#b74b31}.maintenance{--tone:#ae741c}.resolved{--tone:#26735b}.notice{--tone:#486b95}
 .calendar{border-top:1px solid #dce4de;padding-top:1.25rem}
 .calendar h3{color:var(--accent)}
 .calendar summary{color:var(--accent);font-weight:600;cursor:pointer;padding:.65rem 0}
 .calendar a{display:block;border-top:1px solid #e3e9e5;padding:.6rem 0;text-decoration:none}
 .calendar a:hover{text-decoration:underline}
 .days{display:grid;grid-template-columns:repeat(30,minmax(0,1fr));gap:clamp(2px,.45vw,6px);margin:.75rem 0 .4rem}
 .days i{height:1.65rem;background:var(--tone,#e4eae6);border-radius:3px}
 .calendar small{display:block;margin-top:.55rem}
 .updates{margin:2.15rem 0 1.1rem}
 article{scroll-margin:1rem;margin-bottom:1rem}
 article:target{border-color:var(--accent)}
 .jump{display:inline-block;margin:0 0 1rem}.jump+article{border-left:4px solid var(--tone)}
 .jump+article h2{font-size:1.24rem}
 .meta{margin-bottom:.85rem}
 article p{white-space:pre-wrap;margin-top:.5rem;line-height:1.7;max-width:74ch}
 footer{padding:2.3rem 0}
 @media(max-width:36rem){nav{justify-content:start}nav a{padding:.5rem}.wrap{gap:.4rem}.range{font-size:.78rem}li time{font-size:.78rem}.days i{height:1.25rem}.heading{display:grid}}
`;
function calendar(items: Notice[], l: Language) {
  const first = items[0];
  if (!first) return '';
  const day = 86400000;
  const start = Math.floor(first.at / day) - 29;
  const label = dayLabels.get(l)!.format;
  const marks = new Map<number, Kind>();
  // Multiple posts in a day share a marker. Keep incidents visible after resolution.
  for (const item of items) {
    const slot = Math.floor(item.at / day) - start;
    const old = marks.get(slot);
    if (!old || kinds.indexOf(item.kind) < kinds.indexOf(old)) marks.set(slot, item.kind);
  }
  const events = items.filter((n) => Math.floor(n.at / day) >= start);
  const links = events.map(
    (n) =>
      `<a href="#n-${n.id}"><span class="kind ${n.kind}">${words[l][4 + kinds.indexOf(n.kind)]}</span> ${esc(n.service)} · ${dates.get(l)!.format(n.at)} UTC</a>`
  );
  const cells = Array.from({ length: 30 }, (_, i) => {
    const kind = marks.get(i);
    return kind
      ? `<i class="${kind}" title="${label((start + i) * day)} · ${words[l][4 + kinds.indexOf(kind)]}"></i>`
      : '<i></i>';
  });
  return `<div class="calendar"><h3>${activity[l][0]}</h3><div class="days" aria-hidden="true">${cells.join('')}</div>
    <div class="range"><span>${label(start * day)}</span><span>${label(first.at)}</span></div><small>${activity[l][1]}</small>
    <details><summary>${words[l][1]} (${events.length})</summary>${links.join('')}</details></div>`;
}
export function renderSnapshot(s: Snapshot, l: Language) {
  const w = words[l],
    date = dates.get(l)!.format;
  const tag = (n: Notice) => `<span class="kind ${n.kind}">${w[4 + kinds.indexOf(n.kind)]}</span>`;
  const time = (at: number) => `<time datetime="${new Date(at).toISOString()}">${date(at)} UTC</time>`;
  const latest = new Map<string, Notice>();
  for (const n of s.items) if (n.kind !== 'notice' && !latest.has(n.service)) latest.set(n.service, n);
  const priority = (name: string) => (latest.get(name)?.kind === 'incident' ? 0 : 1);
  const services = s.services
    .toSorted((a, b) => priority(a) - priority(b))
    .map((name) => {
      const last = latest.get(name);
      const status = last
        ? `<a href="#n-${last.id}" aria-label="${activity[l][2]} · ${esc(name)} · ${w[4 + kinds.indexOf(last.kind)]}">${tag(last)}</a>`
        : `<span class="kind">${w[3]}</span>`;
      return `<li><span><strong>${esc(name)}</strong>${last ? time(last.at) : ''}</span>${status}</li>`;
    })
    .join('');
  const items = s.items.map(
    (n) =>
      `<article class="${n.kind}" id="n-${n.id}"><div class="meta">${tag(n)}<small>${time(n.at)}${n.edited > n.at ? ' · ' + w[9] + ' ' + time(n.edited) : ''}</small></div><h2>${esc(n.service)}</h2><p>${esc(n.translations[l]!)}</p></article>`
  );
  const lead = s.items[0]?.kind === 'incident' ? items.shift() : '';
  const languageLinks = s.languages
    .map(
      (code) =>
        `<a lang="${code}" hreflang="${code}" href="/?lang=${code}" ${code === l ? 'aria-current="page"' : ''}>${languages[code]}</a>`
    )
    .join('');
  return `<!doctype html><html lang="${l}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(s.title)} · ${w[0]}</title>
    <style>body{--accent:${colors[s.color]}}${readerCss}</style></head><body>
    <a class="skip" href="#main">${w[0]} ↓</a><header><div class="wrap"><strong class="identity"><span class="mark" aria-hidden="true"><i></i><i></i><i></i></span>${esc(s.title)}</strong>
    ${s.languages.length > 1 ? `<nav aria-label="${w[0]} · ${languages[l]}">${languageLinks}</nav>` : ''}</div></header>
    <main id="main" tabindex="-1"><div class="heading"><h1>${w[0]}</h1><small>${w[10]}</small></div>
    ${lead ? `<a class="jump" href="#services">${w[8]} ↓</a>${lead}` : ''}<section id="services" class="sheet"><h2>${w[8]}</h2><ul>${services}</ul>${calendar(s.items, l)}</section>
    ${lead && !items.length ? '' : `<h2 class="updates">${w[1]}</h2>${items.join('') || '<p>' + w[2] + '</p>'}`}</main>
    <footer><span>UptimeFinch</span><span>${esc(s.host)}</span></footer></body></html>`;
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
        n.at >= 0 &&
        Number.isSafeInteger(n.edited) &&
        n.edited <= 8640000000000000 &&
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
        '</title><style>body{--accent:#1b5948}main{padding-top:12vh}h1{margin:1.2rem 0}' +
        readerCss +
        '</style><main><strong>UptimeFinch</strong><h1>' +
        label +
        '</h1><a href="/">↻ ' +
        words[language][0] +
        '</a></main></html>',
      503
    );
  });
  return app;
}
