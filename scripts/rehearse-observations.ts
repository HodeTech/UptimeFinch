import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createConfig } from '../src/config.ts';
import { parseUtc, MINUTE_MS } from '../src/domain/time.ts';
import type { ProbeResult } from '../src/domain/m1/types.ts';
import { randomToken } from '../src/lib/crypto.ts';
import { createRuntime } from '../src/runtime.ts';
import { PublishedBindings } from '../src/services/bindings.ts';
import { LocalRunner } from '../src/services/local-runner.ts';
import { createIngestApp } from '../src/web/ingest.ts';
import { createPublicApp } from '../src/web/public.ts';

const dataDir = mkdtempSync(path.join(tmpdir(), 'uptimefinch-rehearsal-'));
let now = parseUtc('2026-12-01T09:59:00Z');
const config = createConfig({ dataDir, clock: () => now, secret: randomToken() });
const runtime = createRuntime(config);
const { registry, stores, intake, evaluator, projector } = runtime;
try {
  const scope = registry.seedPage({
    orgId: 'review', productId: 'rehearsal', envId: 'observe', productName: 'Local rehearsal',
    environmentName: 'Synthetic rehearsal', key: 'status', hostname: 'observe.localhost',
    titles: { en: 'Observation rehearsal', tr: 'Gözlem provası' },
    fallbackUrl: 'http://observe-bulletin.localhost/',
    items: [{ key: 'entry', kind: 'measured', labels: { en: 'Service entry', tr: 'Hizmet girişi' } }],
  });
  const database = stores.environment(scope.envId);
  const componentId = database.get<{ id: string }>('SELECT id FROM components WHERE key = ?', ['entry'])!.id;
  const first = now + MINUTE_MS;
  const inputs = (['a', 'b'] as const).map((region) => ({
    componentId, series: 'local-entry', kind: 'probe' as const, region,
    producer: `runner-${region}`, map: 'local-map', release: 'local-release', targetRevision: 'fixture-target', activeFrom: first,
  }));
  intake.registerSet(scope, inputs);
  const lanes = await Promise.all(inputs.map(async ({ producer, series, region, map, release }) => ({
    runner: new LocalRunner({ producer, series, region, map, release }),
    token: await intake.token(intake.credential(scope, { producer, kind: 'runner', series: [series] })),
  })));
  const ingest = createIngestApp(config, intake);
  const reader = createPublicApp(config, new PublishedBindings(config.publicBindingsDir, config.clock));
  const scenario: [ProbeResult | null, ProbeResult | null][] = [
    ['timeout', 'pass'], ['timeout', 'pass'], [null, null], ['pass', 'pass'], ['pass', 'pass'], ['pass', 'pass'],
  ];
  const rows: { offset: number; state: string; publicNotices: number }[] = [];
  async function collect() {
    const result = evaluator.run(scope.envId);
    if (result.finalized === 0) return;
    projector.publish(scope);
    const response = await reader.request('http://observe.localhost/v1/status');
    assert.equal(response.status, 200);
    const body = await response.json() as { state: string; notices: unknown[] };
    rows.push({ offset: rows.length, state: body.state, publicNotices: body.notices.length });
  }
  for (const [offset, pair] of scenario.entries()) {
    const slot = first + offset * MINUTE_MS;
    now = slot + 5_000;
    for (const [index, lane] of lanes.entries()) {
      const result = pair[index];
      if (!result) continue;
      const event = lane.runner.sample(slot, { result, durationMs: result === 'timeout' ? 8_000 : 200,
        observedAt: slot + 4_000, selfTest: true, clockOffsetMs: 0 });
      assert.ok(event);
      if (result === 'timeout') now = Math.max(now, slot + 12_000);
      const receipt = await ingest.request(`http://${config.serviceHost}/v1/observations`, {
        method: 'POST',
        headers: { authorization: `Bearer ${lane.token}`, 'content-type': 'application/json', 'idempotency-key': event.id },
        body: JSON.stringify(event),
      });
      assert.equal(receipt.status, 202);
    }
    await collect();
  }
  now += MINUTE_MS;
  await collect();
  now += MINUTE_MS;
  await collect();
  assert.deepEqual(rows.map((row) => row.state), ['degraded', 'degraded', 'unknown', 'degraded', 'degraded', 'operational']);
  assert.ok(rows.every((row) => row.publicNotices === 0));
  const cases = database.all<{ symptom: string; count: number }>('SELECT symptom,COUNT(*) AS count FROM cases GROUP BY symptom ORDER BY symptom');
  assert.equal(cases.find((row) => row.symptom === 'impact')?.count, 1);
  console.log(JSON.stringify({ scope: 'local-synthetic', method: 'M1', rows, cases }, null, 2));
} finally {
  stores.close();
  rmSync(dataDir, { recursive: true, force: true });
}
