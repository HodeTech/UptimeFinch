import { createHash } from 'node:crypto';
import { DAY_MS as day, isoDateOf } from '../../domain/time.ts';
import type { Language } from '../public.ts';
import type { Published, PublicReport } from './types.ts';

export const zones = [
  'UTC',
  'Europe/Istanbul',
  'Europe/London',
  'Europe/Berlin',
  'Europe/Paris',
  'Europe/Madrid',
  'America/New_York',
  'America/Los_Angeles',
  'America/Sao_Paulo',
  'America/Mexico_City',
  'Africa/Cairo',
  'Africa/Johannesburg',
  'Africa/Lagos',
  'Asia/Kolkata',
  'Asia/Karachi',
  'Asia/Dubai',
  'Asia/Singapore',
  'Asia/Tokyo',
  'Australia/Sydney',
];
export const views = ['both', 'measured', 'reports', 'incident', 'maintenance'] as const;
const listFields = ['lang', 'tz', 'service', 'view', 'from', 'to', 'before', 'after'];
const detailFields = ['lang', 'tz', 'report', 'part'];
const pageSize = 20;
const idPattern = /^[A-Za-z0-9_-]{1,64}$/u;

export interface Filters {
  locale: Language;
  service: string;
  view: (typeof views)[number];
  tz: string;
  from: number;
  to: number;
  start: number;
  today: number;
}

interface Result {
  filters: Filters;
  status: 200 | 400 | 404;
  reports: PublicReport[];
  before?: string;
  after?: string;
  detail?: boolean;
  errors?: string[];
}

function date(value: string | null, fallback: number) {
  if (!value) return fallback;
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(value)) return;
  const ms = Date.parse(value);
  if (Number.isFinite(ms) && isoDateOf(ms) === value) return ms;
}

// A cursor identifies the exact published time and stable ID in this filter.
// It grants no access. Always resolve the anchor in the current, visible list.
function cursor(s: Published, f: Filters, r: PublicReport) {
  const scope = [
    s.host,
    s.page,
    s.binding,
    s.data.epoch,
    s.data.archiveDays,
    f.locale,
    f.service,
    f.view,
    f.tz,
    f.from,
    f.to,
    r.published,
    r.id,
  ];
  return r.id + '.' + createHash('sha256').update(JSON.stringify(scope)).digest('base64url');
}

function paginate(s: Published, filters: Filters, rows: PublicReport[], q: URLSearchParams): Result {
  const before = q.get('before'),
    after = q.get('after');
  let start = 0,
    end = pageSize;
  const anchor = before ?? after;
  if (anchor !== null) {
    const id = anchor.split('.', 1)[0]!;
    const i = rows.findIndex((r) => r.id === id);
    if (i < 0 || anchor !== cursor(s, filters, rows[i]!)) return { filters, status: 404, reports: [] };
    start = before ? i + 1 : Math.max(0, i - pageSize);
    end = before ? start + pageSize : i;
  }
  const reports = rows.slice(start, end);
  // A concurrently removed last page is stale, not an empty timeline.
  if (anchor !== null && !reports.length) return { filters, status: 404, reports: [] };
  return {
    filters,
    status: 200,
    reports,
    before: end < rows.length && reports.length ? cursor(s, filters, reports.at(-1)!) : undefined,
    after: start > 0 && reports.length ? cursor(s, filters, reports[0]!) : undefined,
  };
}

function filterErrors({ start, today }: Filters, tz?: string, view?: string, from?: number, to?: number) {
  const errors = [];
  if (!tz) errors.push('tz');
  if (!view) errors.push('view');
  if (from === undefined || from < start || from > today) errors.push('from');
  if (to === undefined || to > today || to < start) errors.push('to');
  if (from !== undefined && to !== undefined && from > to) errors.push('from', 'to');
  return errors;
}

export function threadTarget(s: Published, q: URLSearchParams) {
  const report = q.get('report');
  if (!report || q.getAll('report').length !== 1 || q.getAll('part').length > 1 || !validTarget(s, report, q))
    return;
  const part = Number(q.get('part') ?? 0);
  if (s.data.threads?.[report]?.[part]) return { report, part };
}

function validTarget(s: Published, id: string | null, q: URLSearchParams) {
  if ((id !== null && !idPattern.test(id)) || (q.has('before') && q.has('after'))) return false;
  if (
    id &&
    q.has('part') &&
    (!/^(0|[1-9]\d{0,6})$/u.test(q.get('part')!) || !s.data.threads?.[id]?.[Number(q.get('part'))])
  )
    return false;
  return true;
}

function currentReport(s: Published, id: string, l: Language, now: number): PublicReport | undefined {
  // An open report stays reachable even after it leaves the bounded archive.
  const current = s.items.find(
    (n) => n.report === id && (n.story || (n.current?.length && (n.kind === 'incident' || n.kind === 'maintenance')))
  );
  if (current?.translations[l]?.trim() && !current.stale?.includes(l) && current.at <= now) {
    const labels = new Set(current.affected ?? [current.service]);
    const keys = s.data.components.filter((c) => labels.has(c.label)).map((c) => c.key);
    if (keys.length === labels.size && current.event && current.revision)
      return {
        id,
        event: current.event,
        revision: current.revision,
        keys,
        kind: current.kind,
        story: current.story,
        published: current.story?.at ?? current.at,
        corrected: (current.wasCorrected ?? current.revision > 1) ? current.edited : null,
        translations: current.translations,
      };
  }
  return undefined;
}

export function selectHistory(s: Published, l: Language, now: number, q: URLSearchParams): Result {
  const today = Math.floor(now / day) * day;
  const start = today - (s.data.archiveDays - 1) * day;
  const service = q.get('service') ?? '';
  const view = views.find((v) => v === (q.get('view') ?? 'both'));
  const tz = zones.find((z) => z === (q.get('tz') ?? 'UTC'));
  const from = date(q.get('from'), start),
    to = date(q.get('to'), today);
  const keys = new Set(s.data.components.map((c) => c.key));
  const filters = {
    locale: l,
    service: keys.has(service) ? service : '',
    view: view ?? 'both',
    tz: tz ?? 'UTC',
    from: from ?? start,
    to: to ?? today,
    start,
    today,
  };
  const invalid: Result = { filters, status: 400, reports: [] };
  const missing: Result = { filters, status: 404, reports: [] };
  const id = q.get('report');
  const fields = id === null ? listFields : detailFields;
  if (q.size > fields.length || [...q.keys()].some((k) => !fields.includes(k) || q.getAll(k).length !== 1))
    return invalid;
  const errors = filterErrors(filters, tz, view, from, to);
  if (errors.length || from === undefined || to === undefined) return { ...invalid, errors };
  if (!validTarget(s, id, q)) return invalid;
  if (service && !keys.has(service)) return { ...missing, errors: ['service'] };
  if (view === 'measured') return q.has('before') || q.has('after') ? invalid : { filters, status: 200, reports: [] };

  // The producer bounds and orders this list by published time then ID, newest first.
  const rows = s.data.reports.filter(
    (r) =>
      (view === 'both' ||
        view === 'reports' ||
        r.kind === view ||
        (view === 'maintenance' && r.story?.begins !== undefined) ||
        (view === 'incident' && r.story && r.story.begins === undefined)) &&
      r.published >= from &&
      r.published < to + day &&
      r.published <= now &&
      (r.translations[l]?.trim() ||
        (r.original && s.languages.includes(r.original) && r.translations[r.original]?.trim())) &&
      r.keys.length &&
      r.keys.every((key) => keys.has(key)) &&
      (!service || r.keys.includes(service))
  );
  if (id === null) return paginate(s, filters, rows, q);
  const report = rows.find((r) => r.id === id) ?? currentReport(s, id, l, now);
  return report ? { filters, status: 200, reports: [report], detail: true } : missing;
}

// Use the same visibility rules and clock as the destination request.
// An available anchor does not guarantee a nonempty translated page.
export function localizedPage(s: Published, query: URLSearchParams, filters: Filters, language: Language, now: number) {
  const params = new URLSearchParams(query);
  params.set('lang', language);
  const field = ['before', 'after', 'report'].find((key) => params.has(key));
  if (!field || language === filters.locale) return params;
  if (field !== 'report') {
    const id = params.get(field)!.split('.', 1)[0];
    const row = s.data.reports.find((r) => r.id === id);
    if (row) params.set(field, cursor(s, { ...filters, locale: language }, row));
  }
  if (!selectHistory(s, language, now, params).reports.length) {
    params.delete(field);
    params.delete('part');
  }
  return params;
}
