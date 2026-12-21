import { enrollFixture } from '../scripts/enroll-fixture.ts';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { StoreManager } from '../src/db/stores.ts';
import { Archives } from '../src/services/archive.ts';
import { BulletinPublisher, BulletinReader } from '../src/services/bulletin.ts';
import { JOINT_CASES, localCandidate, rehearseOpening } from '../src/services/release.ts';
import { outsideReadback } from '../src/services/domains.ts';
import { encodePublicTransfer, MAX_PUBLIC_TRANSFER_BYTES, parsePublicTransfer } from '../src/services/public-transfer.ts';
import { createConfig } from '../src/config.ts';
import { DAY_MS, parseUtc } from '../src/domain/time.ts';
import { generateTotpSecret, totpCode } from '../src/lib/crypto.ts';
import { AppError } from '../src/lib/errors.ts';
import { createRuntime } from '../src/runtime.ts';
import { createPublicApp } from '../src/web/public.ts';
import { PublishedBindings, bindingIdentity } from '../src/services/bindings.ts';
import { addConsentRoutes } from '../src/web/consent.ts';
import { createIngestApp } from '../src/web/ingest.ts';
import { createStaffApp } from '../src/web/staff.ts';

function fixture(t: TestContext) {
  let now = parseUtc('2026-12-01T10:00:00Z');
  const dataDir = mkdtempSync(path.join(tmpdir(), 'uptimefinch-'));
  const config = createConfig({ dataDir, clock: () => now, secret: 'synthetic-tests-B7vXF9wY87' });
  const runtime = createRuntime(config);
  const pages = ['alpha', 'beta'].map((productId) => runtime.registry.seedPage({
    orgId: 'review', productId, envId: `${productId}-review`, productName: productId,
    environmentName: 'Review environment', key: 'status', titles: { en: `${productId} status`, tr: `${productId} durumu` },
    hostname: `${productId}.localhost`, fallbackUrl: `http://${productId}-bulletin.localhost:8787/`,
    items: [
      { key: 'entry', kind: 'measured', labels: { en: `${productId} entry`, tr: `${productId} giriş` } },
      { key: 'billing', kind: 'manual', labels: { en: 'Billing', tr: 'Ödemeler' } },
    ],
  }));
  const bindings = new PublishedBindings(config.publicBindingsDir, config.clock);
  const app = createPublicApp(config, bindings, runtime.consent);
  const staffApp = createStaffApp(runtime.stores, runtime.staff, runtime.editorial, runtime.controls, runtime.evaluator,
    runtime.numeric, runtime.delivery, runtime.domains, runtime.archives, runtime.retirement);
  t.after(() => {
    runtime.delivery.close();
    runtime.stores.close();
    rmSync(dataDir, { recursive: true, force: true });
  });
  return {
    ...runtime, config, app, staffApp, bindings,
    alpha: pages[0]!, beta: pages[1]!,
    move: (ms: number) => { now += ms; },
  };
}

type Fixture = ReturnType<typeof fixture>;

async function users(f: Fixture) {
  const accounts = await f.staff.bootstrap('review', [
    { email: 'one@example.test', displayName: 'Local One' },
    { email: 'two@example.test', displayName: 'Local Two' },
  ]);
  const [one, two] = accounts;
  assert.ok(one && two);
  const login = async (account: { email: string; password: string; totpSecret: string }) => {
    const challenge = await f.staff.beginLogin(account.email, account.password);
    return f.staff.finishLogin(challenge.challenge, challenge.csrf, totpCode(account.totpSecret, f.config.clock() - ('enrolled' in account ? 0 : 30_000)));
  };
  const [requester, reviewer] = await Promise.all([login(one), login(two)]);
  f.staff.reverify(requester.session, totpCode(one.totpSecret, f.config.clock()));
  f.staff.reverify(reviewer.session, totpCode(two.totpSecret, f.config.clock()));
  const publisher = await enrollFixture(f.staff, await f.staff.invite(requester.session, 'review', 'publisher@example.test', 'Local Publisher'));
  return { requester, reviewer, publisher, login, admins: [one, two] as const };
}

async function authorizePublisher(f: Fixture) {
  const people = await users(f);
  const ends = f.config.clock() + 60 * 60_000;
  const change = f.controls.roleGrantChange(people.publisher.id, 'communications_owner', f.alpha, ends);
  const id = f.controls.request(people.requester.session, change);
  f.controls.approve(people.reviewer.session, id, change);
  const grant = f.controls.grant(people.requester.session, id, people.publisher.id, 'communications_owner', f.alpha, ends);
  return { ...people, grant, publisherLogin: await people.login(people.publisher) };
}

test('independent cold reads bind duplicate aliases and stale no-script pages to the correct host', async (t) => {
  const f = fixture(t);
  for (const scope of [f.alpha, f.beta]) f.projector.publish(scope);
  const alpha = await f.app.request('http://alpha.localhost/v1/status');
  const beta = await f.app.request('http://beta.localhost/v1/status');
  assert.equal(alpha.status, 200);
  assert.equal(beta.status, 200);
  assert.equal((await alpha.json() as { components: { label: string }[] }).components[0]?.label, 'alpha entry');
  assert.equal((await beta.json() as { components: { label: string }[] }).components[0]?.label, 'beta entry');
  const tag = alpha.headers.get('etag')!;
  assert.equal((await f.app.request('http://alpha.localhost/v1/status', { headers: { 'if-none-match': tag } })).status, 304);
  assert.equal((await f.app.request('http://beta.localhost/v1/status', { headers: { 'if-none-match': tag } })).status, 200);
  assert.equal((await f.app.request('http://unknown.localhost/', { headers: { 'x-forwarded-host': 'alpha.localhost' } })).status, 404);
  const en = await f.app.request('http://alpha.localhost/');
  const tr = await f.app.request('http://alpha.localhost/?lang=tr');
  assert.match(await en.text(), /No automated coverage/);
  assert.match(await tr.text(), /<html lang="tr">/);
  f.move(180_000);
  const stale = await f.app.request('http://alpha.localhost/v1/status', { headers: { 'if-none-match': tag } });
  assert.equal(stale.status, 200);
  assert.equal(stale.headers.get('cache-control'), 'no-store');
  assert.equal((await stale.json() as { stale: boolean }).stale, true);
  const binding = f.bindings.find('alpha.localhost');
  assert.ok(binding);
  assert.throws(() => f.bindings.publish({ ...binding, generation: 2 }), /unowned/u);
  f.bindings.withdraw(binding.hostname);
  f.bindings.publish({ ...binding, generation: 2 });
  const missing = await f.app.request('http://alpha.localhost/');
  assert.equal(missing.status, 503);
  assert.match(await missing.text(), /alpha-bulletin\.localhost/);
  assert.equal((await f.app.request('http://beta.localhost/')).status, 200);
});

test('staff sign-in requires second factor, approved origin and a live scope', async (t) => {
  const f = fixture(t);
  const p = await users(f);
  assert.ok(p.requester.token);
  assert.throws(() => f.staff.requireGrant(p.requester.session, f.alpha, ['communications_owner']), AppError);
  const change = f.controls.roleGrantChange(p.publisher.id, 'communications_owner', f.alpha, f.config.clock() + 3_600_000);
  const id = f.controls.request(p.requester.session, change);
  assert.throws(() => f.controls.approve(p.requester.session, id, change), AppError);
  assert.throws(() => f.controls.approve(p.reviewer.session, id, { ...change, scope: f.beta }), AppError);
  f.controls.approve(p.reviewer.session, id, change);
  const grant = f.controls.grant(p.requester.session, id, p.publisher.id, 'communications_owner', f.alpha, Number(change.payload[1]));
  assert.throws(() => f.controls.grant(p.requester.session, id, p.publisher.id, 'communications_owner', f.alpha, Number(change.payload[1])), AppError);
  const login = await f.staff.beginLogin(p.publisher.email, p.publisher.password);
  const code = totpCode(p.publisher.totpSecret, f.config.clock());
  assert.throws(() => f.staff.finishLogin(login.challenge, 'unrelated', code), AppError);
  const session = f.staff.finishLogin(login.challenge, login.csrf, code);
  assert.throws(() => f.staff.finishLogin(login.challenge, login.csrf, code), AppError);
  assert.throws(() => f.staff.checkMutation(session.session, 'http://other.localhost', session.session.csrf), AppError);
  assert.throws(() => f.staff.requireGrant(session.session, f.beta, ['communications_owner']), AppError);
  f.controls.revokeGrant(p.requester.session, grant, p.publisher.id);
  assert.throws(() => f.staff.authenticate(session.token), AppError);
});

test('large public transfers remain downloadable with explicit bounded history and exact labels', (t) => {
  const f = fixture(t);
  f.projector.publish(f.alpha);
  const binding = f.bindings.find('alpha.localhost');
  assert.ok(binding);
  const view = f.snapshots.read(binding, 'en');
  view.status.components = Array.from({ length: 50 }, (_, index) => ({
    key: `comp-${String(index).padStart(2, '0')}-${'x'.repeat(56)}`, label: `Latency < ${index + 1}s`, state: 'unknown', last: null,
  }));
  const keys = view.status.components.map(({ key }) => key);
  view.history.updates = Array.from({ length: 100 }, (_, index) => ({ key: `fixture-update-${index}`, revision: 1, correctionOf: null,
    superseded: false, stage: 'scheduled', keys, text: '界'.repeat(1000), lang: 'en', published: '2026-12-01T10:00:00Z',
    begins: '2026-12-01T11:00:00Z', ends: '2026-12-01T12:00:00Z',
  }));
  const json = encodePublicTransfer(binding.hostname, view);
  assert.ok(Buffer.byteLength(json) <= MAX_PUBLIC_TRANSFER_BYTES);
  const result = parsePublicTransfer(json);
  assert.equal(result.availableRevisions, 100);
  assert.ok(result.updates.length > 0 && result.updates.length < result.availableRevisions);
  assert.equal(result.components[0]?.label, 'Latency < 1s');
  assert.deepEqual(result.updates[0], view.history.updates[0]);
});

test('recovery consumes two independent factors and limits the session until all factors rotate', async (t) => {
  const f = fixture(t);
  const p = await authorizePublisher(f);
  const codes = [p.requester, p.reviewer].map(({ session }) => ({ code: f.staff.claimCustody(session, p.publisher.id) }));
  assert.throws(() => f.staff.claimCustody(p.requester.session, p.publisher.id), AppError);
  assert.throws(() => f.staff.recover(p.publisher.email, [codes[0]!.code, codes[0]!.code]), AppError);
  const recovery = f.staff.recover(p.publisher.email, [codes[0]!.code, codes[1]!.code]);
  assert.throws(() => f.staff.recover(p.publisher.email, [codes[0]!.code, codes[1]!.code]), AppError);
  assert.throws(() => f.staff.authenticate(p.publisherLogin.token), AppError);
  await assert.rejects(f.staff.beginLogin(p.publisher.email, p.publisher.password), AppError);
  assert.throws(() => f.staff.requireGrant(recovery.session, f.alpha, ['communications_owner']), AppError);
  const secret = generateTotpSecret();
  const password = 'synthetic-rotation-pw';
  const replacements = await f.staff.rotateRecovery(recovery.session, password, secret, totpCode(secret, f.config.clock()));
  assert.equal(replacements, undefined);
  assert.equal(f.staff.pendingCustody(p.requester.session)[0]?.id, p.publisher.id);
  assert.equal(f.staff.pendingCustody(p.reviewer.session)[0]?.id, p.publisher.id);
  assert.throws(() => f.staff.authenticate(recovery.token), AppError);
  f.move(60_000);
  const recovered = await p.login({ email: p.publisher.email, password, totpSecret: secret });
  assert.equal(f.staff.requireGrant(recovered.session, f.alpha, ['communications_owner']).id, p.grant);
});

test('manual publication checks conflicts and keeps approved copy visible and private drafts out', async (t) => {
  const f = fixture(t);
  const p = await authorizePublisher(f);
  const session = p.publisherLogin.session;
  const body = {
    schema: '1.0', action: 'publish', stage: 'investigating', report: 'notice-one',
    keys: ['entry'], lang: 'en', text: 'Approved scope is under investigation.', notify: false,
    reason: 'uncertain-impact', next: '2026-12-01T10:30:00Z',
  };
  const request = { session, envId: f.alpha.envId, pageId: f.alpha.pageId, expected: 0, intent: 'intent-one', body };
  const original = f.editorial.submit(request);
  assert.deepEqual(f.editorial.submit(request), original);
  assert.throws(() => f.editorial.submit({ ...request, intent: 'intent-stale' }), (e) => e instanceof AppError && e.status === 412);
  assert.throws(() => f.editorial.submit({ ...request, pageId: f.beta.pageId }), (e) => e instanceof AppError && e.status === 403);
  f.editorial.submit({ ...request, intent: 'intent-draft', expected: 1, body: { ...body, action: 'draft', text: 'Private draft.' } });
  f.editorial.submit({ ...request, intent: 'intent-correction', expected: 2,
    body: { ...body, action: 'correct', text: 'Corrected approved wording.', sourceRevision: 1, reason: 'correction' } });
  f.projector.publish(f.alpha);
  f.move(180_000);
  const rendered = await f.app.request('http://alpha.localhost/?lang=tr');
  const html = await rendered.text();
  assert.match(html, /Corrected approved wording/);
  assert.match(html, /Çeviri bekleniyor/);
  assert.doesNotMatch(html, /Private draft|<script/u);
  assert.equal(f.stores.environment(f.alpha.envId).get<{ count: number }>('SELECT COUNT(*) AS count FROM updates')?.count, 3);
  assert.ok(f.stores.registry.get('SELECT id FROM audit_events WHERE outcome = ?', ['denied']));
  assert.equal(f.stores.environment(f.beta.envId).get<{ count: number }>('SELECT COUNT(*) AS count FROM updates')?.count, 0);
});

test('staff browser journey uses a host-only cookie and guarded update requests', async (t) => {
  const f = fixture(t);
  const { publisher } = await authorizePublisher(f);
  f.move(30_000);
  const origin = f.config.staffOrigin;
  const headers = { origin, 'content-type': 'application/x-www-form-urlencoded' };
  const failure = await f.staffApp.request(`${origin}/staff/login`, {
    method: 'POST', headers, body: new URLSearchParams({ email: publisher.email, password: 'incorrect-fixture-password' }),
  });
  assert.equal(failure.status, 401);
  assert.equal(failure.headers.has('set-cookie'), false);
  const retry = await failure.text();
  assert.match(retry, /id="auth-error" tabindex="-1" autofocus>Check your staff email and password/u);
  assert.match(retry, /name="email"[^>]+value="[^"]+@example\.test"/u);
  assert.doesNotMatch(retry, /incorrect-fixture-password/u);
  const login = await f.staffApp.request(`${origin}/staff/login`, {
    method: 'POST', headers, body: new URLSearchParams({ email: publisher.email, password: publisher.password }),
  });
  assert.equal(login.status, 303);
  const challenge = login.headers.get('set-cookie')!.split(';')[0]!;
  const verify = await f.staffApp.request(`${origin}/staff/verify`, { headers: { cookie: challenge } });
  const csrf = /name="csrf" value="([^"]+)"/u.exec(await verify.text())?.[1];
  assert.ok(csrf);
  const finished = await f.staffApp.request(`${origin}/staff/verify`, {
    method: 'POST', headers: { ...headers, cookie: challenge },
    body: new URLSearchParams({ csrf, code: totpCode(publisher.totpSecret, f.config.clock()) }),
  });
  assert.equal(finished.status, 303);
  const auth = finished.headers.getSetCookie().find((cookie) => cookie.startsWith('uptimefinch-local='))!;
  assert.match(auth, /HttpOnly/iu);
  assert.match(auth, /SameSite=Strict/iu);
  assert.doesNotMatch(auth, /Domain=/iu);
  const cookie = auth.split(';')[0]!;
  const dashboard = await f.staffApp.request(`${origin}/staff`, { headers: { cookie } });
  const pages = await dashboard.text();
  assert.match(pages, /alpha status/u);
  assert.doesNotMatch(pages, /beta status/u);
  const workspace = `${origin}/staff/pages/${f.alpha.envId}/${f.alpha.pageId}`;
  const work = await (await f.staffApp.request(workspace, { headers: { cookie } })).text();
  const workspaceCsrf = /name="csrf" value="([^"]+)"/u.exec(work)?.[1];
  assert.ok(workspaceCsrf);
  assert.match(work, /href="#prepare-update"/u);
  assert.doesNotMatch(work, /href="#operations"/u);
  const command = { schema: '1.0', action: 'publish', report: 'fixture-review', stage: 'investigating', keys: ['entry'],
    lang: 'en', text: 'Copy retained after preview.', notify: false, reason: 'uncertain-impact', next: '2026-12-01T10:30:00Z' };
  const edited = await f.staffApp.request(`${workspace}/submit`, { method: 'POST', headers: { ...headers, cookie },
    body: new URLSearchParams({ csrf: workspaceCsrf, decision: 'edit', body: JSON.stringify(command) }) });
  assert.equal(edited.status, 200);
  assert.match(await edited.text(), /textarea[^>]*>Copy retained after preview\./u);
  assert.equal(f.stores.environment(f.alpha.envId).get<{ n: number }>('SELECT COUNT(*) AS n FROM updates')?.n, 0);
  const saved = await f.staffApp.request(`${workspace}/submit`, { method: 'POST', headers: { ...headers, cookie },
    body: new URLSearchParams({ csrf: workspaceCsrf, decision: 'commit', version: '0', intent: 'draft-maintenance',
      body: JSON.stringify({ ...command, action: 'draft', report: 'draft-maintenance', stage: 'scheduled', next: null,
        reason: 'maintenance', impact: 'degraded', until: '2026-12-01T10:30:00Z', begins: '2026-12-01T11:00:00Z', ends: '2026-12-01T12:00:00Z' }) }) });
  assert.equal(saved.status, 303);
  const confirmation = await f.staffApp.request(new URL(saved.headers.get('location')!, origin).toString(), { headers: { cookie } });
  assert.match(await confirmation.text(), /role="status">\s*<strong>Private draft saved<\/strong>/u);
  const loaded = await f.staffApp.request(`${workspace}?report=draft-maintenance&draft=1`, { headers: { cookie } });
  const loadedHtml = await loaded.text();
  assert.match(loadedHtml, /<details class="form-extras" open>/u);
  assert.match(loadedHtml, /value="degraded" selected/u);
  assert.match(loadedHtml, /name="until" value="2026-12-01T10:30:00Z"/u);
  assert.match(loadedHtml, /name="begins" value="2026-12-01T11:00:00Z"/u);
  assert.match(loadedHtml, /name="ends" value="2026-12-01T12:00:00Z"/u);
  const refused = await f.staffApp.request(`${origin}/v1/pages/${f.alpha.pageId}/updates?env=${f.alpha.envId}`, {
    method: 'POST', headers: { ...headers, cookie, 'content-type': 'application/json' }, body: '{}',
  });
  assert.equal(refused.status, 403);
});

test('manual-only report resolves after scoped independent verification', async (t) => {
  const f = fixture(t);
  const people = await authorizePublisher(f);
  const responder = await enrollFixture(f.staff, await f.staff.invite(people.requester.session, 'review', 'responder@example.test', 'Local Responder'));
  const ends = f.config.clock() + 3_600_000;
  const change = f.controls.roleGrantChange(responder.id, 'responder', f.alpha, ends);
  const id = f.controls.request(people.requester.session, change);
  f.controls.approve(people.reviewer.session, id, change);
  f.controls.grant(people.requester.session, id, responder.id, 'responder', f.alpha, ends);
  const duty = await people.login(responder);
  const next = '2026-12-01T10:30:00Z';
  const body = {
    schema: '1.0', action: 'publish', report: 'manual-report', lang: 'en', text: 'Billing access is affected.',
    stage: 'investigating', keys: ['billing'], reason: 'confirmed-impact', notify: false, next,
  };
  const base = { session: people.publisherLogin.session, envId: f.alpha.envId, pageId: f.alpha.pageId };
  f.editorial.submit({ ...base, body, expected: 0, intent: 'manual-open' });
  f.editorial.submit({ ...base, body: { ...body, stage: 'monitoring', reason: 'progress' }, expected: 1, intent: 'manual-monitor' });
  const resolution = { ...base, body: { ...body, stage: 'resolved', reason: 'recovery', next: null }, expected: 2, intent: 'manual-resolve' };
  assert.throws(() => f.editorial.submit(resolution), (error) => error instanceof AppError && error.status === 409);
  f.editorial.verifyRecovery(duty.session, f.alpha, body.report, 'check-billing-entry');
  assert.equal(f.editorial.submit(resolution).editorialVersion, 3);
  assert.throws(() => f.editorial.submit({
    ...base, body: { ...body, keys: ['entry'] }, expected: 3, intent: 'manual-reopen-other',
  }), (error) => error instanceof AppError && error.status === 409);
});

test('one atomic page revision reaches both approved aliases and scopes the HTML validator', async (t) => {
  const f = fixture(t);
  f.stores.registry.run(`INSERT INTO host_bindings (id,env_id,page_id,hostname,generation,state,public_key,fallback_url,created_at)
    VALUES ('binding-alpha-alias', ?, ?, 'alias.localhost', 1, 'active', 'status', 'http://alpha-bulletin.localhost:8787/', '2026-12-01T10:00:00Z')`,
  [f.alpha.envId, f.alpha.pageId]);
  f.projector.publish(f.alpha);
  const previous = await f.app.request('http://alpha.localhost/');
  const tag = previous.headers.get('etag')!;
  const revision = f.projector.publish(f.alpha);
  const updated = await f.app.request('http://alpha.localhost/', { headers: { 'if-none-match': tag } });
  assert.equal(updated.status, 200);
  assert.notEqual(updated.headers.get('etag'), tag);
  for (const hostname of ['alpha.localhost', 'alias.localhost']) {
    const response = await f.app.request(`http://${hostname}/v1/status`);
    assert.equal((await response.json() as { revision: number }).revision, revision);
  }
  const alias = f.bindings.find('alias.localhost');
  assert.ok(alias);
  f.bindings.publish(alias, '2026-12-01T10:00:01Z');
  const expiring = await f.app.request('http://alias.localhost/');
  assert.equal(expiring.headers.get('cache-control'), 'public, max-age=1, must-revalidate');
  const directory = path.join(f.config.snapshotDir, f.alpha.envId, f.alpha.pageId);
  const file = readdirSync(directory).find((name) => name.startsWith(`revision-${revision}-`));
  assert.ok(file);
  rmSync(path.join(directory, file));
  assert.equal((await f.app.request('http://alpha.localhost/')).status, 503);
  f.projector.publish(f.alpha);
  f.bindings.withdraw('alpha.localhost');
  assert.equal((await f.app.request('http://alpha.localhost/')).status, 404);
  assert.equal((await f.app.request('http://alias.localhost/')).status, 200);
});

async function observationFixture(t: TestContext) {
  const f = fixture(t);
  const db = f.stores.environment(f.alpha.envId);
  const componentId = db.get<{ id: string }>('SELECT id FROM components WHERE key = ?', ['entry'])!.id;
  const slot = f.config.clock() + 60_000;
  const registration = { componentId, series: 'entry', kind: 'probe' as const, map: 'map-one',
    release: 'release-one', targetRevision: 'target-one', activeFrom: slot };
  for (const [region, producer] of [['a', 'west'], ['b', 'east']] as const) {
    f.intake.register(f.alpha, { ...registration, region, producer });
  }
  const identities = await Promise.all(['west', 'east'].map(async (producer) => {
    const id = f.intake.credential(f.alpha, { producer, series: ['entry'], kind: 'runner', origin: f.config.serviceHost });
    return { producer, id, token: await f.intake.token(id) };
  }));
  const ingest = createIngestApp(f.config, f.intake);
  const [west, east] = identities;
  assert.ok(west && east);
  function probe(region: 'a' | 'b', result: string, overrides: Record<string, unknown> = {}) {
    const producer = region === 'a' ? west!.producer : east!.producer;
    return {
      schema: '1.0', id: `${producer}-one`, producer, series: 'entry', map: 'map-one', release: 'release-one',
      start: '2026-12-01T10:01:00Z', observed: '2026-12-01T10:01:04Z', revision: 1, kind: 'probe',
      region, durationMs: 200, result, ...overrides,
    };
  }
  function submit(identity: NonNullable<typeof west>, event: Record<string, unknown>) {
    return ingest.request(`http://${f.config.serviceHost}/v1/observations`, {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${identity.token}`,
        'idempotency-key': String(event.id) }, body: JSON.stringify(event),
    });
  }
  return { ...f, db, ingest, slot, probe, submit, west, east };
}

test('ingestion commits a durable receipt and refuses conflicting or revoked replays', async (t) => {
  const f = await observationFixture(t);
  f.move(65_000);
  const a = f.probe('a', 'pass');
  const result = await f.submit(f.west, a);
  assert.equal(result.status, 202);
  assert.deepEqual(await result.json(), { id: 'west-one', state: 'stored' });
  assert.equal((await f.submit(f.west, a)).status, 200);
  assert.equal((await f.submit(f.west, { ...a, result: 'timeout' })).status, 409);
  assert.equal((await f.submit(f.west, { ...a, id: 'different' })).status, 409);
  assert.equal((await f.submit(f.east, { ...a, producer: 'east', id: 'wrong-region' })).status, 403);
  assert.equal((await f.submit(f.east, f.probe('b', 'pass', { map: 'old-map' }))).status, 422);
  assert.equal((await f.submit(f.east, f.probe('b', 'pass', { revision: 2, replaces: 'missing' }))).status, 409);
  assert.equal(f.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM observation_receipts')!.n, 1);
  f.intake.revoke(f.west.id);
  assert.equal((await f.submit(f.west, a)).status, 401);
  f.move(15 * 60_000);
  assert.equal((await f.submit(f.east, f.probe('b', 'pass'))).status, 401);
});

test('regional failure projects once, and a late correction changes only revised history', async (t) => {
  const f = await observationFixture(t);
  f.move(65_000);
  assert.equal((await f.submit(f.west, f.probe('a', 'timeout'))).status, 202);
  assert.equal((await f.submit(f.east, f.probe('b', 'pass'))).status, 202);
  f.move(115_001);
  assert.equal(f.evaluator.run(f.alpha.envId).finalized, 1);
  f.projector.publish(f.alpha);
  const reading = await f.app.request('http://alpha.localhost/');
  const html = await reading.text();
  assert.match(html, /Region A · Unavailable/u);
  assert.match(html, /Region B · Operational/u);
  assert.match(html, /Partial disruption/u);
  assert.match(html, /<a class="service-history" href="\/components\/entry\?lang=en#daily-history">/u);
  const bars = /<div class="day-strip" aria-hidden="true">([^\n]+)<\/div>/u.exec(html)?.[1];
  assert.equal(bars?.match(/<span class=/gu)?.length, 90);
  assert.ok(bars?.startsWith('<span class="no-data">'));
  assert.ok(bars?.endsWith('<span class="impaired partial-day"></span>'));
  assert.doesNotMatch(html, /href="\/components\/billing\?lang=en#daily-history"/u);
  f.projector.publish(f.beta);
  const empty = await (await f.app.request('http://beta.localhost/')).text();
  assert.match(empty, /No daily measurement history yet/u);
  assert.doesNotMatch(empty, /class="day-strip"/u);
  const detail = await f.app.request('http://alpha.localhost/components/entry?lang=tr&zone=Europe%2FIstanbul');
  const detailHtml = await detail.text();
  assert.equal(detail.status, 200);
  assert.match(detailHtml, /Bölge A · Kullanılamıyor/u);
  assert.match(detailHtml, /UTC\+03:00/u);
  assert.match(detailHtml, /Son 90 gün · UTC/u);
  assert.match(detailHtml, /<time datetime="2026-11-30">[^<]+<\/time> ·\s*Ölçüm yok/u);
  assert.match(detailHtml, /href="\/subscribe\?lang=tr&amp;component=entry"/u);
  assert.match(detailHtml, /href="\/components\/entry\?lang=en&amp;zone=Europe%2FIstanbul&amp;page=1"/u);
  const scoped = await f.app.request('http://alpha.localhost/history?lang=tr&zone=Europe%2FIstanbul&component=entry&view=measurements');
  assert.equal(scoped.status, 200);
  const scopedHtml = await scoped.text();
  assert.match(scopedHtml, /<option value="entry" selected>/u);
  assert.match(scopedHtml, /name="view" value="measurements"/u);
  assert.match(scopedHtml, /href="\/history\?lang=en&amp;zone=Europe%2FIstanbul&amp;component=entry&amp;view=measurements&amp;page=1"/u);
  assert.match(scopedHtml, /id="measurements"/u);
  assert.doesNotMatch(scopedHtml, /id="timeline"/u);
  const isolated = await f.app.request('http://beta.localhost/history?component=entry&view=measurements');
  assert.equal(isolated.status, 200);
  const isolatedHtml = await isolated.text();
  assert.match(isolatedHtml, /No observation history/u);
  assert.doesNotMatch(isolatedHtml, /alpha entry/u);
  assert.equal((await f.app.request('http://beta.localhost/history?component=missing&view=measurements')).status, 404);
  assert.equal((await f.app.request('http://alpha.localhost/history?view=unsupported')).status, 404);
  const invalidZone = await f.app.request('http://alpha.localhost/history?lang=tr&zone=Nowhere');
  assert.equal(invalidZone.status, 422);
  assert.match(await invalidZone.text(), /aria-invalid="true" aria-describedby="zone-error"/u);
  assert.equal(f.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM cases WHERE symptom = ?', ['impact'])!.n, 1);
  assert.equal((await f.submit(f.west, f.probe('a', 'pass', { id: 'west-two', revision: 2, replaces: 'west-one' }))).status, 202);
  assert.equal(f.evaluator.run(f.alpha.envId).revised, 1);
  const states = f.db.all<{ edition: string; state: string }>('SELECT edition,state FROM minute_history WHERE slot = ? ORDER BY edition', [f.slot])
    .map(({ edition, state }) => [edition, state]);
  assert.deepEqual(states, [['observed', 'degraded'], ['revised', 'operational']]);
  f.projector.publish(f.alpha);
  const revised = await (await f.app.request('http://alpha.localhost/')).text();
  assert.match(revised, /<span class="up partial-day"><\/span><\/div>/u);
  assert.match(revised, /Partial disruption/u);
  assert.equal(f.evaluator.run(f.alpha.envId).finalized, 0);
  assert.equal(f.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM staff_alerts WHERE kind = ?', ['opened'])!.n, 1);
});

test('empty later slots break recovery and produce private coverage instead of public text', async (t) => {
  const f = await observationFixture(t);
  f.move(65_000);
  assert.equal((await f.submit(f.west, f.probe('a', 'timeout'))).status, 202);
  assert.equal((await f.submit(f.east, f.probe('b', 'timeout'))).status, 202);
  f.move(235_001);
  const result = f.evaluator.run(f.alpha.envId);
  assert.equal(result.finalized, 3);
  f.projector.publish(f.alpha);
  const status = await (await f.app.request('http://alpha.localhost/v1/status')).json() as { state: string; notices: unknown[] };
  assert.equal(status.state, 'unknown');
  assert.deepEqual(status.notices, []);
  const cases = f.db.all<{ symptom: string }>('SELECT symptom FROM cases ORDER BY symptom').map((item) => item.symptom);
  assert.deepEqual(cases, ['coverage', 'impact', 'lag', 'runner']);
});

test('registration preserves one target per voting set and rejects retroactive changes', async (t) => {
  const f = await observationFixture(t);
  const component = f.db.get<{ id: string }>('SELECT id FROM components WHERE key = ?', ['entry'])!.id;
  f.db.run(`INSERT INTO components (id,env_id,key,name,kind,created_at)
    VALUES ('component-secondary',?,'secondary','Secondary','measured','2026-12-01T10:00:00Z')`, [f.alpha.envId]);
  const alternate = { componentId: component, series: 'entry', region: 'a' as const, kind: 'probe' as const,
    map: 'map-two', release: 'release-two', producer: 'west', targetRevision: 'target-two', activeFrom: f.slot + 60_000 };
  assert.throws(() => f.intake.register(f.alpha, { ...alternate, componentId: 'component-secondary' }), AppError);
  assert.throws(() => f.intake.register(f.alpha, alternate), AppError);
  f.intake.registerSet(f.alpha, [alternate, { ...alternate, region: 'b', producer: 'east' }]);
  f.move(65_000);
  assert.equal((await f.submit(f.west, f.probe('a', 'pass'))).status, 202);
  assert.throws(() => f.intake.register(f.alpha, { ...alternate, activeFrom: f.slot }), AppError);
});

test('evaluation failure leaves approved editorial projection available independently', async (t) => {
  const f = await observationFixture(t);
  const staff = await authorizePublisher(f);
  f.editorial.submit({
    session: staff.publisherLogin.session, envId: f.alpha.envId, pageId: f.alpha.pageId, expected: 0, intent: 'failure-editorial',
    body: { schema: '1.0', action: 'publish', report: 'confirmed-case', stage: 'investigating', keys: ['billing'],
      lang: 'en', text: 'Billing updates are delayed.', next: '2026-12-01T10:30:00Z', reason: 'uncertain-impact', notify: false },
  });
  f.db.exec("CREATE TRIGGER synthetic_history_failure BEFORE INSERT ON minute_history BEGIN SELECT RAISE(ABORT, 'fixture failure'); END;");
  f.move(180_001);
  f.flushProjections();
  const html = await (await f.app.request('http://alpha.localhost/')).text();
  assert.match(html, /Billing updates are delayed/u);
  assert.ok(f.stores.registry.get('SELECT id FROM audit_events WHERE action = ?', ['evaluation.environment-failed']));
});

test('malformed authenticated intake consumes rolling quota without unbounded throttled audit', async (t) => {
  const f = await observationFixture(t);
  for (let index = 0; index < 63; index += 1) {
    const response = await f.ingest.request(`http://${f.config.serviceHost}/v1/observations`, {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${f.west.token}`,
        'idempotency-key': 'fixture-invalid' }, body: '{"schema":',
    });
    assert.equal(response.status, index < 60 ? 400 : 429);
  }
  assert.equal(f.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM intake_attempts')!.n, 60);
  assert.equal(f.stores.registry.get<{ n: number }>(`SELECT COUNT(*) AS n FROM audit_events
    WHERE action = 'intake.denied' AND json_extract(detail_json, '$.code') = 'throttled'`)!.n, 1);
});

test('synthetic consent rotates confirmation, isolates page proof and honors intentional withdrawal', async (t) => {
  const f = fixture(t);
  f.projector.publish(f.alpha);
  f.projector.publish(f.beta);
  const service = createIngestApp(f.config, f.intake);
  addConsentRoutes(service, f.config, f.consent);
  const origin = `http://alpha.localhost:${f.config.port}`;
  const form = new URLSearchParams({ email: 'Synthetic@Example.TEST', keys: 'entry', incidents: 'yes', lang: 'tr' });
  const submit = () => f.app.request(`${origin}/subscribe`, {
    method: 'POST', headers: { origin }, body: form,
  });
  const scopedForm = await f.app.request(`${origin}/subscribe?lang=tr&component=entry`);
  assert.equal(scopedForm.headers.get('cache-control'), 'no-store');
  assert.equal(scopedForm.headers.get('referrer-policy'), 'strict-origin');
  const scopedHtml = await scopedForm.text();
  assert.match(scopedHtml, /Sentetik e-posta adresi/u);
  assert.match(scopedHtml, /name="scope" value="selected"[^>]* checked/u);
  assert.match(scopedHtml, /name="keys" value="entry" checked/u);
  assert.doesNotMatch(scopedHtml, /name="keys" value="billing" checked/u);
  assert.match(scopedHtml, /href="\/subscribe\?lang=en&amp;component=entry"/u);
  const invalidScope = await (await f.app.request(`${origin}/subscribe?component=withdrawn-service`)).text();
  assert.match(invalidScope, /The requested service cannot be followed/u);
  assert.doesNotMatch(invalidScope, /withdrawn-service|name="keys" value="entry" checked/u);
  const emptySelection = await f.app.request(`${origin}/subscribe`, { method: 'POST', headers: { origin },
    body: new URLSearchParams({ email: 'Synthetic@Example.TEST', scope: 'selected', incidents: 'yes', lang: 'tr' }) });
  assert.equal(emptySelection.status, 422);
  const correction = await emptySelection.text();
  assert.match(correction, /en az bir hizmet seçin/u);
  assert.match(correction, /value="selected"[^>]* checked/u);
  assert.equal((await submit()).status, 202);
  const mailFiles = () => readdirSync(f.config.mailDir).map((name) => JSON.parse(readFileSync(path.join(f.config.mailDir, name), 'utf8')) as {
    to: string; verificationUrl: string;
  });
  const oldMail = mailFiles()[0]!;
  assert.equal((await submit()).status, 202);
  assert.equal((await f.app.request(`${origin}/subscribe`, { method: 'POST', headers: { origin: 'http://beta.localhost' }, body: form })).status, 403);
  assert.equal((await f.app.request(`${origin}/subscribe`, { method: 'POST', headers: { origin: 'null' }, body: form })).status, 403);
  const messages = [oldMail, ...mailFiles()];
  assert.equal(messages.length, 2);
  assert.equal(messages[0]?.to, 'Synthetic@example.test');
  const pending = f.stores.environment(f.alpha.envId).get<{ verification_digest: string }>(
    'SELECT verification_digest FROM verification_challenges')!;
  const proofs = messages.map((mail) => new URL(mail.verificationUrl).searchParams.get('proof')!);
  const [first, second] = proofs;
  assert.ok(first && second);
  const confirm = (proof: string) => service.request(`http://${f.config.serviceHost}:8787/consent/confirm`, {
    method: 'POST', headers: { origin: `http://${f.config.serviceHost}:8787` }, body: new URLSearchParams({ proof, lang: 'tr' }),
  });
  assert.doesNotMatch(pending.verification_digest, new RegExp(first.split('.').at(-1)!));
  const responses = [await confirm(first), await confirm(second)];
  assert.deepEqual(responses.map((response) => response.status).sort((left, right) => left - right), [200, 404]);
  const accepted = (await responses.find((response) => response.status === 200)?.text())!;
  const management = decodeURIComponent(/preferences\?proof=([^"]+)/u.exec(accepted)?.[1] ?? '');
  assert.match(accepted, /Abonelik doğrulandı/u);
  assert.equal(f.consent.status(management)?.lang, 'tr');
  assert.equal(f.consent.status(management.replace(f.alpha.pageId, f.beta.pageId)), undefined);
  const serviceOrigin = `http://${f.config.serviceHost}:8787`;
  const expansion = await service.request(`${serviceOrigin}/consent/preferences`, { method: 'POST', headers: { origin: serviceOrigin },
    body: new URLSearchParams({ proof: management, scope: 'whole', incidents: 'yes', lang: 'tr' }) });
  assert.equal(expansion.status, 422);
  assert.match(await expansion.text(), /href="http:\/\/alpha\.localhost:8787\/subscribe\?lang=tr"/u);
  assert.equal(f.consent.status(management)?.pageWide, false);
  const oldWithdrawal = f.consent.withdrawalProof(management)!;
  const updated = f.consent.narrow(management, { pageWide: false, keys: ['entry'], incidents: true, maintenance: false, lang: 'en' })!;
  assert.equal(f.consent.status(updated)?.lang, 'en');
  const unsubscribeUrl = `http://${f.config.serviceHost}:8787/consent/unsubscribe?proof=${encodeURIComponent(oldWithdrawal)}`;
  assert.equal((await service.request(unsubscribeUrl)).status, 200);
  assert.equal(f.consent.status(updated)?.incidents, true);
  assert.equal((await service.request(unsubscribeUrl, { method: 'POST', body: new URLSearchParams({ 'List-Unsubscribe': 'One-Click' }) })).status, 204);
  assert.equal(f.consent.status(updated), undefined);
  assert.equal(f.stores.environment(f.alpha.envId).get<{ contact_cipher: string | null }>('SELECT contact_cipher FROM subscriptions')?.contact_cipher, null);
});

test('maintenance time boundaries and immutable history remain visible without a scheduler or script', async (t) => {
  const f = fixture(t);
  const people = await authorizePublisher(f);
  const body = {
    schema: '1.0', action: 'publish', report: 'planned-work', stage: 'scheduled', keys: ['billing'],
    lang: 'en', text: 'Billing maintenance is scheduled.', reason: 'maintenance', notify: false, next: null,
    begins: '2026-12-01T10:01:00Z', ends: '2026-12-01T10:02:00Z',
  };
  f.editorial.submit({ session: people.publisherLogin.session, envId: f.alpha.envId, pageId: f.alpha.pageId, expected: 0, intent: 'maintenance-one', body });
  f.editorial.submit({ session: people.publisherLogin.session, envId: f.alpha.envId, pageId: f.alpha.pageId, expected: 1,
    intent: 'maintenance-translation', body: { ...body, action: 'translate', sourceRevision: 1, lang: 'tr', text: 'Faturalandırma bakımı planlandı.' } });
  f.projector.publish(f.alpha);
  const scheduled = await (await f.app.request('http://alpha.localhost/')).text();
  assert.match(scheduled, /aria-labelledby="maintenance"[^>]*>[\s\S]*?<h3>Billing<\/h3><span class="stage">Scheduled<\/span>/u);
  assert.match(scheduled, /href="\/incidents\/planned-work\?lang=en"/u);
  assert.match(await (await f.app.request('http://alpha.localhost/incidents/planned-work?lang=tr')).text(), /Faturalandırma bakımı planlandı/u);
  f.projector.publish(f.beta);
  assert.equal((await f.app.request('http://beta.localhost/incidents/planned-work')).status, 404);
  assert.doesNotMatch(scheduled, /aria-labelledby="updates"/u);
  f.move(60_000);
  assert.match(await (await f.app.request('http://alpha.localhost/')).text(), /Maintenance in progress/u);
  f.maintenance.run(f.alpha.envId);
  f.projector.publish(f.alpha);
  const active = await (await f.app.request('http://alpha.localhost/?lang=tr')).text();
  assert.doesNotMatch(active, /Faturalandırma bakımı planlandı/u);
  assert.match(active, /Billing maintenance is scheduled/u);
  f.move(60_000);
  f.maintenance.run(f.alpha.envId);
  f.projector.publish(f.alpha);
  const history = await (await f.app.request('http://alpha.localhost/history?zone=Europe%2FIstanbul')).text();
  assert.match(history, /Awaiting verification/u);
  assert.match(history, /UTC\+03:00/u);
  assert.match(history, /No observation history/u);
  const billing = await (await f.app.request('http://alpha.localhost/history?component=billing&view=updates')).text();
  const entry = await (await f.app.request('http://alpha.localhost/history?component=entry&view=updates')).text();
  assert.match(billing, /Billing maintenance is scheduled/u);
  assert.doesNotMatch(billing, /id="measurements"/u);
  assert.doesNotMatch(entry, /Billing maintenance is scheduled/u);
  assert.equal(f.stores.environment(f.alpha.envId).get<{ count: number }>('SELECT COUNT(*) AS count FROM updates')?.count, 4);
});

test('dual-controlled numeric approval is scoped to HTML and revocation immediately gates a learned snapshot', async (t) => {
  const f = fixture(t);
  f.move(21 * 60_000);
  const people = await users(f);
  const database = f.stores.environment(f.alpha.envId);
  const id = database.get<{ id: string }>('SELECT id FROM components WHERE key = ?', ['entry'])!.id;
  for (let i = 1; i <= 20; i += 1) {
    database.run('INSERT INTO minute_history (slot,component_id,edition,state,detail_json) VALUES (?,?,?,?,?)',
      [f.config.clock() - i * 60_000, id, 'revised', 'operational', '{}']);
  }
  f.projector.publish(f.alpha);
  assert.doesNotMatch(await (await f.app.request('http://alpha.localhost/history')).text(), /100\.000%/u);
  const choice = { approved: true, granularity: 'day', reason: 'Synthetic measurement approval' } as const;
  const change = f.numeric.change(f.alpha, choice);
  const approval = f.controls.request(people.requester.session, change);
  f.controls.approve(people.reviewer.session, approval, change);
  f.numeric.apply(people.requester.session, f.alpha, approval, choice);
  f.projector.publish(f.alpha);
  const numeric = await f.app.request('http://alpha.localhost/history');
  assert.equal(numeric.headers.get('cache-control'), 'no-store');
  assert.match(await numeric.text(), /100\.000%/u);
  assert.doesNotMatch(await (await f.app.request('http://alpha.localhost/v1/status')).text(), /100\.000%/u);
  const off = { approved: false, granularity: null, reason: 'Synthetic revocation' } as const;
  const revoke = f.numeric.change(f.alpha, off);
  const request = f.controls.request(people.requester.session, revoke);
  f.controls.approve(people.reviewer.session, request, revoke);
  f.numeric.apply(people.requester.session, f.alpha, request, off);
  assert.doesNotMatch(await (await f.app.request('http://alpha.localhost/history')).text(), /100\.000%/u);
  const monthly = { approved: true, granularity: 'month', reason: 'Synthetic monthly approval' } as const;
  const monthlyChange = f.numeric.change(f.alpha, monthly);
  const monthlyApproval = f.controls.request(people.requester.session, monthlyChange);
  f.controls.approve(people.reviewer.session, monthlyApproval, monthlyChange);
  f.numeric.apply(people.requester.session, f.alpha, monthlyApproval, monthly);
  f.projector.publish(f.alpha);
  assert.doesNotMatch(await (await f.app.request('http://alpha.localhost/')).text(), /class="day-strip"|100\.000%/u);
  assert.match(await (await f.app.request('http://alpha.localhost/history')).text(), /2026-12 UTC/u);
});

function subscriber(f: Fixture, email: string, keys: string[]) {
  f.projector.publish(f.alpha);
  const binding = f.bindings.find('alpha.localhost')!;
  f.consent.enroll(binding, email, { pageWide: false, keys, incidents: true, maintenance: false, lang: 'en' }, 'fixture-local');
  const mail = readdirSync(f.config.mailDir).map((name) => JSON.parse(readFileSync(path.join(f.config.mailDir, name), 'utf8')) as { to: string; verificationUrl: string })
    .find((message) => message.to === email);
  assert.ok(mail);
  const proof = new URL(mail.verificationUrl).searchParams.get('proof')!;
  return f.consent.confirm(proof)!;
}

async function sendAuthority(f: Fixture, p: Awaited<ReturnType<typeof authorizePublisher>>) {
  const change = f.delivery.authorityChange(f.alpha);
  const id = f.controls.request(p.requester.session, change);
  f.controls.approve(p.reviewer.session, id, change);
  f.delivery.enable(p.requester.session, f.alpha, id);
}

test('delivery waits for verified projection and honors withdrawal during retry', async (t) => {
  const f = fixture(t);
  const p = await authorizePublisher(f);
  const opted = subscriber(f, 'opted@example.test', ['entry']);
  subscriber(f, 'unaffected@example.test', ['billing']);
  const message = { schema: '1.0', action: 'publish', report: 'entry-case', keys: ['entry'], stage: 'investigating',
    lang: 'en', text: 'Entry service is delayed.', notify: true, reason: 'confirmed-impact', next: '2026-12-01T10:30:00Z' };
  f.editorial.submit({ session: p.publisherLogin.session, envId: f.alpha.envId, pageId: f.alpha.pageId,
    expected: 0, intent: 'notice-intent', body: message });
  assert.equal(f.delivery.plan(f.alpha.envId), 0);
  f.projector.publish(f.alpha);
  assert.equal(f.delivery.plan(f.alpha.envId), 1);
  assert.equal(f.delivery.plan(f.alpha.envId), 0);
  assert.equal(f.delivery.dispatch(f.alpha.envId), 0);
  await sendAuthority(f, p);
  assert.equal(f.delivery.dispatch(f.alpha.envId, (mail) => {
    assert.equal(mail.to, 'opted@example.test');
    return { state: 'temporary' };
  }), 1);
  f.consent.withdraw(f.consent.withdrawalProof(opted.management)!);
  f.move(60_000);
  assert.equal(f.delivery.dispatch(f.alpha.envId), 0);
  assert.equal(f.stores.environment(f.alpha.envId).get<{ state: string }>('SELECT state FROM delivery_intents')?.state, 'cancelled');
});

test('an ambiguous local handoff holds send authority and positive receipt supports authenticated feedback', async (t) => {
  const f = fixture(t);
  const p = await authorizePublisher(f);
  subscriber(f, 'fixture@example.test', ['entry']);
  f.editorial.submit({ session: p.publisherLogin.session, envId: f.alpha.envId, pageId: f.alpha.pageId, expected: 0, intent: 'notice-uncertain',
    body: { schema: '1.0', action: 'publish', report: 'entry-case', keys: ['entry'], stage: 'investigating',
      lang: 'en', text: 'Entry service is delayed.', notify: true, reason: 'confirmed-impact', next: '2026-12-01T10:30:00Z' } });
  f.projector.publish(f.alpha);
  f.delivery.plan(f.alpha.envId);
  await sendAuthority(f, p);
  let messageId = '';
  assert.equal(f.delivery.dispatch(f.alpha.envId, (mail) => {
    messageId = mail.id;
    f.mail.put(mail);
    return { state: 'uncertain' };
  }), 1);
  const db = f.stores.environment(f.alpha.envId);
  assert.equal(db.get<{ state: string }>('SELECT state FROM delivery_intents')?.state, 'uncertain');
  assert.equal(db.get<{ enabled: number }>('SELECT enabled FROM send_authority WHERE id=1')?.enabled, 0);
  assert.equal(f.delivery.reconcile(f.alpha.envId, messageId), true);
  const feedback = { id: 'local-bounce', intent: messageId, receipt: `local-${messageId}`, account: 'local-sink', region: 'synthetic',
    kind: 'hard-bounce' } as const;
  const signed = f.delivery.signature(f.alpha.envId, feedback);
  assert.throws(() => f.delivery.feedback(f.alpha.envId, feedback, 'invalid'), AppError);
  assert.equal(f.delivery.feedback(f.alpha.envId, feedback, signed), 'matched');
  assert.equal(f.delivery.feedback(f.alpha.envId, feedback, signed), 'duplicate');
  assert.equal(db.get<{ state: string }>('SELECT state FROM delivery_intents')?.state, 'suppressed');
  assert.equal(f.delivery.dispatch(f.alpha.envId), 0);
});

test('synthetic domain proof, independent bulletin and two outside reads survive withdrawal', async (t) => {
  const f = fixture(t);
  const p = await users(f);
  const reserved = f.domains.reserve(p.requester.session, f.alpha, 'qualified-alpha.localhost');
  assert.throws(() => f.domains.prove(p.requester.session, f.alpha, reserved.id, { a: reserved.challenge, b: 'different' }), AppError);
  f.domains.prove(p.requester.session, f.alpha, reserved.id, { a: reserved.challenge, b: reserved.challenge });
  f.domains.prepare(p.requester.session, f.alpha, reserved.id, { zoneControlled: true, hostname: reserved.hostname, expiresAt: '2026-12-20T00:00:00Z' });
  const change = f.domains.change(f.alpha, reserved.id, 'activate');
  const approval = f.controls.request(p.requester.session, change);
  f.controls.approve(p.reviewer.session, approval, change);
  f.domains.activate(p.requester.session, f.alpha, reserved.id, approval);
  const bulletin = new BulletinPublisher(f.config.bulletinDir, f.config.clock);
  t.after(() => bulletin.close());
  const host = 'alpha-bulletin.localhost';
  const publisher = 'fixture-custodian';
  const token = bulletin.provision(host, publisher, 'Independent Alpha', 'http://qualified-alpha.localhost:8787/');
  const independent = new BulletinReader(path.join(f.config.bulletinDir, 'public'), f.config.clock);
  const attempt = { hostname: host, publisher, token, expected: 1, lang: 'en' as const,
    text: 'An independent update is available.', nextCheck: f.config.clock() + 60_000 };
  assert.throws(() => bulletin.publish({ ...attempt, token: p.requester.token }), AppError);
  assert.equal(bulletin.publish(attempt).version, 2);
  assert.throws(() => bulletin.publish({ ...attempt, expected: 2 }), AppError);
  const request = async (hostname: string, route: string) => independent.read(hostname) ?? f.app.request(`http://${hostname}${route}`);
  const identity = bindingIdentity(f.bindings.find(reserved.hostname)!);
  const readback = () => outsideReadback({ mainHost: reserved.hostname, fallbackHost: host, page: 'status', binding: identity, clock: f.config.clock, a: request, b: request });
  assert.ok((await readback()).every((view) => view.main === 'uncertain' && view.fallback === 'readable'));
  f.domains.suspend(p.requester.session, f.alpha, reserved.id);
  assert.ok((await readback()).every((view) => view.main === 'unavailable' && view.fallback === 'readable'));
  assert.equal((await f.app.request('http://alpha.localhost/')).status, 200);
});

test('encrypted ordered archive restore preserves history and holds restored contact authority', (t) => {
  const f = fixture(t);
  subscriber(f, 'archived@example.test', ['entry']);
  const checkpoint = f.archives.capture(f.alpha.envId);
  assert.equal(checkpoint.segment, false);
  f.move(60 * 60_000);
  const db = f.stores.environment(f.alpha.envId);
  const component = db.get<{ id: string }>('SELECT id FROM components WHERE key=?', ['entry'])!.id;
  db.run("INSERT INTO minute_history (slot,component_id,edition,state,detail_json) VALUES (?,?,'revised','unknown','{}')",
    [f.config.clock() - 60_000, component]);
  assert.equal(f.archives.capture(f.alpha.envId).segment, true);
  const dir = mkdtempSync(path.join(tmpdir(), 'uptimefinch-restore-'));
  const target = new StoreManager(createConfig({ dataDir: dir, secret: f.config.secret, clock: f.config.clock }));
  t.after(() => { target.close(); rmSync(dir, { recursive: true, force: true }); });
  const at = '2026-12-01T10:00:00Z';
  target.registry.run('INSERT INTO organizations VALUES (?,?,?)', ['review','Review fixture',at]);
  target.registry.run('INSERT INTO products VALUES (?,?,?,?)', ['alpha','review','Alpha fixture',at]);
  target.registry.run('INSERT INTO environments VALUES (?,?,?,0,?)', [f.alpha.envId,'alpha','Isolated restore',at]);
  const restored = f.archives.restore(f.alpha.envId, target, f.config.clock() + 60_000);
  assert.deepEqual(restored, { revision: 2, contactsHeld: 1, checkpointGapMs: 60_000, restoredWatermark: null });
  const isolated = target.environment(f.alpha.envId);
  assert.equal(isolated.get<{ unknown: number }>('SELECT unknown FROM day_rollups')?.unknown, 1);
  assert.equal(isolated.get<{ contact_cipher: string | null }>('SELECT contact_cipher FROM subscriptions')?.contact_cipher, null);
  assert.equal(isolated.get<{ hold_reason: string }>('SELECT hold_reason FROM send_authority')?.hold_reason, 'restore');
});

test('local release requires version-pinned authority and restores the prior binding on failed readback', async (t) => {
  const f = fixture(t);
  f.projector.publish(f.alpha);
  const previous = f.bindings.find('alpha.localhost')!;
  const options = { revision: 'abc1234', fixture: 'review-one', map: 'map-one', method: 'M1' as const };
  const incomplete = localCandidate({ ...options, evidence: [] });
  const passed = localCandidate({ ...options, evidence: JOINT_CASES.map((caseId) => ({ case: caseId, passed: true, source: 'Qualified local fixture' })) });
  const next = { ...previous };
  const people = await authorizePublisher(f);
  const authority = { mode: 'local-synthetic' as const, candidateId: passed.id, expectedHost: next.hostname, authorizedBy: people.publisher.id };
  const unavailable = async () => new Response(null, { status: 503 });
  const input = { staff: f.staff, audit: f.audit, sessionToken: people.publisherLogin.token, bindings: f.bindings, next, authority, sendsHeld: () => true, clock: f.config.clock,
    readback: { a: unavailable, b: unavailable } };
  await assert.rejects(rehearseOpening({ ...input, candidate: incomplete }), AppError);
  await assert.rejects(rehearseOpening({ ...input, candidate: passed, next: { ...next, expiresAt: 'invalid' } }));
  assert.equal(f.bindings.find(next.hostname)?.generation, previous.generation);
  await assert.rejects(rehearseOpening({ ...input, candidate: passed }), AppError);
  assert.equal(f.bindings.find(next.hostname)?.generation, previous.generation);
  const withdraw = async () => {
    f.bindings.withdraw(next.hostname);
    return unavailable();
  };
  await assert.rejects(rehearseOpening({ ...input, candidate: passed, readback: { a: withdraw, b: unavailable } }), AppError);
  assert.equal(f.bindings.find(next.hostname), undefined);
  f.bindings.publish(previous);
  const supersede = async () => {
    f.bindings.withdraw(next.hostname);
    f.bindings.publish({ ...next, generation: 3 });
    return unavailable();
  };
  await assert.rejects(rehearseOpening({ ...input, candidate: passed, readback: { a: supersede, b: unavailable } }), AppError);
  assert.equal(f.bindings.find(next.hostname)?.generation, 3);
  f.bindings.withdraw(next.hostname);
  f.bindings.publish(previous);
  let releaseRead: () => void = () => {};
  const readGate = new Promise<void>((resolve) => { releaseRead = resolve; });
  const deferred = async () => { await readGate; return unavailable(); };
  const first = rehearseOpening({ ...input, candidate: passed, readback: { a: deferred, b: deferred } });
  await assert.rejects(rehearseOpening({ ...input, candidate: passed }), /already owns/u);
  releaseRead();
  await assert.rejects(first, AppError);
  assert.equal(f.bindings.find(next.hostname)?.generation, previous.generation);
  const expire = async () => { f.move(2_000); return unavailable(); };
  await assert.rejects(rehearseOpening({ ...input, candidate: passed, next: { ...next, expiresAt: '2026-12-01T10:00:01Z' },
    readback: { a: expire, b: unavailable } }), AppError);
  assert.equal(f.bindings.find(next.hostname)?.generation, previous.generation);
  assert.equal(passed.publicOpening, 'held');
  assert.ok(passed.externalGates.length > 0);
});

test('retirement withdraws a scoped audience while keeping independent opt-out and other products usable', async (t) => {
  const f = fixture(t);
  const people = await authorizePublisher(f);
  const privacy = await enrollFixture(f.staff, await f.staff.invite(people.requester.session, 'review', 'retired-privacy@example.test', 'Retired privacy reviewer'));
  const scope = { orgId: 'review', productId: 'alpha' };
  const until = f.config.clock() + 15 * 60_000;
  const review = f.controls.roleGrantChange(privacy.id, 'privacy_reviewer', scope, until);
  const reviewed = f.controls.request(people.requester.session, review);
  f.controls.approve(people.reviewer.session, reviewed, review);
  f.controls.grant(people.requester.session, reviewed, privacy.id, 'privacy_reviewer', scope, until);
  const privacyLogin = await people.login(privacy);
  f.staff.reverify(privacyLogin.session, totpCode(privacy.totpSecret, f.config.clock() + 30_000));
  const opted = subscriber(f, 'retiring@example.test', ['entry']);
  subscriber(f, 'retiring-second@example.test', ['entry']);
  const removal = f.consent.withdrawalProof(opted.management)!;
  f.projector.publish(f.beta);
  f.editorial.submit({ session: people.publisherLogin.session, envId: f.alpha.envId, pageId: f.alpha.pageId,
    expected: 0, intent: 'before-retirement', body: { schema: '1.0', action: 'publish', report: 'known-impact', keys: ['entry'],
      stage: 'investigating', lang: 'en', text: 'An entry issue is being reviewed.', notify: true,
      reason: 'confirmed-impact', next: '2026-12-01T10:30:00Z' } });
  f.projector.publish(f.alpha);
  assert.equal(f.delivery.plan(f.alpha.envId), 2);
  await sendAuthority(f, people);
  let handedOff = '';
  assert.equal(f.delivery.dispatch(f.alpha.envId, (message) => {
    handedOff = message.id;
    f.mail.put(message);
    return { state: 'uncertain' };
  }, 1), 1);
  assert.ok(handedOff);
  const workload = f.intake.credential(f.alpha, { producer: 'alpha-export', kind: 'exporter', series: ['entry'] });
  const betaWorkload = f.intake.credential(f.beta, { producer: 'beta-export', kind: 'exporter', series: ['entry'] });
  const token = await f.intake.token(workload);
  const archive = f.archives.capture(f.alpha.envId);
  function isolate(name: string) {
    const db = new StoreManager(createConfig({ dataDir: path.join(f.config.dataDir, name), clock: f.config.clock, secret: f.config.secret }));
    t.after(() => db.close());
    return db;
  }
  const backup = isolate('archive-only');
  const target = isolate('target-before-closure');
  const at = '2026-12-01T10:00:00Z';
  function registerTarget(store: StoreManager) {
    store.registry.run('INSERT INTO organizations VALUES (?,?,?)', ['review','Review',at]);
    store.registry.run('INSERT INTO products VALUES (?,?,?,?)', ['alpha','review','Alpha',at]);
    store.registry.run('INSERT INTO environments VALUES (?,?,?,0,?)', [f.alpha.envId,'alpha','Alpha',at]);
  }
  registerTarget(target);
  cpSync(f.config.archiveDir, backup.config.archiveDir, { recursive: true });
  const independentArchives = new Archives(backup);
  assert.equal(independentArchives.restore(f.alpha.envId, target, f.config.clock()).revision, archive.revision);
  const bulletin = new BulletinPublisher(f.config.bulletinDir, f.config.clock);
  t.after(() => bulletin.close());
  const custodian = 'independent-custodian';
  const hostname = 'alpha-bulletin.localhost';
  const capability = bulletin.provision(hostname, custodian, 'Alpha bulletin', 'http://alpha.localhost/');
  const origin = f.config.staffOrigin;
  const url = `${origin}/staff/environments/${f.alpha.envId}/retire`;
  const headers = (credential: { token: string }) => ({ origin, cookie: `uptimefinch-local=${credential.token}` });
  const action = (credential: typeof people.requester, kind: string, approval = '') => f.staffApp.request(url, {
    method: 'POST', headers: headers(credential),
    body: new URLSearchParams({ csrf: credential.session.csrf, action: kind, approval }),
  });
  assert.equal((await f.staffApp.request(url, { headers: headers(people.publisherLogin) })).status, 403);
  const request = await action(people.requester, 'request');
  assert.equal(request.status, 200);
  const approval = /id="approval" name="approval" value="([^"]+)"/u.exec(await request.text())?.[1];
  assert.ok(approval);
  assert.equal((await action(people.requester, 'approve', approval)).status, 403);
  assert.equal((await action(people.reviewer, 'approve', approval)).status, 200);
  f.bindings.withdraw('alpha.localhost');
  const incomplete = await action(people.requester, 'apply', approval);
  assert.equal(incomplete.status, 409);
  assert.match(await incomplete.text(), /independent withdrawal bulletin/u);
  f.projector.publish(f.alpha);
  assert.equal((await f.app.request('http://alpha.localhost/')).status, 200);
  const closed = bulletin.publish({ hostname, publisher: custodian, token: capability, expected: 1,
    text: 'This synthetic status page has been withdrawn.', lang: 'en', nextCheck: f.config.clock() + 60_000, withdraw: true });
  f.stores.registry.exec(`CREATE TRIGGER synthetic_retirement_failure BEFORE INSERT ON environment_retirements
    BEGIN SELECT RAISE(ABORT, 'synthetic registry outage'); END;`);
  assert.throws(() => f.retirement.apply(people.requester.session, f.alpha.envId, approval), /synthetic registry outage/u);
  assert.equal((await f.app.request('http://alpha.localhost/')).status, 200);
  f.stores.registry.exec('DROP TRIGGER synthetic_retirement_failure');
  const archiveFence = f.archives.fenceRetirement.bind(f.archives);
  t.after(() => { f.archives.fenceRetirement = archiveFence; });
  f.archives.fenceRetirement = () => { throw new Error('synthetic archive fence interruption'); };
  const applied = await action(people.requester, 'apply', approval);
  assert.equal(applied.status, 200);
  assert.match(await applied.text(), /Publication withdrawal is pending/u);
  assert.equal((await f.app.request('http://alpha.localhost/')).status, 404);
  await assert.rejects(f.intake.token(workload), AppError);
  assert.ok(f.stores.registry.get('SELECT env_id FROM environment_retirements WHERE env_id=? AND fenced_at IS NULL', [f.alpha.envId]));
  f.archives.fenceRetirement = archiveFence;
  const sinkPath = path.join(f.config.mailDir, `${handedOff}.json`);
  const originalCopy = readFileSync(sinkPath);
  writeFileSync(sinkPath, '{invalid-copy');
  f.retirement.finishPending();
  assert.ok(f.stores.registry.get('SELECT env_id FROM environment_retirements WHERE env_id=? AND cleaned_at IS NULL', [f.alpha.envId]));
  assert.equal(readFileSync(sinkPath, 'utf8'), '{invalid-copy');
  writeFileSync(sinkPath, originalCopy);
  f.retirement.finishPending();
  const complete = await action(people.requester, 'apply', approval);
  assert.equal(complete.status, 200);
  assert.match(await complete.text(), /Local cleanup complete/u);
  assert.equal((await f.app.request('http://alpha.localhost/subscribe')).status, 404);
  assert.equal((await f.app.request('http://beta.localhost/')).status, 200);
  assert.equal((await f.app.request('http://beta.localhost/subscribe')).status, 200);
  const independent = new BulletinReader(path.join(f.config.bulletinDir, 'public'), f.config.clock);
  const notice = independent.read(hostname)!;
  assert.equal(notice.headers.get('x-uptimefinch-withdrawn'), 'true');
  const html = await notice.text();
  assert.match(html, /status page has been withdrawn/u);
  assert.doesNotMatch(html, /href="http:\/\/alpha.localhost\//u);
  assert.throws(() => bulletin.publish({ hostname, publisher: custodian, token: closed.token, expected: 2,
    text: 'Reopened fixture.', lang: 'en', nextCheck: f.config.clock() + 60_000 }), AppError);
  assert.throws(() => f.projector.publish(f.alpha), AppError);
  await assert.rejects(f.intake.authenticate(`Bearer ${token}`).then((principal) =>
    f.intake.submit(principal, 'retired-fixture', async () => assert.fail('revoked workload read the body'))), AppError);
  await assert.rejects(f.intake.token(workload), AppError);
  assert.ok(await f.intake.token(betaWorkload));
  assert.throws(() => f.delivery.authorityChange(f.alpha), AppError);
  assert.equal(f.delivery.dispatch(f.alpha.envId, () => assert.fail('retired delivery handed off')), 0);
  assert.deepEqual(f.stores.environment(f.alpha.envId).all<{ state: string }>('SELECT state FROM delivery_intents ORDER BY state')
    .map(({ state }) => state), ['cancelled', 'uncertain']);
  assert.equal(f.mail.receipt(handedOff), `local-${handedOff}`);
  assert.deepEqual(JSON.parse(readFileSync(path.join(f.config.mailDir, `${handedOff}.json`), 'utf8')),
    { id: handedOff, kind: 'notice', minimized: true });
  assert.equal(f.stores.environment(f.alpha.envId).get<{ contact_cipher: null }>('SELECT contact_cipher FROM subscriptions')?.contact_cipher, null);
  assert.equal(f.consent.status(opted.management), undefined);
  const service = createIngestApp(f.config, f.intake);
  addConsentRoutes(service, f.config, f.consent);
  const serviceOrigin = `http://${f.config.serviceHost}:8787`;
  f.archives.retainRetired();
  const unsubscribe = await service.request(`${serviceOrigin}/consent/unsubscribe?proof=${encodeURIComponent(removal)}`, {
    method: 'POST', body: new URLSearchParams({ 'List-Unsubscribe': 'One-Click' }),
  });
  assert.equal(unsubscribe.status, 204);
  assert.equal((await service.request(`${serviceOrigin}/consent/delete`, { method: 'POST', headers: { origin: serviceOrigin },
    body: new URLSearchParams({ proof: removal }) })).status, 200);
  assert.ok(f.stores.environment(f.alpha.envId).get('SELECT id FROM privacy_requests'));
  const privacyUrl = `${origin}/staff/environments/${f.alpha.envId}/retired-privacy`;
  assert.equal((await f.staffApp.request(privacyUrl, { headers: headers(people.publisherLogin) })).status, 403);
  assert.equal((await f.staffApp.request(privacyUrl.replace(f.alpha.envId, f.beta.envId), { headers: headers(privacyLogin) })).status, 404);
  const requests = await f.staffApp.request(privacyUrl, { headers: headers(privacyLogin) });
  assert.equal(requests.status, 200);
  const requestId = /name="request" value="([^"]+)"/u.exec(await requests.text())?.[1];
  assert.ok(requestId);
  const retiredReview = (purpose: string) => f.staffApp.request(privacyUrl, { method: 'POST', headers: headers(privacyLogin),
    body: new URLSearchParams({ csrf: privacyLogin.session.csrf, request: requestId, purpose }) });
  assert.equal((await retiredReview('')).status, 422);
  assert.equal((await retiredReview('other')).status, 422);
  assert.equal((await retiredReview('erasure')).status, 303);
  assert.ok(f.stores.environment(f.alpha.envId).get(
    "SELECT 1 FROM audit_events WHERE action='retirement.deletion-reviewed' AND json_extract(detail_json,'$.purpose')='erasure'"));
  assert.equal(f.stores.environment(f.alpha.envId).get<{ reviewer_id: string }>('SELECT reviewer_id FROM privacy_requests')?.reviewer_id, privacy.id);
  assert.ok(f.archives.read(f.alpha.envId, archive.revision));
  cpSync(f.config.archiveDir, backup.config.archiveDir, { recursive: true });
  const retiredTarget = isolate('target-after-closure');
  registerTarget(retiredTarget);
  assert.throws(() => independentArchives.restore(f.alpha.envId, retiredTarget, f.config.clock(), archive.revision), /retired/u);
  assert.throws(() => f.domains.reserve(people.requester.session, f.beta, 'alpha.localhost'), /cooling down/u);
  f.flushProjections();
  assert.equal((await f.app.request('http://alpha.localhost/')).status, 404);
  f.move(86_400_000);
  const challenge = await people.login(people.admins[0]);
  f.staff.reverify(challenge.session, totpCode(people.admins[0].totpSecret, f.config.clock()));
  const rebound = f.domains.reserve(challenge.session, f.beta, 'alpha.localhost');
  assert.equal(rebound.generation, 2);
  assert.equal((await f.app.request('http://alpha.localhost/')).status, 404);
  f.move(91 * DAY_MS);
  f.flushProjections();
  assert.equal(f.archives.read(f.alpha.envId),undefined);
  assert.equal(f.archives.read(f.alpha.envId,archive.revision),undefined);
  assert.equal(readFileSync(path.join(f.config.archiveDir,f.alpha.envId,'retired'),'utf8'),'retired\n');
  const retired = f.stores.environment(f.alpha.envId);
  assert.equal(retired.get('SELECT 1 FROM privacy_requests'), undefined);
  assert.equal(retired.get('SELECT 1 FROM consent_generations'), undefined);
  assert.equal(retired.get('SELECT 1 FROM subscriptions WHERE withdrawal_digest IS NOT NULL OR management_digest IS NOT NULL'), undefined);
  assert.ok(retired.get("SELECT 1 FROM delivery_intents WHERE state='uncertain'"));
});

test('correction planning preserves uncertain recipients and requires a confirmed prior handoff before dispatch', async (t) => {
  const f = fixture(t);
  const p = await authorizePublisher(f);
  const { envId, pageId } = f.alpha;
  for (const address of ['first@example.test', 'second@example.test']) subscriber(f, address, ['entry']);
  const body = { schema: '1.0', action: 'publish', report: 'entry-case', keys: ['entry'], stage: 'investigating',
    lang: 'en', text: 'Entry is delayed.', notify: true, reason: 'confirmed-impact', next: '2026-12-01T10:30:00Z' };
  const context = { session: p.publisherLogin.session, envId, pageId };
  f.editorial.submit({ ...context, expected: 0, intent: 'opening', body });
  f.projector.publish(f.alpha);
  assert.equal(f.delivery.plan(envId), 2);
  await sendAuthority(f, p);
  let handedOff = '', priorRecipient = '';
  f.delivery.dispatch(envId, (message) => {
    handedOff = message.id;
    priorRecipient = message.to;
    f.mail.put(message);
    return { state: 'uncertain' };
  });
  f.editorial.submit({ ...context, expected: 1, intent: 'correction',
    body: { ...body, action: 'correct', keys: ['billing'], sourceRevision: 1, reason: 'correction', text: 'Only billing is delayed.' } });
  f.projector.publish(f.alpha);
  assert.equal(f.delivery.plan(envId), 2);
  assert.equal(f.delivery.plan(envId), 0);
  assert.equal(f.delivery.dispatch(envId), 0);
  assert.ok(f.delivery.reconcile(envId, handedOff));
  await sendAuthority(f, p);
  const recipients: string[] = [];
  f.delivery.dispatch(envId, (message) => {
    recipients.push(message.to);
    return { state: 'submitted', receipt: f.mail.put(message) };
  });
  assert.deepEqual(recipients, [priorRecipient]);
});
