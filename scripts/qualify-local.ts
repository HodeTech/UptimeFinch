import { enrollFixture } from './enroll-fixture.ts';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { setTimeout as wait } from 'node:timers/promises';
import { createConfig } from '../src/config.ts';
import { nearestRankPercentile } from '../src/domain/m1/index.ts';
import { formatUtc, MINUTE_MS, parseUtc } from '../src/domain/time.ts';
import { GatewayReadiness, relaviumReadinessApp, RelaviumExporter, syntheticRelavium } from '../src/integrations/relavium.ts';
import { randomToken, totpCode } from '../src/lib/crypto.ts';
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
assert.equal(run(['git','status','--porcelain']), '', 'Qualify a clean, committed candidate.');
const suite = run(['npm','run','check']);
const rehearsalText = run(['npm','run','rehearse:observe']);
const rehearsal = JSON.parse(rehearsalText.slice(rehearsalText.indexOf('{'))) as { rows: { state: string; publicNotices: number }[] };
const dataDir = mkdtempSync(path.join(tmpdir(), 'uptimefinch-local-qualification-'));
let now = parseUtc('2026-12-01T09:59:00Z');
const config = createConfig({ dataDir, clock: () => now, secret: randomToken() });
const runtime = createRuntime(config);
const bulletin = new BulletinPublisher(config.bulletinDir, config.clock);
try {
  const first = now + MINUTE_MS;
  const setup = syntheticRelavium(runtime.registry, runtime.intake, first);
  const bindings = new PublishedBindings(config.publicBindingsDir, config.clock);
  const reader = createPublicApp(config, bindings);
  const secondReader = createPublicApp(config, new PublishedBindings(config.publicBindingsDir, config.clock));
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
  const clients = {
    a: (host: string, route: string) => Promise.resolve(independent.read(host) ?? reader.request(`http://${host}${route}`)),
    b: (host: string, route: string) => Promise.resolve(new BulletinReader(path.join(config.bulletinDir, 'public'), config.clock).read(host)
      ?? secondReader.request(`http://${host}${route}`)),
  };
  const probe = () => outsideReadback({ mainHost, fallbackHost: fallback, page: 'status', clock: config.clock,
    binding: bindingIdentity(expected), ...clients });
  const sendsHeld = () => db.get<{ enabled: number }>('SELECT enabled FROM send_authority WHERE id=1')?.enabled === 0;

  const [owner, reviewer] = await runtime.staff.bootstrap(setup.scope.orgId, [
    { email: 'qualification-owner@example.test', displayName: 'Qualification owner' },
    { email: 'qualification-reviewer@example.test', displayName: 'Qualification reviewer' },
  ]);
  assert.ok(owner && reviewer);
  async function staffLogin(account: typeof owner) {
    assert.ok(account);
    const challenge = await runtime.staff.beginLogin(account.email, account.password);
    return runtime.staff.finishLogin(challenge.challenge, challenge.csrf, totpCode(account.totpSecret, config.clock() - ('enrolled' in account ? 0 : 30_000)));
  }
  const request = await staffLogin(owner);
  const review = await staffLogin(reviewer);
  runtime.staff.reverify(request.session, totpCode(owner.totpSecret, config.clock()));
  runtime.staff.reverify(review.session, totpCode(reviewer.totpSecret, config.clock()));
  const comms = await enrollFixture(runtime.staff, await runtime.staff.invite(request.session, setup.scope.orgId, 'qualification-publisher@example.test', 'Qualification publisher'));
  const until = now + 60 * MINUTE_MS;
  const grant = runtime.controls.roleGrantChange(comms.id, 'communications_owner', setup.scope, until);
  const approval = runtime.controls.request(request.session, grant);
  runtime.controls.approve(review.session, approval, grant);
  runtime.controls.grant(request.session, approval, comms.id, 'communications_owner', setup.scope, until);
  const loss = [{ at: formatUtc(now), event: 'Synthetic product reader and identity unavailable' }];
  const unavailableProduct = { read: () => new Response(null, { status: 503 }), authenticate: () => new Response(null, { status: 503 }) };
  assert.equal(unavailableProduct.read().status, 503);
  assert.equal(unavailableProduct.authenticate().status, 503);
  const publisherSession = await staffLogin(comms);
  runtime.editorial.submit({ session: publisherSession.session, envId: setup.scope.envId, pageId: setup.scope.pageId,
    expected: 0, intent: 'combined-loss-intent', body: { schema: '1.0', action: 'publish', stage: 'investigating',
      report: 'combined-loss', keys: ['sign-in'], lang: 'en', text: 'Review of the synthetic sign-in path is in progress.',
      reason: 'uncertain-impact', notify: false, next: formatUtc(now + 15 * MINUTE_MS) } });
  runtime.projector.publish(setup.scope);
  assert.match(await (await reader.request(`http://${mainHost}/`)).text(), /synthetic sign-in path/u);
  loss.push({ at: formatUtc(now), event: 'Separate local staff sign-in and scoped publication succeeded' });
  bindings.withdraw(mainHost);
  const failed = await probe();
  assert.ok(failed.every((item) => item.main === 'unavailable' && item.fallback === 'readable'));
  bulletin.publish({ hostname: fallback, publisher, token: bulletinToken, expected: 1,
    text: 'The primary synthetic status reader is unavailable. The next check is scheduled.', lang: 'en', nextCheck: now + MINUTE_MS });
  assert.match(await (await clients.b(fallback, '/')).text(), /primary synthetic status reader is unavailable/u);
  loss.push({ at: formatUtc(now), event: 'Withdrawn main reader, separately authenticated bulletin readable' });

  const readiness = new GatewayReadiness(config.clock);
  const productReader = relaviumReadinessApp(readiness);
  readiness.refresh(true);
  const productDuringLoss = await productReader.request('/health/ready');
  assert.equal(productDuringLoss.status, 200);
  assert.deepEqual(await productDuringLoss.json(), { ready: true });
  assert.equal(exporter.buffer.size, 0);
  const reverse = new RelaviumExporter(setup.scope, config.clock);
  const reverseSlot = first + 4 * MINUTE_MS;
  now = reverseSlot + 5_000;
  assert.ok(reverse.observe({ attempt: 'reverse-product-transaction', route: 'fixture-route-a', operation: 'stream',
    terminalAt: now, result: 'ok', firstMs: 300, finishMs: 900 }));
  now = reverseSlot + MINUTE_MS;
  reverse.close(reverseSlot, true);
  await reverse.buffer.drain(async () => ({ status: 503 }));
  assert.equal(reverse.buffer.size, 4);
  assert.equal(reverse.buffer.counters.retries, 4);
  readiness.refresh(true);
  assert.equal((await productReader.request('/health/ready')).status, 200);
  now += 15 * MINUTE_MS;
  assert.equal(await reverse.buffer.drain(async () => assert.fail('expired work must not be sent')), 0);
  assert.equal(reverse.buffer.counters.expired, 4);
  const reverseLoss = { modeledProductReadinessHttp: 200, locallyCollectedTransactions: 1, retryQueued: 4, expiredWithoutSend: 4 };
  for (const component of new Set(setup.registrations.map((item) => item.componentId))) {
    db.run('UPDATE component_display SET last_at=?,watermark=? WHERE component_id=?', [now, now, component]);
  }
  runtime.projector.publish(setup.scope);
  bindings.withdraw(mainHost);

  function record(test: string) {
    return suite.split('\n').some((line) => /^ok \d+ - /u.test(line) && line.replace(/^ok \d+ - /u, '') === test);
  }
  const scenarios = [
    { case: 'H1', passed: record('November gateway month arithmetic matches the worked examples'), source: 'M1 month, overlap and gap vectors' },
    { case: 'H2', passed: record('Relavium staged map shows family-only failure while gateway and catalog remain available'), source: 'Relavium terminal and family fixture' },
    { case: 'H3', passed: record('ingestion commits a durable receipt and refuses conflicting or revoked replays'), source: 'Workload contract, scope and revisions' },
    { case: 'H4', passed: samples.length === 3, source: '50, 150 and 300 synthetic terminal outcomes per bucket with durable intake receipts' },
    { case: 'H5', passed: loss.length === 3 && sendsHeld(), source: 'Modeled product and identity loss, independent staff publication, main withdrawal and separate bulletin' },
    { case: 'H6', passed: reverseLoss.expiredWithoutSend === 4, source: 'Fixture readiness and terminal collection during receiver loss, bounded retries and expiry' },
    { case: 'H7', passed: record('synthetic consent rotates confirmation, isolates page proof and honors intentional withdrawal') &&
        record('maintenance time boundaries and immutable history remain visible without a scheduler or script') &&
        record('independent cold reads bind duplicate aliases and stale no-script pages to the correct host'),
      source: 'EN/TR reader, consent, two-product isolation, projection and lifecycle fixtures' },
  ] as const;
  const candidate = localCandidate({ revision, fixture: 'local-qualification-one', map: 'review-map-one', method: 'M1', evidence: scenarios });
  const authority = { mode: 'local-synthetic' as const, candidateId: candidate.id, expectedHost: mainHost, authorizedBy: comms.id };
  const coldReader = createPublicApp(config, new PublishedBindings(config.publicBindingsDir, config.clock));
  const sessionToken = (await staffLogin(comms)).token;
  const opening = await rehearseOpening({ staff: runtime.staff, audit: runtime.audit, sessionToken, candidate, authority, bindings, next: expected, clock: config.clock, readback: {
    a: clients.a,
    b: async (host, route) => {
      if (host !== mainHost) return clients.b(host, route);
      return secondReader.request(`http://${host}${route}`);
    },
  }, sendsHeld });
  let network = 0;
  const read = async (app = reader) => {
    const start = performance.now();
    const response = await app.request(`http://${mainHost}/v1/status`, {}, {
      incoming: { socket: { remoteAddress: `192.0.2.${1 + (network++ % 100)}` } },
    });
    assert.equal(response.status, 200);
    const bytes = (await response.arrayBuffer()).byteLength;
    assert.ok(bytes > 0);
    return { ms: performance.now() - start, bytes };
  };
  const cold = await read(coldReader);
  const measured: number[] = [];
  const sustainedStart = performance.now();
  const interval = 1_000 / 120;
  let largestStartDelayMs = 0;
  for (let index = 0; index < 360; index += 1) {
    const scheduled = sustainedStart + index * interval;
    const delay = scheduled - performance.now();
    if (delay > 0) await wait(delay);
    largestStartDelayMs = Math.max(largestStartDelayMs, performance.now() - scheduled);
    measured.push((await read()).ms);
  }
  await wait(Math.max(0, sustainedStart + 3_000 - performance.now()));
  const measuredWindowMs = performance.now() - sustainedStart;
  const burstStart = performance.now();
  const burst = await Promise.all(Array.from({ length: 1_200 }, () => read()));
  const burstMs = performance.now() - burstStart;
  const timing = { surface: 'in-process reader, 100 synthetic client addresses, OS cache uncontrolled', firstReaderMs: cold.ms, responseBytes: cold.bytes,
    pacedRequests: measured.length, targetRequestsPerSecond: 120, measuredWindowMs, largestStartDelayMs,
    steadyP95Ms: nearestRankPercentile(measured, 95), burstRequests: burst.length, burstMs, rssBytes: process.memoryUsage().rss };
  bindings.withdraw(mainHost);
  const unavailable = () => Promise.resolve(new Response(null, { status: 503 }));
  await assert.rejects(rehearseOpening({ staff: runtime.staff, audit: runtime.audit, sessionToken, candidate, authority, bindings, next: expected, clock: config.clock,
    readback: { a: unavailable, b: clients.b }, sendsHeld }));
  assert.equal(bindings.find(mainHost), undefined);
  console.log(JSON.stringify({
    candidate, commands: ['npm run check', 'npm run rehearse:observe'], passedTests: Number(/^# pass (\d+)$/mu.exec(suite)?.[1]),
    observation: rehearsal.rows, syntheticWorkloads: samples, timing, loss, reverseLoss, opening, rollbackVerified: true,
    unverifiedCapacity: ['distributed five-minute 10× intake saturation and database contention', '20 concurrent regional starts',
      'matched Portal with gateway loss under load', 'externally observed cold-cache and burst behavior'],
    pilotCostModel: monthlyPlanningCost({ pages: 1, probeTargets: 5, trafficSeries: 8, pageViews: 100_000, deliveryIntents: 1_100, archiveGb: 2 }),
  }, null, 2));
} finally {
  bulletin.close();
  runtime.delivery.close();
  runtime.stores.close();
  rmSync(dataDir, { recursive: true, force: true });
}
