import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { monthlyPlanningCost } from '../src/services/release.ts';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { sqlite, edge, postgres } from './comparison/stores.ts';
import { activationCases, initialize, publish, recovery } from './comparison/workload.ts';

const revision = execFileSync('/usr/bin/git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const dirty = !!execFileSync('/usr/bin/git', ['status', '--porcelain'], { encoding: 'utf8' }).trim();
const sample = (values: number[]) => {
  const ordered = values.toSorted((a, b) => a - b);
  const percentile = (p: number) => Number(ordered[Math.ceil(p * ordered.length) - 1]!.toFixed(3));
  return { count: ordered.length, p50: percentile(0.5), p95: percentile(0.95), p99: percentile(0.99) };
};
const results = [];
for (const candidate of [sqlite, edge, postgres]) {
  const stores = await candidate();
  try {
    await initialize(stores);
    const begin = performance.now();
    await activationCases(stores);
    const activationCasesMs = performance.now() - begin;
    const firstSouthWriteMs = await publish(stores, 'south', 2);
    const steady: number[] = [];
    for (let i = 2; i <= 51; i++) steady.push(await publish(stores, 'north', i));
    const burst: number[] = [],
      neighbor: number[] = [];
    for (let i = 0; i < 20; i++) {
      const [batch, other] = await Promise.all([
        Promise.all(Array.from({ length: 8 }, (_, j) => publish(stores, 'north', 2 + i * 8 + j))),
        publish(stores, 'south', 3 + i),
      ]);
      burst.push(...batch);
      neighbor.push(other);
    }
    await stores.isolation();
    const checkpoint = performance.now();
    const restored = await recovery(stores);
    assert.equal(restored, 161);
    results.push({
      candidate: candidate.name,
      activationCasesMs,
      firstSouthWriteMs,
      steadyMs: sample(steady),
      replayMs: sample(burst),
      neighborMs: sample(neighbor),
      restored,
      recoveryCasesMs: performance.now() - checkpoint,
    });
  } finally {
    await stores.close();
  }
}
console.log(
  JSON.stringify(
    {
      revision,
      dirty,
      workloadSha256: createHash('sha256').update(readFileSync('scripts/comparison/workload.ts')).digest('hex'),
      observations: { perMinute: 6 * 2 + 10, perDay: 22 * 1440, perThirtyDays: 22 * 1440 * 30 },
      scope: 'local synthetic database calls including client overhead',
      costModel: monthlyPlanningCost({
        pages: 2,
        probeTargets: 6,
        trafficSeries: 10,
        pageViews: 200000,
        deliveryIntents: 0,
        archiveGb: 0,
      }),
      results,
      hosted: 'unverified',
      selection: 'held',
    },
    null,
    2
  )
);
