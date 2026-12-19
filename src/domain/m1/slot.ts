import { advanceDisplay, initialDisplayState, type DisplayStreakState } from './display.ts';
import { computeEffectiveRaw, type ComponentGraph } from './graph.ts';
import type {
  GraphNode,
  ProbeResult,
  ProbeVote,
  RawMinute,
  RawState,
  Region,
  SlotInputs,
  TrafficBucket,
  TrafficCounts,
  TrafficPerformance,
} from './types.ts';
import { HOUR_MS, MINUTE_MS } from '../time.ts';

export const SLOT_CLOSE_DELAY_MS = 2 * MINUTE_MS;
export const REVISION_ADMISSION_MS = 24 * HOUR_MS;

export interface ProbeSlotEvent {
  id: string;
  kind: 'probe';
  series: string;
  region: Region;
  startAt: number;
  observedAt: number;
  receivedAt: number;
  revision: number;
  result: ProbeResult;
  durationMs?: number;
}

export interface TrafficSlotEvent {
  id: string;
  kind: 'traffic';
  series: string;
  region: 'all' | Region;
  startAt: number;
  observedAt: number;
  receivedAt: number;
  revision: number;
  complete: boolean;
  counts: TrafficCounts;
  performance?: TrafficPerformance;
}

export type SlotEvent = ProbeSlotEvent | TrafficSlotEvent;

export interface SlotSelectionQuery {
  startAt: number;
  series: string;
  region: 'all' | Region;
  cutoff: number;
}

/** Highest revision admitted by cutoff, tie broken by ascending lexical event ID. */
export function selectSlotEvent(
  events: readonly SlotEvent[],
  query: SlotSelectionQuery,
): SlotEvent | undefined {
  const candidates = events.filter(
    (event) =>
      event.startAt === query.startAt &&
      event.series === query.series &&
      event.region === query.region &&
      event.receivedAt <= query.cutoff,
  );
  if (candidates.length === 0) return undefined;
  candidates.sort((left, right) => {
    if (left.revision !== right.revision) return right.revision - left.revision;
    return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
  });
  return candidates[0];
}

export function observedCutoff(slotStart: number): number {
  return slotStart + SLOT_CLOSE_DELAY_MS;
}

export function revisedCutoff(slotStart: number): number {
  return slotStart + REVISION_ADMISSION_MS;
}

function probeVoteFromEvent(event: SlotEvent | undefined): ProbeVote | undefined {
  if (!event || event.kind !== 'probe') return undefined;
  return { region: event.region, result: event.result, observedAt: event.observedAt };
}

function trafficBucketFromEvent(event: SlotEvent | undefined): TrafficBucket | undefined {
  if (!event || event.kind !== 'traffic') return undefined;
  return {
    startAt: event.startAt,
    observedAt: event.observedAt,
    complete: event.complete,
    counts: event.counts,
    performance: event.performance,
  };
}

/**
 * Select slot events for every registered series using the supplied cutoff.
 * Probe votes are looked up by region; traffic looks up its registered region.
 */
export function buildSlotInputs(
  graph: ComponentGraph,
  events: readonly SlotEvent[],
  slotStart: number,
  cutoff: number,
): SlotInputs {
  const probeVotes: Record<string, { a?: ProbeVote; b?: ProbeVote }> = {};
  const traffic: Record<string, TrafficBucket | undefined> = {};
  for (const node of graph.nodes.values()) {
    if (node.kind !== 'measured') continue;
    if (node.source.type === 'probe') {
      const existing = probeVotes[node.source.series] ?? {};
      const aEvent = selectSlotEvent(events, {
        startAt: slotStart,
        series: node.source.series,
        region: 'a',
        cutoff,
      });
      const bEvent = selectSlotEvent(events, {
        startAt: slotStart,
        series: node.source.series,
        region: 'b',
        cutoff,
      });
      if (aEvent) existing.a = probeVoteFromEvent(aEvent);
      if (bEvent) existing.b = probeVoteFromEvent(bEvent);
      probeVotes[node.source.series] = existing;
    } else {
      const region = node.source.region ?? 'all';
      const event = selectSlotEvent(events, {
        startAt: slotStart,
        series: node.source.series,
        region,
        cutoff,
      });
      traffic[node.source.series] = trafficBucketFromEvent(event);
    }
  }
  return { probeVotes, traffic };
}

export interface ComponentRuntime {
  display: DisplayStreakState;
  lastEvidenceAt: number | null;
}

export interface ComponentSlotResult {
  raw: RawMinute;
  display: RawState;
  recoveryChecks: 0 | 1 | 2;
  latched: boolean;
  lastEvidenceAt: number | null;
  inheritedEvidenceAt: number | null;
}

export interface SlotResult {
  slotStart: number;
  components: Map<string, ComponentSlotResult>;
}

export function createInitialRuntime(graph: ComponentGraph): Map<string, ComponentRuntime> {
  const runtime = new Map<string, ComponentRuntime>();
  for (const key of graph.order) {
    runtime.set(key, { display: initialDisplayState(), lastEvidenceAt: null });
  }
  return runtime;
}

/**
 * Advance live display state by one finalized slot using as-observed inputs.
 * Mutates runtime entries for the supplied graph keys in place.
 */
export function advanceObservedSlot(
  runtime: Map<string, ComponentRuntime>,
  graph: ComponentGraph,
  inputs: SlotInputs,
  slotStart: number,
): SlotResult {
  const rawStates = computeEffectiveRaw(graph, inputs);
  const components = new Map<string, ComponentSlotResult>();
  for (const key of graph.order) {
    const node = graph.nodes.get(key);
    if (!node) continue;
    const raw = rawStates.get(key);
    if (!raw) continue;
    const previous = runtime.get(key) ?? {
      display: initialDisplayState(),
      lastEvidenceAt: null,
    };
    let nextDisplay: DisplayStreakState;
    if (raw.manual) {
      nextDisplay = {
        latched: false,
        cleanStreak: 0,
        downStreak: 0,
        display: 'unknown',
        recoveryChecks: 0,
      };
    } else {
      nextDisplay = advanceDisplay(previous.display, raw.state);
    }
    const lastEvidenceAt =
      raw.evidenceAt !== null
        ? previous.lastEvidenceAt === null
          ? raw.evidenceAt
          : Math.max(previous.lastEvidenceAt, raw.evidenceAt)
        : previous.lastEvidenceAt;
    runtime.set(key, { display: nextDisplay, lastEvidenceAt });
    components.set(key, {
      raw,
      display: nextDisplay.display,
      recoveryChecks: nextDisplay.recoveryChecks,
      latched: nextDisplay.latched,
      lastEvidenceAt,
      inheritedEvidenceAt: raw.inheritedEvidenceAt ?? null,
    });
  }
  return { slotStart, components };
}

export function evaluateObservedSlot(
  runtime: Map<string, ComponentRuntime>,
  graph: ComponentGraph,
  events: readonly SlotEvent[],
  slotStart: number,
): SlotResult {
  const inputs = buildSlotInputs(graph, events, slotStart, observedCutoff(slotStart));
  return advanceObservedSlot(runtime, graph, inputs, slotStart);
}

/** Compute raw (dependency-propagated) component states for the revised edition cut. */
export function evaluateRevisedSlot(
  graph: ComponentGraph,
  events: readonly SlotEvent[],
  slotStart: number,
): Map<string, RawMinute> {
  const inputs = buildSlotInputs(graph, events, slotStart, revisedCutoff(slotStart));
  return computeEffectiveRaw(graph, inputs);
}

export function graphNodesAsInput(graph: ComponentGraph): GraphNode[] {
  return graph.order
    .map((key) => graph.nodes.get(key))
    .filter((node): node is GraphNode => node !== undefined);
}
