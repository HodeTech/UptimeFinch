import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { randomToken } from '../src/lib/crypto.ts';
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
  assert.notEqual(capped.epoch, p.epoch);
  assert.equal(capped.reports.length, 512);
  assert.equal(capped.through, 1050);
  assert.equal(capped.floor, 26);
  assert.equal(capped.changes.length, 512);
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
  const settings = (fields: Record<string, string> = {}) =>
    owner.post(
      '/manage',
      command('settings', {
        host,
        plan: 'team',
        title: 'Example',
        color: 'forest',
        services: 'Web',
        primary: 'en',
        show_en: 'on',
        show_tr: 'on',
        ...fields,
      })
    );
  assert.equal((await settings({ show_de: 'on' })).status, 422);
  assert.equal(
    (
      await owner.post(
        '/manage',
        command('correct', { notice: '1', text_en: 'Impact', text_tr: 'Etki', text_de: 'Hinweis' })
      )
    ).status,
    303
  );
  assert.equal((await settings({ show_de: 'on' })).status, 303);
  while (publishOne(store, dir)) {}
  const multilingual = snapshot();
  assert.ok(multilingual.data.reports.every((r) => r.translations.de === 'Hinweis'));
  assert.equal((await settings()).status, 303);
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
