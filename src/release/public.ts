import { api, apiError } from './reader-data/api.ts';
import { readBudget } from './reader-data/budget.ts';
import { blockPath, blockLimit, decodeBlock, hydrate, pointers } from './reader-data/blocks.ts';
import { history, historyCss, historyLabel, measurements } from './reader-data/history.ts';
import { screened } from './reader-data/verify.ts';
import { atTime, present } from './reader-data/presentation.ts';
import type { Published } from './reader-data/types.ts';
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
  report?: string;
  event?: string;
  revision?: number;
  current?: string[];
  stale?: Language[];
  affected?: string[];
  id: number;
  kind: Kind;
  service: string;
  at: number;
  edited: number;
  translations: Partial<Record<Language, string>>;
}
export interface Snapshot {
  data?: import('./reader-data/types.ts').ReaderData;
  subscribe?: boolean;
  page?: string;
  binding?: number;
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
    'No reported status',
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
    'Durum bildirilmedi',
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
    'Kein Status gemeldet',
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
    'Aucune publication visible',
    'État non signalé',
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
    'Sin informe de estado',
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
const description = {
  en: [
    'Manual updates only. Bars show visible reports over 30 days, not uptime.',
    'Other affected services',
    'More updates',
  ],
  tr: [
    'Duyuruları hizmet ekibi yayımlar. Şeritler son duyuruya kadarki 30 günde görünen kayıtları gösterir. Çalışma süresi ölçülmez.',
    'Etkilenen diğer hizmetler',
    'Diğer duyurular',
  ],
  de: [
    'Manuelle Meldungen. Die Balken zeigen sichtbare Einträge über 30 Tage. Die Verfügbarkeit wird nicht gemessen.',
    'Weitere betroffene Dienste',
    'Weitere Meldungen',
  ],
  fr: [
    'Publications manuelles. Les barres indiquent les publications visibles sur 30 jours. La disponibilité n’est pas mesurée.',
    'Autres services concernés',
    'Autres publications',
  ],
  es: [
    'Avisos manuales. Las barras indican los avisos visibles durante 30 días. No se mide la disponibilidad.',
    'Otros servicios afectados',
    'Otros avisos',
  ],
};
const dayLabels = new Map(
  locales.map((l) => [
    l,
    new Intl.DateTimeFormat(l, { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' }),
  ])
);
const headings = {
  en: [
    'Status',
    'Services',
    'Last publication',
    'Reported incident',
    'Maintenance reported',
    'Latest report',
    'Activity key',
    'No visible update',
  ],
  tr: [
    'Durum',
    'Hizmetler',
    'Son yayın',
    'Bildirilen aksaklık',
    'Bakım bildirimi',
    'Son bildirim',
    'Şerit renkleri',
    'Görünür duyuru yok',
  ],
  de: [
    'Status',
    'Dienste',
    'Letzte Veröffentlichung',
    'Gemeldete Störung',
    'Wartungsmeldung',
    'Letzte Meldung',
    'Legende',
    'Kein sichtbarer Eintrag',
  ],
  fr: [
    'État',
    'Services',
    'Dernière publication',
    'Incident signalé',
    'Maintenance annoncée',
    'Dernier état signalé',
    'Légende',
    'Aucune publication visible',
  ],
  es: [
    'Estado',
    'Servicios',
    'Última publicación',
    'Incidente notificado',
    'Aviso de mantenimiento',
    'Último informe',
    'Leyenda',
    'Sin publicaciones visibles',
  ],
} as const;
const readerCss = `
 *{box-sizing:border-box}
 body{margin:0;background:#f7f8f6;color:#192b26;font:1rem/1.55 system-ui,sans-serif;overflow-wrap:anywhere}
 .wrap,main,footer{width:min(59rem,91%);margin:auto}
 header{border-bottom:1px solid #dce4de}
 .wrap,nav,.heading,.meta,.line,.range,footer,.summary,.legend{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:.65rem 1rem}
 .wrap{padding:.85rem 0}
 .identity{display:flex;align-items:center;gap:.65rem;font-weight:700;letter-spacing:-.025em}
 .mark{display:inline-flex;align-items:center;justify-content:center;flex:none;gap:3px;width:1.7rem;height:1.7rem;background:var(--accent);border-radius:.45rem}
 .mark i{width:2px;height:.57rem;background:white;border-radius:4px}
 .mark i:nth-child(2){height:1rem}.mark i:last-child{height:.76rem}
 a,summary{color:var(--accent);text-underline-offset:.24em}
 :focus-visible{outline:3px solid var(--accent);outline-offset:4px}
 .skip:not(:focus){position:absolute;clip-path:inset(50%);width:1px;height:1px;overflow:hidden}
 nav{gap:.2rem;font-size:.88rem;font-weight:550}
 nav a{padding:.55rem .74rem;text-decoration:none;border-radius:.48rem}
 nav a:hover,nav a[aria-current]{background:#e6eee8;box-shadow:inset 0 -2px var(--accent)}
 nav a[aria-current]{font-weight:680}
 .code{display:none}
 h1,h2,h3,p,ul{margin:0}
 h1{font-size:clamp(1.86rem,3.7vw,2.76rem);line-height:1.12;letter-spacing:-.055em}
 h2,h3{font-size:1.2rem;line-height:1.35;letter-spacing:-.026em}
 h3{font-size:1.04rem}
 main{padding-top:clamp(1.75rem,4vw,3.25rem)}
 .summary,.sheet,article{background:white;border:1px solid #dce4de;border-radius:.8rem;padding:clamp(1rem,2.5vw,1.55rem);box-shadow:0 2px 3px #142f2b03}
 .summary{margin-top:1.3rem;background:var(--wash,#eef2ef);border-color:var(--edge,#dae3de)}
 .summary .kind{font-size:1.1rem;background:none;padding:0;color:var(--ink,#354941)}
 .summary .kind::before{width:.72rem;height:.72rem}
 .summary a,.summary time{display:block;font-size:.9rem;font-weight:580}
 .summary time{color:#233931}
 .summary small,.line small{display:block}
 .heading{margin:2rem 0 .85rem;scroll-margin:1rem}
 small,time,.range,footer{color:#51605b;font-size:.84rem;font-variant-numeric:tabular-nums}
 ul{list-style:none;padding:0}
 li+li{border-top:1px solid #dfe6e1;margin-top:1.18rem;padding-top:1.16rem}
 .line>span:first-child{flex:1 1 8rem}
 .line time{display:block;margin-top:.13rem}
 .line a{text-decoration:none}
 .line a:hover{text-decoration:underline}
 .kind{display:inline-flex;align-items:center;gap:.4rem;font-size:.84rem;font-weight:620;color:var(--ink,#44534e);background:var(--wash,#eff2f0);padding:.2rem .65rem;border-radius:2rem}
 .kind::before{content:"";width:.5rem;height:.5rem;border-radius:50%;background:var(--tone,#84968e)}
 .incident{--tone:#ba4835;--wash:#fdf0ec;--ink:#8f3523;--edge:#edcec2}
 .maintenance{--tone:#b07a1c;--wash:#fdf6e7;--ink:#795014;--edge:#eaddbc}
 .resolved{--tone:#238363;--wash:#e5f5ed;--ink:#15523e}
 .notice{--tone:#486b95;--wash:#ecf3fa;--ink:#345377}
 .legend{justify-content:start;margin:.6rem 0}
 summary{font-weight:600;font-size:.9rem;cursor:pointer;padding:.35rem 0}
 .key{margin:.25rem 0 .65rem}
 .summary .shortcuts{display:flex;gap:.9rem;flex-wrap:wrap;margin-top:.28rem}
 .additional{padding:0;margin:0 0 .9rem}
 .additional a{display:block;width:fit-content;padding:.42rem 0}
 .context{display:block;line-height:1.5}
 .heading:has(+.context){margin-bottom:.6rem}
 .sheet li:has(.days) .calendar summary{padding-bottom:0}
 .key summary{width:fit-content}
 .days{display:grid;grid-template-columns:repeat(30,minmax(0,1fr));gap:clamp(2px,.32vw,4px);margin:.68rem 0 .35rem}
 .days i{height:1.3rem;background:var(--tone,#e2e8e4);border-radius:3px}
 .calendar{margin-top:.3rem}
 .calendar a{display:block;border-top:1px solid #e3e9e5;padding:.6rem 0;text-decoration:none}
 .calendar a:hover{text-decoration:underline}
 article{scroll-margin:1rem;margin-bottom:.8rem;border-left:3px solid var(--tone)}
 article:target{outline:2px solid var(--accent);outline-offset:2px}
 .meta{margin-bottom:.65rem}
 article>small{display:block;margin-top:1rem;padding-top:.75rem;border-top:1px solid #e3e9e5}
 article p{white-space:pre-wrap;line-height:1.64;max-width:74ch}
 footer{padding:2.3rem 0}
 @media(max-width:40rem){.code{display:inline}.name{display:none}.wrap{gap:.35rem}nav{justify-content:start}nav a{padding:.55rem .45rem}.range,li time{font-size:.76rem}.days i{height:1.1rem}.line{gap:.45rem}.kind{font-size:.8rem}.wrap nav:last-of-type:not(:first-of-type){gap:0}.wrap a[hreflang]{padding:.5rem .47rem;font-size:.81rem}.summary{gap:.8rem}.heading{margin-top:1.55rem}}
`;
const day = 86400000;
function calendar(items: Notice[], l: Language, first: Notice | undefined) {
  if (!first || !items.length) return '';
  const end = Math.floor(first.at / day),
    start = end - 29;
  const label = dayLabels.get(l)!.format;
  const marks = new Map<number, Kind>();
  for (const item of items) {
    const slot = Math.floor(item.at / day) - start;
    if (slot < 0 || slot >= 30) continue;
    const old = marks.get(slot);
    if (!old || kinds.indexOf(item.kind) < kinds.indexOf(old)) marks.set(slot, item.kind);
  }
  if (!marks.size) return '';
  const cells = Array.from({ length: 30 }, (_, i) => {
    const kind = marks.get(i);
    return kind
      ? `<i class="${kind}" title="${label((start + i) * day)} · ${words[l][4 + kinds.indexOf(kind)]}"></i>`
      : '<i></i>';
  });
  return `<div class="days" aria-hidden="true">${cells.join('')}</div><div class="range"><span>${label(start * day)}</span><span>${label(first.at)}</span></div>`;
}
function activityKey(l: Language, measured: boolean) {
  return `<details class="key"><summary>${headings[l][6]}</summary>
    <div class="legend">${kinds.map((kind, i) => `<span class="kind ${kind}">${words[l][4 + i]}</span>`).join('')}<span class="kind">${headings[l][7]}</span></div>
    <small>${measured ? { en: 'These bars mark published reports only.', tr: 'Bu şeritler yalnızca yayımlanan duyuruları gösterir.', de: 'Diese Balken zeigen nur veröffentlichte Meldungen.', fr: 'Ces barres indiquent uniquement les publications.', es: 'Estas barras muestran solo avisos publicados.' }[l] : activity[l][1]}</small></details>`;
}
function renderReports(s: Snapshot, l: Language, monitored: string) {
  const w = words[l],
    h = headings[l],
    date = dates.get(l)!.format;
  const tag = (n: Notice) => `<span class="kind ${n.kind}">${w[4 + kinds.indexOf(n.kind)]}</span>`;
  const time = (at: number) => `<time datetime="${new Date(at).toISOString()}">${date(at)} UTC</time>`;
  const measured = !!s.data?.components.some((component) => component.monitoringSince !== undefined);
  const latest = new Map<string, Notice>();
  const entries = new Map<string, Notice[]>();
  for (const n of s.items) {
    for (const label of n.affected ?? [n.service]) {
      if (n.kind !== 'notice' && (!n.current || n.current.includes(label)) && !latest.has(label)) latest.set(label, n);
      if (!entries.has(label)) entries.set(label, []);
      entries.get(label)!.push(n);
    }
  }
  const priority = (name: string) => kinds.indexOf(latest.get(name)?.kind ?? 'notice');
  const ordered = s.services.toSorted(
    (a, b) => priority(a) - priority(b) || (latest.get(b)?.id ?? 0) - (latest.get(a)?.id ?? 0)
  );
  const active = latest.get(ordered[0]!);
  const lead = active && ['incident', 'maintenance'].includes(active.kind) ? active : undefined;
  const first = lead ?? s.items[0];
  const affected = ordered.filter((name) => priority(name) < 2 && latest.get(name) !== lead);
  const counted = (n: number, other: boolean) => {
    const singular = {
      en: ['Update', 'Other affected service'],
      tr: ['Duyuru', 'Etkilenen diğer hizmet'],
      de: ['Meldung', 'Weiterer betroffener Dienst'],
      fr: ['Publication', 'Autre service concerné'],
      es: ['Aviso', 'Otro servicio afectado'],
    };
    const label =
      new Intl.PluralRules(l).select(n) === 'one' ? singular[l][Number(other)] : other ? description[l][1] : w[1];
    return label + ' (' + new Intl.NumberFormat(l).format(n) + ')';
  };
  const others = affected.length
    ? `<details class="additional"><summary>${counted(affected.length, true)}</summary>${affected.map((name) => `<a href="#n-${latest.get(name)!.id}">${esc(name)} · ${tag(latest.get(name)!)}</a>`).join('')}</details>`
    : '';
  const summary = lead
    ? h[lead.kind === 'incident' ? 3 : 4] + ' · ' + esc(ordered[0]!)
    : first
      ? h[5] + ' · ' + esc(first.service) + ' · ' + w[4 + kinds.indexOf(first.kind)]
      : w[2];
  const services = ordered
    .map((name) => {
      const last = latest.get(name);
      const status = last
        ? `<a href="#n-${last.id}" aria-label="${activity[l][2]} · ${esc(name)} · ${w[4 + kinds.indexOf(last.kind)]}">${tag(last)}</a>`
        : `<span class="kind">${w[3]}</span>`;
      const rows = entries.get(name) ?? [];
      const links = rows.map(
        (n, i) => `<a href="#n-${n.id}">${tag(n)} ${esc(name)} · ${date(n.at)} UTC · #${rows.length - i}</a>`
      );
      const detail = rows.length
        ? `<details class="calendar"><summary aria-label="${counted(rows.length, false)} · ${esc(name)}">${counted(rows.length, false)}</summary>${links.join('')}</details>`
        : '';
      return `<li><div class="line"><span><strong>${esc(name)}</strong>${last ? time(last.at) : ''}</span>${status}</div>${calendar(rows, l, s.items[0])}${detail}</li>`;
    })
    .join('');
  const report = (
    n: Notice
  ) => `<article class="${n.kind}" id="n-${n.id}"><div class="meta"><h3>${esc(n === lead ? ordered.filter((name) => latest.get(name) === lead).join(' · ') : (n.affected?.join(' · ') ?? n.service))}</h3>${tag(n)}</div><p>${esc(n.translations[l]!)}</p>
    <small>${time(n.at)}${n.edited > n.at ? ' · ' + w[9] + ' ' + time(n.edited) : ''}</small></article>`;
  const remaining = s.items.filter((n) => n !== lead);
  const published = first?.at;
  const when = lead
    ? ({ en: 'Reported', tr: 'Bildirim zamanı', de: 'Gemeldet', fr: 'Signalé le', es: 'Notificado' } as const)[l]
    : h[2];
  const more = lead && remaining.length ? `<a href="#history">${description[l][2]} ↓</a>` : '';
  return `<div class="summary ${lead?.kind ?? ''}"><div><span class="kind">${summary}</span>
    <div class="shortcuts"><a href="#services">${w[8]} ↓</a>${more}</div></div><div><small>${published !== undefined ? when : w[10]}</small>${published !== undefined ? time(published) : ''}</div></div>
    ${lead ? `<h2 class="heading" id="updates">${w[1]}</h2>${others}${report(lead)}` : ''}
    ${monitored}<section id="services"><div class="heading"><h2>${h[1]}</h2><small>${w[10]}</small></div>${first ? (measured ? '' : `<small class="context">${description[l][0]}</small>`) + activityKey(l, measured) : ''}<div class="sheet"><ul>${services}</ul></div></section>
    ${remaining.length ? `<h2 class="heading" id="${lead ? 'history' : 'updates'}">${lead ? description[l][2] : w[1]}</h2>${remaining.map(report).join('')}` : ''}`;
}
export function renderSnapshot(
  s: Snapshot,
  l: Language,
  now = s.data?.generated ?? 0,
  archive?: { body: string; query: URLSearchParams }
) {
  const href = (code: Language) => {
    if (!archive) return '/?lang=' + code;
    const params = new URLSearchParams(archive.query);
    params.set('lang', code);
    return esc('/history?' + params);
  };
  const home = archive ? '/?lang=' + l : '';
  const nav = s.data
    ? `<a href="/history?lang=${l}"${archive ? ' aria-current="page"' : ''}>${historyLabel(l)}</a>`
    : '';

  const w = words[l],
    h = headings[l];
  const subscribe =
    s.subscribe && s.page && s.binding
      ? `<a href="https://subscribe.uptimefinch.com/p/${esc(s.page)}/subscribe?binding=${s.binding}&amp;lang=${l}" rel="noreferrer">${{ en: 'Subscribe', tr: 'Abone ol', de: 'Abonnieren', fr: 'S’abonner', es: 'Suscribirse' }[l]}</a>`
      : '';
  const languageLinks = s.languages
    .map(
      (code) =>
        `<a lang="${code}" aria-label="${code.toUpperCase()} · ${languages[code]}" hreflang="${code}" href="${href(code)}" ${code === l ? 'aria-current="page"' : ''}><span class="name">${languages[code]}</span><span class="code">${code.toUpperCase()}</span></a>`
    )
    .join('');
  const title = l === 'tr' ? esc(s.title) + ' hizmet durumu' : esc(s.title) + ' · ' + w[0];
  const monitored = s.data && !archive ? measurements(s as Published, l, present(s as Published, now), now) : '';
  const body = archive?.body ?? `<h1>${title}</h1>${renderReports(s, l, monitored)}`;
  return `<!doctype html><html lang="${l}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(s.title)} · ${archive ? historyLabel(l) : w[0]}</title>
    <style>body{--accent:${colors[s.color]}}${readerCss}${s.data ? historyCss : ''}</style></head><body>
    <a class="skip" href="#main">${w[0]} ↓</a><header><div class="wrap"><strong class="identity"><span class="mark" aria-hidden="true"><i></i><i></i><i></i></span>${esc(s.title)}</strong>
    <nav aria-label="${w[0]}"><a href="${home}#main">${h[0]}</a><a href="${home}#services">${h[1]}</a>${s.items.length ? `<a href="${home}#updates">${w[1]}</a>` : ''}${nav}${subscribe}</nav>
    ${s.languages.length > 1 ? `<nav aria-label="${{ en: 'Language', tr: 'Dil', fr: 'Langue', de: 'Sprache', es: 'Idioma' }[l]}">${languageLinks}</nav>` : ''}</div></header>
    <main id="main" tabindex="-1">${body}</main>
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
type Rendered = { html: string; tag: string; refresh: number };
type Projection = { snapshot: Snapshot; views: Map<string, Rendered> };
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
        (!n.affected ||
          (Array.isArray(n.affected) &&
            n.affected.includes(n.service) &&
            new Set(n.affected).size === n.affected.length &&
            n.affected.every((x) => s.services.includes(x)))) &&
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
export function validSnapshot(snapshot: Snapshot, host: string) {
  return (
    ((snapshot.page === undefined && snapshot.binding === undefined) ||
      (/^p[a-f0-9]{32}$/u.test(snapshot.page ?? '') &&
        Number.isSafeInteger(snapshot.binding) &&
        snapshot.binding! > 0)) &&
    !(
      snapshot.host !== host ||
      !Number.isSafeInteger(snapshot.expires) ||
      !Object.hasOwn(colors, snapshot.color) ||
      !Array.isArray(snapshot.languages) ||
      !snapshot.languages.includes(snapshot.primary) ||
      new Set(snapshot.languages).size !== snapshot.languages.length ||
      !snapshot.languages.every((l) => locales.includes(l)) ||
      !validContent(snapshot) ||
      !screened(snapshot)
    )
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
      if (cache.size >= 8) cache.delete(cache.keys().next().value!);
      entry = readFile(path, 'utf8').then(async (text) => {
        const root = JSON.parse(text) as Snapshot;
        const blocks = await Promise.all(
          pointers(root).map(async (hash) => {
            const file = blockPath(directory, host, hash);
            const meta = await stat(file);
            if (!meta.isFile() || meta.size > blockLimit) throw Error('Invalid history block');
            return decodeBlock(await readFile(file, 'utf8'), hash, root);
          })
        );
        const snapshot = hydrate(root, blocks);
        if (!validSnapshot(snapshot, host)) throw new Error('Invalid snapshot');
        return { snapshot, views: new Map<string, Rendered>() };
      });
      cache.set(key, entry);
      entry.catch(() => cache.delete(key));
    }
    const value = await entry;
    // A withdrawal or host replacement racing an async block read wins too.
    const current = await stat(path, { bigint: true });
    if (current.ino !== file.ino || current.ctimeNs !== file.ctimeNs || current.size !== file.size)
      throw Error('Projection changed');
    return value;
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
export function reader(directory: string, clock = Date.now, hosts?: readonly string[], subscriberReady = () => true) {
  const app = new Hono();
  const limit = readBudget();
  const load = snapshots(directory),
    clients = budget(5, 35, 8000),
    sites = budget(100, 200, 1000),
    global = budget(400, 600, 1);
  app.use('*', async (c, next) => {
    c.header('Cache-Control', 'no-store');
    c.header(
      'Content-Security-Policy',
      "default-src 'none';style-src 'unsafe-inline';frame-ancestors 'none';base-uri 'none';form-action " +
        (c.req.path === '/history' ? "'self'" : "'none'")
    );
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('Referrer-Policy', 'no-referrer');
    await next();
  });
  // The public hostname digest is a lookup hint only. Resolve it exclusively
  // against admission and a fresh snapshot, without any subscriber storage.
  const destinations = new Map((hosts ?? []).map((host) => [createHash('sha256').update(host).digest('hex'), host]));
  const returns = budget(2, 10, 2000);
  app.get('/return/:site/:page', async (c) => {
    if ((c.req.header('host') ?? new URL(c.req.url).host) !== 'subscribe.uptimefinch.com') return c.notFound();
    const host = destinations.get(c.req.param('site'));
    if (!host || !admittedHost(host, hosts)) return c.notFound();
    let client;
    try {
      client = networkKey(c.req.header('x-real-ip') ?? '127.0.0.1');
    } catch {
      return c.text('Invalid address', 403);
    }
    if (!returns(client, Date.now()) || !global('', Date.now())) {
      c.header('Retry-After', '1');
      return c.text('Too many requests', 429);
    }
    const lang = c.req.query('lang');
    try {
      const { snapshot } = await load(host);
      if (snapshot.page === c.req.param('page') && snapshot.expires > clock()) {
        const selected = snapshot.languages.find((l) => l === lang) ?? snapshot.primary;
        return c.redirect('https://' + snapshot.host + '/?lang=' + selected, 303);
      }
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') failure(e);
    }
    return c.redirect('https://uptimefinch.com/' + (lang === 'tr' ? 'tr.html' : ''), 303);
  });
  app.on('GET', ['/', '/history', '/v1/status', '/v1/updates'], async (c) => {
    const json = c.req.path.startsWith('/v1/');
    const archive = c.req.path === '/history';
    if (c.req.url.length > 4096) return json ? apiError(c, 400) : c.text('Invalid request', 400);
    const raw = c.req.header('host') ?? new URL(c.req.url).host;
    const host = admittedHost(raw, hosts);
    if (!host) return json ? apiError(c, 404) : c.notFound();
    const now = Date.now();
    let client;
    try {
      client = networkKey(c.req.header('x-real-ip') ?? '127.0.0.1');
    } catch {
      return json ? apiError(c, 403) : c.text('Invalid address', 403);
    }
    const retry = json ? limit(host, client, clock()) : 0;
    if (retry || (!json && !clients(client, now)) || !sites(host, now) || !global('', now)) {
      c.header('Retry-After', String(retry || 1));
      return json ? apiError(c, 429) : c.text('Too many requests', 429);
    }
    const requested = c.req.query('lang') ?? c.req.header('accept-language')?.slice(0, 2).toLowerCase();
    let language = locales.find((l) => l === requested) ?? 'en';
    c.header('Vary', 'Accept-Language');
    try {
      const { snapshot, views } = await load(host);
      const readAt = clock();
      const s = snapshot.data ? atTime(snapshot as Published, readAt) : snapshot;
      if (json) {
        if (!s.data || s.expires <= readAt || s.data.generated > readAt) return apiError(c, 503);
        return api(c, s as Published, readAt, present(s as Published, readAt));
      }
      language = locales.find((code) => code === requested && s.languages.includes(code)) ?? s.primary;
      if (s.expires > readAt && (!s.data || s.data.generated <= readAt)) {
        if (archive && (!s.data || (c.req.query('lang') !== undefined && language !== requested))) return c.notFound();
        const subscribe = !!s.subscribe && subscriberReady();
        if (archive) {
          const query = new URL(c.req.url).searchParams;
          const { status, body } = history(s as Published, language, readAt, query);
          return c.html(
            renderSnapshot({ ...s, subscribe }, language, readAt, {
              body,
              query: status === 200 ? query : new URLSearchParams(),
            }),
            status
          );
        }
        const viewKey = language + Number(subscribe);
        let view = views.get(viewKey);
        if (!view || (s.data && readAt >= view.refresh)) {
          const html = renderSnapshot({ ...s, subscribe }, language, readAt);
          const hash = createHash('sha256')
            .update(
              JSON.stringify([
                host,
                s.page,
                s.binding,
                s.version,
                s.data?.generation,
                s.data?.epoch,
                s.expires,
                language,
                html,
              ])
            )
            .digest('base64url');
          const deadlines = s.data
            ? [
                s.data.pendingFrom === undefined ? undefined : s.data.pendingFrom + 120001,
                ...s.data.live.flatMap((x) => [
                  x.until,
                  ...[x.regions?.a, x.regions?.b].map((r) =>
                    r?.observedAt == null ? undefined : r.observedAt + 240000
                  ),
                ]),
                ...s.data.components.map((x) => x.monitoringSince),
                present(s as Published, readAt).expiresAt,
              ]
            : [];
          const refresh = Math.min(
            s.expires,
            readAt + 30000,
            (Math.floor(readAt / day) + 1) * day,
            ...deadlines.filter((n): n is number => n !== undefined && n > readAt)
          );
          view = { html, refresh, tag: '"' + hash + '"' };
          views.set(viewKey, view);
        }
        c.header('ETag', view.tag);
        c.header('Cache-Control', 'private, no-cache, must-revalidate');
        if (c.req.header('if-none-match') === view.tag) return c.body(null, 304);
        return c.html(view.html);
      }
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') {
        if (!hosts) return json ? apiError(c, 404) : c.notFound();
      } else failure(e);
    }
    if (json) return apiError(c, 503);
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
