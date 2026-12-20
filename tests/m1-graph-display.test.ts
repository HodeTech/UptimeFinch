import test from 'node:test';
import assert from 'node:assert/strict';
import {
  advanceDisplay,
  computeEffectiveRaw,
  GraphValidationError,
  initialDisplayState,
  rollupGroup,
  groupEvidenceAt,
  applyEvidenceExpiry,
  validateGraph,
  type SlotInputs,
  type TrafficCounts,
} from '../src/domain/m1/index.ts';
import { emptyTrafficCounts } from '../src/domain/m1/types.ts';

const passVote = (region: 'a' | 'b') => ({ region, result: 'pass' as const, observedAt: 1_004 });
const failVote = (region: 'a' | 'b') => ({ region, result: 'timeout' as const, observedAt: 1_004 });

function traffic(ok: number, overrides: Partial<TrafficCounts> = {}) {
  return {
    startAt: 0,
    observedAt: 60_000,
    complete: true,
    counts: { ...emptyTrafficCounts(), ok, ...overrides },
  };
}

test('graph validation rejects duplicates, unknown endpoints and cycles', () => {
  assert.throws(
    () =>
      validateGraph([
        { key: 'a', kind: 'manual', dependsOn: [] },
        { key: 'a', kind: 'manual', dependsOn: [] },
      ]),
    (error: unknown) => error instanceof GraphValidationError && error.code === 'duplicate_component',
  );
  assert.throws(
    () => validateGraph([{ key: 'a', kind: 'manual', dependsOn: ['missing'] }]),
    (error: unknown) => error instanceof GraphValidationError && error.code === 'unknown_dependency',
  );
  assert.throws(
    () => validateGraph([{ key: 'a', kind: 'manual', dependsOn: ['a'] }]),
    (error: unknown) => error instanceof GraphValidationError && error.code === 'cycle',
  );
  assert.throws(
    () =>
      validateGraph([
        { key: 'a', kind: 'manual', dependsOn: ['b'] },
        { key: 'b', kind: 'manual', dependsOn: ['a'] },
      ]),
    (error: unknown) => error instanceof GraphValidationError && error.code === 'cycle',
  );
});

test('graph topological order places dependencies before dependents', () => {
  const graph = validateGraph([
    { key: 'route', kind: 'measured', source: { type: 'traffic', series: 'r' }, dependsOn: ['gateway'] },
    { key: 'gateway', kind: 'measured', source: { type: 'probe', series: 'g' }, dependsOn: [] },
  ]);
  assert.deepEqual([...graph.order], ['gateway', 'route']);
});

test('display streak table matches first warning, confirmation, unknown and three clean checks', () => {
  let state = initialDisplayState();
  state = advanceDisplay(state, 'down');
  assert.equal(state.display, 'degraded');
  assert.equal(state.latched, true);
  state = advanceDisplay(state, 'down');
  assert.equal(state.display, 'down');
  state = advanceDisplay(state, 'down');
  assert.equal(state.display, 'down');
  state = advanceDisplay(state, 'operational');
  assert.deepEqual(
    { display: state.display, checks: state.recoveryChecks, latched: state.latched },
    { display: 'degraded', checks: 1, latched: true },
  );
  state = advanceDisplay(state, 'operational');
  assert.deepEqual(
    { display: state.display, checks: state.recoveryChecks, latched: state.latched },
    { display: 'degraded', checks: 2, latched: true },
  );
  state = advanceDisplay(state, 'operational');
  assert.deepEqual(
    { display: state.display, checks: state.recoveryChecks, latched: state.latched },
    { display: 'operational', checks: 0, latched: false },
  );

  let degraded = initialDisplayState();
  degraded = advanceDisplay(degraded, 'degraded');
  assert.equal(degraded.display, 'degraded');
  assert.equal(degraded.latched, true);
  degraded = advanceDisplay(degraded, 'operational');
  assert.equal(degraded.recoveryChecks, 1);
  degraded = advanceDisplay(degraded, 'down');
  assert.equal(degraded.display, 'degraded');
  assert.equal(degraded.recoveryChecks, 0);
  degraded = advanceDisplay(degraded, 'down');
  assert.equal(degraded.display, 'down');

  let gap = initialDisplayState();
  gap = advanceDisplay(gap, 'down');
  gap = advanceDisplay(gap, 'down');
  gap = advanceDisplay(gap, 'unknown');
  assert.equal(gap.display, 'unknown');
  assert.equal(gap.latched, true);
  gap = advanceDisplay(gap, 'operational');
  assert.equal(gap.display, 'degraded');
  assert.equal(gap.recoveryChecks, 1);
});

test('display state starts operational without latching', () => {
  assert.deepEqual(initialDisplayState(), {
    latched: false,
    cleanStreak: 0,
    downStreak: 0,
    display: 'operational',
    recoveryChecks: 0,
  });
});

test('group rollup excludes manual components and requires every measured child down', () => {
  assert.equal(rollupGroup([]), 'unknown');
  assert.equal(rollupGroup([{ state: 'unknown', manual: true }]), 'unknown');
  assert.equal(rollupGroup([{ state: 'unknown', manual: true }, { state: 'operational' }]), 'operational');
  assert.equal(rollupGroup([{ state: 'down' }, { state: 'down' }]), 'down');
  assert.equal(rollupGroup([{ state: 'down' }, { state: 'unknown' }]), 'degraded');
  assert.equal(rollupGroup([{ state: 'down' }, { state: 'operational' }]), 'degraded');
  assert.equal(rollupGroup([{ state: 'degraded' }, { state: 'operational' }]), 'degraded');
  assert.equal(rollupGroup([{ state: 'unknown' }, { state: 'operational' }]), 'unknown');
  assert.equal(rollupGroup([{ state: 'operational' }, { state: 'operational' }]), 'operational');
});

test('dependency propagation is topological and preserves inheritance facts', () => {
  const graph = validateGraph([
    { key: 'gateway', kind: 'measured', source: { type: 'probe', series: 'g' }, dependsOn: [] },
    {
      key: 'route',
      kind: 'measured',
      source: { type: 'traffic', series: 'r' },
      dependsOn: ['gateway'],
    },
  ]);
  const gatewayDown: SlotInputs = {
    probeVotes: { g: { a: failVote('a'), b: failVote('b') } },
    traffic: { r: { all: traffic(20) } },
  };
  const down = computeEffectiveRaw(graph, gatewayDown);
  assert.equal(down.get('gateway')?.state, 'down');
  const route = down.get('route');
  assert.equal(route?.state, 'down');
  assert.equal(route?.ownState, 'operational');
  assert.equal(route?.inheritedFailure, true);
  assert.deepEqual(route?.inheritedFrom, ['gateway']);
  assert.equal(route?.inheritedEvidenceAt, 1_004);

  const healthyGateway: SlotInputs = {
    probeVotes: { g: { a: passVote('a'), b: passVote('b') } },
    traffic: { r: { all: traffic(4, { throttle: 16 }) } },
  };
  const ownDown = computeEffectiveRaw(graph, healthyGateway);
  assert.equal(ownDown.get('route')?.state, 'down');
  assert.equal(ownDown.get('route')?.inheritedFailure, false);

  const unknownGateway: SlotInputs = { probeVotes: {}, traffic: { r: { all: traffic(20) } } };
  const unknown = computeEffectiveRaw(graph, unknownGateway);
  assert.equal(unknown.get('gateway')?.state, 'unknown');
  assert.equal(unknown.get('route')?.state, 'unknown');
  assert.equal(unknown.get('route')?.inherited, true);
  assert.equal(unknown.get('route')?.inheritedFailure, false);
  assert.deepEqual(unknown.get('route')?.missingRegions, ['a', 'b']);

  const degradedGateway: SlotInputs = {
    probeVotes: { g: { a: failVote('a'), b: passVote('b') } },
    traffic: { r: { all: traffic(4, { throttle: 16 }) } },
  };
  const mixed = computeEffectiveRaw(graph, degradedGateway);
  assert.equal(mixed.get('gateway')?.state, 'degraded');
  assert.equal(mixed.get('route')?.state, 'down');
  assert.equal(mixed.get('route')?.inheritedFailure, false);
});

test('dependencies propagate across multiple tiers and collect missing flags', () => {
  const graph = validateGraph([
    { key: 'gateway', kind: 'measured', source: { type: 'probe', series: 'g' }, dependsOn: [] },
    { key: 'runtime', kind: 'measured', source: { type: 'probe', series: 'rt' }, dependsOn: ['gateway'] },
    {
      key: 'family',
      kind: 'measured',
      source: { type: 'traffic', series: 'f' },
      dependsOn: ['runtime'],
    },
  ]);
  const inputs: SlotInputs = {
    probeVotes: { g: { a: passVote('a'), b: passVote('b') }, rt: {} },
    traffic: { f: { all: traffic(20) } },
  };
  const states = computeEffectiveRaw(graph, inputs);
  assert.equal(states.get('gateway')?.state, 'operational');
  assert.equal(states.get('runtime')?.state, 'unknown');
  assert.deepEqual(states.get('runtime')?.missingRegions, ['a', 'b']);
  assert.equal(states.get('family')?.state, 'unknown');
  assert.deepEqual(states.get('family')?.missingRegions, ['a', 'b']);
  const newerFailure = { ...failVote('a'), observedAt: 8_004 };
  const olderFailure = { ...failVote('a'), observedAt: 1_004 };
  const failures = computeEffectiveRaw(graph, {
    probeVotes: {
      g: { a: newerFailure, b: { ...newerFailure, region: 'b' } },
      rt: { a: olderFailure, b: { ...olderFailure, region: 'b' } },
    },
  });
  assert.equal(failures.get('family')?.inheritedEvidenceAt, newerFailure.observedAt);
});

test('manual components stay unknown even with measured dependencies', () => {
  const graph = validateGraph([
    { key: 'gateway', kind: 'measured', source: { type: 'probe', series: 'g' }, dependsOn: [] },
    { key: 'billing', kind: 'manual', dependsOn: ['gateway'] },
    { key: 'website', kind: 'manual', dependsOn: [] },
  ]);
  const states = computeEffectiveRaw(graph, {
    probeVotes: { g: { a: failVote('a'), b: failVote('b') } },
  });
  assert.equal(states.get('gateway')?.state, 'down');
  for (const key of ['billing', 'website']) {
    assert.equal(states.get(key)?.state, 'unknown');
    assert.equal(states.get(key)?.manual, true);
    assert.equal(states.get(key)?.inheritedFailure, false);
  }
});

test('traffic inputs keep global and constituent region buckets separate', () => {
  const graph = validateGraph([
    {
      key: 'global-route',
      kind: 'measured',
      source: { type: 'traffic', series: 'shared', region: 'all' },
      dependsOn: [],
    },
    {
      key: 'region-a-route',
      kind: 'measured',
      source: { type: 'traffic', series: 'shared', region: 'a' },
      dependsOn: [],
    },
  ]);
  const states = computeEffectiveRaw(graph, {
    traffic: {
      shared: {
        all: traffic(20),
        a: traffic(4, { throttle: 16 }),
      },
    },
  });
  assert.equal(states.get('global-route')?.state, 'operational');
  assert.equal(states.get('region-a-route')?.state, 'down');
});

test('group evidence excludes manual services and is absent if any measured contribution is missing', () => {
  const manual = { manual: true, evidenceAt: null };
  assert.equal(groupEvidenceAt([]), null);
  assert.equal(groupEvidenceAt([manual]), null);
  assert.equal(groupEvidenceAt([manual, { evidenceAt: 7 }, { evidenceAt: 3 }]), 3);
  assert.equal(groupEvidenceAt([{ evidenceAt: 7 }, { evidenceAt: null }]), null);
});

test('only the strongest inherited condition contributes to freshness, independent of graph order', () => {
  for (const dependsOn of [['a', 'b'], ['b', 'a']]) {
    const graph = validateGraph([
      { key: 'a', kind: 'measured', source: { type: 'probe', series: 'a' }, dependsOn: [] },
      { key: 'b', kind: 'measured', source: { type: 'probe', series: 'b' }, dependsOn: [] },
      { key: 'route', kind: 'measured', source: { type: 'traffic', series: 'route' }, dependsOn },
      { key: 'dependent', kind: 'measured', source: { type: 'traffic', series: 'dependent' }, dependsOn: ['route'] },
    ]);
    const split = { a: { ...failVote('a'), observedAt: 8_000 }, b: passVote('b') };
    const impaired = computeEffectiveRaw(graph, { probeVotes: { a: split } });
    const dependent = impaired.get('dependent')!;
    assert.equal(dependent.state, 'degraded');
    assert.equal(dependent.inheritedFailure, true);
    assert.deepEqual(dependent.inheritedFrom, ['route']);
    assert.equal(dependent.inheritedEvidenceAt, 8_000);
    assert.equal(applyEvidenceExpiry([dependent], 247_999)[0]?.state, 'degraded');
    assert.equal(applyEvidenceExpiry([dependent], 248_000)[0]?.state, 'unknown');
    const stronger = computeEffectiveRaw(graph, { probeVotes: { a: split, b: { a: failVote('a'), b: failVote('b') } } });
    assert.deepEqual(stronger.get('route')?.inheritedFrom, ['b']);
    assert.equal(stronger.get('dependent')?.inheritedEvidenceAt, 1_004);
    assert.equal(applyEvidenceExpiry([stronger.get('dependent')!], 241_004)[0]?.state, 'unknown');
  }
});
