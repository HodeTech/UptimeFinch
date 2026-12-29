import { defaultDesign, type Design } from './branding/design.ts';
import { designCss, illustration } from './branding/reader-style.ts';
import { preferredLanguage } from '../lib/language.ts';
import { details, plannedLabel, windowStatus, validStage, type Edition } from './editorial/display.ts';
import { threadTarget } from './reader-data/history-query.ts';
import { readThread } from './editorial/timeline.ts';
import { readVariant } from './branding/variant.ts';
import { serviceLabel, serviceList } from './reader-data/display.ts';
import { copy } from './reader-data/history-copy.ts';
import { api, apiError, matchesValidator } from './reader-data/api.ts';
import { readBudget } from './reader-data/budget.ts';
import { blockPath, blockLimit, decodeBlock, hydrate, pointers } from './reader-data/blocks.ts';
import { history, historyCss, historyLabel, measurements } from './reader-data/history.ts';
import { screened } from './reader-data/verify.ts';
import { atTime, present } from './reader-data/presentation.ts';
import type { Published } from './reader-data/types.ts';
import { failure } from './telemetry.ts';
import { hostnameFromHostHeader } from '../domain/domains.ts';
import { Hono, type Context } from 'hono';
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
  story?: import('./editorial/display.ts').Stage;
  report?: string;
  event?: string;
  revision?: number;
  wasCorrected?: 0 | 1;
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
  brand?: { design?: Design; logo?: string; alt: string; hideBadge: boolean; ordered?: boolean; groups: Record<string, string> };
  labels?: Record<string, Partial<Record<Language, string>>>;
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
 header{background:white;border-bottom:1px solid #dce4de}
 .wrap,nav,.heading,.meta,.line,.range,footer,.summary,.legend{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:.65rem 1rem}
 .wrap{padding:.75rem 0}
 .identity{display:flex;align-items:center;gap:.65rem;font-weight:700;letter-spacing:-.025em;max-width:100%}
 .identity img{flex:none;object-fit:contain}
 .mark{display:inline-flex;align-items:center;justify-content:center;flex:none;gap:3px;width:1.7rem;height:1.7rem;background:var(--accent);border-radius:.45rem}
 .mark i{width:2px;height:.57rem;background:white;border-radius:4px}
 .mark i:nth-child(2){height:1rem}.mark i:last-child{height:.76rem}
 a,summary{color:var(--accent);text-underline-offset:.24em}
 :focus-visible{outline:3px solid var(--accent);outline-offset:4px}
 .skip:not(:focus){position:absolute;clip-path:inset(50%);width:1px;height:1px;overflow:hidden}
 nav{gap:.2rem;font-size:.91rem;font-weight:550}
 nav a{padding:.65rem .74rem;text-decoration:none;border-radius:.48rem}
 nav a:hover,nav a[aria-current]{background:#e6eee8;box-shadow:inset 0 -2px var(--accent)}
 nav a[aria-current]{font-weight:680}
 .code{display:none}
 h1,h2,h3,h4,p,ul{margin:0}
 h1{font-size:clamp(1.75rem,3.35vw,2.5rem);line-height:1.16;letter-spacing:-.04em;text-wrap:balance}
 h2,h3,h4{font-size:1.2rem;line-height:1.35;letter-spacing:-.026em}
 h3,h4{font-size:1.04rem}
 main{padding-top:clamp(1.75rem,4vw,3.25rem)}
 .summary,.sheet,article{background:white;border:1px solid #dce4de;border-radius:.8rem;padding:clamp(1rem,2.5vw,1.55rem);box-shadow:0 2px 3px #142f2b03}
 .summary{margin-top:1.3rem;background:var(--wash,#eef2ef);border-color:var(--edge,#dae3de)}
 .summary .kind{font-size:1.1rem;background:none;padding:0;color:var(--ink,#354941)}
 .summary .kind::before{width:.72rem;height:.72rem}
 .kind::before{flex:none}
 section[id]{scroll-margin-block:1.25rem}
 .summary a,.summary time{display:block;font-size:.9rem;font-weight:580}
 .summary time{color:#233931}
 .summary small,.line small{display:block}
 .heading{margin:2rem 0 .85rem;scroll-margin:1rem}
 small,time,.range,footer{color:#51605b;font-size:.84rem;font-variant-numeric:tabular-nums}
 ul{list-style:none;padding:0}
 li+li{border-top:1px solid #dfe6e1;margin-top:1.18rem;padding-top:1.16rem}
 .line>span:first-child{flex:1 1 8rem}
 .line time{display:block;margin-top:.13rem}
 .service-reports{display:block;width:fit-content;padding:.3rem 0;font-size:.88rem;text-decoration:underline}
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
 .summary+.context{margin-top:.8rem}
 .heading:has(+.context){margin-bottom:.6rem}
 .sheet li:has(.days) .calendar summary{padding-bottom:0}
 .key summary{width:fit-content}
 .days{display:grid;grid-template-columns:repeat(30,minmax(0,1fr));gap:clamp(2px,.32vw,4px);margin:.68rem 0 .35rem}
 .days i{height:1.3rem;background:var(--tone,#e2e8e4);border-radius:3px}
 .calendar{margin-top:.3rem}
 .calendar a{display:block;border-top:1px solid #e3e9e5;padding:.6rem 0;text-decoration:none}
 .calendar a:hover{text-decoration:underline}
 .stage{display:grid;gap:.4rem;padding-block:.7rem;line-height:1.5;font-size:.93rem}
 .timeline{padding-inline-start:1.65rem}.timeline li{background:white;border-left:3px solid var(--accent);padding:.55rem 1rem;margin-bottom:.9rem;line-height:1.55}.timeline p{white-space:pre-wrap}
 article{scroll-margin:1rem;margin-bottom:.8rem;border-left:3px solid var(--tone)}
 article:target{outline:2px solid var(--accent);outline-offset:2px}
 .meta{margin-bottom:.65rem}
 article>small{display:block;margin-top:1rem;padding-top:.75rem;border-top:1px solid #e3e9e5}
 article p{white-space:pre-wrap;line-height:1.64;max-width:74ch}
 .sheet h3.group{margin-bottom:.9rem;color:var(--accent)}
 .sheet ul+h3.group{margin-top:1.8rem;border-top:1px solid #dfe6e1;padding-top:1.2rem}
 .sheet ul+ul{margin-top:1.5rem}
 footer{padding:1rem 0 2rem;border-top:1px solid #dce4de;margin-top:2rem}
 footer a,article>small a{display:inline-block;padding-block:.4rem}
 @media(max-width:40rem){
  .code{display:inline}.name{display:none}
  .wrap{gap:.35rem;padding-bottom:.35rem}
  nav{justify-content:start;max-width:100%}
  nav a{padding:.7rem .42rem;font-size:.87rem}
  .wrap nav:first-of-type{order:1;flex-basis:100%;border-top:1px solid #edf0ee}
  .wrap nav+nav{margin-left:auto;gap:0}
  .wrap a[hreflang]{padding:.58rem .48rem;font-size:.81rem}
  .range,li time{font-size:.8rem}.days i{height:1.1rem}.line{gap:.45rem}
  .kind{font-size:.84rem}.summary{gap:.8rem}.heading{margin-top:1.55rem}
  footer{gap:.4rem 1rem;margin-top:1.5rem}
 }
`;
const statusCss = readerCss + historyCss + designCss +
  Object.entries(colors).map(([name, color]) => 'body.palette-' + name + '{--accent:' + color + '}').join('') +
  '.reader-error main{padding-top:12vh}.reader-error h1{margin:1.2rem 0}';
export function statusStyles(c: Context) {
  return c.body(statusCss, 200, { 'Content-Type': 'text/css; charset=utf-8', 'Cache-Control': 'public, max-age=300' });
}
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
const reportedAt = (n: Notice) => n.story?.at ?? n.at;
const newest = (a: Notice, b: Notice) => reportedAt(b) - reportedAt(a);
function hasPriority(n: Notice, label: string, prior?: Notice) {
  if (n.story?.stage === 'scheduled' || n.kind === 'notice') return false;
  if (n.current && !n.current.includes(label)) return false;
  return !prior || (!!n.current && kinds.indexOf(n.kind) < kinds.indexOf(prior.kind));
}
function reportsByService(s: Snapshot) {
  const latest = new Map<string, Notice>();
  const entries = new Map<string, Notice[]>();
  for (const n of s.items) {
    for (const label of n.affected ?? [n.service]) {
      if (hasPriority(n, label, latest.get(label))) latest.set(label, n);
      if (!entries.has(label)) entries.set(label, []);
      entries.get(label)!.push(n);
    }
  }
  return { entries, latest };
}
function groupReports(s: Snapshot) {
  const { entries, latest } = reportsByService(s);
  // A resolved report is a useful fallback, never a barrier to a concurrent incident.
  for (const [label, reports] of entries) {
    if (latest.has(label)) continue;
    const closed = reports.filter((n) => n.story?.stage === 'resolved').sort(newest)[0];
    if (closed) latest.set(label, closed);
  }
  const priority = (name: string) => kinds.indexOf(latest.get(name)?.kind ?? 'notice');
  const ordered = s.services.toSorted(
    (a, b) => priority(a) - priority(b) || (latest.get(b)?.id ?? 0) - (latest.get(a)?.id ?? 0)
  );
  const active = latest.get(ordered[0]!);
  const lead = active && ['incident', 'maintenance'].includes(active.kind) ? active : undefined;
  const first = lead ?? s.items.filter((n) => n.story?.stage !== 'scheduled').sort(newest)[0] ?? s.items[0];
  const affected = ordered.filter((name) => priority(name) < 2 && latest.get(name) !== lead);
  return { ordered, latest, entries, lead, first, affected };
}
function reportSummary(first: Notice | undefined, lead: Notice | undefined, name: string, l: Language, now: number) {
  const h = headings[l],
    w = words[l];
  if (first?.story?.stage === 'scheduled') return windowStatus(first.story, l, now) + ' · ' + esc(name);
  if (lead?.story?.ends && lead.story.ends <= now) return windowStatus(lead.story, l, now) + ' · ' + esc(name);
  if (lead) return h[lead.kind === 'incident' ? 3 : 4] + ' · ' + esc(name);
  if (first) return h[5] + ' · ' + esc(name) + ' · ' + w[4 + kinds.indexOf(first.kind)];
  return w[2];
}
function countLabel(l: Language, n: number, other: boolean) {
  const singular = {
    en: ['Update', 'Other affected service'],
    tr: ['Duyuru', 'Etkilenen diğer hizmet'],
    de: ['Meldung', 'Weiterer betroffener Dienst'],
    fr: ['Publication', 'Autre service concerné'],
    es: ['Aviso', 'Otro servicio afectado'],
  };
  let label = other ? description[l][1] : words[l][1];
  if (new Intl.PluralRules(l).select(n) === 'one') label = singular[l][Number(other)];
  return label + ' (' + new Intl.NumberFormat(l).format(n) + ')';
}
function manualContext(l: Language, measured: boolean) {
  const hint = measured ? '' : '<small class="context">' + description[l][0] + '</small>';
  return hint + activityKey(l, measured);
}
function upcomingWindow(n: Notice, now: number) {
  return n.story?.stage === 'scheduled' && n.story.begins !== undefined && n.story.begins > now;
}
function reportSections(
  s: Snapshot,
  l: Language,
  now: number,
  lead: Notice | undefined,
  others: string,
  report: (n: Notice) => string
) {
  const upcoming = s.items.filter((n) => upcomingWindow(n, now)).sort((a, b) => a.story!.begins! - b.story!.begins!);
  const planned = upcoming.length
    ? `<section aria-labelledby="planned"><h2 class="heading" id="planned">${plannedLabel[l]}</h2>${upcoming.map(report).join('')}</section>`
    : '';
  const current = s.items.filter((n) => n !== lead && n.story && n.story.stage !== 'scheduled' && n.current?.length);
  const remaining = s.items.filter((n) => n !== lead && !upcoming.includes(n) && !current.includes(n));
  const w = words[l];
  const more = lead && remaining.length ? `<a href="#history">${description[l][2]} ↓</a>` : '';
  const heading = `<h2 class="heading" id="updates">${w[1]}</h2>`;
  const highlight = lead ? heading + others + report(lead) : '';
  const currentHeading = current.length && !lead && !remaining.length ? heading : '';
  const updateSection = lead ? 'history' : 'updates';
  const updateTitle = lead ? description[l][2] : w[1];
  const previous = remaining.length
    ? `<h2 class="heading" id="${updateSection}">${updateTitle}</h2>${remaining.map(report).join('')}`
    : '';
  return { planned, previous, more, updates: highlight + currentHeading + current.map(report).join('') };
}
function renderReports(s: Snapshot, l: Language, monitored: string, now: number, title: string) {
  const w = words[l],
    h = headings[l],
    date = dates.get(l)!.format;
  const tag = (n: Notice) => `<span class="kind ${n.kind}">${w[4 + kinds.indexOf(n.kind)]}</span>`;
  const time = (at: number) => `<time datetime="${new Date(at).toISOString()}">${date(at)} UTC</time>`;
  const measured = !!s.data?.components.some((component) => component.monitoringSince !== undefined);
  const components = new Map(s.data?.components.map((c) => [c.label, c]));
  const display = (name: string) => {
    const service = components.get(name);
    return service ? serviceLabel(s, service, l) : name;
  };
  const text = copy(l);
  const { ordered, latest, entries, lead, first, affected } = groupReports(s);
  const counted = (n: number, other: boolean) => countLabel(l, n, other);
  const extraLinks = affected
    .map((name) => {
      const n = latest.get(name)!;
      return `<a href="#n-${n.id}">${esc(display(name))} · ${tag(n)}</a>`;
    })
    .join('');
  const others = affected.length
    ? `<details class="additional"><summary>${counted(affected.length, true)}</summary>${extraLinks}</details>`
    : '';
  const summary = reportSummary(first, lead, display(lead ? ordered[0]! : (first?.service ?? '')), l, now);
  const services = (s.brand?.ordered ? s.services : ordered).map((label) => {
    const last = latest.get(label);
    const name = display(label);
    const key = components.get(label)?.key;
    const historyLink = key
      ? `<a class="service-reports" href="/history?lang=${l}&amp;service=${key}&amp;view=reports#reports" aria-label="${text.reports} · ${esc(name)}">${text.reports} →</a>`
      : '';
    const status = last
      ? `<a href="#n-${last.id}" aria-label="${activity[l][2]} · ${esc(name)} · ${w[4 + kinds.indexOf(last.kind)]}">${tag(last)}</a>`
      : `<span class="kind">${w[3]}</span>`;
    const rows = entries.get(label) ?? [];
    const links = rows.map(
      (n, i) => `<a href="#n-${n.id}">${tag(n)} ${esc(name)} · ${date(n.at)} UTC · #${rows.length - i}</a>`
    );
    const detail = rows.length
      ? `<details class="calendar"><summary aria-label="${counted(rows.length, false)} · ${esc(name)}">${counted(rows.length, false)}</summary>${links.join('')}</details>`
      : '';
    return {
      group: key ? s.brand?.groups[key] : undefined,
      html: `<li><div class="line"><span><strong>${esc(name)}</strong>${last ? time(reportedAt(last)) : ''}</span>${status}</div>${historyLink}${calendar(rows, l, s.items[0])}${detail}</li>`,
    };
  });
  const archived = new Set(s.data?.reports.map((r) => r.id));
  const report = (n: Notice) => {
    const names =
      n === lead && !n.story ? ordered.filter((name) => latest.get(name) === lead) : (n.affected ?? [n.service]);
    const open = n.current?.length && (n.kind === 'incident' || n.kind === 'maintenance');
    const link =
      n.report && s.data && (archived.has(n.report) || open || n.story)
        ? ` · <a href="/history?lang=${l}&amp;report=${esc(n.report)}">${text.permalink}</a>`
        : '';
    return `<article class="${n.kind}" id="n-${n.id}"><div class="meta"><h3>${esc(names.map(display).join(' · '))}</h3>${tag(n)}</div>${n.story ? details(n.story, l, now, time) : ''}<p>${esc(n.translations[l]!)}</p>
      <small>${time(n.at)}${(n.wasCorrected ?? n.edited > n.at) ? ' · ' + w[9] + ' ' + time(n.edited) : ''}${link}</small></article>`;
  };
  const { planned, previous, more, updates } = reportSections(s, l, now, lead, others, report);
  const published = first && reportedAt(first);
  const when = lead
    ? ({ en: 'Reported', tr: 'Bildirim zamanı', de: 'Gemeldet', fr: 'Signalé le', es: 'Notificado' } as const)[l]
    : h[2];
  return `<div class="cover"><div><h1>${title}</h1><div class="summary ${lead?.kind ?? ''}"><div><span class="kind">${summary}</span>
    <div class="shortcuts"><a href="#services">${w[8]} ↓</a>${more}</div></div>${published !== undefined ? `<div><small>${when}</small>${time(published)}</div>` : ''}</div>
    </div>${illustration(s.brand?.design ?? defaultDesign, l)}</div>
    ${updates}
    ${monitored}${planned}<section id="services"><div class="heading"><h2>${h[1]}</h2>${first ? '<small>' + w[10] + '</small>' : ''}</div>${first ? manualContext(l, measured) : ''}<div class="sheet">${serviceList(services)}</div></section>
    ${previous}`;
}
function identityMark(s: Snapshot) {
  if (!s.brand?.logo) return '<span class="mark" aria-hidden="true"><i></i><i></i><i></i></span>';
  const alt = s.brand.alt === s.title ? '' : esc(s.brand.alt);
  const src = '/brand/' + esc(s.brand.logo);
  return `<img src="${src}/small" srcset="${src}/large 2x" alt="${alt}" width="44" height="44">`;
}

function footer(s: Snapshot, l: Language) {
  const w = copy(l);
  const help = 'https://uptimefinch.com/' + (l === 'tr' ? 'iletisim.html' : 'contact.html');
  const links = s.data
    ? `<a href="/?lang=${l}">↻ ${w.refresh}</a><a href="${help}" rel="help noreferrer">${w.help}</a>`
    : '';
  const enrollment = s.data && s.subscribe === false ? `<small>${w.enrollmentClosed}</small>` : '';
  return `<footer>${s.brand?.hideBadge ? '' : '<span>UptimeFinch</span>'}<span>${esc(s.host)}</span>${links}${enrollment}</footer>`;
}

export function renderSnapshot(
  s: Snapshot,
  l: Language,
  now = s.data?.generated ?? 0,
  archive?: { body: string; title?: string; localize?: (language: Language) => URLSearchParams }
) {
  const href = (code: Language) => {
    if (!archive) return '/?lang=' + code;
    const params = archive.localize?.(code) ?? new URLSearchParams();
    params.set('lang', code);
    return esc('/history?' + params);
  };
  const home = archive ? '/?lang=' + l : '';
  const selected = archive ? ' aria-current="page"' : '';
  const nav = s.data ? `<a href="/history?lang=${l}"${selected}>${historyLabel(l)}</a>` : '';
  const section = archive?.title ?? (archive ? historyLabel(l) : words[l][0]);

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
  let updates = '';
  if (s.items.some((n) => !upcomingWindow(n, now))) updates = `<a href="${home}#updates">${w[1]}</a>`;
  else if (s.items.length) updates = `<a href="${home}#planned">${plannedLabel[l]}</a>`;
  const body = archive?.body ?? renderReports(s, l, monitored, now, title);
  return `<!doctype html><html lang="${l}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(s.title)} · ${esc(section)}</title>
    <link rel="stylesheet" href="/status.css"></head><body class="palette-${s.color}" data-design="${esc(s.brand?.design ?? defaultDesign)}">
    <a class="skip" href="#main">${copy(l).skip}</a><header><div class="wrap"><strong class="identity">${identityMark(s)}<span>${esc(s.title)}</span></strong>
    <nav aria-label="${w[0]}"><a href="${home}#main"${archive ? '' : ' aria-current="page"'}>${h[0]}</a><a href="${home}#services">${h[1]}</a>${updates}${nav}${subscribe}</nav>
    ${s.languages.length > 1 ? `<nav aria-label="${{ en: 'Language', tr: 'Dil', fr: 'Langue', de: 'Sprache', es: 'Idioma' }[l]}">${languageLinks}</nav>` : ''}</div></header>
    <main id="main" tabindex="-1">${body}</main>
    ${footer(s, l)}</body></html>`;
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
type Rendered = { html: string; tag: string; refresh: number; rendered: number; reusable: boolean };
type Projection = {
  stamp: string;
  snapshot: Snapshot;
  views: Map<string, Rendered>;
  remember: (key: string, view: Rendered) => void;
};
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
        (!n.story || (validStage(n.story) && n.story.at === n.edited)) &&
        (!n.stale || (Array.isArray(n.stale) && n.stale.every((code) => !s.languages.includes(code)))) &&
        kinds.includes(n.kind) &&
        s.services.includes(n.service) &&
        (!n.affected ||
          (Array.isArray(n.affected) &&
            n.affected.includes(n.service) &&
            new Set(n.affected).size === n.affected.length &&
            n.affected.every((x) => s.services.includes(x)))) &&
        Number.isSafeInteger(n.at) &&
        n.at >= 0 &&
        (n.wasCorrected === undefined || n.wasCorrected === 0 || n.wasCorrected === 1) &&
        Number.isSafeInteger(n.edited) &&
        n.edited <= 8640000000000000 &&
        n.edited >= n.at &&
        s.languages.every(
          (l) =>
            typeof n.translations?.[l] === 'string' && !!n.translations[l]?.trim() && n.translations[l]!.length <= 1500
        )
    )
  );
}
function validContent(s: Snapshot) {
  return (
    Number.isSafeInteger(s.version) &&
    s.version > 0 &&
    typeof s.title === 'string' &&
    s.title.length <= 240 &&
    !!s.title.trim() &&
    Array.isArray(s.services) &&
    s.services.length > 0 &&
    s.services.length <= 50 &&
    new Set(s.services).size === s.services.length &&
    s.services.every((v) => typeof v === 'string' && v.length <= 240 && !!v.trim()) &&
    validItems(s)
  );
}
export function validSnapshot(snapshot: Snapshot, host: string) {
  return (
    !!snapshot &&
    ((snapshot.page === undefined && snapshot.binding === undefined) ||
      (/^p[a-f0-9]{32}$/u.test(snapshot.page ?? '') &&
        Number.isSafeInteger(snapshot.binding) &&
        snapshot.binding! > 0)) &&
    !(
      snapshot.host !== host ||
      !Number.isSafeInteger(snapshot.expires) ||
      typeof snapshot.color !== 'string' ||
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
// A full generation can contain a 4 MiB root and sixteen 1 MiB blocks.
// Bound serialized work separately from cache residency and request counts.
const generationBytes = 20 * 1024 * 1024;
const cacheBytes = 24 * 1024 * 1024;
class ReaderBusy extends Error {}
class ProjectionChanged extends Error {}
type Cached = { key: string; size: number; loading: Promise<Projection>; idle: NodeJS.Timeout };
async function stamp(path: string) {
  const file = await stat(path, { bigint: true });
  if (!file.isFile() || file.size > 4 * 1024 * 1024) throw new Error('Invalid projection');
  return { key: [file.ino, file.ctimeNs, file.size].join('/'), size: Number(file.size) };
}

async function decodeSnapshot(
  directory: string,
  host: string,
  path: string,
  stamp: string,
  rootSize: number,
  reserve: (bytes: number) => void,
  account: (bytes: number) => void
): Promise<Projection> {
  reserve(rootSize);
  const text = await readFile(path, 'utf8');
  if (Buffer.byteLength(text) !== rootSize) throw new ProjectionChanged();
  const root = JSON.parse(text) as Snapshot;
  const blocks = [];
  // Read sequentially so a failed block never releases a sibling's reservation.
  for (const hash of pointers(root)) {
    const file = blockPath(directory, host, hash);
    const meta = await stat(file);
    if (!meta.isFile() || meta.size > blockLimit) throw new Error('Invalid history block');
    reserve(meta.size);
    const data = await readFile(file, 'utf8');
    if (Buffer.byteLength(data) !== meta.size) throw new Error('History size changed');
    blocks.push(decodeBlock(data, hash, root));
  }
  const snapshot = hydrate(root, blocks);
  if (!validSnapshot(snapshot, host)) throw new Error('Invalid snapshot');
  const views = new Map<string, Rendered>();
  function remember(key: string, view: Rendered) {
    account(Buffer.byteLength(view.html) - Buffer.byteLength(views.get(key)?.html ?? ''));
    views.set(key, view);
  }
  return { stamp, snapshot, views, remember };
}

function snapshots(directory: string, capacity: number, clock: () => number) {
  const cache = new Map<string, Cached>();
  let bytes = 0, active = 0, pending = 0;
  let credit = generationBytes, last = clock();
  function evict(host: string) {
    const entry = cache.get(host);
    if (!entry) return;
    clearTimeout(entry.idle);
    bytes -= entry.size;
    cache.delete(host);
  }
  function load(host: string, path: string, { key, size }: Awaited<ReturnType<typeof stamp>>) {
    const current = cache.get(host);
    if (current?.key === key) {
      current.idle.refresh();
      cache.delete(host);
      cache.set(host, current);
      return current;
    }
    evict(host);
    if (active >= 4) throw new ReaderBusy();
    active++;
    let reserved = 0;
    function reserve(amount: number) {
      const now = Math.max(last, clock());
      credit = Math.min(generationBytes, credit + ((now - last) / 1000) * generationBytes);
      last = now;
      if (amount > credit || pending + amount > generationBytes) throw new ReaderBusy();
      credit -= amount;
      pending += amount;
      reserved += amount;
    }
    function account(change: number) {
      if (cache.get(host) !== entry) return;
      bytes += change;
      entry.size += change;
      while (bytes > cacheBytes) evict(cache.keys().next().value!);
    }
    // Eviction or replacement cannot release bytes still being read.
    const idle = setTimeout(() => evict(host), 60000).unref();
    const loading = decodeSnapshot(directory, host, path, key, size, reserve, account)
      .then((value) => {
        account(reserved);
        return value;
      })
      .finally(() => {
        pending -= reserved;
        active--;
      });
    const entry: Cached = { key, size: 0, loading, idle };
    cache.set(host, entry);
    if (cache.size > capacity) evict(cache.keys().next().value!);
    return entry;
  }
  async function read(host: string, retry: boolean): Promise<Projection> {
    const path = directory + '/' + host + '.json';
    let entry = cache.get(host);
    try {
      const file = await stamp(path);
      entry = load(host, path, file);
      const value = await entry.loading;
      // Withdrawal or replacement racing an async block read always wins.
      if ((await stamp(path)).key === file.key) return value;
      if (!retry) throw new Error('Projection changed');
    } catch (error) {
      if (entry === cache.get(host)) evict(host);
      if (!retry || (!(error instanceof ProjectionChanged) && (error as NodeJS.ErrnoException).code !== 'ENOENT')) throw error;
    }
    // An old generation may have been pruned between the root and the
    // last block. Reload from the root once, never reuse partial data.
    return read(host, false);
  }
  return (host: string) => read(host, true);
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

function languageFor(c: Context, s?: Snapshot): Language {
  const enabled = s?.languages ?? locales;
  const fallback = s?.primary ?? 'en';
  const explicit = c.req.query('lang');
  if (explicit !== undefined) return enabled.find((l) => l === explicit) ?? fallback;
  return preferredLanguage(c.req.header('accept-language'), enabled, fallback);
}

function htmlError(c: Context, l: Language, status: 400 | 403 | 404 | 429 | 503) {
  const w = copy(l);
  const labels = { 400: w.invalidRequest, 403: w.invalidRequest, 404: w.unavailable, 429: w.busy, 503: unavailable[l] };
  const label = labels[status];
  if (status === 503) {
    c.header('Retry-After', '30');
    c.header('X-Status-State', 'unknown');
  }
  c.header('Content-Language', l);
  const help = 'https://uptimefinch.com/' + (l === 'tr' ? 'iletisim.html' : 'contact.html');
  return c.html(
    `<!doctype html><html lang="${l}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>UptimeFinch · ${label}</title><link rel="stylesheet" href="/status.css"></head>
    <body class="palette-forest reader-error"><main><h1>${label}</h1><nav><a href="/?lang=${l}">↻ ${words[l][0]}</a><a href="${help}" rel="help noreferrer">UptimeFinch</a></nav></main></body></html>`,
    status
  );
}
function hostBudget() {
  const sites = budget(100, 200, 1000),
    global = budget(400, 600, 1);
  return (host: string, now: number) => sites(host, now) && global('', now);
}
function evidenceDeadlines(s: Published, now: number, deadlines: number[]) {
  const display = present(s, now);
  deadlines.push(display.expiresAt);
  if (s.data.pendingFrom !== undefined) deadlines.push(s.data.pendingFrom + 120001);
  for (const x of display.items) {
    if (x.until !== undefined) deadlines.push(x.until);
    for (const r of [x.regions?.a, x.regions?.b]) if (r?.observedAt != null) deadlines.push(r.observedAt + 240000);
  }
  for (const day of s.data.days) if (day.rates) deadlines.push(day.rates.until);
  for (const x of s.data.components) if (x.monitoringSince !== undefined) deadlines.push(x.monitoringSince);
  return display;
}
function renderHome(s: Snapshot, l: Language, now: number): Rendered {
  const html = renderSnapshot(s, l, now);
  const hash = createHash('sha256')
    .update(
      JSON.stringify([s.host, s.page, s.binding, s.version, s.data?.generation, s.data?.epoch, s.expires, l, html])
    )
    .digest('base64url');
  const deadlines = [s.expires, now + 30000, (Math.floor(now / day) + 1) * day];
  for (const { story } of s.items) {
    if (story?.begins) deadlines.push(story.begins);
    if (story?.ends) deadlines.push(story.ends);
    if (story?.until) deadlines.push(story.until);
    if (story?.next) deadlines.push(story.next + 1);
  }
  let reusable = s.items.length === 0;
  if (s.data) {
    const display = evidenceDeadlines(s as Published, now, deadlines);
    if (display.stale && s.data.live.length) reusable = false;
  }
  const refresh = Math.min(...deadlines.filter((n) => n > now));
  return { html, refresh, tag: '"' + hash + '"', rendered: now, reusable };
}
function html(c: Context, projection: Projection, s: Snapshot, l: Language, now: number, rows?: Edition[]) {
  c.header('Content-Language', l);
  if (c.req.path === '/history') {
    if (!s.data) return htmlError(c, l, 404);
    const result = history(s as Published, l, now, new URL(c.req.url).searchParams, rows);
    return c.html(renderSnapshot(s, l, now, result), result.status);
  }
  const key = l + Number(s.subscribe);
  let view = projection.views.get(key);
  if (!view || now >= view.refresh || now < view.rendered) {
    view = renderHome(s, l, now);
    projection.remember(key, view);
  }
  c.header('ETag', view.tag);
  if (view.reusable) {
    c.header('Cache-Control', 'private, no-cache, must-revalidate');
    if (matchesValidator(c.req.header('if-none-match'), view.tag)) return c.body(null, 304);
  }
  return c.html(view.html);
}

function serve(
  c: Context,
  p: Projection,
  now: number,
  json: boolean,
  subscriberReady: () => boolean,
  rows?: Edition[]
) {
  const { snapshot } = p;
  const l = languageFor(c, snapshot);
  if (snapshot.expires <= now || (snapshot.data && snapshot.data.generated > now))
    return json ? apiError(c, 503) : htmlError(c, l, 503);
  const s = snapshot.data ? atTime(snapshot as Published, now) : snapshot;
  if (json) {
    if (!s.data) return apiError(c, 503);
    return api(c, s as Published, now, present(s as Published, now));
  }
  return html(c, p, { ...s, subscribe: s.subscribe && subscriberReady() }, l, now, rows);
}
export function reader(directory: string, clock = Date.now, hosts?: readonly string[], subscriberReady = () => true) {
  const app = new Hono();
  const limit = readBudget();
  const load = snapshots(directory, hosts?.length ?? 32, clock),
    clients = budget(5, 35, 8000),
    htmlBudget = hostBudget(),
    jsonBudget = hostBudget();
  app.use('*', async (c, next) => {
    c.header('Cache-Control', 'no-store');
    const images = c.req.path === '/' || c.req.path === '/history' ? "img-src 'self';" : '';
    c.header(
      'Content-Security-Policy',
      `default-src 'none';${images}style-src 'self';frame-ancestors 'none';base-uri 'none';form-action ` +
        (c.req.path === '/history' ? "'self'" : "'none'")
    );
    c.header('Cross-Origin-Opener-Policy', 'same-origin');
    c.header('Cross-Origin-Resource-Policy', 'same-origin');
    c.header('X-Frame-Options', 'DENY');
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('Referrer-Policy', 'no-referrer');
    await next();
  });
  app.get('/status.css', (c) => {
    const host = c.req.header('host') ?? new URL(c.req.url).host;
    if (host !== 'subscribe.uptimefinch.com' && !admittedHost(host, hosts)) return c.notFound();
    return admission(c, false, host) ?? statusStyles(c);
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
      client = networkKey(c.req.header('x-real-ip') ?? '');
    } catch {
      return htmlError(c, languageFor(c), 403);
    }
    const now = clock();
    if (!returns(client, now) || !htmlBudget(host, now)) {
      c.header('Retry-After', '1');
      return htmlError(c, languageFor(c), 429);
    }
    const lang = c.req.query('lang');
    try {
      const { snapshot } = await load(host);
      if (snapshot.page === c.req.param('page') && snapshot.expires > clock()) {
        const selected = snapshot.languages.find((l) => l === lang) ?? snapshot.primary;
        return c.redirect('https://' + snapshot.host + '/?lang=' + selected, 303);
      }
    } catch (e) {
      if (e instanceof ReaderBusy) return readFailure(c, e, false);
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') failure(e);
    }
    return c.redirect('https://uptimefinch.com/' + (lang === 'tr' ? 'tr.html' : ''), 303);
  });
  function admission(c: Context, json: boolean, host: string) {
    const now = clock();
    let client;
    try {
      client = networkKey(c.req.header('x-real-ip') ?? '');
    } catch {
      return json ? apiError(c, 403) : htmlError(c, languageFor(c), 403);
    }
    const wait = json ? limit(host, client, now) : Number(!clients(client, now));
    const allowed = json ? jsonBudget : htmlBudget;
    if (wait || !allowed(host, now)) {
      c.header('Retry-After', String(wait || 1));
      return json ? apiError(c, 429) : htmlError(c, languageFor(c), 429);
    }
  }
  app.get('/brand/:hash/:size', async (c) => {
    const host = admittedHost(c.req.header('host') ?? new URL(c.req.url).host, hosts);
    const { hash, size } = c.req.param();
    if (
      !host ||
      c.req.url.length > 4096 ||
      new URL(c.req.url).search ||
      !/^[a-f0-9]{64}$/u.test(hash) ||
      (size !== 'small' && size !== 'large')
    )
      return c.notFound();
    const blocked = admission(c, false, host);
    if (blocked) return blocked;
    try {
      const { snapshot: s, stamp: generation } = await load(host);
      const now = clock();
      if (!s.data || s.data.generated > now || s.expires <= now || s.brand?.logo !== hash) return c.notFound();
      const image = await readVariant(directory, s, size);
      // A replacement or withdrawal while reading bytes invalidates the old reference.
      if ((await load(host)).stamp !== generation || s.expires <= clock()) return c.notFound();
      c.header('Content-Type', 'image/png');
      return c.body(new Uint8Array(image));
    } catch (error) {
      if (error instanceof ReaderBusy) return readFailure(c, error, false);
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') failure(error);
      return c.notFound();
    }
  });
  function readFailure(c: Context, error: unknown, json: boolean) {
    if (error instanceof ReaderBusy) {
      c.header('Retry-After', '1');
      return json ? apiError(c, 429) : htmlError(c, languageFor(c), 429);
    }
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      if (!hosts) return json ? apiError(c, 404) : c.notFound();
    } else failure(error);
    return json ? apiError(c, 503) : htmlError(c, languageFor(c), 503);
  }
  async function readPage(c: Context, host: string, json: boolean) {
    const query = c.req.path === '/history' ? new URL(c.req.url).searchParams : undefined;
    for (let attempt = 0; attempt < 2; attempt++) {
      const projection = await load(host);
      const s = projection.snapshot;
      const target = query && s.data?.threads && threadTarget(s as Published, query);
      if (!target) return serve(c, projection, clock(), json, subscriberReady);
      try {
        const rows = await readThread(directory, s as Published, target.report, target.part);
        // Eviction can replace the in-memory object without changing the file.
        if ((await load(host)).stamp === projection.stamp)
          return serve(c, projection, clock(), json, subscriberReady, rows);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      }
      // A writer may have pruned this part after atomically replacing the root.
    }
    return htmlError(c, languageFor(c), 503);
  }
  app.on('GET', ['/', '/history', '/v1/status', '/v1/updates'], async (c) => {
    const json = c.req.path.startsWith('/v1/');
    if (c.req.url.length > 4096)
      return json
        ? apiError(c, 400)
        : htmlError(c, preferredLanguage(c.req.header('accept-language'), locales, 'en'), 400);
    const host = admittedHost(c.req.header('host') ?? new URL(c.req.url).host, hosts);
    if (!host) return json ? apiError(c, 404) : c.notFound();
    const blocked = admission(c, json, host);
    if (blocked) return blocked;
    c.header('Vary', 'Accept-Language');
    try {
      return await readPage(c, host, json);
    } catch (error) {
      return readFailure(c, error, json);
    }
  });
  app.all('/v1/*', (c) => apiError(c, 404));
  return app;
}
