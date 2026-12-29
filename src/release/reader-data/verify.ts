import { isDesign } from '../branding/design.ts';
import { validateThreads } from '../editorial/timeline.ts';
import { validStage } from '../editorial/display.ts';
import type { HistoryDay, Published, ReaderData } from './types.ts';
import type { Snapshot } from '../public.ts';
import { serviceLabel } from './display.ts';

const timestamp = (at: number) => Number.isSafeInteger(at) && at >= 0 && at <= 8640000000000000;
const positive = (n: number) => Number.isSafeInteger(n) && n > 0;
const state = (s: string) => ['operational', 'degraded', 'down', 'unknown'].includes(s);
const report = (s: string) => typeof s === 'string' && /^r[a-f0-9]{32}$/u.test(s);
const event = (s?: string) => typeof s === 'string' && /^e[a-f0-9]{32}$/u.test(s);
const unique = (list: string[]) => new Set(list).size === list.length;
const day = 86400000;
const dictionary = (v: unknown) => !!v && typeof v === 'object' && !Array.isArray(v);
const line = (s: string, max: number) =>
  typeof s === 'string' && s.length <= max && !!s.trim() && !/[\p{Cc}\p{Cf}\p{Cs}\uFFFD\u2028\u2029]/u.test(s);

function validRates(row: HistoryDay, generated: number) {
  const r = row.rates;
  if (r === undefined) return true;
  const percent = (value?: string) =>
    value === undefined ||
    (typeof value === 'string' && /^(?:100\.000|(?:0|[1-9]\d?)\.\d{3})%$/u.test(value));
  return (
    row.key !== 'page' &&
    dictionary(r) &&
    timestamp(r.until) &&
    r.until > generated &&
    Object.keys(r).every((k) =>
      [
        'until',
        'uptime',
        'coverage',
        'unknown',
        'voteCoverage',
        'degraded',
        'success',
        'incomplete',
        'sparse',
      ].includes(k)
    ) &&
    r.until <= generated + 180000 &&
    typeof r.sparse === 'boolean' &&
    (!r.sparse || r.success === undefined) &&
    typeof r.incomplete === 'boolean' &&
    percent(r.uptime) &&
    percent(r.coverage) &&
    percent(r.success) &&
    percent(r.voteCoverage) &&
    (r.coverage !== undefined || r.success !== undefined) &&
    (r.coverage !== '100.000%' || r.uptime !== undefined) &&
    (r.degraded === undefined || r.coverage !== undefined) &&
    (r.uptime === undefined || r.coverage !== '0.000%') &&
    (r.unknown === undefined ||
      (timestamp(r.unknown) &&
        r.unknown <= 1440 &&
        r.coverage !== undefined &&
        (r.unknown === 0) === (r.coverage === '100.000%'))) &&
    (r.voteCoverage === undefined || r.coverage !== undefined) &&
    (r.degraded === undefined || (timestamp(r.degraded) && r.degraded <= 1440)) &&
    (r.uptime === undefined || r.coverage !== undefined)
  );
}

function displaySettings(s: Snapshot, keys: Set<string>) {
  const { brand, labels } = s;
  const enabled: readonly string[] = s.languages;
  if (brand !== undefined) {
    if (
      !dictionary(brand) ||
      !Object.keys(brand).every((k) => ['design', 'logo', 'alt', 'hideBadge', 'ordered', 'groups'].includes(k)) ||
      (brand.design !== undefined && !isDesign(brand.design)) ||
      !line(s.title, 64) ||
      (brand.logo !== undefined && (typeof brand.logo !== 'string' || !/^[a-f0-9]{64}$/u.test(brand.logo))) ||
      (brand.alt !== '' && !line(brand.alt, 120)) ||
      typeof brand.hideBadge !== 'boolean' ||
      (brand.ordered !== undefined && typeof brand.ordered !== 'boolean') ||
      !dictionary(brand.groups) ||
      !Object.entries(brand.groups).every(([key, name]) => keys.has(key) && line(name, 48))
    )
      return false;
  }
  if (labels === undefined) return true;
  return (
    dictionary(labels) &&
    Object.entries(labels).every(
      ([key, values]) =>
        keys.has(key) &&
        dictionary(values) &&
        Object.entries(values).every(([l, name]) => enabled.includes(l) && line(name, 240))
    ) &&
    s.languages.every((lang) => unique(s.data!.components.map((c) => serviceLabel(s, c, lang).toLowerCase())))
  );
}
function metadata(d: ReaderData, s: Snapshot) {
  return (
    s.page !== undefined &&
    positive(s.binding!) &&
    timestamp(d.generated) &&
    d.generated < s.expires &&
    positive(d.generation) &&
    timestamp(d.measurement) &&
    (d.pendingFrom === undefined || (timestamp(d.pendingFrom) && d.pendingFrom % 60000 === 0)) &&
    (d.truncated === undefined || typeof d.truncated === 'boolean') &&
    (d.watermark === null ||
      (timestamp(d.watermark) && d.watermark <= d.generated && d.watermark % 60000 === 0)) &&
    Array.isArray(d.components) &&
    d.components.length === s.services.length &&
    unique(d.components.map((c) => c.label)) &&
    unique(d.components.map((c) => c.key)) &&
    d.components.every(
      (c) =>
        /^s[a-f0-9]{32}$/u.test(c.key) &&
        s.services.includes(c.label) &&
        (c.active === undefined || typeof c.active === 'boolean') &&
        (c.scheduledDays === undefined ||
          (Array.isArray(c.scheduledDays) &&
            c.scheduledDays.length <= 90 &&
            c.scheduledDays.every((d) => timestamp(d) && d % day === 0))) &&
        (c.monitoringSince === undefined || timestamp(c.monitoringSince))
    ) &&
    (d.archiveDays === 90 || (d.archiveDays === 365 && d.feed)) &&
    typeof d.feed === 'boolean' &&
    typeof d.epoch === 'string' &&
    /^[a-f0-9]{32}$/u.test(d.epoch) &&
    timestamp(d.floor) &&
    timestamp(d.through) &&
    d.floor <= d.through &&
    d.through - d.floor <= 1024
  );
}
function evidence(d: ReaderData, keys: Set<string>) {
  const today = Math.floor(d.generated / day) * day;
  const validTime = (at: number | null) => at === null || (timestamp(at) && at <= d.generated);
  return (
    Array.isArray(d.live) &&
    d.live.length <= keys.size &&
    unique(d.live.map((v) => v.key)) &&
    d.live.every(
      (v) =>
        keys.has(v.key) &&
        state(v.state) &&
        validTime(v.evidenceAt) &&
        validTime(v.inheritedEvidenceAt) &&
        (v.until === undefined || timestamp(v.until)) &&
        typeof v.inheritedFailure === 'boolean' &&
        typeof v.lowVolume === 'boolean' &&
        [0, 1, 2].includes(v.recoveryChecks) &&
        (v.regions === undefined ||
          [v.regions.a, v.regions.b].every(
            (r) => !!r && ['down', 'operational', 'missing'].includes(r.state) && validTime(r.observedAt)
          ))
    ) &&
    Array.isArray(d.days) &&
    d.days.length <= 4590 &&
    unique(d.days.map((v) => v.key + '/' + v.day)) &&
    d.days.every(
      (v) =>
        (keys.has(v.key) || v.key === 'page') &&
        timestamp(v.day) &&
        v.day % day === 0 &&
        v.day >= today - 89 * day &&
        v.day <= today &&
        state(v.state) &&
        validRates(v, d.generated) &&
        typeof v.gap === 'boolean' &&
        (v.includesRetired === undefined || (v.key === 'page' && v.includesRetired === true)) &&
        (v.gapCount === undefined || (timestamp(v.gapCount) && v.gapCount <= 1440)) &&
        (v.partial === undefined || typeof v.partial === 'boolean') &&
        (v.provisional === undefined || typeof v.provisional === 'boolean') &&
        positive(v.revision) &&
        validTime(v.correction)
    )
  );
}
export function screened(s: Snapshot) {
  try {
    return validData(s);
  } catch {
    // Corrupt nested array elements must reject the whole generation.
    return false;
  }
}
function validData(s: Snapshot) {
  const enabled: readonly string[] = s.languages;
  const d = s.data;
  if (!d) return d === undefined && s.brand === undefined && s.labels === undefined;
  if (
    !metadata(d, s) ||
    !Array.isArray(d.reports) ||
    d.reports.length > 512 ||
    !Array.isArray(d.changes) ||
    d.changes.length > 1024
  )
    return false;
  const keys = new Set(d.components.map((c) => c.key));
  if (!validateThreads(s as Published) || !displaySettings(s, keys) || !evidence(d, keys)) return false;
  const liveKeys = new Set(d.live.map((item) => item.key));
  if (d.components.some((c) => c.active !== undefined && c.active !== liveKeys.has(c.key))) return false;
  const transitions = d.transitions ?? [];
  if (
    !Array.isArray(transitions) ||
    transitions.length > 250 ||
    !transitions.every(
      ({ at, items }, i) =>
        timestamp(at) &&
        at > (transitions[i - 1]?.at ?? d.generated) &&
        at < d.generated + 180000 &&
        evidence({ ...d, live: items, days: [] }, liveKeys)
    )
  )
    return false;
  const seen = new Map(d.reports.map((r) => [r.id, r]));
  const from = (Math.floor(d.generated / day) - d.archiveDays + 1) * day;
  if (
    seen.size !== d.reports.length ||
    !d.reports.every((r, i) => {
      const previous = d.reports[i - 1];
      return (
        report(r.id) &&
        (!r.story || (validStage(r.story) && r.story.at <= d.generated && !!d.threads?.[r.id])) &&
        event(r.event) &&
        positive(r.revision) &&
        ['notice', 'maintenance', 'incident', 'resolved'].includes(r.kind) &&
        Array.isArray(r.keys) &&
        r.keys.length > 0 &&
        unique(r.keys) &&
        r.keys.every((k) => keys.has(k)) &&
        timestamp(r.published) &&
        r.published >= from &&
        r.published <= d.generated &&
        (!previous ||
          previous.published > r.published ||
          (previous.published === r.published && previous.id > r.id)) &&
        (r.corrected === null ||
          (timestamp(r.corrected) && r.corrected >= r.published && r.corrected <= d.generated)) &&
        dictionary(r.translations) &&
        (r.original === undefined || (s.languages.includes(r.original) && !!r.translations[r.original])) &&
        Object.entries(r.translations).every(
          ([l, v]) => enabled.includes(l) && typeof v === 'string' && !!v.trim() && v.length <= 1500
        )
      );
    })
  )
    return false;
  if (
    !s.items.every(
      (n) =>
        report(n.report!) &&
        (!n.story || !!d.threads?.[n.report!]) &&
        Array.isArray(n.current) &&
        unique(n.current) &&
        n.current.every((label) => n.affected?.includes(label)) &&
        Object.keys(n.translations).every((k) => enabled.includes(k))
    )
  )
    return false;
  return (
    unique(d.changes.map((c) => c.report)) &&
    d.changes.every((c, i) => {
      const current = seen.get(c.report);
      if (
        !positive(c.sequence) ||
        c.sequence <= (d.changes[i - 1]?.sequence ?? d.floor) ||
        c.sequence > d.through ||
        !report(c.report) ||
        !positive(c.revision)
      )
        return false;
      if (c.action === 'remove') {
        if (current) return false;
        if (c.evicted === true)
          return Object.keys(c).length === 5 && (!!d.truncated || !s.items.some((n) => n.report === c.report));
        return !s.items.some((n) => n.report === c.report) && Object.keys(c).length === 4;
      }
      if (c.evicted !== undefined) return false;
      return (
        c.action === (c.revision === 1 ? 'publish' : 'correct') &&
        current?.revision === c.revision &&
        current.event === c.event &&
        current.published === c.published
      );
    })
  );
}
