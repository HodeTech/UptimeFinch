import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { createConfig } from '../src/config.ts';
import { validateObservationV1, validatePublicStatusV1 } from '../src/domain/contracts.ts';
import { MINUTE_MS, parseUtc } from '../src/domain/time.ts';
import { LearnStackExporter, syntheticLearnStack } from '../src/integrations/learnstack.ts';
import { syntheticRelavium } from '../src/integrations/relavium.ts';
import { randomToken } from '../src/lib/crypto.ts';
import { createRuntime } from '../src/runtime.ts';
import { PublishedBindings } from '../src/services/bindings.ts';
import { compareSyntheticFirstPeriod } from '../src/services/first-period.ts';
import { LocalRunner } from '../src/services/local-runner.ts';
import { monthlyPlanningCost } from '../src/services/release.ts';
import { createIngestApp } from '../src/web/ingest.ts';
import { createPublicApp } from '../src/web/public.ts';

const START = parseUtc('2026-12-01T09:00:00Z');

test('education traffic keeps first valid terminal outcomes and suppresses small and dominant institutions', async () => {
  let now = START;
  const exporter = new LearnStackExporter({ envId: 'learnstack-review' }, () => now);
  now += 50_000;
  for (let index = 0; index < 20; index += 1) {
    const input = { operation: `fixture-room-${index}`, contributor: `fixture-school-${index % 5}`, journey: 'join', region: 'a',
      startedAt: START, observedAt: START + 8_000, result: 'confirmed' } as const;
    assert.ok(exporter.observe(input));
    assert.equal(exporter.observe({ ...input, observedAt: START + 9_000 }), false);
  }
  const late = { operation: 'fixture-room-late', contributor: 'fixture-school-1', journey: 'join', region: 'a', startedAt: START } as const;
  assert.equal(exporter.observe({ ...late, observedAt: START + 29_000, result: 'timeout' }), false);
  assert.ok(exporter.observe({ ...late, observedAt: START + 31_000, result: 'confirmed' }));
  assert.ok(exporter.observe({ ...late, operation: 'fixture-room-cancelled', observedAt: START + 4_000, result: 'cancel' }));
  for (let index = 0; index < 20; index += 1) {
    assert.ok(exporter.observe({ operation: `fixture-playback-${index}`, contributor: `fixture-school-${index % 4}`,
      journey: 'playback', startedAt: START, observedAt: now, result: 'completed' }));
    assert.ok(exporter.observe({ operation: `fixture-dominant-${index}`, contributor: `fixture-school-${index < 11 ? 0 : index % 4 + 1}`,
      journey: 'join', region: 'b', startedAt: START + 21_000, observedAt: now, result: 'confirmed' }));
  }
  now = START + MINUTE_MS;
  exporter.close(START, true);
  const sent: unknown[] = [];
  await exporter.buffer.drain(async ({ body, idempotencyKey }) => {
    sent.push(body);
    return { status: 202, receipt: { id: idempotencyKey, state: 'stored' } };
  });
  assert.equal(sent.length, 1);
  const event = validateObservationV1(sent[0]);
  assert.equal(event.series, 'join-a');
  assert.equal(event.kind, 'traffic');
  if (event.kind !== 'traffic') assert.fail('expected traffic');
  assert.equal(event.counts.ok, 20);
  assert.equal(event.counts.timeout, 1);
  assert.equal(event.counts.cancel, 1);
  assert.doesNotMatch(JSON.stringify(sent), /fixture-school|fixture-room|fixture-playback|fixture-dominant/u);
  assert.deepEqual(exporter.diagnostics, { qualifiedBuckets: 1, withheldBuckets: 5 });
  now += MINUTE_MS;
  exporter.close(START + MINUTE_MS, false);
  assert.equal(exporter.buffer.size, 0);
});

test('LearnStack partial loss, private cohort gap and revoked exporter use unchanged M1 and tenant controls', async (t) => {
  let now = START - MINUTE_MS;
  const dataDir = mkdtempSync(path.join(tmpdir(), 'statustide-learnstack-'));
  const config = createConfig({ dataDir, clock: () => now, secret: randomToken() });
  const runtime = createRuntime(config);
  t.after(() => { runtime.delivery.close(); runtime.stores.close(); rmSync(dataDir, { recursive: true, force: true }); });
  const setup = syntheticLearnStack(runtime.registry, runtime.intake, START);
  const other = syntheticRelavium(runtime.registry, runtime.intake, START);
  const bindings = new PublishedBindings(config.publicBindingsDir, config.clock);
  const reader = createPublicApp(config, bindings, runtime.consent);
  const ingest = createIngestApp(config, runtime.intake);
  runtime.projector.publish(other.scope);
  const token = await runtime.intake.token(setup.exporter);
  const wrong = await runtime.intake.token(other.credentials.exporter);
  const exporters = await Promise.all(setup.runners.map(async (runner) => ({
    runner: new LocalRunner(runner.registration), token: await runtime.intake.token(runner.credential),
  })));
  const exportTraffic = new LearnStackExporter(setup.scope, config.clock);
  const post = async (auth: string, body: unknown, id: string) => ingest.request(`http://${config.serviceHost}/v1/observations`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': id, authorization: `Bearer ${auth}` },
    body: JSON.stringify(body),
  });
  const displays: string[] = [];
  async function collect() {
    assert.equal(runtime.evaluator.run(setup.scope.envId, 1).finalized, 1);
    runtime.projector.publish(setup.scope);
    const response = await reader.request('http://learnstack-review.localhost/v1/status');
    assert.equal(response.status, 200);
    const body = validatePublicStatusV1(await response.json());
    displays.push(body.components.find(({ key }) => key === 'join-a')!.state);
    assert.equal(body.components.find(({ key }) => key === 'join-b')?.state, 'operational');
    assert.equal(body.components.find(({ key }) => key === 'enrollment')?.state, 'operational');
    assert.equal(body.components.find(({ key }) => key === 'playback')?.state, 'operational');
    if (displays.length === 3) assert.equal(body.state, 'degraded');
    assert.equal(body.notices.length, 0);
  }
  let lastBody: { body: unknown; id: string } | undefined;
  for (let index = 0; index < 7; index += 1) {
    const slot = START + index * MINUTE_MS;
    now = slot + 10_000;
    if (index >= 2) await collect();
    for (const lane of exporters) {
      const sample = lane.runner.sample(slot, { observedAt: now, durationMs: 100, clockOffsetMs: 0, selfTest: true, result: 'pass' });
      assert.ok(sample);
      assert.equal((await post(lane.token, sample, sample.id)).status, 202);
    }
    for (let item = 0; item < 40; item += 1) {
      const sample = { contributor: `fixture-school-${item % 5}`, startedAt: slot, observedAt: now };
      const lostA = (index === 1 || index === 2) && item < 36;
      assert.ok(exportTraffic.observe({ ...sample, contributor: index === 6 ? 'fixture-school-0' : sample.contributor,
        operation: `join-a-${index}-${item}`, journey: 'join', region: 'a', result: lostA ? 'service' : 'confirmed' }));
      assert.ok(exportTraffic.observe({ ...sample, operation: `join-b-${index}-${item}`, journey: 'join', region: 'b', result: 'confirmed' }));
      if (item >= 30) continue;
      for (const journey of ['enrollment', 'lesson-content', 'playback', 'live-media'] as const) {
        assert.ok(exportTraffic.observe({ ...sample, operation: `${journey}-${index}-${item}`, journey, result: 'completed' }));
      }
    }
    now = slot + MINUTE_MS;
    exportTraffic.close(slot, true);
    await exportTraffic.buffer.drain(async ({ body, idempotencyKey }) => {
      if (!lastBody) assert.equal((await post(wrong, body, idempotencyKey)).status, 403);
      lastBody = { body, id: idempotencyKey };
      const response = await post(token, body, idempotencyKey);
      return { status: response.status, receipt: await response.json() };
    });
  }
  assert.equal(exportTraffic.buffer.counters.acknowledged, 41);
  runtime.intake.revoke(setup.exporter);
  assert.ok(lastBody);
  assert.equal((await post(token, lastBody.body, lastBody.id)).status, 401);
  assert.equal(runtime.stores.environment(other.scope.envId).get<{ n: number }>('SELECT COUNT(*) AS n FROM observation_receipts')?.n, 0);
  now += 1;
  await collect();
  now += MINUTE_MS;
  await collect();
  assert.deepEqual(displays, ['operational', 'degraded', 'down', 'degraded', 'degraded', 'operational', 'unknown']);
  const history = await reader.request('http://learnstack-review.localhost/components/join-a?lang=tr');
  assert.equal(history.status, 200);
  assert.match(await history.text(), /Canlı derse katılım/u);
  assert.doesNotMatch(await (await reader.request('http://relavium-review.localhost/')).text(), /LearnStack|Canlı derse/u);
  const educationDb = runtime.stores.environment(setup.scope.envId);
  assert.equal(educationDb.get<{ n: number }>('SELECT COUNT(*) AS n FROM delivery_intents')?.n, 0);
  assert.equal(runtime.stores.environment(other.scope.envId).get<{ n: number }>('SELECT COUNT(*) AS n FROM delivery_intents')?.n, 0);

  const cost = monthlyPlanningCost({ pages: 1, probeTargets: 5, trafficSeries: 8, pageViews: 100_000, deliveryIntents: 1_100, archiveGb: 2 });
  const review = compareSyntheticFirstPeriod({ expectedMinutes: displays.length, coveredMinutes: displays.filter((state) => state !== 'unknown').length,
    reviewedAlerts: 0, falseAlerts: 0, modeledMonthlyUsd: cost.edgeMonthlyUsd, budgetUsd: 15, optOutDelayMs: [],
    submitted: 0, providerErrors: 0, updatesPerSubscriber: 0, incidentReview: 'meets-fixture-expectations' });
  assert.equal(review.coverage.fraction, 6 / 7);
  assert.equal(review.alerts.fraction, null);
  assert.equal(review.delivery.longestOptOutDelayMs, null);
  assert.equal(review.expansion, 'held');
  t.diagnostic(JSON.stringify({ joinA: displays, joinB: 'operational', review }));
});
