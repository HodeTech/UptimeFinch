import test from 'node:test';
import assert from 'node:assert/strict';
import { addMinutes, parseUtc } from '../src/domain/time.ts';
import {
  aggregateMinutes,
  classifyTraffic,
  computePeriodMetrics,
  emptyTrafficCounts,
  formatPercentOf,
  publishablePerformance,
  rollupGroup,
  summarizeSamples,
  validateGraph,
  type GraphNode,
  type RawState,
  type SlotEvent,
  type TrafficCounts,
} from '../src/domain/m1/index.ts';
import {
  failPair,
  healthyTraffic,
  passPair,
  probeEvent,
  recoveryAt,
  revisedStateAt,
  simulateSlots,
  standardGraph,
  stateAt,
  trafficEvent,
} from './support/m1.ts';

function gatewayOnlyGraph() {
  const nodes: GraphNode[] = [
    { key: 'gateway', kind: 'measured', source: { type: 'probe', series: 'gateway-entry' }, dependsOn: [] },
  ];
  return validateGraph(nodes);
}

function healthyRouteEvents(
  series: string,
  slotStart: number,
  suffix: string,
  counts: Partial<TrafficCounts> = {},
): SlotEvent[] {
  return [
    trafficEvent({
      id: `route-${series}-${suffix}`,
      series,
      startAt: slotStart,
      receivedAt: slotStart + 120_000,
      counts: healthyTraffic(counts),
    }),
  ];
}

test('example row 1: zero traffic leaves insufficient-traffic unknown with last qualifying time', () => {
  const graph = standardGraph();
  const first = parseUtc('2026-12-01T08:59:00Z');
  const events: SlotEvent[] = [
    ...passPair('gateway-entry', first, '0859'),
    ...healthyRouteEvents('route-a-stream', first, '0859'),
    ...healthyRouteEvents('route-b-stream', first, '0859'),
  ];
  for (let index = 1; index <= 5; index += 1) {
    const slot = addMinutes(first, index);
    events.push(...passPair('gateway-entry', slot, `090${index - 1}`));
    events.push(
      trafficEvent({
        id: `zero-a-${index}`,
        series: 'route-a-stream',
        startAt: slot,
        receivedAt: slot + 120_000,
        counts: {},
      }),
    );
    events.push(...healthyRouteEvents('route-b-stream', slot, `090${index - 1}`));
  }
  const results = simulateSlots(graph, events, first, 6);
  const final = results[5]!;
  assert.equal(stateAt(final, 'gateway'), 'operational');
  assert.equal(stateAt(final, 'family-a'), 'unknown');
  assert.equal(stateAt(final, 'family-b'), 'operational');
  const routeA = final.components.get('family-a')!;
  assert.equal(routeA.raw.traffic?.qualifying, false);
  assert.equal(routeA.raw.traffic?.N, 0);
  assert.equal(routeA.lastEvidenceAt, parseUtc('2026-12-01T09:00:00Z'));
});

test('example row 2: uncertain stream is one failure, 95% success, finish latency suppressed', () => {
  const graph = standardGraph();
  const slot = parseUtc('2026-12-01T10:00:00Z');
  const events: SlotEvent[] = [
    ...passPair('gateway-entry', slot, '1000'),
    trafficEvent({
      id: 'route-a-1000',
      series: 'route-a-stream',
      startAt: slot,
      receivedAt: slot + 120_000,
      counts: { ok: 19, uncertain: 1, limit: 2, balance: 1 },
      performance: {
        firstMs: { n: 20, p50: 700, p95: 1_200 },
        finishMs: { n: 19, p50: 1_000, p95: 1_900 },
      },
    }),
    ...healthyRouteEvents('route-b-stream', slot, '1000'),
  ];
  const result = simulateSlots(graph, events, slot, 1)[0]!;
  const route = result.components.get('family-a')!;
  assert.equal(route.raw.traffic?.N, 20);
  assert.equal(route.raw.traffic?.F, 1);
  assert.equal(route.raw.traffic?.counts.uncertain, 1);
  assert.equal(route.raw.traffic?.counts.interrupted, 0);
  assert.equal(route.raw.traffic?.excluded, 3);
  assert.equal(route.raw.state, 'degraded');
  assert.equal(route.display, 'degraded');
  assert.equal(formatPercentOf(19, 20), '95.000%');
  assert.equal(route.raw.traffic?.performance?.firstMs?.n, 20);
  assert.equal(route.raw.traffic?.performance?.finishMs?.n, 19);
  const publishable = publishablePerformance(route.raw.traffic?.performance);
  assert.deepEqual(publishable, { firstMs: { n: 20, p50: 700, p95: 1_200 } });
  assert.deepEqual(Object.keys(publishable ?? {}), ['firstMs']);
  // A 19-sample finish population is below the 20-sample public threshold and is suppressed.
  assert.equal(summarizeSamples(Array.from({ length: 19 }, (_, i) => i)), null);
  assert.equal(
    summarizeSamples(Array.from({ length: 20 }, (_, i) => 500 + i * 20))?.n,
    20,
  );
  assert.equal(stateAt(result, 'gateway'), 'operational');
});

test('example row 3: regional timeout degrades with region named and recovers on third clean minute', () => {
  const graph = gatewayOnlyGraph();
  const start = parseUtc('2026-12-01T11:00:00Z');
  const events: SlotEvent[] = [];
  for (let index = 0; index < 5; index += 1) {
    const slot = addMinutes(start, index);
    const suffix = `11${String(index).padStart(2, '0')}`;
    if (index <= 1) {
      events.push(
        probeEvent({ id: `a-${suffix}`, series: 'gateway-entry', region: 'a', startAt: slot, receivedAt: slot + 120_000, result: 'timeout' }),
        probeEvent({ id: `b-${suffix}`, series: 'gateway-entry', region: 'b', startAt: slot, receivedAt: slot + 120_000, result: 'pass' }),
      );
    } else {
      events.push(...passPair('gateway-entry', slot, suffix));
    }
  }
  const results = simulateSlots(graph, events, start, 5);
  assert.equal(stateAt(results[0]!, 'gateway'), 'degraded');
  const second = results[1]!.components.get('gateway')!;
  assert.equal(second.display, 'degraded');
  assert.deepEqual(second.raw.failedRegions, ['a']);
  assert.deepEqual(second.raw.missingRegions, []);
  assert.equal(second.raw.regions?.a.state, 'down');
  assert.equal(second.raw.regions?.b.state, 'operational');
  assert.equal(recoveryAt(results[2]!, 'gateway'), 1);
  assert.equal(recoveryAt(results[3]!, 'gateway'), 2);
  assert.equal(stateAt(results[4]!, 'gateway'), 'operational');
});

test('example row 4: healthy observations keep gateway and both families operational', () => {
  const graph = standardGraph();
  const slot = parseUtc('2026-12-01T12:00:00Z');
  const events: SlotEvent[] = [
    ...passPair('gateway-entry', slot, '1200'),
    ...healthyRouteEvents('route-a-stream', slot, '1200'),
    ...healthyRouteEvents('route-b-stream', slot, '1200'),
  ];
  const result = simulateSlots(graph, events, slot, 1)[0]!;
  assert.equal(stateAt(result, 'gateway'), 'operational');
  assert.equal(stateAt(result, 'family-a'), 'operational');
  assert.equal(stateAt(result, 'family-b'), 'operational');
});

test('example row 5 arithmetic: three unexpected failure minutes in a ten-minute window', () => {
  const graph = gatewayOnlyGraph();
  const start = parseUtc('2026-12-01T13:00:00Z');
  const events: SlotEvent[] = [];
  const states: { startAt: number; state: RawState }[] = [];
  for (let index = 0; index < 10; index += 1) {
    const slot = addMinutes(start, index);
    const failing = index >= 4 && index <= 6;
    const pair = failing
      ? failPair('gateway-entry', slot, `13${String(index).padStart(2, '0')}`)
      : passPair('gateway-entry', slot, `13${String(index).padStart(2, '0')}`);
    events.push(...pair);
  }
  const results = simulateSlots(graph, events, start, 10);
  for (let index = 0; index < 10; index += 1) {
    const component = results[index]!.components.get('gateway')!;
    states.push({ startAt: addMinutes(start, index), state: component.raw.state });
    if (index === 5) {
      // At 13:07, the last finalized slot is 13:05 (second fail/fail), now confirmed down.
      assert.equal(component.raw.state, 'down');
      assert.equal(component.display, 'down');
    }
  }
  const aggregate = aggregateMinutes(states);
  assert.deepEqual(aggregate.counts, { D: 3, G: 0, H: 7, U: 0 });
  assert.equal(aggregate.metrics.observedAvailabilityDisplay, '70.000%');
  assert.equal(aggregate.worstKnown, 'down');
});

test('example row 6: late correction changes revised history only and keeps observed timeline', () => {
  const graph = gatewayOnlyGraph();
  const start = parseUtc('2026-12-01T14:00:00Z');
  const correctionAt = parseUtc('2026-12-01T14:20:00Z');
  const events: SlotEvent[] = [
    ...failPair('gateway-entry', start, '1400'),
    ...failPair('gateway-entry', addMinutes(start, 1), '1401'),
    ...passPair('gateway-entry', addMinutes(start, 2), '1402'),
    ...passPair('gateway-entry', addMinutes(start, 3), '1403'),
    ...passPair('gateway-entry', addMinutes(start, 4), '1404'),
  ];
  for (const region of ['a', 'b'] as const) {
    events.push(
      probeEvent({
        id: `evt-${region}-1401-r2`,
        series: 'gateway-entry',
        region,
        startAt: addMinutes(start, 1),
        receivedAt: correctionAt,
        revision: 2,
        result: 'pass',
      }),
    );
  }
  const results = simulateSlots(graph, events, start, 5);
  const observedStates = results.map((result) => ({
    startAt: result.slotStart,
    state: result.components.get('gateway')!.raw.state,
  }));
  const observed = aggregateMinutes(observedStates);
  assert.deepEqual(observed.counts, { D: 2, G: 0, H: 3, U: 0 });
  assert.equal(stateAt(results[4]!, 'gateway'), 'operational');

  assert.equal(revisedStateAt(graph, events, addMinutes(start, 1), 'gateway'), 'operational');
  const revisedStates = Array.from({ length: 5 }, (_, index) => ({
    startAt: addMinutes(start, index),
    state: revisedStateAt(graph, events, addMinutes(start, index), 'gateway') as RawState,
  }));
  const revised = aggregateMinutes(revisedStates);
  assert.deepEqual(revised.counts, { D: 1, G: 0, H: 4, U: 0 });
  assert.equal(revised.metrics.observedAvailabilityDisplay, '80.000%');
});

test('example row 7: late backfill updates revised history but not live unknown gap', () => {
  const graph = gatewayOnlyGraph();
  const prior = parseUtc('2026-12-01T14:59:00Z');
  const start = parseUtc('2026-12-01T15:00:00Z');
  const events: SlotEvent[] = [
    ...passPair('gateway-entry', prior, '1459'),
    probeEvent({
      id: 'a-1500',
      series: 'gateway-entry',
      region: 'a',
      startAt: start,
      receivedAt: start + 120_000,
      observedOffsetMs: 4_000,
      result: 'pass',
    }),
  ];
  for (const region of ['a', 'b'] as const) {
    events.push(
      probeEvent({
        id: `${region}-1501-late`,
        series: 'gateway-entry',
        region,
        startAt: addMinutes(start, 1),
        receivedAt: addMinutes(start, 5),
        result: 'pass',
      }),
    );
  }
  const results = simulateSlots(graph, events, prior, 3);
  assert.equal(stateAt(results[0]!, 'gateway'), 'operational');
  assert.equal(results[0]!.components.get('gateway')?.lastEvidenceAt, parseUtc('2026-12-01T14:59:04Z'));
  assert.equal(stateAt(results[1]!, 'gateway'), 'unknown');
  assert.equal(stateAt(results[2]!, 'gateway'), 'unknown');
  assert.equal(results[2]!.components.get('gateway')?.lastEvidenceAt, parseUtc('2026-12-01T15:00:04Z'));
  assert.equal(revisedStateAt(graph, events, addMinutes(start, 1), 'gateway'), 'operational');

  const observed = aggregateMinutes(
    results.slice(1).map((result) => ({ startAt: result.slotStart, state: result.components.get('gateway')!.raw.state })),
  );
  assert.deepEqual(observed.counts, { D: 0, G: 0, H: 0, U: 2 });
  const revised = aggregateMinutes([
    { startAt: start, state: revisedStateAt(graph, events, start, 'gateway') },
    { startAt: addMinutes(start, 1), state: revisedStateAt(graph, events, addMinutes(start, 1), 'gateway') },
  ]);
  assert.deepEqual(revised.counts, { D: 0, G: 0, H: 1, U: 1 });
  const metrics = computePeriodMetrics(revised.counts);
  assert.equal(metrics.observedAvailabilityDisplay, '100.000%');
  assert.equal(metrics.coverageDisplay, '50.000%');
});

test('example row 8: duplicate throttle export counts once and degrades the page only partially', () => {
  const graph = standardGraph();
  const start = parseUtc('2026-12-01T16:00:00Z');
  const events: SlotEvent[] = [];
  for (let index = 0; index < 2; index += 1) {
    const slot = addMinutes(start, index);
    const suffix = `16${String(index).padStart(2, '0')}`;
    events.push(...passPair('gateway-entry', slot, suffix));
    const counts = { ok: 4, throttle: 16 };
    events.push(
      trafficEvent({ id: `route-a-${suffix}`, series: 'route-a-stream', startAt: slot, receivedAt: slot + 120_000, counts }),
      ...healthyRouteEvents('route-b-stream', slot, suffix),
    );
    if (index === 1) {
      events.push(
        trafficEvent({ id: `route-a-${suffix}`, series: 'route-a-stream', startAt: slot, receivedAt: slot + 120_000, counts }),
      );
    }
  }
  const results = simulateSlots(graph, events, start, 2);
  const final = results[1]!;
  assert.equal(stateAt(final, 'gateway'), 'operational');
  assert.equal(stateAt(final, 'family-b'), 'operational');
  const routeA = final.components.get('family-a')!;
  assert.equal(routeA.raw.state, 'down');
  assert.equal(routeA.display, 'down');
  assert.equal(routeA.raw.traffic?.N, 20);
  assert.equal(routeA.raw.traffic?.F, 16);
  assert.equal(formatPercentOf(4, 20), '20.000%');
  const page = rollupGroup([
    { state: final.components.get('gateway')!.display },
    { state: routeA.display },
    { state: final.components.get('family-b')!.display },
  ]);
  assert.equal(page, 'degraded');
});

test('example row 9: delayed recovery keeps unknown gap and two-of-three checks despite backfill', () => {
  const graph = gatewayOnlyGraph();
  const start = parseUtc('2026-12-01T17:00:00Z');
  const latePass = passPair('gateway-entry', addMinutes(start, 2), '1702', addMinutes(start, 6));
  const events: SlotEvent[] = [
    ...failPair('gateway-entry', start, '1700'),
    ...failPair('gateway-entry', addMinutes(start, 1), '1701'),
    ...latePass,
    ...passPair('gateway-entry', addMinutes(start, 3), '1703'),
    ...passPair('gateway-entry', addMinutes(start, 4), '1704'),
    ...passPair('gateway-entry', addMinutes(start, 5), '1705'),
  ];
  const results = simulateSlots(graph, events, start, 6);
  const displays = results.map((result) => stateAt(result, 'gateway'));
  assert.deepEqual(displays, [
    'degraded',
    'down',
    'unknown',
    'degraded',
    'degraded',
    'operational',
  ]);
  assert.equal(recoveryAt(results[3]!, 'gateway'), 1);
  assert.equal(recoveryAt(results[4]!, 'gateway'), 2);
  assert.equal(revisedStateAt(graph, events, addMinutes(start, 2), 'gateway'), 'operational');
  const revisedStates = Array.from({ length: 6 }, (_, index) => ({
    startAt: addMinutes(start, index),
    state: revisedStateAt(graph, events, addMinutes(start, index), 'gateway') as RawState,
  }));
  const revised = aggregateMinutes(revisedStates);
  assert.deepEqual(revised.counts, { D: 2, G: 0, H: 4, U: 0 });
  const observed = aggregateMinutes(
    results.map((result) => ({
      startAt: result.slotStart,
      state: result.components.get('gateway')!.raw.state,
    })),
  );
  assert.deepEqual(observed.counts, { D: 2, G: 0, H: 3, U: 1 });
});

test('boundary: 19 of 19 is unknown, 19 of 20 degraded, 4 of 20 down', () => {
  const bucket = (counts: Partial<TrafficCounts>) => ({
    startAt: 0,
    observedAt: 60_000,
    complete: true,
    counts: { ...emptyTrafficCounts(), ...counts },
  });
  assert.equal(classifyTraffic(bucket({ ok: 19 })).state, 'unknown');
  assert.equal(classifyTraffic(bucket({ ok: 19, uncertain: 1 })).state, 'degraded');
  assert.equal(classifyTraffic(bucket({ ok: 4, throttle: 16 })).state, 'down');
});

test('boundary: idle dependent route inherits confirmed gateway failure and has no request success', () => {
  const graph = standardGraph();
  const slot = parseUtc('2026-12-01T18:00:00Z');
  const events: SlotEvent[] = [
    ...failPair('gateway-entry', slot, '1800'),
    ...healthyRouteEvents('route-b-stream', slot, '1800'),
  ];
  const result = simulateSlots(graph, events, slot, 1)[0]!;
  const routeA = result.components.get('family-a')!;
  assert.equal(routeA.raw.ownState, 'unknown');
  assert.equal(routeA.raw.state, 'down');
  assert.equal(routeA.raw.inheritedFailure, true);
  assert.equal(routeA.raw.traffic, undefined);
  assert.deepEqual(routeA.raw.inheritedFrom, ['gateway']);
  assert.equal(routeA.display, 'degraded');
});

test('boundary: receipt exactly at cutoff is included and one second later excluded', () => {
  const graph = gatewayOnlyGraph();
  const slot = parseUtc('2026-12-01T19:00:00Z');
  const atCutoff = passPair('gateway-entry', slot, '1900', slot + 120_000);
  const afterCutoff = passPair('gateway-entry', slot, '1900', slot + 121_000);
  assert.equal(simulateSlots(graph, atCutoff, slot, 1)[0]!.components.get('gateway')?.display, 'operational');
  assert.equal(simulateSlots(graph, afterCutoff, slot, 1)[0]!.components.get('gateway')?.display, 'unknown');
});
