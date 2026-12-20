import { enrollFixture } from '../scripts/enroll-fixture.ts';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { createConfig } from '../src/config.ts';
import { validateObservationV1, validatePublicStatusV1 } from '../src/domain/contracts.ts';
import { MINUTE_MS, parseUtc } from '../src/domain/time.ts';
import { LearnStackExporter, syntheticLearnStack, type LearnStackTerminal } from '../src/integrations/learnstack.ts';
import { syntheticRelavium } from '../src/integrations/relavium.ts';
import { randomToken, totpCode } from '../src/lib/crypto.ts';
import { createRuntime } from '../src/runtime.ts';
import { PublishedBindings } from '../src/services/bindings.ts';
import { compareSyntheticFirstPeriod } from '../src/services/first-period.ts';
import { LocalRunner } from '../src/services/local-runner.ts';
import { monthlyPlanningCost } from '../src/services/release.ts';
import type { Binding } from '../src/services/registry.ts';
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
    assert.ok(exporter.admitJoin(input));
    assert.ok(exporter.observe(input));
    assert.equal(exporter.observe({ ...input, observedAt: START + 9_000 }), false);
  }
  const late = { operation: 'fixture-room-late', contributor: 'fixture-school-1', journey: 'join', region: 'a', startedAt: START } as const;
  assert.ok(exporter.admitJoin(late));
  assert.equal(exporter.observe({ ...late, observedAt: START + 29_000, result: 'timeout' }), false);
  assert.ok(exporter.observe({ ...late, observedAt: START + 31_000, result: 'confirmed' }));
  const cancelled = { ...late, operation: 'fixture-room-cancelled' };
  assert.ok(exporter.admitJoin(cancelled));
  assert.ok(exporter.observe({ ...cancelled, observedAt: START + 4_000, result: 'cancel' }));
  const missing = { ...late, operation: 'fixture-room-missed', startedAt: START + 29_000 };
  assert.ok(exporter.admitJoin(missing));
  assert.equal(exporter.observe({ ...missing, journey: 'join-a', result: 'completed', observedAt: now } as unknown as LearnStackTerminal), false);
  for (let index = 0; index < 20; index += 1) {
    assert.ok(exporter.observe({ operation: `fixture-playback-${index}`, contributor: `fixture-school-${index % 4}`,
      journey: 'playback', startedAt: START, observedAt: now, result: 'completed' }));
    const dominant = { operation: `fixture-dominant-${index}`, contributor: `fixture-school-${index < 11 ? 0 : index % 4 + 1}`,
      journey: 'join', region: 'b', startedAt: START + 21_000, observedAt: now, result: 'confirmed' } as const;
    assert.ok(exporter.admitJoin(dominant));
    assert.ok(exporter.observe(dominant));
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
  assert.equal(event.counts.timeout, 2);
  assert.equal(event.counts.cancel, 1);
  assert.doesNotMatch(JSON.stringify(sent), /fixture-school|fixture-room|fixture-playback|fixture-dominant/u);
  assert.deepEqual(exporter.diagnostics, { qualifiedBuckets: 1, withheldBuckets: 5 });
  now += MINUTE_MS;
  assert.equal(exporter.observe({ ...missing, observedAt: START + 70_000, result: 'confirmed' }), false);
  exporter.close(START + MINUTE_MS, false);
  assert.equal(exporter.buffer.size, 0);
});

test('education traffic separates a late confirmation and prior collector loss from join timeouts across minutes', async () => {
  for (const firstMinute of ['complete', 'incomplete', 'skipped'] as const) {
    let sourceNow = START;
    const source = new LearnStackExporter({ envId: 'learnstack-review' }, () => sourceNow);
    sourceNow += 40_000;
    const joining = { operation: 'cross-minute-join', contributor: 'fixture-school-0', startedAt: sourceNow, region: 'a' } as const;
    assert.ok(source.admitJoin(joining));
    sourceNow = START + MINUTE_MS;
    if (firstMinute !== 'skipped') source.close(START, firstMinute === 'complete');
    sourceNow += 10_000;
    if (firstMinute === 'complete') assert.ok(source.observe({ ...joining, journey: 'join', result: 'confirmed', observedAt: START + 55_000 }));
    for (const region of ['a', 'b'] as const) {
      for (let index = 0; index < 20; index += 1) {
        const sample = { operation: `join-${region}-${index}`, contributor: `fixture-school-${index % 5}`, region,
          startedAt: START + MINUTE_MS, observedAt: sourceNow, journey: 'join', result: 'confirmed' } as const;
        assert.ok(source.admitJoin(sample));
        assert.ok(source.observe(sample));
      }
    }
    sourceNow = START + 2 * MINUTE_MS;
    source.close(START + MINUTE_MS, true);
    const results: { series: string; counts: { ok: number; timeout: number } }[] = [];
    await source.buffer.drain(async ({ body, idempotencyKey }) => {
      results.push(body as (typeof results)[number]);
      return { status: 202, receipt: { state: 'stored', id: idempotencyKey } };
    });
    assert.deepEqual(results.map(({ series }) => series), firstMinute === 'complete' ? ['join-a', 'join-b'] : ['join-b']);
    assert.ok(results.every(({ counts }) => counts.ok === 20 && counts.timeout === 0));
    sourceNow += 31 * MINUTE_MS;
    assert.equal(source.admitJoin({ ...joining, operation: 'expired-admission', startedAt: START + 3 * MINUTE_MS }), false);
    assert.ok(source.admitJoin({ ...joining, operation: 'fresh-admission', startedAt: sourceNow }));
  }
});

test('LearnStack partial loss, private cohort gap and revoked exporter use unchanged M1 and tenant controls', async (t) => {
  let now = START - MINUTE_MS;
  const dataDir = mkdtempSync(path.join(tmpdir(), 'uptimefinch-learnstack-'));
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
      const a = { ...sample, contributor: index === 6 ? 'fixture-school-0' : sample.contributor,
        operation: `join-a-${index}-${item}`, journey: 'join', region: 'a', result: lostA ? 'service' : 'confirmed' } as const;
      const b = { ...sample, operation: `join-b-${index}-${item}`, journey: 'join', region: 'b', result: 'confirmed' } as const;
      assert.ok(exportTraffic.admitJoin(a));
      assert.ok(exportTraffic.admitJoin(b));
      assert.ok(exportTraffic.observe(a));
      assert.ok(exportTraffic.observe(b));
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

  const [admin, alternate] = await runtime.staff.bootstrap(setup.scope.orgId, [
    { email: 'school-owner@example.test', displayName: 'Education owner' },
    { email: 'school-alternate@example.test', displayName: 'Education alternate' },
  ]);
  assert.ok(admin && alternate);
  async function login(account: typeof admin) {
    assert.ok(account);
    const challenge = await runtime.staff.beginLogin(account.email, account.password);
    return runtime.staff.finishLogin(challenge.challenge, challenge.csrf, totpCode(account.totpSecret, now - ('enrolled' in account ? 0 : 30_000)));
  }
  const owner = await login(admin);
  const reviewer = await login(alternate);
  runtime.staff.reverify(owner.session, totpCode(admin.totpSecret, now));
  runtime.staff.reverify(reviewer.session, totpCode(alternate.totpSecret, now));
  const publisher = await enrollFixture(runtime.staff, await runtime.staff.invite(owner.session, setup.scope.orgId, 'education-publisher@example.test', 'Education publisher'));
  const expires = Math.floor(now / 1_000) * 1_000 + 15 * MINUTE_MS;
  const grant = runtime.controls.roleGrantChange(publisher.id, 'communications_owner', setup.scope, expires);
  const approved = runtime.controls.request(owner.session, grant);
  runtime.controls.approve(reviewer.session, approved, grant);
  runtime.controls.grant(owner.session, approved, publisher.id, 'communications_owner', setup.scope, expires);
  const sender = await login(publisher);
  function enroll(binding: Binding, address: string, keys: string[]) {
    runtime.consent.enroll(binding, address, { pageWide: keys.length === 0, keys, incidents: true, maintenance: false, lang: 'en' }, 'fixture-local');
    const output = readdirSync(config.mailDir).map((name) => JSON.parse(readFileSync(path.join(config.mailDir, name), 'utf8')) as {
      to: string; verificationUrl: string;
    }).find((message) => message.to === address);
    assert.ok(output);
    assert.ok(runtime.consent.confirm(new URL(output.verificationUrl).searchParams.get('proof')!));
  }
  const education = bindings.find('learnstack-review.localhost')!;
  enroll(education, 'join-a-listener@example.test', ['join-a']);
  enroll(education, 'join-b-listener@example.test', ['join-b']);
  enroll(bindings.find('relavium-review.localhost')!, 'other-product-listener@example.test', []);
  const change = runtime.delivery.authorityChange(setup.scope);
  const send = runtime.controls.request(owner.session, change);
  runtime.controls.approve(reviewer.session, send, change);
  runtime.delivery.enable(owner.session, setup.scope, send);
  runtime.editorial.submit({ session: sender.session, envId: setup.scope.envId, pageId: setup.scope.pageId, expected: 0, intent: 'education-notice',
    body: { schema: '1.0', action: 'publish', report: 'joining-impact', keys: ['join-a'], stage: 'investigating', lang: 'en',
      text: 'Joining live lessons in Region A is disrupted.', notify: true, reason: 'confirmed-impact', next: '2026-12-01T09:30:00Z' } });
  runtime.projector.publish(setup.scope);
  assert.equal(runtime.delivery.plan(setup.scope.envId), 1);
  const recipients: string[] = [];
  assert.equal(runtime.delivery.dispatch(setup.scope.envId, (message) => {
    recipients.push(message.to);
    return { state: 'submitted', receipt: runtime.mail.put(message) };
  }), 1);
  assert.deepEqual(recipients, ['join-a-listener@example.test']);
  assert.equal(runtime.delivery.plan(other.scope.envId), 0);
  assert.equal(runtime.delivery.dispatch(other.scope.envId), 0);
  t.diagnostic(JSON.stringify({ joinA: displays, joinB: 'operational', localNoticeRecipients: recipients.length, review }));
});
