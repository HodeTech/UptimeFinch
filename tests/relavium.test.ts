import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { createConfig } from '../src/config.ts';
import { MINUTE_MS, formatUtc, parseUtc } from '../src/domain/time.ts';
import { requestSuccess } from '../src/domain/m1/classify.ts';
import { ExportBuffer, EXPORT_LIFETIME_MS, type ObservationReceiver } from '../src/integrations/export-buffer.ts';
import { GatewayReadiness, relaviumReadinessApp, RelaviumExporter, syntheticRelavium, withdrawRelaviumFamilyB } from '../src/integrations/relavium.ts';
import { randomToken } from '../src/lib/crypto.ts';
import { createRuntime } from '../src/runtime.ts';
import { PublishedBindings } from '../src/services/bindings.ts';
import { LocalRunner } from '../src/services/local-runner.ts';
import { createIngestApp } from '../src/web/ingest.ts';
import { createPublicApp } from '../src/web/public.ts';

const START = parseUtc('2026-12-01T10:00:00Z');

test('readiness returns small uncached JSON and stops passing when local admission evidence expires', async () => {
  let now = START;
  const readiness = new GatewayReadiness(() => now);
  const app = relaviumReadinessApp(readiness);
  assert.equal((await app.request('/health/ready')).status, 503);
  readiness.refresh(true);
  now += 14_999;
  const live = await app.request('/health/ready');
  assert.equal(live.status, 200);
  assert.equal(await live.text(), '{"ready":true}');
  assert.equal(live.headers.get('cache-control'), 'no-store');
  now += 1;
  assert.equal((await app.request('/health/ready')).status, 503);
  readiness.refresh(false);
  assert.deepEqual(await (await app.request('/health/ready')).json(), { ready: false });
});

test('a terminal interruption is counted once and zero and incomplete buckets remain distinct', async () => {
  let now = START;
  const exporter = new RelaviumExporter({ envId: 'fixture-review' }, () => now);
  now += 4_000;
  const attempt = { attempt: 'stream-attempt', route: 'fixture-route-a', operation: 'stream', terminalAt: now,
    result: 'uncertain', firstMs: 700 } as const;
  assert.equal(exporter.observe(attempt), true);
  assert.equal(exporter.observe({ ...attempt, terminalAt: now + 1, result: 'ok' }), false);
  assert.equal(exporter.observe({ ...attempt, attempt: 'unapproved-video', operation: 'video', route: 'private-video' }), false);
  for (let index = 0; index < 19; index += 1) {
    assert.equal(exporter.observe({ ...attempt, attempt: `healthy-${index}`, result: 'ok', finishMs: 1_500 }), true);
  }
  now = START + MINUTE_MS;
  exporter.close(START, true);
  const data: Record<string, unknown>[] = [];
  const receiver: ObservationReceiver = async ({ body, idempotencyKey }) => { data.push(body as Record<string, unknown>); return { status: 202, receipt: { id: idempotencyKey, state: 'stored' } }; };
  await exporter.buffer.drain(receiver);
  const mixed = data.find((event) => event.series === 'family-a-stream')!;
  const zero = data.find((event) => event.series === 'family-b-stream')!;
  assert.deepEqual(requestSuccess((mixed.counts as { ok: number }).ok, 20),
    { ok: 19, N: 20, ratio: 0.95, sufficient: true });
  assert.equal((mixed.counts as { uncertain: number }).uncertain, 1);
  assert.equal((mixed.performance as { firstMs: { n: number } }).firstMs.n, 20);
  assert.equal((mixed.performance as { finishMs?: unknown }).finishMs, undefined);
  assert.equal(zero.complete, true);
  assert.equal((zero.counts as { ok: number }).ok, 0);
  assert.doesNotMatch(JSON.stringify(data), /fixture-route|stream-attempt|private-video/u);
  now += 2 * MINUTE_MS;
  exporter.close(START + 2 * MINUTE_MS, false);
  await exporter.buffer.drain(receiver);
  assert.equal(data.filter((event) => event.start === formatUtc(START + MINUTE_MS)).length, 0);
  assert.equal(data.filter((event) => event.complete === false).length, 4);
});

test('asynchronous export keeps retry identity, bounded buffering and expiry separate from product work', async () => {
  let now = START + MINUTE_MS;
  const buffer = new ExportBuffer(() => now, 2, () => 0);
  const event = (id: string) => ({
    schema: '1.0', id, producer: 'west', series: 'entry', map: 'map-one', release: 'release-one',
    start: formatUtc(START), observed: formatUtc(START + 5_000), revision: 1,
    kind: 'probe', region: 'a', result: 'pass', durationMs: 200,
  });
  for (const id of ['probe-one', 'probe-two', 'probe-three']) assert.ok(buffer.offer(event(id)));
  assert.equal(buffer.size, 2);
  assert.equal(buffer.counters.dropped, 1);
  const tried: string[] = [];
  await buffer.drain(async (request) => { tried.push(request.idempotencyKey); return { status: 503 }; });
  assert.deepEqual(tried, ['probe-two', 'probe-three']);
  assert.equal(await buffer.drain(async () => ({ status: 202 })), 0);
  now += 2_000;
  await buffer.drain(async (request) => { tried.push(request.idempotencyKey); return { status: 200, receipt: { id: request.idempotencyKey, state: 'duplicate' } }; }, 1);
  assert.equal(tried.at(-1), 'probe-two');
  buffer.pause();
  assert.equal(buffer.offer(event('ignored')), false);
  buffer.resume();
  now += EXPORT_LIFETIME_MS;
  assert.equal(await buffer.drain(async () => ({ status: 202 })), 0);
  assert.equal(buffer.counters.expired, 1);
});

test('Relavium staged map shows family-only failure while gateway and catalog remain available', async () => {
  let now = START - MINUTE_MS;
  const dataDir = mkdtempSync(path.join(tmpdir(), 'uptimefinch-relavium-'));
  const config = createConfig({ dataDir, clock: () => now, secret: randomToken() });
  const runtime = createRuntime(config);
  try {
    const setup = syntheticRelavium(runtime.registry, runtime.intake, START);
    const reader = createPublicApp(config, new PublishedBindings(config.publicBindingsDir, config.clock));
    const ingest = createIngestApp(config, runtime.intake);
    const exporterToken = await runtime.intake.token(setup.credentials.exporter);
    const a = await runtime.intake.token(setup.credentials.a);
    const b = await runtime.intake.token(setup.credentials.b);
    const receiver = (token: string): ObservationReceiver => async ({ body, idempotencyKey }) => {
      const response = await ingest.request(`http://${config.serviceHost}/v1/observations`, {
        method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', 'idempotency-key': idempotencyKey },
        body: JSON.stringify(body),
      });
      return { status: response.status, receipt: await response.json() };
    };
    const monitors = setup.registrations.filter((registration) => registration.region !== 'all').map((registration) => ({
      series: registration.series,
      runner: new LocalRunner({
        producer: registration.producer, region: registration.region as 'a' | 'b', series: registration.series,
        release: registration.release, map: registration.map,
      }),
      receiver: receiver(registration.region === 'a' ? a : b),
    }));
    const exporter = new RelaviumExporter(setup.scope, config.clock);
    const chart: string[] = [];
    const readiness = new GatewayReadiness(config.clock);
    const gateway = relaviumReadinessApp(readiness);
    for (let offset = 0; offset < 9; offset += 1) {
      const slot = START + offset * MINUTE_MS;
      now = slot + 6_000;
      readiness.refresh(offset < 5);
      for (const monitor of monitors) {
        const failedGateway = monitor.series === 'gateway-readiness' && (await gateway.request('/health/ready')).status !== 200;
        const event = monitor.runner.sample(slot, { result: failedGateway ? 'response' : 'pass', observedAt: slot + 4_000, durationMs: 200, selfTest: true, clockOffsetMs: 0 });
        assert.ok(event);
        assert.equal((await monitor.receiver({ idempotencyKey: event.id, body: event, signal: new AbortController().signal })).status, 202);
      }
      for (const route of ['fixture-route-a', 'fixture-route-b', 'fixture-stream', 'fixture-images']) {
        for (let attempt = 0; attempt < 20; attempt += 1) {
          exporter.observe({
            attempt: `attempt-${route}-${offset}-${attempt}`, route, operation: route === 'fixture-images' ? 'image' : 'stream',
            result: route === 'fixture-route-a' && offset < 2 ? 'supplier' : 'ok', terminalAt: now,
          });
        }
      }
      if (offset > 0) {
        exporter.close(slot - MINUTE_MS, true);
        await exporter.buffer.drain(receiver(exporterToken));
      }
      if (runtime.evaluator.run(setup.scope.envId).finalized === 0) continue;
      runtime.projector.publish(setup.scope);
      const response = await reader.request('http://relavium-review.localhost/v1/status');
      assert.equal(response.status, 200);
      const data = await response.json() as { state: string; notices: unknown[]; components: { key: string; state: string }[] };
      const components = new Map(data.components.map((item) => [item.key, item.state]));
      if (offset < 7) chart.push(components.get('family-a')!);
      const gatewayState = offset < 7 ? 'operational' : offset === 7 ? 'degraded' : 'down';
      assert.equal(components.get('family-b'), gatewayState);
      assert.equal(components.get('gateway'), gatewayState);
      assert.equal(components.get('catalog'), 'operational');
      assert.equal(components.get('billing'), 'unknown');
      assert.equal(components.has('video'), false);
      assert.deepEqual(data.notices, []);
    }
    assert.deepEqual(chart, ['degraded', 'down', 'degraded', 'degraded', 'operational']);
    const db = runtime.stores.environment(setup.scope.envId);
    assert.equal(db.get<{ count: number }>(`SELECT COUNT(*) AS count FROM cases k JOIN components c ON k.component_id = c.id
      WHERE k.symptom='impact' AND c.key = 'family-a'`)?.count, 1);
  } finally {
    runtime.delivery.close();
    runtime.stores.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});


test('approved map boundary withdraws labels and rejects a stale producer map', async () => {
  let now = START - MINUTE_MS;
  const dataDir = mkdtempSync(path.join(tmpdir(), 'uptimefinch-relavium-cutover-'));
  const config = createConfig({ dataDir, clock: () => now, secret: randomToken() });
  const runtime = createRuntime(config);
  try {
    assert.throws(() => syntheticRelavium(runtime.registry, runtime.intake, now), RangeError);
    const setup = syntheticRelavium(runtime.registry, runtime.intake, START);
    const cutover = START + MINUTE_MS;
    runtime.projector.publish(setup.scope);
    withdrawRelaviumFamilyB(runtime.registry, runtime.intake, setup, cutover);
    const reader = createPublicApp(config, new PublishedBindings(config.publicBindingsDir, config.clock));
    const before = await reader.request('http://relavium-review.localhost/');
    assert.match(await before.text(), /Family B/u);
    now = cutover;
    const after = await reader.request('http://relavium-review.localhost/');
    assert.doesNotMatch(await after.text(), /Family B/u);
    const ingest = createIngestApp(config, runtime.intake);
    const token = await runtime.intake.token(setup.credentials.a);
    const original = setup.registrations.find((row) => row.kind === 'probe' && row.region === 'a')!;
    const runner = new LocalRunner({ ...original, region: 'a' });
    now += 5_000;
    const event = runner.sample(cutover, { result: 'pass', observedAt: cutover + 4_000, durationMs: 200, selfTest: true, clockOffsetMs: 0 })!;
    const receipt = await ingest.request(`http://${config.serviceHost}/v1/observations`, {
      method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', 'idempotency-key': event.id },
      body: JSON.stringify(event),
    });
    assert.equal(receipt.status, 422);
    assert.match(await receipt.text(), /"map"/u);
  } finally {
    runtime.delivery.close();
    runtime.stores.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('simultaneous valid completion wins and an expired batch item is never handed off', async () => {
  let now = START;
  const exporter = new RelaviumExporter({ envId: 'review' }, () => now);
  now += 4_000;
  const attempt = { attempt: 'tie', route: 'fixture-route-a', operation: 'stream', terminalAt: now, result: 'uncertain' } as const;
  assert.ok(exporter.observe(attempt));
  assert.ok(exporter.observe({ ...attempt, result: 'ok' }));
  now = START + MINUTE_MS;
  exporter.close(START, true);
  now += EXPORT_LIFETIME_MS - 1;
  let handoffs = 0;
  await exporter.buffer.drain(async ({ body, idempotencyKey }) => {
    handoffs += 1;
    const event = body as { series: string; counts: { ok: number; uncertain: number } };
    assert.equal(event.series, 'family-a-stream');
    assert.equal(event.counts.ok, 1);
    assert.equal(event.counts.uncertain, 0);
    now += 1;
    return { status: 202, receipt: { id: idempotencyKey, state: 'stored' } };
  });
  assert.equal(handoffs, 1);
  assert.equal(exporter.buffer.counters.expired, 3);
});
