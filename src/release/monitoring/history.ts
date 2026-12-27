import { decisionEvents } from './intake-events.ts';

import { correct } from './revisions.ts';
import type { Slot } from './metrics.ts';
import {
  EVIDENCE_TTL_MS,
  evaluateObservedSlot,
  validateGraph,
  type GraphNode,
  computePeriodMetrics,
  type PeriodCounts,
  type RawState,
} from '../../domain/m1/index.ts';
import { DAY_MS, MINUTE_MS, isMonthRevisionSealed, utcMonthBounds } from '../../domain/time.ts';
import { currentTargets, registrations } from './sources-policy.ts';
import { voteGrants } from './intake-grants.ts';
import type { Registration } from './types.ts';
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

// A newer traffic bucket cannot keep an older required probe fresh. Apply
// the same transitive limit to public status and responder recovery.
export function dependencyDeadlines(
  sources: readonly Registration[],
  items: readonly Pick<LiveItem, 'key' | 'state' | 'recoveryChecks' | 'evidenceAt'>[]
) {
  const byKey = new Map(items.map((item) => [item.key, item]));
  const until = new Map<string, number>();
  for (let i = 0; i < sources.length; i++) {
    let changed = false;
    for (const r of sources) {
      const item = byKey.get(r.key);
      if (!item || (item.state !== 'operational' && !item.recoveryChecks)) continue;
      for (const key of r.dependsOn) {
        const dep = byKey.get(key);
        const at = Math.min((dep?.evidenceAt ?? 0) + EVIDENCE_TTL_MS, until.get(key) ?? Infinity);
        if (at < (until.get(r.key) ?? Infinity)) {
          until.set(r.key, at);
          changed = true;
        }
      }
    }
    if (!changed) break;
  }
  return until;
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
export function liveDisplay(
  store: Store,
  page: string,
  binding: number,
  now = store.now,
  until?: ReadonlyMap<string, number>,
  reclassified?: Map<string, string>
) {
  const cursor = store.db.get<{ generation: number; watermark: number | null; display: string }>(
    'SELECT generation,watermark,display FROM m1_cursor JOIN page_identity USING(page,binding) WHERE page=? AND binding=?',
    [page, binding]
  );
  if (!cursor) return { generation: 0, watermark: null, items: [] as LiveItem[] };
  if (cursor.watermark === null)
    return { generation: cursor.generation, watermark: null, items: [] as LiveItem[] };
  const allowed = currentTargets(store, page, binding, now);
  const slot = cursor.watermark - MINUTE_MS;
  const records = registrations(store, page, binding, slot);
  const authority = until ?? voteGrants(store, page, binding, slot, records);
  const active = new Set(
    store.db
      .all<{ publicKey: string }>('SELECT publicKey FROM service WHERE page=? AND retiredAt IS NULL', [page])
      .map((x) => x.publicKey)
  );
  const displayed = (JSON.parse(cursor.display) as LiveItem[]).filter((item) => active.has(item.key));
  const result = { generation: cursor.generation, watermark: cursor.watermark, items: displayed };
  const continuous = (series: string, producer: string) => (authority.get(series + '/' + producer) ?? 0) > now;
  if (
    !displayed.length ||
    (records.length === displayed.length &&
      records.every((r) => {
        const source = r.source;
        const writers = source.kind === 'probe' ? [source.producers.a, source.producers.b] : [source.producer];
        return allowed.has(r.revision) && writers.every((w) => continuous(source.series, w));
      }))
  )
    return result;

  // Reclassify only the still-authorized inputs from the observed edition.
  // One lost vote is a gap, not a reason to erase another runner's failure.
  const graph = store.db.get<{ graph: string }>(
    'SELECT graph FROM m1_slot WHERE page=? AND binding=? AND slot=?',
    [page, binding, slot]
  );
  const events = graph
    ? decisionEvents(store, page, binding, slot).filter((e) => {
        const record = records.find((r) => r.source.series === e.series);
        if (!record || !allowed.has(record.revision)) return false;
        const { source } = record;
        if (source.kind === 'traffic') return continuous(e.series, source.producer);
        return e.kind === 'probe' && continuous(e.series, source.producers[e.region]);
      })
    : [];
  const remaining = graph
    ? evaluateObservedSlot(new Map(), validateGraph(JSON.parse(graph.graph) as GraphNode[]), events, slot)
        .components
    : undefined;
  result.items = displayed.map((item) => {
    const raw = remaining?.get(item.key)?.raw;
    reclassified?.set(item.key, raw?.state ?? 'unknown');
    if (raw?.state === 'operational') return item;
    const state = raw?.state === 'down' ? item.state : (raw?.state ?? 'unknown');
    return {
      key: item.key,
      state,
      evidenceAt: raw?.evidenceAt ?? null,
      inheritedFailure: raw?.inheritedFailure ?? false,
      inheritedEvidenceAt: raw?.inheritedEvidenceAt ?? null,
      recoveryChecks: 0,
      cleanStreak: 0,
      lowVolume: !!raw?.traffic?.complete && !raw.traffic.qualifying,
      regions: raw?.regions,
    };
  });
  return result;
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
    // Expiry is a clock transition and has no page-state trigger.
    db.run(
      `UPDATE m1_cursor SET due=NULL WHERE rowid IN (SELECT c.rowid FROM m1_cursor c
      JOIN pages p ON p.id=c.page LEFT JOIN platforms a ON a.domain=p.domain AND a.owner=p.owner
      WHERE c.due IS NOT NULL AND (a.until IS NULL OR a.until<=?) LIMIT 100)`,
      [now]
    );
    // Complete revisions against the detached partition's pinned graph. An
    // unsealed orphan has no observed edition to amend and never enters live actions.
    for (const r of db.all<Slot & { sealed: number }>(
      `SELECT d.*,s.slot IS NOT NULL sealed FROM m1_dirty d
      JOIN m1_cursor c USING(page,binding) LEFT JOIN page_identity i USING(page,binding)
      LEFT JOIN m1_slot s USING(page,binding,slot)
      WHERE i.page IS NULL OR (c.due IS NULL AND (s.slot IS NOT NULL OR d.slot<=?))
      ORDER BY d.page,d.binding,d.slot LIMIT 100`,
      [now - 7 * DAY_MS]
    )) {
      if (r.sealed) {
        correct(store, r);
        db.run(
          `UPDATE pages SET dirty=1,retry=0 WHERE id=? AND state='active'
          AND EXISTS(SELECT 1 FROM page_identity WHERE page=? AND binding=?)`,
          [r.page, r.page, r.binding]
        );
      }
      db.run('DELETE FROM m1_dirty WHERE page=? AND binding=? AND slot=?', [r.page, r.binding, r.slot]);
    }
    db.run(
      `DELETE FROM m1_slot WHERE rowid IN (SELECT s.rowid FROM m1_slot s
      WHERE slot<=? AND NOT EXISTS(SELECT 1 FROM m1_dirty d WHERE d.page=s.page AND d.binding=s.binding AND d.slot=s.slot)
      ORDER BY slot LIMIT 120)`,
      [now - 7 * DAY_MS]
    );
    db.run(
      `DELETE FROM m1_day WHERE (page,binding,key,day,method) IN
      (SELECT page,binding,key,day,method FROM m1_day d
       WHERE day<=? AND edition='observed' AND NOT EXISTS (
         SELECT 1 FROM m1_slot s WHERE s.page=d.page AND s.binding=d.binding AND s.slot>=d.day AND s.slot<d.day+86400000)
       ORDER BY day LIMIT 250)`,
      [now - 400 * DAY_MS]
    );
  });
}
