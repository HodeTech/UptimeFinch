import { dailyRates, publicWindows } from '../monitoring/disclosure.ts';
import { policy, type Plan } from '../../domain/plans.ts';
import { day, minute, type Store } from '../core.ts';
import { services } from '../identity.ts';
import { dailyHistory, dependencyDeadlines, liveDisplay, type Daily } from '../monitoring/history.ts';
import { registrations } from '../monitoring/sources-policy.ts';
import { voteGrants } from '../monitoring/intake-grants.ts';
import type { Language } from '../public.ts';
import { archive } from './archive.ts';
import type { ReaderData, HistoryDay, PublicLive } from './types.ts';

export function windowDays(store: Store, page: string, binding: number, plan: Plan) {
  const policies = store.config.retention?.filter((r) => r.page === page && r.binding === binding) ?? [];
  return policy[plan].archive >= 365 &&
    policies.length === 1 &&
    policies[0]?.days === 365 &&
    /^[a-z0-9_-]{1,64}$/u.test(policies[0].revision)
    ? 365
    : 90;
}

function summarize(row: Daily, pending: Set<number>, now: number): HistoryDay {
  const { key, day: date, correction, revision, D, G, U, H } = row;
  const gapCount = U;
  const gap = gapCount > 0 || row.votes < 2 * row.probes || (D + G + U + H < 1440 && date + day <= now);
  let state: HistoryDay['state'] = 'unknown';
  if (D) state = 'down';
  else if (G) state = 'degraded';
  else if (H) state = 'operational';
  return {
    key,
    day: date,
    state,
    gap,
    gapCount,
    correction,
    revision,
    partial: D + G + U + H < 1440,
    provisional: date + 2 * day > now || pending.has(date),
  };
}

function deadlines(store: Store, page: string, binding: number, slot: number, items: PublicLive[]) {
  const until = dependencyDeadlines(registrations(store, page, binding, slot), items);
  for (const item of items) {
    const at = until.get(item.key);
    if (at !== undefined) item.until = at;
  }
}

// Authority may end between publications. Project sparse, sanitized changes
// at each relevant boundary, keeping per-region failures and inherited impact
// consistent with the writer even while it is offline. No grant leaves here.
function transitions(store: Store, page: string, binding: number, watermark: number, live: PublicLive[], now: number) {
  const slot = watermark - minute;
  const end = Math.min(now + 3 * minute, watermark + 4 * minute);
  if (end <= now || !live.length) return [];
  const instants = new Set<number>();
  const consider = (at: number | undefined | null) => {
    if (at && at > now && at < end) instants.add(at);
  };
  const config = store.config.monitoring;
  for (const { effective } of store.db.all<{ effective: number }>(
    "SELECT effective FROM source_draft WHERE page=? AND binding=? AND state='approved' AND effective>? AND effective<?",
    [page, binding, now, end]
  ))
    consider(effective);
  const records = registrations(store, page, binding, slot);
  const until = voteGrants(store, page, binding, slot, records);
  for (const through of until.values()) consider(through);
  for (const r of records) {
    consider(r.to);
    const source = r.source;
    consider(
      config?.targets.find(
        (t) =>
          t.page === page &&
          t.binding === binding &&
          t.key === r.key &&
          t.source.targetRevision === source.targetRevision
      )?.expires
    );
  }
  const prior = new Map(live.map((item) => [item.key, JSON.stringify(item)]));
  const changes = [];
  for (const at of [...instants].sort((a, b) => a - b)) {
    const items: PublicLive[] = liveDisplay(store, page, binding, at, until).items.map(
      ({ cleanStreak: _private, ...item }) => item
    );
    deadlines(store, page, binding, slot, items);
    const delta = items.filter((item) => prior.has(item.key) && prior.get(item.key) !== JSON.stringify(item));
    for (const item of delta) prior.set(item.key, JSON.stringify(item));
    if (delta.length) changes.push({ at, items: delta });
  }
  return changes;
}

export function projection(
  store: Store,
  page: string,
  binding: number,
  languages: Language[],
  plan: Plan,
  preview = false
): ReaderData {
  const { db, now } = store;
  const generation = preview
    ? 0
    : db.get<{ generation: number }>(
        `INSERT INTO reader_generation VALUES(?,?,1)
  ON CONFLICT(page,binding) DO UPDATE SET generation=generation+1 RETURNING generation`,
        [page, binding]
      )!.generation;
  const today = Math.floor(now / day) * day;
  const from = today - 89 * day;
  const archiveDays = windowDays(store, page, binding, plan);
  const { watermark, generation: measurement, items } = liveDisplay(store, page, binding);
  const active = registrations(store, page, binding, now);
  const activeKeys = new Set(active.map((r) => r.key));
  const windows = publicWindows(store, page, binding, active, now);
  const live: PublicLive[] = items
    .filter((item) => activeKeys.has(item.key))
    .map(({ cleanStreak: _internal, ...item }) => item);
  for (const key of activeKeys)
    if (!live.some((item) => item.key === key))
      live.push({
        key,
        state: 'unknown',
        evidenceAt: null,
        inheritedEvidenceAt: null,
        inheritedFailure: false,
        lowVolume: false,
        recoveryChecks: 0,
      });
  if (watermark !== null) deadlines(store, page, binding, watermark - minute, live);
  const pending = new Set(
    db
      .all<{ date: number }>(
        'SELECT DISTINCT slot- (slot % 86400000) date FROM m1_dirty WHERE page=? AND binding=? AND slot>=? AND slot<?',
        [page, binding, from, today + day]
      )
      .map((r) => r.date)
  );
  const days = dailyHistory(store, page, binding, from, 90).map((row) => {
    const summary = summarize(row, pending, now);
    const rates = dailyRates(row, windows.get(row.key));
    if (rates) summary.rates = rates;
    return summary;
  });
  // Retain the page rollup without republishing a former service's key or label.
  const former = new Set(
    db
      .all<{ day: number }>(
        `SELECT DISTINCT d.day FROM m1_day d
    JOIN service s ON s.page=d.page AND s.publicKey=d.key
    WHERE d.page=? AND d.binding=? AND d.method='M1' AND d.edition='revised'
      AND d.day BETWEEN ? AND ? AND s.retiredAt IS NOT NULL`,
        [page, binding, from, today]
      )
      .map((d) => d.day)
  );
  for (const row of days) if (row.key === 'page' && former.has(row.day)) row.includesRetired = true;
  const gaps = new Set(days.filter((d) => d.gap).map((d) => d.day));
  for (const row of days) if (row.key === 'page' && gaps.has(row.day)) row.gap = true;
  const pendingFrom = db.get<{ nextSlot: number }>(
    'SELECT nextSlot FROM m1_cursor WHERE page=? AND binding=? AND due IS NOT NULL',
    [page, binding]
  )?.nextSlot;
  // At most 90 indexed lookups per monitored service. No unbounded scan of
  // historical registration versions is needed for the manual intervals.
  const calendar = db.raw.prepare(`WITH RECURSIVE dates(d) AS (
    SELECT ? UNION ALL SELECT d+86400000 FROM dates WHERE d<?)
    SELECT d FROM dates WHERE coalesce((SELECT coalesce(ends,9223372036854775807)
    FROM source_registration WHERE page=? AND binding=? AND key=? AND starts<d+86400000
    ORDER BY starts DESC LIMIT 1),0)>d`);
  const first = db.raw.prepare(
    'SELECT starts FROM source_registration WHERE page=? AND binding=? AND key=? ORDER BY starts LIMIT 1'
  );
  const components = services(store, page).map(({ publicKey: key, label }) => {
    const start = first.get(page, binding, key)?.starts;
    return {
      key,
      label,
      active: activeKeys.has(key),
      ...(typeof start === 'number'
        ? {
            monitoringSince: start,
            scheduledDays: calendar.all(from, today, page, binding, key).map((row) => Number(row.d)),
          }
        : {}),
    };
  });
  return {
    generated: now,
    generation,
    measurement,
    watermark,
    pendingFrom,
    live,
    transitions: watermark !== null ? transitions(store, page, binding, watermark, live, now) : [],
    days,
    archiveDays,
    feed: plan !== 'launch',
    components,
    ...(preview
      ? { reports: [], changes: [], floor: 0, through: 0, epoch: '' }
      : archive(store, page, binding, languages, archiveDays)),
  };
}
