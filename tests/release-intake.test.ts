import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateGrants, validateIntake, slotEvents, cleanIntake } from '../src/release/monitoring/intake.ts';
import { formatUtc, DAY_MS } from '../src/domain/time.ts';
import { seedMonitor } from './support/monitors.ts';
import { intakeFixture, probe, startAt, issue, ready } from './release-intake-fixture.ts';

test('wire example grants precede replay, durability precedes receipt and revoked retries disclose nothing', async (t) => {
  const { store, send, count, west, scope, advance } = await intakeFixture(t);
  advance(4000);
  const response = await send();
  assert.equal(response.status, 202);
  assert.deepEqual(await response.json(), { id: probe.id, state: 'stored' });
  const duplicate = await send(Object.fromEntries(Object.entries(probe).reverse()));
  assert.equal(duplicate.status, 200);
  assert.deepEqual(await duplicate.json(), { id: probe.id, state: 'duplicate' });
  assert.equal((await send({ ...probe, durationMs: 213 })).status, 409);
  assert.equal((await send({ ...probe, id: 'alternate' })).status, 409);
  west.grant.revoked = store.now;
  assert.equal((await send()).status, 401);
  assert.equal(count('observation'), 1);
  assert.equal(count('m1_dirty'), 1);
  assert.equal(slotEvents(store, scope.page, scope.binding, startAt)[0]?.receivedAt, store.now);
  validateIntake(store.db.raw);
  const events = store.db.all<{ action: string }>(
    `SELECT action FROM events WHERE action LIKE 'observation_%' ORDER BY seq`
  );
  assert.deepEqual(
    events.map((e) => e.action),
    ['observation_stored', 'observation_duplicate', 'observation_denied', 'observation_denied']
  );
  assert.ok(!JSON.stringify(store.db.all('SELECT * FROM events')).includes(west.bearer));
});

test('private intake rejects browser, oversized, unbound and invalid input without recording evidence', async (t) => {
  const { send, store, count } = await intakeFixture(t);
  for (const [headers, status] of [
    [{ host: 'status.example.com' }, 404],
    [{ 'x-uf-client': '' }, 403],
    [{ 'x-uptimefinch-writer': 'east' }, 403],
    [{ authorization: '' }, 401],
    [{ cookie: 'browser' }, 403],
    [{ origin: 'https://example.com' }, 403],
    [{ 'idempotency-key': '' }, 422],
    [{ 'content-type': 'application/xml' }, 400],
    [{ 'content-encoding': 'gzip' }, 400],
  ] as const)
    assert.equal((await send(probe, headers)).status, status);
  for (const [value, code] of [
    [' '.repeat(8193), 'size'],
    ['{"id":"a","id":"b"}', 'invalid'],
    [{ ...probe, schema: '2.0' }, 'version'],
    [{ ...probe, optional: 1 }, 'invalid'],
    [{ ...probe, map: 'old' }, 'map'],
    [{ ...probe, region: 'b' }, 'scope'],
    [{ ...probe, series: 'other' }, 'scope'],
    [{ ...probe, observed: formatUtc(startAt + 6000) }, 'invalid'],
  ] as const) {
    const response = await send(value);
    const error = (await response.json()) as { error: string; reference: string };
    assert.equal(error.error, code);
    assert.match(error.reference, /^ref-/u);
  }
  store.onHold = () => true;
  assert.equal((await send()).status, 503);
  assert.equal(count('observation'), 0);
  assert.equal(count('m1_dirty'), 0);
});

test('replacement order, current credentials, historical map, inclusive cutoffs and receipt expiry', async (t) => {
  const { store, scope, send, advance, settings, west } = await intakeFixture(t);
  const replacement = { ...probe, id: 'later', revision: 2, replaces: probe.id, result: 'timeout' };
  advance(120000);
  const missing = await send(replacement);
  assert.equal(missing.status, 409);
  assert.equal(((await missing.json()) as { error: string }).error, 'predecessor');
  assert.equal((await send()).status, 202);
  scope.register(
    { ...ready, targetRevision: 'target-two', producers: { a: 'north', b: 'south' } },
    { from: startAt + 60000, map: 'new' }
  );
  assert.equal(
    (await send({ ...probe, id: 'next', start: formatUtc(startAt + 60000), observed: formatUtc(startAt + 60000) }))
      .status,
    403
  );
  advance(1);
  assert.equal((await send(replacement)).status, 202);
  const rotated = issue(scope.page, scope.binding, 'west', probe.series, store.now);
  settings.grants.push(rotated.grant);
  validateGrants(settings.grants);
  assert.throws(() => validateGrants([...settings.grants, rotated.grant]));
  assert.throws(() => validateGrants([{ ...west.grant, expires: west.grant.from + 900001 }]));
  assert.equal((await send(probe, rotated.headers)).status, 200);
  west.grant.revoked = store.now + 1;
  advance(1);
  assert.equal((await send()).status, 401);
  advance(startAt + DAY_MS - store.now);
  const renew = () => {
    store.db.run('UPDATE pages SET verified=?', [store.now - 1000]);
    const next = issue(scope.page, scope.binding, 'west', probe.series, store.now);
    settings.grants.push(next.grant);
    return next.headers;
  };
  const headers = renew();
  assert.equal((await send({ ...probe, id: 'last', revision: 3, replaces: replacement.id }, headers)).status, 202);
  advance(1);
  assert.equal((await send({ ...probe, id: 'expired', revision: 4, replaces: 'last' }, headers)).status, 422);
  assert.equal((await send(probe, headers)).status, 200);
  validateIntake(store.db.raw);
  assert.deepEqual(
    store.db
      .all<{ eligibility: string }>('SELECT eligibility FROM observation ORDER BY revision')
      .map((x) => x.eligibility),
    ['observed', 'revised', 'revised']
  );
  for (let day = 1; day <= 6; day++) {
    advance(DAY_MS - 1000);
    store.db.run('UPDATE pages SET verified=?', [store.now - 1000]);
  }
  advance(126001);
  assert.equal((await send(probe, renew())).status, 422);
  cleanIntake(store);
  assert.equal(slotEvents(store, scope.page, scope.binding, startAt).length, 3);
  store.db.run('DELETE FROM m1_dirty');
  cleanIntake(store);
  assert.equal(slotEvents(store, scope.page, scope.binding, startAt).length, 1);
});

test('same event IDs in another binding, complete zero traffic and silence stay distinct', async (t) => {
  const { store, scope, user, send, settings, advance, count } = await intakeFixture(t);
  const other = seedMonitor(store, user.principal, { domain: 'example.org', page: 'other' });
  other.register(ready);
  const second = issue(other.page, other.binding);
  settings.grants.push(second.grant);
  assert.deepEqual(
    (await Promise.all([send(), send(), send(probe, second.headers)])).map((x) => x.status).sort(),
    [200, 202, 202]
  );
  scope.register(
    { kind: 'traffic', series: 'route', producer: 'aggregate', targetRevision: 'agg', region: 'all' },
    { key: scope.keys[1] }
  );
  const aggregate = issue(scope.page, scope.binding, 'aggregate', 'route');
  settings.grants.push(aggregate.grant);
  const zero = {
    schema: '1.0',
    id: 'zero',
    producer: 'aggregate',
    series: 'route',
    map: probe.map,
    release: probe.release,
    kind: 'traffic',
    revision: 1,
    start: probe.start,
    observed: formatUtc(startAt + 60000),
    region: 'all',
    complete: true,
    counts: {
      ok: 0,
      supplier: 0,
      service: 0,
      throttle: 0,
      timeout: 0,
      interrupted: 0,
      uncertain: 0,
      limit: 0,
      balance: 0,
      invalid: 0,
      cancel: 0,
    },
  };
  advance(55000);
  assert.equal((await send(zero, aggregate.headers)).status, 202);
  assert.equal(count('observation'), 3);
  assert.equal(slotEvents(store, other.page, other.binding, startAt).length, 1);
  assert.equal(slotEvents(store, scope.page, scope.binding, startAt + 60000).length, 0);
  validateIntake(store.db.raw);
  store.db.run("UPDATE pages SET verified=0 WHERE id='p'");
  assert.equal((await send()).status, 403);
  assert.equal((await send(probe, second.headers)).status, 200);
});

test('rolling producer limits survive rotation and reserve live capacity during old replay', async (t) => {
  const { store, send, settings, scope, advance } = await intakeFixture(t);
  const second = issue(scope.page, scope.binding);
  settings.grants.push(second.grant);
  for (let group = 0; group < 2; group++) {
    for (let i = 0; i < 60; i++) assert.equal((await send()).status, !group && !i ? 202 : 200);
    const response = await send(probe, second.headers);
    assert.equal(response.status, 429);
    assert.equal(response.headers.get('retry-after'), group ? '50' : '10');
    advance(10000);
  }
  advance(100001);
  for (let i = 0; i < 54; i++) assert.equal((await send()).status, 200);
  assert.equal((await send()).status, 429);
  assert.equal(
    (await send({ ...probe, id: 'live', start: formatUtc(startAt + 120000), observed: formatUtc(startAt + 120000) }))
      .status,
    202
  );
  store.db.run("CREATE TRIGGER fail_dirty BEFORE INSERT ON m1_dirty BEGIN SELECT RAISE(ABORT,'injected'); END");
  assert.equal(
    (await send({ ...probe, id: 'rollback', start: formatUtc(startAt + 60000), observed: formatUtc(startAt + 60000) }))
      .status,
    503
  );
  assert.ok(!store.db.get("SELECT 1 FROM observation WHERE event='rollback'"));
});
test('a retained observation cannot lose the previous event on restore', async (t) => {
  const { store, send, advance } = await intakeFixture(t);
  advance(5000);
  assert.equal((await send()).status, 202);
  assert.equal((await send({ ...probe, id: 'replacement', revision: 2, replaces: probe.id })).status, 202);
  validateIntake(store.db.raw);
  store.db.run('DELETE FROM observation WHERE revision=1');
  assert.throws(() => validateIntake(store.db.raw), /chain/);
});
