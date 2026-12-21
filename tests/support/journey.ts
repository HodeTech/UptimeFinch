import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createConfig } from '../../src/config.ts';
import { createRuntime } from '../../src/runtime.ts';
import { createPlatformRuntime, PLATFORM_SCOPE } from '../../src/platform-runtime.ts';
import { Database } from '../../src/db/database.ts';
import { randomToken, totpCode } from '../../src/lib/crypto.ts';
import { PLAN_CATALOG, type Plan } from '../../src/services/commercial.ts';
import { utcNow } from '../../src/services/registry.ts';
import { Identity, minute } from '../../src/journey/identity.ts';
import { service, Applications } from '../../src/journey/applications.ts';
import { Desk, reviewChannel, type Capability } from '../../src/journey/review.ts';
import { management } from '../../src/journey/management.ts';

export function journey(t: TestContext, https = false) {
  const root = mkdtempSync(join(tmpdir(), 'finch-journey-'));
  let now = Date.UTC(2026, 11, 1, 9);
  const clock = () => now;
  const advance = (ms: number) => {
    now += ms;
  };
  const runtime = createRuntime(createConfig({ staffOrigin: https ? 'https://management.example.test' : undefined, dataDir: join(root, 'customer'), clock, secret: randomToken() }));
  const platform = createPlatformRuntime(
    { ...(https ? { UPTIMEFINCH_PLATFORM_ORIGIN: 'https://admin.example.test', UPTIMEFINCH_PLATFORM_PROXY_PORT: '8788' } : {}),
      UPTIMEFINCH_PLATFORM_DATA_DIR: join(root, 'workforce'), UPTIMEFINCH_PLATFORM_SECRET: randomToken() },
    clock,
    async () => ({})
  );
  const history = new Database(join(root, 'history.db'), [], clock);
  const mail = new Map<string, string>();
  const auth = new Identity(runtime.stores, (_id, email, code) => {
    if (email.startsWith('held@')) throw new Error('test sink down');
    mail.set(email, code);
  });
  const apps = new Applications(auth, runtime.registry, history);
  const desk = new Desk(platform.access, reviewChannel(apps));
  const web = management(apps);
  t.after(() => {
    platform.close();
    history.close();
    runtime.delivery.close();
    runtime.stores.close();
    rmSync(root, { recursive: true, force: true });
  });
  const profile = (email: string, plan: Plan = 'team') => ({
    email,
    plan,
    name: 'Ada',
    company: 'Sample',
    zone: 'Europe/Istanbul',
    catalog: PLAN_CATALOG,
  });
  async function register(email: string, plan: Plan = 'team') {
    const password = randomToken();
    const token = await auth.enter(email, password, 'browser', profile(email, plan));
    assert.ok(token);
    const setup = auth.session(auth.prove(auth.session(token), mail.get(email)!, 'browser').token);
    const secret = auth.setup(setup);
    const result = auth.prove(setup, totpCode(secret, now), 'browser');
    return { owner: setup.subject, secret, password, ...result };
  }
  function submit(owner: string, domain: string, extra = false) {
    const id = apps.create(owner);
    const draft = apps.get(id, owner);
    const manifest = JSON.parse(draft.manifest);
    if (extra) manifest.components.push(service('search', 'Search', 'Arama', 'manual', ''));
    apps.save(
      owner,
      id,
      draft.version,
      { ...draft, domain, host: 'status.' + domain, manifest: JSON.stringify(manifest) },
      4
    );
    const a = apps.get(id, owner);
    apps.submit(owner, id, a.version, a.digest);
    return apps.get(id, owner);
  }
  async function workforce() {
    const org = PLATFORM_SCOPE.orgId;
    desk.db.run('INSERT INTO organizations VALUES(?,?,?)', [org, org, utcNow(clock)]);
    const users = await platform.access.bootstrap(org, [
      { email: 'first@uf.test', displayName: 'First' },
      { email: 'second@uf.test', displayName: 'Second' },
    ]);
    const tokens: string[] = [];
    async function session(i: number, roles: Capability[]) {
      const user = users[i]!;
      const ch = await platform.access.beginLogin(user.email, user.password);
      const result = platform.access.finishLogin(ch.challenge, ch.csrf, totpCode(user.totpSecret, now));
      tokens[i] = result.token;
      const grant = result.session;
      advance(minute);
      platform.access.reverify(grant, totpCode(user.totpSecret, now));
      for (const role of roles)
        desk.db.run('INSERT INTO capabilities VALUES(?,?,?)', [grant.userId, role, now + 60 * minute]);
      return grant;
    }
    return {
      tokens,
      code: (index: number) => totpCode(users[index]!.totpSecret, now),
      first: await session(0, ['review', 'trial', 'support']),
      second: await session(1, ['approve', 'trial', 'finance']),
    };
  }
  return { advance, clock, apps, web, auth, desk, runtime, mail, profile, register, submit, workforce };
}
