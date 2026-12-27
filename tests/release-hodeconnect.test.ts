import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { release } from './support/release.ts';
import { fixture, reviewers } from './support/admissions.ts';
import { arrangement, bucket, load, traffic } from './release-evaluate-fixture.ts';
import { day, minute } from '../src/release/core.ts';
import { reminderWork } from '../src/release/operations/deadlines.ts';
import { totpCode } from '../src/lib/crypto.ts';
import { discover, validateRoutes, type Route, type Profile } from '../src/release/hodeconnect/catalog.ts';
import { MailError, utc, type Client, type Message, type Page } from '../src/release/hodeconnect/client.ts';
import { eligible, type Job } from '../src/release/hodeconnect/intent.ts';
import { consume, feed, readFeed, recoverFeed } from '../src/release/hodeconnect/feed.ts';
import { worker } from '../src/release/hodeconnect/worker.ts';
import { mailHealth, cleanMail } from '../src/release/hodeconnect/monitor.ts';
import { render } from '../src/release/hodeconnect/content.ts';

function config(p: Profile = 'accounts'): Route {
  return {
    mode: 'send',
    origin: 'https://127.0.0.1:3100',
    scope: 'hodetech/uptimefinch/' + p + '/development',
    policyRevision: 1,
    address: p + '@example.org',
    perMinute: 600,
    perHour: 50,
  };
}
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
  const { store, register, start, run, staff } = await arrangement(t);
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
  assert.equal(await worker(store, 'accounts', () => api)(), 'admitted');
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
test('lost cancellation is followed by status, a late cancellation still tracks retry_wait and cancels by ID', async (t) => {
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
    return response('retry_wait', 2);
  };
  assert.equal(await step(), 'failed');
  assert.equal(await step(2000), 'retry_wait');
  assert.equal(await step(), 'too_late');
  assert.equal(await step(), 'retry_wait');
  assert.equal(await step(), 'cancelled');
  assert.deepEqual(calls, ['cancel', 'status', 'cancel', 'status', 'cancel']);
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
  consume(store, feed(store, scope), events(response('unknown', 2)));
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
  const late = { ...response('complained', 5), updatedAt: utc(store.now) };
  consume(store, feed(store, scope), { ...events(late), nextCursor: 'x'.repeat(16) });
  assert.equal(mailHealth(store).hc_accounts_recent_failures, 1);
  assert.ok(store.db.get('SELECT 1 FROM hc_stop'));
});
test('operations contact is a single non-forwarding notification per duty holder', async (t) => {
  const { store, request } = release(t, true);
  store.config.hodeConnect = { operations: config('operations') };
  const fields = {
    subject: 'general',
    plan: 'team',
    email: 'owner@one.test',
    website: '',
    message: 'Anonymous inquiry text only',
  };
  for (let i = 0; i < 2; i++) assert.equal((await request('site', '/contact', fields)).status, 201);
  assert.equal(store.db.get('SELECT 1 FROM letters'), undefined);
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
});
