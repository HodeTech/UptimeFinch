import test from 'node:test';
import assert from 'node:assert/strict';
import { addMinutes, parseUtc } from '../src/domain/time.ts';
import {
  createInitialRuntime,
  evaluateObservedSlot,
  evaluateRevisedSlot,
  observedCutoff,
  revisedCutoff,
  selectSlotEvent,
  validateGraph,
  type SlotEvent,
} from '../src/domain/m1/index.ts';
import {
  failPair,
  passPair,
  probeEvent,
  recoveryAt,
  revisedStateAt,
  simulateSlots,
  standardGraph,
  stateAt,
  trafficEvent,
} from './support/m1.ts';

const T = parseUtc('2026-12-01T09:00:00Z');

test('slot selection respects cutoff inclusivity, revision priority and lexical tie break', () => {
  const events = [
    probeEvent({ id: 'evt-z', series: 's', region: 'a', startAt: T, receivedAt: T + 120_000, result: 'pass' }),
    probeEvent({
      id: 'evt-a',
      series: 's',
      region: 'a',
      startAt: T,
      receivedAt: T + 120_000,
      revision: 2,
      result: 'timeout',
    }),
    probeEvent({
      id: 'evt-b',
      series: 's',
      region: 'a',
      startAt: T,
      receivedAt: T + 120_001,
      revision: 3,
      result: 'pass',
    }),
  ];
  assert.equal(observedCutoff(T), T + 120_000);
  assert.equal(revisedCutoff(T), T + 86_400_000);
  const selected = selectSlotEvent(events, {
    startAt: T,
    series: 's',
    region: 'a',
    cutoff: T + 120_000,
  });
  assert.equal(selected?.id, 'evt-a');
  assert.equal(selected?.revision, 2);

  const tie = [
    probeEvent({ id: 'evt-b', series: 's', region: 'a', startAt: T, receivedAt: T + 1, result: 'timeout' }),
    probeEvent({ id: 'evt-a', series: 's', region: 'a', startAt: T, receivedAt: T + 1, result: 'pass' }),
  ];
  assert.equal(
    selectSlotEvent(tie, { startAt: T, series: 's', region: 'a', cutoff: T + 120_000 })?.id,
    'evt-a',
  );

  assert.equal(
    selectSlotEvent(events, { startAt: T, series: 's', region: 'b', cutoff: T + 120_000 }),
    undefined,
  );
  assert.equal(
    selectSlotEvent(events, { startAt: T, series: 's', region: 'a', cutoff: T + 119_999 }),
    undefined,
  );
  assert.equal(
    selectSlotEvent(events, { startAt: T, series: 's', region: 'a', cutoff: T + 120_001 })?.revision,
    3,
  );
});

test('observed slot clears confirmed failure after three clean two-sided minutes', () => {
  const graph = standardGraph();
  const events: SlotEvent[] = [
    ...failPair('gateway-entry', T, '0900'),
    ...failPair('gateway-entry', addMinutes(T, 1), '0901'),
  ];
  events.push(
    trafficEvent({ id: 'route-a-0900', series: 'route-a-stream', startAt: T, receivedAt: T + 120_000, counts: { ok: 4, throttle: 16 } }),
  );
  for (let index = 2; index <= 4; index += 1) {
    const slot = addMinutes(T, index);
    events.push(...passPair('gateway-entry', slot, `09${String(index).padStart(2, '0')}`));
  }
  const results = simulateSlots(graph, events, T, 5);
  assert.equal(stateAt(results[0]!, 'gateway'), 'degraded');
  assert.equal(stateAt(results[1]!, 'gateway'), 'down');
  assert.equal(stateAt(results[2]!, 'gateway'), 'degraded');
  assert.equal(recoveryAt(results[2]!, 'gateway'), 1);
  assert.equal(stateAt(results[3]!, 'gateway'), 'degraded');
  assert.equal(recoveryAt(results[3]!, 'gateway'), 2);
  assert.equal(stateAt(results[4]!, 'gateway'), 'operational');
  assert.equal(recoveryAt(results[4]!, 'gateway'), 0);
});

test('missing minute breaks streaks and retains the impairment latch', () => {
  const graph = validateGraph([
    { key: 'gateway', kind: 'measured', source: { type: 'probe', series: 'gateway-entry' }, dependsOn: [] },
  ]);
  const events = [
    ...failPair('gateway-entry', T, '0900'),
    ...failPair('gateway-entry', addMinutes(T, 1), '0901'),
    ...passPair('gateway-entry', addMinutes(T, 2), '0902'),
    ...passPair('gateway-entry', addMinutes(T, 3), '0903'),
    ...passPair('gateway-entry', addMinutes(T, 5), '0905'),
  ];
  const results = simulateSlots(graph, events, T, 6);
  assert.equal(stateAt(results[0]!, 'gateway'), 'degraded');
  assert.equal(stateAt(results[1]!, 'gateway'), 'down');
  assert.equal(stateAt(results[2]!, 'gateway'), 'degraded');
  assert.equal(recoveryAt(results[2]!, 'gateway'), 1);
  assert.equal(stateAt(results[3]!, 'gateway'), 'degraded');
  assert.equal(recoveryAt(results[3]!, 'gateway'), 2);
  assert.equal(stateAt(results[4]!, 'gateway'), 'unknown');
  assert.equal(stateAt(results[5]!, 'gateway'), 'degraded');
  assert.equal(recoveryAt(results[5]!, 'gateway'), 1);
});

test('one missing runner vote never passes or fails and displays the failed vantage', () => {
  const graph = validateGraph([
    { key: 'gateway', kind: 'measured', source: { type: 'probe', series: 'gateway-entry' }, dependsOn: [] },
  ]);
  const slot = T;
  const events = [
    probeEvent({ id: 'evt-a-1', series: 'gateway-entry', region: 'a', startAt: slot, receivedAt: slot + 120_000, result: 'timeout' }),
  ];
  const result = simulateSlots(graph, events, slot, 1)[0]!;
  const gateway = result.components.get('gateway')!;
  assert.equal(gateway.raw.ownState, 'degraded');
  assert.deepEqual(gateway.raw.missingRegions, ['b']);
  assert.deepEqual(gateway.raw.failedRegions, ['a']);
  assert.equal(gateway.display, 'degraded');
  assert.equal(gateway.raw.regions?.a.state, 'down');
  assert.equal(gateway.raw.regions?.b.state, 'missing');
});

test('late evidence within 24 hours updates revised edition but not as-observed display', () => {
  const graph = validateGraph([
    { key: 'gateway', kind: 'measured', source: { type: 'probe', series: 'gateway-entry' }, dependsOn: [] },
  ]);
  const slot = T;
  const latePass = [
    ...passPair('gateway-entry', slot, '0900', addMinutes(slot, 4)),
  ];
  const observed = simulateSlots(graph, latePass, slot, 1)[0]!;
  assert.equal(stateAt(observed, 'gateway'), 'unknown');
  assert.equal(revisedStateAt(graph, latePass, slot, 'gateway'), 'operational');
  const revised = evaluateRevisedSlot(graph, latePass, slot);
  assert.equal(revised.get('gateway')?.state, 'operational');
  const runtime = createInitialRuntime(graph);
  const advance = evaluateObservedSlot(runtime, graph, latePass, slot);
  assert.equal(advance.components.get('gateway')?.display, 'unknown');
});

test('late correction beyond observed cutoff does not rewind or rewrite live runtime', () => {
  const graph = validateGraph([
    { key: 'gateway', kind: 'measured', source: { type: 'probe', series: 'gateway-entry' }, dependsOn: [] },
  ]);
  const events = [
    ...failPair('gateway-entry', T, '1400'),
    ...failPair('gateway-entry', addMinutes(T, 1), '1401'),
    ...passPair('gateway-entry', addMinutes(T, 2), '1402'),
    ...passPair('gateway-entry', addMinutes(T, 3), '1403'),
    ...passPair('gateway-entry', addMinutes(T, 4), '1404'),
    ...passPair('gateway-entry', addMinutes(T, 1), '1401-r2', addMinutes(T, 1) + 20 * 60_000).map((event) => ({
      ...event,
      revision: 2,
    })),
  ];
  const results = simulateSlots(graph, events, T, 5);
  assert.equal(stateAt(results[1]!, 'gateway'), 'down');
  assert.equal(stateAt(results[4]!, 'gateway'), 'operational');
  assert.equal(revisedStateAt(graph, events, addMinutes(T, 1), 'gateway'), 'operational');
});

test('a revision arriving exactly at the 24 hour revised boundary is admitted, one ms later is not', () => {
  const graph = validateGraph([
    { key: 'gateway', kind: 'measured', source: { type: 'probe', series: 'gateway-entry' }, dependsOn: [] },
  ]);
  const slot = T;
  const base = [...failPair('gateway-entry', slot, '0900')];
  const inclusive = [
    ...base,
    ...passPair('gateway-entry', slot, '0900-r2', revisedCutoff(slot), 4_000).map((event) => ({
      ...event,
      revision: 2,
      result: 'pass' as const,
    })),
  ];
  const exclusive = [
    ...base,
    ...passPair('gateway-entry', slot, '0900-r2', revisedCutoff(slot) + 1, 4_000).map((event) => ({
      ...event,
      revision: 2,
      result: 'pass' as const,
    })),
  ];
  assert.equal(revisedStateAt(graph, inclusive, slot, 'gateway'), 'operational');
  assert.equal(revisedStateAt(graph, exclusive, slot, 'gateway'), 'down');
});

test('traffic component exposes raw classification in slot result', () => {
  const graph = standardGraph();
  const events = [
    ...passPair('gateway-entry', T, '1000'),
    trafficEvent({
      id: 'route-a-1000',
      series: 'route-a-stream',
      startAt: T,
      receivedAt: T + 120_000,
      counts: { ok: 19, interrupted: 1 },
    }),
  ];
  const results = simulateSlots(graph, events, T, 1);
  const route = results[0]!.components.get('family-a')!;
  assert.equal(route.raw.state, 'degraded');
  assert.equal(route.raw.traffic?.N, 20);
  assert.equal(route.raw.traffic?.F, 1);
  assert.equal(route.display, 'degraded');
  assert.equal(results[0]!.components.get('family-b')?.display, 'unknown');
});
