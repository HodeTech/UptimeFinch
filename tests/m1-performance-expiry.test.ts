import test from 'node:test';
import assert from 'node:assert/strict';
import {
  advanceSlowAlert,
  applyEvidenceExpiry,
  computeSnapshotExpiresAt,
  EVIDENCE_TTL_MS,
  initialSlowAlertState,
  nearestRankPercentile,
  overrideExpiryAt,
  roundHalfUp,
  SNAPSHOT_CREATION_TTL_MS,
  summarizeSamples,
  WATERMARK_TTL_MS,
} from '../src/domain/m1/index.ts';

test('nearest-rank percentiles use ceil(p*n) one-based ranks and refuse sparse publication', () => {
  const values = Array.from({ length: 20 }, (_, index) => index + 1);
  assert.equal(nearestRankPercentile(values, 50), 10);
  assert.equal(nearestRankPercentile(values, 95), 19);
  assert.equal(nearestRankPercentile([5, 1, 3], 50), 3);
  assert.equal(nearestRankPercentile([5, 1, 3], 95), 5);
  assert.equal(summarizeSamples(values.slice(0, 19)), null);
  assert.deepEqual(summarizeSamples(values), { n: 20, p50: 10, p95: 19 });
});

test('rounding rounds once half up and slow alert latches on two high qualified minutes', () => {
  assert.equal(roundHalfUp(2.5), 3);
  assert.equal(roundHalfUp(1.49), 1);
  assert.equal(roundHalfUp(0.5), 1);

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
  assert.equal(expires, Math.min(generatedAt + SNAPSHOT_CREATION_TTL_MS, watermarkAt + WATERMARK_TTL_MS, generatedAt - 10_000 + EVIDENCE_TTL_MS));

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
  assert.equal(byKey.get('manual')?.expired, false);
});

test('override expiry must be after approval and at most 60 minutes', () => {
  assert.equal(overrideExpiryAt(0, 3_600_000), 3_600_000);
  assert.throws(() => overrideExpiryAt(0, 0), RangeError);
  assert.throws(() => overrideExpiryAt(0, -1), RangeError);
  assert.throws(() => overrideExpiryAt(0, 3_600_001), RangeError);
});
