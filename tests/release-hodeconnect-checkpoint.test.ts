import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { review } from '../scripts/reconcile-hodeconnect.mjs';
import { Database } from '../src/db/database.ts';
import { sha256Hex } from '../src/lib/crypto.ts';
import { migrationsForRelease } from '../src/release/core.ts';
import { registerProfile } from '../src/release/hodeconnect/intent.ts';
import { mailRoute } from './support/hodeconnect.ts';
import { release } from './support/release.ts';

test('v24 mail migration rolls back atomically and backfills only actionable evidence in its original scope', (t) => {
  const db = new Database(':memory:', migrationsForRelease.slice(0, 24), Date.now);
  t.after(() => db.close());
  db.exec(`INSERT INTO hc_feed(scope,generation,cursor,acceptedTotal,deliveredTotal,syntheticDrops,writeRetry)
    VALUES('first',7,'old',2,1,3,42),('second',2,'next',1,1,0,0);
    INSERT INTO hc_outbox(id,scope,purpose,business,recipient,series,created,expires,due,api,attempts,firstTry,
      message,submission,admitted,state,reason,everDelivered)
    VALUES ('a','first','accounts','a','r','a',1,10,0,2,1,2,'same','s',3,'unknown',NULL,0),
      ('b','first','accounts','b','r','b',1,10,0,2,1,2,'old','closed',3,'stopped','review_closed',1),
      ('c','second','alerts','c','r','c',1,10,0,2,1,2,'same','s',3,'delivered',NULL,1)`);
  const upgrade = () => db.exec(migrationsForRelease[24]!.sql);
  assert.throws(() => db.transaction(() => {
    upgrade();
    throw new Error('interrupted');
  }), /interrupted/u);
  assert.equal(db.get("SELECT 1 FROM sqlite_schema WHERE name IN ('hc_cursor','hc_proof','hc_profile')"), undefined);
  db.transaction(upgrade);
  assert.ok(db.get("SELECT 1 FROM hc_feed WHERE scope='first' AND generation=7 AND cursor='old'"));
  assert.ok(db.get(`SELECT 1 FROM hc_profile WHERE scope='first' AND purpose='accounts' AND acceptedTotal=2
    AND deliveredTotal=1 AND syntheticDrops=3 AND writeRetry=42`));
  assert.ok(db.get("SELECT 1 FROM hc_profile WHERE scope='second' AND purpose='alerts' AND deliveredTotal=1"));
  assert.equal(db.get("SELECT 1 FROM hc_proof WHERE job='b'"), undefined);
  db.run("UPDATE hc_proof SET cancellationRequested=1,providerAcceptedAt=4 WHERE job='a'");
  const decision = { action: 'resolve', job: 'a', epoch: 0, outcome: 'confirmed_terminal', stops: [] };
  review(db.raw, 'first', 7, 0, 'a'.repeat(64), undefined, decision);
  assert.ok(db.get(`SELECT 1 FROM hc_proof WHERE job='a' AND scope='first' AND generation=7
    AND due IS NULL AND cancellationRequested=1 AND providerAcceptedAt=4 AND deliveredAt IS NULL`));
  assert.ok(db.get("SELECT 1 FROM hc_proof WHERE job='c' AND scope='second' AND generation=2 AND due=0"));
});

test('an empty v24 outbox retains its sole profile totals and write backoff exactly once', (t) => {
  const { store } = release(t);
  const accounts = mailRoute();
  const { scope } = accounts;
  store.config.hodeConnect = { accounts };
  store.db.run(`INSERT INTO hc_feed(scope,acceptedTotal,deliveredTotal,syntheticDrops,writeFault,writeFailures,writeRetry)
    VALUES(?,10,9,3,'throttled',2,100)`, [scope]);
  registerProfile(store, scope, 'accounts');
  registerProfile(store, scope, 'accounts');
  assert.ok(store.db.get(`SELECT 1 FROM hc_profile WHERE acceptedTotal=10 AND deliveredTotal=9 AND syntheticDrops=3
    AND writeRetry=100 AND writeFailures=2 AND writeFault='throttled'`));
  store.config.hodeConnect.operations = { ...accounts };
  registerProfile(store, scope, 'operations');
  assert.ok(store.db.get("SELECT 1 FROM hc_profile WHERE purpose='operations' AND acceptedTotal=0 AND syntheticDrops=0"));
});

test('checkpoint validation binds a sealed classification to its exact direct content edition', async (t) => {
  const { store, request, staff } = release(t);
  store.db.run('INSERT INTO sender_control(id,anchor) VALUES(1,?)', [store.hash('subscriber-journal', 'checkpoint')]);
  store.config.hodeConnect = {
    accounts: { ...mailRoute(), classify: ['sign-in-code'] },
    operations: mailRoute('operations'),
  };
  await request('admin', '/access?lang=tr', { email: staff[1]!.email });
  const dir = mkdtempSync(join(tmpdir(), 'uf-mail-checkpoint-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, 'production.json'), JSON.stringify({
    ...store.config,
    from: 'mail@uptimefinch.com',
    staff: staff.map((s, i) => ({ ...s, identity: 'id-' + i, certificate: sha256Hex(s.name) })),
  }), { mode: 0o600 });
  const check = () => {
    const copy = join(dir, 'platform.sqlite');
    rmSync(copy, { force: true });
    store.db.raw.prepare('VACUUM INTO ?').run(copy);
    const file = fileURLToPath(new URL('../src/release/validate.ts', import.meta.url));
    return spawnSync(process.execPath, ['--import', import.meta.resolve('tsx'), file], {
      cwd: dir, env: { CREDENTIALS_DIRECTORY: dir, UF_DISPOSABLE: '1' }, encoding: 'utf8',
    });
  };
  const { id, payload } = store.db.get<{ id: string; payload: string }>('SELECT id,payload FROM hc_outbox')!;
  const scope = 'hc-body/' + id;
  const sealed = JSON.parse(store.open(scope, payload));
  const data = JSON.parse(sealed.body);
  assert.equal(data.classification.key, 'sign-in-code');
  const valid = check();
  assert.equal(valid.status, 0, valid.stderr);
  store.db.run('UPDATE hc_outbox SET classified=0 WHERE id=?', [id]);
  assert.equal(check().status, 1);
  store.db.run('UPDATE hc_outbox SET classified=1 WHERE id=?', [id]);
  data.classification.version = Number(data.classification.version);
  sealed.body = JSON.stringify(data);
  store.db.run('UPDATE hc_outbox SET payload=? WHERE id=?', [store.seal(scope, JSON.stringify(sealed)), id]);
  assert.equal(check().status, 1);
});
