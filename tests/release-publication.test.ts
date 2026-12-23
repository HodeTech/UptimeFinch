import test, { type TestContext } from 'node:test';
import { randomToken, sha256Hex } from '../src/lib/crypto.ts';
import { Journal, reconcile } from '../src/release/subscribers/journal.ts';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { release } from './support/release.ts';
import { Store, migrationsForRelease, day } from '../src/release/core.ts';
import { Database } from '../src/db/database.ts';
import { publishOne } from '../src/release/publication.ts';
import { execFileSync } from 'node:child_process';
import { reader } from '../src/release/public.ts';
import { identity, auditLegacy, services } from '../src/release/identity.ts';

const settings = {
  title: 'Example',
  plan: 'team',
  version: 1,
  host: 'status.example.com',
  primary: 'en',
  languages: ['en'],
  color: 'forest',
  services: ['Web', 'API'],
};
function qualify(t: TestContext, store: Store) {
  store.config.subscribers = {
    mode: 'qualification',
    from: 'updates@alerts.uptimefinch.com',
    account: 'sandbox',
    region: 'eu',
    key: randomToken(),
    callback: randomToken(),
    daily: 10000,
    rate: 10,
    recipients: [sha256Hex('recipient@example.invalid')],
  };
  const journal = new Journal(':memory:', store.clock, true);
  t.after(() => journal.db.close());
  assert.ok(reconcile(store, journal));
}
function seed(db: Database, owner: string, now: number) {
  db.run("INSERT INTO platforms VALUES('example.com',?,'team',?,?)", [owner, now + day, now + day]);
  db.run(
    "INSERT INTO pages(id,owner,domain,host,settings,state,proof,verified,updated,dirty) VALUES('p',?,'example.com',?,?,'active','proof',?,?,1)",
    [owner, settings.host, JSON.stringify(settings), now, now]
  );
}
test('preflight blocks ambiguous and missing legacy matches atomically, maps once without mailing history', (t) => {
  const { store } = release(t);
  const dir = mkdtempSync(tmpdir() + '/uf-v3-');
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = dir + '/db';
  const v3 = migrationsForRelease.slice(0, 3);
  const db = new Database(file, v3, store.clock);
  db.run('INSERT INTO authority VALUES(1,?)', [store.hash('store', 'release')]);
  db.run("INSERT INTO principals VALUES('a','management','a','x',0)");
  seed(db, 'a', store.now);
  db.run(
    `INSERT INTO notices(page,service,kind,translations,at,edited) VALUES('p','Missing','incident','{"en":"Test"}',1,1)`
  );
  assert.equal(auditLegacy(db).unmatched, 1);
  db.close();
  assert.throws(() => new Store(file, store.config));
  const retry = new Database(file, v3, store.clock);
  assert.equal(retry.all('SELECT * FROM schema_migrations').length, 3);
  retry.run("UPDATE notices SET service='Web'");
  retry.run('UPDATE pages SET settings=?', [JSON.stringify({ ...settings, services: ['Web', 'WEB'] })]);
  assert.equal(auditLegacy(retry).ambiguous, 1);
  retry.close();
  assert.throws(() => new Store(file, store.config));
  const clean = new Database(file, v3, store.clock);
  clean.run('UPDATE pages SET settings=?', [JSON.stringify(settings)]);
  clean.exec('PRAGMA journal_mode=DELETE');
  clean.close();
  const helper = readFileSync('infra/release/snapshot.py', 'utf8').replaceAll(
    '/var/lib/uf-writer/platform.sqlite',
    file
  );
  assert.throws(() => execFileSync('python3', ['-I', '-c', helper], { cwd: dir, stdio: 'pipe' }), /Unsupported checkpoint version/u);
  execFileSync('python3', ['-I', '-c', helper, '--legacy-mapping'], { cwd: dir });
  new Database(dir + '/platform.sqlite', v3, store.clock).close();
  const upgraded = new Store(file, store.config);
  const keys = services(upgraded, 'p');
  assert.equal(keys.length, 2);
  assert.equal(upgraded.db.get<{ notify: number }>('SELECT notify FROM publication_event')!.notify, 0);
  upgraded.db.close();
  const restart = new Store(file, store.config);
  assert.deepEqual(services(restart, 'p'), keys);
  restart.db.close();
});
test('explicit rename retains audience, replacement does not, interrupted file switch is receipted once', async (t) => {
  const { store, signIn, advance } = release(t);
  const owner = await signIn('management', 'owner@one.test');
  store.config.hosts = [settings.host];
  seed(store.db, owner.principal, store.now);
  qualify(t, store);
  const dir = mkdtempSync(tmpdir() + '/uf-page-');
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const [web] = services(store, 'p').filter((x) => x.label === 'Web');
  assert.ok(web);
  const write = (version: number, action: string, data: Record<string, string>) =>
    owner.post('/manage', { id: 'p', version: String(version), action, ...data });
  const message = {
    service: 'Web',
    kind: 'incident',
    text_en: 'Network interruption',
    notify: 'on',
    claim: identity(store, 'p').alias,
    operation: 'a'.repeat(24),
  };
  assert.equal((await write(1, 'publish', message)).status, 303);
  assert.equal((await write(1, 'publish', message)).status, 303);
  assert.equal((await write(1, 'publish', { ...message, text_en: ' Network interruption ' })).status, 303);
  assert.equal((await write(1, 'publish', { ...message, text_en: 'Changed' })).status, 409);
  const rename = { key: web.publicKey, label: 'Site', operation: 'b'.repeat(24), claim: message.claim };
  for (let i = 0; i < 2; i++) assert.equal((await write(2, 'rename', rename)).status, 303);
  assert.equal(services(store, 'p').find((x) => x.label === 'Site')!.publicKey, web.publicKey);
  assert.throws(() =>
    publishOne(store, dir, () => {
      throw Error('interrupted');
    })
  );
  const text = readFileSync(dir + '/' + settings.host + '.json', 'utf8');
  assert.equal(JSON.parse(text).items[0].service, 'Site');
  assert.equal(store.db.all('SELECT * FROM publication_receipt').length, 0);
  assert.equal(store.db.all('SELECT * FROM projection_switch').length, 1);
  assert.equal((await write(1, 'publish', message)).status, 303);
  const member = await signIn('management', 'other@one.test');
  store.db.run("INSERT INTO members VALUES('p',?,'editor')", [member.principal]);
  assert.equal((await write(3, 'remove', { principal: member.principal })).status, 303);
  assert.equal(store.db.all('SELECT * FROM members').length, 0);
  advance(60001);
  store.db.run('UPDATE platforms SET until=until+100000');
  store.db.run('UPDATE pages SET verified=?', [store.now]);
  publishOne(store, dir);
  assert.ok(store.db.get('SELECT 1 FROM pages WHERE dirty=0'));
  assert.equal(JSON.parse(readFileSync(dir + '/' + settings.host + '.json', 'utf8')).version, 4);
  assert.equal(publishOne(store, dir), false);
  assert.equal(store.db.all('SELECT * FROM publication_receipt').length, 1);
  assert.equal(
    (
      await write(4, 'settings', {
        ...settings,
        services: 'Site\nAPI\nWeb',
        version: '4',
        languages: '',
        show_en: 'on',
      })
    ).status,
    303
  );
  assert.notEqual(services(store, 'p').find((x) => x.label === 'Web')!.publicKey, web.publicKey);
});
test('partial resolutions and old corrections keep the active service and report, expired claims fence old forms', async (t) => {
  const { store, signIn } = release(t);
  const owner = await signIn('management', 'owner@one.test');
  store.config.hosts = [settings.host];
  seed(store.db, owner.principal, store.now);
  qualify(t, store);
  const dir = mkdtempSync(tmpdir() + '/uf-both-');
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const claim = identity(store, 'p').alias;
  function post(v: number, kind: string, service: string, rest: Record<string, string> = {}) {
    return owner.post('/manage', {
      id: 'p',
      version: String(v),
      action: 'publish',
      kind,
      service,
      text_en: 'Update ' + v,
      claim,
      operation: String(v).repeat(24),
      ...rest,
    });
  }
  assert.equal((await post(1, 'incident', 'Web', { affected: 'API' })).status, 303);
  assert.equal((await post(2, 'resolved', 'Web')).status, 303);
  publishOne(store, dir);
  const html = await (await reader(dir, store.clock).request('https://' + settings.host)).text();
  assert.match(html, /Reported incident · API/u);
  assert.match(html, /<h3>API<\/h3>/u);
  assert.equal((await post(3, 'maintenance', 'API')).status, 303);
  assert.equal((await post(4, 'incident', 'Web', { notice: '1', action: 'correct' })).status, 303);
  assert.equal((await post(5, 'resolved', 'API', { notify: 'on', affected: 'Web' })).status, 422);
  assert.equal((await post(5, 'resolved', 'API', { notify: 'on' })).status, 303);
  const latest = store.db.get<{ report: number; category: string }>(
    'SELECT * FROM publication_event ORDER BY seq DESC LIMIT 1'
  );
  assert.equal(latest?.report, 3);
  assert.equal(latest.category, 'maintenance');
  store.db.run('UPDATE pages SET verified=verified+?', [day]);
  assert.equal(identity(store, 'p').alias, claim);
  store.db.run("UPDATE pages SET proof='new-proof'");
  assert.notEqual(identity(store, 'p').alias, claim);
  assert.equal((await post(7, 'incident', 'API', { notify: 'on' })).status, 409);
  const correction = { claim: identity(store, 'p').alias, action: 'correct', notice: '1' };
  assert.equal((await post(7, 'incident', 'Web', correction)).status, 409);
  assert.equal((await post(7, 'incident', 'Web', { ...correction, notify: 'on' })).status, 409);
  assert.throws(() => store.db.run('DELETE FROM publication_event'));
  assert.throws(() => store.db.run("UPDATE publication_receipt SET digest='invalid'"));
});

test('publishing checks current subscriber availability and preserves explicit choices on validation errors', async (t) => {
  const { store, signIn } = release(t);
  const owner = await signIn('management', 'owner@one.test');
  store.config.hosts = [settings.host];
  seed(store.db, owner.principal, store.now);
  qualify(t, store);
  const form = async () => (await owner.get('/page?id=p')).text();
  assert.match(await form(), /name="notify"/u);
  const fields = {
    id: 'p',
    action: 'publish',
    version: '1',
    kind: 'incident',
    service: 'Web',
    text_en: 'Incident',
    notify: 'on',
    claim: identity(store, 'p').alias,
    operation: 'q'.repeat(24),
  };
  const invalid = await owner.post('/manage', { ...fields, text_en: '' });
  assert.equal(invalid.status, 422);
  assert.match(await invalid.text(), /name="notify" checked/u);
  store.db.run("UPDATE sender_control SET paused='pause'");
  assert.doesNotMatch(await form(), /name="notify"/u);
  const blocked = await owner.post('/manage', fields);
  assert.equal(blocked.status, 422);
  assert.match(await blocked.text(), /Email is paused/u);
  assert.equal(store.db.all('SELECT * FROM publication_command').length, 0);
  store.db.run('UPDATE sender_control SET paused=NULL');
  assert.equal((await owner.post('/manage', fields)).status, 303);
  store.config.subscribers!.paused = true;
  assert.doesNotMatch(await form(), /name="notify"/u);
  assert.equal((await owner.post('/manage', fields)).status, 303);
  assert.equal(store.db.all('SELECT * FROM publication_event').length, 1);
});
