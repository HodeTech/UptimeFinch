import { atTime } from '../src/release/reader-data/presentation.ts';
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { day, minute, Store } from '../src/release/core.ts';
import { publishOne } from '../src/release/publication.ts';
import { approvePublication, identity } from '../src/release/identity.ts';
import { reader } from './support/reader.ts';
import { validSnapshot } from '../src/release/public.ts';
import { pollUpdates } from '../src/release/reader-data/api-client.ts';
import type { Published } from '../src/release/reader-data/types.ts';
import { materialize } from '../src/release/reader-data/blocks-writer.ts';
import { Journal, reconcile } from '../src/release/subscribers/journal.ts';
import { validateEvaluation } from '../src/release/monitoring/evaluate.ts';
import { readBudget } from '../src/release/reader-data/budget.ts';
import { arrangement, bucket, gateway, traffic, load, vote } from './release-evaluate-fixture.ts';

const origin = 'https://status.example.com';
async function fixture(t: TestContext, at?: number) {
  const env = await arrangement(t, ['Web', 'API', 'Manual'], at);
  const { store, db, page, keys, principal } = env;
  const dir = mkdtempSync(tmpdir() + '/uf-projection-');
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const app = reader(dir, store.clock, store.config.hosts);
  const read = (path: string, etag?: string) =>
    app.request(origin + path, { headers: etag ? { 'If-None-Match': etag } : {} });
  const file = dir + '/status.example.com.json';
  const root = () => JSON.parse(readFileSync(file, 'utf8')) as Published;
  const snapshot = () => materialize(dir, root()) as Published;
  function post(text: string, at = store.now, kind = 'notice') {
    db.transaction(() => {
      const id = Number(
        db.run("INSERT INTO notices(page,service,kind,translations,at,edited) VALUES(?,'Web',?,?,?,?)", [
          page,
          kind,
          JSON.stringify({ en: text, tr: 'TR ' + text }),
          at,
          at,
        ]).lastInsertRowid
      );
      approvePublication(store, page, id, principal, false, [keys[0]!]);
      db.run('UPDATE pages SET dirty=1,version=version+1 WHERE id=?', [page]);
    });
  }
  const publish = () => assert.equal(publishOne(store, dir), true);
  return { ...env, app, read, dir, file, root, snapshot, post, publish };
}

test('HTML and v1 reevaluate leaf expiry without waiting for the writer and keep approved manual text', async (t) => {
  const { read, register, keys, run, advance, start, store, post, publish } = await fixture(t);
  const a = register(gateway);
  const b = register(traffic(), { key: keys[1] });
  load(store, [vote(a, start, 'a'), vote(a, start, 'b'), bucket(b, start, 20)]);
  run(start + 120001);
  publish();
  const first = await read('/v1/status'),
    home = await read('/');
  const etag = first.headers.get('ETag')!;
  assert.ok(etag);
  assert.equal((await read('/v1/status', etag)).status, 304);
  assert.equal(((await first.json()) as { state: string }).state, 'operational');
  assert.equal((await read('/v1/status?lang=tr', etag)).status, 200);
  assert.match(await home.text(), /id="measurements"/u);
  advance(123999);
  const newer = await read('/v1/status', etag);
  assert.equal(newer.status, 200);
  const state = (await newer.json()) as { components: { state: string }[]; state: string };
  assert.deepEqual(
    state.components.map((c) => c.state),
    ['unknown', 'operational', 'unknown']
  );
  assert.equal(state.state, 'unknown');
  assert.equal((await read('/', home.headers.get('etag')!)).status, 200);
  post('Manual impact', store.now, 'incident');
  publish();
  advance(56000);
  const stale = await read('/v1/status', etag);
  assert.equal(stale.headers.get('cache-control'), 'no-store');
  assert.match(await stale.text(), /"stale":true.*Manual impact/u);
  const html = await (await read('/')).text();
  assert.ok(html.indexOf('Manual impact') < html.indexOf('id="measurements"'));
  assert.doesNotMatch(html, /Uptime is not measured|evt-|target-one|runner-a/u);
});

test('a midnight correction changes only the archived UTC day, checkpoint rebuild preserves both editions', async (t) => {
  const { store, db, dir, register, run, start, snapshot, publish, post, read } = await fixture(
    t,
    Date.UTC(2026, 10, 30, 23, 59)
  );
  const reg = register(traffic());
  load(store, [bucket(reg, start, 0, 20)]);
  run(start + 120001);
  post('Window A', start, 'maintenance');
  post('Window B', start + minute, 'maintenance');
  publish();
  const original = snapshot();
  assert.equal(original.data.live[0]?.state, 'degraded');
  load(store, [bucket(reg, start, 20, 0, 121000, 2)]);
  assert.equal(run(start + 121000), 'revised');
  publish();
  const corrected = snapshot();
  assert.deepEqual(corrected.data.live, original.data.live);
  assert.equal(corrected.data.days.find((r) => r.key === reg.key)?.correction, start + 121000);
  const revised = corrected.data.days.find((r) => r.key === reg.key)!;
  assert.deepEqual([revised.state, revised.gap, revised.partial], ['operational', true, true]);
  assert.equal(corrected.data.through, 2);
  const response = await read('/history?lang=en&tz=Europe%2FIstanbul');
  assert.match(await response.text(), /Window B[\s\S]*Window A/u);
  const backup = dir + '/source.sqlite';
  db.run('VACUUM INTO ?', [backup]);
  const restored = new Store(backup, store.config, store.clock);
  t.after(() => restored.db.close());
  validateEvaluation(restored.db.raw);
  restored.db.run('UPDATE pages SET dirty=1');
  assert.ok(publishOne(restored, dir));
  assert.deepEqual(snapshot().data.days, corrected.data.days);
  assert.deepEqual(snapshot().data.reports, corrected.data.reports);
});

test('95 measured and 100 editorial days are bounded per plan and a removed projection cannot answer an old validator', async (t) => {
  const { store, db, page, binding, keys, start, post, publish, snapshot, read, root, dir } = await fixture(t);
  const key = keys[0]!;
  for (let i = 0; i < 100; i++) post('Publication ' + i, start - i * day);
  registerDayRows();
  function registerDayRows() {
    db.run('INSERT INTO m1_cursor(page,binding,nextSlot) VALUES(?,?,?)', [page, binding, start]);
    for (let i = 0; i < 95; i++)
      for (const edition of ['observed', 'revised']) {
        db.run(
          "INSERT INTO m1_day(page,binding,key,day,method,edition,D,G,H,U,ok,attempts,complete,probes,votes) VALUES(?,?,?,?,'M1',?,0,0,1440,0,0,0,0,1440,2880)",
          [page, binding, key, start - i * day, edition]
        );
      }
  }
  publish();
  assert.deepEqual([snapshot().data.days.length, snapshot().data.reports.length], [90, 90]);
  assert.ok(root().data.blocks?.length);
  const feed = (await (await read('/v1/updates')).json()) as { next: string };
  store.config.retention = [{ page, binding, revision: 'reviewed-r1', days: 365 }];
  db.run('UPDATE pages SET dirty=1');
  publish();
  const before = await read('/');
  assert.deepEqual([snapshot().data.days.length, snapshot().data.reports.length], [90, 100]);
  assert.equal((await read('/v1/updates?after=' + feed.next)).status, 410);
  const url = '/history?report=' + snapshot().data.reports.at(-1)!.id;
  assert.equal((await read(url)).status, 200);
  db.run("UPDATE platforms SET plan='launch'");
  assert.equal((await read('/v1/updates?after=' + feed.next)).status, 503);
  assert.equal((await read(url)).status, 503);
  publish();
  assert.equal((await read(url)).status, 404);
  assert.equal((await read('/v1/updates')).status, 404);
  assert.equal((await read('/v1/status')).status, 200);
  assert.deepEqual([snapshot().data.days.length, snapshot().data.reports.length], [90, 90]);
  db.run("UPDATE platforms SET plan='team'");
  publish();
  assert.equal((await read('/v1/updates?after=' + feed.next)).status, 410);
  const block = readdirSync(dir).find((name) => name.startsWith('.history-'))!;
  writeFileSync(dir + '/' + block, '[]');
  const cold = reader(dir, store.clock, store.config.hosts);
  assert.equal((await cold.request(origin + '/v1/status')).status, 503);
  db.run('UPDATE pages SET dirty=1');
  publish();
  assert.equal((await read('/', before.headers.get('etag')!)).status, 200);
});

test('independent polling over the real reader skips withdrawn revision 41, evicts 42 and restarts on rebound', async (t) => {
  const { store, db, dir, page, post, publish, read, snapshot, app, owner } = await fixture(t);
  const journal = new Journal(':memory:', store.clock, true);
  const cache = new DatabaseSync(':memory:');
  t.after(() => {
    journal.db.close();
    cache.close();
  });
  assert.ok(reconcile(store, journal));
  for (let i = 0; i < 40; i++) post('Copy ' + i, store.now - i * 1000);
  publish();
  const report = snapshot().data.reports.at(-1)!;
  const detail = '/history?lang=tr&report=' + report.id;
  assert.equal((await read(detail)).status, 200);
  const poll = () => pollUpdates(cache, origin, 'tr', async (req) => app.request(req));
  for (const expected of ['loading', 'loading', 'ready']) assert.equal((await poll()).state, expected);
  const claim = identity(store, page).alias;
  const command = { id: page, notice: '40', claim };
  assert.equal(
    (
      await owner.post('/manage', {
        ...command,
        version: '41',
        action: 'correct',
        text_en: 'Restricted',
        text_tr: 'Gizli',
      })
    ).status,
    303
  );
  publish();
  assert.equal(snapshot().data.through, 41);
  assert.equal(
    (await owner.post('/manage', { ...command, version: '42', action: 'withdraw', operation: 'w'.repeat(24) })).status,
    303
  );
  assert.equal((await read(detail)).status, 503);
  publish();
  assert.equal((await read(detail)).status, 404);
  assert.ok(readdirSync(dir).every((name) => !readFileSync(dir + '/' + name, 'utf8').includes('Restricted')));
  const latest = await poll();
  assert.ok(
    latest.state === 'ready' &&
      latest.through === 42 &&
      latest.reports.length === 39 &&
      !latest.reports.some((r) => r.report === report.id)
  );
  db.run("UPDATE pages SET proof='replacement'");
  assert.equal((await read('/v1/status')).status, 503);
  publish();
  assert.equal((await poll()).state, 'resync');
  assert.equal(snapshot().data.reports.length, 0);
});

test('rolling read windows are shared by status and updates and isolated by client', async (t) => {
  const { read, publish, app } = await fixture(t);
  publish();
  for (let i = 0; i < 30; i++) assert.equal((await read(i % 2 ? '/v1/status' : '/v1/updates')).status, 200);
  const limited = await read('/v1/status');
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get('Retry-After'), '10');
  assert.equal((await app.request(origin + '/v1/updates', { headers: { 'x-real-ip': '192.0.2.8' } })).status, 200);
  assert.equal((await app.request('https://private.example.org/v1/status')).status, 404);
  const limit = readBudget(1);
  for (let at = 0; at < 40000; at += 10000) for (let n = 0; n < 30; n++) assert.equal(limit('x', 'a', at), 0);
  assert.equal(limit('x', 'a', 40000), 20);
  assert.equal(limit('x', 'b', 40000), 0);
  assert.equal(limit('x', 'a', 60000), 0);
});

test('cached projections reclassify one expired grant, then remove inherited impact at target expiry', async (t) => {
  const { store, start, register, keys, run, advance, publish, read, current } = await fixture(t);
  const a = register(gateway);
  const b = register(traffic(), { key: keys[1], dependsOn: [a.key] });
  load(store, [vote(a, start, 'a', 'timeout'), vote(a, start, 'b', 'timeout'), bucket(b, start, 20)]);
  store.config.monitoring!.grants.find((g) => g.producer === 'runner-b')!.expires = start + 130000;
  store.config.monitoring!.targets[0]!.expires = start + 140000;
  run(start + 120001);
  publish();
  const tag = (await read('/v1/status')).headers.get('ETag')!;
  for (const [at, state] of [
    [130000, 'degraded'],
    [140000, 'unknown'],
  ] as const) {
    advance(start + at - store.now);
    const next = await read('/v1/status', tag);
    assert.equal(next.status, 200);
    const body = (await next.json()) as { components: { state: string }[] };
    assert.deepEqual(
      body.components.slice(0, 2).map((c) => c.state),
      [state, state]
    );
    assert.ok(current().items.every((i) => i.state === state));
  }
});

test('a new source without a first observation prevents an all-clear, a manual service stays outside the rollup', async (t) => {
  const { store, register, start, keys, run, publish, read, db, snapshot } = await fixture(t);
  const source = register(gateway);
  load(store, [vote(source, start, 'a'), vote(source, start, 'b')]);
  run(start + 120001);
  register(traffic(), { key: keys[1], from: start + 2 * minute });
  publish();
  assert.equal(((await (await read('/v1/status')).json()) as { state: string }).state, 'unknown');
  assert.equal(snapshot().data.live.length, 2);
  const incomplete = snapshot();
  incomplete.data.live.pop();
  assert.equal(validSnapshot(incomplete, incomplete.host), false);
  db.run('UPDATE source_registration SET ends=? WHERE key=?', [start + minute, source.key]);
  db.run('UPDATE pages SET dirty=1');
  publish();
  assert.equal(snapshot().data.components[0]?.active, false);
  assert.equal(snapshot().data.live.length, 1);
});

test('a stopped evaluator cannot leave a partial day green or erase a vote gap at page level', async (t) => {
  const { store, keys, start, register, run, publish, snapshot } = await fixture(t, Date.UTC(2026, 11, 19, 11));
  const a = register(gateway),
    b = register(traffic(), { key: keys[1] });
  load(store, [vote(a, start, 'a'), vote(a, start, 'b'), bucket(b, start, 20)]);
  run(start + 120001);
  publish();
  const s = snapshot();
  const today = (r: Published) => r.data.days.find((d) => d.key === 'page')!;
  assert.equal(today(s).state, 'operational');
  assert.equal(today(atTime(s, start + 180000)).gap, false);
  assert.equal(today(atTime(s, start + 180001)).state, 'unknown');
  assert.equal(today(atTime(s, start + 14 * 60 * minute)).gap, true);
  load(store, [vote(a, start + minute, 'a', 'timeout'), bucket(b, start + minute, 20)]);
  run(start + 180001);
  publish();
  assert.equal(today(snapshot()).gap, true);
  assert.equal(today(snapshot()).state, 'degraded');
});
test('long-running incident remains linked after count eviction, status preflight keeps incompatible copy off v1', async (t) => {
  const { owner, post, start, publish, snapshot, read, advance, app, store } = await fixture(t);
  post('Ongoing ' + 'a'.repeat(1000), start, 'incident');
  publish();
  const id = snapshot().data.reports[0]!.id;
  assert.equal((await read('/v1/status')).status, 503);
  assert.match(await (await owner.get('/page?id=p')).text(), /Status API needs review/u);
  for (let i = 1; i <= 512; i++) post('timeline ' + i, start + i);
  advance(1000);
  publish();
  assert.ok(snapshot().data.truncated);
  const cache = new DatabaseSync(':memory:');
  t.after(() => cache.close());
  const began = store.now;
  for (let n = 0; n < 27; n++) {
    const result = await pollUpdates(cache, origin, 'en', async (r) => app.request(r));
    if (n < 26) {
      assert.equal(result.state, 'loading');
      advance(result.waitSeconds * 1000);
    } else {
      assert.equal(result.state, 'ready');
      assert.equal(result.reports.length, 512);
    }
  }
  assert.ok(store.now - began < 20000);
  assert.match(await (await read('/history')).text(), /512 most recent/u);
  const link = '/history?lang=en&report=' + id;
  const detail = await (await read(link)).text();
  assert.match(detail, /Ongoing/u);
  assert.doesNotMatch(detail, /Corrected ·/u);
  post('Another update');
  publish();
  assert.doesNotMatch(await (await read(link)).text(), /Corrected ·/u);
});

import { issue } from './release-intake-fixture.ts';
test('grant rotations retain observed votes through continuous coverage only', async (t) => {
  const { store, page, binding, register, run, start, publish, read, advance } = await fixture(t);
  const a = register(gateway);
  load(store, [vote(a, start, 'a'), vote(a, start, 'b')]);
  const grants = store.config.monitoring!.grants;
  grants[0]!.expires = start + 140000;
  const next = issue(page, binding, 'runner-a', gateway.series, start + 130000).grant;
  next.revoked = start + 160000;
  grants.push(next);
  run(start + 120001);
  publish();
  const initial = await read('/v1/status');
  const etag = initial.headers.get('ETag')!;
  const state = async (r: Response) => ((await r.json()) as { state: string }).state;
  assert.equal(await state(initial), 'operational');
  advance(39998);
  assert.equal(await state(await read('/v1/status')), 'operational');
  advance(1);
  assert.equal(await state(await read('/v1/status', etag)), 'unknown');
});
test('an aborted staging write cannot backdate a publication receipt', async (t) => {
  const { db, store, advance, post, publish } = await fixture(t);
  post('First visible after retry');
  db.run(
    "CREATE TRIGGER abort_stage BEFORE UPDATE OF started ON projection_switch BEGIN SELECT RAISE(ABORT,'stage failed'); END"
  );
  assert.throws(publish, /stage failed/);
  db.run('DROP TRIGGER abort_stage');
  advance(30 * minute);
  publish();
  assert.equal(db.get<{ at: number }>('SELECT at FROM publication_receipt')?.at, store.now);
});

test('an interrupted generation is rebuilt on grant change and every exposed sequence keeps its first visibility', async (t) => {
  const { store, page, db, dir, advance, start, register, run, publish, post, snapshot } = await fixture(t);
  const source = register(gateway);
  load(store, [vote(source, start, 'a'), vote(source, start, 'b')]);
  run(start + 120001);
  const interrupt = () =>
    assert.throws(
      () =>
        publishOne(store, dir, () => {
          throw new Error('post-rename');
        }),
      /post-rename/u
    );
  const first = store.now;
  post('One');
  interrupt();
  assert.equal(snapshot().data.live[0]!.state, 'operational');
  advance(61000);
  const second = store.now;
  post('Two');
  interrupt();
  db.run('DELETE FROM projection_switch WHERE page=?', [page]);
  const fences = () =>
    db
      .all<{ started: number }>('SELECT started FROM publication_fence WHERE page=? ORDER BY seq', [page])
      .map((f) => f.started);
  assert.deepEqual(fences(), [first, second]);
  advance(61000);
  post('Three');
  interrupt();
  store.config.monitoring!.grants[0]!.revoked = store.now;
  db.run('UPDATE pages SET retry=0');
  publish();
  assert.deepEqual(fences(), []);
  assert.equal(snapshot().data.live[0]!.state, 'unknown');
  assert.deepEqual(
    db.all<{ at: number }>('SELECT at FROM publication_receipt WHERE page=? ORDER BY seq', [page]).map((f) => f.at),
    [first, second, store.now]
  );
});

test('crash between durable staging and rename cannot create a visibility fence', async (t) => {
  const { db, dir, advance, store, post, publish, file } = await fixture(t);
  post('Earlier');
  publish();
  const old = readFileSync(file);
  advance(1000);
  post('Unseen');
  assert.throws(() =>
    publishOne(store, dir, () => {
      throw new Error('staged');
    })
  );
  // Recreate the durable state just before rename: old file and marked intent.
  writeFileSync(file, old);
  advance(5 * minute);
  publish();
  assert.equal(db.get<{ at: number }>('SELECT at FROM publication_receipt WHERE seq=2')!.at, store.now);
});

test('continuous additions at the count limit allow a replacement, catchup and subsequent delta without a reset', async (t) => {
  const { store, app, advance, publish, post, snapshot } = await fixture(t);
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const poll = () => pollUpdates(db, origin, 'tr', async (r) => app.request(r));
  for (let n = 0; n < 512; n++) post('Update ' + n, store.now - 512 + n);
  publish();
  const epoch = snapshot().data.epoch;
  for (let n = 0; n < 27; n++) {
    const result = await poll();
    assert.equal(result.state, 'loading');
    advance(result.waitSeconds * 1000);
    if (n % 6 === 0) {
      post('New ' + n);
      publish();
    }
  }
  const ready = await poll();
  assert.equal(ready.state, 'ready');
  assert.equal(ready.reports.length, 512);
  assert.deepEqual(new Set(ready.reports.map((r) => r.report)), new Set(snapshot().data.reports.map((r) => r.id)));
  advance(30000);
  post('Newest');
  publish();
  assert.equal(snapshot().data.epoch, epoch);
  const latest = await poll();
  assert.equal(latest.state, 'ready');
  assert.equal(latest.reports.length, 512);
  assert.equal(latest.through, ready.through + 2);
  assert.ok(latest.reports.some((r) => r.report === snapshot().data.reports[0]!.id));
});

test('a page day acknowledges removed services without publishing their old labels or keys', async (t) => {
  const { register, store, run, start, db, keys, snapshot, read, publish } = await fixture(t);
  const a = register(gateway);
  load(store, [vote(a, start, 'a'), vote(a, start, 'b')]);
  run(start + 120001);
  db.run('UPDATE service SET retiredAt=? WHERE publicKey=?', [store.now, keys[0]!]);
  db.run("UPDATE pages SET settings=json_remove(settings,'$.services[0]'),dirty=1 WHERE id='p'");
  publish();
  const data = snapshot().data;
  assert.ok(data.days.some((d) => d.key === 'page' && d.includesRetired));
  assert.ok(!data.days.some((d) => d.key === keys[0]));
  const page = await (await read('/history?lang=en&view=measured')).text();
  assert.match(page, /Includes readings from services since removed/u);
  assert.ok(!page.includes(keys[0]!));
});

test('a paginated delta retains the old archive deadline through midnight until all removals are consumed', async (t) => {
  const midnight = Date.UTC(2026, 11, 1);
  const { read, advance, publish, post, store } = await fixture(t, midnight - 60000);
  post('expires tonight', midnight - 90 * day);
  for (let i = 1; i < 512; i++) post('Old ' + i, store.now - 512 + i);
  publish();
  const first = (await (await read('/v1/updates')).json()) as { next: string };
  for (let i = 0; i < 20; i++) post('New ' + i);
  publish();
  const next = (after: string) => read('/v1/updates?after=' + after);
  const batch = (await (await next(first.next)).json()) as { next: string; more: boolean };
  assert.equal(batch.more, true);
  const end = (await (await next(batch.next)).json()) as { next: string; more: boolean };
  assert.equal(end.more, false);
  advance(60000);
  post('New day');
  publish();
  assert.equal((await next(batch.next)).status, 410);
  assert.equal((await next(end.next)).status, 200);
});

test('a missing root preserves uncertain first exposure unless the rename is provably outstanding', async (t) => {
  for (const staged of [true, false]) {
    const { db, dir, advance, store, post, publish, file } = await fixture(t);
    post('First');
    const started = store.now;
    assert.throws(
      () =>
        publishOne(store, dir, () => {
          throw Error('interruption');
        }),
      /interruption/u
    );
    if (staged) writeFileSync(file + '.tmp', readFileSync(file));
    rmSync(file);
    advance(121 * minute);
    publish();
    assert.equal(
      db.get<{ at: number }>('SELECT at FROM publication_receipt WHERE seq=1')!.at,
      staged ? store.now : started
    );
  }
});
