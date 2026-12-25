import { gate } from './disclosure-command.ts';
import { computePeriodMetrics, formatPercentOf } from '../../domain/m1/metrics.ts';
import { DAY_MS } from '../../domain/time.ts';
import type { Store } from '../core.ts';
import type { HistoryDay } from '../reader-data/types.ts';
import type { Daily } from './history.ts';
import { granted, grantedThrough } from './intake-grants.ts';
import { currentTargets } from './sources-policy.ts';
import type { Disclosure, Registration } from './types.ts';

export function validateDisclosures(approvals: Disclosure[]) {
  const unique = new Set<string>();
  if (!Array.isArray(approvals) || approvals.length > 1000) throw new Error('Invalid disclosure count');
  for (const a of approvals) {
    const key = JSON.stringify([a.page, a.binding, a.key]);
    if (
      unique.has(key) ||
      typeof a.page !== 'string' ||
      !/^[\w-]{1,128}$/u.test(a.page) ||
      typeof a.key !== 'string' ||
      typeof a.registration !== 'string' ||
      !/^s[a-f0-9]{32}$/u.test(a.key) ||
      !/^[\w-]{24}$/u.test(a.registration) ||
      !Number.isSafeInteger(a.version) ||
      a.version < 1 ||
      !Number.isSafeInteger(a.binding) ||
      a.binding < 1 ||
      a.expires > 8640000000000000 ||
      !Number.isSafeInteger(a.approvedAt) ||
      a.approvedAt < 0 ||
      !Number.isSafeInteger(a.expires) ||
      a.expires <= a.approvedAt ||
      a.expires - a.approvedAt > 90 * DAY_MS ||
      typeof a.evidence !== 'string' ||
      !/^[a-f0-9]{64}$/u.test(a.evidence) ||
      !Array.isArray(a.reviewers) ||
      a.reviewers.length !== 2 ||
      a.reviewers[0] === a.reviewers[1] ||
      !a.reviewers.every((x) => typeof x === 'string' && /^[a-z0-9_-]{3,64}$/u.test(x))
    )
      throw new Error('Invalid service disclosure');
    unique.add(key);
  }
}

// The signed-off deployment record must identify two current scoped reviewers.
// Never infer a grant from a plan, an editorial approval or a source change.
export function publicWindows(
  store: Store,
  page: string,
  binding: number,
  rows: Registration[],
  generated: number
) {
  const windows = new Map<string, { start: number; until: number }>();
  const settings = store.config.monitoring;
  if (!settings?.publicDays?.length || store.onHold()) return windows;
  const p = store.db.get<{ version: number; domain: string }>('SELECT version,domain FROM pages WHERE id=?', [
    page,
  ]);
  if (!p) return windows;
  const valid = currentTargets(store, page, binding, generated);
  for (const a of settings.publicDays) {
    if (a.page !== page || a.binding !== binding || a.version !== p.version || !gate(store, a, p.domain)?.enabled)
      continue;
    const r = rows.find((row) => row.key === a.key && row.revision === a.registration);
    if (!r || !valid.has(r.revision) || !granted(store, r, generated) || a.approvedAt < r.from) continue;
    const target = settings.targets.find(
      (t) =>
        t.page === page &&
        t.binding === binding &&
        t.key === r.key &&
        t.source.targetRevision === r.source.targetRevision
    );
    const producers = r.source.kind === 'probe' ? Object.values(r.source.producers) : [r.source.producer];
    const authority = producers.map((id) => grantedThrough(store, page, binding, id, r.source.series, generated));
    if (target)
      windows.set(a.key, {
        start: Math.ceil(r.from / DAY_MS) * DAY_MS,
        until: Math.min(a.expires, target.expires, r.to ?? Infinity, ...authority, generated + 180000),
      });
  }
  return windows;
}

export function dailyRates(row: Daily, window?: { start: number; until: number }): HistoryDay['rates'] {
  if (!window || row.key === 'page' || row.day < window.start) return;
  const m = computePeriodMetrics(row);
  if (m.E < 20 && row.attempts < 20) return;
  return {
    until: window.until,
    uptime: m.K >= 20 ? m.observedAvailabilityDisplay : undefined,
    coverage: m.E >= 20 ? m.coverageDisplay : undefined,
    unknown: m.E >= 20 ? row.U : undefined,
    voteCoverage: row.probes >= 20 ? formatPercentOf(row.votes, 2 * row.probes) : undefined,
    degraded: m.E >= 20 ? m.G : undefined,
    success: row.attempts >= 20 ? formatPercentOf(row.ok, row.attempts) : undefined,
    sparse: row.probes < m.E && row.attempts < 20,
    incomplete: row.complete + row.probes < m.E || row.votes < 2 * row.probes,
  };
}
