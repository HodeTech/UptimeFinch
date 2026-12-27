import assert from 'node:assert/strict';
import { randomBytes, scryptSync } from 'node:crypto';
import { chmodSync, linkSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { Hono } from 'hono';
import { hashPassword, masterSecret, randomToken, verifyPassword } from '../src/lib/crypto.ts';
import { AppError } from '../src/lib/errors.ts';
import { privateFile } from '../src/lib/private-file.ts';
import { parseStrictJson } from '../src/lib/strict-json.ts';
import { day, minute } from '../src/release/core.ts';
import { grantedThrough } from '../src/release/monitoring/intake-grants.ts';
import { capacity } from '../src/release/restricted/federation.ts';
import { readText } from '../src/web/http.ts';
import { maintenanceRead } from '../src/web/portal-assets.ts';
import { release } from './support/release.ts';

test('private credentials are bounded single files with restricted permissions', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'uf-file-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'settings');
  writeFileSync(file, 'example', { mode: 0o600 });
  assert.equal(privateFile(file, 7).toString(), 'example');
  assert.throws(() => privateFile(file, 6));
  chmodSync(file, 0o644);
  assert.throws(() => privateFile(file, 7, true));
  chmodSync(file, 0o400);
  symlinkSync(file, join(dir, 'alias'));
  assert.throws(() => privateFile(join(dir, 'alias'), 7));
  linkSync(file, join(dir, 'copy'));
  assert.throws(() => privateFile(file, 7));
});

test('settings reject placeholders while reference passwords retain legacy verification', async () => {
  for (const bad of ['x'.repeat(43), '0123456789abcdef'.repeat(4), randomToken(16)])
    assert.equal(masterSecret(bad), false);
  assert.ok(masterSecret(randomToken()));
  const password = randomToken(18);
  const salt = randomBytes(16);
  const old = scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
  const encoded = ['scrypt', 16384, 8, 1, salt.toString('base64url'), old.toString('base64url')].join('$');
  assert.ok(await verifyPassword(password, encoded));
  const updated = await hashPassword(password);
  assert.ok(updated.startsWith('scrypt$32768$8$3$'));
  assert.ok(await verifyPassword(password, updated));
});

test('maintenance permits only the staff login and known portal assets on the staff host', () => {
  const allowed = (path: string, method = 'GET', host = 'staff.test') =>
    maintenanceRead(new Request('https://' + host + path, { method }), 'staff.test');
  assert.ok(allowed('/staff/login'));
  assert.ok(allowed('/ui/portal.css'));
  assert.ok(allowed('/reference.css'));
  assert.equal(allowed('/reference.css', 'POST'), false);
  assert.equal(allowed('/staff/login', 'POST'), false);
  assert.equal(allowed('/ui/missing.css'), false);
  assert.equal(allowed('/staff'), false);
  assert.equal(allowed('/ui/portal.css', 'GET', 'other.test'), false);
});

test('the bounded request reader rejects unsupported encodings and nonfinite JSON', async () => {
  assert.throws(() => parseStrictJson('[{"amount":1e999}]', 100), { status: 400 });
  const app = new Hono();
  app.onError((e, c) => c.body(null, e instanceof AppError && e.status === 415 ? 415 : 500));
  app.post('/', async (c) => c.text(await readText(c, 8)));
  const post = (encoding: string) =>
    app.request('/', { method: 'POST', headers: { 'content-encoding': encoding }, body: 'hello' });
  assert.equal((await post('gzip')).status, 415);
  assert.equal(await (await post('identity')).text(), 'hello');
});

test('pending federation slots are shared fairly and released at expiry', () => {
  const pending = new Map(Array.from({ length: 12 }, (_, i) =>
    [String(i), { scope: 'one', network: 'first', expires: 200 }] as const));
  assert.throws(() => capacity(pending, 'one', 'first', 199), { status: 429 });
  capacity(pending, 'one', 'second', 199);
  capacity(pending, 'two', 'first', 199);
  capacity(pending, 'one', 'first', 200);
  assert.equal(pending.size, 0);
});

test('the writer retains immutable events through the full retention period', (t) => {
  const { store, advance } = release(t);
  store.db.run("INSERT INTO events(actor,action,entity,at) VALUES('system','restore','fixture',?)", [store.now]);
  const fixture = " WHERE entity='fixture'";
  assert.throws(() => store.db.run("UPDATE events SET actor='other'" + fixture), /Immutable event/);
  advance(400 * day);
  assert.throws(() => store.db.run('DELETE FROM events' + fixture), /Retained event/);
  advance(1);
  store.cleanup();
  assert.equal(store.db.get('SELECT 1 FROM events' + fixture), undefined);
});

test('an observation requires a grant at its own timestamp and cannot bridge a gap', (t) => {
  const { store } = release(t);
  const grant = {
    page: 'page', binding: 1, producer: 'probe', series: ['api'], audience: 'ingest.uptimefinch.com' as const,
    certificate: 'a'.repeat(64), digest: 'b'.repeat(64), from: minute, expires: 2 * minute,
  };
  store.config.monitoring = { targets: [], grants: [
    grant, { ...grant, digest: 'c'.repeat(64), from: 2 * minute, expires: 3 * minute },
    { ...grant, digest: 'd'.repeat(64), from: 4 * minute, expires: 5 * minute },
  ] };
  const until = (at: number) => grantedThrough(store, 'page', 1, 'probe', 'api', at);
  assert.equal(until(minute - 1), 0);
  assert.equal(until(minute), 3 * minute);
  assert.equal(until(3 * minute), 0);
  assert.equal(until(4 * minute), 5 * minute);
});
