import assert from 'node:assert/strict';
import test from 'node:test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:https';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { randomToken } from '../src/lib/crypto.ts';
import { connect, loadIdentities, rights, utc } from '../src/release/hodeconnect/client.ts';
import { mailRoute } from './support/hodeconnect.ts';

// Isolated mTLS fixture for the normal test suite. The paired check exercises the actual service.
test('REST v2 wire contract separates grants, preserves key and body, and limits retained response data', async (t) => {
  const dir = mkdtempSync(tmpdir() + '/uf-hc-');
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
      writeFileSync(dir + '/hc-accounts-' + right + '-' + suffix, content, { mode: 0o400 });
  }
  const ids = loadIdentities('accounts', dir);
  const calls: Array<{ method?: string; url?: string; key?: string; body: string; valid: boolean }> = [];
  let answer: unknown;
  let status = 200;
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
      res.writeHead(status, { 'content-type': 'application/json', 'x-request-id': requestId, 'retry-after': '9' });
      res.end(
        JSON.stringify(
          discovery
            ? {
                apiVersion: 2,
                rights: [right],
                scope: route.scope,
                policyRevision: 1,
                credentialExpiresAt: expires,
                retentionDays: 32,
                quota: { mode: 'off', revision: 0 },
                copies: false,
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
  assert.deepEqual(await api.cancelSubmission(intent), result);
  answer = { cancelled: true };
  assert.deepEqual(await api.lookup(intent, body), answer);
  answer = msg;
  assert.deepEqual(await api.cancel(id), msg);
  assert.equal(calls.at(-1)?.body, '');
  assert.equal(calls.at(-1)?.method, 'POST');
  assert.deepEqual(await api.status(id), msg);
  assert.equal(calls.at(-1)?.method, 'GET');
  const page = {
    items: [{ eventId: 'evt_' + randomToken(18), kind: 'cancellation', recordedAt: acceptedAt, message: msg }],
    nextCursor: randomToken(),
  };
  answer = page;
  assert.deepEqual(await api.events(), page);
  answer = { ...page, items: [{ ...page.items[0], kind: 'unsupported' }] };
  await assert.rejects(api.events(page.nextCursor), { code: 'unconfirmed' });
  assert.equal(calls.at(-1)?.url, '/v2/events?limit=50&after=' + page.nextCursor);
  status = 429;
  answer = { code: 'quota_exceeded', requestId };
  await assert.rejects(api.submit(intent, body), { code: 'quota_exceeded', status: 429, retry: 9000 });
  answer = { code: 'quota_exceeded', requestId: 'req_different' };
  await assert.rejects(api.submit(intent, body), { code: 'unconfirmed' });
  assert.ok(calls.every((c) => c.valid));
  for (const privateValue of [intent, content.text, id, page.nextCursor, ids['messages.write']!.token])
    assert.ok(!JSON.stringify(spans).includes(privateValue));
});
