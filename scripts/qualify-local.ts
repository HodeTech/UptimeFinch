import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { createConfig } from '../src/config.ts';
import { nearestRankPercentile } from '../src/domain/m1/index.ts';
import { MINUTE_MS, parseUtc } from '../src/domain/time.ts';
import { RelaviumExporter, syntheticRelavium } from '../src/integrations/relavium.ts';
import { randomToken } from '../src/lib/crypto.ts';
import { createRuntime } from '../src/runtime.ts';
import { bindingIdentity, PublishedBindings } from '../src/services/bindings.ts';
import { BulletinPublisher, BulletinReader } from '../src/services/bulletin.ts';
import { outsideReadback } from '../src/services/domains.ts';
import { localCandidate, monthlyPlanningCost, rehearseOpening } from '../src/services/release.ts';
import { createIngestApp } from '../src/web/ingest.ts';
import { createPublicApp } from '../src/web/public.ts';

function run(args: string[]) {
  const result = spawnSync(args[0]!, args.slice(1), { encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 });
  if (result.status !== 0) {
    process.stderr.write(result.stderr || result.stdout || 'Command failed\n');
    throw new Error(`Local qualification command failed: ${args.join(' ')}`);
  }
  return result.stdout;
}

const revision = run(['git','rev-parse','HEAD']).trim();
const suite = run(['npm','run','check']);
const rehearsalText = run(['npm','run','rehearse:observe']);
const rehearsal = JSON.parse(rehearsalText.slice(rehearsalText.indexOf('{'))) as { rows: { state: string; publicNotices: number }[] };
const dataDir = mkdtempSync(path.join(tmpdir(), 'statustide-local-qualification-'));
let now = parseUtc('2026-12-01T09:59:00Z');
const config = createConfig({ dataDir, clock: () => now, secret: randomToken() });
const runtime = createRuntime(config);
const bulletin = new BulletinPublisher(config.bulletinDir, config.clock);
try {
  const first = now + MINUTE_MS;
  const setup = syntheticRelavium(runtime.registry, runtime.intake, first);
  const bindings = new PublishedBindings(config.publicBindingsDir, config.clock);
  const reader = createPublicApp(config, bindings, runtime.consent);
  const ingest = createIngestApp(config, runtime.intake);
  const token = await runtime.intake.token(setup.credentials.exporter);
  const exporter = new RelaviumExporter(setup.scope, config.clock);
  const samples: { workload: number; ingestMs: number; producerMs: number; acknowledgements: number }[] = [];
  for (const [index, workload] of [50, 150, 300].entries()) {
    const slot = first + index * MINUTE_MS;
    now = slot + 5_000;
    const start = performance.now();
    for (let item = 0; item < workload; item += 1) {
      assert.ok(exporter.observe({ attempt: `workload-${index}-${item}`, route: 'fixture-route-a', operation: 'stream',
        terminalAt: now, result: index === 2 && item % 3 === 0 ? 'timeout' : 'ok', firstMs: 300, finishMs: 900 }));
    }
    now = slot + MINUTE_MS;
    exporter.close(slot, true);
    const elapsed = performance.now() - start;
    const prior = exporter.buffer.counters.acknowledged;
    const intakeStart = performance.now();
    await exporter.buffer.drain(async ({ idempotencyKey, body }) => {
      const result = await ingest.request(`http://${config.serviceHost}/v1/observations`, {
        method: 'POST', headers: { authorization: `Bearer ${token}`, 'idempotency-key': idempotencyKey, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      return { status: result.status, receipt: await result.json() };
    });
    assert.equal(exporter.buffer.counters.acknowledged - prior, 4);
    samples.push({ workload, producerMs: elapsed, ingestMs: performance.now() - intakeStart, acknowledgements: 4 });
  }

  const db = runtime.stores.environment(setup.scope.envId);
  assert.equal(db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM observation_receipts`)?.n, 12);
  now += 1_000;
  for (const component of new Set(setup.registrations.map((item) => item.componentId))) {
    db.run(`INSERT INTO component_display (component_id,state,last_at,inherited_failure,watermark,clean_streak)
      VALUES (?,'operational',?,0,?,3)`, [component, now, now]);
  }
  runtime.projector.publish(setup.scope);
  const mainHost = 'relavium-review.localhost';
  const fallback = 'relavium-bulletin.localhost';
  const publisher = 'qualification-custodian';
  const bulletinToken = bulletin.provision(fallback, publisher, 'Local independent bulletin', `http://${mainHost}:${config.port}/`);
  const independent = new BulletinReader(path.join(config.bulletinDir, 'public'), config.clock);
  const expected = bindings.find(mainHost)!;
  const localRead = async (host: string, route: string) => independent.read(host) ?? reader.request(`http://${host}${route}`);
  const probe = () => outsideReadback({ mainHost, fallbackHost: fallback, page: 'status', clock: config.clock,
    binding: bindingIdentity(expected), a: localRead, b: localRead });

  function record(test: string) { return suite.includes(`# Subtest: ${test}`); }
  const scenarios = [
    { case: 'H1', passed: record('November gateway month arithmetic matches the worked examples'), source: 'M1 month, overlap and gap vectors' },
    { case: 'H2', passed: record('Relavium staged map shows family-only failure while gateway and catalog remain available'), source: 'Relavium terminal and family fixture' },
    { case: 'H3', passed: record('ingestion commits a durable receipt and refuses conflicting or revoked replays'), source: 'Workload contract, scope and revisions' },
    { case: 'H4', passed: samples.length === 3, source: '50, 150 and 300 synthetic terminal outcomes per bucket' },
    { case: 'H5', passed: record('synthetic domain proof, independent bulletin and two outside reads survive withdrawal'), source: 'Separate local custody and loss rehearsal' },
    { case: 'H6', passed: record('asynchronous export keeps retry identity, bounded buffering and expiry separate from product work'), source: 'Exporter interruption and bounded local buffer' },
    { case: 'H7', passed: record('synthetic consent rotates confirmation, isolates page proof and honors intentional withdrawal') &&
        record('maintenance time boundaries and immutable history remain visible without a scheduler or script'), source: 'EN/TR reader, consent, projection and lifecycle fixtures' },
  ] as const;
  const candidate = localCandidate({ revision, fixture: 'local-qualification-one', map: 'review-map-one', method: 'M1', evidence: scenarios });
  const sendsHeld = () => db.get<{ enabled: number }>('SELECT enabled FROM send_authority WHERE id=1')?.enabled === 0;
  bindings.withdraw(mainHost);
  const failed = await probe();
  assert.ok(failed.every((item) => item.main === 'unavailable' && item.fallback === 'readable'));
  bulletin.publish({ hostname: fallback, publisher, token: bulletinToken, expected: 1,
    text: 'The primary synthetic status reader is unavailable. The next check is scheduled.', lang: 'en', nextCheck: now + MINUTE_MS });
  const opening = await rehearseOpening({ candidate, authority: { mode: 'local-synthetic', candidateId: candidate.id,
    expectedHost: mainHost, authorizedBy: 'qualification-publisher' }, bindings, next: expected, readback: probe, sendsHeld });
  const coldStart = performance.now();
  const cold = await reader.request(`http://${mainHost}/v1/status`);
  const coldMs = performance.now() - coldStart;
  const responseBytes = Buffer.byteLength(await cold.text());
  const measured: number[] = [];
  const sustainedStart = performance.now();
  for (let second = 0; second < 3; second += 1) {
    const start = performance.now();
    for (let request = 0; request < 120; request += 1) {
      const ts = performance.now();
      assert.equal((await reader.request(`http://${mainHost}/v1/status`)).status, 200);
      measured.push(performance.now() - ts);
    }
    if (second < 2) await new Promise((resolve) => setTimeout(resolve, Math.max(0, 1000 - (performance.now() - start))));
  }
  const burstStart = performance.now();
  const burst = await Promise.all(Array.from({ length: 1200 }, () => reader.request(`http://${mainHost}/v1/status`)));
  assert.ok(burst.every((result) => result.status === 200));
  const burstMs = performance.now() - burstStart;
  const timing = { coldMs, responseBytes, sustainedRequests: measured.length, measuredWindowMs: burstStart - sustainedStart,
    steadyP95Ms: nearestRankPercentile(measured, 95), burstRequests: burst.length, burstMs, rssBytes: process.memoryUsage().rss };
  bindings.withdraw(mainHost);
  await assert.rejects(rehearseOpening({ candidate, authority: { mode: 'local-synthetic', candidateId: candidate.id,
    expectedHost: mainHost, authorizedBy: 'qualification-publisher' }, bindings, next: expected,
    readback: async () => [{ vantage: 'a', main: 'unavailable', fallback: 'readable' }], sendsHeld }));
  assert.equal(bindings.find(mainHost), undefined);
  console.log(JSON.stringify({
    candidate, commands: ['npm run check', 'npm run rehearse:observe'], passedTests: Number(/^# pass (\d+)$/mu.exec(suite)?.[1]),
    observation: rehearsal.rows, syntheticWorkloads: samples, timing, opening, rollbackVerified: true,
    pilotCostModel: monthlyPlanningCost({ pages: 1, probeTargets: 5, trafficSeries: 8, pageViews: 100_000, deliveryIntents: 1_100, archiveGb: 2 }),
  }, null, 2));
} finally {
  bulletin.close();
  runtime.delivery.close();
  runtime.stores.close();
  rmSync(dataDir, { recursive: true, force: true });
}
