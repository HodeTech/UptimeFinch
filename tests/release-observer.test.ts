import { test } from 'node:test';
import assert from 'node:assert/strict';
import { backup } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { Store } from '../src/release/core.ts';
import {
  drainObservers,
  observerWork,
  validateRegions,
  type ObserverTransport,
} from '../src/release/monitoring/observer.ts';
import { slotEvents, validateIntake } from '../src/release/monitoring/intake.ts';
import { enqueueObservation, flushObservations } from '../src/release/monitoring/buffer.ts';
import { seedMonitor } from './support/monitors.ts';
import { intakeFixture, issue, probe, ready, startAt } from './release-intake-fixture.ts';

const good = { durationMs: 212, status: 200, body: '{"ready":true}' };
const control = (bearer: string) => ({ ...good, bearers: [bearer], selfTest: true, offset: 0 });
async function tick(store: Store, region: 'a' | 'b' = 'a') {
  await observerWork(store, region);
  await drainObservers(store);
  await observerWork(store, region);
}

test('two isolated workers, duplicate ticks and a missing region produce distinct evidence', async (t) => {
  const { store, settings, scope, west, east, advance, count } = await intakeFixture(t);
  assert.equal(await observerWork(store, 'a'), 'idle');
  settings.regions = { a: control(west.bearer), b: { ...control(east.bearer), status: 302 } };
  validateRegions(settings);
  assert.throws(() => validateRegions({ ...settings, regions: { a: control(east.bearer) } }));
  advance(10000);
  await Promise.all([tick(store, 'a'), tick(store, 'a'), tick(store, 'b')]);
  assert.equal(count('observer_run'), 2);
  const evidence = slotEvents(store, scope.page, scope.binding, startAt);
  assert.deepEqual(
    evidence.map((e) => e.kind === 'probe' && [e.region, e.result, e.observedAt]),
    [
      ['a', 'pass', startAt + 10000],
      ['b', 'response', startAt + 10000],
    ]
  );
  assert.equal(count('observation_queue'), 0);
  delete settings.regions.b;
  advance(60000);
  await Promise.all([tick(store, 'a'), tick(store, 'b')]);
  assert.equal(slotEvents(store, scope.page, scope.binding, startAt + 60000).length, 1);
  validateIntake(store.db.raw);
});

test('missing reasons never turn into target failures or catch-up requests', async (t) => {
  const { store, settings, scope, west, advance, count } = await intakeFixture(t);
  let calls = 0;
  const adapter: ObserverTransport = {
    ...control(west.bearer),
    offset: 5001,
    probe: async () => {
      calls++;
      return good;
    },
  };
  settings.observer = { a: adapter };
  await tick(store);
  adapter.offset = 0;
  adapter.selfTest = false;
  advance(60000);
  await tick(store);
  adapter.selfTest = true;
  advance(70001);
  await tick(store);
  advance(49999);
  west.grant.revoked = store.now;
  await tick(store);
  assert.equal(calls, 0);
  assert.equal(count('observation'), 2);
  assert.deepEqual(
    store.db.all<{ reason: string }>('SELECT reason FROM observer_run ORDER BY slot').map((r) => r.reason),
    ['clock', 'self-test', 'missed', 'authority']
  );
  assert.equal(slotEvents(store, scope.page, scope.binding, startAt + 120000).length, 0);
  assert.ok(!store.db.get("SELECT 1 FROM observer_run WHERE started IS NOT NULL OR result NOT IN ('runner')"));
});

test('changed target during a probe stops admission, response limits and lost workers fail closed', async (t) => {
  const { store, settings, scope, west, advance, count } = await intakeFixture(t);
  const adapter: ObserverTransport = {
    ...control(west.bearer),
    probe: async (url) => {
      assert.equal(url, ready.url);
      settings.targets[0]!.marker = 'drift';
      return good;
    },
  };
  settings.observer = { a: adapter };
  await tick(store);
  assert.equal(count('observation'), 0);
  settings.targets[0]!.marker = 'ready';
  for (const [i, response] of [
    { ...good, body: good.body + ' '.repeat(1024) },
    { ...good, durationMs: 8001 },
    { ...good, body: '{"ready":true,"extra":1}' },
  ].entries()) {
    advance(60000);
    adapter.probe = async () => response;
    await tick(store);
    const item = slotEvents(store, scope.page, scope.binding, store.now)[0];
    assert.equal(item?.kind === 'probe' && item.result, i === 1 ? 'timeout' : 'response');
  }
  advance(60000);
  adapter.probe = async () => {
    throw new Error('lost');
  };
  await tick(store);
  assert.equal(
    store.db.get<{ reason: string }>('SELECT reason FROM observer_run WHERE slot=?', [store.now])?.reason,
    'transport'
  );
});

test('interleaved platform scheduling continues while slow requests occupy seats', async (t) => {
  const { store, settings, west, scope, user, advance, count } = await intakeFixture(t);
  const other = seedMonitor(store, user.principal, {
    domain: 'example.org',
    page: 'other',
    plan: 'scale',
    services: Array.from({ length: 25 }, (_, i) => 'Component ' + i),
  });
  const secondary = issue(other.page, other.binding);
  secondary.grant.series = [];
  for (const [i, key] of other.keys.entries()) {
    const series = 'other-' + i;
    secondary.grant.series.push(series);
    other.register(
      { ...ready, series, targetRevision: series, url: 'https://other.example.org/health/ready' },
      { key }
    );
  }
  settings.grants.push(secondary.grant);
  let finish!: () => void;
  const slow = new Promise<void>((resolve) => {
    finish = resolve;
  });
  let called = 0;
  settings.observer = {
    a: {
      ...control(west.bearer),
      bearers: [west.bearer, secondary.bearer],
      probe: async (url) => {
        called++;
        if (url !== ready.url) await slow;
        return good;
      },
    },
  };
  await observerWork(store, 'a');
  assert.equal(called, 8);
  assert.ok(store.db.get('SELECT 1 FROM observer_run WHERE page=?', [scope.page]));
  for (let i = 0; i < 3; i++) {
    advance(1000);
    await observerWork(store, 'a');
  }
  assert.equal(called, 26);
  assert.equal(count('observation'), 1);
  finish();
  await drainObservers(store);
  for (let i = 0; i < 4; i++) await observerWork(store, 'a');
  assert.equal(count('observation'), 26);
  const explanation = store.db.all<{ detail: string }>(
    `EXPLAIN QUERY PLAN UPDATE observer_run SET reason='interrupted'
  WHERE region=? AND started<? AND result IS NULL AND reason IS NULL`,
    ['a', store.now]
  );
  assert.match(JSON.stringify(explanation), /interrupted_run/u);
});

test('a restarted writer never probes a claimed start again and drains a pending response', async (t) => {
  const { store, settings, west, east, advance } = await intakeFixture(t);
  let finish!: () => void;
  const slow = new Promise<void>((resolve) => {
    finish = resolve;
  });
  let calls = 0;
  settings.observer = {
    a: {
      ...control(west.bearer),
      probe: async () => {
        calls++;
        await slow;
        return good;
      },
    },
    b: {
      ...control(east.bearer),
      probe: async () => {
        calls++;
        return good;
      },
    },
  };
  const dir = mkdtempSync(join(tmpdir(), 'uf-observer-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  await observerWork(store, 'b');
  await drainObservers(store);
  await observerWork(store, 'a');
  const path = join(dir, 'before.sqlite');
  await backup(store.db.raw, path);
  finish();
  await drainObservers(store);
  const restored = new Store(path, store.config, store.clock);
  t.after(() => restored.db.close());
  advance(8001);
  await tick(restored, 'a');
  await tick(restored, 'b');
  assert.equal(calls, 2);
  assert.ok(restored.db.get("SELECT 1 FROM observer_run WHERE region='a' AND reason='interrupted'"));
  assert.ok(restored.db.get("SELECT 1 FROM observation WHERE region='b'"));
  assert.ok(!restored.db.get("SELECT 1 FROM observation WHERE region='a'"));
});

test('buffer orders predecessors, retries identical payloads after delay and honors receipt identity', async (t) => {
  const { store, scope, advance, count } = await intakeFixture(t);
  const queue = (body: unknown) => enqueueObservation(store, scope.page, scope.binding, body);
  const replacement = { ...probe, id: 'next', revision: 2, replaces: probe.id };
  assert.ok(queue(replacement));
  const calls: string[] = [];
  const flush = () =>
    flushObservations(
      store,
      scope.page,
      scope.binding,
      'a',
      async ({ idempotencyKey, body }) => {
        calls.push(idempotencyKey);
        assert.deepEqual(body, idempotencyKey === probe.id ? probe : replacement);
        if (calls.length === 1) return { status: 409, receipt: { error: 'predecessor' } };
        if (calls.length === 2) throw new Error('lost transport');
        if (calls.length === 3) return { status: 429, retryAfterMs: 11000 };
        if (calls.length === 4) return { status: 202, receipt: { id: 'other', state: 'stored' } };
        return { status: 200, receipt: { id: idempotencyKey, state: 'duplicate' } };
      },
      8,
      () => 0
    );
  assert.equal(await flush(), 1);
  assert.ok(queue(probe));
  assert.ok(queue(probe));
  assert.ok(!queue({ ...probe, result: 'runner' }));
  assert.equal(await flush(), 1);
  advance(2000);
  assert.equal(await flush(), 1);
  advance(10999);
  assert.equal(await flush(), 0);
  advance(1);
  assert.equal(await flush(), 1);
  advance(15000);
  assert.equal(await flush(), 2);
  assert.deepEqual(calls, ['next', probe.id, probe.id, probe.id, probe.id, 'next']);
  assert.equal(count('observation_queue'), 0);
});

test('bounded buffer evicts and expires at fifteen minutes without touching another scope', async (t) => {
  const { store, scope, user, advance, count } = await intakeFixture(t);
  const other = seedMonitor(store, user.principal, { domain: 'example.org', page: 'other' });
  const queue = (id: string) => enqueueObservation(store, scope.page, scope.binding, { ...probe, id });
  for (let i = 0; i < 1801; i++) assert.ok(queue('entry-' + i));
  assert.equal(count('observation_queue'), 1800);
  assert.ok(!store.db.get("SELECT 1 FROM observation_queue WHERE event='entry-0'"));
  assert.ok(store.db.get("SELECT 1 FROM events WHERE action='observation_overflow'"));
  assert.ok(enqueueObservation(store, other.page, other.binding, probe));
  validateIntake(store.db.raw);
  assert.equal(await flushObservations(store, other.page, other.binding, 'a', async () => ({ status: 403 })), 1);
  advance(900000);
  assert.equal(
    await flushObservations(store, scope.page, scope.binding, 'a', async () => {
      throw new Error('never');
    }),
    0
  );
  assert.equal(count('observation_queue'), 0);
  assert.ok(store.db.get("SELECT 1 FROM events WHERE action='observation_expired'"));
});
test('a pending same-series handover cannot burn the only start for a replacement', async (t) => {
  const { store, settings, scope, west, advance, count } = await intakeFixture(t);
  settings.observer = { a: { ...control(west.bearer), probe: async () => good } };
  const from = startAt + 60000;
  store.db.run(
    `INSERT INTO source_draft(id,page,binding,key,version,candidate,stamp,marker,owner,submittedBy,submitted,effective,state)
 SELECT 'job',id,?,?,1,'{}','stamp','ready','owner',owner,?,?,'approved' FROM pages WHERE id=?`,
    [scope.binding, scope.keys[0]!, startAt, from, scope.page]
  );
  advance(60000);
  await tick(store);
  assert.equal(count('observer_run'), 0);
  store.db.run("UPDATE source_draft SET state='active'");
  scope.register({ ...ready, targetRevision: 'other' }, { from, map: 'next' });
  await tick(store);
  assert.equal(count('observation'), 1);
  store.db.run('UPDATE source_registration SET suspended=1');
  advance(60000);
  await tick(store);
  assert.equal(count('observer_run'), 1);
});
