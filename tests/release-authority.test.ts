import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { Hono } from 'hono';
import { account, origins, minute } from '../src/release/core.ts';
import { endorse, endorsedBy } from '../src/release/operations/endorsement.ts';
import { qualification } from '../src/release/operations/qualification.ts';
import { release } from './support/release.ts';

test('A workforce vote is invalid after logout and cannot revive on the same account’s next session', async (t) => {
  const { store, staff, signIn, advance } = release(t, true);
  const peer = staff[0]!;
  const actor = await signIn('admin', peer.email);
  const http = new Hono();
  http.get('/', (c) => c.text(endorse(store, account(c, store, 'admin'))));
  const vote = await (await http.request(origins.admin, { headers: { cookie: actor.token } })).text();
  const valid = () => endorsedBy(store, actor.principal, peer, vote);
  assert.ok(valid());
  assert.equal(endorsedBy(store, actor.principal, staff[1]!, vote), false);
  assert.equal((await actor.post('/logout', {})).status, 303);
  assert.ok(!valid());
  advance(minute);
  await signIn('admin', peer.email);
  assert.ok(!valid());
});

test('Disposable runtime accepts only synthetic account codes and a bounded, exact ownership record', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'uf-proof-'));
  const before = process.env.UF_DISPOSABLE;
  t.after(() => {
    if (before === undefined) delete process.env.UF_DISPOSABLE;
    else process.env.UF_DISPOSABLE = before;
  });
  delete process.env.UF_DISPOSABLE;
  assert.throws(() => qualification(dir));
  process.env.UF_DISPOSABLE = '1';
  const sink = qualification(dir);

  const file = join(dir, 'qualification.sqlite');
  assert.equal(statSync(file).mode & 0o777, 0o600);
  const db = new DatabaseSync(file);
  t.after(() => {
    db.close();
    sink.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const send = (to: string, text = '12345678\n') => sink.send('test', JSON.stringify({ to: [to], text }));
  assert.equal(await send('target@example.com'), 'held');
  assert.equal(await send('target@example.test', 'notice'), 'held');
  assert.equal(await send('target@example.test'), 'accepted');
  assert.equal(db.prepare('SELECT count(*) n FROM inbox').get()!.n, 1);
  const domain = 'example.org',
    host = 'status.example.org';
  const prove = () => sink.prove(domain, host, 'approved');
  assert.equal(await prove(), false);
  db.prepare('INSERT INTO ownership VALUES(?,?,?,?)').run(domain, host, 'approved', Date.now() + minute);
  assert.equal(await prove(), true);
  assert.equal(await sink.prove(domain, host, 'changed'), false);
  db.exec('UPDATE ownership SET expires=0;UPDATE inbox SET expires=0');
  assert.equal(await prove(), false);
  sink.purge();
  assert.equal(db.prepare('SELECT 1 FROM inbox').get(), undefined);
});
