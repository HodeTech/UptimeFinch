import { randomUUID } from 'node:crypto';
import type { Database } from '../db/database.ts';
import type { StoreManager } from '../db/stores.ts';
import type { ValidatedObservationV1 } from '../domain/contracts.ts';
import {
  advanceSlowAlert, evaluateObservedSlot, evaluateRevisedSlot, graphNodesAsInput, initialSlowAlertState,
  hasFreshRecovery, observedCutoff, revisedCutoff, SLOT_CLOSE_DELAY_MS, validateGraph,
  type ComponentRuntime, type ComponentSlotResult, type GraphNode, type RawMinute, type SlotEvent,
  type SlowAlertState,
} from '../domain/m1/index.ts';
import { MINUTE_MS, formatUtc, minuteStartOf } from '../domain/time.ts';
import { AppError } from '../lib/errors.ts';
import type { AuditService } from './audit.ts';
import type { DependencyEdge, RegistrationRow } from './intake.ts';
import { pageFor, pageScope, requestProjection, type Scope } from './registry.ts';
import type { StaffAccess, StaffSession } from './staff.ts';

type Symptom = 'impact' | 'coverage' | 'sparse' | 'runner' | 'lag' | 'performance';
export type CaseState = 'open' | 'acknowledged' | 'mitigating' | 'watching' | 'closed';

export const CASE_TRANSITIONS: Record<CaseState, readonly CaseState[]> = {
  open: ['acknowledged', 'closed'], acknowledged: ['mitigating', 'watching', 'closed'],
  mitigating: ['watching'], watching: ['mitigating', 'closed'], closed: [],
};

interface CaseRow {
  id: string;
  component_id: string;
  symptom: Symptom;
  state: CaseState;
  generation: number;
  latest_at: number;
  closed_at: number | null;
  next_check: number | null;
  transition_count: number;
}

interface SeriesRow extends RegistrationRow {
  component_key: string;
}

interface RuntimeCounters {
  configured: string | undefined;
  unknown: number;
  clean: number;
  slow: SlowAlertState;
}

interface PersistedRuntime {
  streaks: [string, ComponentRuntime][];
  counters: [string, RuntimeCounters][];
}

interface Cursor {
  last_slot: number;
  generation: number;
  runtime_json: string;
}

const MAX_COMMITTED_SLOTS = 60;
const REOPEN_MS = 30 * MINUTE_MS;

function graphAt(db: Database, slot: number): GraphNode[] {
  const rows = db.all<SeriesRow>(`SELECT r.*, c.key AS component_key FROM series_registrations r
    JOIN components c ON c.id = r.component_id AND c.env_id = r.env_id
    WHERE r.from_slot <= ? AND (r.to_slot IS NULL OR r.to_slot > ?)
    AND ((c.active = 1 AND c.retired_at IS NULL) OR c.retired_at > ?)
    ORDER BY r.component_id,r.region,r.id`, [slot, slot, formatUtc(slot)]);
  const manual = db.all<{ id: string }>("SELECT id FROM components WHERE kind = 'manual' AND active = 1");
  const sources = new Map<string, SeriesRow[]>();
  const voters = new Map<string, Set<string>>();
  for (const row of rows) {
    const list = sources.get(row.component_id);
    if (list) list.push(row);
    else sources.set(row.component_id, [row]);
    if (row.kind === 'probe') {
      const members = voters.get(row.series) ?? new Set<string>();
      members.add(JSON.stringify([row.component_id, row.target_revision]));
      voters.set(row.series, members);
    }
  }
  const revision = db.get<{ edges_json: string }>(
    'SELECT edges_json FROM dependency_revisions WHERE effective_slot <= ? ORDER BY effective_slot DESC LIMIT 1', [slot]);
  const dependencies = JSON.parse(revision?.edges_json ?? '[]') as DependencyEdge[];
  const inputs = new Set([...sources.keys(), ...manual.map((item) => item.id)]);
  const edges = new Map<string, string[]>();
  for (const relationship of dependencies) {
    if (!inputs.has(relationship.componentId)) continue;
    const current = edges.get(relationship.componentId) ?? [];
    current.push(relationship.requiresId);
    edges.set(relationship.componentId, current);
    inputs.add(relationship.requiresId);
  }
  const result: GraphNode[] = [...inputs].map((key) => {
    const series = sources.get(key);
    const first = series?.[0];
    const dependsOn = edges.get(key) ?? [];
    if (!first && manual.some((item) => item.id === key)) return { key, kind: 'manual', dependsOn };
    if (!first || (first.kind === 'probe' && voters.get(first.series)?.size !== 1) ||
        series.some((row) => row.kind !== first.kind || row.series !== first.series || row.target_revision !== first.target_revision) ||
        (first.kind === 'traffic' && series.length !== 1)) {
      return { key, kind: 'measured', source: { type: 'none' }, dependsOn };
    }
    const source = first.kind === 'probe' ? { type: 'probe' as const, series: first.series }
      : { type: 'traffic' as const, series: first.series, region: first.region };
    return { key, kind: 'measured', source, dependsOn,
      registrationRevision: JSON.stringify(series.map((row) => [row.producer, row.target_revision, row.region])) };
  });
  return graphNodesAsInput(validateGraph(result));
}

function evidenceFor(db: Database, slot: number, cutoff: number): SlotEvent[] {
  return db.all<{ validated_json: string; received: number }>(
    `SELECT validated_json,received FROM (
      SELECT o.validated_json,o.received,ROW_NUMBER() OVER (PARTITION BY o.series,o.region ORDER BY o.revision DESC,o.event_id) AS rank
      FROM observation_receipts o JOIN series_registrations r ON r.id = o.registration_id
      WHERE o.slot = ? AND o.received <= ? AND r.from_slot <= o.slot AND (r.to_slot IS NULL OR r.to_slot > o.slot)
    ) WHERE rank = 1`,
    [slot, cutoff],
  ).map((row) => ({ ...JSON.parse(row.validated_json) as ValidatedObservationV1, receivedAt: row.received }));
}

function writeHistory(db: Database, slot: number, component: string, edition: 'observed' | 'revised', raw: RawMinute, now: number): void {
  if (raw.manual) return;
  const payload = JSON.stringify(raw);
  db.run(`INSERT INTO minute_history (slot,component_id,edition,state,detail_json)
    VALUES (?,?,?,?,?) ON CONFLICT (slot,component_id,edition) DO UPDATE SET
      state=excluded.state, detail_json=excluded.detail_json, edition_revision=minute_history.edition_revision+1, amended_at=?
    WHERE excluded.edition='revised' AND excluded.detail_json<>minute_history.detail_json`,
  [slot, component, edition, raw.state, payload, now]);
}

function recordCase(db: Database, component: string, symptom: Symptom, slot: number, now: number, details: string): void {
  let row = db.get<CaseRow>(`SELECT * FROM cases WHERE component_id = ? AND symptom = ? AND state <> 'closed'`, [component, symptom]);
  if (!row) {
    const previous = db.get<CaseRow>(`SELECT * FROM cases WHERE component_id = ? AND symptom = ? AND state = 'closed'
      ORDER BY closed_at DESC LIMIT 1`, [component, symptom]);
    if (previous && previous.closed_at !== null && now - previous.closed_at <= REOPEN_MS) {
      db.run(`UPDATE cases SET state='open',generation=generation+1,closed_at=NULL,next_check=? WHERE id = ?`,
        [now + REOPEN_MS, previous.id]);
      row = { ...previous, state: 'open', generation: previous.generation + 1, next_check: now + REOPEN_MS, closed_at: null };
    } else {
      const id = `case-${randomUUID()}`;
      db.run(`INSERT INTO cases (id,component_id,symptom,state,generation,opened_at,latest_at,next_check,previous_case_id)
        VALUES (?,?,?,'open',1,?,?,?,?)`, [id, component, symptom, now, slot, now + REOPEN_MS, previous?.id ?? null]);
      row = { id, component_id: component, symptom, state: 'open', generation: 1, latest_at: slot, closed_at: null, next_check: now + REOPEN_MS, transition_count: 0 };
    }
    db.run('INSERT INTO staff_alerts VALUES (?,?,?,?)', [row.id, row.generation, 'opened', now]);
  }
  db.run('INSERT OR IGNORE INTO case_evidence VALUES (?,?,?)', [row.id, slot, details]);
  db.run('UPDATE cases SET latest_at = MAX(latest_at, ?) WHERE id = ?', [slot, row.id]);

}

function symptoms(result: ComponentSlotResult, counter: RuntimeCounters): Symptom[] {
  const found: Symptom[] = [];
  if (result.raw.state === 'down' || result.raw.state === 'degraded') found.push('impact');
  if (counter.unknown >= 2) found.push('coverage');
  if (result.raw.traffic?.lowVolumeFailure) found.push('sparse');
  if (result.raw.regions && result.raw.missingRegions.length > 0) found.push('runner');
  if (counter.slow.stage === 'alert') found.push('performance');
  return found;
}

export class Evaluator {
  constructor(private readonly stores: StoreManager, private readonly staff: StaffAccess, private readonly audit: AuditService) {}

  run(envId: string, limit = MAX_COMMITTED_SLOTS): { finalized: number; revised: number; watermark: number | null } {
    if (!Number.isInteger(limit) || limit < 1 || limit > MAX_COMMITTED_SLOTS) throw new RangeError('invalid evaluation batch');
    const info = this.stores.getActiveEnvironmentInfo(envId);
    if (!info) throw new AppError(404, 'missing', 'environment unavailable');
    const db = this.stores.environment(envId);
    const now = this.stores.config.clock();
    // Receipts exactly at cutoff remain eligible, including when the scheduler wakes at the boundary.
    const closedSlot = minuteStartOf(now - SLOT_CLOSE_DELAY_MS - 1);
    let finalized = 0;
    let revised = 0;
    let watermark: number | null = null;
    for (let index = 0; index < limit; index += 1) {
      const updated = db.transaction(() => {
        const cursor = db.get<Cursor>('SELECT * FROM evaluator_state WHERE id = 1');
        const first = db.get<{ slot: number | null }>('SELECT MIN(from_slot) AS slot FROM series_registrations')?.slot;
        const slot = cursor ? cursor.last_slot + MINUTE_MS : first;
        if (slot == null || slot > closedSlot) return undefined;
        const graphNodes = graphAt(db, slot);
        const graph = validateGraph(graphNodes);
        const events = evidenceFor(db, slot, observedCutoff(slot));
        const persisted = cursor ? JSON.parse(cursor.runtime_json) as PersistedRuntime : { counters: [], streaks: [] };
        const runtime = new Map(persisted.streaks);
        const prior = new Map(persisted.counters);
        const counters = new Map<string, RuntimeCounters>();
        const result = evaluateObservedSlot(runtime, graph, events, slot);
        db.run('INSERT INTO evaluated_graphs VALUES (?,?)', [slot, JSON.stringify(graphNodes)]);
        db.run('DELETE FROM component_display WHERE watermark < ?', [slot + MINUTE_MS]);
        for (const [id, item] of result.components) {
          if (item.raw.manual) continue;
          const configuration = runtime.get(id)?.configurationSignature;
          const previous = prior.get(id);
          const matched = !item.configurationChanged && previous?.configured === configuration ? previous : undefined;
          const performance = item.raw.traffic?.performance?.firstMs;
          const record = {
            configured: configuration,
            unknown: item.raw.state === 'unknown' ? (matched?.unknown ?? 0) + 1 : 0,
            clean: item.raw.state === 'operational' ? Math.min(3, (matched?.clean ?? 0) + 1) : 0,
            slow: advanceSlowAlert(matched?.slow ?? initialSlowAlertState(),
              { qualified: performance !== undefined, firstP95Ms: performance?.p95 ?? null }),
          };
          counters.set(id, record);
          writeHistory(db, slot, id, 'observed', item.raw, now);
          writeHistory(db, slot, id, 'revised', item.raw, now);
          const presentation = JSON.stringify({
            recoveryChecks: item.recoveryChecks,
            regions: item.raw.regions && Object.fromEntries(Object.entries(item.raw.regions).map(([key, region]) =>
              [key, { state: region.state, observedAt: region.observedAt }])),
            lowVolume: item.raw.traffic !== undefined && item.raw.traffic.complete && !item.raw.traffic.qualifying,
          });
          db.run(`INSERT OR REPLACE INTO component_display
            (component_id,state,last_at,inherited_failure,inherited_at,watermark,clean_streak,presentation_json) VALUES (?,?,?,?,?,?,?,?)`,
          [id, item.display, item.lastEvidenceAt, Number(item.raw.inheritedFailure), item.inheritedEvidenceAt, slot + MINUTE_MS, record.clean, presentation]);
          const findings = symptoms(item, record);
          const detail = JSON.stringify({ state: item.raw.state, missingRegions: item.raw.missingRegions, sources: item.raw.sources ?? [] });
          for (const symptom of findings) recordCase(db, id, symptom, slot, now, detail);
          if (now - observedCutoff(slot) > MINUTE_MS) recordCase(db, id, 'lag', slot, now, '{}');
        }
        for (const due of db.all<CaseRow>("SELECT * FROM cases WHERE state <> 'closed' AND next_check <= ?", [now])) {
          db.run('INSERT OR IGNORE INTO staff_alerts VALUES (?,?,?,?)', [due.id, due.generation, `checkpoint-${due.next_check}`, now]);
          db.run('UPDATE cases SET next_check = ? WHERE id = ?', [now + REOPEN_MS, due.id]);
        }
        if (db.get('SELECT 1 FROM observation_receipts WHERE slot = ? AND received > ? AND received <= ?',
          [slot, observedCutoff(slot), revisedCutoff(slot)])) {
          for (const [id, raw] of evaluateRevisedSlot(graph, evidenceFor(db, slot, revisedCutoff(slot)), slot)) {
            writeHistory(db, slot, id, 'revised', raw, now);
          }
        }
        db.run('DELETE FROM revised_dirty WHERE slot = ?', [slot]);
        db.run(`INSERT INTO evaluator_state VALUES (1,?,?,?) ON CONFLICT (id) DO UPDATE SET
          last_slot=excluded.last_slot,generation=excluded.generation,runtime_json=excluded.runtime_json`,
        [slot, (cursor?.generation ?? 0) + 1, JSON.stringify({ streaks: [...runtime], counters: [...counters] } satisfies PersistedRuntime)]);
        for (const page of db.all<{ id: string }>('SELECT id FROM pages WHERE env_id = ? AND active = 1', [envId])) {
          requestProjection(this.stores, pageScope(info, page.id), 'measurement');
        }
        return slot + MINUTE_MS;
      });
      if (updated === undefined) break;
      watermark = updated;
      finalized += 1;
    }
    db.transaction(() => {
      const cursor = db.get<Cursor>('SELECT * FROM evaluator_state WHERE id = 1');
      if (!cursor) return;
      watermark = cursor.last_slot + MINUTE_MS;
      const dirty = db.all<{ slot: number }>('SELECT slot FROM revised_dirty WHERE slot <= ? ORDER BY slot LIMIT ?', [cursor.last_slot, limit]);
      for (const { slot } of dirty) {
        const pin = db.get<{ graph_json: string }>('SELECT graph_json FROM evaluated_graphs WHERE slot = ?', [slot]);
        if (pin) {
          const graph = validateGraph(JSON.parse(pin.graph_json) as GraphNode[]);
          for (const [id, raw] of evaluateRevisedSlot(graph, evidenceFor(db, slot, revisedCutoff(slot)), slot)) {
            writeHistory(db, slot, id, 'revised', raw, now);
          }
          revised += 1;
        }
        db.run('DELETE FROM revised_dirty WHERE slot = ?', [slot]);
      }
      if (revised > 0) {
        for (const page of db.all<{ id: string }>('SELECT id FROM pages WHERE env_id=? AND active=1', [envId])) {
          requestProjection(this.stores, pageScope(info, page.id), 'revised-history');
        }
      }
    });
    return { finalized, revised, watermark };
  }

  transition(session: StaffSession, scope: Scope & { envId: string }, caseId: string, next: CaseState, reference?: string, checkpoint?: number): void {
    this.stores.registry.transaction(() => {
      const environment = this.stores.getActiveEnvironmentInfo(scope.envId);
      if (!environment || environment.orgId !== scope.orgId || environment.productId !== scope.productId ||
          (scope.pageId && !pageFor(this.stores, scope.envId, scope.pageId))) throw new AppError(403, 'scope', 'case scope unavailable');
      const grant = this.staff.requireGrant(session, scope, ['responder']);
      const db = this.stores.environment(scope.envId);
      db.transaction(() => {
        const row = db.get<CaseRow>('SELECT * FROM cases WHERE id = ?', [caseId]);
        const now = this.stores.config.clock();
        if (!row || (scope.pageId && !db.get(`SELECT id FROM page_items WHERE page_id=? AND component_id=? AND active=1
          AND (visible_until IS NULL OR visible_until>?)`, [scope.pageId, row.component_id, now]))) throw new AppError(403, 'scope', 'case unavailable');
        if (!CASE_TRANSITIONS[row.state].includes(next)) throw new AppError(409, 'conflict', 'case cannot transition');
        if (reference !== undefined && !/^false-alert-[a-z0-9-]{1,40}$/u.test(reference)) {
          throw new AppError(422, 'invalid', 'use an opaque dismissal reference');
        }
        if (checkpoint !== undefined && (!Number.isSafeInteger(checkpoint) || checkpoint <= now)) {
          throw new AppError(422, 'invalid', 'case checkpoint must be in the future');
        }
        if (next === 'closed') {
          const display = db.get<{ state: string; last_at: number | null; clean_streak: number; watermark: number }>(
            'SELECT state,last_at,clean_streak,watermark FROM component_display WHERE component_id = ?', [row.component_id]);
          const recovered = display && hasFreshRecovery(display, now);
          if (!recovered) {
            if (!reference) {
              throw new AppError(409, 'conflict', 'record independent recovery or reviewed dismissal');
            }
            const pending = db.get<{ requester: string; grant_id: string }>(`SELECT requester,grant_id FROM dismissal_requests
              WHERE case_id=? AND generation=? AND transition_count=? AND latest_at=? AND reference=? AND expires_at>?`,
            [row.id, row.generation, row.transition_count, row.latest_at, reference, now]);
            if (!pending || !this.staff.matchesGrant(pending.requester, pending.grant_id, scope, 'responder')) {
              db.run(`INSERT OR REPLACE INTO dismissal_requests VALUES (?,?,?,?,?,?,?,?)`,
                [row.id, row.generation, row.transition_count, row.latest_at, reference, session.userId, grant.id, now + REOPEN_MS]);
              this.audit.record({ scope, actor: { type: 'staff', id: session.userId }, action: 'case.dismissal-request',
                targetType: 'case', targetId: caseId, outcome: 'allowed', detail: { reference, generation: row.generation } });
              return;
            }
            if (pending.requester === session.userId) throw new AppError(403, 'scope', 'independent responder review required');
            this.audit.record({ scope, actor: { type: 'staff', id: session.userId }, action: 'case.dismissal-review',
              targetType: 'case', targetId: caseId, outcome: 'allowed',
              detail: { reference, requester: pending.requester, generation: row.generation } });
          }
        }
        db.run('DELETE FROM dismissal_requests WHERE case_id=?', [row.id]);
        db.run('UPDATE cases SET state = ?, owner_id = ?, closed_at = ?, next_check = ?, transition_count = transition_count + 1 WHERE id = ?',
          [next, session.userId, next === 'closed' ? now : null, next === 'closed' ? null : checkpoint ?? now + REOPEN_MS, row.id]);
        db.run('INSERT OR IGNORE INTO staff_alerts VALUES (?,?,?,?)', [row.id, row.generation, `transition-${row.transition_count + 1}-${next}`, now]);
        this.audit.record({ scope, actor: { type: 'staff', id: session.userId }, action: 'case.transition',
          targetType: 'case', targetId: caseId, outcome: 'allowed', detail: { state: next, reference } });
      });
    });
  }
}
