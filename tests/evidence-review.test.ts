import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { createConfig } from '../src/config.ts';
import { validateObservationV1 } from '../src/domain/contracts.ts';
import { canonicalizeHostname, hostnameFromHostHeader } from '../src/domain/domains.ts';
import { DAY_MS, MINUTE_MS, formatUtc, parseUtc } from '../src/domain/time.ts';
import { ExportBuffer } from '../src/integrations/export-buffer.ts';
import { LearnStackExporter } from '../src/integrations/learnstack.ts';
import { loadOnboardingManifest, preparePrivateEvidence, provisionOnboardingPage, seedOnboardingFixture } from '../src/integrations/onboarding.ts';
import { RELAVIUM_REVISED_MAP, RelaviumExporter, syntheticRelavium } from '../src/integrations/relavium.ts';
import { randomToken } from '../src/lib/crypto.ts';
import { createRuntime } from '../src/runtime.ts';
import { PublishedBindings } from '../src/services/bindings.ts';
import { LocalRunner } from '../src/services/local-runner.ts';
import { createIngestApp } from '../src/web/ingest.ts';
import { createPublicApp } from '../src/web/public.ts';

const start = parseUtc('2026-12-01T10:00:00Z');
const manifest = loadOnboardingManifest(new URL('../fixtures/onboarding/relavium.json', import.meta.url));

function fixture(t: TestContext, clock: () => number) {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'uptimefinch-evidence-'));
  const config = createConfig({ dataDir, clock, secret: randomToken() });
  const runtime = createRuntime(config);
  t.after(() => {
    runtime.delivery.close();
    runtime.stores.close();
    rmSync(dataDir, { recursive: true, force: true });
  });
  return { ...runtime, config };
}

async function traffic(buffer: ExportBuffer) {
  const rows: Extract<ReturnType<typeof validateObservationV1>, { kind: 'traffic' }>[] = [];
  await buffer.drain(async ({ body, idempotencyKey }) => {
    const observation = validateObservationV1(body);
    if (observation.kind === 'traffic') rows.push(observation);
    return { status: 202, receipt: { id: idempotencyKey, state: 'stored' } };
  });
  return rows;
}

test('LearnStack preserves an open terminal when its proposed correction targets a closed minute', async () => {
  let now = start;
  const source = new LearnStackExporter({ envId: 'classroom' }, () => now);
  now += 45_000;
  const joining = { operation: 'crossing', region: 'a', contributor: 'fixture-school-0', startedAt: now } as const;
  assert.ok(source.admitJoin(joining));
  now = start + 65_000;
  source.close(start, true);
  const original = { ...joining, journey: 'join', observedAt: now, result: 'confirmed' } as const;
  assert.ok(source.observe(original));
  assert.equal(source.observe({ ...original, observedAt: start + 55_000 }), false);
  for (let i = 0; i < 20; i++) {
    const sample = { ...original, operation: `join-${i}`, startedAt: start + MINUTE_MS, contributor: `fixture-school-${i % 5}` };
    assert.ok(source.admitJoin(sample));
    assert.ok(source.observe(sample));
  }
  now = start + 2 * MINUTE_MS;
  source.close(start + MINUTE_MS, true);
  const rows = await traffic(source.buffer);
  assert.equal(rows.length, 1);
  assert.equal(rows[0]?.counts.ok, 21);
  assert.equal(rows[0]?.complete, true);
});

test('LearnStack allows exactly half the cohort from one contributor and withholds an over-capacity minute', async () => {
  let now = start;
  const source = new LearnStackExporter({ envId: 'classroom' }, () => now);
  for (const count of [20, 30_001]) {
    const slot = now;
    for (let i = 0; i < count; i++) {
      const sample = { operation: `play-${count}-${i}`, contributor: `fixture-school-${i < count / 2 ? 0 : 1 + i % 4}`,
        startedAt: slot, observedAt: slot, journey: 'playback', result: 'completed' } as const;
      assert.equal(source.observe(sample), count === 20 || i < 29_980);
    }
    now += MINUTE_MS;
    source.close(slot, true);
    const rows = await traffic(source.buffer);
    assert.equal(rows.length, count === 20 ? 1 : 0);
  }
});

test('Relavium rejects pre-collector changes, resolves simultaneous cancellations and removes withdrawn series', async () => {
  let now = start + 1;
  const exporter = new RelaviumExporter({ envId: 'shop' }, () => now, 1_800, RELAVIUM_REVISED_MAP);
  now += MINUTE_MS;
  const attempt = { operation: 'stream', route: 'fixture-route-a', attempt: 'sample', result: 'ok', terminalAt: now } as const;
  assert.equal(exporter.observe({ ...attempt, terminalAt: start + 2 }), false);
  assert.equal(exporter.observe({ ...attempt, route: 'fixture-route-b' }), false);
  assert.ok(exporter.observe(attempt));
  assert.equal(exporter.observe({ ...attempt, terminalAt: start + 10 }), false);
  assert.ok(exporter.observe({ ...attempt, result: 'cancel' }));
  assert.equal(exporter.observe(attempt), false);
  now += MINUTE_MS;
  exporter.close(start + MINUTE_MS, true);
  const rows = await traffic(exporter.buffer);
  assert.ok(rows.every((entry) => entry.map === RELAVIUM_REVISED_MAP && entry.series !== 'family-b-stream'));
  const row = rows.find((entry) => entry.series === 'family-a-stream');
  assert.equal(row?.counts.cancel, 1);
  assert.equal(row?.counts.ok, 0);
});

test('local invalid samples leave the slot unused, and transport retry respects jitter and Retry-After', async () => {
  const runner = new LocalRunner({ producer: 'west', series: 'entry', region: 'a', map: 'local', release: 'release' });
  const sample = { result: 'pass', durationMs: 30, observedAt: start, selfTest: true, clockOffsetMs: 0 } as const;
  assert.equal(runner.sample(start, { ...sample, durationMs: -1 }), null);
  const event = runner.sample(start, sample)!;
  assert.ok(event);
  assert.equal(runner.sample(start, sample), null);
  let now = start;
  const buffer = new ExportBuffer(() => now, 10, () => 1);
  buffer.offer(event);
  assert.equal(await buffer.drain(async () => { throw new Error('offline'); }), 1);
  now += 2_399;
  assert.equal(await buffer.drain(async () => ({ status: 503 })), 0);
  now += 1;
  assert.equal(await buffer.drain(async () => ({ status: 429, retryAfterMs: 9_000 })), 1);
  now += 8_999;
  assert.equal(await buffer.drain(async () => ({ status: 503 })), 0);
  now += 1;
  assert.equal(await buffer.drain(async () => ({ status: 422 })), 1);
  assert.equal(buffer.counters.retries, 2);
  assert.equal(buffer.counters.rejected, 1);
  assert.equal(buffer.size, 0);
});

test('onboarding retries with no orphan page after a minute boundary during seed', (t) => {
  let cross = false;
  let calls = 0;
  const f = fixture(t, () => cross && ++calls >= 3 ? start : start - MINUTE_MS);
  cross = true;
  assert.throws(() => seedOnboardingFixture(f.registry, f.intake, manifest, start), /future UTC/u);
  assert.equal(f.stores.registry.get('SELECT 1 FROM host_bindings'), undefined);
  assert.equal(f.stores.registry.get('SELECT 1 FROM environments'), undefined);
  cross = false;
  const seeded = seedOnboardingFixture(f.registry, f.intake, manifest, start);
  assert.equal(f.stores.environment(seeded.scope.envId).get<{ n: number }>('SELECT count(*) AS n FROM pages')?.n, 1);
});

test('private evidence refuses conflicting authority before committing a map and supports retry after resolution', (t) => {
  const f = fixture(t, () => start - MINUTE_MS);
  f.registry.addPlacementSlot('slot-one');
  const { scope } = provisionOnboardingPage(f.registry, 'request-one', manifest);
  const db = f.stores.environment(scope.envId);
  const credential = f.intake.credential(scope, { kind: 'runner', producer: 'outside-b', series: ['unrelated'] });
  const prepare = () => preparePrivateEvidence(f.registry, f.intake, f.audit, 'request-one', manifest);
  assert.throws(prepare, /producer authority/u);
  assert.equal(db.get('SELECT 1 FROM series_registrations'), undefined);
  assert.equal(db.get("SELECT 1 FROM audit_events WHERE action='setup.synthetic-evidence-map'"), undefined);
  assert.equal(f.stores.registry.get("SELECT 1 FROM api_credentials WHERE purpose='fixture'"), undefined);
  f.stores.registry.run('DELETE FROM api_credentials WHERE id=?', [credential]);
  const ready = prepare();
  assert.ok(ready.registrations.length > 0);
  assert.deepEqual(prepare().credentials, ready.credentials);
});

test('admission checks grant and writer before receipt replay, expires unseen evidence after exactly one day', async (t) => {
  let now = start - MINUTE_MS;
  const f = fixture(t, () => now);
  const setup = syntheticRelavium(f.registry, f.intake, start);
  const db = f.stores.environment(setup.scope.envId);
  const reg = setup.registrations.find((r) => r.series === 'gateway-readiness' && r.region === 'a')!;
  const manual = db.get<{ id: string }>("SELECT id FROM components WHERE kind='manual'")!;
  for (const edge of [{ componentId: manual.id, requiresId: reg.componentId }, { componentId: reg.componentId, requiresId: manual.id }]) {
    assert.throws(() => f.intake.setDependencies(setup.scope, start + MINUTE_MS, [edge]), { status: 422 });
  }
  const ingest = createIngestApp({ ...f.config, trustedProxy: true }, f.intake);
  const event = { schema: '1.0', id: 'one', producer: reg.producer, series: reg.series, map: reg.map, release: reg.release,
    start: formatUtc(start), observed: formatUtc(start), kind: 'probe', region: 'a', revision: 1, durationMs: 2, result: 'pass' };
  const next = { ...event, id: 'two', revision: 2, replaces: event.id };
  async function submit(body: typeof event, key = body.id, producer = reg.producer) {
    return ingest.request(`http://${f.config.serviceHost}/v1/observations`, {
      method: 'POST', body: JSON.stringify(body),
      headers: { 'content-type': 'application/json', 'x-real-ip': '192.0.2.10', 'x-uptimefinch-writer': producer,
        'idempotency-key': key, authorization: `Bearer ${await f.intake.token(setup.credentials.a)}` },
    }, { incoming: { socket: { remoteAddress: '127.0.0.1' } } });
  }
  now = start + DAY_MS;
  assert.equal((await submit(event, '')).status, 422);
  assert.equal((await submit(event, 'two')).status, 422);
  assert.equal((await submit(event, event.id, 'other')).status, 403);
  assert.equal((await submit(event)).status, 202);
  now += 1;
  assert.equal((await submit(event)).status, 200);
  assert.equal((await submit(event, event.id, 'other')).status, 403);
  for (const elapsed of [DAY_MS + 1, 25 * 60 * MINUTE_MS]) {
    now = start + elapsed;
    const res = await submit(next);
    assert.equal(res.status, 422);
    assert.equal((await res.json() as { error: string }).error, 'expired');
    assert.equal((await submit({ ...event, id: 'new' })).status, 422);
  }
  assert.equal(db.get<{ n: number }>('SELECT count(*) AS n FROM observation_receipts')?.n, 1);
});

test('a split gateway controls an idle route through exact expiry and late evidence queues revised history', async (t) => {
  let now = start - MINUTE_MS;
  const f = fixture(t, () => now);
  const setup = syntheticRelavium(f.registry, f.intake, start);
  const db = f.stores.environment(setup.scope.envId);
  const ingest = createIngestApp(f.config, f.intake);
  async function vote(region: 'a' | 'b', result: 'timeout' | 'pass', revision = 1) {
    const reg = setup.registrations.find((r) => r.series === 'gateway-readiness' && r.region === region)!;
    const id = `vote-${region}-${revision}`;
    const response = await ingest.request(`http://${f.config.serviceHost}/v1/observations`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': id,
        authorization: `Bearer ${await f.intake.token(setup.credentials[region])}` },
      body: JSON.stringify({ schema: '1.0', id, producer: reg.producer, series: reg.series, map: reg.map, release: reg.release,
        start: formatUtc(start), observed: formatUtc(start + 4_000), kind: 'probe', region, revision, durationMs: 2, result,
        ...(revision > 1 ? { replaces: `vote-${region}-1` } : {}) }),
    });
    assert.equal(response.status, 202);
  }
  now = start + 4_000;
  await vote('a', 'timeout');
  await vote('b', 'pass');
  now = start + 121_000;
  f.evaluator.run(setup.scope.envId);
  f.projector.publish(setup.scope);
  const bindings = new PublishedBindings(f.config.publicBindingsDir, f.config.clock);
  const reader = createPublicApp(f.config, bindings);
  const status = async () => (await (await reader.request('http://relavium-review.localhost/v1/status')).json()) as {
    expires: string; components: { key: string; state: string }[];
  };
  const before = await status();
  assert.equal(before.components.find((r) => r.key === 'family-a')?.state, 'degraded');
  assert.equal(before.expires, formatUtc(start + 244_000));
  assert.ok(f.snapshots.read(bindings.find('relavium-review.localhost')!, 'en').inheritedKeys.has('family-a'));
  await vote('a', 'pass', 2);
  const result = f.evaluator.run(setup.scope.envId);
  assert.equal(result.finalized, 0);
  assert.equal(result.revised, 1);
  assert.ok(db.get("SELECT 1 FROM projection_requests WHERE reason='revised-history' AND status='pending'"));
  f.projector.publish(setup.scope);
  assert.equal((await status()).components.find((r) => r.key === 'family-a')?.state, 'degraded');
  const revised = f.snapshots.read(bindings.find('relavium-review.localhost')!, 'en').history.windows;
  assert.equal(revised.find((r) => r.componentKey === 'gateway')?.state, 'operational');
  now = start + 244_000;
  assert.equal((await status()).components.find((r) => r.key === 'family-a')?.state, 'unknown');
});

test('host canonicalization accepts valid DNS boundaries and rejects ambiguous inputs', () => {
  const max = ['a'.repeat(63), 'b'.repeat(63), 'c'.repeat(63), 'd'.repeat(61)].join('.');
  assert.equal(canonicalizeHostname(max), max);
  assert.equal(canonicalizeHostname('BÜCHER.example.'), 'xn--bcher-kva.example');
  for (const host of ['a\u200b.example', '%61.example', 'example..com', '0.0.0.0', 'a.example:0', 'a.example:65536',
    'a.'.repeat(127) + 'com', '[::1]', 'a.example:abc', '127.1', 'a.example..']) {
    assert.equal(hostnameFromHostHeader(host), null);
  }
});
