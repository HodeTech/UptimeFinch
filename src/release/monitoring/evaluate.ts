import {
  evaluateObservedSlot,
  observedCutoff,
  validateGraph,
  type ComponentRuntime,
  type ComponentSlotResult,
  type GraphNode,
  type RawMinute,
} from '../../domain/m1/index.ts';
import { isMinuteAligned, MINUTE_MS } from '../../domain/time.ts';
import { check, type Store } from '../core.ts';
import { observeCase } from './cases.ts';
import type { LiveItem } from './history.ts';
import { decisionEvents } from './intake-events.ts';
import { correct, revise } from './revisions.ts';
import { includePage, recordMinute, type Slot } from './metrics.ts';
import { registrations, renewalGap } from './sources-policy.ts';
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
  // A sleeping partition may still owe an observed edition. Skip only
  // previously sealed slots, never a receipt waiting for its first cutoff.
  const pending = db.get<{ slot: number }>(
    `SELECT d.slot FROM m1_dirty d
    WHERE d.page=? AND d.binding=? AND d.slot<? AND NOT EXISTS(
      SELECT 1 FROM m1_slot s WHERE s.page=d.page AND s.binding=d.binding AND s.slot=d.slot)
    ORDER BY d.slot LIMIT 1`,
    [page, binding, from]
  );
  const first = pending?.slot ?? from;
  db.run(
    `INSERT INTO m1_cursor(page,binding,nextSlot,due) VALUES(?,?,?,?)
   ON CONFLICT(page,binding) DO UPDATE SET nextSlot=CASE WHEN due IS NULL THEN excluded.nextSlot ELSE min(nextSlot,excluded.nextSlot) END,
   due=min(coalesce(due,excluded.due),excluded.due) WHERE watermark IS NULL OR watermark<=excluded.nextSlot`,
    [page, binding, first, dueAt(first)]
  );
  check(db.get('SELECT 1 FROM m1_cursor WHERE page=? AND binding=? AND nextSlot<=?', [page, binding, from]), 409);
}

// Expiry parks each page in the platform. Resume only its current bindings.
// Late corrections are due immediately. Unsealed minutes retain the inclusive cutoff.
export function resumeMonitoring(store: Store, domain: string, owner: string, now: number) {
  store.db.run(
    `UPDATE m1_cursor AS c SET due=CASE WHEN EXISTS (
       SELECT 1 FROM m1_dirty d WHERE d.page=c.page AND d.binding=c.binding AND d.slot<c.nextSlot
     ) THEN ? ELSE max(?,c.nextSlot+?) END
     WHERE c.due IS NULL AND (c.page,c.binding) IN (
       SELECT i.page,i.binding FROM page_identity i JOIN pages p ON p.id=i.page
       WHERE p.domain=? AND p.owner=? AND p.state='active'
     )`,
    [now, now, dueAt(0), domain, owner]
  );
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
  const streak = item.configurationChanged ? 0 : (prior?.cleanStreak ?? 0);
  const region = (r: 'a' | 'b') => ({ state: raw.regions![r].state, observedAt: raw.regions![r].observedAt });
  return {
    key,
    state: item.display,
    evidenceAt: item.lastEvidenceAt,
    inheritedFailure: raw.inheritedFailure,
    inheritedEvidenceAt: item.inheritedEvidenceAt,
    recoveryChecks: item.recoveryChecks,
    cleanStreak: raw.state === 'operational' ? Math.min(3, streak + 1) : 0,
    regions: raw.regions ? { a: region('a'), b: region('b') } : undefined,
    lowVolume: !!raw.traffic?.complete && !raw.traffic.qualifying,
  };
}

function advance(store: Store, cursor: Cursor, scope: Slot, active: ReturnType<typeof registrations>) {
  const { page, binding, slot } = scope;
  const nodes = pin(active);
  const graph = validateGraph(nodes);
  const events = decisionEvents(store, page, binding, slot);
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
    if (registration.retired || (registration.to !== null && registration.to <= store.now)) continue;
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

// Empty intervals can be skipped only as far as the next available input.
// Quarantine may leave multiple receipts for suspended registrations.
function resumeAt(store: Store, cursor: Cursor, renewal = Infinity) {
  const { page, binding, nextSlot } = cursor;
  const plan = store.db.get<{ starts: number }>(
    `SELECT starts FROM source_registration r JOIN service s ON s.page=r.page AND s.publicKey=r.key
     WHERE r.page=? AND r.binding=? AND starts>=?
     AND ((s.retiredAt IS NULL AND r.suspended=0) OR s.retiredAt>r.starts) ORDER BY starts LIMIT 1`,
    [page, binding, nextSlot]
  );
  const receipt = store.db.get<{ slot: number }>(
    'SELECT slot FROM m1_dirty WHERE page=? AND binding=? AND slot>=? ORDER BY slot LIMIT 1',
    [page, binding, nextSlot]
  );
  if (!plan && !receipt && renewal === Infinity) return false;
  cursor.nextSlot = Math.min(plan?.starts ?? Infinity, receipt?.slot ?? Infinity, renewal);
  return true;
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
 JOIN platforms contract ON contract.domain=p.domain AND contract.owner=p.owner
 WHERE c.due<=? AND p.state='active' AND contract.until>? ORDER BY c.turn,c.due,c.binding LIMIT 1`,
    [now, now]
  );
  if (!job) return 'idle';
  const fence = [job.page, job.binding, job.generation];
  try {
    return db.transaction(() => {
      const cursor = db.get<Cursor>(
        `SELECT c.* FROM m1_cursor c JOIN page_identity i USING(page,binding)
    JOIN pages p ON p.id=c.page JOIN platforms contract ON contract.domain=p.domain AND contract.owner=p.owner WHERE c.page=? AND c.binding=? AND c.generation=? AND c.due<=? AND p.state='active' AND contract.until>?`,
        [...fence, now, now]
      );
      if (!cursor) return 'idle';
      const { page, binding } = cursor;
      const gap = renewalGap(store, page);
      let project = false;
      let observed = false;
      let sleep = false;
      for (let count = 0; count < 8; count++) {
        const late = pending(store, cursor);
        const due = !sleep && dueAt(cursor.nextSlot) <= now;
        if (!due && !late) break;
        const slot: number = due && (!late || count % 2 === 0) ? cursor.nextSlot : late!.slot;
        if (slot === cursor.nextSlot) {
          const inactive = gap && slot >= gap.start && slot < gap.end;
          const active = inactive ? [] : registrations(store, page, binding, slot, true);
          project = advance(store, cursor, { page, binding, slot }, active) || project;
          observed = true;
          const renewal = inactive ? Math.ceil(gap.end / MINUTE_MS) * MINUTE_MS : undefined;
          sleep = cursor.display === '[]' && !resumeAt(store, cursor, renewal);
        } else {
          correct(store, { page, binding, slot });
          project = true;
        }
        db.run('DELETE FROM m1_dirty WHERE page=? AND binding=? AND slot=?', [page, binding, slot]);
      }
      const nextDue = sleep ? null : dueAt(cursor.nextSlot);
      const due = pending(store, cursor) ? now : nextDue;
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
