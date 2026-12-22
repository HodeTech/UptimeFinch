import { test } from 'node:test';
import assert from 'node:assert/strict';
import { release } from './support/release.ts';
import { arrangement, traffic, load, bucket } from './release-evaluate-fixture.ts';
import { alertWork } from '../src/release/monitoring/cases.ts';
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
