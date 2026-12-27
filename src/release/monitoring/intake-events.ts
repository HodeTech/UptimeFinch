import type { DatabaseSync } from 'node:sqlite';
import { validateObservationV1, type ValidatedObservationV1 } from '../../domain/contracts.ts';
import {
  observedCutoff,
  revisedCutoff,
  PROBE_MAX_DURATION_MS,
  PROBE_START_WINDOW_MS,
  type SlotEvent,
} from '../../domain/m1/slot.ts';
import { DAY_MS, MINUTE_MS, formatUtc } from '../../domain/time.ts';
import { sha256Hex } from '../../lib/crypto.ts';
import { parseStrictJson } from '../../lib/strict-json.ts';
import type { Store } from '../core.ts';

export const retention = 7 * DAY_MS;

export function slotEvents(store: Store, page: string, binding: number, startAt: number): SlotEvent[] {
  const rows = store.db.all<{ received: number; body: string }>(
    `
    SELECT received,body FROM observation WHERE page=? AND binding=? AND slot=?
    ORDER BY series,region,revision`,
    [page, binding, startAt]
  );
  return rows.map((r) => ({ ...(JSON.parse(r.body) as ValidatedObservationV1), receivedAt: r.received }));
}

// A chain has exactly one highest revision per cutoff. SQLite returns the
// columns of that row with a single max(). Never decode superseded payloads
// in the shared writer loop. Keep the full chain for audit and replay.
export function decisionEvents(store: Store, page: string, binding: number, startAt: number): SlotEvent[] {
  return store.db
    .all<{ received: number; body: string }>(
      `
  SELECT received,body,max(revision) FROM observation WHERE page=? AND binding=? AND slot=?
  GROUP BY series,region,eligibility`,
      [page, binding, startAt]
    )
    .map((r) => ({ ...(JSON.parse(r.body) as ValidatedObservationV1), receivedAt: r.received }));
}

// Keep a whole slot until evaluation and replay have both finished. The
// ordinary seven-day receipt horizon still controls duplicate responses.
export const compactedSlot = `
  NOT EXISTS (SELECT 1 FROM m1_dirty d WHERE d.page=observation.page AND d.binding=observation.binding AND d.slot=observation.slot)
  AND NOT EXISTS (SELECT 1 FROM m1_slot s WHERE s.page=observation.page AND s.binding=observation.binding AND s.slot=observation.slot)`;

export function cleanIntake(store: Store) {
  const { db, now } = store;
  db.transaction(() => {
    // Limit writable rows after excluding retained evidence. A full page
    // of pinned observations must not starve unrelated expired receipts.
    db.run(
      'DELETE FROM observation_attempt WHERE rowid IN (SELECT rowid FROM observation_attempt WHERE at<=? ORDER BY at LIMIT 4096)',
      [now - MINUTE_MS]
    );
    db.run(
      'DELETE FROM observer_run WHERE rowid IN (SELECT rowid FROM observer_run WHERE slot<? ORDER BY slot LIMIT 4096)',
      [now - retention]
    );
    const removed = db.all<{ page: string; binding: number }>(
      `DELETE FROM observation_queue WHERE rowid IN (
      SELECT rowid FROM observation_queue WHERE expires<=? ORDER BY expires LIMIT 4096) RETURNING page,binding`,
      [now]
    );
    for (const [scope, location] of new Map(removed.map((r) => [JSON.stringify([r.page, r.binding]), r])))
      store.event('system', 'observation_expired', scope, 'monitoring', location);
    db.run(
      `DELETE FROM observation WHERE rowid IN (
      SELECT rowid FROM observation WHERE received<? AND ${compactedSlot} ORDER BY received LIMIT 4096)`,
      [now - retention]
    );
  });
}

// Verify both the historical registration and the persisted run state.
// An active claim can be recovered before a result or interruption is recorded.
function validateRuns(db: DatabaseSync) {
  const invalid = db
    .prepare(
      `SELECT 1 FROM observer_run r LEFT JOIN source_registration s ON s.revision=r.registration
  WHERE s.page IS NOT r.page OR s.binding IS NOT r.binding OR s.series IS NOT r.series
    OR s.starts>r.slot OR s.ends<=r.slot OR json_extract(s.source,'$.kind') IS NOT 'probe'
    OR json_extract(s.source,'$.producers.'||r.region) IS NOT r.producer
    OR typeof(r.slot)<>'integer' OR r.slot<0 OR r.slot%60000<>0
    OR typeof(r.heartbeat)<>'integer' OR r.heartbeat<0 OR r.selfTest IS NULL OR r.selfTest NOT IN (0,1)
    OR (r.skew IS NOT NULL AND typeof(r.skew)<>'integer')
    OR (r.started IS NOT NULL AND (typeof(r.started)<>'integer' OR r.started<r.slot OR r.started>r.slot+?
      OR r.started<r.heartbeat OR r.selfTest<>1 OR r.skew IS NULL OR r.skew NOT BETWEEN -5000 AND 5000))
    OR (r.result IS NULL)<>(r.duration IS NULL)
    OR (r.duration IS NOT NULL AND (typeof(r.duration)<>'integer' OR r.duration NOT BETWEEN 0 AND ?))
    OR CASE
      WHEN r.reason IS NULL THEN r.started IS NULL OR coalesce(r.result,'pass') NOT IN ('pass','dns','tls','connect','timeout','response')
      WHEN r.reason='authority' THEN r.result IS NOT NULL
      WHEN r.reason='missed' THEN r.started IS NOT NULL OR r.result IS NOT NULL
      WHEN r.reason='interrupted' THEN r.started IS NULL OR r.result IS NOT NULL
      WHEN r.reason='transport' THEN r.started IS NULL OR r.result IS NOT 'runner' OR r.duration IS NOT 0
      WHEN r.reason='self-test' THEN r.started IS NOT NULL OR r.selfTest<>0 OR coalesce(r.result,'runner')<>'runner' OR coalesce(r.duration,0)<>0
      WHEN r.reason='clock' THEN r.started IS NOT NULL OR r.selfTest<>1 OR r.skew BETWEEN -5000 AND 5000 OR coalesce(r.result,'runner')<>'runner' OR coalesce(r.duration,0)<>0
      ELSE 1 END LIMIT 1`
    )
    .get(PROBE_START_WINDOW_MS, PROBE_MAX_DURATION_MS);
  if (invalid) throw new Error('Invalid observer run');
}

export function validateIntake(db: DatabaseSync) {
  validateRuns(db);
  const broken = db
    .prepare(
      `SELECT 1 FROM observation o LEFT JOIN observation prior
    ON prior.page=o.page AND prior.binding=o.binding AND prior.series=o.series AND prior.region=o.region
    AND prior.slot=o.slot AND prior.revision=o.revision-1
    WHERE o.revision>1 AND ((prior.event IS NULL AND (
       EXISTS (SELECT 1 FROM m1_dirty d WHERE d.page=o.page AND d.binding=o.binding AND d.slot=o.slot)
       OR EXISTS (SELECT 1 FROM m1_slot s WHERE s.page=o.page AND s.binding=o.binding AND s.slot=o.slot)))
       OR (prior.event IS NOT NULL AND (prior.producer<>o.producer OR prior.received>o.received
        OR prior.event IS NOT json_extract(o.body,'$.replaces')))) LIMIT 1`
    )
    .get();
  if (broken) throw new Error('Broken observation chain');
  // Check the original authorization window, never a current or replacement map.
  const mismatch = db
    .prepare(
      `SELECT 1 FROM observation o LEFT JOIN source_registration s ON s.revision=o.registration
    WHERE s.page IS NOT o.page OR s.binding IS NOT o.binding OR s.starts>o.slot OR s.ends<=o.slot
    OR o.series IS NOT s.series OR json_extract(o.body,'$.map') IS NOT s.map
    OR json_extract(o.body,'$.release') IS NOT s.release
    OR json_extract(o.body,'$.kind') IS NOT json_extract(s.source,'$.kind')
    OR CASE WHEN json_extract(s.source,'$.kind')='probe'
      THEN json_extract(s.source,'$.producers.'||o.region) IS NOT o.producer
      ELSE json_extract(s.source,'$.region') IS NOT o.region OR json_extract(s.source,'$.producer') IS NOT o.producer END LIMIT 1`
    )
    .get();
  if (mismatch) throw new Error('Unmapped observation');
  for (const row of db.prepare('SELECT * FROM observation').iterate()) {
    const body = String(row.body);
    const { startAt, observedAt, ...wire } = JSON.parse(body) as ValidatedObservationV1;
    const received = Number(row.received);
    const event = validateObservationV1(
      { ...wire, start: formatUtc(startAt), observed: formatUtc(observedAt) },
      { nowMs: received }
    );
    if (
      !Number.isSafeInteger(received) ||
      row.event !== event.id ||
      row.producer !== event.producer ||
      row.slot !== event.startAt ||
      row.series !== event.series ||
      row.region !== event.region ||
      row.revision !== event.revision ||
      row.digest !== sha256Hex(body) ||
      JSON.stringify(event) !== body ||
      received > revisedCutoff(startAt) ||
      row.eligibility !== (received <= observedCutoff(startAt) ? 'observed' : 'revised')
    )
      throw new Error('Invalid observation receipt');
  }
  validateQueue(db);
}

function validateQueue(db: DatabaseSync) {
  if (db.prepare('SELECT 1 FROM observation_queue GROUP BY page,binding HAVING count(*)>1800 LIMIT 1').get())
    throw new Error('Observation queue over capacity');
  for (const row of db.prepare('SELECT * FROM observation_queue').iterate()) {
    const event = validateObservationV1(parseStrictJson(String(row.body), 8192));
    if (
      row.digest !== sha256Hex(JSON.stringify(event)) ||
      row.producer !== event.producer ||
      row.event !== event.id ||
      row.slot !== event.startAt ||
      row.predecessor !== (event.replaces ?? null) ||
      row.revision !== event.revision ||
      row.lane !== (event.kind === 'probe' ? event.region : 'traffic') ||
      !Number.isSafeInteger(row.attempts) ||
      Number(row.attempts) < 0 ||
      !Number.isSafeInteger(row.due) ||
      !Number.isSafeInteger(row.expires) ||
      Number(row.expires) <= event.observedAt ||
      Number(row.expires) > event.observedAt + 15 * MINUTE_MS
    )
      throw new Error('Invalid observation queue');
  }
}
