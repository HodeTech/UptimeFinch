import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { release } from './support/release.ts';
import { fixture, reviewers } from './support/admissions.ts';
import { arrangement, bucket, load, traffic } from './release-evaluate-fixture.ts';
import { day, minute } from '../src/release/core.ts';
import { reminderWork } from '../src/release/operations/deadlines.ts';
import { totpCode } from '../src/lib/crypto.ts';
import {
  discover,
  validateRoutes,
  validateVariables,
  type Route,
  type Profile,
} from '../src/release/hodeconnect/catalog.ts';
import { MailError, utc, type Client, type Message, type Page } from '../src/release/hodeconnect/client.ts';
import { eligible, type Job } from '../src/release/hodeconnect/intent.ts';
import { consume, feed, readFeed, recoverFeed } from '../src/release/hodeconnect/feed.ts';
import { worker } from '../src/release/hodeconnect/worker.ts';
import { mailHealth, cleanMail } from '../src/release/hodeconnect/monitor.ts';
import schemas from '../src/release/hodeconnect/variables.json' with { type: 'json' };

function config(p: Profile = 'accounts'): Route {
  return {
    mode: 'send',
    origin: 'https://127.0.0.1:3100',
    scope: 'hodetech/uptimefinch/' + p + '/development',
    content: { id: 'uf-' + p + '-1', version: 1 },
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
  const api: Client = {
    discovery: async () => ({ end: store.now + day, perMinute: 600, perHour: 50 }),
    events: async () => page,
    submit: async (key, body) => {
      requests.push({ key, body });
      return response();
    },
    cancel: async () => response('cancelled', 3),
    status: async () => response('queued', 1),
  };
  const run = worker(store, 'accounts', () => api);
  const step = async (delay = 200) => {
    advance(delay);
    return run();
  };
  return { ...env, events, api, response, step, run, current, access, requests, route };
}
test('HodeConnect exact scope, private target, distinct roles, strict variables and both content pins', () => {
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
  validateVariables('accounts', { code: '012345', validMinutes: 10 });
  assert.throws(() => validateVariables('accounts', { code: '12345678', validMinutes: 10 }));
  assert.throws(() =>
    validateVariables('billing', { accountPage: 'billing', plan: 'Launch', renewalDate: '2027-02-29' })
  );
  const templates = ['en-US', 'tr-TR'].map((locale) => ({
    sender: {
      organization: 'hodetech',
      project: 'uptimefinch',
      application: 'accounts',
      environment: 'development',
      profile: 'accounts',
    },
    owner: scope,
    locale,
    key: 'sign-in-code',
    version: 1,
    revision: 'uf-accounts-1',
    placeholders: ['code'],
    replyProfiles: [],
    schedule: false,
    maxCopiesPerList: 0,
    variables: schemas.accounts,
    content: route.content,
  }));
  const check = (items: unknown[]) => discover(route, 'accounts', { templates: items });
  check(templates);
  assert.throws(() => check([...templates, ...templates]));
  assert.throws(() => check(templates.slice(1)));
  for (const change of [
    { variables: schemas.billing },
    { senderAddresses: ['one@example.org', 'two@example.org'] },
    { owner: 'another' },
    { content: { ...route.content, version: 2 } },
  ])
    assert.throws(() => check([{ ...templates[0], ...change }, templates[1]]));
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
  assert.equal(data.template.locale, 'tr-TR');
  assert.equal(data.template.variables.code.length, 6);
  assert.equal(data.reference, current().id);
  assert.equal(data.expiresAt, utc(current().expires));
  assert.equal(store.db.get('SELECT 1 FROM sessions'), undefined);
  assert.equal((await request('admin', '/verify', { code: data.template.variables.code }, cookie)).status, 200);
  assert.equal(store.db.get('SELECT 1 FROM sessions'), undefined);
  assert.equal(
    (await request('admin', '/verify', { code: totpCode(staff[1]!.factor, store.now) }, cookie)).status,
    303
  );
  assert.equal(await step(), 'cancelled');
  assert.equal(requests.length, 1);
  assert.equal(store.db.get('SELECT 1 FROM usage_entry'), undefined);
});
test('disabled path, enrollment and unknown users never produce HodeConnect sign-in mail', async (t) => {
  const { store, access, route, request } = example(t);
  assert.equal((await request('management', '/access', { email: 'owner@one.test', plan: 'team' })).status, 200);
  assert.match(await (await request('management', '/access', { email: 'absent@one.test' })).text(), /six-digit/u);
  route.mode = 'drain';
  assert.equal((await access()).status, 503);
  assert.equal(store.db.all('SELECT 1 FROM letters').length, 1);
  assert.equal(store.db.get('SELECT 1 FROM hc_outbox'), undefined);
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
  assert.equal(requests.length, 2);
  assert.deepEqual(requests[0], requests[1]);
  assert.equal(current().state, 'complained');
  assert.equal(current().revision, 5);
  assert.equal(store.db.get('SELECT 1 FROM hc_event WHERE pending IS NOT NULL'), undefined);
  consume(store, feed(store, scope), early);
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
  assert.equal(await step(89999), 'idle');
  api.submit = submit;
  assert.equal(await step(1000), 'empty');
  assert.equal(await step(), 'admitted');
  const cancelled = response('cancelled', 2);
  api.cancel = async () => cancelled;
  advance(minute);
  await access();
  assert.equal(await step(), 'empty');
  assert.equal(await step(), 'cancelled');
  assert.equal(requests.length, 1);
});
test('withdrawn permission with uncertain admission waits for expiry and makes at most one exact lookup', async (t) => {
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
  assert.equal(await step(2000), 'waiting');
  assert.equal(requests.length, 1);
  await step(10 * minute);
  assert.equal(await step(), 'review');
  assert.equal(current().lookup, 1);
  assert.equal(current().payload, null);
  assert.deepEqual(requests[0], requests[1]);
  await step(10 * minute);
  await step();
  assert.equal(requests.length, 2);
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
  assert.equal(body.template.variables.renewalDate, utc(deadline).slice(0, 10));
  store.db.run("UPDATE account_state SET status='suspended' WHERE principal=?", [app.user.principal]);
  assert.equal(eligible(store, job), false);
});
