import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { Store, origins, type Surface, type Staff } from '../../src/release/core.ts';
import { generateTotpSecret, randomToken, totpCode, sha256Hex } from '../../src/lib/crypto.ts';
import { portals } from '../../src/release/app.ts';
import { deliver } from '../../src/release/mail.ts';
export function release(t: TestContext, operations = false, file = ':memory:') {
  let now = Date.UTC(2026, 11, 21);
  const staff: Staff[] = [
    { name: 'Alice', email: 'alice@one.test', factor: generateTotpSecret(), roles: ['sales', 'review'] },
    {
      name: 'Bo',
      email: 'bo@two.test',
      factor: generateTotpSecret(),
      roles: ['support', 'integrations', 'promotions', 'revokePromotions', 'review', 'operations'],
    },
  ];
  const store = new Store(
    file,
    {
      staff,
      operations: operations || undefined,
      customers: ['owner', 'other', 'customer'].flatMap((name) =>
        Object.entries({
          'example.com': 'owner',
          'example.org': 'owner',
          'example.net': 'owner',
          'second.example.org': 'other',
        }).map(([domain, designated]) => ({
          access: name === designated ? ('owner' as const) : ('member' as const),
          customer: 'company',
          platform: domain,
          email: name + '@one.test',
          domain,
        }))
      ),
      secret: randomToken(),
      from: 'notifications@uf.test',
    },
    () => now
  );
  store.rehearsalHolds = []; // Rehearse every offer independently of the reviewed build policy.
  t.after(() => store.db.close());
  const apps = portals(store);
  function request(
    surface: Surface,
    path: string,
    fields?: Record<string, string>,
    cookie = '',
    overrides: Record<string, string> = {}
  ) {
    const origin = origins[surface];
    return Promise.resolve(
      apps[surface].request(origin + path, {
        headers: { origin, cookie, 'x-real-ip': '192.0.2.1', ...overrides },
        ...(fields ? { method: 'POST', body: new URLSearchParams(fields) } : {}),
      })
    );
  }
  async function signIn(
    surface: 'management' | 'admin',
    email: string,
    plan = surface === 'management' ? 'team' : '',
    previousKey?: string,
    intent = ''
  ) {
    const enter = await request(surface, '/access', { email, plan, intent });
    assert.equal(enter.status, 200);
    const bound = enter.headers.get('set-cookie')!.split(';')[0]!;
    let code = '';
    for (let n = 0; n < 30 && !code; n++) {
      const result = await deliver(store, async (_id, body) => {
        const envelope = JSON.parse(body);
        if (envelope.to[0] === email && /^\d{8}\n/u.test(envelope.text)) code = envelope.text.slice(0, 8);
        return 'accepted';
      });
      assert.notEqual(result, 'idle');
    }
    assert.ok(code);
    const challenge = await request(surface, '/verify', { code }, bound);
    assert.equal(challenge.status, 200);
    const key =
      surface === 'admin'
        ? store.person(email)!.factor
        : (previousKey ?? (await challenge.text()).match(/<code>([A-Z2-7]+)<\/code>/u)![1]!);
    const verified = challenge.headers.get('set-cookie')?.split(';')[0] || bound;
    const answer = await request(surface, '/verify', { code: totpCode(key, now) }, verified);
    assert.equal(answer.status, 303);
    const token = answer.headers
      .getSetCookie()
      .find((v) => v.startsWith('__Host-uf-session='))!
      .split(';')[0]!;
    const session = store.db.get<{ principal: string; csrf: string }>('SELECT * FROM sessions WHERE digest=?', [
      sha256Hex(token.split('=')[1]!),
    ])!;
    const post = (path: string, values: Record<string, string>) =>
      request(surface, path, { csrf: session.csrf, ...values }, token);
    const get = (path: string) => request(surface, path, undefined, token);
    return { post, get, token, key, ...session };
  }
  return {
    request,
    store,
    staff,
    signIn,
    apps,
    advance: (ms: number) => {
      now += ms;
    },
  };
}
