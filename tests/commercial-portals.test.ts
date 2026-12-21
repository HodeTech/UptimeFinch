import { once } from 'node:events';
import { servePlacement } from '../src/services/placement.ts';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createConfig } from '../src/config.ts';
import { MINUTE_MS } from '../src/domain/time.ts';
import { parseOnboardingManifest, preparePrivateEvidence } from '../src/integrations/onboarding.ts';
import { submitPrivateEvidence } from '../src/integrations/private-evidence.ts';
import { generateTotpSecret, randomToken, sha256Hex, totpCode } from '../src/lib/crypto.ts';
import { createPlatformRuntime, PLATFORM_SCOPE } from '../src/platform-runtime.ts';
import { createRuntime } from '../src/runtime.ts';
import { PublishedBindings } from '../src/services/bindings.ts';
import { BulletinPublisher } from '../src/services/bulletin.ts';
import { utcNow } from '../src/services/registry.ts';
import type { StaffAccess } from '../src/services/staff.ts';
import { createPlatformApp } from '../src/web/platform.ts';
import { createPublicApp } from '../src/web/public.ts';
import { createStaffApp } from '../src/web/staff.ts';

test('workforce and customer portals rehearse private setup through separate sessions and review', async (t) => {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'uptimefinch-commercial-portal-'));
  let now = Date.UTC(2026, 11, 1, 10);
  const clock = () => now;
  const config = createConfig({ dataDir, clock, secret: randomToken(), staffOrigin: 'http://localhost:8787' });
  const runtime = createRuntime(config);
  const socket = path.join(dataDir, 'p.sock');
  const listener = servePlacement(socket, runtime.registry);
  t.after(() => listener.close());
  await once(listener, 'listening');
  assert.throws(() => servePlacement(socket, runtime.registry), /already exists/u);
  const platform = createPlatformRuntime({ UPTIMEFINCH_PLATFORM_SECRET: randomToken(),
    UPTIMEFINCH_PLATFORM_DATA_DIR: path.join(dataDir, 'private'), UPTIMEFINCH_PLACEMENT_SOCKET: socket }, clock);
  t.after(() => {
    platform.close();
    runtime.delivery.close();
    runtime.stores.close();
    rmSync(dataDir, { recursive: true, force: true });
  });
  const backOffice = createPlatformApp(platform);
  const customer = createStaffApp(runtime.stores, runtime.staff, runtime.editorial, runtime.controls, runtime.evaluator,
    runtime.numeric, runtime.delivery, runtime.domains, runtime.archives, runtime.retirement);
  const reader = createPublicApp(config, new PublishedBindings(config.publicBindingsDir, clock), runtime.consent);
  const adminOrigin = platform.access.stores.config.staffOrigin;
  const customerOrigin = config.staffOrigin;
  const db = platform.access.stores.registry;
  db.run('INSERT INTO organizations VALUES (?,?,?)', [PLATFORM_SCOPE.orgId, 'Workforce', utcNow(clock)]);
  const accounts = (name: string) => [
    { email: `one@${name}.example`, displayName: 'First local operator' },
    { email: `two@${name}.example`, displayName: 'Second local operator' },
  ] as const;
  const [initiator, reviewer, custodian] = await platform.access.bootstrapLocalCustody(PLATFORM_SCOPE.orgId,
    [...accounts('platform'), { email: 'three@platform.example', displayName: 'Custodian' }], true, () => {});
  assert.ok(initiator && reviewer && custodian);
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
  const actor = auth(adminOrigin, 'uptimefinch-platform-local', author.token);
  const verifier = auth(adminOrigin, 'uptimefinch-platform-local', approver.token);
  const url = `${adminOrigin}/staff/setup/review-case`;
  const helper = await login(platform.access, custodian);
  const helperHeaders = auth(adminOrigin, 'uptimefinch-platform-local', helper.token);
  platform.access.assignRecovery(initiator.id, [reviewer.id, custodian.id]);
  const landing = await backOffice.request(`${adminOrigin}/staff?lang=tr`, { headers: helperHeaders });
  assert.equal(landing.headers.get('location'), '/staff/custody/claim?lang=tr');
  const claim = adminOrigin + landing.headers.get('location');
  assert.match(await (await backOffice.request(claim, { headers: helperHeaders })).text(), /Kodumu al/u);
  assert.equal((await backOffice.request(claim, { method: 'POST', headers: helperHeaders, body: new URLSearchParams({
    csrf: helper.session.csrf, code: totpCode(custodian.totpSecret, now), subject: initiator.id,
  }) })).status, 200);
  assert.equal((await backOffice.request(url, { headers: helperHeaders })).status, 403);
  runtime.registry.addPlacementSlot('fixture-capacity');
  const reserved = structuredClone(manifest);
  reserved.page.hostname = config.serviceHost;
  const rejected = await backOffice.request(`${adminOrigin}/staff/setup`, { method: 'POST', headers: actor, body: new URLSearchParams({
    csrf: author.session.csrf, reference: 'reserved-host', manifest: JSON.stringify(reserved),
  }) });
  assert.equal(rejected.status, 422);
  const restored = await rejected.text();
  assert.match(restored, /reserved-host/u);
  assert.doesNotMatch(restored, /href="\?lang=tr"/u);
  assert.equal(db.get('SELECT id FROM platform_setup_requests'), undefined);
  const expired = await backOffice.request(`${adminOrigin}/staff/setup?lang=tr`, { method: 'POST', headers: { origin: adminOrigin },
    body: new URLSearchParams({ reference: 'draft-case', manifest: '<draft>', password: 'never-render', csrf: 'never-render' }) });
  assert.equal(expired.status, 401);
  const expiredHtml = await expired.text();
  assert.match(expiredHtml, /Tekrar giriş yapın[\s\S]*&lt;draft&gt;/u);
  assert.doesNotMatch(expiredHtml, /never-render/u);
  const saved = await backOffice.request(`${adminOrigin}/staff/setup`, { method: 'POST', headers: actor, body: new URLSearchParams({
    csrf: author.session.csrf, reference: 'review-case', manifest: file,
  }) });
  assert.equal(saved.status, 303);
  const reviewTr = await backOffice.request(`${url}?lang=tr`, { headers: verifier });
  assert.match(await reviewTr.text(), /Onayla ve çalışma alanını hazırla/u);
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
  assert.equal((await backOffice.request(`${adminOrigin}/staff/setup?reference=review-case`, { headers: verifier })).headers.get('location'),
    '/staff/setup/review-case');
  assert.deepEqual(db.all<{ action: string }>("SELECT action FROM audit_events WHERE target_id='review-case' ORDER BY rowid").map(({ action }) => action),
    ['setup.request', 'setup.approve', 'setup.place']);
  const evidence = preparePrivateEvidence(runtime.registry, runtime.intake, runtime.audit, 'review-case', manifest);
  now = evidence.activeFrom + MINUTE_MS;
  const firstSignal = await submitPrivateEvidence(runtime.registry, runtime.intake, evidence, evidence.activeFrom);
  assert.equal(firstSignal.stored, evidence.registrations.length);
  const replay = preparePrivateEvidence(runtime.registry, runtime.intake, runtime.audit, 'review-case', manifest);
  assert.deepEqual(replay.credentials, evidence.credentials);
  const secondSignal = await submitPrivateEvidence(runtime.registry, runtime.intake, replay, evidence.activeFrom);
  assert.equal(secondSignal.duplicateReceipts, evidence.registrations.length);
  assert.equal(runtime.stores.environment(manifest.scope.envId).get('SELECT event_id FROM observation_receipts LIMIT 1'), undefined);
  const sampleId = evidence.credentials.values().next().value;
  assert.ok(sampleId);
  const samplePrincipal = await runtime.intake.authenticate(`Bearer ${await runtime.intake.token(sampleId)}`);
  runtime.flushProjections();
  assert.equal((await reader.request(`http://${manifest.page.hostname}/`)).status, 404);

  const [account, other] = await runtime.staff.bootstrapOrganization(manifest.scope.orgId, accounts('customer'));
  assert.ok(account && other);
  const owner = await login(runtime.staff, account);
  const ownerHeaders = auth(customerOrigin, 'uptimefinch-local', owner.token);
  const pageId = runtime.stores.environment(manifest.scope.envId).get<{ id: string }>('SELECT id FROM pages')?.id;
  assert.ok(pageId);
  assert.throws(() => runtime.domains.reserve(owner.session, { ...manifest.scope, pageId }, config.serviceHost), /reserved synthetic hostname/u);
  const setup = `${customerOrigin}/staff/pages/${manifest.scope.envId}/${pageId}/setup?lang=tr`;
  assert.equal((await customer.request(setup, { headers: auth(customerOrigin, 'uptimefinch-local', approver.token) })).status, 401);
  assert.equal((await backOffice.request(url, { headers: auth(adminOrigin, 'uptimefinch-platform-local', owner.token) })).status, 401);
  const initial = await customer.request(setup, { headers: ownerHeaders });
  assert.match(await initial.text(), /Entegrasyon kurulumu[\s\S]*Son sentetik kayıt/u);
  const save = (data: string, revision: string) => customer.request(setup, { method: 'POST', headers: ownerHeaders,
    body: new URLSearchParams({ csrf: owner.session.csrf, manifest: data, revision }),
  });
  const savedDraft = await save(file, '0');
  assert.equal(savedDraft.status, 303);
  assert.equal(savedDraft.headers.get('location'), setup.slice(customerOrigin.length));
  const revised = structuredClone(manifest);
  revised.components[0]!.labels.en = 'New synthetic name';
  const conflict = await save(JSON.stringify(revised), '0');
  assert.equal(conflict.status, 409);
  const conflictHtml = await conflict.text();
  assert.match(conflictHtml, /New synthetic name/u);
  assert.match(conflictHtml, /name="revision" value="0"/u);
  assert.match(conflictHtml, /name="replaceRevision" value="1"/u);
  assert.equal((await save(JSON.stringify(revised), '0')).status, 409);
  const switched = await customer.request(setup, { method: 'POST', headers: ownerHeaders,
    body: new URLSearchParams({ csrf: owner.session.csrf, manifest: JSON.stringify(revised), revision: '0', locale: 'en' }) });
  assert.match(await switched.text(), /<html lang="en">[\s\S]*New synthetic name/u);
  assert.equal((await save(JSON.stringify(revised), '1')).status, 303);
  assert.match(await (await customer.request(setup, { headers: ownerHeaders })).text(), /Ad değişikliği/u);
  const wrong = { ...manifest, scope: { ...manifest.scope, orgId: 'different-tenant' } };
  assert.equal((await save(JSON.stringify(wrong), '2')).status, 422);
  const secondOwner = await login(runtime.staff, other);
  runtime.staff.reverify(owner.session, totpCode(account.totpSecret, clock()));
  runtime.staff.reverify(secondOwner.session, totpCode(other.totpSecret, clock()));
  const scope = { ...manifest.scope, pageId };
  const binding = runtime.stores.registry.get<{ id: string }>('SELECT id FROM host_bindings WHERE env_id=?', [scope.envId]);
  assert.ok(binding);
  const proof = runtime.domains.renewChallenge(owner.session, scope, binding.id);
  runtime.domains.prove(owner.session, scope, binding.id, { a: proof.challenge, b: proof.challenge });
  runtime.domains.prepare(owner.session, scope, binding.id, { zoneControlled: true, hostname: manifest.page.hostname, expiresAt: '2026-12-02T00:00:00Z' });
  const change = runtime.domains.change(scope, binding.id, 'activate');
  const approval = runtime.controls.request(owner.session, change);
  runtime.controls.approve(secondOwner.session, approval, change);
  assert.throws(() => runtime.domains.activate(owner.session, scope, binding.id, approval), /independent bulletin/u);
  const bulletin = new BulletinPublisher(config.bulletinDir, clock);
  try { bulletin.provision(new URL(manifest.page.fallbackUrl).hostname, 'fixture-custodian', manifest.page.productName, `http://${manifest.page.hostname}/`); }
  finally { bulletin.close(); }
  runtime.domains.activate(owner.session, scope, binding.id, approval);
  const opened = await reader.request(`http://${manifest.page.hostname}/v1/status`);
  assert.equal(opened.status, 200);
  assert.equal((await opened.json() as { state: string }).state, 'unknown');
  await assert.rejects(submitPrivateEvidence(runtime.registry, runtime.intake, evidence, evidence.activeFrom), /never been published/u);
  await assert.rejects(runtime.intake.submit(samplePrincipal, 'fixture-post-publish', async () => ({})), /workload grant unavailable/u);
  const transferPath = setup.split('/setup?')[0] + '/transfer';
  const secondHeaders = auth(customerOrigin, 'uptimefinch-local', secondOwner.token);
  assert.equal((await customer.request(`${transferPath}/export?lang=tr`, { headers: ownerHeaders })).status, 404);
  const exportRequest = (action: string, approval = '', reviewer = false, purpose = 'migration') =>
    customer.request(`${transferPath}/export`, { method: 'POST', headers: reviewer ? secondHeaders : ownerHeaders,
      body: new URLSearchParams({ csrf: (reviewer ? secondOwner : owner).session.csrf, action, approval, purpose, lang: 'tr' }) });
  const exportApproval = /<code>(approval-[a-z0-9-]+)<\/code>/u.exec(await (await exportRequest('request')).text())?.[1];
  assert.ok(exportApproval);
  assert.equal((await exportRequest('approve', exportApproval)).status, 403);
  assert.equal((await exportRequest('approve', exportApproval, true, 'review')).status, 403);
  assert.equal((await exportRequest('approve', exportApproval, true)).status, 200);
  const download = await exportRequest('download', exportApproval);
  assert.equal((await exportRequest('download', exportApproval)).status, 403);
  assert.equal(download.status, 200);
  assert.equal(download.headers.get('cache-control'), 'no-store');
  assert.match(download.headers.get('content-disposition') ?? '', /attachment/u);
  const content = await download.text();
  assert.doesNotMatch(content, /@example|producer|credential|subscription/u);
  const preview = await customer.request(transferPath, { method: 'POST', headers: ownerHeaders,
    body: new URLSearchParams({ csrf: owner.session.csrf, transfer: content }) });
  assert.equal(preview.status, 200);
  assert.match(await preview.text(), /Matches an existing service key/u);
  const previewTr = await customer.request(transferPath + '?lang=tr', { method: 'POST', headers: ownerHeaders,
    body: new URLSearchParams({ csrf: owner.session.csrf, transfer: content }) });
  assert.match(await previewTr.text(), /<html lang="tr">[\s\S]*Mevcut hizmet anahtarıyla eşleşiyor/u);
  const plan = await customer.request(`${customerOrigin}/staff/organizations/${manifest.scope.orgId}/plan?lang=tr`, { headers: ownerHeaders });
  assert.match(await plan.text(), /Paket ve kullanım[\s\S]*Kayıtlı bir ticari sözleşme yok/u);
  const presentation = setup.split('/setup?')[0] + '/presentation?lang=tr';
  const configure = (fields: Record<string, string>) => customer.request(presentation, { method: 'POST', headers: ownerHeaders,
    body: new URLSearchParams({ csrf: owner.session.csrf, ...fields }) });
  async function approveAppearance() {
    const pending = await (await customer.request(presentation, { headers: secondHeaders })).text();
    const review = /name="review" value="(appearance-[a-z0-9-]+)"/u.exec(pending)?.[1];
    assert.ok(review);
    assert.equal((await configure({ review })).status, 403);
    const accept = () => customer.request(presentation, { method: 'POST', headers: secondHeaders,
      body: new URLSearchParams({ csrf: secondOwner.session.csrf, review, name: 'Ignored at review time' }) });
    const approved = await accept();
    assert.equal(approved.status, 303);
    assert.equal(approved.headers.get('location'), presentation.slice(customerOrigin.length) + '&saved=yes');
    assert.equal((await accept()).status, 403);
  }
  assert.match(await (await customer.request(presentation, { headers: ownerHeaders })).text(), /Sayfa görünümü/u);
  const requested = await configure({ action: 'brand', name: 'Fixture Cloud', version: '0' });
  assert.equal(requested.status, 303);
  assert.equal(requested.headers.get('location'), presentation.slice(customerOrigin.length) + '&saved=pending');
  assert.equal(runtime.stores.environment(scope.envId).get<{ editorial_version: number }>(
    'SELECT editorial_version FROM pages WHERE id=?', [scope.pageId])?.editorial_version, 0);
  await approveAppearance();
  const staleAppearance = await configure({ action: 'group', en: 'Core services', tr: 'Temel hizmetler', version: '0', keys: manifest.components[0]!.key });
  assert.equal(staleAppearance.status, 412);
  assert.match(await staleAppearance.text(), /Sayfa ayarları değişti[\s\S]*value="Core services"/u);
  const switchedAppearance = await configure({ edit: 'group', locale: 'en', en: 'Unsaved group', tr: 'Taslak grup', version: '1' });
  assert.match(await switchedAppearance.text(), /<html lang="en">[\s\S]*value="Unsaved group"/u);
  assert.equal((await configure({ action: 'group', en: 'Core services', tr: 'Temel hizmetler', version: '1', keys: 'unknown-service' })).status, 422);
  assert.equal((await configure({ action: 'group', en: 'Core services', tr: 'Temel hizmetler', version: '1', keys: manifest.components[0]!.key })).status, 303);
  await approveAppearance();
  runtime.projector.publish(scope);
  const branded = await (await reader.request(`http://${manifest.page.hostname}/?lang=tr`)).text();
  assert.match(branded, /class="brand"[^>]*>Fixture Cloud<\/a>/u);
  assert.match(branded, /<h3>Temel hizmetler<\/h3>/u);
  const unbrandedContract = await (await reader.request(`http://${manifest.page.hostname}/v1/status?lang=tr`)).json() as Record<string, unknown>;
  assert.equal(unbrandedContract.brand, undefined);
  assert.equal(unbrandedContract.groups, undefined);
  const statusOrigin = `http://${manifest.page.hostname}:${config.port}`;
  assert.match(await (await reader.request(`${statusOrigin}/subscribe?lang=tr`)).text(), /class="brand"[^>]*>Fixture Cloud<\/a>/u);
  const enrollmentError = await reader.request(`${statusOrigin}/subscribe`, { method: 'POST', headers: { origin: statusOrigin },
    body: new URLSearchParams({ email: 'unexpected-address', lang: 'tr' }) });
  assert.equal(enrollmentError.status, 422);
  assert.match(await enrollmentError.text(), /class="brand"[^>]*>Fixture Cloud<\/a>/u);
  const group = runtime.stores.environment(scope.envId).get<{ key: string }>('SELECT key FROM page_groups WHERE page_id=? AND active=1', [scope.pageId]);
  assert.ok(group);
  assert.equal((await configure({ action: 'remove', group: group.key, version: '2' })).status, 303);
  await approveAppearance();
  const orphan = await configure({ action: 'group', group: group.key, en: 'Attempted label', tr: 'Denenen grup', keys: manifest.components[0]!.key, version: '2' });
  assert.equal(orphan.status, 412);
  assert.match(await orphan.text(), /Kaydedilmemiş grubunuz[\s\S]*Attempted label[\s\S]*Denenen grup/u);
  runtime.domains.suspend(owner.session, scope, binding.id);
  now += 86_400_000;
  const oneAgain = await login(runtime.staff, account);
  const twoAgain = await login(runtime.staff, other);
  runtime.staff.reverify(oneAgain.session, totpCode(account.totpSecret, now));
  runtime.staff.reverify(twoAgain.session, totpCode(other.totpSecret, now));
  const renewed = runtime.domains.renewChallenge(oneAgain.session, scope, binding.id);
  runtime.domains.prove(oneAgain.session, scope, binding.id, { a: renewed.challenge, b: renewed.challenge });
  runtime.domains.prepare(oneAgain.session, scope, binding.id, { zoneControlled: true, hostname: manifest.page.hostname,
    expiresAt: '2026-12-04T00:00:00Z' });
  const reopen = runtime.domains.change(scope, binding.id, 'activate');
  const renewal = runtime.controls.request(oneAgain.session, reopen);
  runtime.controls.approve(twoAgain.session, renewal, reopen);
  assert.throws(() => runtime.domains.activate(oneAgain.session, scope, binding.id, renewal), /independent bulletin/u);
  assert.equal((await reader.request(statusOrigin)).status, 404);
});

test('initial customer custody rolls back failed file staging and supports two independent recovery codes', async (t) => {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'uptimefinch-enrollment-'));
  let now = Date.UTC(2026, 11, 1, 10);
  const runtime = createRuntime(createConfig({ dataDir, secret: randomToken(), clock: () => now }));
  t.after(() => { runtime.delivery.close(); runtime.stores.close(); rmSync(dataDir, { recursive: true, force: true }); });
  const db = runtime.stores.registry;
  db.run('INSERT INTO organizations VALUES (?,?,?)', ['fixture-org', 'Fixture', utcNow(runtime.stores.config.clock)]);
  const identity = (n: number) => ({ email: `operator-${n}@example.test`, displayName: `Synthetic operator ${n}` });
  const folks = [identity(1), identity(2), identity(3)] as const;
  await assert.rejects(runtime.staff.bootstrapLocalCustody('fixture-org', folks, false, () => { throw new Error('fixture write interruption'); }),
    /fixture write interruption/u);
  assert.equal(db.get('SELECT id FROM staff_users'), undefined);
  const codesByUser = new Map<string, [string, string]>();
  const accounts = await runtime.staff.bootstrapLocalCustody('fixture-org', folks, false, (people, custody) => {
    assert.equal(custody.length, 6);
    for (const person of people) {
      const pair = custody.filter(entry => entry.accountId === person.id);
      codesByUser.set(person.id, [pair[0]!.code, pair[1]!.code]);
    }
    const codes = custody.filter((entry) => entry.accountId === people[0]?.id);
    assert.equal(codes.length, 2);
    assert.notEqual(codes[0]?.custodianId, codes[1]?.custodianId);
  });
  assert.equal(accounts.length, 3);
  assert.equal(db.get<{ n: number }>('SELECT COUNT(*) AS n FROM recovery_codes')?.n, 6);
  const first = accounts[0]!;
  const second = { ...accounts[1]!, password: randomToken(), totpSecret: generateTotpSecret() };
  const { staff } = runtime;
  const interrupted = staff.recover(first.email, codesByUser.get(first.id)!);
  const other = staff.recover(second.email, codesByUser.get(second.id)!);
  await staff.rotateRecovery(other.session, second.password, second.totpSecret, totpCode(second.totpSecret, now));
  now += runtime.stores.config.sessionIdleMs + MINUTE_MS;
  assert.throws(() => staff.authenticate(interrupted.token), { status: 401 });
  assert.throws(() => staff.recover(first.email, codesByUser.get(first.id)!), { status: 401 });
  async function claim(person: typeof first) {
    const login = await staff.beginLogin(person.email, person.password);
    const { session } = staff.finishLogin(login.challenge, login.csrf, totpCode(person.totpSecret, now - 30_000));
    staff.reverify(session, totpCode(person.totpSecret, now));
    return staff.claimCustody(session, first.id);
  }
  const retry = staff.recover(first.email, [await claim(second), await claim(accounts[2]!)]);
  const secret = generateTotpSecret();
  await staff.rotateRecovery(retry.session, randomToken(), secret, totpCode(secret, now));
  assert.equal(db.get<{ recovery_pending: number }>('SELECT recovery_pending FROM staff_users WHERE id=?', [first.id])?.recovery_pending, 0);
});
