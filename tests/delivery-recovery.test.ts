import assert from 'node:assert/strict';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { enrollFixture } from '../scripts/enroll-fixture.ts';
import { createConfig, publicOrigin } from '../src/config.ts';
import { DAY_MS, HOUR_MS, MINUTE_MS, parseUtc } from '../src/domain/time.ts';
import { randomToken, totpCode } from '../src/lib/crypto.ts';
import { createRuntime } from '../src/runtime.ts';
import { PublishedBindings } from '../src/services/bindings.ts';
import { PLAN_CATALOG, PLANS } from '../src/services/commercial.ts';
import type { Change } from '../src/services/controls.ts';
import type { LocalFeedback } from '../src/services/delivery.ts';
import { requestProjection } from '../src/services/registry.ts';
import type { SinkMessage } from '../src/services/mail.ts';
import { addConsentRoutes } from '../src/web/consent.ts';
import { addFeedbackRoute } from '../src/web/feedback.ts';
import { createIngestApp } from '../src/web/ingest.ts';
import { createPublicApp } from '../src/web/public.ts';

const start = '2026-12-01T10:00:00Z';
const email = 'Verified@example.test';
const choices = { pageWide: true, keys: [], incidents: true, maintenance: false, lang: 'en' as const };
const envId = 'primary-review';

function runtime(t: TestContext, clock: () => number, secret = randomToken(), trustedProxy = false) {
  const dataDir = fs.mkdtempSync(path.join(tmpdir(), 'uptimefinch-recovery-'));
  const config = createConfig({ dataDir, secret, clock, trustedProxy });
  const app = createRuntime(config);
  t.after(() => {
    app.delivery.close();
    app.stores.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  });
  const service = createIngestApp(config, app.intake);
  addConsentRoutes(service, config, app.consent);
  addFeedbackRoute(service, app.delivery);
  const bindings = new PublishedBindings(config.publicBindingsDir, clock);
  return { ...app, config, service, bindings, reader: createPublicApp(config, bindings, app.consent) };
}

type Runtime = ReturnType<typeof runtime>;

function fixture(t: TestContext, proxy = false) {
  let now = parseUtc(start);
  const app = runtime(t, () => now, randomToken(), proxy);
  const create = (product: string) => app.registry.seedPage({
    orgId: 'review', productId: product, envId: `${product}-review`, productName: product, environmentName: 'Review',
    key: 'status', titles: { en: 'Primary status', tr: 'Hizmet durumu' }, hostname: `${product}.localhost`,
    fallbackUrl: `http://${product}-bulletin.localhost:8787/`,
    items: [{ key: 'entry', kind: 'manual', labels: { en: 'Entry', tr: 'Giriş' } }],
  });
  const scope = create('primary');
  const other = create('secondary');
  app.projector.publish(scope);
  app.projector.publish(other);
  const binding = app.bindings.find('primary.localhost')!;
  const second = app.bindings.find('secondary.localhost')!;
  const db = app.stores.environment(envId);
  const copies = () => fs.readdirSync(app.config.mailDir).map((name) =>
    JSON.parse(fs.readFileSync(path.join(app.config.mailDir, name), 'utf8')) as SinkMessage);
  const verify = (address = email) => {
    app.consent.enroll(binding, address, choices, address);
    const message = copies().find((item) => item.kind === 'verification' && item.to === address);
    assert.ok(message?.verificationUrl);
    const result = app.consent.confirm(new URL(message.verificationUrl).searchParams.get('proof')!);
    assert.ok(result);
    return result.management;
  };
  return { ...app, scope, db, binding, second, copies, verify, move: (ms: number) => { now += ms; } };
}

type Fixture = ReturnType<typeof fixture>;

async function admins(app: Runtime) {
  const accounts = await app.staff.bootstrap('review', [
    { email: 'one@example.test', displayName: 'First' },
    { email: 'two@example.test', displayName: 'Second' },
  ]);
  const login = async (account: { email: string; password: string; totpSecret: string }, fresh = false) => {
    const prompt = await app.staff.beginLogin(account.email, account.password);
    const at = app.config.clock();
    const { session } = app.staff.finishLogin(prompt.challenge, prompt.csrf, totpCode(account.totpSecret, fresh ? at - 30_000 : at));
    if (fresh) app.staff.reverify(session, totpCode(account.totpSecret, at));
    return session;
  };
  const first = await login(accounts[0]!, true);
  const second = await login(accounts[1]!, true);
  const approve = (change: Change) => {
    const id = app.controls.request(first, change);
    app.controls.approve(second, id, change);
    return id;
  };
  return { login, first, second, approve };
}

async function notice(f: Fixture, translate = false) {
  const { first, login, approve } = await admins(f);
  const invitation = await f.staff.invite(first, 'review', 'author@example.test', 'Author');
  const author = await enrollFixture(f.staff, invitation);
  const grant = f.controls.roleGrantChange(author.id, 'communications_owner', f.scope, f.config.clock() + HOUR_MS);
  f.controls.grant(first, approve(grant), author.id, 'communications_owner', f.scope, Number(grant.payload[1]));
  const session = await login(author);
  const body = { schema: '1.0', action: 'publish', report: 'entry-case', keys: ['entry'], stage: 'investigating',
    lang: 'en', text: 'Entry is delayed.', notify: true, reason: 'confirmed-impact', next: '2026-12-01T10:30:00Z' };
  const context = { session, envId, pageId: f.scope.pageId };
  f.editorial.submit({ ...context, expected: 0, intent: 'first-update', body });
  if (translate) f.editorial.submit({ ...context, expected: 1, intent: 'translation',
    body: { ...body, action: 'translate', notify: false, sourceRevision: 1, lang: 'tr', text: 'Giriş gecikiyor.' } });
  f.projector.publish(f.scope);
  f.delivery.enable(first, f.scope, approve(f.delivery.authorityChange(f.scope)));
}

function restored(t: TestContext, f: Fixture) {
  const target = runtime(t, f.config.clock, f.config.secret);
  target.stores.registry.run('INSERT INTO organizations VALUES (?,?,?)', ['review','Review fixture',start]);
  target.stores.registry.run('INSERT INTO products VALUES (?,?,?,?)', ['primary','review','Primary fixture',start]);
  target.stores.registry.run('INSERT INTO environments VALUES (?,?,?,0,?)', [envId,'primary','Isolated restore',start]);
  return { ...target, db: target.stores.environment(envId) };
}

function event(messageId: string, id: string, kind: LocalFeedback['kind']): LocalFeedback {
  return { id, intent: messageId, receipt: `local-${messageId}`, account: 'local-sink', region: 'synthetic', kind };
}

function feedback(f: Fixture, payload: LocalFeedback) {
  return f.delivery.feedback(envId, payload, f.delivery.signature(envId, payload));
}

test('HTTPS consent uses canonical origins, scoped network windows and bounded daily challenges', async (t) => {
  const f = fixture(t, true);
  const proxy = { incoming: { socket: { remoteAddress: '127.0.0.1' } } };
  const submit = (host: string, ip: string, origin = `https://${host}`) =>
    f.reader.request(`http://${host}/subscribe`, {
      method: 'POST', headers: { origin, 'x-real-ip': ip }, body: new URLSearchParams({ email, scope: 'whole', incidents: 'yes' }),
    }, proxy);
  assert.equal((await submit(f.binding.hostname, '192.0.2.1', 'http://primary.localhost')).status, 403);
  assert.equal((await submit(f.binding.hostname, 'bad-address')).status, 403);
  const read = (remoteAddress: string) => f.reader.request(`https://${f.binding.hostname}/`,
    { headers: { 'x-real-ip': '192.0.2.1' } }, { incoming: { socket: { remoteAddress } } });
  assert.equal((await read('::ffff:127.0.0.1')).status, 200);
  assert.equal((await read('::1')).status, 200);
  assert.equal((await read('::ffff:192.0.2.2')).status, 403);
  for (let i = 0; i < 10; i++) assert.equal((await submit(f.binding.hostname, '192.0.2.1')).status, 202);
  assert.equal(f.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM challenge_attempts')!.n, 3);
  const limited = await submit(f.binding.hostname, '192.0.2.1');
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get('retry-after'), '3600');
  assert.equal((await submit(f.binding.hostname, '192.0.2.2')).status, 202);
  const url = new URL(f.copies()[0]!.verificationUrl!);
  assert.equal(url.origin, `https://${f.config.serviceHost}`);
  const body = new URLSearchParams({ proof: url.searchParams.get('proof')! });
  const confirmation = await f.service.request(`http://${url.host}/consent/confirm`, { method: 'POST', headers: { origin: url.origin }, body });
  assert.equal(confirmation.status, 200);
  const management = decodeURIComponent(/preferences\?proof=([^"]+)/u.exec(await confirmation.text())![1]!);
  assert.equal(f.consent.managementPageUrl(management, 'tr'), 'https://primary.localhost/subscribe?lang=tr');
  assert.equal((await submit(f.second.hostname, '192.0.2.1')).status, 202);
  const expired = new URL(f.copies()[0]!.verificationUrl!).searchParams.get('proof')!;
  f.move(DAY_MS);
  assert.equal(f.consent.confirm(expired), undefined);
  f.consent.flushVerification(f.second.envId);
  assert.equal(f.copies().length, 0);
});

test('only unproxied local preview names generate HTTP origins', () => {
  const preview = { port: 8787, trustedProxy: false };
  assert.equal(publicOrigin(preview, 'Service.Localhost.'), 'http://service.localhost:8787');
  assert.equal(publicOrigin(preview, 'status.example.test'), 'https://status.example.test');
  assert.equal(publicOrigin(preview, 'service.localhost.example.test'), 'https://service.localhost.example.test');
  assert.equal(publicOrigin({ ...preview, trustedProxy: true }, 'service.localhost'), 'https://service.localhost');
});

test('withdrawal links survive narrowing but old epochs never claim to revoke a new subscription', async (t) => {
  const f = fixture(t);
  const first = f.verify();
  const old = f.consent.withdrawalProof(first)!;
  f.consent.narrow(first, { ...choices, pageWide: false, keys: ['entry'] });
  assert.equal(f.consent.withdraw(old), true);
  assert.equal(f.consent.withdraw(old), true);
  const current = f.verify();
  const origin = publicOrigin(f.config, f.config.serviceHost);
  const post = (path: string, proof: string) => f.service.request(`${origin}/consent/${path}`, {
    method: 'POST', headers: { origin }, body: new URLSearchParams({ proof }),
  });
  for (const route of ['unsubscribe', 'delete']) {
    const stale = await post(route, old);
    assert.equal(stale.status, 404);
    assert.match(await stale.text(), /Link unavailable.*primary\.localhost:8787\/subscribe/su);
  }
  const oneClick = await f.service.request(`${origin}/consent/unsubscribe?proof=${old}`, {
    method: 'POST', body: new URLSearchParams({ 'List-Unsubscribe': 'One-Click' }),
  });
  assert.equal(oneClick.status, 404);
  assert.ok(f.consent.status(current));
  assert.equal(f.db.get('SELECT id FROM privacy_requests'), undefined);
  const active = f.consent.withdrawalProof(current)!;
  assert.equal((await post('delete', active)).status, 200);
  assert.equal((await post('delete', active)).status, 200);
  assert.equal(f.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM privacy_requests')?.n, 1);
  assert.equal(f.consent.status(current), undefined);
});

test('an authenticated bounce blocks consent, pending activation and the verification outbox across pages', async (t) => {
  const f = fixture(t);
  f.verify();
  await notice(f);
  f.consent.enroll(f.binding, email, choices, 'first-network');
  const pending = new URL(f.copies()[0]!.verificationUrl!).searchParams.get('proof')!;
  const put = f.mail.put.bind(f.mail);
  f.mail.put = () => { throw new Error('temporary sink outage'); };
  try { f.consent.enroll(f.second, email, choices, 'second-network'); }
  finally { f.mail.put = put; }
  const other = f.stores.environment(f.second.envId);
  assert.ok(other.get('SELECT 1 FROM verification_challenges WHERE outbox_cipher IS NOT NULL'));
  assert.equal(f.delivery.plan(envId), 1);
  assert.equal(f.delivery.dispatch(envId), 1);
  const id = f.copies().find((item) => item.kind === 'notice')!.id;
  const payload = event(id, 'hard-bounce', 'hard-bounce');
  const send = (signature: string, body: unknown) => f.service.request(`http://${f.config.serviceHost}/v1/feedback/${envId}`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-local-feedback-signature': signature }, body: JSON.stringify(body),
  });
  const signature = f.delivery.signature(envId, payload);
  assert.equal((await send('invalid', payload)).status, 403);
  assert.equal((await send(signature, { ...payload, other: 'field' })).status, 422);
  assert.deepEqual(await (await send(signature, payload)).json(), { state: 'matched' });
  assert.deepEqual(await (await send(signature, payload)).json(), { state: 'duplicate' });
  assert.equal(f.consent.confirm(pending), undefined);
  f.consent.flushVerification(f.second.envId);
  assert.equal(other.get('SELECT 1 FROM verification_challenges'), undefined);
  f.consent.enroll(f.second, 'verified@EXAMPLE.TEST', choices, 'second-network');
  assert.equal(other.get('SELECT 1 FROM verification_challenges'), undefined);
  assert.equal(f.copies().some((item) => item.verificationUrl?.includes(f.second.envId)), false);
  assert.equal(feedback(f, event(id, 'late-receipt', 'delivered')), 'matched');
  assert.equal(f.db.get<{ state: string }>('SELECT state FROM delivery_intents')!.state, 'suppressed');
});

test('missing or corrupt suppression storage holds sends, including after reopening the runtime', async (t) => {
  const f = fixture(t);
  f.verify();
  await notice(f);
  f.delivery.plan(envId);
  f.delivery.close();
  const file = f.config.suppressionDbPath;
  const original = fs.readFileSync(file);
  fs.unlinkSync(file);
  assert.equal(f.delivery.dispatch(envId, () => assert.fail('unverified handoff')), 0);
  assert.equal(f.db.get<{ hold_reason: string }>('SELECT hold_reason FROM send_authority')!.hold_reason, 'suppression-unavailable');
  for (const bytes of [undefined, Buffer.alloc(0), Buffer.alloc(160)]) {
    if (bytes) fs.writeFileSync(file, bytes);
    const running = createRuntime(f.config);
    try {
      running.consent.enroll(f.binding, 'other@example.test', choices, 'new-network');
      assert.equal(f.db.get('SELECT id FROM verification_challenges'), undefined);
      assert.equal(fs.existsSync(file), !!bytes);
    } finally { running.delivery.close(); running.stores.close(); }
  }
  fs.writeFileSync(file, original);
  f.consent.enroll(f.binding, 'other@example.test', choices, 'new-network');
  assert.ok(f.db.get('SELECT id FROM verification_challenges'));
});

test('restore requires a pristine target, a new audience, current suppression and reviewed handoff disposition', async (t) => {
  const f = fixture(t);
  const previous = f.verify();
  await notice(f, true);
  f.db.exec(`INSERT INTO reports (id,env_id,page_id,key,kind,status,current_stage,created_at,updated_at)
    SELECT 'window',env_id,page_id,'window','maintenance','open','scheduled',created_at,updated_at FROM reports;
    INSERT INTO updates (id,env_id,page_id,report_id,revision,logical_event_id,command_id,action,stage,keys_json,lang,text,notify,reason,author_id,created_at)
    SELECT 'private-window',env_id,page_id,'window',1,'window','window','publish','scheduled','["entry"]','en','Work.',0,'maintenance','test',created_at
    FROM reports WHERE id='window'`);
  f.delivery.plan(envId);
  const id = f.db.get<{ id: string }>('SELECT id FROM delivery_intents')!.id;
  f.delivery.dispatch(envId, (message) => {
    f.archives.capture(envId);
    return { state: 'submitted', receipt: f.mail.put(message) };
  });
  assert.equal(f.consent.withdraw(previous), true);
  const afterCheckpoint = f.verify();
  // A complaint after the checkpoint must survive reconciliation.
  feedback(f, event(id, 'post-checkpoint', 'complaint'));
  const target = restored(t, f);
  const restore = () => f.archives.restore(envId, target.stores, f.config.clock());
  target.audit.record({ scope: { envId }, actor: { type: 'system', id: 'test' }, action: 'existing',
    targetType: 'environment', targetId: envId, outcome: 'allowed' });
  assert.throws(restore, /not empty/u);
  assert.ok(target.db.get('SELECT 1 FROM audit_events'));
  const dirty = restored(t, f);
  fs.mkdirSync(dirty.config.publicBindingsDir);
  fs.writeFileSync(path.join(dirty.config.publicBindingsDir, 'old.json'), '{}');
  assert.throws(() => f.archives.restore(envId, dirty.stores, f.config.clock()), /not empty/u);

  const out = restored(t, f);
  const result = f.archives.restore(envId, out.stores, f.config.clock());
  assert.equal(result.contactsHeld, 1);
  assert.equal(out.db.get<{ state: string }>('SELECT state FROM delivery_intents')!.state, 'uncertain');
  out.stores.registry.run(`INSERT INTO host_bindings (id,env_id,page_id,hostname,generation,state,public_key,fallback_url,created_at)
    VALUES (?,?,?,?,1,'active',?,?,?)`, [f.binding.id, envId, f.scope.pageId, f.binding.hostname,
    f.binding.publicKey, f.binding.fallbackUrl, start]);
  const directory = path.join(out.config.snapshotDir, envId, f.scope.pageId);
  assert.ok(fs.existsSync(path.join(directory, 'restore-hold')));
  assert.throws(() => out.projector.publish(f.scope), /fenced/u);
  assert.throws(() => out.snapshots.read(f.binding, 'en'), /fenced/u);
  const { first, second, approve } = await admins(out);
  const enable = () => out.delivery.enable(first, f.scope, approve(out.delivery.authorityChange(f.scope)));
  assert.throws(enable, /audience/u);
  const keys = ['entry'];
  const revisions = ['entry-case:1'];
  const review = out.archives.audienceChange(f.scope, keys, revisions);
  const approval = out.controls.request(first, review);
  assert.throws(() => out.controls.approve(first, approval, review));
  out.controls.approve(second, approval, review);
  assert.throws(() => out.archives.reviewAudience(out.controls, first, f.scope, approval, keys, []));
  out.archives.reviewAudience(out.controls, first, f.scope, approval, keys, revisions);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(directory, 'masks.json'), 'utf8')), []);
  assert.ok(out.db.get("SELECT 1 FROM updates WHERE revision=2 AND masked_at IS NOT NULL"));
  assert.ok(out.db.get("SELECT 1 FROM reports WHERE id='window' AND status='closed'"));
  assert.equal(out.consent.status(afterCheckpoint), undefined);
  assert.equal(out.db.get("SELECT 1 FROM subscriptions WHERE management_digest IS NOT NULL OR withdrawal_digest IS NOT NULL OR address_digest NOT LIKE 'retired:%'"), undefined);
  assert.equal(JSON.parse(fs.readFileSync(path.join(directory, 'numeric-gate.json'), 'utf8')).approved, false);
  assert.throws(() => out.snapshots.read(f.binding, 'en'), /fenced/u);
  out.projector.publish(f.scope);
  assert.equal(out.snapshots.read(f.binding, 'tr').status.notices[0]?.lang, 'en');
  assert.throws(enable, /uncertain/u);
  const abandon = out.delivery.abandonChange(f.scope, id);
  out.delivery.abandon(first, f.scope, id, approve(abandon));
  assert.throws(() => out.delivery.abandonChange(f.scope, id));
  assert.ok(out.stores.registry.get("SELECT 1 FROM audit_events WHERE action='delivery.abandon' AND target_id=?", [id]));
  assert.equal(out.db.get<{ reason: string }>('SELECT reason FROM delivery_intents')!.reason, 'abandoned-no-resend');
  assert.throws(enable, /suppression/u);
  out.consent.enroll(f.binding, 'new@example.test', choices, 'other-network');
  assert.equal(out.db.get('SELECT 1 FROM verification_challenges'), undefined);
  const unrelated = restored(t, f);
  unrelated.archives.capture(envId);
  assert.throws(() => unrelated.archives.reconcileSuppression(envId, out.stores), /suppression/u);
  f.archives.reconcileSuppression(envId, out.stores);
  enable();
  out.consent.enroll(f.binding, email, choices, 'test');
  assert.equal(out.db.get('SELECT 1 FROM verification_challenges'), undefined);
  out.consent.enroll(f.binding, 'new@example.test', choices, 'test');
  assert.ok(out.db.get('SELECT 1 FROM verification_challenges'));
  assert.equal(out.delivery.dispatch(envId), 0);
});

test('a corrupt archive cannot remove mail and a stale head cannot authorize retention', async (t) => {
  const f = fixture(t);
  f.verify();
  await notice(f);
  f.delivery.plan(envId);
  f.delivery.dispatch(envId);
  f.archives.capture(envId);
  const dir = path.join(f.config.archiveDir, envId);
  const file = path.join(dir, 'archive-1.enc');
  const bytes = fs.readFileSync(file);
  f.move(31 * DAY_MS);
  assert.throws(() => f.archives.retain(envId), /recent verified/u);
  f.archives.capture(envId, true);
  fs.writeFileSync(file, 'damaged');
  assert.throws(() => f.archives.retain(envId));
  assert.equal(f.copies().length, 1);
  assert.ok(f.db.get('SELECT 1 FROM delivery_intents'));
  fs.writeFileSync(file, bytes);
  assert.equal(f.archives.retain(envId).delivery, 1);
  assert.equal(f.copies().length, 0);
  for (let i = 0; i < 7; i++) { f.move(DAY_MS); f.archives.maintain(envId); }
  assert.equal(fs.readdirSync(dir).filter((file) => file.endsWith('.enc')).length, 7);
});

test('local mail quota counts unique verification and notice handoffs and preserves withdrawal', async (t) => {
  const f = fixture(t);
  const registry = f.stores.registry;
  registry.run(`INSERT INTO commercial_agreements (org_id,id,catalog,plan,kind,state,period)
    VALUES ('review','account',?,'launch','paid-fixture','active','2026-12')`, [PLAN_CATALOG]);
  registry.run(`WITH RECURSIVE usage(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM usage WHERE n<?)
    INSERT INTO mail_reservations SELECT 'existing-'||n,'review','2026-12' FROM usage`, [PLANS.launch.email - 1]);
  const management = f.verify();
  await notice(f);
  f.consent.enroll(f.binding, 'excess@example.test', choices, 'excess');
  assert.equal(f.copies().length, 0);
  assert.equal(f.delivery.plan(envId), 1);
  assert.equal(f.delivery.dispatch(envId), 0);
  assert.equal(f.db.get<{ reason: string }>('SELECT reason FROM delivery_intents')?.reason, 'monthly-mail-limit');
  assert.equal(f.consent.withdraw(management), true);
  f.move(31 * DAY_MS);
  f.consent.flushVerification(envId);
  assert.equal(f.copies().length, 0);
});

test('notice planning paginates over 100 recipients without duplicate intents', async (t) => {
  const f = fixture(t);
  for (let i = 0; i < 101; i++) f.verify(`recipient-${i}@example.test`);
  await notice(f);
  f.verify('late@example.test'); // same clock instant, after the publication transaction
  assert.equal(f.delivery.plan(envId), 100);
  assert.equal(f.delivery.plan(envId), 1);
  assert.equal(f.delivery.plan(envId), 0);
  assert.equal(f.db.get<{ n: number }>('SELECT COUNT(DISTINCT subscription_id) AS n FROM delivery_intents')?.n, 101);
});

test('temporary refusal observes jitter and vendor delay while ambiguous callbacks hold dispatch', async (t) => {
  const f = fixture(t, true);
  const token = f.verify();
  await notice(f);
  f.delivery.plan(envId);
  const send = (retryAfter?: number) => f.delivery.dispatch(envId, () => ({ state: 'temporary', retryAfter }));
  const due = () => f.db.get<{ due_at: number }>('SELECT due_at FROM delivery_intents')!.due_at;
  assert.equal(send(), 1);
  const wait = due() - f.config.clock();
  assert.ok(wait >= MINUTE_MS && wait <= MINUTE_MS * 1.2);
  f.move(wait);
  const later = f.config.clock() + 9 * MINUTE_MS;
  assert.equal(send(later), 1);
  assert.equal(due(), later);
  f.move(9 * MINUTE_MS);
  let sent: SinkMessage | undefined;
  assert.equal(f.delivery.dispatch(envId, (message) => {
    sent = message;
    f.consent.requestDeletion(token);
    f.mail.put(message);
    throw new Error('unknown response');
  }), 1);
  assert.ok(sent);
  assert.match(sent.text, /Primary status · entry-case · investigating · 2026-12-01/u);
  assert.match(sent.unsubscribeUrl!, /^https:\/\/status-service\.localhost\//u);
  assert.match(sent.pageUrl!, /^https:\/\/primary\.localhost\//u);
  assert.deepEqual(f.copies(), [{ kind: 'notice', id: sent.id, minimized: true }]);
  assert.equal(f.db.get<{ enabled: number }>('SELECT enabled FROM send_authority')?.enabled, 0);
  const { id } = sent;
  assert.equal(f.delivery.reconcile(envId, id), true);
  assert.throws(() => f.delivery.abandonChange(f.scope, id));
});

test('a quarantined early receipt reconciles on submission and three distinct soft bounces suppress follow-up', async (t) => {
  const f = fixture(t);
  f.verify();
  await notice(f);
  f.delivery.plan(envId);
  f.delivery.dispatch(envId, (message) => {
    const delivered = event(message.id, 'early-receipt', 'delivered');
    assert.equal(feedback(f, delivered), 'quarantined');
    return { state: 'submitted', receipt: delivered.receipt };
  });
  const row = f.db.get<{ state: string; id: string }>('SELECT id,state FROM delivery_intents')!;
  assert.equal(row.state, 'delivered');
  const twice = event(row.id, 'bounce-two', 'soft-bounce');
  feedback(f, event(row.id, 'bounce-one', 'soft-bounce'));
  feedback(f, twice);
  assert.equal(feedback(f, twice), 'duplicate');
  assert.equal(f.db.get<{ state: string }>('SELECT state FROM delivery_intents')?.state, 'delivered');
  feedback(f, event(row.id, 'bounce-three', 'soft-bounce'));
  assert.equal(f.db.get<{ state: string }>('SELECT state FROM delivery_intents')?.state, 'suppressed');
});

test('provider delays beyond expiry stop retries and an expired lease cannot start a duplicate send', async (t) => {
  const f = fixture(t);
  f.verify();
  f.verify('second@example.test');
  await notice(f);
  assert.equal(f.delivery.plan(envId), 2);
  assert.equal(f.delivery.dispatch(envId, () => ({ state: 'temporary', retryAfter: f.config.clock() + 3 * HOUR_MS }), 1), 1);
  assert.ok(f.db.get("SELECT 1 FROM delivery_intents WHERE state='expired' AND attempts=1"));
  f.db.run("UPDATE delivery_intents SET state='dispatching',lease_until=? WHERE state='pending'", [f.config.clock()]);
  assert.equal(f.delivery.dispatch(envId, () => assert.fail('expired lease resent')), 0);
  assert.ok(f.db.get("SELECT 1 FROM delivery_intents WHERE state='uncertain' AND reason='lease-expired'"));
  assert.ok(f.db.get("SELECT 1 FROM send_authority WHERE enabled=0 AND hold_reason='uncertain-handoff'"));
});

test('verification backlog yields to later requests and sink failures leave retryable encrypted payloads', (t) => {
  const f = fixture(t);
  const put = f.mail.put.bind(f.mail);
  f.mail.put = () => { throw new Error('local mail unavailable'); };
  try {
    for (let i = 0; i < 20; i++) {
      f.consent.enroll(f.binding, `blocked-${i}@example.test`, choices, `network-${i}`);
    }
  } finally { f.mail.put = put; }
  f.mail.put = (message) => {
    if (message.to.startsWith('blocked-')) throw new Error('still unavailable');
    return put(message);
  };
  try {
    f.move(1);
    f.consent.enroll(f.binding, email, choices, 'fresh');
    assert.equal(f.copies()[0]?.to, email);
    assert.equal(f.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM verification_challenges WHERE outbox_cipher IS NOT NULL')!.n, 20);
  } finally { f.mail.put = put; }
  f.consent.flushVerification(envId);
  assert.equal(f.copies().length, 21);
});

test('an active notice remains eligible after 300 newer historical updates', async (t) => {
  const f = fixture(t);
  f.verify();
  await notice(f);
  f.db.exec(`UPDATE updates SET released_at=NULL;
    INSERT INTO reports (id,env_id,page_id,key,kind,status,created_at,updated_at)
      SELECT 'old',env_id,page_id,'old','incident','closed',created_at,updated_at FROM reports;
    WITH RECURSIVE seq(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM seq WHERE n<300)
    INSERT INTO updates (id,env_id,page_id,report_id,revision,logical_event_id,command_id,action,stage,keys_json,lang,text,notify,reason,author_id,created_at)
      SELECT 'old-'||n,env_id,page_id,'old',n,'old-'||n,'old-'||n,'publish','resolved','["entry"]','en','Resolved.',0,'resolved','test',created_at
      FROM reports JOIN seq WHERE id='old'`);
  f.projector.publish(f.scope);
  const view = f.snapshots.read(f.binding, 'en');
  assert.equal(view.history.updates.length, 300);
  assert.equal(view.history.updates.some(item => item.key === 'entry-case'), false);
  assert.equal(view.status.notices[0]?.key, 'entry-case');
  assert.equal(f.delivery.plan(envId), 1);
  assert.equal(f.delivery.dispatch(envId), 1);
  assert.match(f.copies().find(m => m.kind === 'notice')!.text, /Entry is delayed/u);
});

test('post-checkpoint links cannot control a new enrollment on a restored page', async (t) => {
  const f = fixture(t);
  const first = f.verify();
  f.archives.capture(envId);
  f.consent.withdraw(first);
  const later = f.verify();
  const withdrawal = f.consent.withdrawalProof(later)!;
  const out = restored(t, f);
  f.archives.restore(envId, out.stores, f.config.clock());
  out.stores.registry.run(`INSERT INTO host_bindings (id,env_id,page_id,hostname,generation,state,public_key,fallback_url,created_at)
    VALUES (?,?,?,?,1,'active',?,?,?)`, [f.binding.id, envId, f.scope.pageId, f.binding.hostname,
    f.binding.publicKey, f.binding.fallbackUrl, start]);
  const { first: owner, approve } = await admins(out);
  const change = out.archives.audienceChange(f.scope, ['entry'], []);
  out.archives.reviewAudience(out.controls, owner, f.scope, approve(change), ['entry'], []);
  out.projector.publish(f.scope);
  f.archives.reconcileSuppression(envId, out.stores);
  out.consent.enroll(f.binding, email, choices, 'new-network');
  const [file] = fs.readdirSync(out.config.mailDir);
  const copy = JSON.parse(fs.readFileSync(path.join(out.config.mailDir, file!), 'utf8')) as SinkMessage;
  const token = out.consent.confirm(new URL(copy.verificationUrl!).searchParams.get('proof')!)!.management;
  assert.notEqual(token, later);
  assert.equal(out.consent.status(later), undefined);
  assert.equal(out.consent.withdraw(withdrawal), false);
  assert.ok(out.consent.status(token));
});

test('expired handoffs cannot finalize or release their reservation even without a competing scheduler', async (t) => {
  const f = fixture(t);
  f.stores.registry.run(`INSERT INTO commercial_agreements (org_id,id,catalog,plan,kind,state,period)
    VALUES ('review','account',?,'launch','paid-fixture','active','2026-12')`, [PLAN_CATALOG]);
  f.verify();
  await notice(f);
  f.delivery.plan(envId);
  let id = '';
  f.delivery.dispatch(envId, (message) => {
    id = message.id;
    f.move(30_000);
    return { state: 'temporary' };
  });
  assert.ok(f.db.get("SELECT 1 FROM delivery_intents WHERE id=? AND state='uncertain' AND reason='lease-expired'", [id]));
  assert.ok(f.stores.registry.get('SELECT 1 FROM mail_reservations WHERE message_id=?', [id]));
  assert.ok(f.db.get('SELECT 1 FROM send_authority WHERE enabled=0'));
});

test('a deferred quota failure cannot expose a lease or trigger the handoff', async (t) => {
  const f = fixture(t);
  const registry = f.stores.registry;
  registry.run(`INSERT INTO commercial_agreements (org_id,id,catalog,plan,kind,state,period)
    VALUES ('review','account',?,'launch','paid-fixture','active','2026-12')`, [PLAN_CATALOG]);
  f.verify();
  await notice(f);
  f.delivery.plan(envId);
  registry.exec(`CREATE TABLE required_claim(id INTEGER PRIMARY KEY);
    CREATE TABLE pending_claim(id INTEGER REFERENCES required_claim(id) DEFERRABLE INITIALLY DEFERRED);
    CREATE TRIGGER fail_claim AFTER INSERT ON mail_reservations BEGIN INSERT INTO pending_claim VALUES(1); END`);
  let calls = 0;
  assert.equal(f.delivery.dispatch(envId, () => { calls++; return {state:'rejected'}; }),0);
  assert.equal(calls,0);
  assert.ok(f.db.get("SELECT 1 FROM delivery_intents WHERE state='pending' AND attempts=0"));
  assert.equal(registry.get("SELECT 1 FROM mail_reservations WHERE message_id LIKE 'notice-%'"), undefined);
});

test('a failed lease commit followed by withdrawal releases only the unsent reservation',async(t)=>{
  const f=fixture(t);
  const registry=f.stores.registry;
  registry.run(`INSERT INTO commercial_agreements (org_id,id,catalog,plan,kind,state,period)
    VALUES ('review','account',?,'launch','paid-fixture','active','2026-12')`, [PLAN_CATALOG]);
  const link=f.verify();
  await notice(f);
  f.delivery.plan(envId);
  f.db.exec(`CREATE TABLE required_lease(id INTEGER PRIMARY KEY);
    CREATE TABLE pending_lease(id INTEGER REFERENCES required_lease(id) DEFERRABLE INITIALLY DEFERRED);
    CREATE TRIGGER fail_lease AFTER UPDATE OF state ON delivery_intents WHEN NEW.state='dispatching'
      BEGIN INSERT INTO pending_lease VALUES(1); END`);
  let calls=0;
  assert.equal(f.delivery.dispatch(envId,()=>{calls++;return {state:'uncertain'};}),0);
  assert.equal(calls,0);
  assert.ok(f.db.get("SELECT 1 FROM delivery_intents WHERE state='pending' AND attempts=0"));
  assert.ok(f.consent.withdraw(link));
  f.delivery.expireHandoffs(envId);
  assert.equal(registry.get('SELECT 1 FROM pending_mail_leases'),undefined);
  assert.equal(registry.get("SELECT 1 FROM mail_reservations WHERE message_id LIKE 'notice-%'"),undefined);
  assert.ok(registry.get("SELECT 1 FROM mail_reservations WHERE message_id LIKE 'verify-%'"));
});
test('a refused intent keeps a retryable reservation release until the registry commit succeeds', async (t) => {
  const f = fixture(t);
  const registry = f.stores.registry;
  registry.run(`INSERT INTO commercial_agreements (org_id,id,catalog,plan,kind,state,period)
    VALUES ('review','account',?,'launch','paid-fixture','active','2026-12')`, [PLAN_CATALOG]);
  f.verify();
  await notice(f);
  f.delivery.plan(envId);
  registry.exec("CREATE TEMP TRIGGER hold_release BEFORE DELETE ON mail_reservations BEGIN SELECT RAISE(ABORT,'interrupted'); END");
  assert.throws(() => f.delivery.dispatch(envId, () => ({ state: 'rejected' })), /interrupted/u);
  registry.exec('DROP TRIGGER hold_release');
  assert.ok(f.db.get("SELECT 1 FROM delivery_intents WHERE state='rejected' AND reason='release-refusal'"));
  assert.ok(registry.get("SELECT 1 FROM mail_reservations WHERE message_id LIKE 'notice-%'"));
  assert.equal(f.delivery.dispatch(envId), 0);
  assert.equal(registry.get("SELECT 1 FROM mail_reservations WHERE message_id LIKE 'notice-%'"), undefined);
  assert.ok(registry.get("SELECT 1 FROM mail_reservations WHERE message_id LIKE 'verify-%'"));
});

test('case variants share a challenge limit, one enrollment and one suppression identity', (t) => {
  const f = fixture(t);
  const first = f.verify();
  const next = f.verify(email.toLowerCase());
  assert.equal(f.consent.status(first), undefined);
  assert.ok(f.consent.status(next));
  assert.equal(f.db.all('SELECT id FROM subscriptions').length, 1);
  f.consent.enroll(f.binding, email.toUpperCase(), choices, 'new-network');
  const challenge = f.db.get<{ id: string }>('SELECT id FROM verification_challenges')!;
  f.consent.enroll(f.binding, email.toLowerCase(), choices, 'another-network');
  assert.equal(f.db.get<{ id: string }>('SELECT id FROM verification_challenges')!.id, challenge.id);
  assert.equal(f.suppression.digest(email), f.suppression.digest(email.toUpperCase()));
});

test('scheduled retention scrubs revoked identities before expiring the minimized proof', (t) => {
  const f = fixture(t);
  const first = f.verify();
  assert.ok(f.consent.withdraw(first));
  f.archives.maintain(envId);
  assert.ok(f.db.get('SELECT 1 FROM subscriptions WHERE purge_at>revoked_at AND contact_cipher IS NULL'));
  assert.ok(f.consent.requestDeletion(first));
  f.archives.maintain(envId);
  assert.ok(f.db.get(`SELECT 1 FROM subscriptions WHERE address_digest='retired:'||id AND management_digest IS NULL
    AND withdrawal_digest IS NULL AND purge_at IS NULL`));
  assert.ok(f.db.get('SELECT 1 FROM consent_generations'));
  const later = f.verify();
  f.move(91 * DAY_MS);
  f.archives.maintain(envId);
  assert.equal(f.db.all('SELECT 1 FROM subscriptions').length, 1);
  assert.equal(f.stores.registry.get('SELECT 1 FROM consent_removals WHERE env_id=?', [envId]), undefined);
  assert.ok(f.consent.status(later));
});

test('projection retries create a throttled, page-scoped audit event without exposing the underlying error', (t) => {
  const f = fixture(t);
  requestProjection(f.stores, f.scope, 'fixture');
  const publish = f.projector.publish.bind(f.projector);
  f.projector.publish = () => { throw new Error('private detail'); };
  const events = () => f.stores.registry.all<{ detail_json: string }>(
    "SELECT detail_json FROM audit_events WHERE action='projection.publication-failed' AND page_id=?", [f.scope.pageId]);
  f.flushProjections();
  f.flushProjections();
  assert.equal(events().length, 1);
  assert.equal(events()[0]!.detail_json, '{}');
  assert.ok(f.db.get("SELECT 1 FROM projection_requests WHERE status='pending' AND attempts=2"));
  f.move(MINUTE_MS);
  f.flushProjections();
  assert.equal(events().length, 2);
  f.projector.publish = publish;
  f.flushProjections();
  assert.equal(f.db.get("SELECT 1 FROM projection_requests WHERE status='pending'"), undefined);
});

test('a callback from a displaced attempt cannot finish another handoff or release its quota', async (t) => {
  const f = fixture(t);
  f.stores.registry.run(`INSERT INTO commercial_agreements (org_id,id,catalog,plan,kind,state,period)
    VALUES ('review','account',?,'launch','paid-fixture','active','2026-12')`, [PLAN_CATALOG]);
  f.verify();
  await notice(f);
  f.delivery.plan(envId);
  let id = '';
  f.delivery.dispatch(envId, (message) => {
    id = message.id;
    assert.ok(f.db.get("SELECT 1 FROM delivery_intents WHERE id=? AND attempts=1 AND state='dispatching'", [id]));
    assert.ok(f.stores.registry.get('SELECT 1 FROM mail_reservations WHERE message_id=?', [id]));
    f.db.run('UPDATE delivery_intents SET attempts=attempts+1 WHERE id=?', [id]);
    return { state: 'rejected' };
  });
  assert.ok(f.db.get("SELECT 1 FROM delivery_intents WHERE id=? AND attempts=2 AND state='dispatching'", [id]));
  assert.ok(f.stores.registry.get('SELECT 1 FROM mail_reservations WHERE message_id=?', [id]));
});
