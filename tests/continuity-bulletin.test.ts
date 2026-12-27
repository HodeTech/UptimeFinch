import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, rmSync, writeFileSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { generateKeyPairSync, sign } from 'node:crypto';
import { apply, authority, initialize, inspect, render } from '../src/continuity/bulletin.ts';

function key() {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  return {
    public: publicKey.export({ format: 'der', type: 'spki' }).toString('base64'),
    sign: (data: string) => sign(null, Buffer.from(data), privateKey),
  };
}
const first = key(),
  second = key();
const scope = {
  scope: 'product',
  generation: 'a'.repeat(32),
  host: 'updates.example.org',
  primary: 'status.example.net',
};
const config = { ...scope, publisher: first.public, reviewer: second.public };
const policy = authority(JSON.stringify(config), 'unused');
const initial = {
  ...scope,
  action: 'publish',
  revision: 1,
  previous: '0'.repeat(64),
  updated: 1000,
  next: 2000,
  expires: 4000,
  en: 'A & B delayed',
  tr: 'Gecikme var',
};
function approve(value: object) {
  const raw = JSON.stringify(value);
  return { raw, publisher: first.sign(raw), reviewer: second.sign(raw) };
}
test('Independent bulletin checks both signatures, correction, no stale return, withdrawal and corrupt or missing state', (t) => {
  const dir = mkdtempSync(tmpdir() + '/bulletin-');
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = dir + '/copy.sqlite';
  const policy = authority(JSON.stringify(config), dir + '/witness');
  const read = (time = 1100, path = '/', host = scope.host) => render(policy, file, host, path, () => time);
  assert.equal(read().status, 503);
  initialize(file, policy);
  assert.throws(() => initialize(file, policy));
  assert.equal(read().status, 503);
  const publish = (value: object) => apply(file, policy, approve(value), () => 1100);
  const original = approve(initial);
  assert.throws(() => apply(file, policy, { ...original, reviewer: original.publisher }, () => 1100));
  assert.throws(() => apply(file, policy, { ...original, raw: original.raw + ' ' }, () => 1100));
  assert.throws(() => apply(file, policy, original, () => 999));
  assert.throws(() => apply(file, policy, original, () => 2000));
  assert.throws(() => publish({ ...initial, action: 'return', en: '', tr: '' }));
  const head = publish(initial);
  assert.equal(publish(initial).repeated, true);
  assert.equal(read(999).status, 503);
  assert.equal(read(1100, '/', 'other.example.org').status, 404);
  assert.equal(read(1100, '/?lang=tr').status, 404);
  assert.match(read().body, /A &amp; B delayed/);
  assert.match(read().body, /datetime="1970-01-01T00:00:02.000Z"/u);
  assert.doesNotMatch(read().body, /status.example.net|script|<form/);
  assert.match(read(1100, '/tr').body, /Gecikme var/);
  assert.match(read(2000).body, /overdue/);
  assert.equal(read(4000).status, 503);
  assert.doesNotMatch(read(4000).body, /delayed/);
  const correction = { ...initial, revision: 2, previous: head.hash, action: 'correct', en: 'A only', tr: 'Sadece A' };
  assert.throws(() => publish({ ...correction, previous: initial.previous }));
  const interrupted = spawnSync(process.execPath, [
    '--input-type=module',
    '-e',
    `
    import {DatabaseSync} from 'node:sqlite';
    const db=new DatabaseSync(process.argv[1]);
    db.exec("PRAGMA cache_size=1; BEGIN IMMEDIATE; UPDATE receipt SET digest='bad' WHERE revision=1; CREATE TABLE spill(n); INSERT INTO spill VALUES(zeroblob(65536))");
    process.exit(3);`,
    policy.witness,
  ]);
  assert.equal(interrupted.status, 3);
  assert.equal(read().status, 503);
  const update = publish(correction);
  assert.throws(() => publish(initial));
  assert.throws(() => publish({ ...correction, en: 'Something else' }));
  assert.match(read().body, /A only/);
  const back = { ...correction, action: 'return', revision: 3, previous: update.hash, en: '', tr: '' };
  const returned = publish(back);
  assert.match(read().body, /https:\/\/status.example.net\//);
  assert.doesNotMatch(read(4000).body, /status.example.net/);
  copyFileSync(file, dir + '/prior');
  const removal = { ...back, revision: 4, previous: returned.hash, action: 'withdraw' };
  publish(removal);
  copyFileSync(dir + '/prior', file);
  assert.equal(read().status, 503);
  assert.throws(() => publish(back));
  assert.throws(() => publish({ ...removal, updated: 1001 }));
  publish(removal);
  assert.equal(read().status, 410);
  assert.throws(() => publish(back));
  const db = new DatabaseSync(file);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM audit').get()?.n, 4);
  db.exec('DELETE FROM audit WHERE revision=1');
  assert.equal(read().status, 503);
  db.exec('DELETE FROM current');
  db.close();
  assert.equal(read().status, 503);
  writeFileSync(file, 'invalid');
  assert.equal(read().status, 503);
});
test('Independent bulletin accepts only exact public bilingual scope and bounded times', () => {
  for (const change of [
    { reviewer: first.public },
    { host: scope.primary },
    { primary: 'private' },
    { publisher: 'invalid' },
    { secret: 'x' },
  ])
    assert.throws(() => authority(JSON.stringify({ ...config, ...change }), 'unused'));
  for (const change of [
    { tr: '' },
    { en: 'a@b' },
    { en: '<img>' },
    { en: 5 },
    { en: 'https://invalid' },
    { host: 'other.example.com' },
    { next: 4001 },
    { expires: 90000000 },
    { token: 'x' },
    { revision: 0 },
    { action: 'withdraw' },
    { generation: 'b'.repeat(32) },
  ])
    assert.throws(() => inspect(policy, JSON.stringify({ ...initial, ...change })));
  assert.throws(() => inspect(policy, JSON.stringify(initial).replace('{', '{"en":"again",')));
});

test('restore replays the exact approved chain without lowering the independent receipt', (t) => {
  const dir = mkdtempSync(tmpdir() + '/uf-restore-');
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const policy = authority(JSON.stringify(config), dir + '/witness');
  const file = dir + '/live',
    fresh = dir + '/staged';
  initialize(file, policy);
  const first = apply(file, policy, approve(initial), () => 1100);
  const next = { ...initial, revision: 2, previous: first.hash, updated: 4000, next: 5000, expires: 6000 };
  const second = apply(file, policy, approve(next), () => 4000);
  const last = { ...next, revision: 3, previous: second.hash, action: 'withdraw', en: '', tr: '' };
  apply(file, policy, approve(last), () => 4100);
  initialize(fresh, policy, true);
  const replay = (data: object) => apply(fresh, policy, approve(data), () => 4200, true);
  assert.throws(() => replay(next));
  assert.throws(() => replay({ ...initial, tr: 'başka' }));
  assert.equal(replay(initial).caughtUp, false);
  replay(next);
  const pending = render(policy, fresh, scope.host, '/tr', () => 4250);
  assert.equal(pending.status, 503);
  assert.match(pending.body, /href="\/bulletin\.css"/u);
  assert.doesNotMatch(pending.body, /<style\b|\sstyle=/iu);
  assert.equal(render(policy, fresh, 'unassigned.invalid', '/bulletin.css').status, 404);
  assert.equal(render(policy, fresh, scope.host, '/bulletin.css').status, 200);
  assert.throws(() => replay({ ...last, updated: 4100 }));
  assert.equal(replay(last).caughtUp, true);
  assert.equal(render(policy, fresh, scope.host, '/tr', () => 4250).status, 410);
  assert.equal(render(policy, file, scope.host, '/tr', () => 4250).status, 410);
});
