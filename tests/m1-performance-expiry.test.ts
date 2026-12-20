import test from 'node:test';
import assert from 'node:assert/strict';
import {
  advanceSlowAlert,
  applyEvidenceExpiry,
  computeSnapshotExpiresAt,
  EVIDENCE_TTL_MS,
  evaluateSnapshot,
  initialSlowAlertState,
  hasFreshRecovery,
  MAX_OVERRIDE_MINUTES,
  nearestRankPercentile,
  overrideExpiryAt,
  READ_CACHE_MAX_SECONDS,
  roundHalfUp,
  SNAPSHOT_CREATION_TTL_MS,
  summarizeSamples,
  WATERMARK_TTL_MS,
} from '../src/domain/m1/index.ts';

test('documented cache and expiry constants stay fixed', () => {
  assert.equal(EVIDENCE_TTL_MS, 240_000);
  assert.equal(SNAPSHOT_CREATION_TTL_MS, 180_000);
  assert.equal(WATERMARK_TTL_MS, 240_000);
  assert.equal(READ_CACHE_MAX_SECONDS, 30);
  assert.equal(MAX_OVERRIDE_MINUTES, 60);
});

test('nearest-rank percentiles use ceil(p*n) one-based ranks and refuse sparse publication', () => {
  const values = Array.from({ length: 20 }, (_, index) => index + 1);
  assert.equal(nearestRankPercentile(values, 50), 10);
  assert.equal(nearestRankPercentile(values, 95), 19);
  assert.equal(nearestRankPercentile([5, 1, 3], 50), 3);
  assert.equal(nearestRankPercentile([5, 1, 3], 95), 5);
  assert.equal(summarizeSamples(values.slice(0, 19)), null);
  assert.deepEqual(summarizeSamples(values), { n: 20, p50: 10, p95: 19 });
  assert.equal(summarizeSamples(values.slice(0, 3)), null);
});

test('rounding rounds once half up and slow alert latches on two high qualified minutes', () => {
  assert.equal(roundHalfUp(2.5), 3);
  assert.equal(roundHalfUp(1.49), 1);
  assert.equal(roundHalfUp(0.5), 1);
  assert.equal(roundHalfUp(0.49999999999999994), 0);
  assert.equal(roundHalfUp(2.4999999999999996), 2);
  assert.equal(roundHalfUp(123.49999999999999), 123);
  assert.throws(() => roundHalfUp(-0.1), RangeError);
  assert.throws(() => roundHalfUp(Number.NaN), RangeError);

  let state = initialSlowAlertState();
  state = advanceSlowAlert(state, { qualified: true, firstP95Ms: 5_001 });
  assert.equal(state.stage, 'clear');
  state = advanceSlowAlert(state, { qualified: true, firstP95Ms: 5_500 });
  assert.equal(state.stage, 'alert');
  state = advanceSlowAlert(state, { qualified: false, firstP95Ms: null });
  assert.equal(state.stage, 'alert');
  state = advanceSlowAlert(state, { qualified: true, firstP95Ms: 4_000 });
  state = advanceSlowAlert(state, { qualified: true, firstP95Ms: 5_000 });
  assert.equal(state.stage, 'alert');
  state = advanceSlowAlert(state, { qualified: true, firstP95Ms: 4_999 });
  assert.equal(state.stage, 'clear');
});

test('snapshot expiry takes the earliest of creation, watermark, evidence and override deadlines', () => {
  const generatedAt = 1_000_000;
  const watermarkAt = generatedAt;
  const evidence = [
    { state: 'operational' as const, evidenceAt: generatedAt - 10_000 },
    { state: 'unknown' as const, evidenceAt: generatedAt - 999_000 },
    { state: 'unknown' as const, manual: true, evidenceAt: null },
  ];
  const expires = computeSnapshotExpiresAt({
    generatedAt,
    watermarkAt,
    evidence,
  });
  assert.equal(expires, 1_180_000);
  assert.equal(computeSnapshotExpiresAt({ generatedAt, watermarkAt: generatedAt - 100_000, evidence }), 1_140_000);

  const overrideDeadline = generatedAt + 30_000;
  assert.equal(
    computeSnapshotExpiresAt({
      generatedAt,
      watermarkAt,
      evidence: [{ state: 'operational', evidenceAt: generatedAt }],
      overrideDeadlines: [overrideDeadline],
    }),
    overrideDeadline,
  );
  assert.equal(
    computeSnapshotExpiresAt({ generatedAt, watermarkAt: null, evidence: [] }),
    generatedAt + SNAPSHOT_CREATION_TTL_MS,
  );
  // Evidence expiry can be the earliest pending deadline.
  const evidenceBound = computeSnapshotExpiresAt({
    generatedAt,
    watermarkAt,
    evidence: [{ state: 'operational', evidenceAt: generatedAt - 70_000 }],
  });
  assert.equal(evidenceBound, generatedAt - 70_000 + EVIDENCE_TTL_MS);
  assert.ok(evidenceBound < generatedAt + SNAPSHOT_CREATION_TTL_MS);
});

test('snapshot evaluation forces all observed states unknown at page expiry or without watermark', () => {
  const generatedAt = 5_000_000;
  const watermarkAt = generatedAt;
  const evidence = [
    { key: 'fresh', state: 'operational' as const, evidenceAt: generatedAt - 1_000 },
    { key: 'manual', state: 'unknown' as const, manual: true, evidenceAt: null },
  ];
  const before = evaluateSnapshot({ generatedAt, watermarkAt, evidence, now: generatedAt + 179_999 });
  assert.equal(before.stale, false);
  assert.equal(before.items.find((item) => item.key === 'fresh')?.state, 'operational');
  const atCreationBoundary = evaluateSnapshot({
    generatedAt,
    watermarkAt,
    evidence,
    now: generatedAt + 180_000,
  });
  assert.equal(atCreationBoundary.stale, true);
  assert.equal(atCreationBoundary.items.find((item) => item.key === 'fresh')?.state, 'unknown');
  assert.equal(atCreationBoundary.items.find((item) => item.key === 'manual')?.state, 'unknown');

  const atWatermarkBoundary = evaluateSnapshot({
    generatedAt: generatedAt + 100_000,
    watermarkAt,
    evidence: [{ key: 'fresh', state: 'down' as const, evidenceAt: generatedAt + 99_000 }],
    now: watermarkAt + 240_000,
  });
  assert.equal(atWatermarkBoundary.stale, true);
  assert.equal(atWatermarkBoundary.items[0]?.state, 'unknown');

  const noWatermark = evaluateSnapshot({
    generatedAt,
    watermarkAt: null,
    evidence: [{ key: 'fresh', state: 'operational' as const, evidenceAt: generatedAt }],
    now: generatedAt + 1,
  });
  assert.equal(noWatermark.noWatermark, true);
  assert.equal(noWatermark.items[0]?.state, 'unknown');

  // A fresh editorial revision does not reset the evidence clock.
  const republished = evaluateSnapshot({
    generatedAt: generatedAt + 61_000,
    watermarkAt: generatedAt + 60_000,
    evidence: [{ key: 'fresh', state: 'operational' as const, evidenceAt: generatedAt }],
    now: generatedAt + 61_000,
  });
  assert.equal(republished.expiresAt, generatedAt + EVIDENCE_TTL_MS);
  assert.ok(republished.expiresAt < generatedAt + 61_000 + SNAPSHOT_CREATION_TTL_MS);
});

test('evidence expiry marks old leaves unknown at the exact boundary except fresh inherited failures', () => {
  const now = 10_000_000;
  const states = applyEvidenceExpiry(
    [
      { key: 'fresh', state: 'operational' as const, evidenceAt: now - 100_000 },
      { key: 'expired', state: 'operational' as const, evidenceAt: now - EVIDENCE_TTL_MS },
      { key: 'never', state: 'operational' as const, evidenceAt: null },
      {
        key: 'inherited',
        state: 'down' as const,
        evidenceAt: now - 900_000,
        inheritedFailure: true,
        inheritedEvidenceAt: now - 100_000,
      },
      {
        key: 'inherited-old',
        state: 'down' as const,
        evidenceAt: now - 900_000,
        inheritedFailure: true,
        inheritedEvidenceAt: now - EVIDENCE_TTL_MS,
      },
      {
        key: 'fresh-required-failure',
        state: 'down' as const,
        evidenceAt: now - EVIDENCE_TTL_MS,
        inheritedFailure: false,
        inheritedEvidenceAt: now - 100_000,
      },
      { key: 'manual', state: 'unknown' as const, manual: true, evidenceAt: null },
    ],
    now,
  );
  const byKey = new Map(states.map((item) => [item.key, item]));
  assert.equal(byKey.get('fresh')?.state, 'operational');
  assert.equal(byKey.get('fresh')?.expired, false);
  assert.equal(byKey.get('expired')?.state, 'unknown');
  assert.equal(byKey.get('expired')?.expired, true);
  assert.equal(byKey.get('never')?.state, 'unknown');
  assert.equal(byKey.get('inherited')?.state, 'down');
  assert.equal(byKey.get('inherited')?.expired, false);
  assert.equal(byKey.get('inherited-old')?.state, 'unknown');
  assert.equal(byKey.get('fresh-required-failure')?.state, 'down');
  assert.equal(byKey.get('fresh-required-failure')?.inheritedFailure, true);
  assert.equal(byKey.get('manual')?.expired, false);
  assert.equal(byKey.get('manual')?.state, 'unknown');
  const manualDown = applyEvidenceExpiry(
    [{ key: 'manual', state: 'down' as const, manual: true, evidenceAt: now }],
    now,
  );
  assert.equal(manualDown[0]?.state, 'unknown');
});

test('a fresh read after a leaf or override deadline preserves other fresh measured states', () => {
  const generatedAt = 5_000_000;
  const read = evaluateSnapshot({
    generatedAt,
    watermarkAt: generatedAt,
    evidence: [
      { state: 'down', evidenceAt: generatedAt - 210_000 },
      { state: 'operational', evidenceAt: generatedAt },
    ],
    overrideDeadlines: [generatedAt + 20_000],
    now: generatedAt + 30_000,
  });
  assert.equal(read.stale, false);
  assert.deepEqual(read.items.map((item) => item.state), ['unknown', 'operational']);
  assert.equal(read.expiresAt, generatedAt + SNAPSHOT_CREATION_TTL_MS);
});

test('override expiry must be after approval and at most 60 minutes', () => {
  assert.equal(overrideExpiryAt(0, 3_600_000), 3_600_000);
  assert.throws(() => overrideExpiryAt(0, 0), RangeError);
  assert.throws(() => overrideExpiryAt(0, -1), RangeError);
  assert.throws(() => overrideExpiryAt(0, 3_600_001), RangeError);
});

test('recovery requires three clean, current checks with a non-future watermark and vote', () => {
  const now = 500_000;
  const clean = { state: 'operational', clean_streak: 3, watermark: 300_000, last_at: 260_001 };
  assert.ok(hasFreshRecovery(clean, now));
  for (const override of [{ clean_streak: 2 }, { state: 'degraded' }, { last_at: null }, { last_at: now + 1 },
    { watermark: null }, { watermark: now + 1 }, { last_at: 260_000 }, { watermark: 260_000 }]) {
    assert.equal(hasFreshRecovery({ ...clean, ...override }, now), false);
  }
});
