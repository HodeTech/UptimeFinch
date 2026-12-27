import test from 'node:test';
import assert from 'node:assert/strict';
import { generateTotpSecret, sha256Hex, totpCode } from '../src/lib/crypto.ts';
import { currentSession, principal } from '../src/release/accounts/sessions.ts';
import { Continuity } from '../src/release/operations/continuity.ts';
import { canRecover } from '../src/release/accounts/recovery.ts';
import { validateAccounts, type Realm } from '../src/release/accounts/schema.ts';
import { minute } from '../src/release/core.ts';
import { release } from './support/release.ts';

const address = 'applicant@company.test';
const evidence = sha256Hex('verified account');
type Fixture = ReturnType<typeof release>;
const token = (reply: Response, name = '__Host-uf-verification') =>
  reply.headers
    .getSetCookie()
    .find((v) => v.startsWith(name + '='))!
    .split(';')[0]!;
async function mail(
  j: Fixture,
  email: string,
  fields: Record<string, string>,
  realm: Realm = 'management',
  headers: Record<string, string> = {}
) {
  const sent = await j.request(realm, '/access?lang=tr', { email, ...fields }, '', headers);
  const bound = token(sent);
  const row = j.store.db.get<{ id: string; payload: string }>(
    "SELECT id,payload FROM letters WHERE reference=? AND state='queued'",
    [sha256Hex(bound.split('=')[1]!)]
  )!;
  const code = JSON.parse(j.store.open('mail/' + row.id, row.payload)).text.slice(0, 8);
  return { bound, code };
}
async function custodians(j: Fixture) {
  for (const s of j.staff) s.roles.push('custody');
  const a = await j.signIn('admin', 'alice@one.test');
  const b = await j.signIn('admin', 'bo@two.test');
  return { a, b };
}

test('Pilot stays invitation-only and opt-in proofs rotate across browsers with five attempts and a one minute cooldown', async (t) => {
  const pilot = release(t);
  assert.equal((await pilot.request('management', '/account')).status, 404);
  assert.equal((await pilot.request('management', '/access', { email: address, plan: 'team' })).status, 200);
  assert.equal(pilot.store.db.get('SELECT 1 FROM letters'), undefined);
  const j = release(t, true);
  const first = await mail(j, address, { plan: 'team' });
  await j.request('management', '/access', { action: 'resend' }, first.bound);
  assert.equal(j.store.db.all('SELECT id FROM letters').length, 1);
  j.advance(minute);
  const second = await mail(j, address, { plan: 'team' });
  const verify = (bound: string, code: string) => j.request('management', '/verify?lang=tr', { code }, bound);
  assert.equal((await verify(first.bound, first.code)).status, 401);
  for (let i = 0; i < 5; i++) assert.equal((await verify(second.bound, 'wrong')).status, 401);
  assert.equal((await verify(second.bound, second.code)).status, 401);
  j.advance(minute);
  const third = await mail(j, address, { plan: 'team' });
  const verified = await verify(third.bound, third.code);
  assert.equal(verified.headers.get('cache-control'), 'no-store');
  const rotated = token(verified);
  assert.notEqual(rotated, third.bound);
  const text = await verified.text();
  assert.match(text, /<svg/u);
  assert.match(text, /Elle kurulum/u);
  const key = /<code>([A-Z2-7]+)<\/code>/u.exec(text)![1]!;
  const code = totpCode(key, j.store.now);
  assert.equal((await verify(third.bound, code)).status, 401);
  const signed = await verify(rotated, code);
  assert.equal(signed.headers.get('location'), '/applications?lang=tr');
  assert.equal((await verify(rotated, code)).status, 401);
  assert.equal(j.store.db.get<{ locale: string }>('SELECT locale FROM admission_application')?.locale, 'tr');
  const cookie = token(signed, '__Host-uf-session');
  assert.equal((await j.request('admin', '/account', undefined, cookie)).status, 401);
  assert.equal((await j.request('management', '/account', undefined, cookie)).status, 200);
  j.store.config.operations = false;
  assert.equal((await j.request('management', '/', undefined, cookie)).status, 401);
  validateAccounts(j.store.db.raw);
});
test('Expired mail, idle and absolute sessions reject at their exact deadlines. Step-up preserves the original start', async (t) => {
  const j = release(t, true);
  const challenge = await mail(j, address, { plan: 'scale' });
  j.advance(10 * minute);
  assert.equal((await j.request('management', '/verify', { code: challenge.code }, challenge.bound)).status, 401);
  const customer = await j.signIn('management', address);
  const digest = sha256Hex(customer.token.split('=')[1]!);
  const start = j.store.now;
  j.advance(5 * minute);
  assert.equal(currentSession(j.store, customer.principal, digest, true), false);
  assert.equal((await customer.post('/account', { action: 'backup' })).status, 401);
  const fresh = await customer.post('/account', { action: 'verify', code: totpCode(customer.key, j.store.now) });
  assert.equal(fresh.status, 303);
  const cookie = token(fresh, '__Host-uf-session');
  assert.equal((await customer.get('/account')).status, 401);
  const get = () => j.request('management', '/account', undefined, cookie);
  while (j.store.now + 10 * minute < start + 480 * minute) {
    j.advance(10 * minute);
    assert.equal((await get()).status, 200);
  }
  j.advance(start + 480 * minute - j.store.now);
  assert.equal((await get()).status, 401);
  const second = await j.signIn('management', address, '', customer.key);
  j.advance(15 * minute);
  assert.equal((await second.get('/account')).status, 401);
  validateAccounts(j.store.db.raw);
});
test('Applicant recovery consumes one code, rotates the authenticator and revokes the original session before enrollment', async (t) => {
  const j = release(t, true);
  const user = await j.signIn('management', address);
  const response = await user.post('/account', { action: 'backup' });
  const recovery = /<code>([\w-]{43})<\/code>/u.exec(await response.text())![1]!;
  assert.equal((await user.post('/logout', {})).status, 303);
  j.advance(minute);
  const before = await j.signIn('management', address, '', user.key);
  j.advance(minute);
  const { bound, code } = await mail(j, address, { recover: '1' });
  assert.equal((await j.request('management', '/verify', { code, recovery: 'incorrect' }, bound)).status, 401);
  const reset = await j.request('management', '/verify', { code, recovery }, bound);
  const key = /<code>([A-Z2-7]+)<\/code>/u.exec(await reset.text())![1]!;
  assert.notEqual(key, user.key);
  assert.equal((await before.get('/account')).status, 401);
  j.advance(minute);
  const next = await mail(j, address, { recover: '1' });
  const retry = await j.request('management', '/verify', { code: next.code, recovery }, next.bound);
  const replacement = /<code>([A-Z2-7]+)<\/code>/u.exec(await retry.text())![1]!;
  assert.notEqual(replacement, key);
  assert.equal(
    (await j.request('management', '/verify', { code: totpCode(key, j.store.now) }, token(reset))).status,
    401
  );
  const confirm = await j.request('management', '/verify', { code: totpCode(replacement, j.store.now) }, token(retry));
  assert.equal(confirm.status, 303);
  assert.equal(j.store.db.get('SELECT 1 FROM account_recovery'), undefined);
  assert.equal((await j.request('management', '/verify', { code, recovery }, bound)).status, 401);
  const session = token(confirm, '__Host-uf-session');
  assert.match(await (await j.request('management', '/account', undefined, session)).text(), /Factors replaced/u);
  validateAccounts(j.store.db.raw);
});
test('Suspension and assisted recovery require live custodians. Ending the first vote blocks confirmation', async (t) => {
  const j = release(t, true);
  const { a, b } = await custodians(j);
  const user = await j.signIn('management', address);
  const command = { target: user.principal, evidence, action: 'recover' };
  assert.equal((await a.post('/account/custody', command)).status, 303);
  assert.equal((await a.post('/account/custody', command)).status, 403);
  assert.equal((await a.post('/account', { action: 'terminate' })).status, 303);
  assert.equal((await b.post('/account/custody', command)).status, 409);
  assert.equal((await user.get('/account')).status, 200);
  assert.equal((await b.post('/account/custody', { ...command, action: 'suspend' })).status, 303);
  assert.equal((await user.get('/account')).status, 401);
  j.advance(minute);
  const third = await j.signIn('admin', 'alice@one.test');
  for (const action of ['reinstate', 'recover']) {
    assert.equal((await b.post('/account/custody', { ...command, action })).status, 303);
    assert.equal((await third.post('/account/custody', { ...command, action })).status, 303);
  }
  assert.equal(principal(j.store, user.principal)?.status, 'recovery');
  const { bound, code } = await mail(j, address, { recover: '1' });
  const response = await j.request('management', '/verify', { code }, bound);
  assert.equal(response.status, 200);
  assert.equal((await user.get('/account')).status, 401);
  validateAccounts(j.store.db.raw);
});
for (const rotated of [false, true])
  test('Staff recovery requires both replacements, device rotated before custody = ' + rotated, async (t) => {
    const j = release(t, true);
    const { a, b } = await custodians(j);
    const person = {
      email: 'staff@two.test',
      name: 'Sam',
      factor: generateTotpSecret(),
      roles: ['review'] as ['review'],
      identity: 'sam',
      certificate: 'a'.repeat(64),
    };
    j.staff.push(person);
    const sign = async (recover: boolean) => {
      const headers = { 'x-uf-client': person.certificate };
      const { bound, code } = await mail(j, person.email, recover ? { recover: '1' } : {}, 'admin', headers);
      const challenge = await j.request('admin', '/verify', { code }, bound, headers);
      assert.doesNotMatch(await challenge.text(), /<svg|<code>[A-Z2-7]{32}/u);
      const result = await j.request(
        'admin',
        '/verify',
        { code: totpCode(person.factor, j.store.now) },
        token(challenge),
        headers
      );
      assert.equal(result.status, 303);
      return token(result, '__Host-uf-session');
    };
    const ledger = new Continuity(j.store, ':memory:', true);
    t.after(() => ledger.db.close());
    const original = await sign(false);
    if (rotated) person.certificate = 'b'.repeat(64);
    const target = j.store.db.get<{ id: string }>('SELECT id FROM principals WHERE email=?', [person.email])!.id;
    for (const staff of [a, b])
      assert.equal((await staff.post('/account/custody', { target, action: 'recover', evidence })).status, 303);
    j.advance(minute);
    person.certificate = 'b'.repeat(64);
    const pending = await j.request('admin', '/access', { email: person.email, recover: '1' }, '', {
      'x-uf-client': person.certificate,
    });
    assert.equal(
      j.store.db.get('SELECT 1 FROM letters WHERE reference=?', [sha256Hex(token(pending).split('=')[1]!)]),
      undefined
    );
    person.factor = generateTotpSecret();
    const cookie = await sign(true);
    assert.equal(
      (await j.request('admin', '/account', undefined, original, { 'x-uf-client': person.certificate })).status,
      401
    );
    assert.equal(
      (await j.request('admin', '/account', undefined, cookie, { 'x-uf-client': 'a'.repeat(64) })).status,
      403
    );
    assert.equal(
      (await j.request('admin', '/account', undefined, cookie, { 'x-uf-client': person.certificate })).status,
      200
    );
    validateAccounts(j.store.db.raw);
  });
test('Staff can restart an expired or quarantined replacement only after two fresh approvals', async (t) => {
  for (const restored of [false, true]) {
    const j = release(t, true);
    const { a, b } = await custodians(j);
    const person = {
      email: 'replacement@company.test',
      name: 'Reviewer',
      identity: 'reviewer',
      factor: generateTotpSecret(),
      certificate: 'a'.repeat(64),
      roles: ['review'] as ['review'],
    };
    j.staff.push(person);
    j.store.db.run("INSERT INTO principals VALUES('reviewer','admin',?,?,?)", [
      person.email,
      j.store.credential(person),
      -1,
    ]);
    const command = { target: 'reviewer', action: 'recover', evidence };
    for (const staff of [a, b]) assert.equal((await staff.post('/account/custody', command)).status, 303);
    person.factor = generateTotpSecret();
    person.certificate = 'b'.repeat(64);
    if (restored) {
      j.store.db.run('UPDATE account_recovery SET expires=0');
      j.advance(minute);
    } else j.advance(15 * minute);
    const first = await j.signIn('admin', 'alice@one.test');
    const second = await j.signIn('admin', 'bo@two.test');
    assert.equal(canRecover(j.store, command.target), false);
    assert.equal((await first.post('/account/custody', command)).status, 303);
    assert.equal(canRecover(j.store, command.target), false);
    assert.equal((await second.post('/account/custody', command)).status, 303);
    assert.equal(canRecover(j.store, command.target), true);
    person.certificate = 'a'.repeat(64);
    assert.equal(canRecover(j.store, command.target), false);
    validateAccounts(j.store.db.raw);
  }
});
test('Recovery retries keep the action and locale after invalid input and throttling', async (t) => {
  for (const realm of ['management', 'admin'] as const) {
    const j = release(t, true);
    for (const locale of ['en', 'tr']) {
      if (locale === 'tr') for (let i = 1; i < 15; i++) await j.request(realm, '/access', { email: 'invalid' });
      const reply = await j.request(realm, '/access?lang=' + locale, { email: 'invalid', recover: '1' });
      assert.equal(reply.status, locale === 'tr' ? 429 : 422);
      const html = await reply.text();
      assert.match(html, /name="recover" value="1"/u);
      assert.match(html, /name="email" value="invalid"/u);
      assert.match(html, /role="alert" tabindex="-1" autofocus/u);
      assert.ok(html.includes('action="/access?lang=' + locale + '"'));
      assert.ok(html.includes('href="/recover?lang=' + (locale === 'tr' ? 'en' : 'tr') + '"'));
    }
  }
});
test('The plan chooser describes the active capacity policy', async (t) => {
  const pilot = release(t);
  const env = release(t, true);
  assert.match(await (await pilot.request('management', '/signup')).text(), /per platform domain/u);
  assert.match(await (await env.request('management', '/signup')).text(), /shared across/u);
  assert.match(await (await env.request('management', '/signup?lang=tr')).text(), /ortak/u);
});

test('ending sessions preserves an applicant’s backup while custody actions require evidence and protect peers', async (t) => {
  const j = release(t, true);
  const { a, b } = await custodians(j);
  const user = await j.signIn('management', address);
  assert.equal((await user.post('/account', { action: 'backup' })).status, 200);
  assert.ok(canRecover(j.store, user.principal));
  assert.equal((await user.post('/account', { action: 'terminate' })).status, 303);
  assert.equal((await user.get('/account')).status, 401);
  assert.ok(canRecover(j.store, user.principal));
  assert.equal((await a.post('/account/custody', { target: user.principal, action: 'suspend' })).status, 422);
  assert.equal((await a.post('/account/custody', { target: b.principal, action: 'suspend', evidence })).status, 403);
  assert.equal((await b.get('/account')).status, 200);
  validateAccounts(j.store.db.raw);
});
