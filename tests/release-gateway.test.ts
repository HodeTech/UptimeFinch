import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { productionSettings, type Settings } from '../src/release/core.ts';
import { gateway } from '../src/release/subscribers/gateway.ts';
import { randomToken, sha256Hex } from '../src/lib/crypto.ts';
import type { Sender } from '../src/release/subscribers/schema.ts';

function settings(): Settings & { mailKey: string; subscribers: Sender } {
  return {
    secret: randomToken(),
    from: 'mail@uptimefinch.com',
    mailKey: 're_' + randomToken(),
    staff: ['alice', 'bob'].map((identity, i) => ({
      identity,
      email: identity + '@example.invalid',
      name: identity,
      certificate: sha256Hex(identity),
      factor: (i ? 'B' : 'A').repeat(32),
      roles: ['operations', 'review', 'sales', 'integrations', 'support'],
    })),
    subscribers: {
      mode: 'qualification',
      account: 'fixture',
      region: 'eu',
      from: 'mail@alerts.uptimefinch.com',
      recipients: [sha256Hex('a@example.invalid')],
      rate: 10,
      daily: 60000,
      key: randomToken(),
      callback: randomToken(),
    },
  };
}
test('production settings reject invalid subscriber boundaries before opening any store', (t) => {
  const prev = process.env.UF_DISPOSABLE;
  t.after(() => {
    if (prev === undefined) delete process.env.UF_DISPOSABLE;
    else process.env.UF_DISPOSABLE = prev;
  });
  delete process.env.UF_DISPOSABLE;
  const valid = settings();
  assert.throws(() => productionSettings(valid));
  process.env.UF_DISPOSABLE = '1';
  productionSettings(valid);
  const override = { ...valid, applicationHolds: ['scale'] };
  assert.throws(() => productionSettings(override));
  for (const [name, values] of Object.entries({
    mode: ['production', null],
    from: ['test@example.invalid', 'user@uptimefinch.com', 'X@alerts.uptimefinch.com'],
    account: ['', 'a/'.repeat(5), 'a'.repeat(49)],
    region: ['EU', 'a/'],
    rate: [0, -1, 1.1, 11, '2'],
    daily: [0, -1, 1.1, 60001],
    paused: ['false', 0],
    recipients: [
      [],
      ['a@example.invalid'],
      ['F'.repeat(64)],
      Array(2).fill(sha256Hex('a')),
      Array.from({ length: 101 }, (_, i) => sha256Hex(String(i))),
    ],
    key: ['short', valid.subscribers.callback, valid.mailKey, valid.secret],
    callback: ['invalid', valid.mailKey, valid.secret, valid.subscribers.key],
  })) {
    for (const value of values)
      assert.throws(() => productionSettings({ ...valid, subscribers: { ...valid.subscribers, [name]: value } }), name);
  }
  const missing = settings();
  missing.staff[1]!.roles = ['review'];
  assert.throws(() => productionSettings(missing));
  const duplicate = settings();
  duplicate.staff[1]!.identity = 'alice';
  assert.throws(() => productionSettings(duplicate));
  assert.throws(() => productionSettings({ ...valid, mailKey: 'bad' }));
  assert.throws(() => productionSettings({ ...valid, secret: valid.mailKey }));
  productionSettings({ ...valid, subscribers: { ...valid.subscribers, paused: true, rate: 1, daily: 1 } });
});
test('private gateway wire contract and definitive versus indeterminate outcomes', async (t) => {
  const dir = mkdtempSync(tmpdir() + '/uf-g-'),
    socket = dir + '/g';
  const sender = settings().subscribers;
  const mail = {
    from: sender.from,
    to: 'a@example.invalid',
    headers: {},
    text: 'Synthetic test',
    subject: 'Test',
    attempt: randomToken(),
    intent: randomToken(),
    target: randomToken(),
  };
  let answer = '',
    status = 200;
  const server = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    assert.equal(req.method, 'POST');
    assert.equal(req.url, '/v1/email');
    assert.equal(req.headers.authorization, 'Bearer ' + sender.key);
    assert.equal(req.headers['idempotency-key'], mail.intent);
    assert.equal(req.headers['content-type'], 'application/json');
    assert.deepEqual(JSON.parse(body), { account: sender.account, region: sender.region, ...mail });
    if (answer === 'timeout') return;
    if (answer === 'close') {
      res.writeHead(200, { 'content-length': 64 });
      res.write('{');
      res.destroy();
      return;
    }
    res.writeHead(status);
    res.end(answer);
  });
  t.after(() => {
    server.closeAllConnections();
    server.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const send = gateway(sender, socket, 1000);
  assert.deepEqual(await send(mail), { result: 'unknown' });
  server.listen(socket);
  await once(server, 'listening');
  for (const response of [
    { result: 'accepted', message: 'receipt', at: Date.now() },
    { result: 'refused' },
    { result: 'temporary' },
    { result: 'temporary', retryAfter: 1234 },
  ]) {
    answer = JSON.stringify(response);
    assert.deepEqual(await send(mail), response);
  }
  for (answer of [
    'close',
    '{',
    ' '.repeat(2200) + '{"result":"refused"}',
    '{"result":"accepted"}',
    '{"result":"temporary","retryAfter":-1}',
    '{"result":"temporary","retryAfter":1.5}',
    '{"result":"temporary","retryAfter":"1"}',
    '{"result":"temporary","other":true}',
    '{"result":"refused","result":"temporary"}',
    'null',
    '{"result":"other"}',
  ]) {
    assert.deepEqual(await send(mail), { result: 'unknown' });
  }
  answer = '{"result":"refused"}';
  status = 503;
  assert.deepEqual(await send(mail), { result: 'unknown' });
  answer = 'timeout';
  assert.deepEqual(await gateway(sender, socket, 60)(mail), { result: 'unknown' });
});

test('External monitoring stays separate from disposable transports and the held shared deployment', (t) => {
  const previous = process.env.UF_DISPOSABLE;
  t.after(() => {
    if (previous === undefined) delete process.env.UF_DISPOSABLE;
    else process.env.UF_DISPOSABLE = previous;
  });
  delete process.env.UF_DISPOSABLE;
  const { subscribers: _, ...pilot } = settings();
  const monitoring = { mode: 'external' as const, targets: [], grants: [] };
  productionSettings({ ...pilot, monitoring });
  assert.throws(() => productionSettings({ ...pilot, monitoring: { ...monitoring, regions: {} } }));
  assert.throws(() => productionSettings({ ...pilot, monitoring: { ...monitoring, diagnostics: [] } }));
  const { mailKey, ...common } = pilot;
  const shared = { ...common, profile: 'shared-cx33' as const, operations: true as const };
  productionSettings(shared);
  assert.throws(() => productionSettings({ ...shared, monitoring }));
  assert.throws(() => productionSettings({ ...shared, mailKey }));
  process.env.UF_DISPOSABLE = '1';
  assert.throws(() => productionSettings({ ...pilot, monitoring }));
});
