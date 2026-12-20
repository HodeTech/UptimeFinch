import { compareIdentifiers } from '../identifiers.ts';
import { advanceDisplay, initialDisplayState, type DisplayStreakState } from './display.ts';
import { computeEffectiveRaw, type ComponentGraph } from './graph.ts';
import type {
  GraphNode,
  ProbeResult,
  ProbeVote,
  RawMinute,
  RawState,
  Region,
  SlotInputMetadata,
  SlotInputs,
  TrafficBucket,
  TrafficCounts,
  TrafficPerformance,
} from './types.ts';
import { HOUR_MS, MINUTE_MS, isMinuteAligned } from '../time.ts';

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
  kind?: 'probe' | 'traffic';
}

export const PROBE_START_WINDOW_MS = 10_000;
export const PROBE_MAX_DURATION_MS = 8_000;

/**
 * Probe admission rules: aligned minute start, probe start in [t, t+10s]
 * inclusive and duration in [0, 8000] ms. Invalid/late probes are rejected as
 * invalid (no vote, staff gap) rather than counted for either region.
 */
export function isAdmissibleProbeEvent(event: SlotEvent | undefined): event is ProbeSlotEvent {
  if (!event || event.kind !== 'probe') return false;
  if (!isMinuteAligned(event.startAt)) return false;
  const offset = event.observedAt - event.startAt;
  if (offset < 0 || offset > PROBE_START_WINDOW_MS) return false;
  const duration = event.durationMs ?? 0;
  if (!Number.isInteger(duration) || duration < 0 || duration > PROBE_MAX_DURATION_MS) return false;
  return true;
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
      event.receivedAt <= query.cutoff &&
      (query.kind === undefined || event.kind === query.kind) &&
      (event.kind !== 'probe' || isAdmissibleProbeEvent(event)),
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

export interface SelectedSlotEvidence {
  inputs: SlotInputs;
  metadata: SlotInputMetadata;
}

/**
 * Select slot events for every registered series using the supplied cutoff.
 * Traffic is keyed by (series, region) so global and constituent buckets never
 * overwrite or pool each other. Selection metadata carries event revision and
 * receipt time for revised-history labels.
 */
export function selectSlotEvidence(
  graph: ComponentGraph,
  events: readonly SlotEvent[],
  slotStart: number,
  cutoff: number,
): SelectedSlotEvidence {
  const probeVotes: Record<string, NonNullable<SlotInputs['probeVotes']>[string]> = Object.create(null);
  const traffic: Record<string, NonNullable<SlotInputs['traffic']>[string]> = Object.create(null);
  const probeEvents: Record<string, NonNullable<SlotInputMetadata['probeEvents']>[string]> = Object.create(null);
  const trafficEvents: Record<string, NonNullable<SlotInputMetadata['trafficEvents']>[string]> = Object.create(null);
  for (const node of graph.nodes.values()) {
    if (node.kind !== 'measured') continue;
    if (node.source.type === 'probe') {
      const existingVotes = probeVotes[node.source.series] ?? {};
      const existingMeta = probeEvents[node.source.series] ?? {};
      for (const region of ['a', 'b'] as const) {
        const event = selectSlotEvent(events, {
          startAt: slotStart,
          series: node.source.series,
          region,
          cutoff,
          kind: 'probe',
        });
        if (event) {
          existingVotes[region] = probeVoteFromEvent(event);
          existingMeta[region] = {
            eventId: event.id,
            revision: event.revision,
            receivedAt: event.receivedAt,
            observedAt: event.observedAt,
          };
        }
      }
      probeVotes[node.source.series] = existingVotes;
      probeEvents[node.source.series] = existingMeta;
    } else if (node.source.type === 'traffic') {
      const region = node.source.region ?? 'all';
      const event = selectSlotEvent(events, {
        startAt: slotStart,
        series: node.source.series,
        region,
        cutoff,
        kind: 'traffic',
      });
      const existingBuckets = traffic[node.source.series] ?? {};
      if (event) {
        existingBuckets[region] = trafficBucketFromEvent(event);
        trafficEvents[node.source.series] = {
          ...trafficEvents[node.source.series],
          [region]: {
            eventId: event.id,
            revision: event.revision,
            receivedAt: event.receivedAt,
            observedAt: event.observedAt,
          },
        };
      }
      traffic[node.source.series] = existingBuckets;
    }
  }
  return {
    inputs: { probeVotes, traffic },
    metadata: { probeEvents, trafficEvents },
  };
}

export function buildSlotInputs(
  graph: ComponentGraph,
  events: readonly SlotEvent[],
  slotStart: number,
  cutoff: number,
): SlotInputs {
  return selectSlotEvidence(graph, events, slotStart, cutoff).inputs;
}

export interface ComponentRuntime {
  display: DisplayStreakState;
  lastEvidenceAt: number | null;
  configurationSignature?: string;
  lastSlotStart?: number;
}

export interface ComponentSlotResult {
  raw: RawMinute;
  display: RawState;
  recoveryChecks: 0 | 1 | 2;
  latched: boolean;
  lastEvidenceAt: number | null;
  inheritedEvidenceAt: number | null;
  configurationChanged: boolean;
}

export interface SlotResult {
  slotStart: number;
  components: Map<string, ComponentSlotResult>;
}

function computeConfigurationSignatures(
  graph: ComponentGraph,
  ruleVersion = 'M1',
): Map<string, string> {
  const signatures = new Map<string, string>();
  for (const key of graph.order) {
    const node = graph.nodes.get(key);
    if (!node) continue;
    const source = node.kind === 'manual' ? null : [
      node.source.type,
      node.source.type === 'none' ? null : node.source.series,
      node.source.type === 'traffic' ? node.source.region ?? 'all' : null,
      node.registrationRevision ?? null,
    ];
    signatures.set(key, JSON.stringify([ruleVersion, source, [...node.dependsOn].sort(compareIdentifiers)]));
  }
  return signatures;
}

export function createInitialRuntime(
  graph: ComponentGraph,
  ruleVersion = 'M1',
): Map<string, ComponentRuntime> {
  const runtime = new Map<string, ComponentRuntime>();
  const signatures = computeConfigurationSignatures(graph, ruleVersion);
  for (const key of graph.order) {
    const node = graph.nodes.get(key);
    const display =
      node?.kind === 'manual'
        ? { ...initialDisplayState(), display: 'unknown' as const }
        : initialDisplayState();
    runtime.set(key, {
      display,
      lastEvidenceAt: null,
      configurationSignature: signatures.get(key),
    });
  }
  return runtime;
}

export interface AdvanceObservedOptions {
  ruleVersion?: string;
  metadata?: SlotInputMetadata;
}

/**
 * Advance live display state by one finalized slot using as-observed inputs.
 * Live streaks reset when the rule version, monitored target, voting set or
 * dependency graph changes for a component.
 */
export function advanceObservedSlot(
  runtime: Map<string, ComponentRuntime>,
  graph: ComponentGraph,
  inputs: SlotInputs,
  slotStart: number,
  options: AdvanceObservedOptions = {},
): SlotResult {
  if (!isMinuteAligned(slotStart) || [...runtime.values()].some(
    (previous) => previous.lastSlotStart !== undefined && previous.lastSlotStart >= slotStart,
  )) {
    throw new RangeError('observed slots must advance in minute order');
  }
  const rawStates = computeEffectiveRaw(graph, inputs, options.metadata);
  const signatures = computeConfigurationSignatures(graph, options.ruleVersion ?? 'M1');
  const components = new Map<string, ComponentSlotResult>();
  const changed = new Set<string>();
  for (const key of runtime.keys()) {
    if (!graph.nodes.has(key)) runtime.delete(key);
  }
  for (const key of graph.order) {
    const node = graph.nodes.get(key);
    if (!node) continue;
    const raw = rawStates.get(key);
    if (!raw) continue;
    const signature = signatures.get(key) ?? '';
    const stored = runtime.get(key);
    const configurationChanged = stored?.configurationSignature !== signature ||
      node.dependsOn.some((dependency) => changed.has(dependency));
    if (configurationChanged) changed.add(key);
    const previous = configurationChanged
      ? { display: initialDisplayState(), lastEvidenceAt: null, configurationSignature: signature }
      : (stored ?? { display: initialDisplayState(), lastEvidenceAt: null, configurationSignature: signature });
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
      const hasGap = previous.lastSlotStart !== undefined && previous.lastSlotStart + MINUTE_MS < slotStart;
      const priorDisplay = hasGap ? advanceDisplay(previous.display, 'unknown') : previous.display;
      nextDisplay = advanceDisplay(priorDisplay, raw.state);
    }
    const lastEvidenceAt =
      raw.evidenceAt !== null
        ? previous.lastEvidenceAt === null
          ? raw.evidenceAt
          : Math.max(previous.lastEvidenceAt, raw.evidenceAt)
        : previous.lastEvidenceAt;
    runtime.set(key, { display: nextDisplay, lastEvidenceAt, configurationSignature: signature, lastSlotStart: slotStart });
    components.set(key, {
      raw,
      display: nextDisplay.display,
      recoveryChecks: nextDisplay.recoveryChecks,
      latched: nextDisplay.latched,
      lastEvidenceAt,
      inheritedEvidenceAt: raw.inheritedEvidenceAt ?? null,
      configurationChanged,
    });
  }
  return { slotStart, components };
}

export function evaluateObservedSlot(
  runtime: Map<string, ComponentRuntime>,
  graph: ComponentGraph,
  events: readonly SlotEvent[],
  slotStart: number,
  options: { ruleVersion?: string } = {},
): SlotResult {
  const evidence = selectSlotEvidence(graph, events, slotStart, observedCutoff(slotStart));
  return advanceObservedSlot(runtime, graph, evidence.inputs, slotStart, {
    ruleVersion: options.ruleVersion,
    metadata: evidence.metadata,
  });
}

/** Compute raw (dependency-propagated) component states for the revised edition cut. */
export function evaluateRevisedSlot(
  graph: ComponentGraph,
  events: readonly SlotEvent[],
  slotStart: number,
): Map<string, RawMinute> {
  const evidence = selectSlotEvidence(graph, events, slotStart, revisedCutoff(slotStart));
  return computeEffectiveRaw(graph, evidence.inputs, evidence.metadata);
}

export function graphNodesAsInput(graph: ComponentGraph): GraphNode[] {
  return graph.order
    .map((key) => graph.nodes.get(key))
    .filter((node): node is GraphNode => node !== undefined);
}
