import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import https from 'node:https';
import dns from 'node:dns/promises';
import { once } from 'node:events';
import { X509Certificate } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createAdaptorServer } from '@hono/node-server';
import { gateway, channel, credentials } from '../src/collector/channel.ts';
import { healthCheck } from '../src/collector/http.ts';
import { collect } from '../src/collector/collect.ts';
import { observations } from '../src/release/monitoring/intake.ts';
import { tmpdir } from 'node:os';
import { intakeFixture, ready } from './release-intake-fixture.ts';

test('Loopback only · HTTP, HTTPS hostname verification and certificate-bound delivery to the writer', async (t) => {
  const dir = mkdtempSync(tmpdir() + '/uf-c-');
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const cert = dir + '/cert.pem',
    key = dir + '/key.pem',
    bearer = dir + '/grant';
  const files = { cert, key, ca: cert, bearer };
  const socket = dir + '/observations.sock';
  writeFileSync(
    dir + '/config',
    `[req]
distinguished_name = dn
prompt = no
x509_extensions = ext
[dn]
CN = ingest.uptimefinch.com
[ext]
basicConstraints = critical,CA:TRUE
subjectAltName = DNS:ingest.uptimefinch.com,DNS:gateway.example.com
`
  );
  execFileSync(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-days',
      '1',
      '-nodes',
      '-keyout',
      key,
      '-out',
      cert,
      '-config',
      dir + '/config',
    ],
    { stdio: 'ignore' }
  );
  chmodSync(cert, 0o600);
  chmodSync(key, 0o600);
  const { store, settings, west, count } = await intakeFixture(t);
  settings.mode = 'external';
  const p = settings.targets[0]!;
  const ca = readFileSync(cert);
  west.grant.certificate = new X509Certificate(ca).fingerprint256.replaceAll(':', '').toLowerCase();
  writeFileSync(bearer, west.bearer, { mode: 0o600 });
  const intake = createAdaptorServer({ fetch: observations(store).fetch, overrideGlobalObjects: false });
  intake.listen(socket);
  await once(intake, 'listening');
  t.after(() => {
    intake.close();
  });
  async function listen(server: http.Server | https.Server) {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => {
      server.close();
    });
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    return address.port;
  }
  let calls = 0;
  const serve: http.RequestListener = (req, res) => {
    calls++;
    assert.equal(req.headers.host, 'gateway.example.com');
    assert.equal(req.headers.authorization, undefined);
    if (req.url === '/redirect') res.writeHead(302, { Location: '/health/ready' });
    res.end('{"ready":true}');
  };
  const plain = await listen(http.createServer(serve));
  const secure = await listen(https.createServer(credentials(files), serve));
  const port = await listen(gateway(files, socket));
  const request = (options: https.RequestOptions, identity = true, body = '{}') =>
    new Promise((resolve, reject) => {
      const req = https.request(
        {
          hostname: '127.0.0.1',
          port,
          servername: 'ingest.uptimefinch.com',
          agent: false,
          ...(identity ? credentials(files) : { ca }),
          method: 'POST',
          path: '/v1/checks',
          ...options,
          headers: {
            host: 'ingest.uptimefinch.com',
            'content-type': 'application/json',
            'content-length': Buffer.byteLength(body),
            'x-uptimefinch-writer': 'west',
            ...options.headers,
          },
        },
        (res) => {
          res.resume();
          resolve(res.statusCode);
        }
      );
      req.once('error', reject);
      req.end(body);
    });
  await assert.rejects(request({}, false));
  assert.equal(await request({ method: 'GET' }), 400);
  assert.equal(await request({ path: '/v1/other' }), 400);
  assert.equal(await request({ headers: { host: 'other.example.com' } }), 400);
  assert.equal(await request({ headers: { origin: 'https://example.com' } }), 400);
  assert.equal(await request({}, true, 'x'), 400);
  assert.equal(count('observation'), 0);
  const pin = '93.184.216.34';
  const original = { http: http.request, https: https.request };
  // Intercept every resolver and TCP destination. Only the private socket
  // and our ephemeral loopback listeners can be contacted in this test.
  t.mock.method(dns, 'resolve4', async () => [pin]);
  t.mock.method(http, 'request', (opt: http.RequestOptions, cb: (res: http.IncomingMessage) => void) => {
    if (opt.socketPath === socket) return original.http(opt, cb);
    assert.equal(opt.hostname, pin);
    return original.http({ ...opt, hostname: '127.0.0.1', port: plain }, cb);
  });
  t.mock.method(https, 'request', (opt: https.RequestOptions, cb: (res: http.IncomingMessage) => void) => {
    if (opt.host === 'ingest.uptimefinch.com') {
      return original.https({ ...opt, host: '127.0.0.1', port, headers: { ...opt.headers, host: opt.host } }, cb);
    }
    assert.equal(opt.hostname, pin);
    return original.https({ ...opt, hostname: '127.0.0.1', port: secure, ca }, cb);
  });
  assert.equal((await healthCheck(p, pin, () => p.expires)).result, 'runner');
  const send = () => collect(p, 'a', pin, channel(files, 'west'), healthCheck, store.clock);
  assert.equal(await send(), 'stored');
  assert.equal(count('observation'), 1);
  assert.equal(JSON.parse(store.db.get<{ body: string }>('SELECT body FROM observation')!.body).result, 'pass');
  const check = (url: string) =>
    healthCheck({ ...p, allowHttp: true, source: { ...ready, url } }, pin, store.clock);
  assert.equal((await check('http://gateway.example.com/health/ready')).result, 'pass');
  assert.equal((await check('https://gateway.example.com/redirect')).result, 'response');
  assert.equal((await check('https://wrong.example.com/health/ready')).result, 'tls');
  assert.equal((await healthCheck(p, '93.184.216.35')).result, 'runner');
  assert.equal(calls, 3);
  west.grant.certificate = 'f'.repeat(64);
  await assert.rejects(send(), /Intake unavailable/u);
});
