import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createConfig } from '../src/config.ts';
import { DAY_MS, MINUTE_MS } from '../src/domain/time.ts';
import { base32Decode, generateTotpSecret, randomToken, totpCode } from '../src/lib/crypto.ts';
import { AppError } from '../src/lib/errors.ts';
import { createRuntime } from '../src/runtime.ts';
import { createStaffApp } from '../src/web/staff.ts';
import { enrollFixture } from '../scripts/enroll-fixture.ts';

async function fixture(t: TestContext) {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'finch-access-'));
  let now = Date.UTC(2026, 11, 1, 11);
  const config = createConfig({ dataDir, clock: () => now, secret: randomToken() });
  const runtime = createRuntime(config);
  const { staff, stores, controls, editorial, evaluator, numeric, delivery, domains, archives, retirement } = runtime;
  t.after(() => {
    delivery.close();
    stores.close();
    rmSync(dataDir, { recursive: true, force: true });
  });
  const db = stores.registry;
  const app = createStaffApp(stores, staff, editorial, controls, evaluator, numeric, delivery, domains, archives, retirement);
  const scope = runtime.registry.seedPage({
    orgId: 'review', productId: 'alpha', envId: 'alpha-review', productName: 'Alpha', environmentName: 'Review',
    key: 'status', titles: { en: 'Status', tr: 'Durum' }, hostname: 'alpha.localhost',
    fallbackUrl: 'http://alpha-bulletin.localhost:8787/',
    items: [{ key: 'entry', kind: 'measured', labels: { en: 'Entry', tr: 'Giriş' } }],
  });
  const [one, two] = await staff.bootstrap('review', [
    { email: 'owner@example.test', displayName: 'Owner' }, { email: 'reviewer@example.test', displayName: 'Reviewer' },
  ]);
  assert.ok(one && two);
  async function login(account: typeof one, offset = 0) {
    assert.ok(account);
    const step = await staff.beginLogin(account.email, account.password);
    return staff.finishLogin(step.challenge, step.csrf, totpCode(account.totpSecret, now + offset));
  }
  const owner = await login(one, -30_000);
  const reviewer = await login(two, -30_000);
  staff.reverify(owner.session, totpCode(one.totpSecret, now));
  staff.reverify(reviewer.session, totpCode(two.totpSecret, now));
  function post(route: string, fields: Record<string, string>, auth?: typeof owner) {
    const origin = config.staffOrigin;
    const headers: Record<string, string> = auth ? { origin, cookie: `uptimefinch-local=${auth.token}` } : { origin };
    return app.request(origin + route, { method: 'POST', headers, body: new URLSearchParams({ csrf: auth?.session.csrf ?? '', ...fields }) });
  }
  const invite = (name = 'member') => staff.invite(owner.session, 'review', `${name}@example.test`, name);
  function handoff(id: string) {
    const file = path.join(dataDir, 'staff-invitations', `${id}.json`);
    assert.equal(statSync(file).mode & 0o777, 0o600);
    return { file, token: JSON.parse(readFileSync(file, 'utf8')).token as string };
  }
  return { ...runtime, owner, reviewer, one, two, login, post, invite, handoff, db, scope, app, config,
    move: (ms: number) => { now += ms; }, now: () => now };
}

test('recipient chooses both login factors through a private single-use invitation, and custody requires separate fresh sessions', async (t) => {
  const f = await fixture(t);
  const { owner, reviewer, db, staff, post } = f;
  const email = 'member@example.test';
  const invite = await post('/staff/invite', { org: 'review', displayName: 'Member', email }, owner);
  assert.equal(invite.status, 200);
  const html = await invite.text();
  const id = /<code>(staff-[a-f0-9-]+)<\/code>/u.exec(html)?.[1];
  assert.ok(id);
  const { token, file } = f.handoff(id);
  const orphan = path.join(path.dirname(file), '.snapshot-11111111-2222-4333-8444-555555555555');
  writeFileSync(orphan, '', { mode: 0o600 });
  const age = (days: number) => new Date(f.now() - days * DAY_MS);
  utimesSync(orphan, age(0), age(0));
  f.audit.retain();
  assert.ok(existsSync(orphan));
  utimesSync(orphan, age(2), age(2));
  f.audit.retain();
  assert.ok(!existsSync(orphan) && existsSync(file));
  assert.equal(html.includes(token), false);
  assert.doesNotMatch(html, /Password|Authenticator key/u);
  assert.equal(db.get('SELECT id FROM staff_users WHERE id=?', [id]), undefined);
  assert.equal(db.get('SELECT id FROM staff_invitations WHERE token_digest=?', [token]), undefined);
  const setup = await f.app.request(f.config.staffOrigin + '/staff/enroll');
  const secret = /name="secret" value="([A-Z2-7]+)"/u.exec(await setup.text())?.[1];
  assert.ok(secret);
  const enrollment = { invitation: token, password: randomToken(), secret, code: totpCode(secret, f.now()) };
  assert.equal((await post('/staff/enroll', { ...enrollment, code: 'bad' })).status, 422);
  assert.equal((await post('/staff/enroll', enrollment)).status, 200);
  assert.equal(existsSync(file), false);
  assert.equal((await post('/staff/enroll', enrollment)).status, 422);
  assert.equal(staff.grants(id).length, 0);
  const login = await staff.beginLogin(email, enrollment.password);
  assert.throws(() => staff.finishLogin(login.challenge, login.csrf, enrollment.code), AppError);
  f.move(30_000);
  staff.finishLogin(login.challenge, login.csrf, totpCode(secret, f.now()));
  const custodians = [f.one.id, f.two.id] as const;
  const change = f.controls.custodyChange(id, custodians);
  const approval = f.controls.request(owner.session, change);
  f.controls.approve(reviewer.session, approval, change);
  const assign = await post('/staff/custody', { action: 'assign', approval, subject: id, first: f.one.id, second: f.two.id }, owner);
  assert.equal(assign.status, 200);
  assert.doesNotMatch(await assign.text(), /<code>/u);
  assert.equal(db.get('SELECT 1 FROM recovery_codes'), undefined);
  const codes: string[] = [];
  for (const [person, account] of [[owner, f.one], [reviewer, f.two]] as const) {
    const claim = await post('/staff/custody/claim', { subject: id, code: totpCode(account.totpSecret, f.now()) }, person);
    assert.equal(claim.status, 200);
    assert.equal(claim.headers.get('cache-control'), 'no-store');
    const once = await claim.text();
    assert.doesNotMatch(once, /href="\?lang=tr"/u);
    assert.match(once, /<details lang="tr"><summary>Türkçe<\/summary>/u);
    const found = [...once.matchAll(/<code>([\w-]{43})<\/code>/gu)];
    assert.equal(found.length, 1);
    codes.push(found[0]![1]!);
    assert.throws(() => staff.claimCustody(person.session, id), AppError);
  }
  assert.notEqual(codes[0], codes[1]);
  const recovered = staff.recover(email, [codes[0]!, codes[1]!]);
  const next = generateTotpSecret();
  const replacement = { secret: next, password: randomToken(), code: totpCode(next, f.now()) };
  assert.equal((await post('/staff/rotate', { ...replacement, code: 'wrong' }, recovered)).status, 422);
  const rotation = await post('/staff/rotate', replacement, recovered);
  assert.equal(rotation.status, 200);
  assert.doesNotMatch(await rotation.text(), /<code>/u);
  assert.equal(staff.pendingCustody(owner.session)[0]?.id, id);
  assert.equal(staff.pendingCustody(reviewer.session)[0]?.id, id);
  const audit = JSON.stringify(db.all('SELECT * FROM audit_events'));
  for (const privateValue of [...codes, token, secret, enrollment.password, next, replacement.password]) {
    assert.equal(audit.includes(privateValue), false);
  }
  assert.ok(db.get("SELECT 1 FROM audit_events WHERE action='staff.recovery-rotated' AND outcome='denied'"));
});

test('organization membership, dual approval and the administrator floor hold through grant revocation and removal', async (t) => {
  const { owner, reviewer, one, two, invite, db, staff, controls, login, now } = await fixture(t);
  const org = { orgId: 'review' };
  const ownerGrant = staff.grants(one.id)[0]!;
  const reviewerGrant = staff.grants(two.id)[0]!;
  assert.throws(() => controls.revokeGrant(owner.session, ownerGrant.id, one.id), AppError);
  assert.throws(() => controls.revokeGrant(owner.session, reviewerGrant.id, two.id), AppError);
  const r = controls.revokeChange(reviewerGrant.id, two.id);
  const request = controls.request(owner.session, r);
  assert.throws(() => controls.approve(reviewer.session, request, r), AppError);
  db.run("INSERT INTO organizations VALUES ('other','Other','2026-12-01T00:00:00Z')");
  const [other] = await staff.bootstrapOrganization('other', [
    { email: 'other@example.test', displayName: 'Other' }, { email: 'other-two@example.test', displayName: 'Second' },
  ]);
  assert.ok(other);
  const expiresAt = now() + DAY_MS;
  assert.throws(() => controls.request(owner.session, controls.roleGrantChange(other.id, 'org_admin', org, expiresAt)), AppError);
  assert.throws(() => staff.insertGrant(other.id, 'org_admin', org, one.id, two.id, 'fixture', expiresAt), AppError);
  assert.ok(db.get("SELECT 1 FROM audit_events WHERE action='staff.grant' AND target_id='unresolved' AND outcome='denied'"));
  const member = await enrollFixture(staff, await invite());
  const change = controls.roleGrantChange(member.id, 'org_admin', org, expiresAt);
  const grant = controls.request(owner.session, change);
  controls.approve(reviewer.session, grant, change);
  const id = controls.grant(owner.session, grant, member.id, 'org_admin', org, expiresAt);
  const third = await login(member);
  assert.equal(staff.activeAdmins('review').length, 3);
  const revoke = controls.revokeChange(id, member.id);
  const approval = controls.request(owner.session, revoke);
  controls.approve(reviewer.session, approval, revoke);
  controls.revokeGrant(owner.session, id, member.id, approval);
  assert.throws(() => staff.authenticate(third.token), AppError);
  assert.equal(staff.activeAdmins('review').length, 2);
  const singleCode = staff.claimCustody(owner.session, member.id);
  const pending = await staff.beginLogin(member.email, member.password);
  for (const state of ['suspended', 'removed'] as const) {
    const status = controls.statusChange('review', member.id, state);
    const disable = controls.request(owner.session, status);
    controls.approve(reviewer.session, disable, status);
    controls.disable(owner.session, disable, 'review', member.id, state);
    assert.equal(db.get<{ status: string }>('SELECT status FROM staff_users WHERE id=?', [member.id])?.status, state);
    assert.equal(db.get('SELECT 1 FROM recovery_codes WHERE user_id=? AND used_at IS NULL', [member.id]), undefined);
    assert.equal(db.get('SELECT 1 FROM custody_handoffs WHERE user_id=?', [member.id]), undefined);
  }
  assert.throws(() => staff.challengeCsrf(pending.challenge), AppError);
  await assert.rejects(staff.beginLogin(member.email, member.password), AppError);
  assert.throws(() => staff.recover(member.email, [singleCode, randomToken()]), AppError);
});

test('audit records reject edits and early deletion, expiry cleans up invites and aged evidence', async (t) => {
  const { staff, db, invite, handoff, move, now, audit } = await fixture(t);
  const id = audit.record({ scope: {}, actor: { type: 'system', id: 'fixture' }, action: 'fixture', targetType: 'fixture',
    targetId: 'fixture', outcome: 'allowed', detail: { secret: randomToken(), unexpected: 'sensitive', reference: 'a@example.test', version: 1 } });
  assert.equal(db.get<{ detail_json: string }>('SELECT detail_json FROM audit_events WHERE id=?', [id])?.detail_json, '{"version":1}');
  assert.throws(() => db.run("UPDATE audit_events SET outcome='denied' WHERE id=?", [id]), /immutable/u);
  assert.throws(() => db.run('INSERT OR REPLACE INTO audit_events SELECT * FROM audit_events WHERE id=?', [id]), /immutable/u);
  assert.throws(() => db.run('DELETE FROM audit_events WHERE id=?', [id]), /retained/u);
  const waiting = await invite();
  const { token, file } = handoff(waiting.id);
  move(DAY_MS);
  const setup = generateTotpSecret();
  await assert.rejects(staff.enroll(token, randomToken(), setup, totpCode(setup, now())), AppError);
  audit.retain();
  assert.equal(existsSync(file), false);
  assert.ok(db.get('SELECT 1 FROM audit_events WHERE id=?', [id]));
  move(400 * DAY_MS);
  audit.retain();
  assert.equal(db.get('SELECT 1 FROM audit_events WHERE id=?', [id]), undefined);
});

test('login and recovery limits isolate accounts and networks while freshness, idle and absolute expiry remain distinct', async (t) => {
  const { staff, owner, one, two, reviewer, move, config, login, db, now } = await fixture(t);
  const failed = (status: number) => (error: unknown) => error instanceof AppError && error.status === status;
  for (let attempt = 0; attempt < 5; attempt++) {
    assert.throws(() => staff.recover(one.email, ['bad', 'bad'], 'first'), failed(401));
    await assert.rejects(staff.beginLogin('stranger@example.test', 'invalid', 'first'), failed(401));
  }
  assert.throws(() => staff.recover(one.email, ['bad', 'bad'], 'first'), failed(429));
  assert.throws(() => staff.recover(two.email, ['bad', 'bad'], 'second'), failed(401));
  await assert.rejects(staff.beginLogin('stranger@example.test', 'invalid', 'first'), failed(429));
  await staff.beginLogin(two.email, two.password, 'second');
  assert.throws(() => staff.reverify(owner.session, totpCode(one.totpSecret, now())), failed(403));
  move(config.freshVerificationMs);
  assert.throws(() => staff.requireFresh(owner.session), failed(403));
  staff.logout(reviewer.session);
  assert.throws(() => staff.authenticate(reviewer.token), failed(401));
  assert.ok(db.get("SELECT 1 FROM audit_events WHERE action='staff.logout' AND outcome='allowed'"));
  move(config.sessionIdleMs - config.freshVerificationMs);
  assert.throws(() => staff.authenticate(owner.token), failed(401));
  const active = await login(one);
  for (let elapsed = 10 * MINUTE_MS; elapsed < config.sessionAbsoluteMs; elapsed += 10 * MINUTE_MS) {
    move(10 * MINUTE_MS);
    staff.authenticate(active.token);
  }
  move(10 * MINUTE_MS);
  assert.throws(() => staff.authenticate(active.token), failed(401));
});

test('deletion review requires fresh authentication, purpose and a committed audit row', async (t) => {
  const { post, owner, reviewer, now, scope, staff, controls, invite, login, stores } = await fixture(t);
  const privacy = await enrollFixture(staff, await invite());
  const until = now() + DAY_MS;
  const change = controls.roleGrantChange(privacy.id, 'privacy_reviewer', scope, until);
  const grant = controls.request(owner.session, change);
  controls.approve(reviewer.session, grant, change);
  controls.grant(owner.session, grant, privacy.id, 'privacy_reviewer', scope, until);
  const account = await login(privacy);
  const db = stores.environment(scope.envId);
  db.run('INSERT INTO privacy_requests (id,page_id,subscription_id,generation,requested_at) VALUES (?,?,?,?,?)',
    ['request', scope.pageId, 'subscription', 1, now()]);
  const review = (purpose: string) => post(`/staff/pages/${scope.envId}/${scope.pageId}/privacy`, { purpose, request: 'request' }, account);
  assert.equal((await review('erasure')).status, 403);
  staff.reverify(account.session, totpCode(privacy.totpSecret, now() + 30_000));
  assert.equal((await review('')).status, 422);
  db.exec(`CREATE TRIGGER unavailable BEFORE INSERT ON audit_events BEGIN SELECT RAISE(ABORT,'unavailable'); END`);
  try {
    assert.equal((await review('erasure')).status, 503);
    assert.equal(db.get('SELECT 1 FROM privacy_requests WHERE reviewed_at IS NOT NULL'), undefined);
  } finally { db.exec('DROP TRIGGER unavailable'); }
  assert.equal((await review('erasure')).status, 303);
  assert.equal((await review('erasure')).status, 404);
  assert.ok(db.get("SELECT 1 FROM audit_events WHERE action='privacy.deletion-reviewed' AND json_extract(detail_json,'$.purpose')='erasure'"));
});

test('the staff Turkish flow keeps language through MFA and records a safe domain denial', async (t) => {
  const { app, config, owner, post, db, scope, one, move, now } = await fixture(t);
  for (const [route, title] of [['login', 'Personel girişi'], ['recover', 'Personel hesabını kurtar'],
    ['enroll', 'Personel davetini kabul et']] as const) {
    const page = await app.request(`${config.staffOrigin}/staff/${route}?lang=tr`);
    const html = await page.text();
    assert.match(html, /<html lang="tr">/u);
    assert.ok(html.includes(`<h1>${title}</h1>`));
    if (route === 'enroll') {
      assert.match(html, /<details lang="en"><summary>English<\/summary>/u);
      assert.doesNotMatch(html, /href="\?lang=en"/u);
    } else assert.match(html, /href="\?lang=en" lang="en">English/u);
  }
  move(30_000);
  const login = await post('/staff/login?lang=tr', { email: one.email, password: one.password });
  assert.equal(login.headers.get('location'), '/staff/verify?lang=tr');
  const cookie = login.headers.get('set-cookie')!.split(';')[0]!;
  const verifyUrl = config.staffOrigin + '/staff/verify?lang=tr';
  const html = await (await app.request(verifyUrl, { headers: { cookie } })).text();
  assert.match(html, /Girişinizi doğrulayın/u);
  const csrf = /name="csrf" value="([^"]+)"/u.exec(html)?.[1];
  assert.ok(csrf);
  const verification = await app.request(verifyUrl, { method: 'POST', headers: { cookie, origin: config.staffOrigin },
    body: new URLSearchParams({ csrf, code: totpCode(one.totpSecret, now()) }) });
  assert.equal(verification.headers.get('location'), '/staff?lang=tr');
  const failed = await post(`/staff/pages/${scope.envId}/${scope.pageId}/domain`,
    { action: 'reserve', hostname: config.serviceHost, proofA: 'invalid-secret-proof' }, owner);
  assert.equal(failed.status, 422);
  const denial = db.get("SELECT * FROM audit_events WHERE action='domain.change-denied' AND outcome='denied'");
  assert.ok(denial);
  assert.doesNotMatch(JSON.stringify(denial), /invalid-secret-proof/u);
});

test('Base32 accepts final padding and grouped input while rejecting embedded padding', () => {
  assert.equal(base32Decode('mz xw6===').toString(), 'foo');
  assert.equal(base32Decode('MZXW6').toString(), 'foo');
  assert.throws(() => base32Decode('MZ=XW6'), /invalid base32 character/u);
});
