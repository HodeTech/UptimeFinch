import assert from 'node:assert/strict';
import test from 'node:test';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { PortalLogin, type Trust } from '../src/journey/federation.ts';
import { management } from '../src/journey/management.ts';
import { workforce } from '../src/journey/review.ts';
import { journey } from './support/journey.ts';
import { randomToken } from '../src/lib/crypto.ts';
import type { Hono } from 'hono';

const issuer = 'https://accounts.example.test';
async function provider(portal: Trust['portal'], account: string) {
  const origin = portal === 'customer' ? 'https://management.example.test' : 'https://admin.example.test';
  const login = portal === 'customer' ? '/signin' : '/staff/login';
  const assurance = portal === 'customer' ? 'mfa' : 'verified-webauthn';
  const trust: Trust = {
    portal,
    origin,
    clientId: portal,
    assurance,
    secret: randomToken(),
    server: {
      issuer,
      authorization_endpoint: issuer + '/auth',
      token_endpoint: issuer + '/token',
      jwks_uri: issuer + '/keys',
    },
    links: [{ account, subject: 'linked', expires: Date.now() + 60000 }],
  };
  const { privateKey, publicKey } = await generateKeyPair('RS256');
  const jwk = await exportJWK(publicKey);
  let params: URLSearchParams;
  let override: Record<string, unknown> = {};
  let outage = false;
  const auth = new PortalLogin(trust, async (url, options) => {
    if (outage) throw Error('synthetic-unavailable');
    if (url === issuer + '/keys') return Response.json({ keys: [{ ...jwk, kid: 'test' }] });
    assert.equal(url, issuer + '/token');
    const verifier = new URLSearchParams(String(options.body)).get('code_verifier');
    assert.ok(verifier);
    assert.equal(
      Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))).toString('base64url'),
      params.get('code_challenge')
    );
    const token = await new SignJWT({
      sub: 'linked',
      iss: issuer,
      aud: portal,
      email: 'same@example.test',
      email_verified: true,
      nonce: params.get('nonce'),
      acr: assurance,
      auth_time: Math.floor(Date.now() / 1000),
      ...override,
    })
      .setProtectedHeader({ alg: 'RS256', kid: 'test' })
      .setIssuedAt()
      .setExpirationTime('2m')
      .sign(privateKey);
    return Response.json({ access_token: randomToken(), token_type: 'Bearer', id_token: token });
  });
  async function begin(app: Hono, claims: Record<string, unknown> = {}, offline = false) {
    override = claims;
    outage = offline;
    const start = await app.request(origin + login + '?lang=tr&plan=scale');
    assert.equal(start.status, 303);
    params = new URL(start.headers.get('location')!).searchParams;
    assert.equal(params.get('redirect_uri'), origin + '/identity/callback');
    assert.equal(params.get('code_challenge_method'), 'S256');
    assert.equal(params.get('acr_values'), assurance);
    const cookie = start.headers.get('set-cookie')!;
    assert.match(cookie, /HttpOnly; Secure; SameSite=Lax/iu);
    const callback = (state = params.get('state')!) =>
      app.request(origin + '/identity/callback?code=synthetic&state=' + state, {
        headers: { cookie: cookie.split(';')[0]! },
      });
    return callback;
  }
  return { origin, login, auth, begin, trust };
}

function issued(response: Response) {
  assert.equal(response.headers.get('location'), '/identity/complete?lang=tr');
  const cookie = response.headers.getSetCookie().find((c) => c.includes('SameSite=Strict'));
  assert.ok(cookie && cookie.startsWith('__Host-') && cookie.includes('HttpOnly') && cookie.includes('Secure'));
  return cookie.split(';')[0]!;
}

test('A2 linked customer sign-in binds issuer, nonce, subject, assurance, plan, locale and one-use callback', async (t) => {
  const j = journey(t, true);
  const user = await j.register('ada@sample.test');
  const p = await provider('customer', user.owner);
  const app = management(j.apps, undefined, p.auth);
  assert.throws(() => workforce(j.desk, undefined, p.auth));
  assert.throws(() => new PortalLogin({ ...p.trust, links: [...p.trust.links, ...p.trust.links] }));
  assert.throws(
    () => new PortalLogin({ ...p.trust, server: { ...p.trust.server, jwks_uri: 'https://other.example.test/keys' } })
  );
  assert.equal((await app.request(p.origin + '/signup')).status, 404);
  assert.equal((await app.request(p.origin + p.login, { method: 'POST', headers: { origin: p.origin } })).status, 404);
  const retry = '/identity/retry?lang=tr';
  for (const bad of [
    { sub: 'new' },
    { nonce: 'other' },
    { iss: 'https://other.example.test' },
    { aud: 'workforce' },
    { acr: 'password' },
    { email_verified: false },
    { auth_time: 1 },
  ]) {
    assert.equal((await (await p.begin(app, bad))()).headers.get('location'), retry);
  }
  assert.equal((await (await p.begin(app))('wrong')).headers.get('location'), retry);
  assert.equal((await (await p.begin(app, {}, true))()).headers.get('location'), retry);
  const callback = await p.begin(app);
  const cookie = issued(await callback());
  assert.match((await callback()).headers.get('location')!, /retry/u);
  const session = j.auth.session(cookie.split('=')[1]!);
  assert.equal(session.subject, user.owner);
  assert.equal(j.auth.intent(session), 'scale');
  const resume = () => app.request(p.origin + '/resume?lang=tr', { headers: { cookie } });
  assert.equal((await resume()).headers.get('location'), '/applications?lang=tr');
  p.auth.revoke('linked');
  assert.equal((await resume()).status, 401);
});

test('A2 workforce requires the dedicated assurance and an active account outside recovery', async (t) => {
  const j = journey(t, true);
  const { first } = await j.workforce();
  const p = await provider('workforce', first.userId);
  const app = workforce(j.desk, undefined, p.auth);
  const callback = await p.begin(app, { acr: 'mfa' });
  assert.match((await callback()).headers.get('location')!, /retry/u);
  const cookie = issued(await (await p.begin(app))());
  const home = () => app.request(p.origin + '/staff', { headers: { cookie } });
  assert.equal((await home()).status, 200);
  assert.equal((await app.request(p.origin + '/staff/recover')).status, 404);
  j.desk.db.run('UPDATE staff_users SET recovery_pending=1 WHERE id=?', [first.userId]);
  assert.equal((await home()).status, 401);
  assert.match((await (await p.begin(app))()).headers.get('location')!, /retry/u);
});
