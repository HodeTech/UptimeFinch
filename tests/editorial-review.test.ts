import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { createConfig } from '../src/config.ts';
import { DAY_MS, MINUTE_MS, formatUtc, parseUtc } from '../src/domain/time.ts';
import { syntheticRelavium } from '../src/integrations/relavium.ts';
import { randomToken, totpCode } from '../src/lib/crypto.ts';
import { createRuntime } from '../src/runtime.ts';
import { PublishedBindings } from '../src/services/bindings.ts';
import { createPublicApp } from '../src/web/public.ts';
import { createStaffApp } from '../src/web/staff.ts';

const start = parseUtc('2026-12-01T10:00:00Z');
const at = (minute: number) => formatUtc(start + minute * MINUTE_MS);

async function fixture(t: TestContext) {
  let now = start - MINUTE_MS;
  const dataDir = mkdtempSync(path.join(tmpdir(), 'uptimefinch-editorial-'));
  const config = createConfig({ dataDir, clock: () => now, secret: randomToken() });
  const f = createRuntime(config);
  t.after(() => {
    f.delivery.close();
    f.stores.close();
    rmSync(dataDir, { recursive: true, force: true });
  });
  const { scope, registrations, credentials } = syntheticRelavium(f.registry, f.intake, start);
  const { envId, pageId } = scope;
  const db = f.stores.environment(envId);
  const accounts = await f.staff.bootstrap(scope.orgId, [
    { email: 'first@example.test', displayName: 'First' }, { email: 'second@example.test', displayName: 'Second' },
  ]);
  // Assign independent synthetic staff duties before establishing either browser session.
  for (const account of accounts) {
    f.staff.insertGrant(account.id, 'responder', scope, 'first', 'second', 'fixture', now + DAY_MS);
  }
  f.staff.insertGrant(accounts[0]!.id, 'communications_owner', scope, 'first', 'second', 'fixture', now + DAY_MS);
  f.staff.insertGrant(accounts[1]!.id, 'privacy_reviewer', scope, 'first', 'second', 'fixture', now + DAY_MS);
  async function login(account: (typeof accounts)[number]) {
    const challenge = await f.staff.beginLogin(account.email, account.password);
    const auth = f.staff.finishLogin(challenge.challenge, challenge.csrf, totpCode(account.totpSecret, now - 30_000));
    f.staff.reverify(auth.session, totpCode(account.totpSecret, now));
    return auth;
  }
  const publisher = await login(accounts[0]!);
  const reviewer = await login(accounts[1]!);
  const readerBindings = new PublishedBindings(config.publicBindingsDir, config.clock);
  const app = createPublicApp(config, readerBindings);
  const staff = createStaffApp(f.stores, f.staff, f.editorial, f.controls, f.evaluator, f.numeric, f.delivery,
    f.domains, f.archives, f.retirement);
  const view = (lang: 'en' | 'tr' = 'en') => f.snapshots.read(readerBindings.find('relavium-review.localhost')!, lang);
  const submit = (expected: number, body: unknown) => f.editorial.submit({ session: publisher.session, envId, pageId,
    expected, intent: `intent-${expected}`, body });
  async function vote(minute: number, region: 'a' | 'b', result: 'pass' | 'timeout' | 'runner', revision = 1) {
    const principal = await f.intake.authenticate(`Bearer ${await f.intake.token(credentials[region])}`);
    const reg = registrations.find((r) => r.series === 'gateway-readiness' && r.region === region)!;
    const id = `vote-${minute}-${region}-${revision}`;
    const receipt = await f.intake.submit(principal, id, async () => ({
      schema: '1.0', producer: reg.producer, series: reg.series, map: reg.map, release: reg.release,
      id, revision, kind: 'probe', start: at(minute), observed: at(minute), result, region, durationMs: 10,
      ...(revision > 1 ? { replaces: `vote-${minute}-${region}-1` } : {}),
    }));
    assert.equal(receipt.state, 'stored');
  }
  return { ...f, scope, envId, pageId, db, config, publisher, reviewer, view, submit, vote, app, staffApp: staff,
    relogin: async () => ({ author: (await login(accounts[0]!)).session, second: (await login(accounts[1]!)).session }),
    setMinute: (minute: number) => { now = start + minute * MINUTE_MS; } };
}

const schedule = { schema: '1.0', action: 'publish', report: 'work', stage: 'scheduled', keys: ['gateway'], lang: 'en',
  reason: 'maintenance', notify: true, text: 'Planned gateway work.', begins: at(0), ends: at(5), next: null,
  impact: 'degraded', until: at(4) };
const incident = { schema: '1.0', action: 'publish', report: 'incident', stage: 'investigating', keys: ['gateway'],
  lang: 'en', reason: 'confirmed-impact', notify: false, text: 'Fixture opening.', next: at(1) };

test('maintenance preserves override and approved start, drops stale translation and still measures real failures', async (t) => {
  const f = await fixture(t);
  const first = { ...schedule, begins: at(1), ends: at(2), notify: false };
  f.submit(0, first);
  f.submit(1, schedule);
  f.submit(2, { ...schedule, action: 'translate', sourceRevision: 2, notify: false, lang: 'tr', text: 'Bakım planlandı.' });
  f.projector.publish(f.scope);
  assert.equal(f.view('tr').status.notices[0]?.lang, 'tr');
  f.setMinute(0);
  const delayed = f.view('tr').status.notices[0]!;
  assert.equal(delayed.stage, 'active');
  assert.equal(delayed.lang, 'en');
  assert.equal(delayed.text, schedule.text);
  assert.equal(delayed.next, at(5));
  f.maintenance.run(f.envId);
  f.projector.publish(f.scope);
  const active = f.view('tr').status.notices[0]!;
  assert.equal(active.stage, 'active');
  assert.equal(active.lang, 'en');
  assert.equal(active.impact, 'degraded');
  assert.equal(active.until, at(4));
  assert.equal(f.db.get<{ notify: number }>("SELECT notify FROM updates WHERE stage='active'")?.notify, 1);
  await f.vote(0, 'a', 'timeout');
  await f.vote(0, 'b', 'timeout');
  f.submit(4, { ...first, action: 'correct', sourceRevision: 1, reason: 'correction', text: 'Earlier scheduled work.' });
  f.submit(5, { ...schedule, stage: 'active', text: 'Still active.', next: at(3), ends: at(6) });
  f.setMinute(2.5);
  assert.equal(f.evaluator.run(f.envId).finalized, 1);
  f.projector.publish(f.scope);
  const view = f.view();
  assert.equal(view.status.notices[0]?.next, at(3));
  assert.equal(view.status.notices[0]?.ends, at(6));
  assert.equal(view.status.components.find((c) => c.key === 'gateway')?.state, 'degraded');
  assert.equal(view.history.windows.find((w) => w.componentKey === 'gateway')?.state, 'down');
  f.setMinute(6);
  assert.equal(f.view().status.notices[0]?.stage, 'awaiting-verification');
  assert.equal(f.view().status.notices[0]?.next, undefined);
  f.maintenance.run(f.envId);
  f.projector.publish(f.scope);
  assert.equal(f.view().status.notices[0]?.stage, 'awaiting-verification');
  assert.equal(f.view().status.notices[0]?.impact, undefined);
  assert.equal(f.db.get<{ notify: number }>("SELECT notify FROM updates WHERE stage='awaiting-verification'")?.notify, 0);
});

test('late clock skips obsolete starts and an older scheduled correction cannot authorize late cancellation', async (t) => {
  const f = await fixture(t);
  const first = { ...schedule, begins: at(3), notify: false };
  f.submit(0, first);
  f.submit(1, schedule);
  f.submit(2, { ...first, action: 'correct', sourceRevision: 1, reason: 'correction' });
  f.setMinute(0);
  assert.throws(() => f.submit(3, { ...schedule, stage: 'cancelled' }), { status: 409 });
  f.setMinute(7);
  f.maintenance.run(f.envId);
  assert.equal(f.db.get("SELECT 1 FROM updates WHERE stage='active'"), undefined);
  assert.equal(f.db.get<{ notify: number }>("SELECT notify FROM updates WHERE stage='awaiting-verification'")?.notify, 0);
});

test('a silent correction cannot suppress the original notice before its recipient plan completes', async (t) => {
  const f = await fixture(t);
  f.submit(0, { ...incident, notify: true });
  const correction = { ...incident, action: 'correct', reason: 'correction', sourceRevision: 1, text: 'Edited opening.' };
  assert.throws(() => f.submit(1, correction), { status: 409 });
  f.projector.publish(f.scope);
  assert.throws(() => f.submit(1, correction), { status: 409 });
  f.delivery.plan(f.envId);
  assert.equal(f.submit(1, correction).revision, 2);
  assert.equal(f.db.get<{ n: number }>('SELECT count(*) AS n FROM updates WHERE notify=1')?.n, 1);
});

test('authorized masking removes corrections and translations from cached notices and history without a new projection', async (t) => {
  const f = await fixture(t);
  f.submit(0, incident);
  f.submit(1, { ...incident, action: 'correct', reason: 'correction', sourceRevision: 1, text: 'Fixture revision.' });
  f.submit(2, { ...incident, action: 'translate', sourceRevision: 2, lang: 'tr', text: 'Örnek duyuru.' });
  f.projector.publish(f.scope);
  assert.equal(f.view('tr').status.notices[0]?.text, 'Örnek duyuru.');
  assert.equal(f.view().status.expires, at(1));
  assert.throws(() => f.editorial.mask(f.publisher.session, f.scope, 'incident', 1, 'redaction'), { status: 403 });
  f.editorial.mask(f.reviewer.session, f.scope, 'incident', 1, 'redaction');
  assert.equal(f.db.get<{ status: string }>("SELECT status FROM reports WHERE key='incident'")?.status, 'closed');
  assert.throws(() => f.submit(4, { ...incident, stage: 'identified' }), /privacy withdrawal/u);
  assert.equal(f.db.get<{ n: number }>('SELECT count(*) AS n FROM updates WHERE masked_at IS NOT NULL')?.n, 3);
  assert.equal(f.db.get<{ n: number }>("SELECT count(*) AS n FROM audit_events WHERE action='editorial.mask'")?.n, 1);
  const masks = JSON.parse(readFileSync(path.join(f.config.snapshotDir, f.envId, f.pageId, 'masks.json'), 'utf8')) as [string, number][];
  assert.deepEqual(masks.map(([, revision]) => revision).sort((left, right) => left - right), [1, 2, 3]);
  f.snapshots.maskRevisions(f.scope, 'unpublished', Array.from({ length: 12_000 }, (_, n) => n + 1));
  assert.equal(f.view().status.expires, at(2));
  for (const url of ['/', '/?lang=tr', '/v1/status', '/v1/status?lang=tr', '/history', '/history?lang=tr']) {
    const response = await f.app.request(`http://relavium-review.localhost${url}`);
    assert.equal(response.status, 200);
    assert.doesNotMatch(await response.text(), /Fixture opening|Fixture revision|Örnek duyuru/u);
  }
  assert.throws(() => f.submit(3, { ...incident, action: 'correct', reason: 'correction', sourceRevision: 2 }), { status: 412 });
  f.projector.publish(f.scope);
  assert.deepEqual(f.view().history.updates, []);
});

test('editorial quota counts authorized attempts in a rolling minute, including exact retries', async (t) => {
  const f = await fixture(t);
  for (let i = 0; i < 30; i++) assert.equal(f.submit(0, incident).revision, 1);
  assert.throws(() => f.submit(0, incident), { status: 429, retryAfterSeconds: 60 });
  f.setMinute(-0.5);
  assert.throws(() => f.submit(0, incident), { status: 429, retryAfterSeconds: 30 });
  f.setMinute(0);
  assert.equal(f.submit(0, incident).revision, 1);
});

test('case workflow requires a distinct active responder for dismissal and records reopening once', async (t) => {
  const f = await fixture(t);
  f.setMinute(0);
  await f.vote(0, 'a', 'timeout');
  f.setMinute(2.5);
  f.evaluator.run(f.envId);
  const row = f.db.get<{ id: string }>("SELECT id FROM cases WHERE symptom='impact' AND component_id=(SELECT id FROM components WHERE key='gateway')")!;
  const state = () => f.db.get<{ state: string }>('SELECT state FROM cases WHERE id=?', [row.id])?.state;
  const action = async (actor: typeof f.publisher, next: string, reference = '') => f.staffApp.request(
    `${f.config.staffOrigin}/staff/pages/${f.envId}/${f.pageId}/case`, {
      method: 'POST', headers: { origin: f.config.staffOrigin, cookie: `uptimefinch-local=${actor.token}` },
      body: new URLSearchParams({ csrf: actor.session.csrf, case: row.id, state: next, reference }),
    });
  for (const next of ['acknowledged', 'mitigating', 'watching']) {
    assert.equal((await action(f.publisher, next)).status, 303);
    assert.equal(state(), next);
  }
  assert.equal((await action(f.publisher, 'closed', 'false-alert-study')).status, 303);
  assert.equal(state(), 'watching');
  const workspace = async () => (await f.staffApp.request(`${f.config.staffOrigin}/staff/pages/${f.envId}/${f.pageId}`,
    { headers: { cookie: `uptimefinch-local=${f.reviewer.token}` } })).text();
  assert.match(await workspace(), /Dismissal pending a second responder.*false-alert-study/u);
  f.db.run("UPDATE page_items SET visible_until=? WHERE public_key='gateway'", [f.config.clock()]);
  assert.doesNotMatch(await workspace(), /false-alert-study/u);
  f.db.run("UPDATE page_items SET visible_until=NULL WHERE public_key='gateway'");
  assert.equal((await action(f.publisher, 'closed', 'false-alert-study')).status, 403);
  assert.equal(state(), 'watching');
  assert.equal((await action(f.reviewer, 'closed', 'false-alert-study')).status, 303);
  assert.equal(state(), 'closed');
  assert.equal(f.db.get<{ n: number }>("SELECT count(*) AS n FROM audit_events WHERE action LIKE 'case.dismissal-%'")?.n, 2);
  for (const minute of [1, 2]) await f.vote(minute, 'a', 'timeout');
  f.setMinute(4.5);
  f.evaluator.run(f.envId);
  assert.equal(state(), 'open');
  assert.equal(f.db.get<{ generation: number }>('SELECT generation FROM cases WHERE id=?', [row.id])?.generation, 2);
  assert.equal(f.db.get<{ n: number }>("SELECT count(*) AS n FROM staff_alerts WHERE case_id=? AND kind='opened'", [row.id])?.n, 2);
});

test('history computes revised probe vote coverage and protects the monthly window on revocation', async (t) => {
  const f = await fixture(t);
  f.setMinute(0);
  await f.vote(0, 'a', 'timeout');
  await f.vote(0, 'b', 'runner');
  f.setMinute(21.5);
  f.evaluator.run(f.envId);
  await f.vote(0, 'b', 'pass', 2);
  f.evaluator.run(f.envId);
  // All pre-existing staff sessions have expired. Approve from fresh independent sessions.
  const { author, second } = await f.relogin();
  const gate = (approved: boolean) => {
    const choice = { approved, granularity: approved ? 'month' as const : null, reason: 'Synthetic monthly evidence' };
    const change = f.numeric.change(f.scope, choice);
    const request = f.controls.request(author, change);
    f.controls.approve(second, request, change);
    f.numeric.apply(author, f.scope, request, choice);
  };
  gate(true);
  f.projector.publish(f.scope);
  const gateway = () => f.view().history.windows.find((w) => w.componentKey === 'gateway')!;
  assert.equal(gateway().period, '2026-12');
  assert.equal(gateway().expected, 20);
  assert.equal(gateway().degraded, 1);
  assert.equal(gateway().validVotes, '5.000%');
  assert.equal(gateway().insufficientTraffic, undefined);
  f.db.run("UPDATE day_rollups SET probe_minutes=0 WHERE component_id=(SELECT id FROM components WHERE key='gateway')");
  f.projector.publish(f.scope);
  assert.equal(gateway().insufficientTraffic, undefined);
  assert.equal(f.view().history.windows.find((w) => w.componentKey === 'family-a')?.insufficientTraffic, true);
  gate(false);
  assert.equal(gateway().validVotes, undefined);
  assert.equal(gateway().degraded, undefined);
  f.projector.publish(f.scope);
  assert.equal(gateway().period, '2026-12');
  assert.equal(gateway().expected, undefined);
});

test('M1 example row 5 includes all ten maintenance minutes and records the unexpected three-minute outage', async (t) => {
  const f = await fixture(t);
  f.submit(0, { ...schedule, ends: at(10), notify: false });
  for (let minute = 0; minute <= 11; minute++) {
    f.setMinute(minute);
    f.maintenance.run(f.envId);
    if (minute < 10) {
      const result = minute >= 4 && minute <= 6 ? 'timeout' : 'pass';
      await f.vote(minute, 'a', result);
      await f.vote(minute, 'b', result);
    }
    f.setMinute(minute + 0.1);
    f.evaluator.run(f.envId);
    if (minute === 7 || minute === 11) {
      f.projector.publish(f.scope);
      const { status } = f.view();
      assert.equal(status.components.find((item) => item.key === 'gateway')?.state, minute === 7 ? 'down' : 'operational');
      assert.equal(status.notices[0]?.stage, minute === 7 ? 'active' : 'awaiting-verification');
    }
  }
  const totals = f.db.get<{ down: number; operational: number; unknown: number; degraded: number }>(`SELECT down,operational,unknown,degraded
    FROM day_rollups WHERE component_id=(SELECT id FROM components WHERE key='gateway')`)!;
  assert.deepEqual({ ...totals }, { down: 3, operational: 7, unknown: 0, degraded: 0 });
  assert.ok(f.db.get("SELECT 1 FROM cases WHERE component_id=(SELECT id FROM components WHERE key='gateway') AND symptom='impact'"));
});

test('masking the current maintenance closes the schedule and prevents a future automatic publication', async (t) => {
  const f = await fixture(t);
  f.submit(0, schedule);
  f.projector.publish(f.scope);
  f.editorial.mask(f.reviewer.session, f.scope, 'work', 1, 'private');
  assert.equal(f.view().status.notices.length, 0);
  assert.equal(f.db.get<{ status: string }>("SELECT status FROM reports WHERE key='work'")?.status, 'closed');
  assert.throws(() => f.submit(2, schedule), { status: 409 });
  f.setMinute(1);
  f.maintenance.run(f.envId);
  assert.equal(f.db.get("SELECT 1 FROM updates WHERE stage='active'"), undefined);
});

test('staff can preview and publish translated maintenance with the original impact and deadline', async (t) => {
  const f = await fixture(t);
  f.submit(0, schedule);
  const post = (action: string, fields: Record<string, string>) => f.staffApp.request(
    `${f.config.staffOrigin}/staff/pages/${f.envId}/${f.pageId}/${action}`, {
      method: 'POST', headers: { origin: f.config.staffOrigin, cookie: `uptimefinch-local=${f.publisher.token}` },
      body: new URLSearchParams({ csrf: f.publisher.session.csrf, version: '1', ...fields }),
    });
  const html = await (await post('preview', { action: 'translate', report: 'work', keys: 'gateway', source: '1',
    text: 'Bakım planlandı.', lang: 'tr', stage: 'scheduled', reason: 'maintenance', begins: at(0), ends: at(5),
    impact: 'degraded', until: at(4) })).text();
  assert.match(html, /Reported impact <strong>degraded/u);
  const body = /name="body" value="([^"]+)"/u.exec(html)?.[1]?.replaceAll('&quot;', '"');
  assert.ok(body);
  assert.equal((await post('submit', { body, intent: 'staff-translate', decision: 'commit' })).status, 303);
  f.projector.publish(f.scope);
  const translated = f.view('tr').status.notices[0]!;
  assert.equal(translated.lang, 'tr');
  assert.equal(translated.impact, 'degraded');
  assert.equal(translated.until, at(4));
});

test('a correction preserves the next check unless a new, future commitment is announced', async (t) => {
  const f = await fixture(t);
  f.submit(0, incident);
  const change = { ...incident, action: 'correct', sourceRevision: 1, reason: 'correction', next: at(4) };
  assert.throws(() => f.submit(1, change), { status: 422 });
  assert.throws(() => f.submit(1, { ...change, next: at(-2), notify: true }), { status: 422 });
  assert.equal(f.submit(1, { ...change, notify: true }).revision, 2);
});
