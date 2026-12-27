import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { day, Store } from '../src/release/core.ts';
import { verifyAudit } from '../src/release/audit.ts';
import { release } from './support/release.ts';

test('scoped events, the audit head and the retention frontier commit together', (t) => {
  const { store, advance } = release(t);
  const { db, config } = store;
  const verify = () => verifyAudit(db.raw, config.secret);
  const head = () => db.get<{ head: number }>('SELECT head FROM event_state')!.head;
  store.event('actor', 'claim', 'same-id', 'contact');
  const first = head();
  assert.throws(() => db.transaction(() => {
    store.event('actor', 'case_open', 'same-id', 'monitoring');
    assert.equal(head(), first + 1);
    throw new Error('roll back');
  }), /roll back/u);
  assert.equal(head(), first);
  verify();
  advance(day);
  store.event('actor', 'case_open', 'same-id', 'monitoring', { domain: 'one.test', page: 'page-a', binding: 3 });
  const location = db.get<{ tenant: string; page: string; binding: number }>(
    'SELECT tenant,page,binding FROM events WHERE seq=?', [first + 1]
  )!;
  assert.equal(location.tenant, store.hash('audit-tenant', 'one.test'));
  assert.equal(location.page, 'page-a');
  assert.equal(location.binding, 3);
  assert.deepEqual(db.all<{ scope: string }>("SELECT scope FROM events WHERE entity='same-id' ORDER BY seq")
    .map((e) => e.scope), ['contact', 'monitoring']);
  advance(399 * day + 1);
  store.cleanup();
  verify();
  assert.equal(db.get<{ floor: number }>('SELECT floor FROM event_state')!.floor, first);
  advance(day);
  store.cleanup();
  verify();
  assert.equal(db.get('SELECT * FROM events'), undefined);
  store.event('actor', 'login', 'actor', 'account');
  assert.equal(head(), first + 2);
  verify();
  assert.throws(() => db.run("INSERT INTO events(actor,action,entity,at,scope) VALUES('a','b','c',1,'legacy')"),
    /Invalid audit sequence/u);
});

test('opening an altered checkpoint never silently renews its audit proof', (t) => {
  const { store } = release(t);
  const root = mkdtempSync(join(tmpdir(), 'uf-audit-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  store.event('actor', 'claim', 'şube', 'contact');
  store.event('other', 'release', 'şube', 'contact');
  for (const [index, statement] of [
    "UPDATE events SET scope='team'",
    "UPDATE events SET page='unrelated',binding=2",
    "UPDATE events SET outcome='held'",
    "UPDATE events SET actor='other'",
    'DELETE FROM events WHERE seq=(SELECT max(seq) FROM events)',
    'DELETE FROM events WHERE seq=(SELECT min(seq) FROM events)',
    "UPDATE event_state SET prior='missing'",
    'DELETE FROM event_state',
    "UPDATE sqlite_sequence SET seq=seq+1 WHERE name='events'",
  ].entries()) {
    const path = join(root, String(index));
    store.db.run('VACUUM INTO ?', [path]);
    const copy = new DatabaseSync(path);
    try {
      verifyAudit(copy, store.config.secret);
      copy.exec(statement);
    } finally {
      copy.close();
    }
    assert.throws(() => new Store(path, store.config, store.clock), /Invalid audit/u);
  }
});
