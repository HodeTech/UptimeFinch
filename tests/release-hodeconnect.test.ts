import { mkdtempSync, rmSync, realpathSync, writeFileSync, readFileSync, existsSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { Store } from '../src/release/core.ts';
import { review } from '../scripts/reconcile-hodeconnect.mjs';
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { release } from './support/release.ts';
import { fixture, reviewers } from './support/admissions.ts';
import { arrangement, bucket, load, traffic, vote, gateway } from './release-evaluate-fixture.ts';
import { Database } from '../src/db/database.ts';
import { day, minute, migrationsForRelease, origins } from '../src/release/core.ts';
import { reminderWork } from '../src/release/operations/deadlines.ts';
import { randomToken, totpCode } from '../src/lib/crypto.ts';
import { mailRoute as config } from './support/hodeconnect.ts';
import { discover, validateRoutes } from '../src/release/hodeconnect/catalog.ts';
import { MailError, utc, type Client, type Message, type Page } from '../src/release/hodeconnect/client.ts';
import { blocked, eligible, signIn, type Job } from '../src/release/hodeconnect/intent.ts';
import { consume, feed, readFeed, recoverFeed } from '../src/release/hodeconnect/feed.ts';
import { worker } from '../src/release/hodeconnect/worker.ts';
import { mailIncidents, mailHealth, cleanMail } from '../src/release/hodeconnect/monitor.ts';
import { render } from '../src/release/hodeconnect/content.ts';

const scope = config().scope;
function example(t: TestContext) {
  const env = release(t);
  const { store, advance, request, staff } = env;
  const route = config();
  store.config.hodeConnect = { accounts: route };
  const current = () => store.db.get<Job>('SELECT * FROM hc_outbox ORDER BY rowid DESC LIMIT 1')!;
  const access = () => request('admin', '/access?lang=tr', { email: staff[1]!.email });
  const now = utc(store.now);
  const response = (state = 'queued', revision = 1): Message => ({
    id: 'msg_' + 'a'.repeat(16),
    reference: current().id,
    acceptedAt: now,
    updatedAt: now,
    expiresAt: utc(current().expires),
    revision,
    state,
  });
  const requests: { key: string; body: string }[] = [];
  let page: Page = { items: [], nextCursor: 'a'.repeat(16) };
  const events = (...messages: Message[]) => {
    page = {
      items: messages.map((m) => ({
        eventId: 'evt_' + String(m.revision).padStart(16, '0'),
        message: m,
        kind: 'feedback',
        recordedAt: now,
      })),
      nextCursor: 'b'.repeat(16),
    };
    return page;
  };
  const selection = {
    mode: 'direct' as const,
    senderProfile: 'accounts',
    policyRevision: 1,
    resolvedLocale: 'tr-TR',
  };
  const receipt = () => ({
    id: 'sub_' + 's'.repeat(24),
    selection,
    acceptedAt: now,
    expiresAt: response().expiresAt,
    recipients: [{ role: 'to', index: 0, revision: 1, messageId: response().id, state: 'queued' }] as [
      { role: 'to'; index: 0; revision: 1; messageId: string; state: 'queued' },
    ],
  });
  const api: Client = {
    validate: async () => ({ valid: true, recipientCount: 1, selection }),
    lookup: async () => receipt(),
    cancelSubmission: async () => ({ cancelled: true }),
    discovery: async () => ({
      end: store.now + day,
      perMinute: route.perMinute,
      perHour: 50,
      retentionDays: 32,
      quota: { revision: 0, mode: 'off' },
    }),
    events: async () => page,
    submit: async (key, body) => {
      requests.push({ key, body });
      return receipt();
    },
    cancel: async () => response('cancelled', 3),
    status: async () => response('queued', 1),
    delivery: async (id) => ({ id, state: current().state, cancellationRequested: !!current().cancel }),
  };
  const run = worker(store, 'accounts', () => api);
  const step = async (delay = 200) => {
    advance(delay);
    return run();
  };
  return { ...env, receipt, events, api, response, step, run, current, access, requests, route };
}
test('HodeConnect exact scope, private target, distinct roles, strict direct content and approved policy', () => {
  const route = config();
  validateRoutes({ accounts: route }, true);
  assert.throws(() => validateRoutes({ accounts: route }, false));
  assert.throws(() => validateRoutes({ accounts: route, alerts: route }, true));
  assert.throws(() => validateRoutes({ accounts: { ...route, origin: 'http://127.0.0.1:3100' } }, true));
  const privateRoute = {
    ...route,
    scope: 'hodetech/uptimefinch/login/staging',
    origin: 'https://api.example.org',
    ip: '10.0.0.7',
  };
  validateRoutes({ accounts: privateRoute }, false);
  assert.throws(() => validateRoutes({ accounts: { ...privateRoute, ip: '192.0.2.1' } }, false));
  assert.throws(() => render('en-US', { kind: 'sign-in-code', code: '12345678' }));
  assert.throws(() => render('en-US', { kind: 'renewal-reminder', plan: 'Team', renewalDate: '2027-02-29' }));
  const cap = {
    apiVersion: 2,
    scope: route.scope,
    credentialExpiresAt: utc(Date.now() + day),
    policyRevision: 1,
    rights: ['messages.write'],
    retentionDays: 32,
    quota: { mode: 'off', revision: 0 },
    content: ['direct'],
    senders: [{ profile: 'accounts', class: 'identity', address: route.address, replyProfiles: [] }],
    copies: false,
    assets: false,
    schedule: false,
  };
  discover(route, 'accounts', 'messages.write', cap);
  for (const invalid of [
    { senders: [] },
    ...['other@bad-.example', 'other@' + 's'.repeat(64) + '.test'].map((address) => ({
      senders: [...cap.senders, { ...cap.senders[0]!, profile: 'other', address }],
    })),
    { policyRevision: 2 },
    { content: ['template'] },
    { apiVersion: 1 },
    { rights: ['events.read'] },
    { scope: 'wrong' },
  ])
    assert.throws(() => discover(route, 'accounts', 'messages.write', { ...cap, ...invalid }));
});
test('login enqueues one protected request, excludes the old sender and still requires the authenticator', async (t) => {
  const { store, step, access, requests, staff, current, request } = example(t);
  const res = await access();
  assert.match(await res.text(), /altı haneli/u);
  const cookie = res.headers.get('set-cookie')!.split(';')[0]!;
  assert.equal(store.db.get('SELECT 1 FROM letters'), undefined);
  assert.ok(!JSON.stringify(current()).includes(staff[1]!.email));
  assert.equal(await step(), 'empty');
  assert.equal(await step(), 'admitted');
  const data = JSON.parse(requests[0]!.body);
  assert.equal(current().payload, null);
  assert.equal(data.content.locale, 'tr-TR');
  const code = data.content.text.match(/\d{6}/u)[0];
  assert.equal(code.length, 6);
  assert.equal(current().submission, 'sub_' + 's'.repeat(24));
  assert.equal(data.reference, current().id);
  assert.equal(data.expiresAt, utc(current().expires));
  assert.equal(store.db.get('SELECT 1 FROM sessions'), undefined);
  assert.equal((await request('admin', '/verify', { code }, cookie)).status, 200);
  assert.equal(store.db.get('SELECT 1 FROM sessions'), undefined);
  assert.equal(
    (await request('admin', '/verify', { code: totpCode(staff[1]!.factor, store.now) }, cookie)).status,
    303
  );
  assert.equal(await step(), 'cancelled');
  assert.equal(requests.length, 1);
  assert.equal(store.db.get('SELECT 1 FROM usage_entry'), undefined);
});
test('registration stays separate, unknown users and drain never trigger login mail', async (t) => {
  const { store, access, route, request } = example(t);
  assert.equal((await request('management', '/access', { email: 'owner@one.test', plan: 'team' })).status, 200);
  assert.match(await (await request('management', '/access', { email: 'absent@one.test' })).text(), /six-digit/u);
  route.mode = 'drain';
  assert.equal((await access()).status, 503);
  assert.equal(store.db.all('SELECT 1 FROM letters').length, 0);
  const job = store.db.get<Job>('SELECT * FROM hc_outbox')!;
  assert.equal(store.db.all('SELECT 1 FROM hc_outbox').length, 1);
  const body = JSON.parse(JSON.parse(store.open('hc-body/' + job.id, job.payload)).body);
  assert.match(body.content.text, /\d{8}/u);
});
test('lost admission, racing workers and early feedback preserve one key, latest outcome and durable suppression', async (t) => {
  const { store, step, api, access, response, events, current, requests, run } = example(t);
  await access();
  await step();
  const submit = api.submit;
  api.submit = async (...args) => {
    await submit(...args);
    throw new MailError();
  };
  assert.equal(await step(), 'unconfirmed');
  assert.equal(current().uncertain, 1);
  assert.equal(mailHealth(store).hodeconnect_attention, 1);
  const prior = feed(store, scope);
  const early = events(response('complained', 5), response('delivered', 4));
  assert.equal(consume(store, prior, early), 'events');
  assert.equal(consume(store, prior, early), 'stale');
  assert.equal(store.db.all('SELECT 1 FROM hc_event WHERE pending IS NOT NULL').length, 2);
  api.submit = submit;
  const results = await Promise.all([step(2000), run()]);
  assert.deepEqual(results, ['admitted', 'idle']);
  assert.equal(requests.length, 1);
  assert.equal(current().state, 'complained');
  assert.equal(current().revision, 5);
  assert.equal(store.db.get('SELECT 1 FROM hc_event WHERE pending IS NOT NULL'), undefined);
  consume(store, feed(store, scope), { ...early, nextCursor: 'c'.repeat(16) });
  assert.equal(store.db.all('SELECT 1 FROM hc_stop').length, 1);
  assert.equal(store.db.get('SELECT 1 FROM usage_entry'), undefined);
});
test('server retry delay persists, replacement cancels a known message without a second POST', async (t) => {
  const { store, step, access, api, current, requests, advance, response } = example(t);
  await access();
  await step();
  const submit = api.submit;
  api.submit = async () => {
    throw new MailError(429, 'throttled', 90000);
  };
  await step();
  assert.ok(current().due >= store.now + 90000);
  assert.equal(current().uncertain, 0);
  assert.equal(await step(89999), 'empty');
  api.submit = submit;
  assert.equal(await step(1000), 'admitted');
  const cancelled = response('cancelled', 2);
  api.cancel = async () => cancelled;
  advance(minute);
  await access();
  assert.equal(await step(), 'empty');
  assert.equal(await step(), 'cancelled');
  assert.equal(requests.length, 1);
});
test('permission loss immediately creates a pre-admission barrier for the original key', async (t) => {
  const { store, step, api, access, current, requests } = example(t);
  await access();
  await step();
  const submit = api.submit;
  api.submit = async (...args) => {
    await submit(...args);
    throw new MailError();
  };
  await step();
  store.db.run('DELETE FROM challenges');
  api.cancelSubmission = async (key) => {
    assert.equal(key, requests[0]!.key);
    return { cancelled: true };
  };
  assert.equal(await step(2000), 'stopped');
  assert.equal(requests.length, 1);
  await step(10 * minute);
  assert.equal(await step(), 'idle');
  assert.equal(current().reason, 'barrier');
  assert.equal(current().payload, null);

  await step(10 * minute);
  await step();
  assert.equal(requests.length, 1);
});
test('expired cursors reconcile status and overlap, restore establishes a lower baseline and holds new work', async (t) => {
  const { store, step, api, response, events, access, current, requests } = example(t);
  await access();
  await step();
  await step();
  consume(store, feed(store, scope), events(response('delivered', 8)));
  api.events = async () => {
    throw new MailError(410, 'cursor_expired');
  };
  assert.equal(await step(11000), 'failed');
  assert.equal(feed(store, scope).phase, 'status');
  api.status = async () => response('submitted', 5);
  const reconcile = async () => {
    assert.equal(await readFeed(store, api, feed(store, scope)), 'reconcile');
    assert.equal(await readFeed(store, api, feed(store, scope)), 'reconcile');
    assert.equal(feed(store, scope).phase, 'replay');
  };
  await reconcile();
  assert.equal(current().revision, 8);
  recoverFeed(store, feed(store, scope), true);
  await reconcile();
  assert.equal(current().revision, 5);
  consume(store, feed(store, scope), events(response('complained', 6)));
  consume(store, feed(store, scope), events());
  assert.equal(current().state, 'complained');
  assert.equal(feed(store, scope).phase, 'held');
  assert.equal(requests.length, 1);
  assert.equal(mailHealth(store).hodeconnect_attention, 1);
});
test('atomic page validation rolls back earlier effects, and cleanup removes expired protected bodies', async (t) => {
  const { store, step, access, response, events, current, advance } = example(t);
  await access();
  await step();
  await step();
  const before = feed(store, scope);
  assert.throws(() =>
    consume(store, before, events(response('complained', 3), { ...response('delivered', 4), reference: 'wrong' }))
  );
  assert.deepEqual(feed(store, scope), before);
  assert.equal(store.db.get('SELECT 1 FROM hc_stop'), undefined);
  assert.equal(current().revision, 1);
  advance(minute);
  await access();
  advance(11 * minute);
  cleanMail(store);
  assert.equal(current().state, 'stopped');
  assert.equal(current().payload, null);
});
test('only duty staff who opted in receive measured impact, revoked scope withholds and gaps produce no messages', async (t) => {
  const { store, register, start, run, staff, signIn } = await arrangement(t);
  await signIn('admin', staff[1]!.email);
  const reg = register(traffic('checkout'));
  store.config.hodeConnect = { alerts: config('alerts') };
  staff[1]!.monitorDomains = ['example.com'];
  staff[1]!.alertLocale = 'tr';
  load(store, [bucket(reg, start, 0, 20)]);
  run(start + 120001);
  const job = store.db.get<Job>('SELECT * FROM hc_outbox')!;
  assert.ok(job);
  assert.equal(eligible(store, job), true);
  staff[1]!.monitorDomains = [];
  assert.equal(eligible(store, job), false);
  run(start + 180001);
  run(start + 240001);
  assert.equal(store.db.all('SELECT 1 FROM hc_outbox').length, 1);
});
test('checkout reminders use the actual end of service and stop after a change of authority', async (t) => {
  const env = release(t, true);
  const { store, advance } = env;
  store.config.hodeConnect = { billing: config('billing') };
  const app = await fixture(env);
  await app.apply();
  const { second, verify } = await reviewers(env, app);
  assert.equal((await second.post('/applications', await verify())).status, 303);
  const { deadline } = store.db.get<{ deadline: number }>('SELECT deadline FROM admission_period')!;
  advance(8 * day);
  assert.equal(reminderWork(store), 'idle');
  advance(deadline - 7 * day - store.now);
  assert.equal(reminderWork(store), 'recorded');
  assert.equal(reminderWork(store), 'idle');
  const job = store.db.get<Job>('SELECT * FROM hc_outbox')!;
  assert.ok(job);
  assert.ok(eligible(store, job));
  const body = JSON.parse(JSON.parse(store.open('hc-body/' + job.id, job.payload)).body);
  assert.ok(body.content.text.includes(utc(deadline).slice(0, 10)));
  store.db.run(
    `INSERT INTO account_decision SELECT 'decision',?,1,'migrate','digest','proof',id,'session',0,NULL,NULL FROM principals WHERE portal='admin' LIMIT 1`,
    [app.user.principal]
  );
  store.db.run("INSERT INTO account_link VALUES(?,'management','issuer','subject',1,?,'decision')", [
    app.user.principal,
    store.now,
  ]);
  assert.equal(eligible(store, job), false);
  store.db.run('DELETE FROM account_link');
  assert.ok(eligible(store, job));
  store.db.run("UPDATE account_state SET status='suspended' WHERE principal=?", [app.user.principal]);
  assert.equal(eligible(store, job), false);
});

test('resend cooldown keeps the original cookie and code valid, admission pacing excludes polls', async (t) => {
  const { access, request, staff, current, step, route, store } = example(t);
  route.perMinute = 1;
  const cookie = (await access()).headers.get('set-cookie')!.split(';')[0]!;
  const first = current();
  const second = await request('admin', '/access?lang=tr', { email: staff[1]!.email }, cookie);
  assert.match(await second.text(), /60 saniye/u);
  assert.equal(second.headers.get('set-cookie'), null);
  assert.equal(current().id, first.id);
  assert.ok(eligible(store, current()));
  assert.equal(await step(), 'empty');
  assert.equal(await step(), 'admitted');
  assert.equal(await step(11000), 'empty');
});
test('write identity denial blocks further attempts until restart with working credentials and retains the cursor', async (t) => {
  const { access, step, api, store, current, advance } = example(t);
  const original = api.discovery;
  api.discovery = async (part) => {
    if (part === 'write') throw new MailError(403, 'forbidden');
    return original();
  };
  await access();
  await step();
  assert.equal(await step(), 'unconfirmed');
  assert.equal(await step(11000), 'empty');
  assert.equal(current().attempts, 0);
  assert.equal(mailHealth(store).hodeconnect_attention, 1);
  api.discovery = original;
  advance(1000);
  const restarted = worker(store, 'accounts', () => api);
  assert.equal(await restarted.events(), 'empty');
  assert.equal(await restarted.work(), 'admitted');
  assert.equal(feed(store, scope).cursor, 'a'.repeat(16));
});
test('lookup miss permits a bounded byte-identical attempt only while authorized', async (t) => {
  const { access, step, api, requests } = example(t);
  const send = api.submit;
  api.submit = async (...args) => {
    await send(...args);
    throw new MailError();
  };
  api.lookup = async () => {
    throw new MailError(404, 'missing');
  };
  await access();
  await step();
  await step();
  assert.equal(await step(2000), 'reconciling');
  api.submit = send;
  assert.equal(await step(2000), 'admitted');
  assert.equal(requests.length, 2);
  assert.deepEqual(requests[0], requests[1]);
});
test('lost cancellation is followed by status, a late cancellation backs off and tracks retry_wait without repeating the cancel', async (t) => {
  const { access, step, api, store, response, current } = example(t);
  await access();
  await step();
  await step();
  store.db.run('DELETE FROM challenges');
  const calls: string[] = [];
  api.cancel = async () => {
    calls.push('cancel');
    if (calls.length === 1) throw new MailError();
    if (calls.length === 3) throw new MailError(409, 'too_late');
    return response('cancelled', 4);
  };
  api.status = async () => {
    calls.push('status');
    return calls.length === 5 ? response('cancelled', 4) : response('retry_wait', 2);
  };
  assert.equal(await step(), 'failed');
  assert.equal(await step(2000), 'retry_wait');
  assert.equal(await step(), 'too_late');
  assert.equal(await step(), 'idle');
  for (const state of ['retry_wait', 'cancelled']) {
    assert.equal(await step(15000), 'empty');
    assert.equal(await step(), state);
    assert.equal(await step(), 'idle');
  }
  assert.deepEqual(calls, ['cancel', 'status', 'cancel', 'status', 'status']);
  assert.equal(current().state, 'cancelled');
});
test('a lost acceptance can be cancelled after expiry and matched by submission and recipient with no second send', async (t) => {
  const { access, step, api, requests, response, current } = example(t);
  const send = api.submit;
  api.submit = async (...args) => {
    await send(...args);
    throw new MailError(503, 'unavailable', 2000);
  };
  api.cancelSubmission = async () => ({
    id: 'sub_' + 's'.repeat(24),
    recipientCount: 1,
    results: [response('cancelled', 3)],
  });
  await access();
  await step();
  await step();
  assert.equal(await step(11 * minute), 'empty');
  assert.equal(await step(), 'reconciling');
  assert.equal(await step(), 'admitted');
  assert.equal(current().state, 'cancelled');
  assert.equal(current().revision, 3);
  assert.equal(requests.length, 1);
});
test('the remaining feed is consumed before admission and a known unknown holds a replacement', async (t) => {
  const { access, step, api, store, response, events, requests, advance } = example(t);
  await access();
  let n = 0;
  api.events = async () =>
    ++n === 1
      ? events(
          ...Array.from({ length: 50 }, (_, i) => ({
            ...response(),
            id: 'msg_' + 'z'.repeat(16),
            revision: i + 1,
          }))
        )
      : { items: [], nextCursor: 'x'.repeat(16) };
  assert.equal(await step(), 'events');
  assert.equal(await step(), 'empty');
  assert.equal(await step(), 'admitted');
  const unknown = events(response('unknown', 2));
  unknown.items[0]!.eventId = 'evt_' + 'u'.repeat(16);
  consume(store, feed(store, scope), { ...unknown, nextCursor: 'y'.repeat(16) });
  advance(minute);
  await access();
  await step();
  await step();
  await step();
  assert.equal(requests.length, 1);
  assert.equal(mailHealth(store).hodeconnect_attention, 1);
});
test('missing authenticated status is quarantined and recovery still reaches replay', async (t) => {
  const { store, access, step, api, current } = example(t);
  await access();
  await step();
  await step();
  recoverFeed(store, feed(store, scope));
  api.status = async () => {
    throw new MailError(404, 'missing');
  };
  assert.equal(await step(), 'reconcile');
  assert.equal(current().reason, 'reconcile_missing');
  await step();
  await step();
  assert.equal(feed(store, scope).phase, 'held');
});
test('restored lower queued revision has no sending authority and old responses cannot recommit', async (t) => {
  const { store, access, step, api, current, events, response } = example(t);
  await access();
  await step();
  await step();
  consume(store, feed(store, scope), events(response('delivered', 8)));
  recoverFeed(store, feed(store, scope), true);
  api.status = async () => response();
  await step();
  assert.equal(current().revision, 1);
  assert.equal(eligible(store, current()), false);
});
test('delayed mail remains traceable for late complaints, failures raise a signal', async (t) => {
  const { store, access, step, advance, response, events, current } = example(t);
  await access();
  await step();
  await step();
  consume(store, feed(store, scope), events(response('delayed', 4)));
  advance(34 * day);
  consume(store, feed(store, scope), events());
  cleanMail(store);
  assert.equal(current().state, 'delayed');
  const config = store.config.hodeConnect;
  store.config.hodeConnect = undefined;
  assert.equal(mailHealth(store).hodeconnect_attention, 1);
  store.config.hodeConnect = config;
  const late = { ...response('complained', 5), updatedAt: utc(store.now) };
  consume(store, feed(store, scope), { ...events(late), nextCursor: 'x'.repeat(16) });
  assert.equal(mailHealth(store).hc_accounts_recent_failures, 1);
  assert.ok(store.db.get('SELECT 1 FROM hc_stop'));
});
test('roster-only staff may sign in but cannot receive operations or alert messages before enrollment', async (t) => {
  const { store, request } = release(t, true);
  store.config.hodeConnect = { operations: config('operations'), accounts: config() };
  const fields = {
    subject: 'general',
    plan: 'team',
    email: 'owner@one.test',
    website: '',
    message: 'Anonymous inquiry text only',
  };
  assert.equal((await request('site', '/contact', fields)).status, 201);
  assert.equal(store.db.get('SELECT 1 FROM hc_outbox'), undefined);
  assert.equal((await request('admin', '/access', { email: 'bo@two.test' })).status, 200);
  assert.ok(store.db.get("SELECT 1 FROM hc_outbox WHERE purpose='accounts'"));
});
test('operations contact is a single non-forwarding notification per duty holder', async (t) => {
  const { store, request, signIn } = release(t, true);
  await signIn('admin', 'bo@two.test');
  store.config.hodeConnect = { operations: config('operations') };
  const fields = {
    subject: 'general',
    plan: 'team',
    email: 'owner@one.test',
    website: '',
    message: 'Anonymous inquiry text only',
  };
  for (let i = 0; i < 2; i++) assert.equal((await request('site', '/contact', fields)).status, 201);
  assert.equal(store.db.get("SELECT 1 FROM letters WHERE kind='contact'"), undefined);
  const jobs = store.db.all<Job>('SELECT * FROM hc_outbox');
  assert.equal(jobs.length, 1);
  const job = jobs[0]!;
  assert.ok(eligible(store, job));
  assert.ok(!store.open('hc-body/' + job.id, job.payload).includes(fields.message));
  store.db.run('UPDATE contacts SET closed=?', [store.now]);
  assert.equal(eligible(store, job), false);
});
test('admission receipts and workspace availability follow the current version, not customer input', async (t) => {
  const env = release(t, true);
  const { store } = env;
  const app = await fixture(env);
  store.config.hodeConnect = { operations: config('operations') };
  await app.apply();
  const first = store.db.get<Job>('SELECT * FROM hc_outbox')!;
  assert.ok(eligible(store, first));
  const { second, verify } = await reviewers(env, app);
  assert.equal((await second.post('/applications', await verify())).status, 303);
  assert.equal(eligible(store, first), false);
  const last = store.db.get<Job>('SELECT * FROM hc_outbox ORDER BY rowid DESC LIMIT 1')!;
  assert.notEqual(first.id, last.id);
  assert.ok(eligible(store, last));
  store.db.run('UPDATE platforms SET until=?', [store.now]);
  assert.equal(eligible(store, last), false);
});

test('permanent validation failure quarantines one job without blocking a different recipient', async (t) => {
  const { request, access, staff, step, api, store, requests } = example(t);
  await access();
  await request('admin', '/access?lang=tr', { email: staff[0]!.email });
  const validate = api.validate;
  let n = 0;
  api.validate = async (body) => {
    if (!n++) throw new MailError(422, 'invalid_message');
    return validate(body);
  };
  await step();
  assert.equal(await step(), 'stopped');
  assert.equal(mailHealth(store).hodeconnect_attention, 1);
  assert.equal(await step(), 'admitted');
  assert.equal(JSON.parse(requests[0]!.body).to[0].address, staff[0]!.email);
});
test('policy drift suspends admission, but still permits cancel of that specific queued message', async (t) => {
  const { api, step, access, receipt, store, current } = example(t);
  await access();
  api.submit = async () => {
    const r = receipt();
    r.selection.policyRevision = 2;
    return r;
  };
  await step();
  await step();
  assert.equal(feed(store, scope).phase, 'held');
  assert.equal(await step(), 'cancelled');
  assert.equal(current().state, 'cancelled');
});
test('drain stamps original pending work even when restarted before the next tick', async (t) => {
  const { route, step, store, access, api, current } = example(t);
  await access();
  route.mode = 'drain';
  await step();
  assert.equal(current().cancel, 1);
  route.mode = 'send';
  const restarted = worker(store, 'accounts', () => api);
  assert.equal(await restarted.events(), 'empty');
  assert.equal(await restarted.work(), 'stopped');
});
test('cancel revocation does not disable authorized event polling or status reading', async (t) => {
  const { step, api, access, store } = example(t);
  await access();
  await step();
  await step();
  store.db.run('DELETE FROM challenges');
  api.cancel = async () => {
    throw new MailError(403, 'forbidden');
  };
  assert.equal(await step(), 'failed');
  assert.equal(await step(11000), 'empty');
  assert.equal(await step(), 'queued');
  assert.equal(mailHealth(store).hodeconnect_attention, 1);
});
test('restored receipt-less intent is looked up without its payload and never resubmitted', async (t) => {
  const { store, access, api, step, requests, receipt, current } = example(t);
  const send = api.submit;
  api.submit = async (...args) => {
    await send(...args);
    throw new MailError();
  };
  await access();
  await step();
  await step();
  recoverFeed(store, feed(store, scope), true);
  const answer = receipt();
  api.lookup = async (key, expected) => {
    assert.equal(key, requests[0]?.key);
    assert.equal(typeof expected, 'object');
    return answer;
  };
  assert.equal(current().payload, null);
  assert.equal(await step(), 'reconcile');
  assert.equal(current().submission, answer.id);
  await step();
  await step();
  await step();
  await step();
  assert.equal(feed(store, scope).phase, 'held');
  assert.equal(current().state, 'queued');
  assert.equal(requests.length, 1);
});
test('connected registration cannot silently reuse a sign-in challenge or exceed the advertised attempts', async (t) => {
  const { request, advance, store } = example(t);
  const email = 'owner@one.test';
  const start = await request('management', '/access', { email });
  const cookie = start.headers.get('set-cookie')!.split(';')[0]!;
  const blocked = await request('management', '/access', { email, plan: 'team' }, cookie);
  assert.equal(blocked.status, 429);
  assert.equal(blocked.headers.get('retry-after'), '60');
  advance(minute);
  const next = await request('management', '/access', { email, plan: 'team' }, cookie);
  const verification = next.headers.get('set-cookie')!.split(';')[0]!;
  assert.match(await next.text(), /eight-digit/u);
  store.config.hodeConnect = undefined;
  for (let i = 0; i < 5; i++) await request('management', '/verify', { code: '00000000' }, verification);
  assert.equal((await request('management', '/verify', undefined, verification)).status, 401);
});
test('a reclassified failure or expired watermark cannot authorize old alert text', async (t) => {
  const { store, register, start, run, staff, signIn } = await arrangement(t);
  await signIn('admin', staff[1]!.email);
  const a = register(gateway);
  store.config.hodeConnect = { alerts: config('alerts') };
  staff[1]!.monitorDomains = ['example.com'];
  staff[1]!.alertLocale = 'tr';
  for (const at of [start, start + minute])
    load(store, [vote(a, at, 'a', 'timeout'), vote(a, at, 'b', 'timeout')]);
  run(start + 180001);
  const job = store.db.get<Job>('SELECT * FROM hc_outbox')!;
  assert.ok(eligible(store, job));
  const b = store.config.monitoring!.grants.find((g) => g.producer === 'runner-b')!;
  const end = b.expires;
  b.expires = store.now;
  assert.equal(eligible(store, job), false);
  b.expires = end;
  run(start + 600001);
  assert.equal(eligible(store, job), false);
});
test('retired populated migration is atomic and keeps suppression, never a dispatchable old payload', (t) => {
  const db = new Database(':memory:', migrationsForRelease.slice(0, 21), Date.now);
  t.after(() => db.close());
  db.run('INSERT INTO hc_feed(scope,generation,cursor) VALUES(?,3,?)', [scope, 'old']);
  db.run("INSERT INTO hc_stop VALUES(?, 'r', 'complained', 1)", [scope]);
  for (let i = 0; i < 2; i++)
    db.run(
      "INSERT INTO hc_outbox(id,scope,purpose,business,recipient,series,created,expires,due,authority,payload,attempts) VALUES(?,?,'accounts',?,'r','s',1,2,1,'sealed','body',?)",
      [String(i), scope, String(i), i]
    );
  db.run("INSERT INTO hc_event VALUES(?,3,'evt','msg',1,?)", [
    scope,
    JSON.stringify({ reference: '1', id: 'msg', expiresAt: new Date(2).toISOString(), state: 'bounced' }),
  ]);
  const migrate = () =>
    db.raw.exec(
      migrationsForRelease
        .slice(21)
        .map((m) => m.sql)
        .join('\n')
    );
  assert.throws(
    () =>
      db.transaction(() => {
        migrate();
        throw new Error('rollback');
      }),
    /rollback/u
  );
  assert.ok(db.get("SELECT 1 FROM hc_outbox WHERE payload='body'"));
  migrate();
  assert.ok(db.get("SELECT 1 FROM hc_feed WHERE phase='held' AND generation=4 AND cursor IS NULL"));
  assert.equal(
    db.get("SELECT 1 FROM hc_outbox WHERE state='pending' OR authority IS NOT NULL OR payload IS NOT NULL"),
    undefined
  );
  assert.ok(db.get("SELECT 1 FROM hc_stop WHERE reason='complained'"));
  const proof = 'a'.repeat(64);
  assert.throws(() => review(db.raw, scope, 4, 1, proof, undefined));
  review(db.raw, scope, 4, 1, proof, '1');
  assert.ok(db.get('SELECT 1 FROM hc_event WHERE pending IS NULL'));
  db.run('UPDATE hc_feed SET polled=1');
  assert.throws(() => review(db.raw, scope, 4, 1, proof, undefined));
  review(db.raw, scope, 4, 2, proof, undefined);
  assert.ok(db.get("SELECT 1 FROM hc_feed WHERE phase='live' AND polled IS NULL"));
  assert.ok(db.get("SELECT 1 FROM hc_stop WHERE reason='complained'"));
});
test('sales invitation follows the requested plan, excludes staff aliases and stops when accepted', async (t) => {
  const env = release(t, true);
  const { store, signIn } = env;
  const sales = await signIn('admin', 'alice@one.test');
  store.config.hodeConnect = { operations: config('operations') };
  const invite = (email: string, n: string) =>
    sales.post('/applications', { action: 'invite', plan: 'scale', locale: 'tr', email, operation: n.repeat(24) });
  assert.equal((await invite('alice+sample@one.test', 'f')).status, 303);
  assert.equal(store.db.get('SELECT 1 FROM hc_outbox'), undefined);
  store.config.hodeConnect.operations!.mode = 'drain';
  assert.equal((await invite('person@example.test', 'p')).status, 303);
  assert.equal(store.db.get('SELECT 1 FROM hc_outbox'), undefined);
  store.config.hodeConnect.operations!.mode = 'send';
  assert.equal((await invite('person@example.test', 'q')).status, 303);
  assert.equal((await invite('person@example.test', 'r')).status, 303);
  assert.equal(store.db.all('SELECT 1 FROM hc_outbox').length, 1);
  const job = store.db.get<Job>('SELECT * FROM hc_outbox')!;
  assert.ok(eligible(store, job));
  const body = JSON.parse(JSON.parse(store.open('hc-body/' + job.id, job.payload)).body);
  assert.match(body.content.text, /signup\?plan=scale&lang=tr/u);
  await fixture(env);
  assert.equal(eligible(store, job), false);
});
test('recovery only uses the remaining independent proof lifetime', async (t) => {
  const { store, signIn, request, advance } = release(t, true);
  const email = 'person@example.test';
  const { principal } = await signIn('management', email);
  advance(minute);
  store.db.run(
    "INSERT INTO account_recovery SELECT principal,generation,?,'proof','' FROM account_state WHERE principal=?",
    [store.now + 2 * minute, principal]
  );
  store.config.hodeConnect = { accounts: config() };
  assert.equal((await request('management', '/access', { email, recover: '1' })).status, 200);
  const job = store.db.get<Job>('SELECT * FROM hc_outbox')!;
  assert.ok(job && eligible(store, job));
  assert.equal(job.expires, store.now + 2 * minute);
});

test('parallel submits from the same form share one valid challenge but other browsers do not', async (t) => {
  const { request, store, staff, current } = example(t);
  const begin = async () => (await request('admin', '/signin')).headers.get('set-cookie')!.split(';')[0]!;
  const submit = async (cookie: string) =>
    (await request('admin', '/access', { email: staff[1]!.email }, cookie)).headers
      .get('set-cookie')!
      .split(';')[0]!;
  const seed = await begin();
  const [a, b] = await Promise.all([submit(seed), submit(seed)]);
  assert.equal(a, b);
  assert.notEqual(await submit(await begin()), a);
  assert.equal(store.db.all('SELECT 1 FROM hc_outbox').length, 1);
  const job = current();
  const code = JSON.parse(JSON.parse(store.open('hc-body/' + job.id, job.payload)).body).content.text.match(
    /\d{6}/u
  )[0];
  assert.equal((await request('admin', '/verify', { code }, b)).status, 200);
});
test('registration stops if the mailbox later becomes a staff alias', async (t) => {
  const { request, store, staff } = release(t, true);
  store.config.hodeConnect = { accounts: config() };
  await request('management', '/access', { email: 'owner+trial@one.test', plan: 'team' });
  const job = store.db.get<Job>('SELECT * FROM hc_outbox')!;
  assert.ok(eligible(store, job));
  staff.push({ ...staff[1]!, email: 'owner@one.test' });
  assert.equal(eligible(store, job), false);
});
test('portal links start authentication in the message language instead of failing without a session', async (t) => {
  const { request } = release(t, true);
  for (const kind of [
    'application-received',
    'application-decision',
    'workspace-ready',
    'support-reply',
    'team-invite',
    'term-correction',
    'staff-inquiry',
    'renewal-reminder',
  ] as const) {
    const copy = render('tr-TR', { kind, plan: 'Team', renewalDate: '2027-01-01' });
    const target = new URL(copy.text.match(/https:\/\/\S+$/u)![0]);
    const portal = kind === 'staff-inquiry' ? 'admin' : 'management';
    assert.equal(target.origin, origins[portal]);
    const result = await request(portal, target.pathname + target.search);
    assert.equal(result.status, 303);
    assert.match(result.headers.get('location')!, /\/signin\?lang=tr/u);
  }
});
for (const denied of ['events', 'status'] as const)
  test('revocation still cancels admitted messages when ' + denied + ' access is lost', async (t) => {
    const { step, api, route, access, current, requests, store, advance } = example(t);
    await access();
    await step();
    await step();
    const open = api.discovery;
    api.discovery = async (part) => {
      if (part === denied) throw new MailError(403, 'forbidden');
      return open(part);
    };
    route.mode = 'drain';
    const next = worker(store, 'accounts', () => api);
    if (denied === 'events') store.db.run('UPDATE hc_feed SET polled=NULL');
    assert.equal(await next.events(), denied === 'events' ? 'failed' : 'empty');
    advance(3000);
    assert.equal(await next(), 'cancelled');
    assert.equal(current().state, 'cancelled');
    assert.equal(requests.length, 1);
    assert.equal(mailHealth(store).hodeconnect_attention, 1);
  });
test('an expired cursor looks up an uncertain admission before replay without a second submission', async (t) => {
  const { access, step, api, store, current, receipt, requests } = example(t);
  const submit = api.submit;
  api.submit = async (...args) => {
    await submit(...args);
    throw new MailError();
  };
  await access();
  await step();
  await step();
  const events = api.events;
  api.events = async () => {
    throw new MailError(410, 'cursor_expired');
  };
  assert.equal(await step(11000), 'failed');
  api.events = events;
  assert.equal(await step(), 'reconcile');
  assert.equal(current().submission, receipt().id);
  await step();
  await step();
  await step();
  const f = feed(store, scope);
  assert.equal(f.phase, 'held');
  review(store.db.raw, scope, f.generation, f.version, 'a'.repeat(64), undefined);
  assert.equal(requests.length, 1);
});
test('restore keeps definitive rejections stopped without an impossible receipt lookup', async (t) => {
  const { access, step, api, store, current } = example(t);
  api.submit = async () => {
    throw new MailError(422, 'invalid_message');
  };
  await access();
  await step();
  await step();
  assert.equal(current().state, 'stopped');
  recoverFeed(store, feed(store, scope), true);
  assert.equal(current().state, 'stopped');
  await step();
  await step();
  const f = feed(store, scope);
  review(store.db.raw, scope, f.generation, f.version, 'b'.repeat(64), undefined);
});
test('prior complaints matched after restore preserve suppression without restoring an old revision floor', async (t) => {
  const { access, step, api, store, current, response, events } = example(t);
  api.submit = async () => {
    throw new MailError();
  };
  await access();
  await step();
  await step();
  consume(store, feed(store, scope), events(response('complained', 9)));
  recoverFeed(store, feed(store, scope), true);
  assert.equal(await step(), 'reconcile');
  assert.equal(current().revision, 1);
  assert.ok(store.db.get("SELECT 1 FROM hc_stop WHERE reason='complained'"));
  assert.equal(store.db.get('SELECT 1 FROM hc_event WHERE pending IS NOT NULL'), undefined);
  await step();
  await step();
  events(response('complained', 3));
  await step();
  events();
  await step();
  assert.equal(current().revision, 3);
  const f = feed(store, scope);
  review(store.db.raw, scope, f.generation, f.version, 'd'.repeat(64), undefined);
});

test('status throttling cannot block a valid cancellation, including after restart', async (t) => {
  const { store, access, api, step, route, current, requests } = example(t);
  await access();
  await step();
  await step();
  route.mode = 'drain';
  const discovery = api.discovery;
  api.discovery = async (part) => {
    if (part === 'status') throw new MailError(429, 'throttled', 60000);
    return discovery(part);
  };
  const restarted = worker(store, 'accounts', () => api);
  await restarted.events();
  assert.equal(await restarted(), 'cancelled');
  assert.ok(feed(store, scope).controlRetry > store.now);
  assert.equal(feed(store, scope).cancelRetry, 0);
  assert.equal(current().state, 'cancelled');
  assert.equal(requests.length, 1);
});
test('drain monitors write credential expiry without sending', async (t) => {
  const { store, route, step, api, requests } = example(t);
  route.mode = 'drain';
  const discovery = api.discovery;
  api.discovery = async (part) => ({
    ...(await discovery(part)),
    end: store.now + (part === 'write' ? 10 * minute : day),
  });
  await step();
  await step();
  const health = mailHealth(store);
  assert.equal(health.hodeconnect_warning, 1);
  assert.equal(health.hodeconnect_attention, 0);
  assert.equal(health.hc_accounts_identity_seconds, 600);
  assert.equal(requests.length, 0);
});
test('recovery mode is read-only, resets stale backoffs, fences late reads and holds after replay', async (t) => {
  const { store, api, access, step, response, current, requests } = example(t);
  await access();
  await step();
  await step();
  store.db.run("UPDATE hc_feed SET lag=10,writeFault='trust',retry=99,controlRetry=99,cancelRetry=99,backlog=1");
  recoverFeed(store, feed(store, scope), true);
  assert.equal(feed(store, scope).cancelRetry, 0);
  assert.equal(feed(store, scope).writeFault, null);
  store.onHold = () => true;
  const parts: string[] = [];
  const discovery = api.discovery;
  api.discovery = async (part) => {
    parts.push(part!);
    return discovery(part);
  };
  let ready = false;
  const read = worker(
    store,
    'accounts',
    () => api,
    () => ready
  );
  assert.equal(await read(), 'idle');
  ready = true;
  api.status = async () => {
    ready = false;
    return response('delivered', 2);
  };
  assert.equal(await read(), 'stale');
  assert.equal(current().revision, 0);
  ready = true;
  api.status = async () => response('delivered', 2);
  for (const expected of ['reconcile', 'reconcile', 'empty', 'idle']) assert.equal(await read(), expected);
  assert.equal(current().state, 'delivered');
  assert.equal(feed(store, scope).phase, 'held');
  assert.deepEqual(parts, ['status', 'events']);
  assert.equal(requests.length, 1);
});
test('cursor reconciliation scrubs a cancellation barrier and fences a stale epoch', async (t) => {
  const { store, api, access, step, current } = example(t);
  api.submit = async () => {
    throw new MailError();
  };
  await access();
  await step();
  await step();
  recoverFeed(store, feed(store, scope));
  api.lookup = async () => {
    store.db.run('UPDATE hc_outbox SET epoch=epoch+1');
    return { cancelled: true };
  };
  assert.equal(await step(), 'stale');
  assert.ok(current().payload);
  const epoch = current().epoch;
  api.lookup = async () => ({ cancelled: true });
  assert.equal(await step(), 'reconcile');
  const job = current();
  assert.deepEqual(
    [job.epoch, job.lease, job.cancel, job.uncertain, job.state, job.reason],
    [epoch + 1, 0, 1, 0, 'stopped', 'barrier']
  );
  assert.deepEqual([job.payload, job.authority, job.intentKey, job.result], [null, null, null, null]);
});
test('status contradiction quarantines only the job and retains evidence and redacted diagnostics', async (t) => {
  const { store, api, access, step, current, response, advance, events } = example(t);
  await access();
  await step();
  await step();
  api.status = async () => ({ ...response('queued', 2), reference: 'wrong' });
  assert.equal(await step(), 'review');
  assert.equal(current().reason, 'reconcile_conflict');
  assert.equal(feed(store, scope).controlFault, null);
  advance(35 * day);
  consume(store, feed(store, scope), events());
  cleanMail(store);
  assert.match(mailIncidents(store)[0]!, /^accounts · [a-f0-9]{12} · reconcile_conflict$/u);
});
test('recipient stop escalates a bounce across profiles, counters survive local cleanup', async (t) => {
  const { store, access, step, current, response, events, advance } = example(t);
  await access();
  await step();
  await step();
  const recipient = current().recipient;
  const other = config('operations').scope;
  consume(store, feed(store, scope), events(response('delivered', 2), response('bounced', 3)));
  assert.equal(blocked(store, other, recipient), false);
  consume(store, feed(store, scope), { ...events(response('complained', 4)), nextCursor: 'c'.repeat(16) });
  assert.equal(blocked(store, other, recipient), true);
  advance(34 * day);
  consume(store, feed(store, scope), events());
  cleanMail(store);
  assert.equal(current(), undefined);
  assert.equal(mailHealth(store).hc_accounts_delivered_total, 1);
  assert.equal(mailHealth(store).hc_accounts_accepted_total, 1);
  assert.equal(blocked(store, other, recipient), true);
});
test('non-test recipients receive an explicit refusal with no proof or payload', async (t) => {
  const { request, store } = example(t);
  const res = await request('management', '/access', { email: 'name@company.local' });
  assert.equal(res.status, 422);
  assert.match(await res.text(), /test address|test adres/u);
  assert.equal(mailHealth(store).hc_accounts_synthetic_drops_total, 1);
  assert.equal(store.db.get('SELECT 1 FROM challenges'), undefined);
  assert.equal(store.db.get('SELECT 1 FROM hc_outbox'), undefined);
});
test('panel reminders still run when email is absent or draining', async (t) => {
  const env = release(t, true);
  const { store, advance } = env;
  const app = await fixture(env);
  await app.apply();
  const { second, verify } = await reviewers(env, app);
  assert.equal((await second.post('/applications', await verify())).status, 303);
  const { deadline } = store.db.get<{ deadline: number }>('SELECT deadline FROM admission_period')!;
  for (const days of [7, 3]) {
    advance(deadline - days * day - store.now);
    assert.equal(reminderWork(store), 'recorded');
    store.config.hodeConnect = { billing: { ...config('billing'), mode: 'drain' } };
  }
  assert.equal(store.db.get('SELECT 1 FROM hc_outbox'), undefined);
});
test('secret mismatch stops store reopening before any new recipients are processed', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'uf-key-'));
  const file = join(dir, 'store.sqlite');
  const { store } = release(t, false, file);
  assert.throws(() => new Store(file, { ...store.config, secret: randomToken() }));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
});
test('an aged 404 requires signed individual disposition before restart, with independent suppression merge', async (t) => {
  const { store, access, step, current, api, events, response, advance } = example(t);
  await access();
  await step();
  await step();
  consume(store, feed(store, scope), events(response('delivered', 3)));
  advance(34 * day);
  recoverFeed(store, feed(store, scope), true);
  api.status = async () => {
    throw new MailError(404, 'missing');
  };
  events();
  await step();
  await step();
  await step();
  const f = feed(store, scope);
  const job = current();
  assert.equal(job.reason, 'reconcile_retention');
  assert.equal(f.phase, 'held');
  assert.throws(() => review(store.db.raw, scope, f.generation, f.version, 'b'.repeat(64), undefined));
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'uf-review-')));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const input = join(dir, 'platform.sqlite');
  const output = join(dir, 'reviewed.sqlite');
  const key = dir + '.pem';
  t.after(() => rmSync(key, { force: true }));
  store.db.raw.prepare('VACUUM INTO ?').run(input);
  chmodSync(input, 0o600);
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  writeFileSync(key, publicKey.export({ type: 'spki', format: 'pem' }), { mode: 0o600 });
  const hash = () => createHash('sha256').update(readFileSync(input)).digest('hex');
  const decision = {
    scope,
    action: 'resolve',
    job: job.id,
    epoch: job.epoch,
    generation: f.generation,
    version: f.version,
    databaseSha256: hash(),
    evidenceSha256: 'd'.repeat(64),
    outcome: 'retention_elapsed',
    inventoryComplete: true,
    stops: [{ recipient: 'e'.repeat(64), reason: 'complained' }],
  };
  const bytes = Buffer.from(JSON.stringify(decision));
  writeFileSync(join(dir, 'decision.json'), bytes, { mode: 0o600 });
  const sig = join(dir, 'decision.sig');
  writeFileSync(sig, Buffer.alloc(64), { mode: 0o600 });
  const run = (...flags: string[]) =>
    spawnSync(process.execPath, [
      '--disable-warning=ExperimentalWarning',
      'scripts/reconcile-hodeconnect.mjs',
      dir,
      key,
      ...flags,
    ]);
  const refused = run('--commit');
  assert.equal(refused.status, 1);
  assert.match(refused.stderr.toString(), /signature_invalid/u);
  assert.ok(!refused.stderr.toString().includes(dir));
  writeFileSync(sig, sign(null, bytes, privateKey));
  chmodSync(input, 0o644);
  assert.match(run().stderr.toString(), /unsafe_file/u);
  chmodSync(input, 0o600);
  writeFileSync(input + '-journal', '', { mode: 0o600 });
  assert.match(run().stderr.toString(), /input_changed/u);
  rmSync(input + '-journal');
  assert.equal(run().status, 0);
  assert.equal(existsSync(output), false);
  assert.equal(run('--commit').status, 0);
  assert.match(run('--commit').stderr.toString(), /output_exists/u);
  assert.equal(hash(), decision.databaseSha256);
  const copy = new DatabaseSync(output);
  t.after(() => copy.close());
  assert.ok(
    copy.prepare("SELECT 1 FROM hc_outbox WHERE state='stopped' AND reason='review_closed' AND revision=0").get()
  );
  assert.ok(copy.prepare("SELECT 1 FROM hc_stop WHERE reason='complained'").get());
  assert.ok(copy.prepare("SELECT 1 FROM hc_feed WHERE phase='held' AND polled IS NULL").get());
  copy.exec('UPDATE hc_feed SET polled=1');
  review(copy, scope, f.generation, f.version + 1, 'f'.repeat(64), undefined);
  assert.ok(copy.prepare("SELECT 1 FROM hc_feed WHERE phase='live' AND polled IS NULL").get());
});

test('an interrupted decision rolls back both the business record and the mail intent', (t) => {
  const { store } = example(t);
  const email = 'name@example.test';
  assert.throws(
    () =>
      store.db.transaction(() => {
        store.db.run(
          "INSERT INTO challenges(digest,email,portal,connected,digits) VALUES('attempt',?,'management',1,6)",
          [email]
        );
        signIn(store, {
          digest: 'attempt', portal: 'management', to: email, code: '123456', lang: 'en',
          expires: store.now + minute, codeKind: 'sign-in-code',
        });
        assert.ok(store.db.get('SELECT 1 FROM hc_outbox'));
        throw new Error('interrupt');
      }),
    /interrupt/u
  );
  assert.equal(store.db.get('SELECT 1 FROM hc_outbox'), undefined);
  assert.equal(store.db.get('SELECT 1 FROM challenges'), undefined);
});
test('a repeated action across scopes cannot silently reissue its first intent', async (t) => {
  const { store, access, route, current } = example(t);
  await access();
  const job = current();
  const auth = JSON.parse(store.open('hc-auth/' + job.id, job.authority!));
  route.scope = 'hodetech/uptimefinch/replacement/staging';
  store.db.transaction(() =>
    signIn(store, {
      digest: auth.digest, portal: 'admin', to: 'bo@two.test', code: '123456', lang: 'en',
      expires: store.now + minute, codeKind: 'sign-in-code',
    })
  );
  assert.equal(feed(store, route.scope).phase, 'held');
  assert.equal(store.db.all('SELECT 1 FROM hc_outbox').length, 1);
});
test('sender unavailable delays validation and exhausted lookup budget never starts another submission', async (t) => {
  const { access, step, store, api, current, requests } = example(t);
  await access();
  await step();
  const validate = api.validate;
  api.validate = async () => {
    throw new MailError(422, 'sender_unavailable');
  };
  assert.equal(await step(), 'unconfirmed');
  assert.equal(current().attempts, 0);
  api.validate = validate;
  api.submit = async () => {
    throw new MailError();
  };
  assert.equal(await step(2000), 'unconfirmed');
  store.db.run('UPDATE hc_outbox SET checks=12');
  assert.equal(await step(3000), 'review');
  assert.equal(current().reason, 'unresolved');
  assert.equal(current().attempts, 1);
  assert.equal(requests.length, 0);
});
test('a policy mismatch may resume after terminal evidence but not while cancellation is pending', async (t) => {
  const { store, step, api, receipt, access } = example(t);
  api.submit = async () => {
    const r = receipt();
    r.selection.policyRevision = 2;
    return r;
  };
  await access();
  await step();
  await step();
  const f = feed(store, scope);
  const resume = () => review(store.db.raw, scope, f.generation, f.version, 'd'.repeat(64), undefined);
  assert.throws(resume);
  assert.equal(await step(), 'cancelled');
  resume();
  assert.equal(feed(store, scope).phase, 'live');
});

test('classification is sealed before validation, held until advertised and never retrofitted', async (t) => {
  const { store, route, access, run, api, requests, current, advance } = example(t);
  route.classify = ['sign-in-code'];
  assert.throws(() => validateRoutes({ accounts: { ...route, classify: JSON.parse('[["sign-in-code"]]') } }, true));
  assert.throws(() => validateRoutes({ accounts: { ...route, classify: ['staff-inquiry'] } }, true));
  await access();
  const initial = current();
  assert.equal(initial.edition, 'sign-in-code/3');
  const { body } = JSON.parse(store.open('hc-body/' + initial.id, initial.payload));
  assert.deepEqual(JSON.parse(body).classification, { key: 'sign-in-code', version: '3' });
  const discover = api.discovery;
  const validate = t.mock.method(api, 'validate');
  api.discovery = async (part) => ({ ...await discover(part), classifications: [{ key: 'sign-in-code', version: '1' }] });
  assert.equal(await run.events(), 'empty');
  assert.equal(await run.work(), 'held');
  assert.equal(mailHealth(store).hc_accounts_classification_held, 1);
  assert.equal(validate.mock.calls.length, 0);
  assert.equal(requests.length, 0);
  route.classify = [];
  advance(minute);
  api.discovery = async (part) => ({ ...await discover(part), classifications: [{ key: 'sign-in-code', version: '3' }] });
  await run.events();
  assert.equal(await run.work(), 'admitted');
  assert.equal(requests[0]!.body, body);
  assert.equal(mailHealth(store).hc_accounts_classification_held, 0);
  assert.equal(mailHealth(store).hc_accounts_classified, 1);
  assert.equal(current().payload, null);
  assert.equal(current().classified, 1);
});

test('existing unclassified intent stays byte-identical after catalog opt-in', async (t) => {
  const { store, route, access, run, current, requests } = example(t);
  await access();
  const job = current();
  const { body } = JSON.parse(store.open('hc-body/' + job.id, job.payload));
  route.classify = ['sign-in-code'];
  assert.equal(await run.events(), 'empty');
  assert.equal(await run.work(), 'admitted');
  assert.equal(requests[0]!.body, body);
  assert.equal(JSON.parse(body).classification, undefined);
  assert.equal(current().classified, 0);
  assert.equal(current().payload, null);
});

test('one owner and cursor serve two real intents with independent pacing, drain and counters', async (t) => {
  const { store, api, request, access, route, signIn, run, current, requests } = example(t);
  delete store.config.hodeConnect;
  await signIn('admin', 'bo@two.test');
  route.eventOwner = 'accounts';
  const second = { ...route };
  store.config.hodeConnect = { accounts: route, operations: second };
  validateRoutes(store.config.hodeConnect, true);
  for (const change of [{ eventOwner: undefined }, { eventOwner: 'operations' as const }, { policyRevision: 2 }])
    assert.throws(() => validateRoutes({ accounts: route, operations: { ...second, ...change } }, true));
  const polls = t.mock.method(api, 'events');
  const member = worker(store, 'operations', () => api);
  await access();
  assert.equal(await member.events(), 'idle');
  assert.equal(await member.work(), 'idle');
  assert.equal(await run.events(), 'empty');
  assert.equal(await run.work(), 'admitted');
  const original = current();
  assert.equal((await request('site', '/contact', {
    subject: 'general', plan: 'team', email: 'owner@one.test', website: '', message: 'Synthetic request for help',
  })).status, 201);
  const op = current();
  assert.equal(op.purpose, 'operations');
  assert.equal(op.recipient, original.recipient);
  const submit = api.submit;
  api.submit = async (key, body) => {
    const r = await submit(key, body);
    r.selection = { ...r.selection, senderProfile: op.purpose, resolvedLocale: op.locale };
    r.id = 'sub_' + 'o'.repeat(24);
    r.recipients[0].messageId = 'msg_' + 'o'.repeat(24);
    return r;
  };
  assert.equal(await member.work(), 'admitted');
  route.mode = 'drain';
  api.cancel = async (id) => ({
    id, state: 'cancelled', revision: 2, acceptedAt: utc(original.admitted!), expiresAt: utc(original.expires),
    reference: original.id, updatedAt: utc(store.now),
  });
  assert.equal(await run.cancel(), 'cancelled');
  assert.equal(current().cancel, 0);
  assert.equal(current().state, 'queued');
  assert.equal(polls.mock.calls.length, 1);
  assert.equal(store.db.all('SELECT 1 FROM hc_feed').length, 1);
  const health = mailHealth(store);
  assert.equal(health.hc_accounts_accepted_total, 1);
  assert.equal(health.hc_operations_accepted_total, 1);
  assert.equal(health.hc_accounts_cancelled, 1);
  assert.equal(health.hc_operations_cancelled, 0);
  assert.equal(requests.length, 2);
  consume(store, feed(store, scope), {
    items: [{ kind: 'feedback', recordedAt: utc(store.now), eventId: 'evt_' + 'o'.repeat(16),
      message: { ...await api.cancel(current().message!), acceptedAt: utc(current().admitted!), reference: op.id,
        expiresAt: utc(op.expires), revision: 3, state: 'bounced' } }],
    nextCursor: 'm'.repeat(16),
  });
  assert.equal(current().state, 'bounced');
  assert.ok(blocked(store, original.scope, original.recipient));
  assert.equal(mailHealth(store).hc_operations_suppressed, 1);
  assert.equal(mailHealth(store).hc_accounts_suppressed, 0);
});

test('late independent evidence does not change unknown status or charge twice across replay', async (t) => {
  const { store, access, step, api, run, response, current, events, advance, requests } = example(t);
  await access();
  await step();
  await step();
  assert.equal(await run.proof(), 'idle');
  consume(store, feed(store, scope), events(response('unknown', 2)));
  const at = new Date(store.now).toISOString();
  api.delivery = async (id) => ({ id, state: 'unknown', deliveredAt: at, cancellationRequested: false });
  assert.equal(await run.proof(), 'evidence');
  assert.equal(mailHealth(store).hc_accounts_provider_evidence, 0);
  assert.equal(mailHealth(store).hc_accounts_delivered_total, 1);
  assert.equal(await run.proof(), 'idle');
  advance(minute);
  api.delivery = async (id) => ({ id, state: 'unknown', providerAcceptedAt: at, cancellationRequested: false });
  assert.equal(await run.proof(), 'evidence');
  assert.equal(current().revision, 2);
  assert.equal(current().state, 'unknown');
  const health = mailHealth(store);
  assert.equal(health.hc_accounts_provider_evidence, 1);
  assert.equal(health.hc_accounts_delivery_evidence, 1);
  consume(store, feed(store, scope), { ...events(response('delivered', 3)), nextCursor: 'c'.repeat(16) });
  assert.equal(mailHealth(store).hc_accounts_delivered_total, 1);
  assert.equal(store.db.get('SELECT 1 FROM usage_entry'), undefined);
  assert.equal(requests.length, 1);
});

test('a frozen event request and slow status cannot hold a revoked message cancellation', async (t) => {
  const { store, access, step, api, run, response, route, current, advance } = example(t);
  await access();
  await step();
  await step();
  advance(minute);
  let releaseEvents!: () => void;
  let releaseStatus!: () => void;
  const eventWait = new Promise<void>((resolve) => { releaseEvents = resolve; });
  const statusWait = new Promise<void>((resolve) => { releaseStatus = resolve; });
  api.events = async () => { await eventWait; return { items: [], nextCursor: 'c'.repeat(16) }; };
  api.status = async () => { await statusWait; return response(); };
  const reading = run.events();
  const status = run.status();
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.ok(current().lease > store.now);
  route.mode = 'drain';
  assert.equal(await run.cancel(), 'cancelled');
  releaseEvents();
  releaseStatus();
  assert.deepEqual(await Promise.all([reading, status]), ['empty', 'stale']);
  assert.equal(current().state, 'cancelled');
});

test('receipt lookup can proceed with separate status, cancellation and writer failures', async (t) => {
  const { access, step, api, store, current, advance, requests } = example(t);
  const send = api.submit;
  api.submit = async (...args) => { await send(...args); throw new MailError(503, 'unavailable', 60000); };
  await access();
  await step();
  await step();
  advance(61000);
  const separate = worker(store, 'accounts', (part) => {
    if (part === 'status') throw new MailError(503, 'unavailable');
    if (part !== 'lookup') throw new MailError(403, 'denied');
    return api;
  });
  await separate.events();
  await separate.work();
  assert.equal(await separate.lookup(), 'admitted');
  assert.equal(current().uncertain, 0);
  assert.equal(requests.length, 1);
});

for (const recorded of [false, true]) {
  test('dispatch race keeps withdrawal pending and verifies cancellationRequested=' + recorded, async (t) => {
    const { access, api, step, store, run, route, events, response, current, requests, advance } = example(t);
    await access();
    await step();
    await step();
    consume(store, feed(store, scope), events(response('dispatching', 2)));
    route.mode = 'drain';
    api.cancel = async () => { throw new MailError(409, 'too_late'); };
    assert.equal(await run.cancel(), 'too_late');
    assert.equal(current().cancel, 1);
    api.delivery = async (id) => ({ id, state: recorded ? 'dispatching' : 'retry_wait', cancellationRequested: recorded });
    assert.equal(await run.proof(), 'evidence');
    assert.equal(current().cancelCheck, recorded ? 2 : 0);
    assert.equal(current().state, 'dispatching');
    assert.equal(await run.cancel(), 'idle');
    advance(15000);
    api.cancel = async () => response('cancelled', 3);
    assert.equal(await run.cancel(), recorded ? 'idle' : 'cancelled');
    assert.equal(requests.length, 1);
  });
}

test('cursor cycles and conflicting duplicate event ids roll the entire page back', async (t) => {
  const { store, access, step, response, events, current } = example(t);
  await access();
  await step();
  await step();
  const first = events(response('submitted', 2));
  consume(store, feed(store, scope), first);
  const prior = feed(store, scope);
  assert.throws(() => consume(store, prior, { ...first, nextCursor: 'a'.repeat(16) }));
  assert.throws(() => consume(store, prior, { ...events(response('bounced', 2)), nextCursor: 'c'.repeat(16) }));
  assert.deepEqual(feed(store, scope), prior);
  assert.equal(current().state, 'submitted');
  assert.equal(store.db.get('SELECT 1 FROM hc_stop'), undefined);
  assert.equal(consume(store, prior, { ...first, nextCursor: 'c'.repeat(16) }), 'events');
});

test('a revoked retry after a lookup miss establishes a barrier without monopolizing other writers', async (t) => {
  const { api, run, access, current, store, advance, requests, request, staff } = example(t);
  await access();
  const original = current().id;
  const send = api.submit;
  api.submit = async (...args) => { await send(...args); throw new MailError(); };
  api.lookup = async () => { throw new MailError(404, 'missing'); };
  const cancel = t.mock.method(api, 'cancelSubmission');
  await run.events();
  assert.equal(await run.work(), 'unconfirmed');
  advance(3000);
  assert.equal(await run.lookup(), 'reconciling');
  assert.equal(current().lookup, 2);
  store.db.run('DELETE FROM challenges');
  advance(3000);
  await request('admin', '/access?lang=tr', { email: staff[0]!.email });
  api.submit = send;
  await run.work();
  assert.equal(await run.cancel(), 'stopped');
  assert.ok(store.db.get("SELECT 1 FROM hc_outbox WHERE id=? AND reason='barrier' AND payload IS NULL", [original]));
  assert.equal(cancel.mock.calls.length, 1);
  assert.equal(await run.work(), 'admitted');
  assert.equal(requests.length, 2);
  assert.notEqual(requests[0]!.key, requests[1]!.key);
});

for (const missing of [true, false]) test('unavailable cancellation permits only receipt lookup, missing=' + missing, async (t) => {
  const { api, run, access, route, current, store, advance, requests } = example(t);
  const send = api.submit;
  api.submit = async (...args) => { await send(...args); throw new MailError(); };
  await access();
  await run.events();
  await run.work();
  advance(3000);
  route.mode = 'drain';
  if (missing) api.lookup = async () => { throw new MailError(404, 'missing'); };
  const paused = worker(store, 'accounts', (part) => {
    if (part === 'cancel') throw new MailError(403, 'forbidden');
    return api;
  });
  await paused.cancel();
  assert.equal(await paused.lookup(), missing ? 'reconciling' : 'admitted');
  assert.equal(current().cancel, 1);
  advance(3000);
  if (missing) {
    assert.equal(current().uncertain, 1);
    assert.equal(await paused.lookup(), 'idle');
    assert.equal(await run.cancel(), 'stopped');
  } else {
    assert.equal(await paused.status(), 'queued');
    advance(600);
    assert.equal(await paused.status(), 'idle');
  }
  assert.equal(requests.length, 1);
});

for (const code of [403, 429]) test('an intervening cancellation failure fences validated work, HTTP ' + code, async (t) => {
  const { api, run, access, current, store, advance, requests, request, staff } = example(t);
  await access();
  await run.events();
  await run.work();
  const first = current().id;
  advance(1000);
  await request('admin', '/access?lang=tr', { email: staff[0]!.email });
  api.cancel = async () => { throw new MailError(code, code === 403 ? 'forbidden' : 'throttled', 60000); };
  const validate = api.validate;
  api.validate = async (body) => {
    store.db.run('UPDATE hc_outbox SET cancel=1,due=? WHERE id=?', [store.now, first]);
    assert.equal(await run.cancel(), 'failed');
    return validate(body);
  };
  assert.equal(await run.work(), 'idle');
  assert.equal(current().state, 'pending');
  assert.equal(requests.length, 1);
});

test('authorization denial on evidence locks further admissions but leaves independent cancellation available', async (t) => {
  const { store, access, run, events, response, requests, api, request, staff, advance } = example(t);
  await access();
  await run.events();
  await run.work();
  consume(store, feed(store, scope), events(response('submitted', 2)));
  api.delivery = async () => { throw new MailError(403, 'forbidden'); };
  assert.equal(await run.proof(), 'failed');
  assert.equal(feed(store, scope).controlFault, 'forbidden');
  advance(61000);
  api.events = async () => ({ items: [], nextCursor: 'x'.repeat(16) });
  await run.events();
  await request('admin', '/access?lang=tr', { email: staff[0]!.email });
  assert.equal(await run.proof(), 'idle');
  await run.work();
  assert.equal(mailHealth(store).hc_accounts_held, 1);
  assert.equal(requests.length, 1);
});

test('an unchanged dispatch does not reset evidence backoff and intermittent discovery preserves control failures', async (t) => {
  const { access, api, store, run, route, response, events, advance } = example(t);
  await access();
  await run.events();
  await run.work();
  consume(store, feed(store, scope), events(response('dispatching', 2)));
  route.mode = 'drain';
  api.cancel = async () => { throw new MailError(409, 'too_late'); };
  await run.cancel();
  assert.equal(await run.proof(), 'evidence');
  advance(15000);
  api.status = async () => response('dispatching', 2);
  assert.equal(await run.status(), 'dispatching');
  assert.equal(await run.proof(), 'idle');
  api.status = async () => { throw new MailError(503, 'unavailable'); };
  for (let i = 1; i <= 3; i++) {
    advance(15000);
    await run.work();
    assert.equal(await run.status(), 'failed');
    assert.equal(feed(store, scope).controlFailures, i);
    assert.ok(feed(store, scope).controlRetry >= store.now + 1000 * 2 ** (i - 1));
  }
});

test('a 410 status conflict cannot count an unverified delivery', async (t) => {
  const { access, api, store, run, response, events, current } = example(t);
  await access();
  await run.events();
  await run.work();
  consume(store, feed(store, scope), events(response('submitted', 3)));
  recoverFeed(store, feed(store, scope));
  api.status = async () => response('delivered', 3);
  assert.equal(await run.events(), 'reconcile');
  assert.equal(current().reason, 'reconcile_conflict');
  assert.equal(current().everDelivered, 0);
  assert.equal(mailHealth(store).hc_accounts_delivered_total, 0);
});

test('legacy pending overlaps bind only matching data and preserve an existing cursor across migration', async (t) => {
  const { access, store, run, response, events } = example(t);
  await access();
  await run.events();
  const first = events(response('submitted', 2));
  consume(store, feed(store, scope), first);
  store.db.run('UPDATE hc_event SET fingerprint=NULL');
  store.db.run('DELETE FROM hc_cursor');
  const prior = feed(store, scope);
  assert.throws(() => consume(store, prior, { ...events(response('complained', 2)), nextCursor: 'c'.repeat(16) }));
  assert.equal(consume(store, prior, { ...first, nextCursor: 'c'.repeat(16) }), 'events');
  assert.ok(store.db.get('SELECT 1 FROM hc_event WHERE fingerprint IS NOT NULL AND pending IS NOT NULL'));
  assert.throws(() => consume(store, feed(store, scope), first));
});

test('retention keeps mappings and evidence through an event backlog or consumer fault', async (t) => {
  const { access, store, run, current, response, events, advance } = example(t);
  await access();
  await run.events();
  await run.work();
  consume(store, feed(store, scope), events(response('delivered', 2)));
  advance(34 * day);
  store.db.run('UPDATE hc_feed SET backlog=1,polled=?', [store.now]);
  cleanMail(store);
  assert.ok(store.db.get('SELECT 1 FROM hc_proof'));
  store.db.run("UPDATE hc_feed SET backlog=0,fault='unavailable'");
  cleanMail(store);
  assert.equal(current().state, 'delivered');
  store.db.run('UPDATE hc_feed SET fault=NULL');
  consume(store, feed(store, scope), { ...events(response('complained', 3)), nextCursor: 'c'.repeat(16) });
  assert.equal(current().state, 'complained');
  assert.ok(blocked(store, scope, current().recipient));
});

test('scheduled control queries use profile-specific indexes in a shared scope', async (t) => {
  const { store, run } = example(t);
  const queries = t.mock.method(store.db, 'get');
  await run.status();
  await run.lookup();
  await run.cancel();
  const plans = queries.mock.calls
    .map((call) => call.arguments)
    .filter(([sql]) => sql.includes('FROM hc_outbox INDEXED BY'))
    .map(([sql, params]) => store.db.all<{ detail: string }>('EXPLAIN QUERY PLAN ' + sql, params)
      .map((row) => row.detail).join(' '));
  assert.equal(plans.length, 3);
  for (const plan of plans) assert.match(plan, /scope=\? AND purpose=\?/u);
  assert.match(plans[1]!, /hc_reconcile_due/u);
});

test('the current event owner must authorize a fresh poll even immediately after restart', async (t) => {
  const { store, run, access, api, route, requests, advance } = example(t);
  route.eventOwner = 'accounts';
  store.config.hodeConnect!.operations = { ...route };
  await access();
  await run.events();
  const denied = worker(store, 'accounts', (part) => {
    if (part === 'events') throw new MailError(403, 'forbidden');
    return api;
  });
  assert.equal(await denied.work(), 'idle');
  assert.equal(await denied.events(), 'failed');
  assert.equal(await denied.work(), 'idle');
  advance(2000);
  const discovery = api.discovery;
  api.discovery = async (part) => ({
    ...await discovery(part), end: store.now + (part === 'events' ? 6000 : day),
  });
  const owner = worker(store, 'accounts', () => api);
  assert.equal(await owner.events(), 'empty');
  advance(7000);
  assert.equal(await owner.work(), 'idle');
  assert.equal(requests.length, 0);
  api.discovery = discovery;
  assert.equal(await owner.events(), 'empty');
  assert.equal(await owner.work(), 'admitted');
});

test('a superseded status denial fences later sends even after a successful independent cancellation', async (t) => {
  const { store, access, run, api, request, staff, advance, requests, current } = example(t);
  await access();
  await run.events();
  await run.work();
  let rejectStatus!: (error: MailError) => void;
  api.status = () => new Promise((_, reject) => { rejectStatus = reject; });
  const slow = run.status();
  await new Promise<void>((resolve) => setImmediate(resolve));
  store.db.run('UPDATE hc_outbox SET cancel=1,due=?', [store.now]);
  assert.equal(await run.cancel(), 'cancelled');
  rejectStatus(new MailError(403, 'forbidden'));
  assert.equal(await slow, 'failed');
  assert.equal(feed(store, scope).controlFault, 'forbidden');
  assert.equal(current().state, 'cancelled');
  await request('admin', '/access?lang=tr', { email: staff[0]!.email });
  advance(3000);
  assert.equal(await run.work(), 'idle');
  assert.equal(requests.length, 1);
});

test('a final lookup miss exhausts the budget before a new POST can begin', async (t) => {
  const { store, access, run, api, advance, current } = example(t);
  await access();
  await run.events();
  api.submit = async () => { throw new MailError(); };
  await run.work();
  store.db.run('UPDATE hc_outbox SET checks=11');
  advance(3000);
  api.lookup = async () => { throw new MailError(404, 'missing'); };
  assert.equal(await run.lookup(), 'review');
  assert.equal(current().checks, 12);
  assert.equal(current().attempts, 1);
  assert.equal(current().payload, null);
  assert.equal(current().reason, 'unresolved');
});

test('a late unknown predecessor blocks the same series after a retryable lookup miss', async (t) => {
  const { store, access, run, api, advance, current, requests, events, response } = example(t);
  await access();
  await run.events();
  await run.work();
  const predecessor = response('unknown', 5);
  store.db.run('UPDATE hc_outbox SET cancel=1,due=?', [store.now]);
  assert.equal(await run.cancel(), 'cancelled');
  advance(minute);
  await access();
  await run.events();
  const send = api.submit;
  api.submit = async (...args) => { await send(...args); throw new MailError(); };
  assert.equal(await run.work(), 'unconfirmed');
  api.lookup = async () => { throw new MailError(404, 'missing'); };
  advance(2000);
  assert.equal(await run.lookup(), 'reconciling');
  assert.equal(current().lookup, 2);
  advance(3000);
  consume(store, feed(store, scope), events(predecessor));
  assert.equal(await run.work(), 'idle');
  assert.equal(requests.length, 2);
});

test('restore discards cached cancellation state while keeping the original lookup key', async (t) => {
  const { store, access, run, api, advance, current, response } = example(t);
  await access();
  await run.events();
  api.submit = async () => { throw new MailError(); };
  await run.work();
  const result = { id: 'sub_' + 's'.repeat(24), recipientCount: 1, results: [response('cancelled', 8)] };
  store.db.run('UPDATE hc_outbox SET result=?,cancel=1', [JSON.stringify(result)]);
  advance(2000);
  recoverFeed(store, feed(store, scope), true);
  assert.equal(current().result, null);
  assert.ok(current().intentKey);
  api.status = async () => response('queued', 5);
  assert.equal(await run.events(), 'reconcile');
  assert.equal(await run.events(), 'reconcile');
  assert.equal(current().state, 'queued');
  assert.equal(current().revision, 5);
  assert.equal(current().cancel, 1);
});

test('a conflicting same-revision complaint has no effect outside its quarantined job', async (t) => {
  const { store, access, run, api, current, response } = example(t);
  await access();
  await run.events();
  await run.work();
  const other = config('operations').scope;
  store.db.run('INSERT INTO hc_feed(scope) VALUES(?)', [other]);
  store.db.run(`INSERT INTO hc_outbox(id,scope,purpose,business,recipient,series,created,expires,due,api)
    VALUES('other',?,'operations','other',?,'other',1,100,1,2)`, [other, current().recipient]);
  const message = store.db.get<Job>("SELECT * FROM hc_outbox WHERE purpose='accounts'")!;
  recoverFeed(store, feed(store, scope));
  api.status = async () => ({ ...response('complained', 1), reference: message.id, expiresAt: utc(message.expires) });
  assert.equal(await run.events(), 'reconcile');
  assert.ok(store.db.get("SELECT 1 FROM hc_outbox WHERE reason='reconcile_conflict'"));
  assert.equal(store.db.get('SELECT 1 FROM hc_stop'), undefined);
  assert.equal(current().cancel, 0);
});

test('policy drift permits only evidence needed for the held cancellation and respects platform hold', async (t) => {
  const { store, api, run, access, receipt, current } = example(t);
  api.submit = async () => {
    const value = receipt();
    value.selection.policyRevision = 2;
    return value;
  };
  api.cancel = async () => { throw new MailError(409, 'too_late'); };
  api.delivery = async (id) => ({ id, state: 'retry_wait', cancellationRequested: false });
  await access();
  await run.events();
  await run.work();
  assert.equal(feed(store, scope).phase, 'held');
  assert.equal(await run.cancel(), 'too_late');
  store.onHold = () => true;
  assert.equal(await run.proof(), 'idle');
  store.onHold = () => false;
  assert.equal(await run.proof(), 'evidence');
  assert.equal(current().cancelCheck, 0);
  assert.equal(feed(store, scope).phase, 'held');
});

test('a completed cancellation barrier retires the transient lookup alarm', async (t) => {
  const { store, api, run, access, advance, current } = example(t);
  await access();
  await run.events();
  api.submit = async () => { throw new MailError(); };
  api.lookup = async () => { throw new MailError(503, 'unavailable'); };
  await run.work();
  advance(2000);
  assert.equal(await run.lookup(), 'failed');
  assert.equal(mailHealth(store).hc_accounts_held, 1);
  store.db.run('UPDATE hc_outbox SET cancel=1,due=?', [store.now]);
  assert.equal(await run.cancel(), 'stopped');
  assert.equal(current().reason, 'barrier');
  advance(3000);
  await run.work();
  assert.equal(mailHealth(store).hc_accounts_held, 0);
});

test('post-dispatch status remains read-only after withdrawal and stops polling at retention', async (t) => {
  const { store, step, api, response, events, access, current, advance, run, requests } = example(t);
  await access();
  await step();
  await step();
  consume(store, feed(store, scope), events(response('submitted', 2)));
  store.db.run('UPDATE hc_outbox SET cancel=1,cancelCheck=2');
  let reads = 0;
  api.status = async () => response('delayed', 3 + reads++);
  assert.equal(await run.cancel(), 'idle');
  assert.equal(await run.status(), 'delayed');
  assert.equal(current().cancelCheck, 2);
  assert.equal(await run.status(), 'idle');
  advance(5 * minute);
  assert.equal(await run.status(), 'delayed');
  advance(32 * day);
  assert.equal(await run.status(), 'idle');
  assert.equal(reads, 2);
  assert.equal(requests.length, 1);
  assert.equal(await run.cancel(), 'idle');
  assert.equal(current().state, 'delayed');
});
