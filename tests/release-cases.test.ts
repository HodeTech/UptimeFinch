import { test } from 'node:test';
import assert from 'node:assert/strict';
import { seedMonitor } from './support/monitors.ts';
import { release } from './support/release.ts';
import { arrangement, gateway, traffic, load, bucket, vote } from './release-evaluate-fixture.ts';
import { alertWork } from '../src/release/monitoring/cases.ts';
import { gauges } from '../src/release/diagnostics.ts';
import { minute } from '../src/release/core.ts';
import type { RawState } from '../src/domain/m1/types.ts';

async function rehearsal(t: Parameters<typeof release>[0]) {
  const f = await arrangement(t);
  for (const person of f.staff) {
    person.monitorDomains = ['example.com'];
    if (!person.roles.includes('operations')) person.roles.push('operations');
  }
  const staff = await f.signIn('admin', 'bo@two.test');
  const second = await f.signIn('admin', 'alice@one.test');
  const { store } = f;
  const reg = f.register(traffic('checkout'));
  let slot = store.now;
  function sample(state: RawState) {
    const failures = state === 'down' ? 20 : state === 'degraded' ? 1 : 0;
    if (state !== 'unknown') load(store, [bucket(reg, slot, 20 - failures, failures)]);
    f.run(slot + 2 * minute + 1);
    slot += minute;
  }
  return { ...f, staff, second, sample };
}
test('diagnostics isolate delayed evaluation from missing measurements and parked bindings', async (t) => {
  const { store, sample } = await rehearsal(t);
  sample('unknown');
  assert.equal(gauges(store).open_coverage_cases, 0);
  sample('unknown');
  assert.equal(gauges(store).open_coverage_cases, 1);
  store.db.run('UPDATE m1_cursor SET due=?', [store.now - 61000]);
  assert.equal(gauges(store).evaluation_delay_seconds, 61);
  store.db.run('UPDATE m1_cursor SET due=?,nextSlot=nextSlot-180000,watermark=NULL', [store.now + 5000]);
  assert.equal(gauges(store).evaluation_delay_seconds, 120);
  store.db.run('UPDATE m1_cursor SET due=NULL');
  assert.equal(gauges(store).evaluation_delay_seconds, 0);
  assert.equal(gauges(store).open_coverage_cases, 1);
});

test('regional gaps follow the latest active minute independently of the coverage review queue', async (t) => {
  const { store, register, start, run } = await arrangement(t);
  const entry = register(gateway);
  load(store, [vote(entry, start, 'a')]);
  run(start + 120001);
  assert.equal(gauges(store).missing_probe_series, 1);
  assert.equal(gauges(store).open_coverage_cases, 0);
  load(store, [vote(entry, start + minute, 'a'), vote(entry, start + minute, 'b')]);
  run(start + 180001);
  assert.equal(gauges(store).missing_probe_series, 0);
});

test('diagnostics use the source at the measured slot across a registration change', async (t) => {
  const { store, register, start, run, keys } = await arrangement(t);
  register(gateway);
  register(traffic('checkout'), { key: keys[1] });
  const from = start + minute;
  const replacement = register(traffic('new-stream'), { from });
  const probe = register({ ...gateway, series: 'new-probe' }, { key: keys[1], from });
  run(start + 120001);
  const missing = () => {
    const values = gauges(store);
    return [values.missing_probe_series, values.missing_traffic_series];
  };
  assert.deepEqual(missing(), [1, 1]);
  load(store, [bucket(replacement, from, 20), vote(probe, from, 'a'), vote(probe, from, 'b')]);
  run(start + 180001);
  assert.deepEqual(missing(), [0, 0]);
});

test('inherited missing regions do not count a complete downstream probe twice', async (t) => {
  const { store, register, keys, start, run } = await arrangement(t, ['Gateway', 'Checkout']);
  const parent = register(gateway);
  const child = register(
    { ...gateway, series: 'child', targetRevision: 'child-one', url: 'https://api.example.com/child' },
    { key: keys[1], dependsOn: [parent.key] }
  );
  load(store, [vote(parent, start, 'a'), vote(child, start, 'a'), vote(child, start, 'b')]);
  run(start + 120001);
  assert.equal(gauges(store).missing_probe_series, 1);
});

test('absent and incomplete traffic buckets are visible until a complete bucket or suspension', async (t) => {
  const { store, register, start, run } = await arrangement(t);
  const entry = register(traffic('checkout'));
  run(start + 120001);
  assert.equal(gauges(store).missing_traffic_series, 1);
  load(store, [bucket(entry, start + minute, 0, 0, minute, 1, false)]);
  run(start + 180001);
  assert.equal(gauges(store).missing_traffic_series, 1);
  store.db.run('UPDATE source_registration SET suspended=1');
  assert.equal(gauges(store).missing_traffic_series, 0);
});

test('complete low traffic warrants review without implying a missing regional check', async (t) => {
  const { store, register, start, run } = await arrangement(t);
  const entry = register(traffic('checkout'));
  for (const slot of [start, start + minute]) {
    load(store, [bucket(entry, slot, 19)]);
    run(slot + 120001);
  }
  assert.equal(gauges(store).open_coverage_cases, 1);
  assert.equal(gauges(store).missing_probe_series, 0);
  assert.equal(gauges(store).missing_traffic_series, 0);
});

test('one investigation per symptom, escalation is private and clean checks only permit review', async (t) => {
  const { store, sample, staff } = await rehearsal(t);
  const before = store.db.get('SELECT count(*) FROM letters');
  for (const state of ['down', 'down', 'unknown', 'unknown', 'operational', 'operational', 'operational'] as const)
    sample(state);
  assert.deepEqual(
    store.db.all<{ symptom: string }>('SELECT symptom FROM investigation ORDER BY id').map((r) => r.symptom),
    ['impact', 'coverage']
  );
  assert.ok(!store.db.get('SELECT 1 FROM notices'));
  assert.deepEqual(store.db.get('SELECT count(*) FROM letters'), before);
  assert.equal(alertWork(store), 'delivered');
  assert.match(await (await staff.get('/cases?lang=tr')).text(), /Kapsama/);
});

function command(version: number, action: string, extra: Record<string, string> = {}) {
  return {
    id: '1',
    version: String(version),
    action,
    operation: 'scoped-operator-' + version + '-' + action,
    ...extra,
  };
}
test('scoped inbox commands reauthorize, preserve drafts, fence stale transitions and require fresh recovery', async (t) => {
  const { store, staff, second, sample } = await rehearsal(t);
  sample('degraded');
  const change = command(1, 'acknowledged');
  assert.equal((await staff.post('/cases', change)).status, 303);
  assert.equal((await staff.post('/cases', change)).status, 303);
  assert.equal((await staff.post('/cases', { ...change, action: 'watching' })).status, 409);
  assert.equal((await staff.post('/cases', command(2, 'watching'))).status, 303);
  assert.equal((await staff.post('/cases', command(3, 'closed'))).status, 409);
  assert.equal((await staff.post('/cases', command(3, 'draft', { draft: 'Private draft <test>' }))).status, 303);
  const read = await staff.get('/cases?id=1');
  assert.equal(read.status, 200);
  assert.match(await read.text(), /Private draft &lt;test&gt;/);
  assert.equal(store.db.get('SELECT 1 FROM publication_event'), undefined);
  store.person('alice@one.test')!.monitorDomains = ['example.org'];
  assert.equal((await second.get('/cases?id=1')).status, 403);
  assert.equal((await second.post('/cases', command(4, 'closed'))).status, 403);
  for (let i = 0; i < 3; i++) sample('operational');
  store.db.run('UPDATE source_registration SET suspended=1');
  assert.equal((await staff.post('/cases', command(4, 'closed'))).status, 409);
  store.db.run('UPDATE source_registration SET suspended=0');
  assert.equal((await staff.post('/cases', command(4, 'closed'))).status, 303);
  sample('down');
  assert.ok(store.db.get('SELECT 1 FROM case_archive WHERE generation=1 AND draft IS NOT NULL'));
  assert.ok(!store.db.get('SELECT 1 FROM staff_signal WHERE generation=1 AND held=0'));
  assert.equal(alertWork(store), 'delivered');
  assert.equal(store.db.get<{ generation: number }>('SELECT generation FROM investigation WHERE id=1')!.generation, 2);
  assert.equal(store.db.get('SELECT 1 FROM investigation WHERE id=2'), undefined);
});
test('false alarm needs two current responders on unchanged evidence, recurrence after 30 minutes links new case', async (t) => {
  const { store, staff, second, sample } = await rehearsal(t);
  const dismiss = (version: number) => command(version, 'dismiss', { reference: 'false-alert-demo' });
  sample('degraded');
  assert.equal((await staff.post('/cases', dismiss(1))).status, 303);
  assert.equal((await staff.post('/cases', dismiss(2))).status, 403);
  sample('down');
  assert.equal((await second.post('/cases', dismiss(2))).status, 409);
  assert.equal((await second.post('/cases', dismiss(4))).status, 303);
  store.person('alice@one.test')!.monitorDomains = [];
  assert.equal((await staff.post('/cases', dismiss(5))).status, 403);
  store.person('alice@one.test')!.monitorDomains = ['example.com'];
  assert.equal((await staff.post('/cases', dismiss(5))).status, 303);
  for (let i = 0; i < 30; i++) sample('operational');
  sample('degraded');
  assert.ok(store.db.get('SELECT 1 FROM investigation WHERE id=2 AND previous=1'));
});
test('A stale dismissal vote is replaceable and can never supply the second approval', async (t) => {
  const { db, staff, second, sample } = await rehearsal(t);
  const dismiss = (version: number, reference = 'false-alert-replaced') => command(version, 'dismiss', { reference });
  sample('degraded');
  assert.equal((await staff.post('/cases', dismiss(1, 'false-alert-original'))).status, 303);
  db.run("UPDATE investigation SET credential='expired' WHERE id=1");
  const form = await (await staff.get('/cases?id=1')).text();
  assert.match(form, /value="dismiss"/u);
  assert.doesNotMatch(form, /Pending second review/u);
  assert.equal((await staff.post('/cases', dismiss(2))).status, 303);
  assert.equal((await staff.post('/cases', dismiss(3))).status, 403);
  db.run("UPDATE investigation SET credential='expired' WHERE id=1");
  assert.equal((await second.post('/cases', dismiss(3))).status, 303);
  assert.ok(db.get('SELECT 1 FROM investigation WHERE id=1 AND closed IS NULL AND reviewer=?', [second.principal]));
  assert.equal((await staff.post('/cases', dismiss(4))).status, 303);
  assert.ok(db.get("SELECT 1 FROM investigation WHERE id=1 AND disposition='dismissed'"));
});
test('unstaffed alerts retry privately, missed checkpoints escalate once and recovery expires', async (t) => {
  const { store, signIn, sample, advance } = await rehearsal(t);
  sample('down');
  for (const p of store.config.staff) p.monitorDomains = [];
  assert.equal(alertWork(store), 'failed');
  assert.equal(alertWork(store), 'idle');
  store.person('bo@two.test')!.monitorDomains = ['example.com'];
  advance(30 * minute);
  const staff = await signIn('admin', 'bo@two.test');
  assert.equal(alertWork(store), 'delivered');
  assert.equal(alertWork(store), 'delivered');
  assert.equal(alertWork(store), 'idle');
  assert.ok(store.db.get('SELECT 1 FROM staff_signal WHERE attempts=2 AND json_array_length(recipients)=1'));
  assert.ok(store.db.get('SELECT 1 FROM investigation WHERE acknowledged IS NULL AND escalated IS NOT NULL'));
  assert.equal((await staff.post('/cases', command(1, 'acknowledged'))).status, 303);
  assert.equal((await staff.post('/cases', command(2, 'watching'))).status, 303);
  assert.equal((await staff.post('/cases', command(3, 'closed'))).status, 409);
});

test('case recovery expires at the earliest required upstream observation, including indirect dependencies', async (t) => {
  for (const offset of [-1, 0]) {
    const { store, register, keys, start, run, advance, staff, signIn, db } = await arrangement(t, [
      'Gateway',
      'API',
      'Checkout',
    ]);
    staff[1]!.monitorDomains = ['example.com'];
    const responder = await signIn('admin', 'bo@two.test');
    const entry = register(gateway);
    const api = register(traffic('api'), { key: keys[1], dependsOn: [entry.key] });
    const checkout = register(traffic('checkout'), { key: keys[2], dependsOn: [api.key] });
    for (let i = 0; i <= 3; i++) {
      const slot = start + i * minute;
      load(store, [
        vote(entry, slot, 'a'),
        vote(entry, slot, 'b'),
        bucket(api, slot, 20),
        bucket(checkout, slot, i ? 20 : 0, i ? 0 : 20),
      ]);
      run(slot + 120_001);
    }
    assert.equal((await responder.post('/cases', command(1, 'acknowledged'))).status, 303);
    assert.equal((await responder.post('/cases', command(2, 'watching'))).status, 303);
    const expires = start + 3 * minute + 4000 + 4 * minute;
    advance(expires + offset - store.now);
    assert.equal((await responder.post('/cases', command(3, 'closed'))).status, offset < 0 ? 303 : 409);
    assert.equal(!!db.get("SELECT 1 FROM investigation WHERE disposition='recovered'"), offset < 0);
  }
});

test('a populated v6 writer rolls back an interrupted migration and preserves editorial identities', async (t) => {
  const { mkdtempSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { Database } = await import('../src/db/database.ts');
  const { migrationsForRelease, Store } = await import('../src/release/core.ts');
  const { store } = release(t);
  const directory = mkdtempSync(tmpdir() + '/uf-monitor-upgrade-');
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const path = directory + '/platform.sqlite';
  const old = migrationsForRelease.slice(0, 6);
  const db = new Database(path, old, store.clock);
  db.run('INSERT INTO authority VALUES(1,?)', [store.hash('store', 'release')]);
  db.run("INSERT INTO principals VALUES('owner','management','owner@one.test','unused',0)");
  db.run(
    `INSERT INTO pages(id,owner,domain,host,settings,state,proof,updated) VALUES('p','owner','example.com','status.example.com','{"services":["Web"]}','active','private',0)`
  );
  const identity = db.get('SELECT alias,binding,publicKey FROM page_identity JOIN service USING(page)');
  db.close();
  assert.throws(
    () =>
      new Store(path, store.config, store.clock, [
        { version: migrationsForRelease.length + 1, name: 'interrupted', sql: 'INSERT INTO missing_table VALUES (1);' },
      ])
  );
  const after = new Database(path, old, store.clock);
  assert.equal(after.get("SELECT 1 FROM sqlite_master WHERE name='m1_cursor'"), undefined);
  after.close();
  const upgraded = new Store(path, store.config, store.clock);
  assert.deepEqual(
    upgraded.db.get('SELECT alias,binding,publicKey FROM page_identity JOIN service USING(page)'),
    identity
  );
  assert.equal(upgraded.db.get('SELECT 1 FROM observation'), undefined);
  upgraded.db.close();
});
test('new evidence preserves an authorized responder draft for comparison only', async (t) => {
  const { store, sample, staff } = await rehearsal(t);
  sample('down');
  sample('down');
  const response = await staff.post('/cases', command(1, 'draft', { draft: 'Unpublished <draft>' }));
  assert.equal(response.status, 409);
  assert.match(await response.text(), /Unpublished &lt;draft&gt;/);
  assert.ok(!store.db.get('SELECT 1 FROM investigation WHERE draft IS NOT NULL'));
});
test('runner alerts have an independent scoped cursor when the first slot loses more than ten votes', async (t) => {
  const { store, staff, page, binding, keys } = await rehearsal(t);
  for (let i = 0; i < 12; i++)
    store.db.run('INSERT INTO staff_signal(page,binding,key,generation,reason,opened,due) VALUES(?,?,?,0,?,?,?)', [
      page,
      binding,
      keys[0]!,
      i === 0 ? 'runner-b' : 'runner-a',
      store.now,
      store.now,
    ]);
  const first = await (await staff.get('/cases')).text();
  assert.match(first, /warningBefore=3/);
  assert.doesNotMatch(first, /runner-b/);
  assert.match(await (await staff.get('/cases?warningBefore=3')).text(), /runner-b/);
});
test('an interrupted duty worker issues each overdue checkpoint once without moving the cadence', async (t) => {
  const { store, sample, advance } = await rehearsal(t);
  sample('down');
  const opened = store.now;
  advance(91 * minute);
  for (let tick = 0; tick < 4; tick++) assert.equal(alertWork(store), 'delivered');
  assert.equal(alertWork(store), 'idle');
  const reminders = store.db.all<{ reason: string }>(
    "SELECT reason FROM staff_signal WHERE reason LIKE 'escalate-%' ORDER BY id"
  );
  assert.deepEqual(
    reminders.map((row) => row.reason),
    [30, 60, 90].map((minutes) => 'escalate-' + (opened + minutes * minute))
  );
  assert.ok(store.db.get('SELECT 1 FROM investigation WHERE checkpoint=?', [opened + 120 * minute]));
});

test('case closure on retirement, transfer or rebind records scope loss without recovery or escalation', async (t) => {
  for (const change of [
    'UPDATE source_registration SET ends=starts+60000',
    'UPDATE service SET retiredAt=1',
    "UPDATE pages SET proof='new'",
    'UPDATE platforms SET until=1',
    'UPDATE source_registration SET suspended=1',
  ]) {
    const { store, sample, advance } = await rehearsal(t);
    sample('down');
    store.db.run(change);
    advance(90 * minute);
    assert.equal(alertWork(store), 'idle');
    assert.ok(
      store.db.get(
        "SELECT 1 FROM investigation WHERE state='closed' AND disposition='scope-ended' AND closed IS NOT NULL AND escalated IS NULL"
      )
    );
    assert.equal(store.db.get('SELECT 1 FROM staff_signal WHERE held=0'), undefined);
    assert.equal(store.db.get('SELECT 1 FROM notices'), undefined);
  }
});

test('unchanged evidence survives clean minutes and the inclusive 30-minute dismissal window', async (t) => {
  for (const extra of [0, 1]) {
    const { staff, sample, db, advance, signIn } = await rehearsal(t);
    const dismissal = { reference: 'false-alert-evidence' };
    sample('down');
    assert.equal((await staff.post('/cases', command(1, 'dismiss', dismissal))).status, 303);
    sample('operational');
    const pending = await (await staff.get('/cases?id=1')).text();
    assert.match(pending, /Pending second review.*Bo.*false-alert-evidence/u);
    assert.doesNotMatch(pending, /value="dismiss"/u);
    assert.ok(db.get("SELECT 1 FROM staff_signal WHERE reason='review-1'"));
    advance(29 * minute + extra);
    const fresh = await signIn('admin', 'alice@one.test');
    assert.equal((await fresh.post('/cases', command(2, 'dismiss', dismissal))).status, 303);
    assert.equal(!!db.get("SELECT 1 FROM investigation WHERE disposition='dismissed'"), extra === 0);
  }
});

test('coordinate related cases in one binding without altering measurements, collapsing cases or creating chains', async (t) => {
  const { sample, staff, db } = await rehearsal(t);
  sample('down');
  sample('unknown');
  sample('unknown');
  const before = db.all('SELECT * FROM m1_day');
  assert.match(await (await staff.get('/cases?id=1')).text(), /Coordinating case/u);
  const link = command(1, 'link', { reference: '2-1' });
  for (const reference of ['1-1', '2-2', '3-1']) {
    assert.equal((await staff.post('/cases', { ...link, reference })).status, 409);
  }
  assert.equal((await staff.post('/cases', link)).status, 303);
  assert.equal((await staff.post('/cases', link)).status, 303);
  assert.equal(
    (await staff.post('/cases', { ...link, id: '2', operation: 'second-link-attempt', reference: '1-1' })).status,
    409
  );
  assert.match(await (await staff.get('/cases?id=2')).text(), /Linked cases.*#1 \/ 1/u);
  assert.equal(db.all('SELECT 1 FROM investigation WHERE closed IS NULL').length, 2);
  assert.equal(db.all('SELECT 1 FROM case_link').length, 1);
  assert.deepEqual(db.all('SELECT * FROM m1_day'), before);
});

test('case commands check CSRF, origin and rolling actor limit, normalize retries and preserve input', async (t) => {
  const { staff, second, sample, request, db, store, advance } = await rehearsal(t);
  sample('down');
  const draft = command(1, 'draft', { draft: '  Kayıt  ' });
  assert.equal((await staff.post('/cases', { ...draft, csrf: 'bad' })).status, 403);
  assert.equal(
    (await request('admin', '/cases', { ...draft, csrf: staff.csrf }, staff.token, { origin: 'https://other.test' }))
      .status,
    403
  );
  assert.equal((await staff.post('/cases', draft)).status, 303);
  assert.equal((await staff.post('/cases', { ...draft, draft: 'Kayıt' })).status, 303);
  const invalid = await staff.post('/cases', command(2, 'dismiss', { reference: 'bad-reference' }));
  assert.equal(invalid.status, 422);
  assert.match(await invalid.text(), /name="reference" value="bad-reference".*aria-describedby="case-error"/u);
  db.run(
    "WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n WHERE i<117) INSERT INTO monitoring_attempt SELECT ?,'cases',? FROM n",
    [staff.principal, store.now]
  );
  assert.equal((await staff.post('/cases', draft)).status, 429);
  assert.equal((await second.post('/cases', command(2, 'acknowledged'))).status, 303);
  advance(minute);
  assert.equal((await staff.post('/cases', draft)).status, 303);
});

test('a coordinator on a second binding cannot be selected even by a responder assigned to both pages', async (t) => {
  const { store, staff, sample, start, run, principal, db } = await rehearsal(t);
  const second = seedMonitor(store, principal, { page: 'other', domain: 'example.org' });
  store.person('bo@two.test')!.monitorDomains!.push('example.org');
  const row = second.register(traffic());
  load(store, [bucket(row, start, 0, 20)]);
  sample('down');
  run(start + 120001);
  assert.equal((await staff.get('/cases?id=2')).status, 200);
  assert.equal((await staff.post('/cases', command(1, 'link', { reference: '2-1' }))).status, 409);
  assert.equal(db.get('SELECT 1 FROM case_link'), undefined);
});
