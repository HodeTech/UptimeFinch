import {
  evaluateRevisedSlot,
  observedCutoff,
  revisedCutoff,
  validateGraph,
  type ComponentGraph,
  type GraphNode,
  type SlotEvent,
} from '../../domain/m1/index.ts';
import { check, type Store } from '../core.ts';
import { decisionEvents } from './intake-events.ts';
import { includePage, amendMinutes, type Slot } from './metrics.ts';
export function revise(store: Store, scope: Slot, graph: ComponentGraph, events: SlotEvent[]) {
  const late = events.filter(
    (e) => e.receivedAt > observedCutoff(scope.slot) && e.receivedAt <= revisedCutoff(scope.slot)
  );
  if (!late.length) return;
  // Apply the two cutoff winners once. Correction times follow the relevant
  // inputs through the graph, never a later receipt on an unrelated service.
  const clocks = new Map<string, number>();
  const minutes = evaluateRevisedSlot(graph, events, scope.slot);
  for (const key of graph.order) {
    const node = graph.nodes.get(key)!;
    if (node.kind !== 'measured' || node.source.type === 'none') {
      minutes.delete(key);
      continue;
    }
    const { series } = node.source;
    clocks.set(
      key,
      Math.max(
        0,
        ...late.filter((e) => e.series === series).map((e) => e.receivedAt),
        ...node.dependsOn.map((dep) => clocks.get(dep) ?? 0)
      )
    );
  }
  clocks.set('page', Math.max(...clocks.values()));
  amendMinutes(store, scope, includePage(minutes), clocks);
}

export function correct(store: Store, scope: Slot) {
  const { page, binding, slot } = scope;
  const saved = store.db.get<{ graph: string }>('SELECT graph FROM m1_slot WHERE page=? AND binding=? AND slot=?', [
    page,
    binding,
    slot,
  ]);
  check(saved, 503);
  revise(
    store,
    scope,
    validateGraph(JSON.parse(saved.graph) as GraphNode[]),
    decisionEvents(store, page, binding, slot)
  );
}
