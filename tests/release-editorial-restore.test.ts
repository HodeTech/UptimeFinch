import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import test from 'node:test';
import { Database } from '../src/db/database.ts';
import { randomToken } from '../src/lib/crypto.ts';
import { day, migrationsForRelease, minute, Store, type Actor } from '../src/release/core.ts';
import { execute, getReport, listReports, validateEditorial } from '../src/release/editorial/engine.ts';
import type { Command } from '../src/release/editorial/types.ts';
import { validateArchive } from '../src/release/reader-data/archive.ts';
import { Journal, journalMigrations, reconcile } from '../src/release/subscribers/journal.ts';
import { seedMonitor } from './support/monitors.ts';
import { release } from './support/release.ts';

test('withdrawal scrubs earlier drafts and fences replay before and after the first public anchor', async (t) => {
  const { store, signIn } = release(t);
  const dir = mkdtempSync(tmpdir() + '/uf-workflow-');
  const journal = new Journal(':memory:', store.clock, true);
  t.after(() => {
    journal.db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  assert.ok(reconcile(store, journal));
  const actor = async (email: string): Promise<Actor> => ({
    portal: 'management',
    id: (await signIn('management', email)).principal,
    email,
    plan: 'team',
    roles: [],
    issued: store.now,
    expires: store.now + day,
    csrf: '',
  });
  const owner = await actor('owner@one.test');
  const reviewer = await actor('other@one.test');
  const { page, binding, keys } = seedMonitor(store, owner.id);
  const other = seedMonitor(store, reviewer.id, { page: 'b', domain: 'second.example.org' });
  store.db.run("INSERT INTO members VALUES('p',?,'editor')", [reviewer.id]);
  const report = 'same-id';
  const save: Command = {
    page,
    report,
    action: 'save',
    operation: randomToken(18),
    version: 0,
    candidate: {
      keys,
      stage: 'investigating',
      reason: 'uncertain-impact',
      text: { en: 'Restricted copy', tr: 'Kısıtlı içerik' },
      change: 'update',
      next: store.now + 30 * minute,
      notify: false,
    },
  };
  execute(store, reviewer, {
    ...save,
    page: other.page,
    candidate: { ...save.candidate!, keys: other.keys, text: { en: 'Unrelated' } },
  });
  const checkpoint = (name: string) => store.db.run('VACUUM INTO ?', [dir + '/' + name]);
  checkpoint('empty');
  execute(store, owner, save);
  execute(store, owner, {
    page,
    report,
    version: 1,
    operation: randomToken(18),
    action: 'submit',
    confirm: true,
    reason: 'Private note',
  });
  execute(store, reviewer, { page, report, version: 2, operation: randomToken(18), action: 'approve' });
  checkpoint('approved');
  const publish: Command = { page, report, version: 3, operation: randomToken(18), action: 'publish' };
  const receipt = execute(store, reviewer, publish);
  checkpoint('published');
  checkpoint('mismatched');
  execute(store, owner, {
    page,
    report,
    version: 4,
    operation: randomToken(18),
    action: 'withdraw',
    reason: 'Privacy',
  });
  for (const point of ['empty', 'approved', 'published']) {
    const restored = new Store(dir + '/' + point, store.config, store.clock);
    try {
      assert.ok(reconcile(restored, journal));
      assert.ok(reconcile(restored, journal));
      const r = getReport(restored, page, binding, report);
      assert.ok(r.withdrawn && !r.draft && !r.live);
      assert.equal(listReports(restored, page, binding).length, point === 'empty' ? 0 : 1);
      assert.equal(
        restored.db.get('SELECT 1 FROM editorial_revision WHERE page=? AND entry IS NOT NULL', [page]),
        undefined
      );
      assert.equal(restored.db.get("SELECT 1 FROM editorial_decision WHERE page=? AND reason<>''", [page]), undefined);
      assert.equal(getReport(restored, other.page, other.binding, report).draft?.candidate.text.en, 'Unrelated');
      const retry = point === 'empty' ? save : { ...publish, operation: randomToken(18), version: r.version };
      assert.throws(() => execute(restored, owner, retry), { status: 409 });
      if (point === 'published')
        assert.deepEqual(execute(restored, reviewer, publish), { ...receipt, state: 'withdrawn' });
      else assert.throws(() => execute(restored, reviewer, publish), { status: 409 });
      assert.equal(restored.db.get('SELECT 1 FROM current_archive'), undefined);
      assert.equal(restored.db.get('SELECT 1 FROM delivery_intent'), undefined);
      validateArchive(restored.db.raw);
      validateEditorial(restored.db.raw);
    } finally {
      restored.db.close();
    }
  }
  // A matching public anchor cannot authorize erasing a different private workflow.
  const mismatched = new Store(dir + '/mismatched', store.config, store.clock);
  try {
    mismatched.db.run('UPDATE editorial_report SET notice=NULL,anchor=NULL WHERE page=?', [page]);
    assert.throws(() => reconcile(mismatched, journal), { status: 503 });
    assert.ok(mismatched.db.get('SELECT 1 FROM archive_sync WHERE cursor=0'));
  } finally {
    mismatched.db.close();
  }
});

test('journal v4 preserves a populated v3 manual restriction and its immutable witness', (t) => {
  const { store } = release(t);
  const dir = mkdtempSync(tmpdir() + '/uf-journal-');
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = dir + '/journal';
  const previous = new Database(file, journalMigrations.slice(0, 3), store.clock);
  previous.run('INSERT INTO marker VALUES(?)', [randomToken()]);
  previous.run(
    `INSERT INTO editorial_withdrawal(page,binding,notice,report,revision,sequence,at,actor,operation,digest)
     VALUES('p',1,1,?,2,2,?,'owner',?,?)`,
    ['r' + 'a'.repeat(32), store.now, randomToken(18), 'b'.repeat(64)]
  );
  const original = previous.get<{ token: string }>('SELECT token FROM editorial_withdrawal')!;
  previous.close();
  assert.throws(
    () =>
      new Database(
        file,
        [...journalMigrations, { version: 5, name: 'interrupt', sql: 'SELECT * FROM intentionally_missing_table' }],
        store.clock
      ),
    /intentionally_missing_table/u
  );
  const rolledBack = new Database(file, journalMigrations.slice(0, 3), store.clock);
  try {
    assert.equal(
      rolledBack.get("SELECT 1 FROM pragma_table_info('editorial_withdrawal') WHERE name='workflow'"),
      undefined
    );
  } finally {
    rolledBack.close();
  }
  for (let round = 0; round < 2; round++) {
    const journal = new Journal(file, store.clock);
    try {
      assert.ok(
        journal.db.get('SELECT 1 FROM editorial_withdrawal WHERE workflow IS NULL AND token=?', [original.token])
      );
      assert.throws(() => journal.db.run("UPDATE editorial_withdrawal SET workflow='wrong'"));
      assert.ok(reconcile(store, journal));
    } finally {
      journal.db.close();
    }
  }
});

test('v12 retires stale v11 claims and backfills only unpublished copy for expiry', (t) => {
  const { store } = release(t);
  const dir = mkdtempSync(tmpdir() + '/uf-retire-');
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = dir + '/old';
  const db = new Database(file, migrationsForRelease.slice(0, 11), store.clock);
  // Exercise the original v11 event layout before the scoped-audit migration.
  const old: Store = Object.create(store, {
    db: { value: db },
    event: { value: (actor: string, action: string, entity: string) =>
      db.run('INSERT INTO events(actor,action,entity,at) VALUES(?,?,?,?)', [actor, action, entity, store.now]) },
  });
  const actor: Actor = {
    id: 'operator', email: 'owner@one.test', portal: 'management', plan: 'launch',
    issued: store.now, expires: store.now + day, roles: [], csrf: '',
  };
  try {
    db.run('INSERT INTO authority VALUES(1,?)', [store.hash('store', 'release')]);
    db.run("INSERT INTO principals VALUES(?,'management',?,'x',0)", [actor.id, actor.email]);
    const { page, keys } = seedMonitor(old, actor.id, { plan: 'launch' });
    const report = 'prior';
    const draft: Command = {
      page, report, action: 'save', version: 0, operation: randomToken(18),
      candidate: {
        keys, stage: 'investigating', reason: 'uncertain-impact', change: 'update', notify: false,
        next: store.now + 30 * minute, text: { en: 'Review', tr: 'İnceleme' },
      },
    };
    execute(old, actor, draft);
    execute(old, actor, { page, report, action: 'submit', version: 1, operation: randomToken(18), confirm: true });
    execute(old, actor, { page, report, action: 'publish', version: 2, operation: randomToken(18) });
    execute(old, actor, { ...draft, version: 3, operation: randomToken(18) });
    db.run("UPDATE pages SET proof='rebound'");
    assert.ok(db.get('SELECT 1 FROM editorial_report WHERE live=1 AND draft=2'));
  } finally {
    db.close();
  }
  const current = new Store(file, store.config, store.clock);
  try {
    assert.ok(current.db.get('SELECT 1 FROM editorial_retirement WHERE jobs IS NULL AND templates IS NULL'));
    assert.ok(current.db.get('SELECT 1 FROM editorial_report WHERE live IS NULL AND draft IS NULL'));
    assert.deepEqual(current.db.all<{ revision: number }>('SELECT revision FROM editorial_private').map((r) => r.revision), [2]);
    assert.equal(current.db.get('SELECT 1 FROM editorial_event WHERE head=1'), undefined);
    validateArchive(current.db.raw);
    validateEditorial(current.db.raw);
  } finally {
    current.db.close();
  }
});
