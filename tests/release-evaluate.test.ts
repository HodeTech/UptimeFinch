import test from 'node:test';
import assert from 'node:assert/strict';
import { day, minute } from '../src/release/core.ts';
import { currentTarget } from '../src/release/monitoring/sources-policy.ts';
import { synchronize } from '../src/release/identity.ts';
import {
  startMonitoring,
  cleanHistory,
  dailyHistory,
  dirtySlot,
  evaluateOne,
  liveDisplay,
  monthHistory,
  validateEvaluation,
} from '../src/release/monitoring/evaluate.ts';
import { validateIntake } from '../src/release/monitoring/intake-events.ts';
import { projection } from '../src/release/reader-data/projection.ts';
import { seedMonitor } from './support/monitors.ts';
import { issue } from './release-intake-fixture.ts';
import { arrangement, bucket, gateway, load, traffic, vote } from './release-evaluate-fixture.ts';

test('observed admission includes 120s and corrections never advance live health or alerts', async (t) => {
  for (const reverse of [false, true]) {
    const { store, start, register, run, current, totals, db, page, binding } = await arrangement(t);
    const reg = register(traffic());
    const receipts = [
      bucket(reg, start, 4, 16, 120000),
      bucket(reg, start, 19, 1, 121000, 2),
      bucket(reg, start + minute, 19, 1),
      bucket(reg, start + 2 * minute, 0),
      bucket(reg, start + 3 * minute, 18, 1),
    ];
    load(store, reverse ? receipts.reverse() : receipts);
    assert.equal(run(start + 2 * minute), 'idle');
    assert.equal(current().watermark, null);
    assert.equal(run(start + 121000), 'observed');
    assert.equal(current().items[0]?.state, 'degraded');
    assert.equal(totals(reg.key, 'observed').D, 1);
    assert.equal(totals(reg.key).G, 1);
    assert.equal(totals(reg.key).correction, start + 121000);
    run(start + 5 * minute + 1);
    assert.equal(current().items[0]?.state, 'unknown');
    assert.equal(current().items[0]?.lowVolume, true);
    const original = totals(reg.key, 'observed');
    assert.deepEqual(
      [original.D, original.G, original.H, original.U, original.attempts, original.ok, original.complete],
      [1, 1, 0, 2, 59, 41, 4]
    );
    assert.deepEqual(
      db.all<{ symptom: string }>('SELECT symptom FROM investigation ORDER BY symptom').map((x) => x.symptom),
      ['coverage', 'impact', 'sparse']
    );
    const { items, watermark } = current();
    const cases = db.all('SELECT * FROM investigation');
    load(store, [bucket(reg, start, 0, 0, 5 * minute + 1, 3, false)]);

    assert.equal(evaluateOne(store), 'revised');
    assert.deepEqual([current().items, current().watermark], [items, watermark]);
    assert.deepEqual(db.all('SELECT * FROM investigation'), cases);
    assert.deepEqual(totals(reg.key, 'observed'), original);
    const revised = totals(reg.key);
    assert.deepEqual(
      [revised.D, revised.G, revised.H, revised.U, revised.attempts, revised.ok, revised.complete],
      [0, 1, 0, 3, 39, 37, 3]
    );
    assert.equal(revised.correction, start + 5 * minute + 1);
    assert.equal(revised.revision, 3);
    dirtySlot(store, page, binding, start);
    evaluateOne(store);
    assert.deepEqual(totals(reg.key), revised);
    validateIntake(db.raw);
    validateEvaluation(db.raw);
    assert.throws(() => db.run("UPDATE m1_minute SET raw=raw WHERE edition='observed'"));
    assert.equal(db.get('SELECT 1 FROM publication_event'), undefined);
  }
});

test('measured evidence propagates before confirmation, silence interrupts and only three clean slots recover', async (t) => {
  const { store, db, start, register, keys, current, run, totals } = await arrangement(t, [
    'Gateway',
    'Family',
    'Control',
  ]);
  const root = register(gateway);
  const route = register(traffic(), { key: keys[1], dependsOn: [root.key] });
  const control = register(traffic('other'), { key: keys[2] });
  const expected = ['degraded', 'down', 'unknown', 'degraded', 'degraded', 'operational'];
  for (let i = 0; i < expected.length; i++) {
    const slot = start + i * minute;
    const result = i < 2 ? 'timeout' : 'pass';
    load(store, [
      vote(root, slot, 'a', result),
      ...(i === 2 ? [] : [vote(root, slot, 'b', result)]),
      bucket(control, slot, 20),
      bucket(route, slot, i === 0 ? 0 : 20),
    ]);
    run(slot + 2 * minute + 1);
    const { items } = current();
    assert.equal(items.find((x) => x.key === root.key)?.state, expected[i]);
    const item = items.find((x) => x.key === route.key)!;
    assert.equal(item.state, expected[i]);
    assert.equal(item.recoveryChecks, [0, 0, 0, 1, 2, 0][i]);
    if (i === 0)
      assert.deepEqual([item.evidenceAt, item.inheritedFailure, item.inheritedEvidenceAt], [null, true, start + 4000]);
    if (i === 2) assert.equal(items.find((x) => x.key === root.key)?.regions?.b.state, 'missing');
    assert.equal(items.find((x) => x.key === control.key)?.state, 'operational');
  }
  assert.equal(totals('page').G, 2);
  assert.equal(totals(root.key).votes, 11);
  assert.equal(totals(route.key).D, 2);
  assert.equal(totals(control.key).H, 6);
  assert.equal(current().items[0]?.cleanStreak, 3);
  assert.equal(db.get('SELECT 1 FROM delivery_intent'), undefined);
  validateEvaluation(db.raw);
});

test('a failed case transaction leaves its cursor, totals and receipts intact while another page proceeds', async (t) => {
  const { db, start, register, store, principal, page, binding, current, run, advance } = await arrangement(t);
  const second = seedMonitor(store, principal, { page: 'other', domain: 'example.org' });
  const firstReg = register(traffic());
  const secondReg = second.register(traffic());
  store.config.monitoring!.grants.push(issue(second.page, second.binding, 'exporter', 'route', start).grant);
  load(store, [bucket(firstReg, start, 0, 20), bucket(secondReg, start, 20)]);
  db.exec("CREATE TEMP TRIGGER pause_case BEFORE INSERT ON investigation BEGIN SELECT raise(ABORT,'pause'); END");
  assert.throws(() => run(start + 120001), /pause/u);
  assert.equal(current().watermark, null);
  assert.equal(db.get('SELECT 1 FROM m1_minute'), undefined);
  assert.equal(db.get('SELECT 1 FROM m1_day'), undefined);
  assert.equal(db.get('SELECT 1 FROM staff_signal'), undefined);
  assert.equal(db.all('SELECT * FROM m1_dirty').length, 2);
  assert.equal(evaluateOne(store), 'observed');
  assert.equal(liveDisplay(store, second.page, second.binding).items[0]?.state, 'operational');
  assert.deepEqual(liveDisplay(store, page, second.binding).items, []);
  assert.deepEqual(dailyHistory(store, page, second.binding, start, 1), []);
  db.exec('DROP TRIGGER pause_case');
  advance(5000);
  assert.equal(evaluateOne(store), 'observed');
  assert.equal(evaluateOne(store), 'idle');
  assert.equal(db.all('SELECT * FROM investigation').length, 1);
  validateEvaluation(db.raw);
  db.run("UPDATE pages SET proof='reclaimed' WHERE id=?", [page]);
  assert.deepEqual(liveDisplay(store, page, binding).items, []);
  assert.equal(run(start + 3 * minute + 1), 'observed');
  assert.equal(db.all('SELECT 1 FROM m1_slot WHERE page=?', [page]).length, 1);
});

test('UTC rollover carries streaks, registration changes reset them, and replay uses the earlier graph', async (t) => {
  const boundary = Date.UTC(2027, 0, 1);
  const { store, start, db, register, keys, current, totals, run } = await arrangement(t, undefined, boundary - day);
  const a = register(gateway, { from: boundary - minute });
  const route = register(traffic(), { from: a.from, key: keys[1], dependsOn: [a.key] });
  const b = register({ ...gateway, targetRevision: 'new-host' }, { from: boundary + minute });
  for (const slot of [a.from, boundary, b.from]) {
    const active = slot < b.from ? a : b;
    load(store, [vote(active, slot, 'a', 'timeout'), vote(active, slot, 'b', 'timeout'), bucket(route, slot, 20)]);
    run(slot + 120001);
    const sealed = JSON.parse(db.get<{ display: string }>('SELECT display FROM m1_cursor')!.display) as {
      key: string;
      state: string;
    }[];
    assert.equal(sealed.find((x) => x.key === route.key)?.state, slot === boundary ? 'down' : 'degraded');
    if (slot < b.from) assert.equal(current().items.find((x) => x.key === route.key)?.state, 'unknown');
  }
  const displayed = current().items;
  load(store, [vote(a, a.from, 'a', 'pass', 5 * minute, 2), vote(a, a.from, 'b', 'pass', 5 * minute, 2)]);
  run(a.from + 5 * minute);
  assert.equal(totals(route.key, 'observed', boundary - day).D, 1);
  assert.equal(totals(route.key, 'revised', boundary - day).H, 1);
  assert.equal(totals(route.key, 'revised', boundary).D, 2);
  assert.deepEqual(current().items, displayed);
  assert.equal(monthHistory(store, a.page, a.binding, a.key, start - 30 * day).provisional, true);
  validateEvaluation(db.raw);
});

test('revoked scope becomes unknown and the final retirement stops scheduling without erasing history', async (t) => {
  const { store, start, db, register, current, run, totals, advance } = await arrangement(t);
  const reg = register(traffic(), { to: start + minute });
  load(store, [bucket(reg, start, 20)]);
  run(start + 120001);
  assert.equal(current().items[0]?.state, 'unknown');
  assert.equal(totals(reg.key).H, 1);
  assert.equal(run(start + 180001), 'observed');
  assert.deepEqual(current().items, []);
  assert.equal(run(start + day), 'idle');
  assert.equal(totals(reg.key).H, 1);
  advance(6 * day);
  cleanHistory(store);
  assert.equal(db.get('SELECT 1 FROM m1_slot'), undefined);
  assert.equal(db.get('SELECT 1 FROM m1_minute'), undefined);
  assert.equal(totals(reg.key).H, 1);
  validateEvaluation(db.raw);
  advance(393 * day);
  cleanHistory(store);
  assert.equal(db.get('SELECT 1 FROM m1_day'), undefined);
});

test('Grace preserves the last measured display without admitting any new measurements', async (t) => {
  const { store, start, db, register, current, run } = await arrangement(t);
  const source = register(traffic());
  load(store, [bucket(source, start, 20)]);
  run(start + 120001);
  assert.equal(current().items[0]?.state, 'operational');
  store.config.operations = true;
  db.run('UPDATE platforms SET until=?', [store.now]);
  assert.equal(currentTarget(store, source), false);
  assert.equal(current().items[0]?.state, 'operational');
  db.run('UPDATE platforms SET until=?', [store.now - day]);
  assert.equal(current().items[0]?.state, 'unknown');
});

test('expired grants and suspended targets hide a previous healthy observation', async (t) => {
  const { store, start, db, register, current, run } = await arrangement(t);
  const source = register(traffic());
  load(store, [bucket(source, start, 20)]);
  run(start + 120001);
  assert.equal(current().items[0]?.state, 'operational');
  db.run('UPDATE source_registration SET suspended=1');
  assert.equal(current().items[0]?.state, 'unknown');
  db.run('UPDATE source_registration SET suspended=0');
  store.config.monitoring!.grants[0]!.expires = store.now;
  assert.equal(current().items[0]?.state, 'unknown');
});

test('retiring a service before cutoff preserves its completed minutes without starting a new investigation', async (t) => {
  const { store, db, start, page, binding, keys, register, advance, run, totals } = await arrangement(t);
  const retired = register(traffic('old'));
  const retained = register(traffic('current'), { key: keys[1] });
  load(store, [bucket(retired, start, 0, 20), bucket(retained, start, 20)]);
  advance(90_000);
  synchronize(store, page, ['API']);
  run(start + 120_001);
  for (const edition of ['observed', 'revised'] as const) {
    const pageDay = totals('page', edition);
    assert.deepEqual([pageDay.G, pageDay.H], [1, 0]);
    assert.ok(db.get('SELECT 1 FROM m1_day WHERE key=? AND edition=? AND D=1', [retired.key, edition]));
  }
  const reader = projection(store, page, binding, ['en', 'tr'], 'team');
  const summary = reader.days.find((d) => d.key === 'page');
  assert.equal(summary?.state, 'degraded');
  assert.equal(summary?.includesRetired, true);
  assert.ok(!JSON.stringify(reader).includes(retired.key));
  assert.equal(db.get('SELECT 1 FROM investigation'), undefined);
  assert.equal(db.get('SELECT 1 FROM staff_signal'), undefined);
  load(store, [bucket(retained, start + 2 * minute, 20)]);
  run(start + 4 * minute + 1);
  assert.equal(db.get('SELECT 1 FROM m1_minute WHERE key=? AND slot>=?', [retired.key, start + 2 * minute]), undefined);
  validateEvaluation(db.raw);
});
test('correction clocks are per contributor and partial day attempts are verified', async (t) => {
  const { store, start, db, register, run, keys } = await arrangement(t);
  const a = register(traffic('one'));
  const b = register(traffic('two'), { key: keys[1] });
  load(store, [bucket(a, start, 20, 0, 121000), bucket(b, start, 20, 0, 124000)]);
  run(start + 124000);
  for (const [key, lag] of [
    [a.key, 121000],
    [b.key, 124000],
  ] as const)
    assert.ok(db.get("SELECT 1 FROM m1_day WHERE key=? AND edition='revised' AND correction=?", [key, start + lag]));
  validateEvaluation(db.raw);
  db.run('UPDATE m1_day SET ok=0 WHERE key=?', [a.key]);
  assert.throws(() => validateEvaluation(db.raw));
});
test('inherited impact retains the contributing probe IDs', async (t) => {
  const { store, start, db, register, run, keys } = await arrangement(t);
  const a = register(gateway);
  const b = register(traffic(), { key: keys[1], dependsOn: [a.key] });
  load(store, [vote(a, start, 'a', 'timeout'), vote(a, start, 'b', 'timeout'), bucket(b, start, 20)]);
  run(start + 120001);
  const evidence = db.get<{ firstEvidence: string }>('SELECT firstEvidence FROM investigation WHERE key=?', [
    b.key,
  ])!.firstEvidence;
  assert.equal(JSON.parse(evidence).length, 3);
});
test('post-seal correction stays in the original partition if the host changes before evaluation', async (t) => {
  const { store, start, register, run, db } = await arrangement(t);
  const row = register(traffic());
  load(store, [bucket(row, start, 20)]);
  run(start + 120001);
  load(store, [bucket(row, start, 0, 20, 120001, 2)]);
  db.run("UPDATE pages SET proof='changed'");
  cleanHistory(store);
  validateEvaluation(db.raw);
  assert.ok(
    db.get("SELECT 1 FROM m1_day WHERE binding=? AND key=? AND edition='revised' AND D=1", [row.binding, row.key])
  );
  assert.equal(db.get('SELECT 1 FROM investigation'), undefined);
  assert.equal(db.get('SELECT 1 FROM m1_day WHERE binding<>?', [row.binding]), undefined);
});

test('a revoked runner cannot hide independent failures or supply a second failure', async (t) => {
  const { store, start, keys, register, current, run } = await arrangement(t);
  const a = register(gateway);
  const b = register(traffic(), { key: keys[1], dependsOn: [a.key] });
  for (const at of [start, start + minute])
    load(store, [vote(a, at, 'a', 'timeout'), vote(a, at, 'b', 'timeout'), bucket(b, at, 0, 20)]);
  run(start + 180001);
  store.config.monitoring!.grants.find((g) => g.producer === 'runner-b')!.expires = store.now;
  const byKey = (key: string) => current().items.find((item) => item.key === key)!;
  assert.equal(byKey(a.key).state, 'degraded');
  assert.equal(byKey(a.key).regions?.b.state, 'missing');
  assert.equal(byKey(b.key).state, 'down');
});
test('a large late chain keeps the original decision and applies its winner once', async (t) => {
  const { store, register, start, run, db, totals } = await arrangement(t);
  const a = register(traffic());
  load(store, [
    bucket(a, start, 20),
    ...Array.from({ length: 1000 }, (_, i) => bucket(a, start, 0, 20, 121000 + i, i + 2)),
  ]);
  run(start + 122000);
  assert.equal(totals(a.key, 'observed').H, 1);
  assert.equal(totals(a.key).D, 1);
  assert.equal(totals(a.key).revision, 2);
  assert.equal(totals(a.key).correction, start + 121999);
  validateEvaluation(db.raw);
});

test('stopped cursor preserves unsealed receipts and a new activation can preempt a future reservation', async (t) => {
  const { store, db, start, page, binding, register, run, totals } = await arrangement(t);
  const row = register(traffic());
  load(store, [bucket(row, start, 20)]);
  // The production page reactivation trigger gives a new binding. Exercise a
  // stopped same-binding partition independently of that ownership event.
  db.run('UPDATE m1_cursor SET due=NULL');
  startMonitoring(store, page, binding, start + 8 * minute);
  assert.equal(run(start + 120001), 'observed');
  assert.equal(totals(row.key).H, 1);
  assert.equal(db.get('SELECT 1 FROM m1_dirty'), undefined);
  db.run('UPDATE m1_cursor SET nextSlot=?,due=?', [start + 8 * minute, start + 10 * minute + 1]);
  startMonitoring(store, page, binding, start + 2 * minute);
  assert.equal(db.get<{ nextSlot: number }>('SELECT nextSlot FROM m1_cursor')!.nextSlot, start + 2 * minute);
  validateEvaluation(db.raw);
});

test('suspension and expired contracts do not create replay alerts or pin old unsealed slots', async (t) => {
  for (const shutdown of ['UPDATE source_registration SET suspended=1', 'UPDATE platforms SET until=1']) {
    const { store, db, start, register, run, advance } = await arrangement(t);
    const row = register(traffic());
    load(store, [bucket(row, start, 0, 20)]);
    db.run(shutdown);
    run(start + 6 * minute);
    for (const table of ['m1_slot', 'm1_minute', 'm1_day', 'staff_signal', 'investigation'])
      assert.equal(db.get('SELECT 1 FROM ' + table), undefined);
    advance(7 * day);
    cleanHistory(store);
    assert.equal(db.get('SELECT 1 FROM m1_cursor WHERE due IS NOT NULL'), undefined);
    assert.equal(db.get('SELECT 1 FROM m1_dirty'), undefined);
    validateEvaluation(db.raw);
  }
});

test('revised correction clocks follow dependency and page, including a leap day', async (t) => {
  const start = Date.UTC(2024, 1, 29, 23, 59);
  const { store, db, register, run, keys, page, binding } = await arrangement(t, undefined, start);
  const entry = register(traffic('entry'));
  const child = register(traffic('child'), { key: keys[1], dependsOn: [entry.key] });
  load(store, [bucket(entry, start, 0, 20, 121000), bucket(child, start, 20)]);
  run(start + 121000);
  for (const key of [entry.key, child.key, 'page']) {
    const month = monthHistory(store, page, binding, key, Date.UTC(2024, 1, 1));
    assert.equal(month.correction, start + 121000);
    assert.equal(month.D, 1);
    assert.equal(monthHistory(store, page, binding, key, Date.UTC(2024, 2, 1)).E, 0);
  }
  validateEvaluation(db.raw);
});

test('a pending correction allows only its last committed revised edition in the checkpoint', async (t) => {
  const { store, db, register, start, run } = await arrangement(t);
  const row = register(traffic());
  load(store, [bucket(row, start, 20)]);
  run(start + 120001);
  load(store, [bucket(row, start, 0, 20, 120002, 2)]);
  validateEvaluation(db.raw);
  db.run("UPDATE m1_minute SET raw=json_set(raw,'$.ownState','degraded') WHERE key=? AND edition='revised'", [row.key]);
  assert.throws(() => validateEvaluation(db.raw));
});

test('partial compaction preserves lower bounds from retained traffic evidence', async (t) => {
  const { store, db, register, start, run } = await arrangement(t);
  const row = register(traffic());
  load(store, [bucket(row, start, 20), bucket(row, start + minute, 20)]);
  run(start + 180001);
  db.run('DELETE FROM m1_slot WHERE slot=?', [start]);
  validateEvaluation(db.raw);
  db.run("UPDATE m1_day SET attempts=1,ok=1 WHERE key=? AND edition='revised'", [row.key]);
  assert.throws(() => validateEvaluation(db.raw));
});

test('resuming a suspended partition clears every unsealed receipt before the next activation', async (t) => {
  const { store, db, register, start, run } = await arrangement(t);
  const row = register(traffic());
  load(store, [bucket(row, start, 0, 20), bucket(row, start + minute, 0, 20)]);
  db.run('UPDATE source_registration SET suspended=1');
  db.run('UPDATE m1_cursor SET due=NULL');
  register(traffic('new'), { from: start + 3 * minute });
  run(start + 5 * minute + 1);
  assert.equal(db.get('SELECT 1 FROM m1_dirty'), undefined);
  assert.equal(db.get('SELECT 1 FROM investigation'), undefined);
  validateEvaluation(db.raw);
});

test('runner warnings are unique within a region, key, binding and slot', async (t) => {
  const { db, register, start, run } = await arrangement(t);
  register(gateway);
  run(start + 120001);
  const repeat =
    'INSERT INTO staff_signal(page,binding,key,generation,reason,opened,due,slot) SELECT page,binding,key,generation,reason,opened,due,slot FROM staff_signal WHERE 1 ON CONFLICT DO NOTHING';
  assert.equal(db.run(repeat).changes, 0);
  assert.equal(db.all('SELECT * FROM staff_signal').length, 2);
});
