import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { existsSync, writeFileSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { randomToken, sha256Hex } from '../src/lib/crypto.ts';
import { Database } from '../src/db/database.ts';
import { day, migrationsForRelease, Store } from '../src/release/core.ts';
import { approvePublication, identity, services } from '../src/release/identity.ts';
import { messages, publishOne } from '../src/release/publication.ts';
import { Journal, journalMigrations, reconcile } from '../src/release/subscribers/journal.ts';
import { archive, cleanArchive, validateArchive } from '../src/release/reader-data/archive.ts';
import { editorialPage } from '../src/release/reader-data/archive-editor.ts';
import { withdrawReport } from '../src/release/reader-data/archive-restrictions.ts';
import { materialize } from '../src/release/reader-data/blocks-writer.ts';
import { prefix } from '../src/release/reader-data/blocks.ts';
import { updates } from '../src/release/reader-data/api-feed.ts';
import type { Published } from '../src/release/reader-data/types.ts';
import { release } from './support/release.ts';

const host = 'status.example.com';
function seed(db: Database, owner: string, now: number, page = 'p', domain = 'example.com') {
  const settings = {
    version: 1,
    host: 'status.' + domain,
    title: 'Example',
    color: 'forest',
    services: ['Web'],
    languages: ['en', 'tr'],
    primary: 'en',
    plan: 'team',
  };
  db.run(`INSERT INTO platforms VALUES(?,?,'team',?,?)`, [domain, owner, now + day, now + day]);
  db.run(
    `INSERT INTO pages(id,owner,domain,host,settings,state,proof,verified,updated,dirty) VALUES(?,?,?,?,?,'active','proof',?,?,1)`,
    [page, owner, domain, settings.host, JSON.stringify(settings), now, now]
  );
}

async function fixture(t: TestContext) {
  const env = release(t);
  const owner = await env.signIn('management', 'owner@one.test');
  const { store } = env;
  const { db } = store;
  const dir = mkdtempSync(tmpdir() + '/uf-archive-');
  const journal = new Journal(':memory:', store.clock, true);
  t.after(() => {
    journal.db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  assert.ok(reconcile(store, journal));
  seed(db, owner.principal, store.now);
  seed(db, owner.principal, store.now, 'b', 'example.org');
  store.config.hosts = [host, 'status.example.org'];
  const { alias: claim, binding } = identity(store, 'p');
  const version = () => String(db.get<{ version: number }>("SELECT version FROM pages WHERE id='p'")!.version);
  const command = (action: string, fields: Record<string, string> = {}) => ({
    id: 'p',
    claim,
    action,
    operation: randomToken(18),
    version: version(),
    ...fields,
  });
  const save = (fields: Record<string, string> = {}) =>
    owner.post(
      '/manage',
      command('publish', { service: 'Web', kind: 'notice', text_en: 'Impact', text_tr: 'Etki', ...fields })
    );
  const data = () => archive(store, 'p', binding, ['en', 'tr'], 90);
  const path = dir + '/' + host + '.json';
  const snapshot = () => materialize(dir, JSON.parse(readFileSync(path, 'utf8'))) as Published;
  return { ...env, owner, journal, dir, db, binding, claim, command, save, data, path, snapshot };
}

test('an older report is corrected at sequence 41, withdrawn at 42 and erased across an interrupted switch and restore', async (t) => {
  const { owner, store, db, journal, dir, binding, command, save, path, snapshot, advance } = await fixture(t);
  for (let i = 1; i <= 40; i++) {
    assert.equal((await save({ text_en: 'Copy ' + i, text_de: 'Private ' + i })).status, 303);
    advance(1000);
  }
  while (publishOne(store, dir)) {}
  const initial = snapshot();
  const report = initial.data.reports.at(-1)!;
  assert.equal(initial.data.through, 40);
  assert.equal(initial.data.reports.length, 40);
  assert.match(report.id, /^r[a-f0-9]{32}$/u);
  assert.deepEqual(report.translations, { en: 'Copy 1', tr: 'Etki' });
  assert.equal(initial.items.length, 30);
  const before = editorialPage(store, 'p').next!;
  const older = await (await owner.get('/page?id=p&lang=tr&before=' + before)).text();
  assert.match(older, /Bu duyuruyu kaldır/u);
  assert.match(older, /name="notice" value="1"/u);
  assert.match(older, /GET \/v1\/updates\?lang=tr/u);
  const poll = updates(initial, 'tr', store.now, 20, new URLSearchParams());
  assert.ok(typeof poll === 'object' && 'next' in poll);
  const resume = new URLSearchParams({ after: poll.next });
  const checkpoint = dir + '/checkpoint.sqlite';
  db.run('VACUUM INTO ?', [checkpoint]);
  const correction = command('correct', { notice: '1', text_en: 'Corrected copy', text_tr: 'Düzeltme' });
  assert.equal((await owner.post('/manage', correction)).status, 303);
  assert.equal((await owner.post('/manage', correction)).status, 303);
  assert.throws(() =>
    publishOne(store, dir, () => {
      throw Error('simulated interruption');
    })
  );
  const revised = snapshot();
  const latest = revised.data.reports.at(-1)!;
  assert.equal(revised.data.through, 41);
  assert.equal(latest.id, report.id);
  assert.equal(latest.corrected, store.now);
  assert.equal(latest.published, report.published);
  assert.equal(latest.revision, 2);
  assert.notEqual(latest.event, report.event);
  assert.ok(db.get("SELECT 1 FROM projection_switch WHERE page='p'"));
  const withdrawal = command('withdraw', { notice: '1' });
  assert.equal((await owner.post('/manage', withdrawal)).status, 303);
  assert.equal(existsSync(path), false);
  assert.ok(readdirSync(dir).every((f) => !f.startsWith(prefix(host))));
  assert.ok(existsSync(dir + '/status.example.org.json'));
  assert.equal(db.get("SELECT 1 FROM projection_switch WHERE page='p'"), undefined);
  assert.equal((await owner.post('/manage', withdrawal)).status, 303);
  assert.equal((await owner.post('/manage', { ...withdrawal, notice: '2' })).status, 409);
  assert.equal(
    (await owner.post('/manage', command('correct', { notice: '1', text_en: 'Retry', text_tr: 'Yeniden' }))).status,
    409
  );
  assert.equal(journal.db.all('SELECT * FROM editorial_withdrawal').length, 1);
  assert.ok(publishOne(store, dir));
  const final = snapshot();
  assert.equal(final.data.reports.length, 39);
  assert.doesNotMatch(JSON.stringify(final), /Corrected copy|Düzeltme|Private /u);
  const delta = updates(final, 'tr', store.now, 20, resume);
  assert.ok(typeof delta === 'object' && 'events' in delta);
  assert.deepEqual(delta.events, [{ sequence: 42, report: report.id, revision: 3, action: 'remove' }]);
  assert.equal(delta.through, 42);
  assert.equal(db.get('SELECT 1 FROM fanout'), undefined);
  assert.throws(() => db.run("UPDATE notices SET translations='{}x' WHERE id=1"));
  assert.throws(() => db.run('UPDATE archive_report SET removed=NULL WHERE notice=1'));
  validateArchive(db.raw);

  const restored = new Store(checkpoint, store.config, store.clock);
  t.after(() => restored.db.close());
  const read = () => archive(restored, 'p', binding, ['en', 'tr'], 90);
  assert.throws(read);
  restored.db.run('UPDATE archive_head SET epoch=lower(hex(randomblob(16)))');
  assert.ok(reconcile(restored, journal));
  assert.ok(reconcile(restored, journal));
  const replay = read();
  assert.notEqual(replay.epoch, initial.data.epoch);
  assert.deepEqual(replay.reports, final.data.reports);
  assert.deepEqual(replay.changes, final.data.changes);
  assert.ok(restored.db.get("SELECT 1 FROM notices WHERE id=1 AND translations='{}'"));
  assert.equal(restored.db.all("SELECT 1 FROM events WHERE action='withdraw'").length, 1);
  validateArchive(restored.db.raw);
});

test('translation edits use the archive sequence only, authority and the current binding govern removal retries', async (t) => {
  const { owner, store, db, signIn, command, save, data, advance } = await fixture(t);
  const editor = await signIn('management', 'other@one.test');
  const viewer = await signIn('management', 'customer@one.test');
  db.run("INSERT INTO members VALUES('p',?,'editor'),('p',?,'viewer')", [editor.principal, viewer.principal]);
  assert.equal((await save({ kind: 'incident' })).status, 303);
  advance(1000);
  const first = data();
  const translate = command('correct', { notice: '1', text_en: 'Impact', text_tr: 'Kesinti' });
  assert.equal((await editor.post('/manage', translate)).status, 303);
  const changed = data();
  assert.equal(changed.through, 2);
  assert.equal(changed.reports[0]!.revision, 2);
  assert.equal(changed.reports[0]!.translations.tr, 'Kesinti');
  assert.equal(changed.reports[0]!.id, first.reports[0]!.id);
  assert.equal(changed.changes.length, 1);
  assert.equal(db.all('SELECT 1 FROM publication_event').length, 1);
  assert.equal((await save({ kind: 'resolved' })).status, 303);
  const withdraw = command('withdraw', { notice: '2' });
  assert.equal((await viewer.post('/manage', withdraw)).status, 403);
  assert.doesNotMatch(await (await viewer.get('/page?id=p')).text(), /value="withdraw"|GET \/v1\/updates/u);
  assert.equal((await editor.post('/manage', { ...withdraw, notify: 'on' })).status, 400);
  assert.equal((await editor.post('/manage', { ...withdraw, version: '1' })).status, 409);
  assert.equal((await editor.post('/manage', { ...withdraw, claim: identity(store, 'b').alias })).status, 409);
  assert.equal((await editor.post('/manage', withdraw)).status, 303);
  assert.deepEqual(messages(store, 'p')[0]?.current, []);
  db.run("DELETE FROM members WHERE role='editor'");
  assert.equal((await editor.post('/manage', withdraw)).status, 403);
  const prior = data();
  db.run("UPDATE platforms SET plan='launch' WHERE domain='example.com'");
  assert.notEqual(data().epoch, prior.epoch);
  assert.doesNotMatch(await (await owner.get('/page?id=p')).text(), /GET \/v1\/updates/u);
  db.run("UPDATE pages SET proof='fresh' WHERE id='p'");
  assert.throws(data);
  const rebound = identity(store, 'p');
  const clean = archive(store, 'p', rebound.binding, ['en', 'tr'], 90);
  assert.equal(clean.through, 0);
  assert.deepEqual(clean.reports, []);
  assert.equal((await owner.post('/manage', withdraw)).status, 409);
  assert.equal((await owner.get('/page?id=p&before=' + prior.reports[0]!.id)).status, 404);
  assert.equal((await owner.post('/manage', command('withdraw', { notice: '1', claim: rebound.alias }))).status, 409);
});

test('confirming unchanged stale public text advances the archive exactly once, without delivery', async (t) => {
  const { store, owner, db, save, command, data, advance } = await fixture(t);
  assert.equal((await save({ text_de: 'Hinweis' })).status, 303);
  db.run(`UPDATE notices SET stale='["tr","de"]' WHERE id=1`);
  const before = data();
  assert.equal(before.reports[0]!.translations.tr, undefined);
  advance(1000);
  const review = (extra = {}) =>
    owner.post(
      '/manage',
      command('correct', {
        notice: '1',
        text_en: 'Impact',
        text_tr: 'Etki',
        confirm_tr: 'on',
        ...extra,
      })
    );
  assert.equal((await review()).status, 303);
  const after = data();
  assert.equal(after.through, before.through + 1);
  assert.equal(after.reports[0]!.revision, 2);
  assert.notEqual(after.reports[0]!.event, before.reports[0]!.event);
  assert.equal(after.reports[0]!.corrected, store.now);
  assert.equal(after.reports[0]!.translations.tr, 'Etki');
  assert.equal((await review({ confirm_de: 'on' })).status, 303);
  assert.deepEqual(data(), after);
  assert.equal(db.all('SELECT 1 FROM publication_event').length, 1);
  assert.equal(db.get('SELECT 1 FROM fanout'), undefined);
});
test('a failure between independent commits fences re-publication until the journal replays', async (t) => {
  const { owner, store, journal, db, data, save } = await fixture(t);
  assert.equal((await save()).status, 303);
  const operation = randomToken(18);
  assert.throws(
    () =>
      db.transaction(() => {
        db.run("INSERT INTO publication_command VALUES('p',?,?,?,?)", [
          owner.principal,
          operation,
          'a'.repeat(64),
          store.now,
        ]);
        withdrawReport(store, 'p', host, owner.principal, operation, 1);
        throw Error('rollback');
      }),
    /rollback/u
  );
  assert.throws(data);
  assert.ok(reconcile(store, journal));
  assert.equal(data().reports.length, 0);
  assert.equal(data().through, 2);
  assert.ok(reconcile(store, journal));
  assert.equal(data().through, 2);
  assert.throws(() => journal.db.run('DELETE FROM editorial_withdrawal'));
  validateArchive(db.raw);
});

function bulk(store: Store, owner: string, count: number, spacing: number) {
  const key = services(store, 'p')[0]!.publicKey;
  store.db.transaction(() => {
    for (let i = 0; i < count; i++) {
      const at = store.now - (count - i - 1) * spacing;
      const notice = store.db.run(
        `INSERT INTO notices(page,service,kind,translations,at,edited)
      VALUES('p','Web','notice','{"en":"Routine","tr":"Duyuru"}',?,?)`,
        [at, at]
      );
      approvePublication(store, 'p', Number(notice.lastInsertRowid), owner, false, [key]);
    }
  });
}
test('UTC visibility is distinct from retention, sequence replay and count eviction are bounded per binding', async (t) => {
  const { owner, store, db, data, binding } = await fixture(t);
  bulk(store, owner.principal, 100, day);
  assert.equal(data().reports.length, 90);
  const extended = archive(store, 'p', binding, ['en', 'tr'], 365);
  assert.equal(extended.reports.length, 100);
  const reduced = data();
  assert.equal(reduced.reports[0]!.published, store.now);
  assert.equal(reduced.reports.at(-1)!.published, store.now - 89 * day);
  assert.notEqual(reduced.epoch, extended.epoch);
  assert.notEqual(reduced.epoch, archive(store, 'p', binding, ['tr'], 90).epoch);
  const p = data();
  bulk(store, owner.principal, 950, 0);
  const capped = data();
  assert.equal(capped.epoch, p.epoch);
  assert.equal(capped.reports.length, 512);
  const evicted = p.reports.filter((r) => !capped.reports.some((v) => v.id === r.id));
  assert.equal(capped.through, 1050 + evicted.length);
  assert.equal(capped.floor, capped.through - 1024);
  const eligible = db.get<{ n: number }>(
    'SELECT count(*) n FROM archive_report WHERE page=? AND binding=? AND sequence>? AND inWindow=1',
    ['p', binding, capped.floor]
  )!.n;
  assert.equal(capped.changes.length, eligible + evicted.length);
  assert.deepEqual(
    new Set(capped.changes.filter((c) => c.action === 'remove').map((c) => c.report)),
    new Set(evicted.map((r) => r.id))
  );
  assert.ok(capped.changes.every((c, i, a) => !i || a[i - 1]!.sequence < c.sequence));
  assert.ok(capped.reports.every((r, i, a) => !i || a[i - 1]!.id > r.id));
  assert.equal(capped.epoch, data().epoch);
  assert.equal(archive(store, 'b', identity(store, 'b').binding, ['en', 'tr'], 90).through, 0);
  validateArchive(db.raw);
  db.run("UPDATE archive_head SET through=0 WHERE page='p'");
  assert.throws(() => validateArchive(db.raw));
});

test('retention clears closed bodies in bounded batches and preserves only open impact past 400 UTC days', async (t) => {
  const { owner, db, store, data, save, advance } = await fixture(t);
  bulk(store, owner.principal, 102, 0);
  assert.equal((await save({ kind: 'incident' })).status, 303);
  advance(400 * day - 1);
  assert.equal(cleanArchive(store), 0);
  advance(1);
  assert.equal(data().reports.length, 0);
  assert.equal(cleanArchive(store), 100);
  assert.equal(cleanArchive(store), 2);
  assert.equal(cleanArchive(store), 0);
  assert.equal(db.all('SELECT 1 FROM archive_report WHERE compacted IS NOT NULL').length, 102);
  assert.equal(db.all("SELECT 1 FROM notices WHERE translations='{}'").length, 102);
  assert.deepEqual(
    messages(store, 'p').map((n) => n.kind),
    ['incident']
  );
  const id = db.run(
    `INSERT INTO notices(page,service,kind,translations,at,edited)
    VALUES('p','Web','resolved','{"en":"Recovered","tr":"Çözüldü"}',?,?)`,
    [store.now, store.now]
  ).lastInsertRowid;
  approvePublication(store, 'p', Number(id), owner.principal, false, [services(store, 'p')[0]!.publicKey]);
  advance(day);
  assert.equal(cleanArchive(store), 1);
  assert.deepEqual(
    messages(store, 'p').map((n) => n.kind),
    ['resolved']
  );
  validateArchive(db.raw);
});

test('an earlier untranslated report must be reviewed before adding a language and disabling a language revokes its projection', async (t) => {
  const { owner, store, save, advance, command, dir, path, snapshot } = await fixture(t);
  assert.equal((await save()).status, 303);
  for (let i = 0; i < 30; i++) {
    advance(1000);
    assert.equal((await save({ text_de: 'Hinweis' })).status, 303);
  }
  const languages = async (de: boolean) => {
    const screen = async () => (await owner.get('/languages?id=p')).text();
    const field = (html: string, name: string) =>
      new RegExp('name="' + name + '" value="([^"]+)"', 'u').exec(html)![1]!;
    const controls = (html: string) => ({
      id: 'p',
      claim: field(html, 'claim'),
      expectedRevision: field(html, 'expectedRevision'),
      operation: field(html, 'operation'),
    });
    assert.equal(
      (
        await owner.post('/languages', {
          ...controls(await screen()),
          action: 'draft',
          primary: 'en',
          show_en: 'on',
          show_tr: 'on',
          ...(de ? { show_de: 'on', share_de: 'on' } : {}),
        })
      ).status,
      303
    );
    const preview = await screen();
    return owner.post('/languages', {
      ...controls(preview),
      action: 'apply',
      preview: field(preview, 'preview'),
      review_en: 'on',
      review_tr: 'on',
      ...(de ? { review_de: 'on' } : {}),
    });
  };
  const missing = await languages(true);
  assert.equal(missing.status, 422);
  assert.match(await missing.text(), /Deutsch · Update #1 · v1 · Web · Missing translation/u);
  assert.equal(
    (
      await owner.post(
        '/manage',
        command('correct', { notice: '1', text_en: 'Impact', text_tr: 'Etki', text_de: 'Hinweis' })
      )
    ).status,
    303
  );
  assert.equal((await languages(true)).status, 303);
  while (publishOne(store, dir)) {}
  const multilingual = snapshot();
  assert.ok(multilingual.data.reports.every((r) => r.translations.de === 'Hinweis'));
  assert.equal((await languages(false)).status, 303);
  assert.equal(existsSync(path), false);
  assert.ok(publishOne(store, dir));
  assert.doesNotMatch(JSON.stringify(snapshot()), /Hinweis/u);
  assert.notEqual(snapshot().data.epoch, multilingual.data.epoch);
});

test('journal outage holds a new removal while manual publication remains available after reconciliation', async (t) => {
  const { owner, store, journal, db, save, command, dir, snapshot } = await fixture(t);
  assert.equal((await save()).status, 303);
  journal.db.close();
  const withdrawal = command('withdraw', { notice: '1' });
  assert.equal((await owner.post('/manage', withdrawal)).status, 503);
  assert.equal(db.get('SELECT 1 FROM publication_command WHERE operation=?', [withdrawal.operation]), undefined);
  assert.equal((await save()).status, 303);
  while (publishOne(store, dir)) {}
  assert.equal(snapshot().data.reports.length, 2);
});

test('populated v7 and v2 journals upgrade once without issuing any notifications', (t) => {
  const { store } = release(t);
  const dir = mkdtempSync(tmpdir() + '/uf-archive-v7-');
  const previous = new Database(dir + '/old', migrationsForRelease.slice(0, 7), store.clock);
  previous.run('INSERT INTO authority VALUES(1,?)', [store.hash('store', 'release')]);
  previous.run("INSERT INTO principals VALUES('a','management','a','x',0)");
  seed(previous, 'a', store.now);
  previous.run(
    `INSERT INTO notices(page,service,kind,translations,at,edited)
   VALUES('p','Web','notice','{"en":"Routine","tr":"Duyuru"}',?,?)`,
    [store.now - 1, store.now]
  );
  previous.run('INSERT INTO notice_scope SELECT page,1,publicKey,0 FROM service');
  previous.run(
    `INSERT INTO publication_event(page,eventId,revision,binding,seq,approvedAt,actor,scope,kind,report,category,notify)
    SELECT s.page,1,1,i.binding,1,?,'a',json_array(s.publicKey),'notice',1,'incident',0 FROM service s JOIN page_identity i USING(page)`,
    [store.now]
  );
  previous.run('UPDATE page_identity SET allocated=1');
  previous.run('VACUUM INTO ?', [dir + '/second']);
  previous.close();
  const v2 = new Database(dir + '/journal', journalMigrations.slice(0, 2), store.clock);
  v2.run('INSERT INTO marker VALUES(?)', [randomToken()]);
  v2.close();
  const upgraded = new Store(dir + '/old', store.config, store.clock);
  const visible = JSON.parse(
    upgraded.db.get<{ appearance: string }>('SELECT appearance FROM brand_visible WHERE page=?', ['p'])!.appearance
  );
  assert.deepEqual(visible.languages, ['en', 'tr']);
  assert.equal(visible.brand.title, 'Example');
  assert.equal(visible.catalog[0].label, 'Web');
  const journal = new Journal(dir + '/journal', store.clock);
  t.after(() => {
    journal.db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  assert.ok(reconcile(upgraded, journal));
  const before = archive(upgraded, 'p', 1, ['en', 'tr'], 90);
  assert.equal(before.through, 1);
  assert.equal(before.reports[0]!.corrected, store.now);
  assert.equal(upgraded.db.all('SELECT 1 FROM delivery_intent').length, 0);
  validateArchive(upgraded.db.raw);
  upgraded.db.close();
  const current = new Store(dir + '/old', store.config, store.clock);
  assert.ok(reconcile(current, journal));
  assert.deepEqual(archive(current, 'p', 1, ['en', 'tr'], 90), before);
  const op = randomToken(18);
  current.db.transaction(() => {
    current.db.run("INSERT INTO publication_command VALUES('p','a',?,?,?)", [op, '1'.repeat(64), store.now]);
    withdrawReport(current, 'p', host, 'a', op, 1);
  });
  current.db.close();
  const restored = new Store(dir + '/second', store.config, store.clock);
  assert.ok(reconcile(restored, journal));
  const clean = archive(restored, 'p', 1, ['en', 'tr'], 90);
  assert.equal(clean.changes[0]?.report, before.reports[0]?.id);
  assert.equal(clean.changes[0]?.action, 'remove');
  assert.deepEqual(clean.reports, []);
  restored.db.close();
});

test('the same authenticated publisher can remove text after subscription or host authority ends without regaining write authority', async (t) => {
  const { store, owner, db, save, command, signIn } = await fixture(t);
  const editor = await signIn('management', 'other@one.test');
  db.run("INSERT INTO members VALUES('p',?,'editor')", [editor.principal]);
  for (let i = 0; i < 3; i++) assert.equal((await save()).status, 303);
  db.run("UPDATE platforms SET until=? WHERE domain='example.com'", [store.now]);
  assert.equal((await save()).status, 403);
  assert.match(await (await owner.get('/page?id=p')).text(), /value="withdraw"/u);
  const receipt = await owner.post('/manage', command('withdraw', { notice: '1' }));
  assert.equal(receipt.status, 303);
  assert.match(receipt.headers.get('location')!, /withdrawn=1/u);
  const acknowledgement = async (value: string) =>
    (await owner.get('/page?id=p&lang=en&withdrawn=' + encodeURIComponent(value))).text();
  assert.match(await acknowledgement('1'), /<p role="status">Update withdrawn<\/p>/u);
  for (const other of ['2', '01', 'unknown', '9007199254740992']) {
    assert.doesNotMatch(await acknowledgement(other), /Update withdrawn/u);
  }
  db.run("UPDATE platforms SET until=? WHERE domain='example.com'", [store.now + day]);
  db.run("UPDATE pages SET verified=0 WHERE id='p'");
  assert.equal((await editor.post('/manage', command('withdraw', { notice: '2' }))).status, 303);
  db.run("UPDATE pages SET verified=? WHERE id='p'", [store.now]);
  store.config.hosts = [];
  assert.equal((await editor.post('/manage', command('withdraw', { notice: '3' }))).status, 303);
  assert.equal(db.get("SELECT 1 FROM notices WHERE translations<>'{}'"), undefined);
});

test('a cold restore with an unpaired journal withholds private messages and mutations through reconciliation', async (t) => {
  const { store, db, save, dir, journal } = await fixture(t);
  assert.equal((await save()).status, 303);
  db.run('VACUUM INTO ?', [dir + '/cold']);
  const copy = new Store(dir + '/cold', store.config, store.clock);
  t.after(() => copy.db.close());
  assert.throws(() => messages(copy, 'p'));
  assert.ok(reconcile(copy, journal));
  assert.equal(messages(copy, 'p').length, 1);
});

test('an initial overflow and a later eviction both re-enter after withdrawal without a false editorial correction', async (t) => {
  const { store, owner, db, data, binding, advance, command, save } = await fixture(t);
  bulk(store, owner.principal, 513, 1000);
  const initial = data();
  const oldest = db.get<{ report: string }>('SELECT report FROM archive_report WHERE notice=1')!.report;
  assert.equal(initial.reports.length, 512);
  const withdraw = async (notice: string) =>
    assert.equal((await owner.post('/manage', command('withdraw', { notice }))).status, 303);
  await withdraw('513');
  const filled = data();
  assert.equal(filled.epoch, initial.epoch);
  assert.equal(filled.reports.at(-1)?.id, oldest);
  assert.ok(filled.changes.some((c) => c.report === oldest && c.action !== 'remove' && c.sequence > initial.through));
  advance(1);
  assert.equal((await save()).status, 303);
  const overflow = data();
  assert.equal(overflow.epoch, initial.epoch);
  assert.equal(overflow.changes.at(-1)?.action, 'remove');
  assert.equal(overflow.changes.at(-1)?.report, oldest);
  await withdraw('514');
  const restored = data();
  assert.equal(restored.epoch, initial.epoch);
  assert.equal(restored.reports.at(-1)?.id, oldest);
  assert.equal(restored.reports.at(-1)?.corrected, null);
  assert.notEqual(restored.reports.at(-1)?.event, filled.reports.at(-1)?.event);
  assert.ok(
    restored.changes.some((c) => c.report === oldest && c.sequence > overflow.through && c.action !== 'remove')
  );
  store.config.retention = [{ page: 'p', binding, revision: 'r1', days: 365 }];
  const extended = () => archive(store, 'p', binding, ['en', 'tr'], 365);
  const a = extended();
  store.config.retention[0]!.revision = 'r2';
  const b = extended();
  assert.notEqual(a.epoch, b.epoch);
  assert.equal(b.epoch, extended().epoch);
  validateArchive(db.raw);
});

test('v8 fences and an interrupted switch preserve individual first exposure times across v9', (t) => {
  const { store } = release(t);
  const dir = mkdtempSync(tmpdir() + '/uf-fence-');
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const old = new Database(dir + '/v8', migrationsForRelease.slice(0, 8), store.clock);
  old.run('INSERT INTO authority VALUES(1,?)', [store.hash('store', 'release')]);
  old.run("INSERT INTO principals VALUES('a','management','a','x',0)");
  seed(old, 'a', store.now);
  for (let id = 1; id <= 3; id++) {
    old.run(
      `INSERT INTO notices(page,service,kind,translations,at,edited) VALUES('p','Web','notice','{"en":"Text","tr":"Metin"}',?,?)`,
      [store.now, store.now]
    );
    old.run('INSERT INTO notice_scope SELECT page,?,publicKey,0 FROM service', [id]);
    old.run(
      `INSERT INTO publication_event(page,eventId,revision,binding,seq,approvedAt,actor,scope,kind,report,category,notify)
      SELECT s.page,?,1,i.binding,?,?,'a',json_array(s.publicKey),'notice',?,'incident',0 FROM service s JOIN page_identity i USING(page)`,
      [id, id, store.now, id]
    );
  }
  old.run('UPDATE page_identity SET allocated=3');
  old.run("INSERT INTO publication_fence VALUES('p',1,'[1,2]',?)", [store.now + 1]);
  old.run(`INSERT INTO projection_switch VALUES('p',1,1,'{"binding":1}','[2,3]',?)`, [store.now + 2]);
  old.close();
  const current = new Store(dir + '/v8', store.config, store.clock);
  const { db } = current;
  db.run("DELETE FROM projection_switch WHERE page='p'");
  assert.deepEqual(
    db
      .all<{ seq: number; started: number }>('SELECT seq,started FROM publication_fence ORDER BY seq')
      .map((x) => [x.seq, x.started - store.now]),
    [
      [1, 1],
      [2, 1],
      [3, 2],
    ]
  );
  validateArchive(db.raw);
  db.close();
});

test('a populated v9 checkpoint reconciles a pending v3 withdrawal and holds removed languages on upgrade', (t) => {
  const { store } = release(t);
  const ownerInvite = store.config.customers?.find((row) => row.domain === 'example.com' && row.access === 'owner');
  if (ownerInvite) ownerInvite.email = 'a@one.test';
  const dir = mkdtempSync(tmpdir() + '/uf-upgrade-');
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = dir + '/platform.sqlite';
  const now = store.now;
  const db = new Database(file, migrationsForRelease.slice(0, 9), store.clock);
  const anchor = randomToken();
  db.run('INSERT INTO authority VALUES(1,?)', [store.hash('store', 'release')]);
  db.run('INSERT INTO sender_control(id,anchor) VALUES(1,?)', [store.hash('subscriber-journal', anchor)]);
  db.run("INSERT INTO principals VALUES('a','management','a@one.test',?,0)", [store.seal('factor/a', 'A'.repeat(32))]);
  db.run("INSERT INTO trial_history VALUES('pilot','example.com',?)", [now - 14 * day]);
  seed(db, 'a', now);
  db.run(`INSERT INTO notices(page,service,kind,translations,at,edited)
    VALUES('p','Web','notice','{"en":"Private after withdrawal","tr":"Duyuru"}',?,?)`, [now, now]);
  db.run('INSERT INTO notice_scope SELECT page,1,publicKey,0 FROM service');
  db.run(`INSERT INTO publication_event(page,eventId,revision,binding,seq,approvedAt,actor,scope,kind,report,category,notify)
    SELECT s.page,1,1,i.binding,1,?,'a',json_array(s.publicKey),'notice',1,'incident',0 FROM service s JOIN page_identity i USING(page)`, [now]);
  db.run('UPDATE page_identity SET allocated=1,visible=1');
  db.run("INSERT INTO publication_receipt VALUES('p',1,?,?)", [now, sha256Hex('published')]);
  const { report } = db.get<{ report: string }>('SELECT report FROM current_archive')!;
  for (const locale of ['de', 'tr']) {
    const email = locale + '@example.invalid';
    const lookup = store.hash('address/p', email);
    db.run("INSERT INTO enrollment(generation,page,binding,lookup,verified,manage) VALUES(?,'p',1,?,?,?)",
      [locale, lookup, now, randomToken()]);
    db.run('INSERT INTO destination VALUES(?,?)', [locale, store.seal('destination/' + locale, email)]);
    const choices = (lang: string) => JSON.stringify({ locale: lang, all: true, keys: [], incident: true, maintenance: true, policy: '1' });
    db.run('INSERT INTO preference VALUES(?,1,0,?,?,?),(?,2,1,?,?,?)',
      [locale, choices('en'), now, now, locale, choices(locale), now, now]);
    db.run("INSERT INTO challenge VALUES(?,'p',1,?,?,?,?,?,?,?)",
      [locale, lookup, store.seal('challenge/' + locale, email), randomToken(), choices(locale), now, now + day, locale]);
    db.run(`INSERT INTO delivery_intent(id,domain,page,binding,challenge,due,created,expires)
      VALUES(?,'example.com','p',1,?,?,?,?)`, [locale, locale, now, now, now + day]);
  }
  db.close();
  const original = new Database(dir + '/journal', journalMigrations.slice(0, 3), store.clock);
  original.run('INSERT INTO marker VALUES(?)', [anchor]);
  original.run(`INSERT INTO editorial_withdrawal(page,binding,notice,report,revision,sequence,at,actor,operation,digest)
    VALUES('p',1,1,?,2,2,?,'a',?,?)`, [report, now, randomToken(18), sha256Hex('withdraw')]);
  original.close();

  for (let attempt = 0; attempt < 2; attempt++) {
    const upgraded = new Store(file, store.config, store.clock);
    const journal = new Journal(dir + '/journal', store.clock);
    try {
      assert.ok(reconcile(upgraded, journal));
      const current = upgraded.db;
      assert.ok(current.get("SELECT 1 FROM archive_sync WHERE cursor=1"));
      assert.ok(current.get("SELECT 1 FROM notices WHERE translations='{}'"));
      assert.ok(current.get("SELECT 1 FROM archive_report WHERE report=? AND removed=? AND revision=2", [report, now]));
      assert.ok(current.get("SELECT 1 FROM brand_visible WHERE json_extract(appearance,'$.brand.title')='Example'"));
      assert.deepEqual(current.all<Record<string, unknown>>('SELECT * FROM locale_hold').map((r) => ({ ...r })), [{ generation: 'de', version: 2, boundary: 1 }]);
      assert.equal(current.all('SELECT 1 FROM editorial_preference JOIN preference USING(generation,version) WHERE allocated=boundary').length, 4);
      assert.equal(current.all('SELECT 1 FROM challenge').length, 1);
      assert.ok(current.get("SELECT 1 FROM challenge WHERE id='tr'"));
      assert.ok(current.get("SELECT 1 FROM delivery_intent WHERE id='de' AND state='withheld' AND reason='preferences'"));
      assert.ok(current.get("SELECT 1 FROM delivery_intent WHERE id='tr' AND state='pending'"));
    } finally {
      upgraded.db.close();
      journal.db.close();
    }
  }
  const staff = store.config.staff.map((s, i) => ({ ...s, identity: 'id-' + i, certificate: sha256Hex(s.name) }));
  writeFileSync(dir + '/production.json', JSON.stringify({
    ...store.config, staff, from: 'mail@uptimefinch.com', mailKey: 're_' + randomToken(),
  }), { mode: 0o600 });
  execFileSync(process.execPath, ['--import', import.meta.resolve('tsx'), fileURLToPath(new URL('../src/release/validate.ts', import.meta.url))], {
    cwd: dir, env: { ...process.env, CREDENTIALS_DIRECTORY: dir },
  });
});
