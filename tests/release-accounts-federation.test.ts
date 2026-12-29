import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { isoCBOR } from '@simplewebauthn/server/helpers';
import { generateTotpSecret, randomToken, sha256Hex } from '../src/lib/crypto.ts';
import { minute, origins } from '../src/release/core.ts';
import { validateAccounts, type Realm, type AccountIssuer } from '../src/release/accounts/schema.ts';
import { release } from './support/release.ts';

const address = 'applicant@company.test';
type Fixture = ReturnType<typeof release>;
const token = (reply: Response, name = '__Host-uf-session') =>
  reply.headers
    .getSetCookie()
    .find((v) => v.startsWith(name + '='))!
    .split(';')[0]!;

async function issuer(j: Fixture, realm: Realm) {
  const { privateKey, publicKey } = await generateKeyPair('RS256');
  const key = await exportJWK(publicKey);
  const issuer = 'https://' + realm + '.example.test';
  const assurance = realm === 'admin' ? 'staff-device' : 'customer-mfa';
  let redirect: URLSearchParams;
  let claims: Record<string, unknown> = {};
  let offline = false;
  const trust: AccountIssuer = {
    clientId: realm,
    secret: randomToken(),
    assurance,
    server: {
      issuer,
      authorization_endpoint: issuer + '/authorize',
      token_endpoint: issuer + '/token',
      jwks_uri: issuer + '/key',
    },
    transport: async (url, options) => {
      if (offline) throw Error('synthetic outage');
      if (url === issuer + '/key') return Response.json({ keys: [{ ...key, kid: 'one' }] });
      assert.equal(url, issuer + '/token');
      const challenge = redirect.get('code_challenge');
      const verifier = new URLSearchParams(String(options.body)).get('code_verifier');
      assert.ok(verifier);
      assert.equal(Buffer.from(sha256Hex(verifier), 'hex').toString('base64url'), challenge);
      const jwt = await new SignJWT({
        iss: issuer,
        sub: 'linked-subject',
        aud: realm,
        email: address,
        email_verified: true,
        nonce: redirect.get('nonce'),
        acr: assurance,
        auth_time: Math.floor(j.store.now / 1000),
        ...claims,
      })
        .setProtectedHeader({ alg: 'RS256', kid: 'one' })
        .setIssuedAt()
        .setExpirationTime('2m')
        .sign(privateKey);
      return Response.json({ access_token: randomToken(), token_type: 'Bearer', id_token: jwt });
    },
  };
  async function begin(override: Record<string, unknown> = {}, outage = false) {
    claims = override;
    offline = outage;
    const start = await j.request(realm, '/identity/start?lang=tr' + (realm === 'management' ? '&plan=team' : ''));
    assert.equal(start.status, 303);
    redirect = new URL(start.headers.get('location')!).searchParams;
    assert.equal(redirect.get('redirect_uri'), origins[realm] + '/identity/callback');
    const bound = token(start, '__Host-uf-correlation');
    return (headers: Record<string, string> = {}, state = redirect.get('state')) =>
      j.request(realm, '/identity/callback?code=offline&state=' + state, undefined, bound, headers);
  }
  return { trust, begin };
}
test('Signed OIDC at both release origins resolves only reviewed subjects despite the same email. Staff still need device proof', async (t) => {
  const j = release(t, true);
  j.advance(Date.now() - j.store.now);
  const customer = await issuer(j, 'management');
  const staff = await issuer(j, 'admin');
  j.store.config.accounts = { management: customer.trust, admin: staff.trust };
  for (const p of j.staff) p.roles.push('custody');
  const a = await j.signIn('admin', 'alice@one.test');
  const b = await j.signIn('admin', 'bo@two.test');
  const user = await j.signIn('management', address);
  const employee = {
    email: 'workforce@company.test',
    name: 'Staff',
    factor: generateTotpSecret(),
    roles: ['review'] as ['review'],
    identity: 'employee',
    certificate: 'd'.repeat(64),
  };
  j.staff.push(employee);
  j.store.db.run("INSERT INTO principals VALUES('staff-id','admin',?,?,?)", [
    employee.email,
    j.store.credential(employee),
    -1,
  ]);
  const failure = async (r: Response) => {
    assert.match(r.headers.get('location')!, /^\/identity\/retry\?lang=tr/u);
    assert.doesNotMatch(r.headers.get('set-cookie')!, /__Host-uf-session=/u);
  };
  await failure(await (await customer.begin())());
  for (const target of [user.principal, 'staff-id']) {
    const request = { target, action: 'migrate', subject: 'linked-subject', evidence: sha256Hex(target) };
    for (const actor of [a, b]) assert.equal((await actor.post('/account/custody', request)).status, 303);
  }
  assert.equal((await user.get('/account')).status, 401);
  await failure(await (await customer.begin())({}, 'invalid-state'));
  const pending = await customer.begin();
  j.store.onHold = () => true;
  assert.equal((await j.request('management', '/identity/start')).status, 503);
  assert.equal((await pending()).status, 503);
  j.store.onHold = () => false;
  for (const bad of [
    { sub: 'unmapped' },
    { email_verified: false },
    { iss: staff.trust.server.issuer },
    { aud: 'admin' },
    { acr: 'password' },
    { nonce: 'other' },
  ])
    await failure(await (await customer.begin(bad))());
  await failure(await (await customer.begin({}, true))());
  await failure(await (await staff.begin())());
  const headers = { 'x-uf-client': employee.certificate };
  const workforce = token(await (await staff.begin())(headers));
  assert.equal((await j.request('admin', '/account', undefined, workforce, headers)).status, 200);
  assert.equal((await j.request('management', '/account', undefined, workforce)).status, 401);
  const callback = await customer.begin();
  const result = await callback();
  const cookie = result.headers.getSetCookie().find((v) => v.startsWith('__Host-uf-session='))!;
  for (const flag of ['Secure', 'HttpOnly', 'SameSite=Strict', 'Path=/']) assert.ok(cookie.includes(flag));
  const customerSession = token(result);
  assert.match(result.headers.get('location')!, /^\/identity\/complete\?lang=tr&resume=1$/u);
  assert.equal((await callback()).headers.get('location'), '/identity/retry?lang=en');
  const account = () => j.request('management', '/account', undefined, customerSession);
  const preferences = await j.request('management', '/settings', undefined, customerSession);
  assert.equal(preferences.status, 200);
  assert.match(await preferences.text(), /Organization sign-in/u);
  const linked = await account();
  assert.equal(linked.status, 200);
  assert.doesNotMatch(await linked.text(), /action="\/account\/passkey"/u);
  const session = j.store.db.get<{ csrf: string }>('SELECT csrf FROM sessions WHERE principal=?', [user.principal])!;
  assert.equal((await j.request('management', '/account/passkey', { csrf: session.csrf, action: 'register' }, customerSession)).status, 403);
  customer.trust.server = { ...customer.trust.server, issuer: 'https://changed.example.test' };
  assert.equal((await account()).status, 401);
  j.advance(minute);
  await j.request('management', '/access', { email: address });
  assert.equal(j.store.db.get("SELECT 1 FROM letters WHERE state='queued'"), undefined);
  validateAccounts(j.store.db.raw);
});

test('Two custodians can replace a linked staff device only through its reviewed OIDC subject', async (t) => {
  const j = release(t, true);
  j.advance(Date.now() - j.store.now);
  const staff = await issuer(j, 'admin');
  j.store.config.accounts = { admin: staff.trust };
  for (const p of j.staff) p.roles.push('custody');
  const a = await j.signIn('admin', 'alice@one.test');
  const b = await j.signIn('admin', 'bo@two.test');
  const employee = {
    email: 'replacement@company.test',
    name: 'Reviewer',
    factor: generateTotpSecret(),
    roles: ['review'] as ['review'],
    identity: 'reviewer',
    certificate: 'a'.repeat(64),
  };
  j.staff.push(employee);
  const { db } = j.store;
  db.run("INSERT INTO principals VALUES('reviewer','admin',?,?,?)", [employee.email, j.store.credential(employee), -1]);
  const command = { target: 'reviewer', evidence: sha256Hex('staff custody'), action: 'recover' };
  const decide = async (action: 'migrate' | 'recover') => {
    const request = action === 'migrate' ? { ...command, action, subject: 'linked-subject' } : command;
    for (const actor of [a, b]) assert.equal((await actor.post('/account/custody', request)).status, 303);
  };
  await decide('migrate');
  const original = { 'x-uf-client': employee.certificate };
  const oldSession = token(await (await staff.begin())(original));
  const link = () => db.get("SELECT * FROM account_link WHERE principal='reviewer'");
  const before = link();
  const started = await staff.begin();
  await decide('recover');
  assert.equal((await j.request('admin', '/account', undefined, oldSession, original)).status, 401);
  const denied = async (reply: Response) => {
    assert.match(reply.headers.get('location')!, /^\/identity\/retry/u);
    assert.doesNotMatch(reply.headers.get('set-cookie')!, /__Host-uf-session=/u);
    assert.ok(db.get("SELECT 1 FROM account_recovery WHERE principal='reviewer'"));
  };
  await denied(await started(original));
  await denied(await (await staff.begin())(original));
  employee.certificate = 'b'.repeat(64);
  const replacement = { 'x-uf-client': employee.certificate };
  await denied(await (await staff.begin())(replacement));
  employee.factor = generateTotpSecret();
  await denied(await (await staff.begin())(original));
  await denied(await (await staff.begin({ sub: 'other' }))(replacement));
  employee.identity = 'other';
  await denied(await (await staff.begin())(replacement));
  employee.identity = 'reviewer';
  await j.request('admin', '/access', { email: employee.email, recover: '1' }, '', replacement);
  assert.equal(db.get("SELECT 1 FROM letters WHERE state='queued'"), undefined);
  const session = token(await (await staff.begin())(replacement));
  assert.equal((await j.request('admin', '/account', undefined, session, replacement)).status, 200);
  assert.equal((await j.request('admin', '/account', undefined, session, original)).status, 403);
  assert.equal(db.get("SELECT 1 FROM account_recovery WHERE principal='reviewer'"), undefined);
  assert.ok(db.get("SELECT 1 FROM events WHERE entity='reviewer' AND action='recovery_completed'"));
  assert.deepEqual(link(), before);
  validateAccounts(db.raw);

  // A link expiring mid-handoff needs separate renewal and recovery decisions.
  db.run("UPDATE account_link SET expires=? WHERE principal='reviewer'", [j.store.now + minute]);
  await decide('recover');
  employee.certificate = 'c'.repeat(64);
  employee.factor = generateTotpSecret();
  const renewed = { 'x-uf-client': employee.certificate };
  j.advance(minute);
  await denied(await (await staff.begin())(renewed));
  await decide('migrate');
  await denied(await (await staff.begin())(renewed));
  await decide('recover');
  const final = token(await (await staff.begin())(renewed));
  assert.equal((await j.request('admin', '/account', undefined, final, renewed)).status, 200);
  validateAccounts(db.raw);
});

test('WebAuthn verifies a synthetic registration and signed assertion under the current session and origin', async (t) => {
  const j = release(t, true);
  const user = await j.signIn('management', address);
  const origin = origins.management;
  const rpHash = Buffer.from(sha256Hex(new URL(origin).hostname), 'hex');
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const jwk = publicKey.export({ format: 'jwk' });
  const key = isoCBOR.encode(
    new Map<number, number | Uint8Array>([
      [1, 2],
      [3, -7],
      [-1, 1],
      [-2, Buffer.from(jwk.x!, 'base64url')],
      [-3, Buffer.from(jwk.y!, 'base64url')],
    ])
  );
  const id = randomToken();
  const bytes = Buffer.from(id, 'base64url');
  const data = Buffer.concat([
    rpHash,
    Buffer.from([0x45, 0, 0, 0, 0]),
    Buffer.alloc(16),
    Buffer.from([0, bytes.length]),
    bytes,
    key,
  ]);
  const attestationObject = Buffer.from(
    isoCBOR.encode(
      new Map<string, string | Uint8Array | Map<string, string>>([
        ['fmt', 'none'],
        ['attStmt', new Map()],
        ['authData', data],
      ])
    )
  ).toString('base64url');
  const start = async (action: string) => {
    const reply = await user.post('/account/passkey', { action });
    assert.equal(reply.status, 200);
    return /name="challenge" value="([\w-]+)"/u.exec(await reply.text())![1]!;
  };
  const answer = (purpose: string, challenge: string, response: object) =>
    user.post('/account/passkey/finish', {
      purpose,
      challenge,
      response: JSON.stringify({ id, rawId: id, type: 'public-key', clientExtensionResults: {}, response }),
    });
  const register = await start('register');
  const registration = await answer('register', register, {
    attestationObject,
    clientDataJSON: Buffer.from(
      JSON.stringify({
        type: 'webauthn.create',
        origin,
        challenge: register,
      })
    ).toString('base64url'),
  });
  assert.equal(registration.status, 303);
  assert.match(await (await user.get('/account')).text(), /Remove passkey/u);
  j.advance(6 * minute);
  const stale = await (await user.get('/account')).text();
  assert.match(stale, /Verify with passkey/u);
  assert.match(stale, /Verify again to add or remove/u);
  assert.doesNotMatch(stale, /Remove passkey|Add a passkey/u);
  const assertion = async (challenge: string, site: string, flags = 5) => {
    const client = Buffer.from(JSON.stringify({ type: 'webauthn.get', origin: site, challenge }));
    const assertionData = Buffer.concat([rpHash, Buffer.from([flags, 0, 0, 0, 1])]);
    const signature = sign('sha256', Buffer.concat([assertionData, Buffer.from(sha256Hex(client), 'hex')]), privateKey);
    return answer('verify', challenge, {
      clientDataJSON: client.toString('base64url'),
      authenticatorData: assertionData.toString('base64url'),
      signature: signature.toString('base64url'),
    });
  };
  // The first submission checks the other portal. The second checks one-use consumption only.
  const challenge = await start('verify');
  assert.equal((await assertion(challenge, origins.admin)).status, 401);
  assert.equal((await assertion(challenge, origin)).status, 401);
  assert.equal((await assertion(await start('verify'), origin, 1)).status, 401);
  const signed = await assertion(await start('verify'), origin);
  assert.equal(signed.status, 303);
  assert.equal((await user.get('/account')).status, 401);
  assert.equal((await j.request('management', '/account', undefined, token(signed))).status, 200);
  assert.equal(j.store.db.get<{ counter: number }>('SELECT counter FROM account_passkey')?.counter, 1);
  validateAccounts(j.store.db.raw);
});
