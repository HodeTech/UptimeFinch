// Disposable /tmp only. The sealed package is mounted read-only without a network.
import { DatabaseSync } from 'node:sqlite';
import { spawn, spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { copyFileSync, readFileSync, writeFileSync, mkdtempSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { request } from 'node:http';
import { setTimeout as wait } from 'node:timers/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';

const dir = mkdtempSync(join(tmpdir(), 'uf-'));
const rev = readFileSync('/bundle/REVISION', 'utf8').trim();
assert.equal(readFileSync('/bundle/PROFILE', 'utf8'), 'shared-cx33\n');
const children = new Set();
for (const name of ['control', 'state', 'public', 'writer', 'reader', 'withdrawal', 'ledger', 'journal', 'private'])
  mkdirSync(dir + '/' + name, { mode: 0o700 });
const settings = {
  from: 'notifications@uptimefinch.com',
  secret: randomBytes(32).toString('base64url'),
  operations: true,
  profile: 'shared-cx33',
  staff: ['first', 'second'].map((identity, i) => ({
    identity,
    name: identity,
    email: identity + '@example.test',
    certificate: randomBytes(32).toString('hex'),
    factor: (i ? 'B' : 'A').repeat(32),
    roles: i ? ['review'] : ['operations', 'review', 'sales', 'support', 'integrations'],
  })),
};
function assertEmpty(database) {
  const metadata = new Set(['schema_migrations', 'authority', 'archive_sync', 'sender_control', 'continuity_anchor', 'event_state']);
  const tables = database
    .prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name NOT GLOB 'sqlite_*'")
    .all();
  assert.ok(tables.some((t) => t.name === 'monitor_request'));
  for (const { name } of tables) {
    if (metadata.has(name)) continue;
    const identifier = '"' + name.replaceAll('"', '""') + '"';
    assert.equal(database.prepare('SELECT 1 FROM ' + identifier + ' LIMIT 1').get(), undefined, name);
  }
}
const negative = new DatabaseSync(':memory:');
negative.exec("CREATE TABLE monitor_request(payload TEXT); INSERT INTO monitor_request VALUES ('pending')");
assert.throws(() => assertEmpty(negative), /monitor_request/u);
negative.close();
function configure(value) {
  writeFileSync(dir + '/private/production.json', JSON.stringify(value), { mode: 0o600 });
}
function env(name) {
  return {
    UF_JOURNAL: dir + '/journal',
    UF_CUSTOMER_LEDGER: dir + '/ledger',
    RUNTIME_DIRECTORY: dir + '/' + name,
    CREDENTIALS_DIRECTORY: dir + '/private',
    UF_PUBLIC: dir + '/public',
    STATE_DIRECTORY: dir + '/state',
    UF_CONTROL: dir + '/control',
  };
}
function get(socket, host, path, post = false) {
  return new Promise((resolve, reject) => {
    const req = request(
      {
        signal: AbortSignal.timeout(5000),
        socketPath: dir + '/' + socket + '.sock',
        path,
        method: post ? 'POST' : 'GET',
        headers: {
          host,
          origin: 'https://' + host,
          'x-real-ip': '192.0.2.2',
          'Content-Type': 'application/x-www-form-urlencoded',
        },
      },
      (res) => {
        let text = '';
        res.on('data', (chunk) => {
          text += chunk;
        });
        res.on('end', () => resolve({ text, status: res.statusCode, headers: res.headers }));
      }
    );
    req.on('error', reject);
    req.setTimeout(3000, () => req.destroy(new Error('timeout')));
    req.end(post ? 'name=unused' : undefined);
  });
}
function rejectStartup(extra = {}) {
  const result = spawnSync(process.execPath, ['/bundle/writer.mjs'], {
    env: { ...env('writer'), ...extra },
    timeout: 5000,
  });
  assert.equal(result.status, 1);
}
async function start(name) {
  const file = dir + '/' + name + '/monitor.sock';
  rmSync(file, { force: true });
  const proc = spawn(process.execPath, ['/bundle/' + name + '.mjs'], { env: env(name), stdio: 'inherit' });
  children.add(proc);
  let ready;
  for (let attempt = 0; attempt < 100; attempt++) {
    assert.equal(proc.exitCode, null, name);
    try {
      ready = await get(name + '/monitor', 'localhost', '/ready');
      break;
    } catch (error) {
      if (!['ENOENT', 'ECONNREFUSED'].includes(error.code)) throw error;
      await wait(50);
    }
  }
  assert.ok(ready, name + ' readiness timed out');
  assert.equal(ready.status, 200, name);
  assert.equal(ready.text, rev);
  return proc;
}
async function stop(proc) {
  if (proc.exitCode === null && proc.signalCode === null) {
    const done = once(proc, 'exit');
    proc.kill('SIGTERM');
    const kill = setTimeout(() => proc.kill('SIGKILL'), 18000);
    try { await done; } finally { clearTimeout(kill); }
  }
  children.delete(proc);
}
try {
  const flags = ['initialize', 'initialize-customer-ledger', 'hold'];
  for (const f of flags) writeFileSync(dir + '/control/' + f, '');
  configure(settings);
  writeFileSync(dir + '/private/hosts.json', '["status.example.com"]');
  rejectStartup();
  writeFileSync(dir + '/private/hosts.json', '[]');
  rejectStartup({ UF_DISPOSABLE: '1' });
  for (const invalid of [
    { profile: undefined },
    { profile: 'other' },
    { operations: false },
    { accounts: [{ domain: 'example.com' }] },
    { monitoring: { targets: [], grants: [] } },
    { subscribers: {} },
    { mailKey: 're_' + settings.secret },
  ]) {
    configure({ ...settings, ...invalid });
    rejectStartup();
  }
  configure(settings);
  const writer = await start('writer');
  await start('reader');
  await start('withdrawal');
  for (const f of flags.slice(0, 2)) rmSync(dir + '/control/' + f);
  const portal = 'writer/portals';
  for (const host of ['admin.uptimefinch.com', 'management.uptimefinch.com']) {
    for (const [lang, message] of [
      ['tr', /duraklatıldı/u],
      ['en', /are paused/u],
    ]) {
      const response = await get(portal, host, '/signin?lang=' + lang);
      assert.equal(response.status, 200);
      assert.match(response.text, message);
      assert.match(response.text, /data-access="held"/u);
      assert.doesNotMatch(response.text, /<input|<form|example\.test/iu);
      assert.match(response.headers['content-security-policy'], /default-src/u);
    }
    for (const path of ['/', '/signup', '/recover']) {
      const held = await get(portal, host, path);
      assert.equal(held.status, 200);
      assert.match(held.text, /data-access="held"/u);
      assert.doesNotMatch(held.text, /<input|<form/iu);
    }
    for (const path of ['/signin', '/signup', '/recover', '/applications']) {
      const blocked = await get(portal, host, path, true);
      assert.equal(blocked.status, 503);
      assert.equal(blocked.headers['retry-after'], '3600');
    }
    assert.equal((await get(portal, host, '/ui/portal.css')).status, 200);
  }
  assert.equal((await get(portal, 'admin.uptimefinch.com', '/diagnostics')).status, 503);
  assert.equal((await get(portal, 'uptimefinch.com', '/contact', true)).status, 503);
  const unavailable = await get(portal, 'management.uptimefinch.com', '/v1/pages/unknown');
  assert.equal(unavailable.status, 503);
  assert.equal(unavailable.headers['retry-after'], '3600');
  assert.equal(JSON.parse(unavailable.text).error, 'unavailable');
  assert.match((await get('writer/monitor', 'localhost', '/metrics')).text, /uptimefinch_writes_paused 1/u);
  const subscriber = 'subscribe.uptimefinch.com';
  for (const url of ['/check', '/updated', '/paused', '/confirm', '/preferences']) {
    const page = await get('writer/subscriptions', subscriber, url + '?lang=tr');
    assert.equal(page.status, 503);
    assert.match(page.text, /duraklatıldı/u);
  }
  assert.equal((await get('writer/subscriptions', subscriber, '/subscriber.css')).status, 200);
  assert.equal((await get('withdrawal/removal', subscriber, '/subscriber.css')).status, 200);
  const metrics = (await get('writer/monitor', 'localhost', '/metrics')).text;
  assert.match(metrics, /uptimefinch_last_error_seconds 0\n/u);
  assert.match(metrics, /uptimefinch_shared_hold 1/u);
  assert.match(metrics, /_duration_seconds_bucket\{operation="[^"]+",le="0.2"\}/u);
  assert.equal(existsSync(dir + '/writer/qualification.sqlite'), false);
  await stop(writer);
  assert.equal((await get('reader/public', 'status.example.com', '/')).status, 404);
  assert.equal((await get('withdrawal/monitor', 'localhost', '/ready')).status, 200);
  // Validate an isolated checkpoint. Opening a WAL database for inspection can create sidecars.
  mkdirSync(dir + '/copy', { mode: 0o700 });
  copyFileSync(dir + '/state/platform.sqlite', dir + '/copy/platform.sqlite');
  const db = new DatabaseSync(dir + '/state/platform.sqlite', { readOnly: true });
  assert.equal(db.prepare("SELECT name FROM schema_migrations WHERE version=25").get().name, 'mail-delivery-evidence');
  assert.equal(db.prepare("SELECT name FROM schema_migrations WHERE version=26").get().name, 'scoped-audit');
  assert.equal(db.prepare("SELECT count(*) n FROM event_state WHERE id=1 AND floor=0 AND head=0 AND prior=stamp").get().n, 1);
  assertEmpty(db);
  db.close();
  for (const file of ['ledger/continuity.sqlite', 'state/restricted.sqlite'])
    copyFileSync(dir + '/' + file, dir + '/private/' + file.split('/')[1]);
  for (const file of ['/copy/platform.sqlite', '/private/continuity.sqlite', '/private/restricted.sqlite']) {
    const checkpoint = new DatabaseSync(dir + file);
    checkpoint.exec('PRAGMA journal_mode=DELETE');
    checkpoint.close();
  }
  const result = spawnSync(process.execPath, ['/bundle/validate.mjs'], {
    env: env('writer'),
    cwd: dir + '/copy',
    stdio: 'inherit',
  });
  assert.equal(result.status, 0);
  for (const file of ['copy/platform.sqlite', 'private/continuity.sqlite', 'private/restricted.sqlite'])
    copyFileSync(dir + '/' + file, '/recovery/' + file.split('/')[1]);
  writeFileSync(dir + '/private/hosts.json', '["status.example.com"]');
  assert.equal(
    spawnSync(process.execPath, ['/bundle/validate.mjs'], { env: env('writer'), cwd: dir + '/copy' }).status,
    1
  );
  writeFileSync(dir + '/private/hosts.json', '[]');
  rmSync(dir + '/control/hold');
  rejectStartup();
  writeFileSync(dir + '/control/hold', '');
  await stop(await start('writer'));
  rmSync(dir + '/ledger/continuity.sqlite');
  rejectStartup();
  console.log('Clean shared installation, bilingual portals, hold, independent services and restore checks passed.');
} finally {
  await Promise.all([...children].map(stop));
  rmSync(dir, { recursive: true, force: true });
}
