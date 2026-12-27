// Additional M4f cases against the pinned, disposable HodeConnect lab. No external delivery adapter.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { validateRoutes } from '../src/release/hodeconnect/catalog.ts';
import { connect, utc } from '../src/release/hodeconnect/client.ts';
import { render, templateVersion } from '../src/release/hodeconnect/content.ts';
import { copy } from '../src/release/subscribers/views.ts';
import { subscriberExercise } from './m4f-subscriber.mjs';

const token = () => randomBytes(32).toString('base64url');
const classification = { key: 'support-reply', version: String(templateVersion) };
const origin = 'https://subscribe.uptimefinch.com';
const missing = { status: 404, code: 'missing' };
const invalid = { status: 422, code: 'invalid_message' };

function envelope({ route }, profile, content) {
  return {
    sender: { profile, address: route.address },
    to: [{ address: 'operator@example.org' }],
    content,
    reference: token(),
    expiresAt: utc(Date.now() + 180000),
  };
}

// Drop only the local test server's reply, after the producer has committed the requested operation.
async function loseReply(api, expected, request) {
  let status;
  api.prependOnceListener('request', (_req, response) => {
    response.end = () => {
      status = response.statusCode;
      return response.destroy();
    };
  });
  await assert.rejects(request(), { status: 0, code: 'unconfirmed' });
  assert.equal(status, expected);
}

export function mailbox(hc, service, app) {
  class Counter extends hc.Sink {
    count = 0;
    async sendOnce(mail) {
      this.count++;
      this.latest = mail;
      return super.sendOnce(mail);
    }
  }
  const sink = new Counter();
  return {
    async deliver() {
      const prior = sink.count;
      assert.equal(await hc.dispatch(service, app, sink), true);
      assert.equal(sink.count, prior + 1);
      const mail = sink.latest;
      sink.latest = undefined;
      return mail;
    },
    async empty(expected) {
      assert.equal(await hc.dispatch(service, app, sink), false);
      assert.equal(sink.count, expected);
    },
  };
}

async function profiles(hc, db, a, b) {
  const scope = a.route.scope;
  const key = token();
  const billing = render('en-US', { kind: 'renewal-reminder', plan: 'Team', renewalDate: '2027-01-01' });
  const incident = render('en-US', { kind: 'monitor-change', monitor: 'Service', incidentId: '42-1', state: 'down' });
  const bill = JSON.stringify(envelope(a, 'billing', billing));
  const notice = JSON.stringify(envelope(b, 'alerts', incident));
  const reply = JSON.stringify(envelope(a, 'operations', render('en-US', { kind: 'support-reply' })));
  await assert.rejects(a.operations.validate(bill), { status: 422 });
  const second = token();
  const [receipt] = await Promise.all([
    a.billing.submit(key, bill),
    loseReply(b.api, 202, () => b.alerts.submit(key, notice)),
  ]);
  const foreign = await b.alerts.lookup(key, notice);
  const queued = await a.operations.submit(second, reply);
  const id = receipt.recipients[0].messageId;
  const other = foreign.recipients[0].messageId;
  assert.notEqual(receipt.id, foreign.id);
  assert.notEqual(id, other);
  assert.equal(receipt.selection.senderProfile, 'billing');
  assert.equal(queued.selection.senderProfile, 'operations');
  await assert.rejects(a.operations.submit(key, bill), { status: 403 });
  await assert.rejects(a.catalog.submit(key, reply), { status: 409, code: 'conflict' });
  await assert.rejects(b.alerts.status(id), missing);
  await assert.rejects(b.alerts.delivery(id), missing);
  const cursor = (await b.alerts.events()).nextCursor;
  await assert.rejects(a.billing.events(cursor), { status: 400 });

  await hc.control(db.operator, [a.app], ['pause', scope, '0', 'LAB-150']);
  await assert.rejects(a.billing.submit(token(), bill), { status: 503, code: 'unavailable', retry: 30000 });
  assert.deepEqual(await a.billing.submit(key, bill), receipt);
  await loseReply(a.api, 200, () => a.billing.cancelSubmission(key));
  const cancelled = await a.billing.cancelSubmission(key);
  assert.equal(cancelled.results[0].id, id);
  assert.equal(cancelled.results[0].state, 'cancelled');
  assert.deepEqual(await a.billing.delivery(id), { id, state: 'cancelled', cancellationRequested: true });
  await a.sink.empty(0);
  assert.equal((await a.operations.status(queued.recipients[0].messageId)).state, 'queued');

  // A paused neighbor cannot block a new intent or disturb the earlier receipt.
  const extra = await b.alerts.submit(second, JSON.stringify({ ...JSON.parse(notice), reference: token() }));
  await b.alerts.cancel(extra.recipients[0].messageId);
  await b.sink.deliver();
  assert.deepEqual(await b.alerts.submit(key, notice), foreign);
  assert.equal((await b.alerts.delivery(other)).state, 'delivered');
  await b.sink.empty(1);
  await hc.control(db.operator, [a.app], ['resume', scope, '1', 'LAB-151']);
  await a.sink.deliver();
  assert.deepEqual(await a.operations.submit(second, reply), queued);
  assert.deepEqual(await a.billing.submit(key, bill), receipt);
  await a.sink.empty(1);
  const items = (await a.operations.events()).items;
  assert.ok(items.some((e) => e.message.id === id && e.kind === 'cancellation'));
  assert.ok(items.some((e) => e.message.id === queued.recipients[0].messageId && e.message.state === 'delivered'));
  assert.ok(items.every((e) => e.message.id !== other));
  console.log('M4f · shared sender, independent scopes, pause/resume, lost replies and replay passed · one sink handoff per eligible intent');
  return { cursor, key, notice, foreign, other };
}

async function quotas(hc, db, a) {
  const client = a.operations;
  const scope = a.route.scope;
  const warning = {
    id: 'type', mode: 'warn', measure: 'accepted', period: { seconds: 3600 },
    limit: 1, direct: true, senderProfile: 'operations', classification,
  };
  const message = envelope(a, 'operations', render('en-US', { kind: 'support-reply' }));
  const raw = JSON.stringify({ ...message, classification });
  const key = token();
  const stale = { ...classification, version: String(templateVersion + 1) };
  await assert.rejects(client.validate(JSON.stringify({ ...message, classification: stale })), invalid);
  await hc.applyRules(db.operator, scope, 'review', 0, [warning]);
  assert.deepEqual((await client.discovery('write')).quota, { revision: 1, mode: 'warn' });
  const first = await client.submit(key, raw);
  const second = await client.submit(token(), JSON.stringify({ ...message, reference: token(), classification }));
  await assert.rejects(client.submit(key, JSON.stringify(message)), { status: 409, code: 'conflict' });
  await hc.applyRules(db.operator, scope, 'review', 1, [{ ...warning, mode: 'enforce' }]);
  assert.deepEqual((await client.discovery('write')).quota, { revision: 2, mode: 'enforce' });
  await assert.rejects(client.submit(token(), raw), (e) => e.status === 429 && e.code === 'quota_exceeded' && e.retry > 0);
  assert.deepEqual(await client.submit(key, raw), first);
  await a.sink.deliver();
  await a.sink.deliver();
  await a.sink.empty(3);
  for (const receipt of [first, second]) {
    assert.equal((await client.status(receipt.recipients[0].messageId)).state, 'delivered');
  }
  await client.events();
  const report = await hc.usage(db.reports, scope, {
    action: 'usage', basis: 'admitted', start: new Date(Date.now() - 60000).toISOString(),
    end: new Date(Date.now() + 1000).toISOString(), zone: 'UTC', interval: 'day', classification,
  }, 'admin');
  assert.equal(report.total.admitted, 2);
  assert.equal(report.total.sent, 2);
  assert.equal(report.rules[0].used, '2');
  assert.equal(report.items[0].notification, classification.key);
  assert.equal(report.items[0].variant, classification.version);
  assert.ok(report.health.api && report.health.feed);
  await hc.applyRules(db.operator, scope, 'review', 2, []);
  assert.deepEqual((await client.discovery('write')).quota, { revision: 3, mode: 'off' });
  console.log('M4f · typed direct mail, warn/enforce/off and audited usage passed · two admissions, two sink handoffs');
}

async function evidence(service, a) {
  const client = a.operations;
  const payload = JSON.stringify(envelope(a, 'operations', render('en-US', { kind: 'support-reply' })));
  const id = (await client.submit(token(), payload)).recipients[0].messageId;
  const job = await service.claim(a.app);
  assert.ok(job);
  await assert.rejects(client.cancel(id), { status: 409, code: 'too_late' });
  assert.deepEqual(await client.delivery(id), { id, state: 'dispatching', cancellationRequested: true });
  const receiptId = token();
  await service.settle(a.app, job, { outcome: 'accepted', receiptId });
  assert.deepEqual(await client.delivery(id), { id, state: 'submitted', cancellationRequested: true });
  const deliveredAt = new Date().toISOString();
  const providerAcceptedAt = new Date(Date.now() - 1000).toISOString();
  const feedback = { receiptId, destination: job.to.address, attemptId: job.attemptId };
  assert.ok(await service.feedback(a.app, { ...feedback, kind: 'delivered', eventKey: token(), occurredAt: deliveredAt }));
  const status = await client.status(id);
  assert.deepEqual(await client.delivery(id), { id, state: 'delivered', cancellationRequested: true, deliveredAt });
  const late = { ...feedback, kind: 'accepted', eventKey: token(), occurredAt: providerAcceptedAt };
  assert.ok(await service.feedback(a.app, late));
  await service.feedback(a.app, late);
  assert.deepEqual(await client.status(id), status);
  assert.deepEqual(await client.delivery(id), { id, state: 'delivered', cancellationRequested: true, deliveredAt, providerAcceptedAt });
  // A contradiction forces investigation. Late acceptance must not enqueue another dispatch.
  const second = await client.submit(token(), JSON.stringify({ ...JSON.parse(payload), reference: token() }));
  const refused = second.recipients[0].messageId;
  const attempt = await service.claim(a.app);
  assert.ok(attempt);
  await service.settle(a.app, attempt, { outcome: 'not_accepted', reason: 'throttled' });
  assert.equal((await client.cancel(refused)).state, 'cancelled');
  assert.ok(await service.feedback(a.app, {
    kind: 'accepted', eventKey: token(), receiptId: token(), attemptId: attempt.attemptId,
    destination: attempt.to.address, occurredAt: providerAcceptedAt,
  }));
  assert.deepEqual(await client.delivery(refused), {
    id: refused, state: 'unknown', cancellationRequested: true, providerAcceptedAt,
  });
  await a.sink.empty(3);
  console.log('M4f · cancellation during dispatch, late, duplicate and contradictory feedback passed');
}

async function retention(hc, db, vault, b, { cursor, key, notice, foreign, other }) {
  const client = b.alerts;
  const sweep = (ms) => new hc.Service(db.pool, vault, () => Date.now() + ms).sweep(b.app);
  const expiring = await client.submit(token(), JSON.stringify({ ...JSON.parse(notice), reference: token() }));
  assert.equal((await sweep(240000)).resolved, 1);
  assert.equal((await client.status(expiring.recipients[0].messageId)).state, 'expired');
  const before = await client.events();
  assert.equal((await sweep(8 * 86400000)).events, before.items.length);
  await assert.rejects(client.events(cursor), { status: 410, code: 'cursor_expired' });
  assert.deepEqual(await client.lookup(key, notice), foreign);
  assert.equal((await client.status(other)).state, 'delivered');
  assert.deepEqual(await client.events(), { items: [], nextCursor: before.nextCursor });
  assert.ok((await sweep(33 * 86400000)).messages > 0);
  await assert.rejects(client.lookup(key, notice), missing);
  await assert.rejects(client.delivery(other), missing);
  await assert.rejects(client.status(other), missing);
  await b.sink.empty(1);
  console.log('M4f · expiry, day-eight event loss and day-33 receipt removal passed');
}

// Synthetic subscriber traffic never uses the live subscriber ledger or an external adapter.
async function oneClick(hc, a, b, url) {
  const unsubscribe = { url, oneClick: true };
  const individual = { unsubscribe, visibility: 'individual' };
  const word = copy('tr');
  const content = {
    locale: 'tr-TR',
    subject: 'UptimeFinch · ' + word.incident,
    text: [word.incident + ' · API · 12:00 UTC', word.preferences, word.unsubscribe, word.deletion].join('\n\n'),
  };
  const pending = await a.operations.discovery('write');
  assert.ok(!pending.oneClickOrigins?.includes(new URL(url).origin));
  // A missing grant leaves the message unsent. Probe the server policy only via non-admitting validation.
  await assert.rejects(a.operations.validate(JSON.stringify({
    ...envelope(a, 'operations', content), ...individual,
  })), invalid);
  await a.sink.empty(3);

  const client = b.alerts;
  const allowed = await client.discovery('write');
  assert.ok(allowed.oneClickOrigins?.includes(new URL(url).origin));
  const message = { ...envelope(b, 'alerts', content), ...individual };
  // Change only the scheme of the approved URL for the validation-only rejection case.
  const insecure = new URL(url);
  insecure.protocol = 'http:';
  for (const override of [
    { visibility: 'shared' },
    { unsubscribe: { ...unsubscribe, url: 'https://unapproved.example.org/stop' } },
    { unsubscribe: { ...unsubscribe, url: insecure.href } },
  ]) {
    await assert.rejects(client.validate(JSON.stringify({ ...message, ...override })), invalid);
  }
  const raw = JSON.stringify(message);
  await client.validate(raw);
  const key = token();
  const receipt = await client.submit(key, raw);
  const mail = await b.sink.deliver();
  assert.ok(mail.text === content.text && !mail.text.includes(url));
  assert.deepEqual(await client.submit(key, raw), receipt);
  await b.sink.empty(2);
  assert.ok(!JSON.stringify([receipt, await client.events()]).includes(url));

  // Serialize with the producer's pure MIME builder. No provider call or DKIM qualification.
  const headers = hc.rawAlert(mail, { to: mail.to, cc: [] }).toString().split('\r\n\r\n')[0].split('\r\n');
  const list = headers.filter((line) => line.startsWith('List-'));
  assert.equal(list.length, 2);
  assert.ok(list[1] === 'List-Unsubscribe-Post: List-Unsubscribe=One-Click');
  return /^List-Unsubscribe: <([^>]+)>$/u.exec(list[0])?.[1];
}

export async function exerciseFleet(hc, db, service, vault, lab) {
  const shared = { name: 'combined', members: ['billing', 'operations'], classifications: [classification] };
  const neighbor = { name: 'neighbor', oneClickOrigins: [origin] };
  await lab('billing', shared, (a) => lab('alerts', neighbor, async (b) => {
    const routes = { billing: a.route, operations: { ...a.route, classify: [classification.key] }, alerts: b.route };
    validateRoutes(routes, true);
    a.sink = mailbox(hc, service, a.app);
    b.sink = mailbox(hc, service, b.app);
    a.billing = connect('billing', routes.billing, a.ids);
    a.catalog = connect('operations', routes.operations, a.ids);
    await a.catalog.discovery('write');
    const restricted = { ...a.ids, 'messages.write': a.restricted };
    await assert.rejects(connect('billing', routes.billing, restricted).discovery('write'), { code: 'trust', detail: 'capabilities' });
    a.operations = connect('operations', routes.operations, restricted);
    b.alerts = connect('alerts', routes.alerts, b.ids);
    await assert.rejects(connect('accounts', a.route, a.ids).discovery('write'), {
      status: 200, code: 'trust', detail: 'capabilities',
    });
    await a.billing.discovery();
    const limits = await a.operations.discovery();
    assert.deepEqual(limits.classifications, [classification]);
    assert.equal(limits.oneClickOrigins, undefined);
    assert.deepEqual((await b.alerts.discovery()).oneClickOrigins, [origin]);
    const receipt = await profiles(hc, db, a, b);
    await quotas(hc, db, a);
    await evidence(service, a);
    await retention(hc, db, vault, b, receipt);
    await subscriberExercise((url) => oneClick(hc, a, b, url));
    console.log('M4f · one-click permission, two synthetic MIME headers, GET and idempotent anonymous POST passed');
  }));
}
