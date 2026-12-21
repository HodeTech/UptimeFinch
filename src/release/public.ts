import { failure } from './telemetry.ts';
import { hostnameFromHostHeader } from '../domain/domains.ts';
import { Hono } from 'hono';
import { readFile } from 'node:fs/promises';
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
 </style></head><body><header><strong>${esc(s.title)}</strong><nav>${languageLinks}</nav></header><main><h1>${w[0]}</h1><small>${w[10]}</small><h2>${w[8]}</h2><ul>${services}</ul><h2>${w[1]}</h2>${items || '<p>' + w[2] + '</p>'}</main><footer>UptimeFinch</footer></body></html>`;
}
// Separate entry point. Reads only the public projection, without writer state or secrets.
export function reader(directory: string, clock = Date.now, hosts?: readonly string[]) {
  const app = new Hono();
  app.get('/', async (c) => {
    const raw = c.req.header('host') ?? new URL(c.req.url).host;
    const host = hostnameFromHostHeader(raw);
    if (!host || (raw.includes(':') && !raw.endsWith(':443'))) return c.notFound();
    c.header('Cache-Control', 'no-store');
    c.header(
      'Content-Security-Policy',
      "default-src 'none';style-src 'unsafe-inline';frame-ancestors 'none';base-uri 'none';form-action 'none'"
    );
    c.header('Referrer-Policy', 'no-referrer');
    if ((hosts && !hosts.includes(host)) || !/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/u.test(host) || host.length > 238)
      return c.notFound();
    try {
      const s = JSON.parse(await readFile(directory + '/' + host + '.json', 'utf8')) as Snapshot;
      if (s.host !== host || !Number.isSafeInteger(s.expires) || s.expires <= clock()) return c.notFound();
      if (!Array.isArray(s.languages) || !s.languages.includes(s.primary) || !s.languages.every((l) => locales.includes(l)))
        return c.text('Unavailable', 503);
      const requested = c.req.query('lang');
      const language = locales.find((code) => code === requested && s.languages.includes(code)) ?? s.primary;
      return c.html(renderSnapshot(s, language));
    } catch (e) {
      failure(e);
      return (e as NodeJS.ErrnoException).code === 'ENOENT' ? c.notFound() : c.text('Unavailable', 503);
    }
  });
  return app;
}
