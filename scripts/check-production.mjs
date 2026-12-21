import { DatabaseSync } from 'node:sqlite';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { randomBytes } from 'node:crypto';
import { request } from 'node:http';
import { setTimeout as wait } from 'node:timers/promises';
import { once } from 'node:events';
// Only exercise the verified, read-only Docker mount.
assert.equal(process.argv.length, 2);
const root = '/bundle';
const dir = mkdtempSync(tmpdir() + '/uf-');
const rev = readFileSync(root + '/REVISION', 'utf8').trim();
const key = () => randomBytes(32).toString('base64url');
const staff = {
  name: 'Alice',
  email: 'alice@example.test',
  roles: ['operations', 'review', 'sales', 'support', 'integrations'],
  factor: 'A'.repeat(32),
};
const children = [];
let logs = '';
for (const name of ['control', 'state', 'public', 'writer', 'reader', 'private']) mkdirSync(dir + '/' + name);
writeFileSync(
  dir + '/private/production.json',
  JSON.stringify({ from: 'mail@uptimefinch.com', secret: key(), mailKey: 're_' + key(), staff: [staff] }),
  { mode: 0o600 }
);
writeFileSync(dir + '/hosts.json', '["status.example.com"]');
writeFileSync(dir + '/private/hosts.json', '["status.example.com"]');
writeFileSync(dir + '/control/hold', '');
function get(socket, host, path = '/', body = undefined) {
  return new Promise((resolve, reject) => {
    const req = request(
      {
        socketPath: dir + '/' + socket + '.sock',
        path,
        method: body ? 'POST' : 'GET',
        headers: {
          host,
          origin: 'https://' + host,
          'x-real-ip': '192.0.2.2',
          'Content-Type': 'application/x-www-form-urlencoded',
        },
      },
      (res) => {
        let text = '';
        res.on('data', (c) => {
          text += c;
        });
        res.on('end', () => resolve({ text, status: res.statusCode, headers: res.headers }));
      }
    );
    req.on('error', reject);
    req.setTimeout(3000, () => req.destroy(new Error('timeout')));
    req.end(body);
  });
}
writeFileSync(
  dir + '/provider.mjs',
  `import {writeFileSync} from 'node:fs';
globalThis.fetch=async()=>{writeFileSync(process.env.STATE_DIRECTORY+'/sending','');await new Promise(r=>setTimeout(r,650));return Response.json({id:'local'})};`
);
async function start(name) {
  const proc = spawn(
    process.execPath,
    ['--enable-source-maps', '--import', dir + '/provider.mjs', root + '/' + name + '.mjs'],
    {
      env: {
        RUNTIME_DIRECTORY: dir + '/' + name,
        CREDENTIALS_DIRECTORY: dir + (name === 'writer' ? '/private' : ''),
        UF_PUBLIC: dir + '/public',
        STATE_DIRECTORY: dir + '/state',
        UF_CONTROL: dir + '/control',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    }
  );
  proc.stdout.on('data', (chunk) => {
    logs += chunk;
  });
  proc.stderr.on('data', (chunk) => process.stderr.write(chunk));
  children.push(proc);
  for (let i = 0; i < 100 && !existsSync(dir + '/' + name + '/monitor.sock') && proc.exitCode === null; i++)
    await wait(50);
  assert.equal(proc.exitCode, null);
  const ready = await get(name + '/monitor', 'localhost', '/ready');
  assert.equal(ready.text, rev);
  assert.equal(ready.status, 200);
}
async function stop(proc) {
  if (proc.exitCode !== null) return;
  const done = once(proc, 'exit');
  proc.kill('SIGTERM');
  await done;
}
try {
  writeFileSync(dir + '/control/initialize', '');
  await start('reader');
  await start('writer');
  rmSync(dir + '/control/initialize');
  assert.match((await get('writer/monitor', 'localhost', '/metrics')).text, /uptimefinch_writes_paused 1/u);
  writeFileSync(dir + '/control/deploying', 'pending');
  rmSync(dir + '/control/hold');
  assert.equal((await get('writer/portals', 'uptimefinch.com', '/contact', 'bad=value')).status, 503);
  writeFileSync(dir + '/control/hold', '');
  rmSync(dir + '/control/deploying');
  const portal = 'writer/portals';
  const admin = await get(portal, 'admin.uptimefinch.com', '/signin');
  assert.match(admin.text, /Staff sign-in/);
  assert.ok(admin.headers['x-request-id']);
  assert.equal((await get(portal, 'example.net', '/signin')).status, 404);
  assert.equal((await get(portal, 'admin.uptimefinch.com', '/metrics')).status, 404);
  const site = 'uptimefinch.com',
    management = 'management.uptimefinch.com';
  assert.equal((await get(portal, site, '/contact', 'bad=value')).status, 503);
  assert.match((await get(portal, management, '/signup?lang=tr')).text, /Paketinizi seçin/);
  assert.equal((await get(portal, management, '/ui/portal.css')).status, 200);
  assert.equal((await get(portal, management, '/help?email=private@example.test')).status, 401);
  assert.match((await get('writer/monitor', 'localhost', '/metrics')).text, /uptimefinch_duration_seconds_bucket/);
  // Missing control storage must keep all writes paused.
  rmSync(dir + '/control/hold');
  rmSync(dir + '/control', { recursive: true });
  assert.equal((await get(portal, site, '/contact', 'bad=value')).status, 503);
  mkdirSync(dir + '/control');
  assert.equal((await get(portal, site, '/contact', 'message=private@example.test')).status, 400);
  writeFileSync(dir + '/control/hold', '');
  assert.equal((await get('reader/public', 'status.example.com')).status, 404);
  writeFileSync(
    dir + '/public/status.example.com.json',
    JSON.stringify({
      host: 'status.example.com',
      title: 'Independent',
      color: 'forest',
      primary: 'de',
      languages: ['de'],
      services: ['API'],
      items: [],
      expires: Date.now() + 60000,
    })
  );
  rmSync(dir + '/control/hold');
  assert.equal(
    (
      await get(
        portal,
        site,
        '/contact',
        'email=private%40example.test&subject=plans&plan=team&website=&message=hello+from+verification'
      )
    ).status,
    201
  );
  for (let n = 0; n < 100 && !existsSync(dir + '/state/sending'); n++) await wait(30);
  assert.ok(existsSync(dir + '/state/sending'));
  await stop(children[1]);
  const db = new DatabaseSync(dir + '/state/platform.sqlite', { readOnly: true });
  assert.equal(db.prepare('SELECT state FROM letters').get().state, 'accepted');
  db.close();
  writeFileSync(dir + '/control/hold', '');
  assert.match((await get('reader/public', 'status.example.com')).text, /Dienststatus/);
  assert.equal((await get('reader/public', 'admin.uptimefinch.com')).status, 404);
  await start('writer');
  assert.ok(logs.includes('management_help_read'));
  assert.doesNotMatch(logs, /example\.test|private@|message=|[?]email=|Set-Cookie/i);
  await stop(children.at(-1));
  const future = new DatabaseSync(dir + '/state/platform.sqlite');
  future.exec("INSERT INTO schema_migrations VALUES (4,'next-version','2030-01-01')");
  future.close();
  await assert.rejects(() => start('writer'));
  assert.ok(children.at(-1).exitCode !== null);
  rmSync(dir + '/state/platform.sqlite');
  await assert.rejects(() => start('writer'));
  assert.ok(!existsSync(dir + '/state/platform.sqlite'));
  console.log('Production archive boot, isolation, maintenance, telemetry, reader continuity and restart passed.');
} finally {
  await Promise.all(children.map(stop));
  rmSync(dir, { recursive: true, force: true });
}
