import {
  evaluateObservedSlot,
  evaluateRevisedSlot,
  observedCutoff,
  revisedCutoff,
  validateGraph,
  type ComponentGraph,
  type ComponentRuntime,
  type ComponentSlotResult,
  type GraphNode,
  type RawMinute,
  type SlotEvent,
} from '../../domain/m1/index.ts';
import { isMinuteAligned, MINUTE_MS } from '../../domain/time.ts';
import { check, type Store } from '../core.ts';
import { observeCase } from './cases.ts';
import type { LiveItem } from './history.ts';
import { slotEvents } from './intake-events.ts';
import { amendMinutes, includePage, recordMinute, type Slot } from './metrics.ts';
import { registrations } from './sources-policy.ts';
import type { Registration } from './types.ts';

export { evaluationSchema } from './evaluate-schema.ts';
export {
  cleanHistory,
  dailyHistory,
  liveDisplay,
  monthHistory,
  type Daily,
  type Edition,
  type LiveItem,
} from './history.ts';
export { validateEvaluation } from './evaluate-validate.ts';

interface Cursor {
  page: string;
  binding: number;
  generation: number;
  nextSlot: number;
  watermark: number | null;
  runtime: string;
  display: string;
}

// Admission is inclusive through t+120s. No writer may seal the minute while
// there is still an eligible receipt time, even on a delayed scheduler tick.
const dueAt = (slot: number) => observedCutoff(slot) + 1;

export function startMonitoring(store: Store, page: string, binding: number, from: number) {
  check(isMinuteAligned(from));
  const { db } = store;
  db.run(
    `INSERT INTO m1_cursor(page,binding,nextSlot,due) VALUES(?,?,?,?)
   ON CONFLICT(page,binding) DO UPDATE SET nextSlot=CASE WHEN due IS NULL THEN excluded.nextSlot ELSE min(nextSlot,excluded.nextSlot) END,
   due=min(coalesce(due,excluded.due),excluded.due) WHERE watermark IS NULL OR (due IS NULL AND nextSlot<=excluded.nextSlot)`,
    [page, binding, from, dueAt(from)]
  );
  check(db.get('SELECT 1 FROM m1_cursor WHERE page=? AND binding=? AND nextSlot<=?', [page, binding, from]), 409);
}

export function dirtySlot(store: Store, page: string, binding: number, startAt: number) {
  store.db.run('INSERT INTO m1_dirty(page,binding,slot) VALUES(?,?,?) ON CONFLICT DO NOTHING', [
    page,
    binding,
    startAt,
  ]);
  store.db.run('UPDATE m1_cursor SET due=min(coalesce(due,?),?) WHERE page=? AND binding=? AND nextSlot>?', [
    store.now,
    store.now,
    page,
    binding,
    startAt,
  ]);
}

function pin(active: Registration[]): GraphNode[] {
  const nodes: GraphNode[] = active.map(({ key, source, dependsOn, revision, map, release }) => ({
    key,
    kind: 'measured',
    dependsOn,
    registrationRevision: JSON.stringify([revision, map, release, source.targetRevision]),
    source:
      source.kind === 'probe'
        ? { type: 'probe', series: source.series }
        : { type: 'traffic', series: source.series, region: source.region },
  }));
  // Losing a dependency cannot promote its dependents to healthy. A placeholder
  // has no own history, active minute, case, or public identity.
  const keys = new Set(nodes.map((x) => x.key));
  for (const key of new Set(active.flatMap((r) => r.dependsOn)))
    if (!keys.has(key)) nodes.push({ key, kind: 'measured', source: { type: 'none' }, dependsOn: [] });
  return nodes;
}

function present(key: string, item: ComponentSlotResult, prior?: LiveItem): LiveItem {
  const { raw } = item;
  const region = (r: 'a' | 'b') => ({ state: raw.regions![r].state, observedAt: raw.regions![r].observedAt });
  return {
    key,
    state: item.display,
    evidenceAt: item.lastEvidenceAt,
    inheritedFailure: raw.inheritedFailure,
    inheritedEvidenceAt: item.inheritedEvidenceAt,
    recoveryChecks: item.recoveryChecks,
    cleanStreak:
      raw.state === 'operational' ? Math.min(3, (item.configurationChanged ? 0 : (prior?.cleanStreak ?? 0)) + 1) : 0,
    regions: raw.regions ? { a: region('a'), b: region('b') } : undefined,
    lowVolume: !!raw.traffic?.complete && !raw.traffic.qualifying,
  };
}

function revise(store: Store, scope: Slot, graph: ComponentGraph, events: SlotEvent[]) {
  const late = events.filter(
    (e) => e.receivedAt > observedCutoff(scope.slot) && e.receivedAt <= revisedCutoff(scope.slot)
  );
  if (!late.length) return;
  // Reproduce the receipt chronology even if the scheduler sees a backlog.
  // Rechecking the last millisecond includes additional ties idempotently.
  const key = [scope.page, scope.binding, scope.slot];
  const through =
    store.db.get<{ at: number }>('SELECT max(correction) at FROM m1_minute WHERE page=? AND binding=? AND slot=?', key)
      ?.at ?? 0;
  const instants = [...new Set(late.map((e) => e.receivedAt).filter((at) => at >= through))].sort((a, b) => a - b);
  for (const at of instants) {
    const minutes = evaluateRevisedSlot(
      graph,
      events.filter((e) => e.receivedAt <= at),
      scope.slot
    );
    for (const node of graph.nodes.values())
      if (node.kind === 'measured' && node.source.type === 'none') minutes.delete(node.key);
    amendMinutes(store, scope, includePage(minutes), at);
  }
}

function advance(store: Store, cursor: Cursor, scope: Slot) {
  const { page, binding, slot } = scope;
  const active = registrations(store, page, binding, slot);
  const nodes = pin(active);
  const graph = validateGraph(nodes);
  const events = slotEvents(store, page, binding, slot);
  const runtime = new Map(JSON.parse(cursor.runtime) as [string, ComponentRuntime][]);
  const { components } = evaluateObservedSlot(runtime, graph, events, slot);
  const prior = new Map((JSON.parse(cursor.display) as LiveItem[]).map((item) => [item.key, item]));
  const minutes = new Map<string, RawMinute>();
  const display: LiveItem[] = [];
  if (active.length)
    store.db.run('INSERT INTO m1_slot(page,binding,slot,graph) VALUES(?,?,?,?)', [
      page,
      binding,
      slot,
      JSON.stringify(nodes),
    ]);
  for (const { key } of active) {
    const item = components.get(key)!;
    minutes.set(key, item.raw);
    display.push(present(key, item, prior.get(key)));
  }
  for (const [key, minute] of includePage(minutes)) recordMinute(store, scope, key, minute);
  revise(store, scope, graph, events);
  cursor.nextSlot = cursor.watermark = slot + MINUTE_MS;
  cursor.runtime = JSON.stringify([...runtime]);
  cursor.display = JSON.stringify(display);
  for (const registration of active) {
    const item = components.get(registration.key)!;
    if (!item.raw.inheritedFrom.length) {
      observeCase(store, registration, slot, item);
      continue;
    }
    // Preserve the unmodified direct evidence in raw history. Include each
    // strongest contributing dependency once in the private investigation.
    const seen = new Set<string>();
    const sources = [...(item.raw.sources ?? [])];
    const pending = [...item.raw.inheritedFrom];
    while (pending.length) {
      const key = pending.pop()!;
      if (seen.has(key)) continue;
      seen.add(key);
      const raw = components.get(key)!.raw;
      if (raw.state === raw.ownState) sources.push(...(raw.sources ?? []));
      pending.push(...raw.inheritedFrom);
    }
    observeCase(store, registration, slot, { ...item, raw: { ...item.raw, sources } });
  }
  return active.length > 0 || prior.size > 0;
}

function correct(store: Store, scope: Slot) {
  const { page, binding, slot } = scope;
  const saved = store.db.get<{ graph: string }>('SELECT graph FROM m1_slot WHERE page=? AND binding=? AND slot=?', [
    page,
    binding,
    slot,
  ]);
  check(saved, 503);
  revise(store, scope, validateGraph(JSON.parse(saved.graph) as GraphNode[]), slotEvents(store, page, binding, slot));
}

function pending(store: Store, cursor: Cursor) {
  return store.db.get<{ slot: number }>(
    'SELECT slot FROM m1_dirty WHERE page=? AND binding=? AND slot<? ORDER BY slot LIMIT 1',
    [cursor.page, cursor.binding, cursor.nextSlot]
  );
}

// BEGIN IMMEDIATE owns the partition for this short synchronous batch. No
// external handoff or lease survives rollback. A competing selection has to
// recheck the generation and current binding before it can advance the cursor.
export function evaluateOne(store: Store): string {
  const { db, now } = store;
  if (store.onHold()) return 'idle';
  const job = db.get<Pick<Cursor, 'page' | 'binding' | 'generation'>>(
    `SELECT c.page,c.binding,c.generation FROM m1_cursor c INDEXED BY m1_schedule
 CROSS JOIN page_identity i USING(page,binding) CROSS JOIN pages p ON p.id=c.page
 WHERE c.due<=? AND p.state='active' ORDER BY c.turn,c.due,c.binding LIMIT 1`,
    [now]
  );
  if (!job) return 'idle';
  const fence = [job.page, job.binding, job.generation];
  try {
    return db.transaction(() => {
      const cursor = db.get<Cursor>(
        `SELECT c.* FROM m1_cursor c JOIN page_identity i USING(page,binding)
    JOIN pages p ON p.id=c.page WHERE c.page=? AND c.binding=? AND c.generation=? AND c.due<=? AND p.state='active'`,
        [...fence, now]
      );
      if (!cursor) return 'idle';
      const { page, binding } = cursor;
      let project = false;
      let observed = false;
      let sleep = false;
      for (let count = 0; count < 8; count++) {
        const late = pending(store, cursor);
        const due = !sleep && dueAt(cursor.nextSlot) <= now;
        if (!due && !late) break;
        const slot = due && (!late || count % 2 === 0) ? cursor.nextSlot : late!.slot;
        if (slot === cursor.nextSlot) {
          project = advance(store, cursor, { page, binding, slot }) || project;
          observed = true;
          if (cursor.display === '[]') {
            const planned = db.get<{ starts: number }>(
              `SELECT starts FROM source_registration r JOIN service s ON s.page=r.page AND s.publicKey=r.key
           WHERE r.page=? AND r.binding=? AND starts>=? AND s.retiredAt IS NULL ORDER BY starts LIMIT 1`,
              [page, binding, cursor.nextSlot]
            );
            if (planned) cursor.nextSlot = planned.starts;
            else sleep = true;
          }
        } else {
          correct(store, { page, binding, slot });
          project = true;
        }
        db.run('DELETE FROM m1_dirty WHERE page=? AND binding=? AND slot=?', [page, binding, slot]);
      }
      const due = pending(store, cursor) ? now : sleep ? null : dueAt(cursor.nextSlot);
      check(
        db.run(
          `UPDATE m1_cursor SET nextSlot=?,watermark=?,generation=generation+1,runtime=?,display=?,due=?,
     turn=(SELECT max(turn)+1 FROM m1_cursor) WHERE page=? AND binding=? AND generation=?
     AND EXISTS(SELECT 1 FROM page_identity i WHERE i.page=m1_cursor.page AND i.binding=m1_cursor.binding)`,
          [cursor.nextSlot, cursor.watermark, cursor.runtime, cursor.display, due, ...fence]
        ).changes === 1,
        409
      );
      if (project) db.run("UPDATE pages SET dirty=1,retry=0 WHERE id=? AND state='active'", [page]);
      return observed ? 'observed' : 'revised';
    });
  } catch (error) {
    // Delay just the failed partition; no case, dirty pointer, or total was consumed.
    db.run('UPDATE m1_cursor SET due=? WHERE page=? AND binding=? AND generation=?', [now + 5000, ...fence]);
    throw error;
  }
}
