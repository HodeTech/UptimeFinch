import { test } from 'node:test';
import assert from 'node:assert/strict';
import { backup } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { formatUtc } from '../src/domain/time.ts';
import { emptyTrafficCounts } from '../src/domain/m1/index.ts';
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
        if (calls.length === 1) {
          // The predecessor arrives during the in-flight request.
          assert.ok(queue(probe));
          return { status: 409, receipt: { error: 'predecessor' } };
        }
        if (calls.length === 2) throw new Error('lost transport');
        if (calls.length === 3) return { status: 429, retryAfterMs: 11000 };
        if (calls.length === 4) return { status: 202, receipt: { id: 'other', state: 'stored' } };
        return { status: 200, receipt: { id: idempotencyKey, state: 'duplicate' } };
      },
      8,
      () => 0
    );
  assert.equal(await flush(), 2);
  assert.ok(queue(probe));
  assert.ok(queue(probe));
  assert.ok(!queue({ ...probe, result: 'runner' }));
  assert.equal(await flush(), 0);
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

test('a probe survives an overlapping rotation in flight but cannot cross a grant gap', async (t) => {
  for (const gap of [false, true]) {
    const { store, settings, west, advance, scope, count } = await intakeFixture(t);
    west.grant.expires = startAt + 5000;
    const next = issue(scope.page, scope.binding, 'west', probe.series, startAt + (gap ? 5001 : 4000));
    settings.grants.unshift(next.grant);
    settings.observer = {
      a: {
        ...control(west.bearer),
        bearers: [west.bearer, next.bearer],
        probe: async () => {
          advance(6000);
          return good;
        },
      },
    };
    await tick(store);
    assert.equal(count('observation'), gap ? 0 : 1);
    assert.equal(count('observation_queue'), 0);
    assert.equal(
      store.db.get<{ reason: string | null }>('SELECT reason FROM observer_run')?.reason,
      gap ? 'authority' : null
    );
    validateIntake(store.db.raw);
  }
});

test('a 401 during upload reauthorizes once on the overlapping credential and stores exactly once', async (t) => {
  const { store, settings, west, scope, count, advance } = await intakeFixture(t);
  west.grant.expires = startAt + 5000;
  const next = issue(scope.page, scope.binding, 'west', probe.series, startAt + 4000);
  settings.grants.push(next.grant);
  settings.observer = { a: { ...control(west.bearer), bearers: [west.bearer, next.bearer], probe: async () => good } };
  await observerWork(store, 'a');
  await drainObservers(store);
  assert.equal(count('observation_queue'), 1);
  const pending = observerWork(store, 'a');
  advance(5000);
  await pending;
  assert.ok(
    store.db.get("SELECT 1 FROM events WHERE action='observation_denied' AND json_extract(entity,'$[2]')='auth'")
  );
  assert.equal(count('observation'), 1);
  assert.equal(count('observation_queue'), 0);
});

test('a temporarily unavailable regional bearer retains the queued result until retry or expiry', async (t) => {
  const { store, settings, west, count, advance } = await intakeFixture(t);
  const transport = { ...control(west.bearer), probe: async () => good };
  settings.observer = { a: transport };
  await observerWork(store, 'a');
  await drainObservers(store);
  transport.bearers = [];
  await observerWork(store, 'a');
  assert.equal(count('observation_queue'), 1);
  assert.equal(count('observation'), 0);
  advance(2400);
  transport.bearers = [west.bearer];
  await observerWork(store, 'a');
  assert.equal(count('observation_queue'), 0);
  assert.equal(count('observation'), 1);
});

test('a live timeout owns its claim even when a scheduler tick sees an overdue start', async (t) => {
  const { store, settings, west, advance } = await intakeFixture(t);
  let finish!: () => void;
  const delayed = new Promise<void>((resolve) => {
    finish = resolve;
  });
  settings.observer = {
    a: {
      ...control(west.bearer),
      probe: async () => {
        await delayed;
        return { ...good, durationMs: 8001 };
      },
    },
  };
  await observerWork(store, 'a');
  advance(8001);
  await observerWork(store, 'a');
  finish();
  await drainObservers(store);
  await observerWork(store, 'a');
  assert.ok(store.db.get("SELECT 1 FROM observer_run WHERE result='timeout' AND duration=8000 AND reason IS NULL"));
  assert.ok(store.db.get("SELECT 1 FROM observation WHERE json_extract(body,'$.result')='timeout'"));
  validateIntake(store.db.raw);
});

test('dispatch records time after the durable claim and declines a claim committed outside its start window', async (t) => {
  const { store, settings, west, scope, advance, count } = await intakeFixture(t);
  let cost = 1000;
  store.db.raw.function('claim_time', () => {
    advance(cost);
    return 1;
  });
  store.db.run('CREATE TEMP TRIGGER advance_on_claim AFTER INSERT ON observer_run BEGIN SELECT claim_time(); END');
  settings.observer = { a: { ...control(west.bearer), probe: async () => good } };
  await tick(store);
  assert.equal(slotEvents(store, scope.page, scope.binding, startAt)[0]?.observedAt, startAt + 1000);
  assert.equal(store.db.get<{ started: number }>('SELECT started FROM observer_run')?.started, startAt + 1000);
  advance(59000);
  cost = 10001;
  await tick(store);
  assert.ok(store.db.get("SELECT 1 FROM observer_run WHERE reason='missed' AND started IS NULL"));
  assert.equal(count('observation'), 1);
  advance(49999);
  store.db.run('UPDATE platforms SET until=?', [store.now]);
  await tick(store);
  assert.equal(count('observer_run'), 2);
  validateIntake(store.db.raw);
});

test('a hold raised during the durable claim prevents dispatch and evidence delivery', async (t) => {
  const { store, settings, west, count } = await intakeFixture(t);
  const probe = t.mock.fn(async () => good);
  settings.observer = { a: { ...control(west.bearer), probe } };
  store.db.raw.function('hold_dispatch', () => {
    store.onHold = () => true;
    return 1;
  });
  store.db.run('CREATE TEMP TRIGGER hold_after_claim AFTER INSERT ON observer_run BEGIN SELECT hold_dispatch(); END');
  await tick(store);
  assert.equal(probe.mock.callCount(), 0);
  assert.ok(store.db.get("SELECT 1 FROM observer_run WHERE started IS NULL AND reason='authority'"));
  assert.equal(count('observation_queue'), 0);
  assert.equal(count('observation'), 0);
  validateIntake(store.db.raw);
});

test('an orphan replacement is rejected without retrying an unavailable predecessor', async (t) => {
  const { store, scope, count } = await intakeFixture(t);
  assert.ok(
    enqueueObservation(store, scope.page, scope.binding, { ...probe, id: 'new', revision: 2, replaces: probe.id })
  );
  for (const expected of [1, 0])
    assert.equal(
      await flushObservations(store, scope.page, scope.binding, 'a', async () => ({
        status: 409,
        receipt: { error: 'predecessor' },
      })),
      expected
    );
  assert.equal(count('observation_queue'), 0);
  assert.ok(store.db.get("SELECT 1 FROM events WHERE action='observation_rejected'"));
});

test('four blocked predecessor chains cannot starve another scope or consume other lanes', async (t) => {
  const { store, settings, user, west, scope } = await intakeFixture(t);
  for (let i = 0; i < 4; i++) {
    const q = seedMonitor(store, user.principal, { page: 'a' + i, domain: 'example.org' });
    assert.ok(enqueueObservation(store, q.page, q.binding, probe));
    assert.ok(enqueueObservation(store, q.page, q.binding, { ...probe, id: 'next', revision: 2, replaces: probe.id }));
  }
  store.db.run('UPDATE observation_queue SET due=? WHERE event=?', [startAt + 2000, probe.id]);
  assert.ok(
    enqueueObservation(store, scope.page, scope.binding, { ...probe, region: 'b', producer: 'east', id: 'east-probe' })
  );
  assert.ok(enqueueObservation(store, scope.page, scope.binding, probe));
  settings.observer = { a: { ...control(west.bearer), probe: async () => good } };
  await observerWork(store, 'a');
  await drainObservers(store);
  assert.ok(store.db.get('SELECT 1 FROM observation WHERE page=? AND event=?', [scope.page, probe.id]));
  assert.equal(store.db.all('SELECT 1 FROM observation_queue WHERE page<>?', [scope.page]).length, 8);
  assert.ok(store.db.get("SELECT 1 FROM observation_queue WHERE lane='b'"));
});

test('strict response size and offline verification cover the registration, producer and run evidence', async (t) => {
  const { store, settings, west } = await intakeFixture(t);
  const sample = control(west.bearer);
  settings.regions = { a: { ...sample, body: good.body.padEnd(1023) } };
  validateRegions(settings);
  settings.regions.a!.body = good.body.padEnd(1024);
  assert.throws(() => validateRegions(settings));
  delete settings.regions;
  settings.observer = { a: { ...sample, probe: async () => ({ ...good, body: good.body.padEnd(1024) }) } };
  await tick(store);
  assert.ok(store.db.get("SELECT 1 FROM observer_run WHERE result='response'"));
  validateIntake(store.db.raw);
  for (const mutation of [
    "registration='other'",
    "producer='different'",
    'slot=slot+1',
    'duration=-1',
    "result='other'",
    'started=slot+10001',
    "reason='interrupted'",
    'selfTest=0',
    'skew=5001',
  ]) {
    store.db.raw.exec('SAVEPOINT broken');
    store.db.run('UPDATE observer_run SET ' + mutation);
    assert.throws(() => validateIntake(store.db.raw), /Invalid observer run/);
    store.db.raw.exec('ROLLBACK TO broken; RELEASE broken');
  }
  validateIntake(store.db.raw);
});

test('regional retries never consume the traffic lane, and validation rejects corrupt queue controls', async (t) => {
  const { store, scope, advance } = await intakeFixture(t);
  advance(60000);
  const traffic = {
    schema: '1.0',
    id: 'traffic-pending',
    producer: 'exporter',
    series: 'route',
    region: 'all',
    map: probe.map,
    release: probe.release,
    revision: 1,
    start: probe.start,
    observed: formatUtc(startAt + 60000),
    kind: 'traffic',
    complete: true,
    counts: emptyTrafficCounts(),
  };
  const queue = (event: unknown) => enqueueObservation(store, scope.page, scope.binding, event);
  assert.ok(queue(traffic));
  assert.ok(queue({ ...probe, id: 'b-pending', region: 'b', producer: 'east' }));
  assert.equal(queue({ ...probe, revision: 2, replaces: probe.id }), false);
  const calls: string[] = [];
  const send = (lane: 'a' | 'b' | 'traffic') =>
    flushObservations(store, scope.page, scope.binding, lane, async ({ idempotencyKey }) => {
      calls.push(idempotencyKey);
      return lane === 'b' ? { status: 503 } : { status: 202, receipt: { state: 'stored', id: idempotencyKey } };
    });
  assert.equal(await send('a'), 0);
  assert.equal(await send('b'), 1);
  assert.equal(await send('traffic'), 1);
  assert.deepEqual(calls, ['b-pending', traffic.id]);
  validateIntake(store.db.raw);
  store.db.run('UPDATE observation_queue SET attempts=-1');
  assert.throws(() => validateIntake(store.db.raw), /Invalid observation queue/u);
});

test('a subsecond grant change after a gap defers the probe to a representable start', async (t) => {
  const { store, settings, west, advance, scope, count } = await intakeFixture(t);
  west.grant.expires = startAt + 5000;
  const next = issue(scope.page, scope.binding, 'west', probe.series, startAt + 5100);
  settings.grants.unshift(next.grant);
  let started: number | undefined;
  settings.observer = {
    a: {
      ...control(next.bearer),
      probe: async () => {
        started = store.now;
        return good;
      },
    },
  };
  advance(5400);
  await tick(store);
  assert.equal(started, undefined);
  assert.equal(count('observer_run'), 0);
  advance(600);
  await tick(store);
  assert.equal(started, startAt + 6000);
  assert.equal(count('observation'), 1);
  validateIntake(store.db.raw);
});

test('twenty concurrent starts in each independent observer lane preserve every receipt', async (t) => {
  const { store, user, west, east, settings, advance, count } = await intakeFixture(t);
  const page = seedMonitor(store, user.principal, {
    page: 'other',
    domain: 'example.org',
    plan: 'scale',
    services: Array.from({ length: 19 }, (_, i) => 'Service ' + i),
  });
  const westOther = issue(page.page, page.binding),
    eastOther = issue(page.page, page.binding, 'east');
  const series = page.keys.map((key, i) => {
    const name = 'target-' + i;
    page.register(
      { ...ready, series: name, targetRevision: name, url: 'https://other.example.org/health/ready' },
      { key }
    );
    return name;
  });
  westOther.grant.series = series;
  eastOther.grant.series = series;
  settings.grants.push(westOther.grant, eastOther.grant);
  let resume!: () => void;
  const barrier = new Promise<void>((resolve) => {
    resume = resolve;
  });
  const calls = [0, 0];
  function transport(index: number, bearers: string[]) {
    return {
      ...control(bearers[0]!),
      bearers,
      probe: async () => {
        calls[index] = calls[index]! + 1;
        await barrier;
        return good;
      },
    };
  }
  settings.observer = {
    a: transport(0, [west.bearer, westOther.bearer]),
    b: transport(1, [east.bearer, eastOther.bearer]),
  };
  async function step() {
    await Promise.all([observerWork(store, 'a'), observerWork(store, 'b')]);
  }
  try {
    for (let i = 0; i < 3; i++) {
      await step();
      advance(1000);
    }
    assert.deepEqual(calls, [20, 20]);
    assert.equal(count('observation'), 0);
  } finally {
    resume();
    await drainObservers(store);
  }
  for (let n = 0; n < 4; n++) await step();
  assert.equal(count('observation'), 40);
  assert.equal(count('observation_queue'), 0);
  validateIntake(store.db.raw);
});
