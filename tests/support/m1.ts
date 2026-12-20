import {
  addMinutes,
  formatUtc,
  minuteStartOf,
  parseUtc,
} from '../../src/domain/time.ts';
import {
  advanceObservedSlot,
  buildSlotInputs,
  createInitialRuntime,
  evaluateObservedSlot,
  evaluateRevisedSlot,
  observedCutoff,
  validateGraph,
  advanceDisplay,
  initialDisplayState,
  type ComponentGraph,
  type ComponentRuntime,
  type GraphNode,
  type ProbeResult,
  type RawState,
  type SlotEvent,
  type SlotResult,
  type TrafficCounts,
  type TrafficPerformance,
} from '../../src/domain/m1/index.ts';
import type { ProbeSlotEvent, TrafficSlotEvent } from '../../src/domain/m1/slot.ts';
import { emptyTrafficCounts } from '../../src/domain/m1/types.ts';

export const BASE_TIME = parseUtc('2026-12-01T00:00:00Z');

export function probeEvent(input: {
  id: string;
  series: string;
  region: 'a' | 'b';
  startAt: number;
  observedOffsetMs?: number;
  receivedAt: number;
  revision?: number;
  result: ProbeResult;
  durationMs?: number;
}): ProbeSlotEvent {
  const observedOffsetMs = input.observedOffsetMs ?? 4_000;
  return {
    id: input.id,
    kind: 'probe',
    series: input.series,
    region: input.region,
    startAt: input.startAt,
    observedAt: input.startAt + observedOffsetMs,
    receivedAt: input.receivedAt,
    revision: input.revision ?? 1,
    result: input.result,
    durationMs: input.durationMs ?? (input.result === 'timeout' ? 8_000 : 200),
  };
}

export function trafficEvent(input: {
  id: string;
  series: string;
  startAt: number;
  receivedAt: number;
  revision?: number;
  complete?: boolean;
  counts?: Partial<TrafficCounts>;
  performance?: TrafficPerformance;
  observedAt?: number;
  region?: 'all' | 'a' | 'b';
}): TrafficSlotEvent {
  const counts = { ...emptyTrafficCounts(), ...input.counts };
  if (!input.counts) counts.ok = 20;
  return {
    id: input.id,
    kind: 'traffic',
    series: input.series,
    region: input.region ?? 'all',
    startAt: input.startAt,
    observedAt: input.observedAt ?? input.startAt + 60_000,
    receivedAt: input.receivedAt,
    revision: input.revision ?? 1,
    complete: input.complete ?? true,
    counts,
    performance: input.performance,
  };
}

export function healthyTraffic(overrides: Partial<TrafficCounts> = {}): TrafficCounts {
  return { ...emptyTrafficCounts(), ok: 20, ...overrides };
}

export function standardGraph(): ComponentGraph {
  const nodes: GraphNode[] = [
    { key: 'gateway', kind: 'measured', source: { type: 'probe', series: 'gateway-entry' }, dependsOn: [] },
    {
      key: 'family-a',
      kind: 'measured',
      source: { type: 'traffic', series: 'route-a-stream' },
      dependsOn: ['gateway'],
    },
    {
      key: 'family-b',
      kind: 'measured',
      source: { type: 'traffic', series: 'route-b-stream' },
      dependsOn: ['gateway'],
    },
  ];
  return validateGraph(nodes);
}

export function passPair(
  series: string,
  slotStart: number,
  idSuffix: string,
  receivedAt = slotStart + 120_000,
  offset = 4_000,
): ProbeSlotEvent[] {
  return [
    probeEvent({
      id: `evt-a-${idSuffix}`,
      series,
      region: 'a',
      startAt: slotStart,
      observedOffsetMs: offset,
      receivedAt,
      result: 'pass',
    }),
    probeEvent({
      id: `evt-b-${idSuffix}`,
      series,
      region: 'b',
      startAt: slotStart,
      observedOffsetMs: offset,
      receivedAt,
      result: 'pass',
    }),
  ];
}

export function failPair(
  series: string,
  slotStart: number,
  idSuffix: string,
  receivedAt = slotStart + 120_000,
  result: ProbeResult = 'timeout',
): ProbeSlotEvent[] {
  return [
    probeEvent({
      id: `evt-a-${idSuffix}`,
      series,
      region: 'a',
      startAt: slotStart,
      observedOffsetMs: 4_000,
      receivedAt,
      result,
    }),
    probeEvent({
      id: `evt-b-${idSuffix}`,
      series,
      region: 'b',
      startAt: slotStart,
      observedOffsetMs: 4_000,
      receivedAt,
      result,
    }),
  ];
}

export function simulateSlots(
  graph: ComponentGraph,
  events: readonly SlotEvent[],
  firstSlotStart: number,
  slotCount: number,
): SlotResult[] {
  const runtime: Map<string, ComponentRuntime> = createInitialRuntime(graph);
  const results: SlotResult[] = [];
  for (let index = 0; index < slotCount; index += 1) {
    const slotStart = addMinutes(firstSlotStart, index);
    results.push(evaluateObservedSlot(runtime, graph, events, slotStart));
  }
  return results;
}

export function stateAt(result: SlotResult, key: string): RawState {
  const component = result.components.get(key);
  if (!component) throw new Error(`missing component ${key}`);
  return component.display;
}

export function recoveryAt(result: SlotResult, key: string): number {
  const component = result.components.get(key);
  if (!component) throw new Error(`missing component ${key}`);
  return component.recoveryChecks;
}

export function revisedStateAt(
  graph: ComponentGraph,
  events: readonly SlotEvent[],
  slotStart: number,
  key: string,
): RawState {
  const raw = evaluateRevisedSlot(graph, events, slotStart);
  const component = raw.get(key);
  if (!component) throw new Error(`missing component ${key}`);
  return component.state;
}

export { advanceDisplay, advanceObservedSlot, buildSlotInputs, createInitialRuntime, formatUtc, initialDisplayState, minuteStartOf, observedCutoff };
