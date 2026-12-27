import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { createConfig } from '../src/config.ts';
import { StoreManager } from '../src/db/stores.ts';
import { randomToken } from '../src/lib/crypto.ts';
import { origins, Store, type Actor } from '../src/release/core.ts';
import { getPage, mayPublish } from '../src/release/publication.ts';
import { validateMembers } from '../src/release/team/schema.ts';
import { validateOwnership } from '../src/release/operations/terms.ts';
import { Continuity } from '../src/release/operations/continuity.ts';
import { Suppression } from '../src/services/suppression.ts';
import { release } from './support/release.ts';

function tempDir(t: TestContext, prefix = 'uf-hardening-') {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('SQLite schema checks reject hidden sqliteX objects in stores, ledgers and suppression', async (t) => {
  const dir = tempDir(t);
  const platform = join(dir, 'platform.sqlite');
  const env = release(t, false, platform);
  env.store.db.run('CREATE TABLE sqliteXhidden(value TEXT)');
  env.store.db.run('CREATE TRIGGER SQLiteXtrigger AFTER INSERT ON events BEGIN SELECT 1; END');
  env.store.db.close();
  assert.throws(() => new Store(platform, env.store.config, env.store.clock), { status: 503 });

  const continuity = release(t, true);
  const ledgerFile = join(dir, 'continuity.sqlite');
  const ledger = new Continuity(continuity.store, ledgerFile, true);
  ledger.db.raw.exec('CREATE TRIGGER sqliteXledger AFTER INSERT ON anchor BEGIN SELECT 1; END');
  ledger.db.close();
  continuity.store.continuity = undefined;
  assert.throws(() => new Continuity(continuity.store, ledgerFile), { status: 503 });

  const dataDir = join(dir, 'reference');
  const config = createConfig({ dataDir, secret: randomToken(), clock: () => Date.UTC(2026, 11, 21) });
  const stores = new StoreManager(config);
  const suppression = new Suppression(stores);
  const digest = suppression.digest('person@example.test');
  assert.equal(suppression.blocked(digest), false);
  suppression.close();
  stores.close();
  const raw = new DatabaseSync(config.suppressionDbPath);
  raw.exec('CREATE TRIGGER wipe_suppression AFTER INSERT ON suppression BEGIN SELECT 1; END');
  raw.close();
  const reopenedStores = new StoreManager(config);
  const reopened = new Suppression(reopenedStores);
  assert.throws(() => reopened.blocked(reopened.digest('person@example.test')), { status: 503 });
  reopened.close();
  reopenedStores.close();
});

test('page membership validation rejects owner/unknown rows and legacy role lookup is whitelisted', async (t) => {
  const env = release(t);
  const { store, signIn } = env;
  const owner = await signIn('management', 'owner@one.test');
  const other = await signIn('management', 'other@one.test');
  store.config.prove = async () => true;
  store.db.run(
    `INSERT INTO pages(id,owner,domain,host,settings,state,proof,updated)
     VALUES('p',?,'example.com','status.example.com','{}','active','proof',?)`,
    [owner.principal, store.now]
  );
  store.db.run("INSERT INTO members VALUES('p',?,'owner')", [other.principal]);
  assert.throws(() => validateMembers(store.db.raw), /Invalid page membership/u);
  const actor = { id: other.principal, portal: 'management' } as Actor;
  assert.throws(() => getPage(store, 'p', actor), { status: 403 });
  store.db.run("UPDATE members SET role='editor' WHERE page='p' AND principal=?", [other.principal]);
  validateMembers(store.db.raw);
  const page = getPage(store, 'p', actor);
  assert.equal(page.role, 'editor');
  assert.equal(mayPublish(store, page.r, other.principal), true);
});

test('recovery quarantine discards invitation-pilot memberships before approval', async (t) => {
  const env = release(t);
  const { store, signIn } = env;
  const owner = await signIn('management', 'owner@one.test');
  const other = await signIn('management', 'other@one.test');
  store.db.run(
    `INSERT INTO pages(id,owner,domain,host,settings,state,proof,updated)
     VALUES('p',?,'example.com','status.example.com','{}','active','proof',?)`,
    [owner.principal, store.now]
  );
  store.db.run("INSERT INTO members VALUES('p',?,'editor')", [other.principal]);
  const dir = tempDir(t);
  const snapshot = join(dir, 'platform.sqlite');
  store.db.run('VACUUM INTO ?', [snapshot]);
  const helper = new URL('../infra/release/recover.py', import.meta.url).pathname;
  const count = execFileSync(
    'python3',
    [
      '-I',
      '-c',
      `import runpy, sqlite3, sys
globals().update(runpy.run_path(sys.argv[2]))
with sqlite3.connect(sys.argv[1]) as db:
    db.execute('PRAGMA trusted_schema=OFF')
    db.execute('PRAGMA foreign_keys=ON')
    with db:
        db.execute('BEGIN IMMEDIATE')
        quarantine(db)
        validate(db)
    print(db.execute('SELECT count(*) FROM members').fetchone()[0])`,
      snapshot,
      helper,
    ],
    { encoding: 'utf8' }
  ).trim();
  assert.equal(count, '0');
});

test('ownership validation anchors pilot owners to invitations and rejects rewritten ownership', async (t) => {
  const env = release(t);
  const { store, signIn } = env;
  const owner = await signIn('management', 'owner@one.test');
  const other = await signIn('management', 'other@one.test');
  store.db.run("INSERT INTO trial_history VALUES('lineage','example.com',?)", [store.now - 1296000000]);
  store.db.run('INSERT INTO platforms VALUES(?,?,?,?,?)', [
    'example.com',
    owner.principal,
    'team',
    store.now + 15 * 86400000,
    store.now + 15 * 86400000,
  ]);
  store.db.run(
    `INSERT INTO pages(id,owner,domain,host,settings,state,proof,updated)
     VALUES('p',?,'example.com','status.example.com','{}','submitted','proof',?)`,
    [owner.principal, store.now]
  );
  validateOwnership(store.db.raw, store.config);
  store.db.run("UPDATE pages SET owner=? WHERE id='p'", [other.principal]);
  assert.throws(() => validateOwnership(store.db.raw, store.config), /Invalid page ownership/u);
  store.db.run("UPDATE pages SET owner=? WHERE id='p'", [owner.principal]);
  store.db.run(
    `INSERT OR REPLACE INTO platform_term(domain,pool,originalOwner,originT,hardEnd,effectiveEnd,version,retired)
     SELECT domain,pool,?,originT,hardEnd,effectiveEnd,version,retired FROM platform_term WHERE domain='example.com'`,
    [other.principal]
  );
  store.db.run("UPDATE platforms SET owner=? WHERE domain='example.com'", [other.principal]);
  assert.throws(() => validateOwnership(store.db.raw, store.config), /Invalid platform ownership/u);
  for (const customers of [undefined, [], store.config.customers?.filter((x) => x.domain !== 'example.com')])
    assert.throws(() => validateOwnership(store.db.raw, { operations: true, customers }), /Unanchored platform ownership/u);
});

test('management routes reject unauthenticated submissions before reading large bodies', async (t) => {
  const env = release(t, true);
  const origin = origins.management;
  for (const path of ['/sources', '/updates', '/brand', '/redeem']) {
    const response = await env.apps.management.request(origin + path, {
      method: 'POST',
      headers: { origin, host: 'management.uptimefinch.com', 'content-type': 'application/x-www-form-urlencoded' },
      body: new Uint8Array([0xff, 0xfe]),
    });
    assert.equal(response.status, 401, path);
  }
});

test('admission multipart bounds concurrent readers per actor', async () => {
  const { multipart } = await import('../src/release/admissions/upload.ts');
  const controllers: ReadableStreamDefaultController<Uint8Array>[] = [];
  const chunk = new TextEncoder().encode(
    '--v\r\ncontent-disposition: form-data; name="x"\r\n\r\n' + 'A'.repeat(1024)
  );
  const stream = () =>
    new ReadableStream<Uint8Array>({
      start(controller) {
        controllers.push(controller);
        controller.enqueue(chunk);
      },
      pull() {
        return new Promise<void>(() => {});
      },
    });
  const context = () =>
    ({
      req: {
        header: (name: string) =>
          name.toLowerCase() === 'content-length'
            ? String(768 * 1024)
            : name.toLowerCase() === 'content-type'
              ? 'multipart/form-data; boundary=v'
              : undefined,
        raw: { body: stream() },
      },
    }) as never;
  const first = multipart(context(), 'actor-1').catch((error: { status?: number }) => error);
  const second = multipart(context(), 'actor-1').catch((error: { status?: number }) => error);
  try {
    await new Promise((resolve) => setTimeout(resolve, 30));
    await assert.rejects(multipart(context(), 'actor-1'), { status: 429 });
  } finally {
    for (const controller of controllers) controller.error(new Error('release'));
    await Promise.allSettled([first, second]);
  }
});

test('Sonar token scanning runs only after merge to Master', () => {
  const workflow = readFileSync(new URL('../.github/workflows/production.yml', import.meta.url), 'utf8');
  const start = workflow.indexOf('Import LCOV into the configured SonarQube Cloud project');
  const end = workflow.indexOf('Build, verify and seal the production archive');
  assert.ok(start > 0 && end > start);
  const step = workflow.slice(start, end);
  assert.match(step, /github\.event_name == 'push'/u);
  assert.match(step, /github\.ref == 'refs\/heads\/Master'/u);
  assert.doesNotMatch(step, /pull_request/u);
});
