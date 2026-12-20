import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createConfig } from '../src/config.ts';
import { parseOnboardingManifest } from '../src/integrations/onboarding.ts';
import { randomToken, sha256Hex, totpCode } from '../src/lib/crypto.ts';
import { createPlatformRuntime, PLATFORM_SCOPE } from '../src/platform-runtime.ts';
import { createRuntime } from '../src/runtime.ts';
import { PublishedBindings } from '../src/services/bindings.ts';
import { utcNow } from '../src/services/registry.ts';
import type { StaffAccess } from '../src/services/staff.ts';
import { createPlatformApp } from '../src/web/platform.ts';
import { createPublicApp } from '../src/web/public.ts';
import { createStaffApp } from '../src/web/staff.ts';

test('workforce and customer portals rehearse private setup through separate sessions and review', async (t) => {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'statustide-commercial-portal-'));
  const clock = () => Date.UTC(2026, 11, 1, 10);
  const config = createConfig({ dataDir, clock, secret: randomToken(), staffOrigin: 'http://management.statustide.localhost:8787' });
  const runtime = createRuntime(config);
  const platform = createPlatformRuntime(config, { STATUSTIDE_PLATFORM_SECRET: randomToken() });
  t.after(() => {
    platform.close();
    runtime.delivery.close();
    runtime.stores.close();
    rmSync(dataDir, { recursive: true, force: true });
  });
  const backOffice = createPlatformApp(platform);
  const customer = createStaffApp(runtime.stores, runtime.staff, runtime.editorial, runtime.controls, runtime.evaluator,
    runtime.numeric, runtime.delivery, runtime.domains, runtime.archives, runtime.retirement);
  const reader = createPublicApp(config, new PublishedBindings(config.publicBindingsDir, clock));
  const adminOrigin = platform.access.stores.config.staffOrigin;
  const customerOrigin = config.staffOrigin;
  const db = platform.access.stores.registry;
  db.run('INSERT INTO organizations VALUES (?,?,?)', [PLATFORM_SCOPE.orgId, 'Workforce', utcNow(clock)]);
  const accounts = (name: string) => [
    { email: `one@${name}.example`, displayName: 'First local operator' },
    { email: `two@${name}.example`, displayName: 'Second local operator' },
  ] as const;
  const [initiator, reviewer] = await platform.access.bootstrap(PLATFORM_SCOPE.orgId, accounts('platform'));
  assert.ok(initiator && reviewer);
  async function login(access: StaffAccess, account: typeof initiator) {
    assert.ok(account);
    const challenge = await access.beginLogin(account.email, account.password);
    return access.finishLogin(challenge.challenge, challenge.csrf, totpCode(account.totpSecret, clock() - 30_000));
  }
  const author = await login(platform.access, initiator);
  const approver = await login(platform.access, reviewer);
  const file = readFileSync(new URL('../fixtures/onboarding/relavium.json', import.meta.url), 'utf8');
  const manifest = parseOnboardingManifest(file);
  const digest = sha256Hex(JSON.stringify(manifest));
  const auth = (origin: string, name: string, token: string) => ({ origin, cookie: `${name}=${token}` });
  const actor = auth(adminOrigin, 'statustide-platform-local', author.token);
  const verifier = auth(adminOrigin, 'statustide-platform-local', approver.token);
  const url = `${adminOrigin}/staff/setup/review-case`;
  runtime.registry.addPlacementSlot('fixture-capacity');
  const saved = await backOffice.request(`${adminOrigin}/staff/setup`, { method: 'POST', headers: actor, body: new URLSearchParams({
    csrf: author.session.csrf, reference: 'review-case', manifest: file,
  }) });
  assert.equal(saved.status, 303);
  const details = await backOffice.request(url, { headers: verifier });
  assert.equal(details.headers.get('cache-control'), 'no-store');
  assert.match(await details.text(), /Approve and prepare workspace/u);
  const approve = (headers: Record<string, string>, csrf: string) => backOffice.request(url, { method: 'POST', headers,
    body: new URLSearchParams({ csrf, verified: 'yes', digest, code: totpCode(reviewer.totpSecret, clock()) }),
  });
  assert.equal((await approve(actor, author.session.csrf)).status, 403);
  assert.equal((await approve({ ...verifier, origin: customerOrigin }, approver.session.csrf)).status, 403);
  assert.equal((await approve(verifier, approver.session.csrf)).status, 303);
  assert.equal((await approve(verifier, approver.session.csrf)).status, 303);
  assert.match(await (await backOffice.request(url, { headers: verifier })).text(), /Private workspace ready/u);
  runtime.flushProjections();
  assert.equal((await reader.request(`http://${manifest.page.hostname}/`)).status, 404);

  const [account] = await runtime.staff.bootstrapOrganization(manifest.scope.orgId, accounts('customer'));
  const owner = await login(runtime.staff, account);
  const ownerHeaders = auth(customerOrigin, 'statustide-local', owner.token);
  const pageId = runtime.stores.environment(manifest.scope.envId).get<{ id: string }>('SELECT id FROM pages')?.id;
  assert.ok(pageId);
  const setup = `${customerOrigin}/staff/pages/${manifest.scope.envId}/${pageId}/setup?lang=tr`;
  assert.equal((await customer.request(setup, { headers: auth(customerOrigin, 'statustide-local', approver.token) })).status, 401);
  assert.equal((await backOffice.request(url, { headers: auth(adminOrigin, 'statustide-platform-local', owner.token) })).status, 401);
  const initial = await customer.request(setup, { headers: ownerHeaders });
  assert.match(await initial.text(), /Entegrasyon kurulumu/u);
  const save = (data: string, revision: string) => customer.request(setup, { method: 'POST', headers: ownerHeaders,
    body: new URLSearchParams({ csrf: owner.session.csrf, manifest: data, revision }),
  });
  assert.equal((await save(file, '0')).status, 303);
  const revised = structuredClone(manifest);
  revised.components[0]!.labels.en = 'New synthetic name';
  const conflict = await save(JSON.stringify(revised), '0');
  assert.equal(conflict.status, 409);
  assert.match(await conflict.text(), /New synthetic name/u);
  assert.equal((await save(JSON.stringify(revised), '1')).status, 303);
  assert.match(await (await customer.request(setup, { headers: ownerHeaders })).text(), /Ad değişikliği/u);
  const wrong = { ...manifest, scope: { ...manifest.scope, orgId: 'different-tenant' } };
  assert.equal((await save(JSON.stringify(wrong), '2')).status, 422);
});
