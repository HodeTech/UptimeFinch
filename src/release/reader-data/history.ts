import { details, timeline, timelineLabel, type Edition } from '../editorial/display.ts';
import { EVIDENCE_TTL_MS } from '../../domain/m1/expiry.ts';
import { DAY_MS as day, isoDateOf } from '../../domain/time.ts';
import { escapeHtml as esc } from '../../web/html.ts';
import type { Language } from '../public.ts';
import { serviceLabel, serviceList, type ServiceRow } from './display.ts';
import { copy, type Copy } from './history-copy.ts';
import { localizedPage, selectHistory, views, zones, type Filters } from './history-query.ts';
import type { HistoryDay, Presentation, Published, PublicReport } from './types.ts';

export { historyCss } from './history-style.ts';

export function historyLabel(l: Language) {
  return copy(l).history;
}

function path(lang: Language, params: Record<string, string> = {}) {
  return '/history?' + esc(new URLSearchParams({ lang, ...params }).toString());
}

function clock(l: Language, timeZone = 'UTC') {
  const formatter = new Intl.DateTimeFormat(l, {
    timeZone,
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    timeZoneName: 'longOffset',
  });
  return (ms: number) =>
    `<time datetime="${new Date(ms).toISOString()}">${formatter.format(ms).replace('GMT', 'UTC').replace('UTC+00:00', 'UTC')}</time>`;
}

type Item = Presentation['items'][number];
type Time = ReturnType<typeof clock>;
function badge(w: Copy, state: Item['state']) {
  return `<span class="kind ${state}">${w[state]}</span>`;
}

function legend(w: Copy) {
  return `<div class="legend">${(['operational', 'degraded', 'down', 'unknown'] as const).map((state) => badge(w, state)).join('')}</div>`;
}

function regions(w: Copy, time: Time, votes: NonNullable<Item['regions']>, now: number) {
  let missing = 0;
  const items = (['a', 'b'] as const).map((key) => {
    const { state, observedAt } = votes[key];
    const valid =
      state !== 'missing' && observedAt !== null && observedAt <= now && now < observedAt + EVIDENCE_TTL_MS;
    if (!valid) missing++;
    return `<small>${w.region} ${key.toUpperCase()} · ${valid ? w[state] : w.missing}${observedAt !== null ? ' · ' + time(observedAt) : ''}</small>`;
  });
  return `<div class="regions">${items.join('')}<small>${w.absent} · ${missing}/2</small></div>`;
}

function evidence(w: Copy, time: Time, item: Item, now: number) {
  const { evidenceAt, inheritedFailure, inheritedEvidenceAt, expired } = item;
  const messages = [evidenceAt === null ? w.never : w.observed + ' · ' + time(evidenceAt)];
  if (expired) messages.push(w.expired);
  else {
    if (item.lowVolume) messages.push(w.sparse);
    if (inheritedFailure && inheritedEvidenceAt !== null)
      messages.push(w.inherited + ' · ' + time(inheritedEvidenceAt));
    if (item.recoveryChecks) messages.push(w.recovery + ' · ' + item.recoveryChecks + '/3');
  }
  return (
    messages.map((m) => `<small>${m}</small>`).join('') +
    (item.regions && !expired ? regions(w, time, item.regions, now) : '')
  );
}

function strip(
  days: Map<number, HistoryDay>,
  from: number,
  to: number,
  date: (ms: number) => string,
  linkText = ''
) {
  const cells = Array.from({ length: 1 + (to - from) / day }, (_, i) => {
    const reading = days.get(from + i * day);
    return `<i class="${reading?.state ?? 'unknown'}${reading?.gap ? ' gap' : ''}"></i>`;
  });
  const link = linkText ? `<span>${linkText} →</span>` : '';
  return `<span class="bars" aria-hidden="true">${cells.join('')}</span>
    <span class="range"><span><span class="wide-date">${date(from)}</span><span class="short-date">${date(Math.max(from, to - 29 * day))}</span> – ${date(to)} UTC</span>${link}</span>`;
}

function indexDays(readings: HistoryDay[]) {
  const days = new Map<string, Map<number, HistoryDay>>();
  for (const d of readings) {
    if (!days.has(d.key)) days.set(d.key, new Map());
    days.get(d.key)!.set(d.day, d);
  }
  return days;
}

const priority = { down: 0, degraded: 1, unknown: 2, operational: 3 };
function rateSummary(l: Language, w: Copy, d: HistoryDay | undefined, now: number, dated = false) {
  const rates = d?.rates;
  if (!d || !rates || now >= rates.until) return '';
  const percent = (value: string) => {
    const localized = value.replace('.', ',');
    if (l === 'tr') return '%' + localized.slice(0, -1);
    return l === 'en' ? value : localized.replace('%', ' %');
  };
  const stat = (label: string, value: string) => `<span>${label} <strong>${esc(value)}</strong></span>`;
  const stamp = dated ? `<span>${isoDateOf(d.day)} UTC${d.provisional ? ' · ' + w.provisional : ''}</span>` : '';
  return `<div class="day-rates">${stamp}
    ${stat(w.uptime, rates.uptime ? percent(rates.uptime) : w.insufficient)}
    ${rates.coverage ? stat(w.coverage, percent(rates.coverage)) : ''}
    ${rates.unknown !== undefined ? stat(w.unknownMinutes, rates.unknown + ' ' + w.minuteUnit) : ''}
    ${rates.voteCoverage ? stat(w.voteCoverage, percent(rates.voteCoverage)) : ''}
    ${rates.degraded ? stat(w.degradedMinutes, rates.degraded + ' ' + w.minuteUnit) : ''}
    ${rates.success ? stat(w.success, percent(rates.success)) : rates.sparse ? stat(w.success, w.sparse) : ''}
    ${rates.incomplete ? '<span>' + w.missing + '</span>' : ''}</div>`;
}

export function measurements(s: Published, l: Language, display: Presentation, now = s.data.generated): string {
  const w = copy(l),
    time = clock(l),
    date = new Intl.DateTimeFormat(l, { timeZone: 'UTC', dateStyle: 'medium' }).format,
    today = Math.floor(now / day) * day;
  const days = indexDays(s.data.days);
  const items = new Map(display.items.map((item) => [item.key, item]));
  const manual: string[] = [],
    rows: ServiceRow[] = [];
  const order = (key: string) => priority[items.get(key)?.state ?? 'unknown'];
  const components = s.brand?.ordered
    ? s.data.components
    : s.data.components.toSorted((a, b) => order(a.key) - order(b.key));
  for (const c of components) {
    const item = items.get(c.key);
    const name = esc(serviceLabel(s, c, l));
    if (
      !item &&
      (c.monitoringSince ?? 0) <= now &&
      (c.active === false || (c.monitoringSince === undefined && !days.has(c.key)))
    ) {
      manual.push(name);
      continue;
    }
    const missing = (c.monitoringSince ?? 0) > now ? w.prelaunch : w.missing;
    const detail = item ? evidence(w, time, item, now) : `<small>${missing}</small>`;
    const bars = strip(days.get(c.key) ?? new Map(), today - 89 * day, today, date, w.daily);
    const group = s.brand?.groups[c.key];
    const heading = group ? 'h4' : 'h3';
    rows.push({
      group,
      html: `<li><div class="line"><${heading}>${name}</${heading}>${badge(w, item?.state ?? 'unknown')}</div>
        ${detail}${rateSummary(l, w, days.get(c.key)?.get(today), now, true)}<a class="trend" href="${path(l, { service: c.key, view: 'measured' })}#daily" aria-label="${w.daily} · ${name} · ${date(today - 89 * day)} – ${date(today)} UTC">${bars}</a></li>`,
    });
  }
  if (!rows.length) return `<small class="context">${w.manual}</small>`;
  const manualList = manual.length
    ? `<small class="manual-services">${w.manual} · ${manual.join(' · ')}</small>`
    : '';
  return `<section id="measurements"><div class="heading"><h2>${w.monitored}</h2>${badge(w, display.state)}</div>
    <details class="key"><summary>${w.method}</summary><small>${w.explanation} ${w.dayHint}${s.data.days.some((d) => d.rates && d.rates.until > now) ? ' ' + w.ratesGuide : ''}</small>
    ${legend(w)}</details>
    <div class="sheet readings">${serviceList(rows)}</div>
    ${manualList}</section>`;
}

function controls(s: Published, l: Language, w: Copy, f: Filters, errors: string[] = []) {
  const invalid = (key: string) =>
    errors.includes(key) ? ' aria-invalid="true" aria-describedby="filter-error"' : '';
  const option = (current: string, key: string, label = key) =>
    `<option value="${esc(key)}"${key === current ? ' selected' : ''}>${esc(label)}</option>`;
  const field = (key: 'from' | 'to') =>
    `<label>${w[key]} · UTC<input type="date" name="${key}"${invalid(key)} min="${isoDateOf(f.start)}" max="${isoDateOf(f.today)}" value="${isoDateOf(f[key])}"></label>`;
  return `<form class="sheet history-filters" action="/history" method="get">
    <input type="hidden" name="lang" value="${l}">
    <label>${w.service}<select name="service"${invalid('service')}>${option(f.service, '', w.all)}${s.data.components.map((c) => option(f.service, c.key, serviceLabel(s, c, l))).join('')}</select></label>
    <label>${w.view}<select name="view"${invalid('view')}>${views.map((v) => option(f.view, v, w[v])).join('')}</select></label>
    <label>${w.zone}<select name="tz"${invalid('tz')}>${zones.map((z) => option(f.tz, z)).join('')}</select></label>
    ${field('from')}${field('to')}
    <div><button type="submit">${w.filter}</button><a href="${path(l)}">${w.reset}</a></div>
    <small>${w.scope}</small></form>`;
}

function correction(w: Copy, time: Time, at: number | null, revision: number) {
  return at === null ? '' : `<small>${w.corrected} · ${time(at)} · ${w.revision} ${revision}</small>`;
}

function unmeasured(w: Copy, since: number, at: number, scheduled: boolean) {
  if (since !== Infinity && at + day <= since) return w.prelaunch;
  return scheduled ? w.missing : w.manual;
}
function gapLabel(l: Language, w: Copy, d: HistoryDay) {
  if (!d.gap) return '';
  return (
    '<small>' +
    w.gap +
    (d.gapCount ? ' · ' + w.unknownMinutes + ' · ' + d.gapCount.toLocaleString(l) : '') +
    '</small>'
  );
}

function measuredDay(l: Language, w: Copy, time: Time, d: HistoryDay, generated: number) {
  const retired = d.includesRetired ? `<small>${w.includesRetired}</small>` : '';
  const provisional = d.provisional || d.day + 2 * day > generated ? `<small>${w.provisional}</small>` : '';
  return (
    badge(w, d.state) + gapLabel(l, w, d) + retired + provisional + correction(w, time, d.correction, d.revision)
  );
}

function measuredDays(s: Published, l: Language, w: Copy, f: Filters, time: Time, now: number) {
  const start = Math.max(f.from, f.today - 89 * day);
  const components = s.data.components.filter((c) => !f.service || c.key === f.service);
  const label = f.service ? esc(serviceLabel(s, components[0]!, l)) : w.monitored;
  const title = `<div id="daily" class="heading"><h2>${w.daily}</h2><small>${label} · UTC</small></div>`;
  if (start > f.to) return title + `<p>${w.limit}</p>`;
  const key = f.service || 'page';
  const days = new Map(
    s.data.days.filter((d) => d.key === key && d.day >= start && d.day <= f.to).map((d) => [d.day, d])
  );
  const since = Math.min(...components.map((c) => c.monitoringSince ?? Infinity));
  if (!days.size && since === Infinity) return title + `<p>${w.manual}</p>`;
  const month = new Intl.DateTimeFormat(l, { timeZone: 'UTC', year: 'numeric', month: 'long' }).format;
  const date = new Intl.DateTimeFormat(l, { timeZone: 'UTC', dateStyle: 'medium' }).format;
  const groups = new Map<string, string[]>();
  for (let at = f.to; at >= start; at -= day) {
    const d = days.get(at);
    const period = month(at);
    if (!groups.has(period)) groups.set(period, []);
    const scheduled = components.some(
      (c) =>
        c.scheduledDays?.includes(at) ||
        (c.active === true && at > s.data.generated) ||
        (c.active === undefined && c.monitoringSince !== undefined)
    );
    const content = d
      ? measuredDay(l, w, time, d, s.data.generated) + rateSummary(l, w, d, now)
      : `<span>${unmeasured(w, since, at, scheduled)}</span>`;
    groups.get(period)!.push(`<li><time datetime="${isoDateOf(at)}">${date(at)}</time>${content}</li>`);
  }
  const lines = Array.from(
    groups,
    ([name, rows], i) =>
      `<details${i === 0 ? ' open' : ''}><summary>${name} · UTC</summary><ul>${rows.join('')}</ul></details>`
  );
  const chart = start === f.to ? '' : strip(days, start, f.to, date) + legend(w);
  return (
    title +
    ([...days.values()].some((d) => d.rates && d.rates.until > now)
      ? '<p class="context">' + w.ratesGuide + '</p>'
      : '') +
    `<div class="sheet daily">${chart}<small>${start > f.from ? w.limit + ' ' : ''}${w.dayHint}</small>${lines.join('')}</div>`
  );
}

function reportHtml(
  l: Language,
  w: Copy,
  f: Filters,
  labels: Map<string, string>,
  time: Time,
  r: PublicReport,
  now: number
) {
  const names = r.keys.map((k) => esc(labels.get(k)!)).join(' · ');
  const link = path(l, { report: r.id, ...(f.tz === 'UTC' ? {} : { tz: f.tz }) });
  const original = r.translations[l] ? undefined : r.original;
  const body = original
    ? `<small>${w.original} · ${new Intl.DisplayNames(l, { type: 'language' }).of(original)}</small><p lang="${original}">${esc(r.translations[original]!)}</p>`
    : `<p>${esc(r.translations[l]!)}</p>`;
  return `<article class="${r.kind}"><div class="meta"><h3>${names}</h3><span class="kind ${r.kind}">${w[r.kind]}</span></div>
    ${r.story ? details(r.story, l, now, time) : ''}${body}
    <div class="report-times"><small>${w.published} · ${time(r.published)}</small>${correction(w, time, r.corrected, r.revision)}
      <a href="${link}">${w.permalink}</a></div></article>`;
}

function reportList(
  s: Published,
  w: Copy,
  result: ReturnType<typeof selectHistory>,
  render: (report: PublicReport) => string
) {
  const { filters, reports, detail, before, after } = result;
  let body = `<h2 id="reports" class="heading">${w.reports}</h2>`;
  if (!detail && s.data.truncated) body += `<p class="context">${w.truncated}</p>`;
  if (reports.length) body += reports.map(render).join('');
  else body += `<p class="sheet">${s.data.truncated ? w.noMatch : w.empty}</p>`;
  return body + reportPaging(filters.locale, w, filters, before, after);
}

function reportPaging(l: Language, w: Copy, f: Filters, before?: string, after?: string) {
  if (!before && !after) return '';
  const filters = { service: f.service, view: f.view, tz: f.tz, from: isoDateOf(f.from), to: isoDateOf(f.to) };
  const newer = after ? `<a rel="prev" href="${path(l, { ...filters, after })}#reports">← ${w.newer}</a>` : '';
  const older = before ? `<a rel="next" href="${path(l, { ...filters, before })}#reports">${w.older} →</a>` : '';
  return `<nav class="paging" aria-label="${w.reports}">${newer}${older}</nav>`;
}
function timelinePaging(s: Published, l: Language, w: Copy, f: Filters, report: PublicReport, part: number) {
  const uri = (value: number) => path(l, { report: report.id, tz: f.tz, part: String(value) }) + '#timeline';
  const newer = part > 0 ? `<a rel="prev" href="${uri(part - 1)}">← ${w.newer}</a>` : '';
  const older = s.data.threads?.[report.id]?.[part + 1]
    ? `<a rel="next" href="${uri(part + 1)}">${w.older} →</a>`
    : '';
  if (newer || older) return `<nav class="paging" aria-label="${timelineLabel[l]}">${newer}${older}</nav>`;
  return '';
}

export function history(
  s: Published,
  l: Language,
  now: number,
  query: URLSearchParams,
  rows?: Edition[]
): { body: string; status: 200 | 400 | 404; title?: string; localize?: (language: Language) => URLSearchParams } {
  const result = selectHistory(s, l, now, query);
  const { filters: f, status, reports, detail, errors } = result;
  const w = copy(l),
    time = clock(l, f.tz);
  let body = `<h1>${w.history}</h1>`;
  if (status !== 200) {
    body += `<div class="summary incident" id="filter-error" role="alert" tabindex="-1" autofocus>${status === 400 ? w.invalid : w.unavailable}</div>`;
    return { status, body: body + controls(s, l, w, f, errors) };
  }
  body += detail
    ? `<a class="back-history" href="${path(l, { tz: f.tz })}">← ${w.history}</a>`
    : controls(s, l, w, f);
  if (!detail && (f.view === 'both' || f.view === 'measured')) body += measuredDays(s, l, w, f, time, now);
  const localize = (language: Language) => localizedPage(s, query, f, language, now);
  if (f.view === 'measured') return { status, body, localize };
  const labels = new Map(s.data.components.map((c) => [c.key, serviceLabel(s, c, l)]));
  body += reportList(s, w, result, (r) => reportHtml(l, w, f, labels, time, r, now));
  const report = detail ? reports[0] : undefined;
  if (report && rows?.length) {
    body += timeline(rows, l, now, time, labels);
    body += timelinePaging(s, l, w, f, report, Number(query.get('part') ?? 0));
  }
  const title = report
    ? [w[report.kind], ...report.keys.map((key) => labels.get(key)), isoDateOf(report.published)].join(' · ')
    : undefined;
  return { status, body, title, localize };
}
