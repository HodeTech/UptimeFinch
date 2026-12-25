import assert from 'node:assert/strict';
import test from 'node:test';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { generateKeyPairSync, sign } from 'node:crypto';
import { tmpdir } from 'node:os';
import { chmodSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { request } from 'node:http';
import { setTimeout as wait } from 'node:timers/promises';
import { build } from 'esbuild';

test('standalone emergency bundle runs without accounts or network and exposes a read-only socket', async (t) => {
  const root = mkdtempSync(tmpdir() + '/uf-b-');
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const cli = root + '/emergency.mjs',
    cfg = root + '/policy',
    db = root + '/copy',
    socketPath = root + '/read.sock';
  await build({ entryPoints: ['scripts/emergency.ts'], bundle: true, platform: 'node', format: 'esm', outfile: cli });
  const scope = {
    scope: 'one',
    generation: 'e'.repeat(32),
    host: 'updates.example.org',
    primary: 'status.example.net',
  };
  const now = Date.now();
  const body = JSON.stringify({
    ...scope,
    action: 'publish',
    revision: 1,
    previous: '0'.repeat(64),
    updated: now,
    next: now + 60000,
    expires: now + 120000,
    en: 'Delayed',
    tr: 'Gecikme',
  });
  function key(name: string) {
    const { privateKey, publicKey } = generateKeyPairSync('ed25519');
    writeFileSync(root + '/' + name, sign(null, Buffer.from(body), privateKey), { mode: 0o600 });
    return publicKey.export({ format: 'der', type: 'spki' }).toString('base64');
  }
  writeFileSync(cfg, JSON.stringify({ ...scope, publisher: key('author'), reviewer: key('peer') }), {
    mode: 0o600,
  });
  writeFileSync(root + '/payload', body);
  function command(action: string, ...args: string[]) {
    return spawnSync(process.execPath, [cli, action, cfg, ...args], { cwd: root, env: {}, timeout: 5000 }).status;
  }
  assert.equal(command('init', db), 0);
  chmodSync(root + '/payload', 0o644);
  assert.equal(command('inspect', 'payload'), 1);
  chmodSync(root + '/payload', 0o600);
  assert.equal(command('inspect', 'payload'), 0);
  assert.equal(command('apply', db, 'payload', 'peer', 'peer'), 1);
  assert.equal(command('apply', db, 'payload', 'author', 'peer'), 0);
  const launch = () => spawn(process.execPath, [cli, 'serve', cfg, db, socketPath], { cwd: root, env: {} });
  let server = launch();
  t.after(async () => {
    if (server.exitCode === null && server.signalCode === null) {
      const end = once(server, 'exit');
      server.kill();
      await end;
    }
  });
  function read(host: string, method = 'GET') {
    return new Promise<{ status: number | undefined; body: string; cache: string | undefined }>((resolve, reject) => {
      const req = request({ method, path: '/tr', socketPath, headers: { host }, agent: false }, (res) => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          body += chunk;
        });
        res.on('end', () => resolve({ body, status: res.statusCode, cache: res.headers['cache-control'] }));
      });
      req.setTimeout(3000, () => req.destroy(new Error('Emergency reader timeout')));
      req.on('error', reject);
      req.end();
    });
  }
  // bind creates the path before listen accepts connections. Wait for an HTTP response on both launches.
  async function firstResponse() {
    const deadline = performance.now() + 5000;
    for (;;) {
      try {
        return await read(scope.host);
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        if (
          server.exitCode !== null ||
          server.signalCode !== null ||
          performance.now() >= deadline ||
          (code !== 'ENOENT' && code !== 'ECONNREFUSED')
        )
          throw error;
        await wait(25);
      }
    }
  }
  const result = await firstResponse();
  assert.equal(result.status, 200);
  assert.match(result.cache!, /no-store/);
  assert.match(result.body, /Gecikme/);
  assert.equal((await read(scope.primary)).status, 404);
  assert.equal((await read(scope.host, 'POST')).status, 405);
  const stopped = once(server, 'exit');
  server.kill('SIGKILL');
  await stopped;
  // Only the supervisor removes the previous socket, after confirming exit.
  rmSync(socketPath, { force: true });
  server = launch();
  assert.equal((await firstResponse()).status, 200);
  rmSync(cfg + '.witness');
  assert.equal((await read(scope.host)).status, 503);
});
