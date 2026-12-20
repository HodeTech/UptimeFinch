import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyExternalVotes,
  classifyTraffic,
  emptyTrafficCounts,
  requestSuccess,
  trafficTotals,
  type ProbeVote,
  type TrafficBucket,
  type TrafficCounts,
} from '../src/domain/m1/index.ts';

function vote(region: 'a' | 'b', result: ProbeVote['result'], observedAt = 1_000): ProbeVote {
  return { region, result, observedAt };
}

function bucket(counts: Partial<TrafficCounts>, complete = true): TrafficBucket {
  return {
    startAt: 0,
    observedAt: 60_000,
    complete,
    counts: { ...emptyTrafficCounts(), ...counts },
  };
}

test('external votes implement two-region M1 classification and missing reasons', () => {
  const cases: Array<{
    a?: ProbeVote;
    b?: ProbeVote;
    state: string;
    missing: string[];
    failed: string[];
    valid: number;
  }> = [
    { a: vote('a', 'pass'), b: vote('b', 'pass'), state: 'operational', missing: [], failed: [], valid: 2 },
    { a: vote('a', 'timeout'), b: vote('b', 'tls'), state: 'down', missing: [], failed: ['a', 'b'], valid: 2 },
    { a: vote('a', 'response'), b: vote('b', 'pass'), state: 'degraded', missing: [], failed: ['a'], valid: 2 },
    { a: vote('a', 'pass'), b: vote('b', 'dns'), state: 'degraded', missing: [], failed: ['b'], valid: 2 },
    { a: vote('a', 'connect'), b: undefined, state: 'degraded', missing: ['b'], failed: ['a'], valid: 1 },
    { a: vote('a', 'pass'), b: vote('b', 'runner'), state: 'unknown', missing: ['b'], failed: [], valid: 1 },
    { a: vote('a', 'runner'), b: vote('b', 'runner'), state: 'unknown', missing: ['a', 'b'], failed: [], valid: 0 },
    { a: undefined, b: vote('b', 'pass'), state: 'unknown', missing: ['a'], failed: [], valid: 1 },
    { a: undefined, b: undefined, state: 'unknown', missing: ['a', 'b'], failed: [], valid: 0 },
  ];
  for (const item of cases) {
    const classified = classifyExternalVotes({ a: item.a, b: item.b });
    assert.equal(classified.state, item.state);
    assert.deepEqual(classified.missingRegions, item.missing);
    assert.deepEqual(classified.failedRegions, item.failed);
    assert.equal(classified.validVotes, item.valid);
  }
});

test('external evidence time is the latest valid vote and ignores missing votes', () => {
  const classified = classifyExternalVotes({
    a: vote('a', 'pass', 1_240_000),
    b: vote('b', 'runner', 1_250_000),
  });
  assert.equal(classified.evidenceAt, 1_240_000);
  assert.equal(classified.state, 'unknown');
  assert.equal(classifyExternalVotes({}).evidenceAt, null);
});

test('traffic totals exclude refusals and account for all eleven counters', () => {
  const counts: TrafficCounts = {
    ok: 19,
    supplier: 0,
    service: 0,
    throttle: 0,
    timeout: 0,
    interrupted: 0,
    uncertain: 1,
    limit: 2,
    balance: 1,
    invalid: 0,
    cancel: 0,
  };
  assert.deepEqual(trafficTotals(counts), { N: 20, F: 1, excluded: 3 });
});

test('traffic thresholds follow exact integer M1 boundaries', () => {
  assert.equal(classifyTraffic(bucket({ ok: 20 })).state, 'operational');
  assert.equal(classifyTraffic(bucket({ ok: 19 })).state, 'unknown');
  assert.equal(classifyTraffic(bucket({ ok: 19 })).qualifying, false);
  assert.equal(classifyTraffic(bucket({ ok: 18, uncertain: 1 })).state, 'unknown');
  assert.equal(classifyTraffic(bucket({ ok: 18, uncertain: 1 })).lowVolumeFailure, true);
  assert.equal(classifyTraffic(bucket({ ok: 18, uncertain: 1 })).evidenceAt, null);

  const oneFailure = classifyTraffic(bucket({ ok: 19, uncertain: 1 }));
  assert.equal(oneFailure.N, 20);
  assert.equal(oneFailure.F, 1);
  assert.equal(oneFailure.state, 'degraded');
  assert.equal(oneFailure.evidenceAt, 60_000);

  // 19 of 19 is below the 20-outcome threshold and stays unknown.
  assert.equal(classifyTraffic(bucket({ ok: 19 })).state, 'unknown');
  // N=40: 1 failure is 2.5%, below the 5% degraded threshold.
  assert.equal(classifyTraffic(bucket({ ok: 39, supplier: 1 })).state, 'operational');
  // Exact 5%: N=40, F=2 => 20F=40 >= N=40 -> degraded.
  assert.equal(classifyTraffic(bucket({ ok: 38, supplier: 1, throttle: 1 })).state, 'degraded');
  // Just below 5%: N=41, F=2 => 40 < 41.
  assert.equal(classifyTraffic(bucket({ ok: 39, supplier: 2 })).state, 'operational');
  // Exact 80%: N=20, F=16 => 5F=80 >= 80 -> down.
  assert.equal(classifyTraffic(bucket({ ok: 4, throttle: 16 })).state, 'down');
  // Just below 80%: N=20, F=15 (ok=5) => 75 < 80, 300>=20 -> degraded.
  assert.equal(classifyTraffic(bucket({ ok: 5, throttle: 15 })).state, 'degraded');
  // 4 successes of 20 = 16 failures -> down raw.
  assert.equal(classifyTraffic(bucket({ ok: 4, supplier: 4, service: 4, timeout: 8 })).state, 'down');
});

test('incomplete traffic buckets are unknown even with counts', () => {
  const result = classifyTraffic(bucket({ ok: 20 }, false));
  assert.equal(result.state, 'unknown');
  assert.equal(result.qualifying, false);
  assert.equal(result.lowVolumeFailure, false);
  assert.equal(result.evidenceAt, null);
});

test('request success preserves a private ratio with a separate public threshold', () => {
  assert.deepEqual(requestSuccess(19, 20), { ok: 19, N: 20, ratio: 0.95, sufficient: true });
  assert.deepEqual(requestSuccess(18, 19), { ok: 18, N: 19, ratio: 18 / 19, sufficient: false });
  assert.deepEqual(requestSuccess(0, 0), { ok: 0, N: 0, ratio: null, sufficient: false });
  assert.deepEqual(requestSuccess(20, 20), { ok: 20, N: 20, ratio: 1, sufficient: true });
});
