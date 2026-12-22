import { computePeriodMetrics, type PeriodCounts, type RawState } from '../../domain/m1/index.ts';
import { DAY_MS, MINUTE_MS, isMonthRevisionSealed, utcMonthBounds } from '../../domain/time.ts';
import { currentTargets, registrations } from './sources-policy.ts';
import { granted } from './intake-grants.ts';
import { check, type Store } from '../core.ts';

type Region = { state: 'operational' | 'down' | 'missing'; observedAt: number | null };
export interface LiveItem {
  key: string;
  state: RawState;
  evidenceAt: number | null;
  inheritedFailure: boolean;
  inheritedEvidenceAt: number | null;
  recoveryChecks: number;
  cleanStreak: number;
  regions?: { a: Region; b: Region };
  lowVolume: boolean;
}

export type Edition = 'observed' | 'revised';
export interface Daily extends PeriodCounts {
  key: string;
  day: number;
  ok: number;
  attempts: number;
  complete: number;
  probes: number;
  votes: number;
  correction: number | null;
  revision: number;
}

// This is a sealed observation, before reader-time expiry. A missing watermark
// never asserts health. Retired service keys do not belong in a new projection.
export function liveDisplay(store: Store, page: string, binding: number) {
  const cursor = store.db.get<{ generation: number; watermark: number | null; display: string }>(
    'SELECT generation,watermark,display FROM m1_cursor JOIN page_identity USING(page,binding) WHERE page=? AND binding=?',
    [page, binding]
  );
  if (!cursor) return { generation: 0, watermark: null, items: [] as LiveItem[] };
  if (!cursor.watermark) return { generation: cursor.generation, watermark: null, items: [] as LiveItem[] };
  const { now } = store;
  const allowed = currentTargets(store, page, binding, now);
  const authorized = new Set<string>();
  const records = registrations(store, page, binding, cursor.watermark - MINUTE_MS);
  // Treat loss of any current required source as missing evidence, including
  // an old map superseded between admission and publication.
  const usable = new Set(records.filter((r) => allowed.has(r.revision) && granted(store, r, now)).map((r) => r.key));
  for (let i = 0; i < records.length; i++) {
    const size = authorized.size;
    for (const r of records)
      if (usable.has(r.key) && r.dependsOn.every((key) => authorized.has(key))) authorized.add(r.key);
    if (authorized.size === size) break;
  }
  const active = new Set(
    store.db
      .all<{ publicKey: string }>('SELECT publicKey FROM service WHERE page=? AND retiredAt IS NULL', [page])
      .map((x) => x.publicKey)
  );
  const items = (JSON.parse(cursor.display) as LiveItem[])
    .filter((x) => active.has(x.key))
    .map((item) =>
      authorized.has(item.key)
        ? item
        : {
            key: item.key,
            state: 'unknown' as const,
            evidenceAt: null,
            inheritedFailure: false,
            inheritedEvidenceAt: null,
            recoveryChecks: 0,
            cleanStreak: 0,
            lowVolume: false,
          }
    );
  return { generation: cursor.generation, watermark: cursor.watermark, items };
}

// Private totals. Public projection is limited to day labels and qualitative states.
export function dailyHistory(
  store: Store,
  page: string,
  binding: number,
  fromDay: number,
  days: number,
  edition: Edition = 'revised'
) {
  check(
    Number.isSafeInteger(fromDay) && fromDay % DAY_MS === 0 && Number.isSafeInteger(days) && days >= 1 && days <= 90
  );
  return store.db.all<Daily>(
    `SELECT key,day,D,G,H,U,ok,attempts,complete,probes,votes,correction,revision
    FROM m1_day JOIN page_identity USING(page,binding)
    WHERE page=? AND binding=? AND method='M1' AND edition=? AND day>=? AND day<?
    AND (key='page' OR EXISTS(SELECT 1 FROM service s WHERE s.page=m1_day.page AND s.publicKey=m1_day.key AND s.retiredAt IS NULL))
    ORDER BY day,key LIMIT 4590`,
    [page, binding, edition, fromDay, fromDay + days * DAY_MS]
  );
}

export function monthHistory(
  store: Store,
  page: string,
  binding: number,
  key: string,
  monthStart: number,
  edition: Edition = 'revised'
) {
  const start = new Date(monthStart);
  check(Number.isSafeInteger(monthStart) && start.getUTCDate() === 1 && monthStart % DAY_MS === 0);
  const { end } = utcMonthBounds(start.getUTCFullYear(), start.getUTCMonth());
  const totals = store.db.get<Omit<Daily, 'day' | 'key' | 'revision'>>(
    `SELECT
    coalesce(sum(D),0) D,coalesce(sum(G),0) G,coalesce(sum(H),0) H,coalesce(sum(U),0) U,
    coalesce(sum(ok),0) ok,coalesce(sum(attempts),0) attempts,coalesce(sum(complete),0) complete,
    coalesce(sum(probes),0) probes,coalesce(sum(votes),0) votes,max(correction) correction
    FROM m1_day JOIN page_identity USING(page,binding)
    WHERE page=? AND binding=? AND key=? AND method='M1' AND edition=? AND day>=? AND day<?`,
    [page, binding, key, edition, monthStart, end]
  )!;
  const metrics = computePeriodMetrics(totals);
  const pending = store.db.get(
    `SELECT 1 FROM m1_cursor c WHERE page=? AND binding=? AND
    ((due IS NOT NULL AND nextSlot<?) OR (?='revised' AND EXISTS(SELECT 1 FROM m1_dirty d
      WHERE d.page=c.page AND d.binding=c.binding AND d.slot>=? AND d.slot<?)))`,
    [page, binding, end, edition, monthStart, end]
  );
  return {
    ...totals,
    ...metrics,
    partial: metrics.E !== (end - monthStart) / MINUTE_MS,
    provisional: !isMonthRevisionSealed(end, store.now) || !!pending,
  };
}

// Only the seven-day window supports exact minute replay. Never discard work
// still owed to a live partition, or leave a stale binding pinning it forever.
export function cleanHistory(store: Store) {
  const { db, now } = store;
  db.transaction(() => {
    db.run(`DELETE FROM m1_dirty WHERE rowid IN (SELECT d.rowid FROM m1_dirty d
      LEFT JOIN page_identity i USING(page,binding) WHERE i.page IS NULL LIMIT 500)`);
    db.run(
      `DELETE FROM m1_slot WHERE rowid IN (SELECT s.rowid FROM m1_slot s
      WHERE slot<=? AND NOT EXISTS(SELECT 1 FROM m1_dirty d WHERE d.page=s.page AND d.binding=s.binding AND d.slot=s.slot)
      ORDER BY slot LIMIT 120)`,
      [now - 7 * DAY_MS]
    );
    db.run(
      `DELETE FROM m1_day WHERE rowid IN (SELECT rowid FROM m1_day
      WHERE day<=? ORDER BY day LIMIT 500)`,
      [now - 400 * DAY_MS]
    );
  });
}
