import assert from 'node:assert/strict';
import test from 'node:test';
import { execFileSync } from 'node:child_process';
import { promises as dns } from 'node:dns';
import { chmodSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:https';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { randomToken, sha256Hex } from '../src/lib/crypto.ts';
import { productionSettings, type Settings } from '../src/release/core.ts';
import { discover, validateRoutes, type Profile } from '../src/release/hodeconnect/catalog.ts';
import { connect, loadIdentities, rights, utc } from '../src/release/hodeconnect/client.ts';
import { mailRoute } from './support/hodeconnect.ts';

const privateRoute = (profile: Profile) => ({
  ...mailRoute(profile),
  scope: 'hodetech/uptimefinch/' + profile + '/staging',
  origin: 'https://api.example.test',
  ip: '10.0.0.2',
});

test('HodeConnect settings isolate disposable, private and held deployments before opening a store', (t) => {
  const previous = process.env.UF_DISPOSABLE;
  t.after(() => {
    if (previous === undefined) delete process.env.UF_DISPOSABLE;
    else process.env.UF_DISPOSABLE = previous;
  });
  delete process.env.UF_DISPOSABLE;
  const accounts = privateRoute('accounts');
  const settings: Settings = {
    secret: randomToken(),
    from: 'mail@uptimefinch.com',
    staff: ['one', 'two'].map((identity) => ({
      identity, certificate: sha256Hex(identity), name: identity, email: identity + '@example.org',
      factor: 'A'.repeat(32), roles: ['review', 'operations'],
    })),
    hodeConnect: { accounts, operations: privateRoute('operations') },
  };
  productionSettings(settings);
  assert.throws(() => productionSettings({ ...settings, hodeConnect: { accounts } }));
  assert.throws(() => productionSettings({ ...settings, profile: 'shared-cx33', operations: true }));
  for (const change of [
    { ip: '10.1.invalid' }, { ip: '192.0.2.1' }, { ip: '10.0.0.256' }, { ip: undefined },
    { origin: 'https://a..b.com' }, { origin: 'https://-private.example.test' },
    { origin: 'https://private-.example.test' }, { origin: 'https://' + 'a'.repeat(64) + '.test' },
  ]) {
    const route = { ...accounts, ...change };
    assert.throws(() => validateRoutes({ accounts: route }, false));
    assert.throws(() => connect('accounts', route, {}));
  }
  assert.throws(() => validateRoutes({ accounts: { ...accounts, address: ' accounts@example.org' } }, false));
  process.env.UF_DISPOSABLE = '1';
  assert.throws(() => productionSettings(settings));
  assert.throws(() => validateRoutes({ accounts: mailRoute('alerts') }, true));
  productionSettings({ ...settings, hodeConnect: { accounts: mailRoute(), operations: mailRoute('operations') } });
});

test('private DNS requires every answer to match the pinned address before using a grant', async (t) => {
  const route = privateRoute('accounts');
  const expected = { address: route.ip, family: 4 };
  let results = [expected];
  const lookup = t.mock.method(dns, 'lookup', async () => results);
  const client = connect('accounts', route, {});
  await assert.rejects(client.discovery('events'), { code: 'trust', detail: 'missing' });
  assert.deepEqual(lookup.mock.calls[0]?.arguments, ['api.example.test', { all: true }]);
  for (results of [[], [expected, { address: '192.0.2.1', family: 4 }], [{ address: '::1', family: 6 }]]) {
    await assert.rejects(client.discovery('events'), { code: 'trust', detail: 'dns' });
  }
  lookup.mock.mockImplementation(async () => { throw new Error('synthetic lookup failure'); });
  await assert.rejects(client.discovery('events'), { code: 'unconfirmed' });
});

test('discovery pins the product sender, exact direct-only permissions and receipt retention', () => {
  const route = { ...mailRoute(), address: 'Accounts@example.org' };
  validateRoutes({ accounts: route }, true);
  const sender = { profile: 'accounts', address: route.address, class: 'identity', replyProfiles: [] };
  const cap = {
    apiVersion: 2, scope: route.scope, policyRevision: 1, credentialExpiresAt: utc(Date.now() + 60_000),
    rights: ['messages.write'], retentionDays: 32, quota: { mode: 'off', revision: 0 },
    content: ['direct'], senders: [sender], copies: false, assets: false, schedule: false,
  };
  discover(route, 'accounts', 'messages.write', cap);
  discover(route, 'accounts', 'messages.write', { ...cap, validitySeconds: 90 * 86400 });
  for (const mode of ['off', 'warn', 'enforce']) {
    discover(route, 'accounts', 'messages.write', { ...cap, content: ['template', 'direct'],
      quota: { mode, revision: 12 }, classifications: [{ key: 'sign-in-code', version: '1' }],
      senders: [{ ...sender, profile: 'alerts', class: 'notification' }, sender],
    });
  }
  for (const invalid of [
    { copies: true }, { assets: true }, { schedule: true }, { content: ['template'] },
    { content: ['direct', 'direct'] }, { retentionDays: 33 }, { retentionDays: 31 },
    { senders: [{ ...sender, replyProfiles: ['reply'] }] },
    { senders: [{ ...sender, address: route.address.toLowerCase() }] },
    { defaultProfile: 'unknown' }, { validitySeconds: 0 }, { validitySeconds: 90 * 86400 + 1 },
    { diagnostic: true }, { quota: { ...cap.quota, diagnostic: true } },
    { senders: [{ ...sender, diagnostic: true }] },
    { senders: [{ ...sender, name: 'Accounts\u2028Team' }] },
    { senders: [sender, { ...sender, address: route.address.toLowerCase() }] },
    { senders: [sender, { ...sender, profile: 'other', address: 'bad..local@example.org' }] },
    { senders: [sender, { ...sender, profile: 'invalid type' }] },
    { defaultAddress: route.address, senders: [sender, { ...sender, profile: 'alerts', class: 'notification' }] },
    { senders: [sender, sender] }, { senders: [{ ...sender, class: 'notification' }] },
    { classifications: [{ key: 'bad tag', version: '1' }] }, { classifications: [{ key: 'test', version: '0' }] },
  ]) assert.throws(() => discover(route, 'accounts', 'messages.write', { ...cap, ...invalid }));
  const read = { ...cap, rights: ['events.read'], senders: [], content: [] };
  discover(route, 'accounts', 'events.read', read);
  assert.throws(() => discover(route, 'accounts', 'events.read', { ...read, assets: true }));
});

test('sender syntax is narrower than recipient syntax and only the exact advertised address is eligible', () => {
  const route = mailRoute();
  validateRoutes({ accounts: { ...route, address: 'Accounts+Team@example.org' } }, true);
  for (const address of ['ops%team@example.org', 'staff@3example.123', 'ops@example.org\n', 'K@example.org'])
    assert.throws(() => validateRoutes({ accounts: { ...route, address } }, true));
});

test('credential directories, ancestors and individual files fail closed without exposing paths', async (t) => {
  const parent = realpathSync.native(mkdtempSync(tmpdir() + '/uf-hc-rights-'));
  t.after(() => rmSync(parent, { recursive: true, force: true }));
  const dir = mkdtempSync(parent + '/credentials-');
  symlinkSync(parent, parent + '/alias');
  assert.throws(() => loadIdentities('accounts', parent + '/alias' + dir.slice(parent.length)), {
    code: 'trust', detail: 'symlink',
  });
  assert.throws(() => loadIdentities('accounts', dir + '/missing'), { code: 'trust', detail: 'missing' });
  assert.throws(() => loadIdentities('accounts', 'relative'), { code: 'trust', detail: 'missing' });
  for (const mode of [0o755, 0o550, 0o750]) {
    chmodSync(dir, mode);
    assert.throws(() => loadIdentities('accounts', dir), { code: 'trust', detail: 'mode' });
  }
  chmodSync(dir, 0o700);
  const file = dir + '/hc-accounts-events.read-token';
  const checkFailure = async (detail: string) => {
    const ids = loadIdentities('accounts', dir);
    assert.ok(!ids['events.read'] && !JSON.stringify(ids.faults).includes(dir));
    await assert.rejects(connect('accounts', mailRoute(), ids).discovery('events'), { code: 'trust', detail });
  };
  await checkFailure('missing');
  writeFileSync(file, randomToken(), { mode: 0o700 });
  await checkFailure('mode');
  for (const mode of [0o640, 0o440, 0o644]) {
    chmodSync(file, mode);
    await checkFailure('mode');
  }
  chmodSync(file, 0o600);
  writeFileSync(file, 'a'.repeat(257));
  await checkFailure('file');
  writeFileSync(file, randomToken());
  writeFileSync(dir + '/hc-accounts-events.read-expires', '2030-01-01', { mode: 0o400 });
  await checkFailure('invalid');
  rmSync(file);
  writeFileSync(dir + '/target', randomToken(), { mode: 0o400 });
  symlinkSync(dir + '/target', file);
  await checkFailure('symlink');
});

// Isolated mTLS fixture for the normal test suite. The paired check exercises the actual service.
test('REST v2 wire contract separates grants, preserves key and body, and limits retained response data', async (t) => {
  const dir = realpathSync.native(mkdtempSync(tmpdir() + '/uf-hc-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(
    dir + '/config',
    `[req]
distinguished_name=dn
prompt=no
x509_extensions=ext
[dn]
CN=localhost
[ext]
basicConstraints=critical,CA:TRUE
subjectAltName=IP:127.0.0.1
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
      'key',
      '-out',
      'cert',
      '-config',
      'config',
    ],
    { cwd: dir, stdio: 'ignore' }
  );
  const key = readFileSync(dir + '/key'),
    cert = readFileSync(dir + '/cert');
  const route = mailRoute();
  const expires = utc(Date.now() + 3600000);
  for (const right of rights) {
    const files = { 'client-key.pem': key, 'client.pem': cert, 'ca.pem': cert, token: randomToken(), expires };
    for (const [suffix, content] of Object.entries(files))
      writeFileSync(dir + '/hc-accounts-' + right + '-' + suffix, content, { mode: suffix === 'token' ? 0o600 : 0o400 });
  }
  const ids = loadIdentities('accounts', dir);
  chmodSync(dir, 0o500);
  try {
    assert.deepEqual(loadIdentities('accounts', dir), ids);
  } finally {
    chmodSync(dir, 0o700);
  }
  const calls: Array<{ method?: string; url?: string; key?: string; body: string; valid: boolean }> = [];
  let answer: unknown;
  let status = 200;
  let retry = '9';
  let copies = false;
  let credentialExpiresAt = expires;
  const requestId = 'req_fixture';
  const server = createServer(
    { key, cert, ca: cert, requestCert: true, rejectUnauthorized: true },
    async (req, res) => {
      const right = rights.find((r) => req.headers.authorization === 'Bearer ' + ids[r]?.token);
      let body = '';
      for await (const chunk of req) body += chunk;
      const url = req.url!,
        writer = right === 'messages.write';
      const discovery = url === '/v2/capabilities';
      const required = url.includes('/cancel')
        ? 'messages.cancel'
        : url.startsWith('/v2/events?')
          ? 'events.read'
          : url.startsWith('/v2/messages/msg_') || url.endsWith('/lookup')
            ? 'messages.read'
            : 'messages.write';
      const valid =
        !!right &&
        (discovery || right === required) &&
        req.headers['x-hodeconnect-expected-scope'] === route.scope &&
        !req.headers['x-hodeconnect-probe'];
      calls.push({
        method: req.method,
        url,
        key: req.headers['idempotency-key'] as string | undefined,
        body,
        valid,
      });
      res.writeHead(status, { 'content-type': 'application/json', 'x-request-id': requestId, 'retry-after': retry });
      res.end(
        JSON.stringify(
          discovery
            ? {
                apiVersion: 2,
                rights: [right],
                scope: route.scope,
                policyRevision: 1,
                credentialExpiresAt,
                retentionDays: 32,
                quota: { mode: 'off', revision: 0 },
                copies,
                assets: false,
                schedule: false,
                senders: writer
                  ? [{ profile: 'accounts', address: route.address, class: 'identity', replyProfiles: [] }]
                  : [],
                content: writer ? ['direct'] : [],
              }
            : answer
        )
      );
    }
  );
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.close();
  });
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  route.origin = 'https://127.0.0.1:' + address.port;
  const spans: unknown[] = [];
  const api = connect('accounts', route, ids, (...span) => spans.push(span));
  const unavailable = connect('accounts', route, { ...ids, 'events.read': undefined });
  await assert.rejects(unavailable.discovery('events'), { code: 'trust' });
  const reader = connect('accounts', route, { ...ids, 'messages.write': undefined, 'messages.cancel': undefined });
  await reader.discovery('read');
  assert.equal(calls.length, 2);
  const writer = ids['messages.write']!;
  for (const [detail, changes] of [
    ['expired', { bindingEnd: Date.now() }],
    ['invalid', { token: ids['events.read']!.token }],
    ['tls', { ca: Buffer.from('invalid trust root') }],
  ] as const) {
    const refused = connect('accounts', route, { ...ids, 'messages.write': { ...writer, ...changes } });
    await assert.rejects(refused.discovery('write'), { code: 'trust', detail });
  }
  copies = true;
  await assert.rejects(api.discovery('write'), { code: 'trust', detail: 'capabilities' });
  copies = false;
  credentialExpiresAt = '2030-02-30T00:00:00.123Z';
  await assert.rejects(api.discovery('write'), { code: 'trust', detail: 'capabilities' });
  credentialExpiresAt = new Date(Date.now() + 600000).toISOString().replace(/\.\d{3}Z$/u, '.123Z');
  assert.equal((await api.discovery('write')).end, Date.parse(credentialExpiresAt));
  credentialExpiresAt = new Date(Date.now()).toISOString();
  await assert.rejects(api.discovery('write'), { code: 'trust', detail: 'expired' });
  credentialExpiresAt = expires;
  assert.equal((await api.discovery()).quota.mode, 'off');
  const id = 'msg_' + randomToken(18),
    submission = 'sub_' + randomToken(18),
    intent = randomToken(24);
  const acceptedAt = utc(Date.now()),
    expiresAt = utc(Date.now() + 600000);
  const content = { locale: 'tr-TR', subject: 'Sentetik', text: 'Yalnız yerel kontrol' };
  const body = JSON.stringify({
    sender: { profile: 'accounts', address: route.address },
    to: [{ address: 'fixture@example.org' }],
    content,
    expiresAt,
  });
  const selection = { mode: 'direct', senderProfile: 'accounts', resolvedLocale: 'tr-TR', policyRevision: 1 };
  answer = { valid: true, recipientCount: 1, selection };
  await api.validate(body);
  assert.equal(calls.at(-1)?.key, undefined);
  answer = { valid: true, recipientCount: 1, selection, diagnostic: content.text };
  await assert.rejects(api.validate(body), { code: 'unconfirmed' });
  const receipt = {
    id: submission,
    selection,
    acceptedAt,
    expiresAt,
    recipients: [{ role: 'to', index: 0, messageId: id, state: 'queued', revision: 1 }],
  };
  answer = receipt;
  status = 202;
  assert.deepEqual(await api.submit(intent, body), receipt);
  assert.deepEqual(calls.at(-1), { method: 'POST', url: '/v2/messages', body, key: intent, valid: true });
  status = 200;
  assert.deepEqual(await api.lookup(intent, body), receipt);
  assert.equal(calls.at(-1)?.body, JSON.stringify({ key: intent }));
  answer = { ...receipt, recipients: [{ ...receipt.recipients[0], index: 1 }] };
  await assert.rejects(api.lookup(intent, body), { code: 'unconfirmed' });
  const msg = { id, state: 'cancelled', revision: 2, updatedAt: acceptedAt, acceptedAt, expiresAt };
  const result = { id: submission, recipientCount: 1, results: [msg] };
  answer = { ...result, diagnostic: content.text };
  await assert.rejects(api.cancelSubmission(intent), { code: 'unconfirmed' });
  answer = result;
  assert.deepEqual(await api.cancelSubmission(intent), result);
  answer = { cancelled: true };
  assert.deepEqual(await api.lookup(intent, body), answer);
  answer = msg;
  assert.deepEqual(await api.cancel(id), msg);
  assert.equal(calls.at(-1)?.body, '');
  assert.equal(calls.at(-1)?.method, 'POST');
  assert.deepEqual(await api.status(id), msg);
  assert.equal(calls.at(-1)?.method, 'GET');
  const proof = { id, state: 'unknown', cancellationRequested: true };
  for (answer of [proof, { ...proof, deliveredAt: acceptedAt },
    { ...proof, providerAcceptedAt: new Date(acceptedAt).toISOString() }]) {
    assert.deepEqual(await api.delivery(id), answer);
    assert.equal(calls.at(-1)?.url, '/v2/messages/' + id + '/delivery');
    assert.equal(calls.at(-1)?.method, 'GET');
    assert.equal(calls.at(-1)?.key, undefined);
    assert.equal(calls.at(-1)?.body, '');
  }
  await assert.rejects(api.status(id), { code: 'unconfirmed' });
  for (answer of [msg, { id, state: 'cancelled', cancellationRequested: false }, { ...proof, revision: 1 }, { ...proof, id: 'msg_' + 'x'.repeat(24) },
    { ...proof, providerId: 'synthetic' }, { ...proof, deliveredAt: '2030-02-30T01:02:03Z' },
    { ...proof, state: 'success' }, { ...proof, providerAcceptedAt: null }, { ...proof, cancellationRequested: 1 }])
    await assert.rejects(api.delivery(id), { code: 'unconfirmed' });
  const page = {
    items: [{ eventId: 'evt_' + randomToken(18), kind: 'cancellation', recordedAt: acceptedAt, message: msg }],
    nextCursor: randomToken(),
  };
  answer = page;
  assert.deepEqual(await api.events(), page);
  answer = { ...page, diagnostic: content.text };
  await assert.rejects(api.events(page.nextCursor), { code: 'unconfirmed' });
  answer = { ...page, items: [{ ...page.items[0], kind: 'unsupported' }] };
  await assert.rejects(api.events(page.nextCursor), { code: 'unconfirmed' });
  assert.equal(calls.at(-1)?.url, '/v2/events?limit=50&after=' + page.nextCursor);
  status = 429;
  answer = { code: 'quota_exceeded', requestId };
  await assert.rejects(api.submit(intent, body), { code: 'quota_exceeded', status: 429, retry: 9000 });
  retry = '7200';
  await assert.rejects(api.submit(intent, body), { code: 'quota_exceeded', status: 429, retry: 7200000 });
  answer = { code: 'quota_exceeded', requestId: 'req_different' };
  await assert.rejects(api.submit(intent, body), { code: 'unconfirmed' });
  status = 503;
  answer = { code: 'unavailable', requestId };
  retry = String(32 * 86400);
  await assert.rejects(api.submit(intent, body), { code: 'unavailable', retry: 32 * 86400000 });
  retry = '99999999999999';
  await assert.rejects(api.submit(intent, body), { code: 'trust', detail: 'retry_after', status: 503 });
  const count = calls.length;
  await assert.rejects(api.submit(intent, body), { code: 'trust' });
  assert.equal(calls.length, count);
  assert.ok(calls.every((c) => c.valid));
  for (const privateValue of [intent, content.text, id, page.nextCursor, ids['messages.write']!.token])
    assert.ok(!JSON.stringify(spans).includes(privateValue));
});
