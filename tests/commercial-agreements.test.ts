import { enrollFixture } from '../scripts/enroll-fixture.ts';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createConfig } from '../src/config.ts';
import { randomToken, totpCode } from '../src/lib/crypto.ts';
import { createRuntime } from '../src/runtime.ts';
import { PublishedBindings } from '../src/services/bindings.ts';
import { CommercialAccounts, parseLocalBillingEvent, type LocalBillingEvent } from '../src/services/commercial.ts';
import { createPublicApp } from '../src/web/public.ts';

test('sponsor and billing fixtures preserve isolated entitlements, consent and public reads', async (t) => {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'uptimefinch-commercial-agreement-'));
  let now = Date.UTC(2026, 11, 6);
  const config = createConfig({ dataDir, secret: randomToken(), clock: () => now });
  const runtime = createRuntime(config);
  t.after(() => { runtime.delivery.close(); runtime.stores.close(); rmSync(dataDir, { recursive: true, force: true }); });
  const contracts = new CommercialAccounts(runtime.stores, runtime.audit);
  const page = (orgId: string, productId: string) => ({ orgId, productId, envId: `${productId}-test`, productName: productId,
    environmentName: 'Synthetic local workspace', key: 'status', titles: { en: 'Service status', tr: 'Hizmet durumu' },
    hostname: `${productId}.localhost`, fallbackUrl: `http://${productId}-bulletin.localhost/`,
    items: [{ key: 'service', kind: 'manual' as const, labels: { en: 'Service', tr: 'Hizmet' } }],
  });
  runtime.registry.seedPage(page('synthetic-relavium', 'relavium'));
  runtime.registry.seedPage(page('synthetic-learnstack', 'learnstack'));
  const buyerPage = page('synthetic-buyer', 'buyer');
  const paidScope = runtime.registry.seedPage({ ...buyerPage, items: [...buyerPage.items,
    ...Array.from({ length: 4 }, (_, index) => ({ key: `check-${index}`, kind: 'measured' as const,
      labels: { en: `Check ${index}`, tr: `Kontrol ${index}` } }))] });
  runtime.registry.addPlacementSlot('second-buyer-slot');
  runtime.projector.publish(paidScope);
  const bindings = new PublishedBindings(config.publicBindingsDir, config.clock);
  const binding = bindings.find('buyer.localhost');
  assert.ok(binding);
  const reader = createPublicApp(config, bindings);
  const review = '2027-06-01T00:00:00Z';
  const relavium = contracts.sponsor('synthetic-relavium', 'relavium', 'internal-finance', review);
  assert.deepEqual(contracts.sponsor('synthetic-relavium', 'relavium', 'internal-finance', review), relavium);
  const learnstack = contracts.sponsor('synthetic-learnstack', 'learnstack', 'internal-finance', review);
  assert.equal(contracts.reviewSponsorship('synthetic-relavium', review, '2027-07-01T00:00:00Z').review_at, '2027-07-01T00:00:00Z');
  assert.notEqual(relavium.org_id, learnstack.org_id);
  assert.equal(contracts.summary('synthetic-relavium')?.recurringCents, 0);
  assert.equal(contracts.summary('synthetic-learnstack')?.plan.pages, 10);
  assert.throws(() => contracts.sponsor('synthetic-buyer', 'learnstack', 'internal-finance', review), /conflicts/u);
  contracts.startPaidFixture('synthetic-buyer', 'fixture-team-order');
  const input = page('synthetic-buyer', 'buyer-extra');
  assert.throws(() => runtime.registry.provisionPage('buyer-place', input, '0'.repeat(64)), /outside its plan/u);
  const active = { id: 'fixture-event-active', agreement: 'fixture-team-order', period: '2026-12', version: 2,
    plan: 'team', state: 'active' } as const satisfies LocalBillingEvent;
  assert.equal(contracts.reconcileFixture('synthetic-buyer', active), 'applied');
  assert.equal(contracts.reconcileFixture('synthetic-buyer', active), 'replayed');
  assert.equal(contracts.reconcileFixture('synthetic-buyer', { ...active, id: 'fixture-equivalent' }), 'equivalent');
  assert.throws(() => contracts.reconcileFixture('synthetic-buyer', { ...active, id: 'fixture-conflict', state: 'grace' }), /same version/u);
  assert.equal(contracts.reconcileFixture('synthetic-buyer', { ...active, id: 'fixture-late', version: 1, state: 'grace' }), 'obsolete');
  assert.throws(() => contracts.reconcileFixture('synthetic-relavium', active), /match this fixture agreement/u);
  runtime.registry.seedPage(page('synthetic-reordered', 'reordered'));
  contracts.startPaidFixture('synthetic-reordered', 'fixture-reordered');
  assert.equal(contracts.reconcileFixture('synthetic-reordered', { ...active, agreement: 'fixture-reordered', id: 'fixture-grace-first', state: 'grace' }), 'applied');
  assert.equal(contracts.reconcileFixture('synthetic-reordered', { ...active, agreement: 'fixture-reordered', id: 'fixture-late-active', version: 1 }), 'obsolete');
  assert.equal(contracts.summary('synthetic-reordered')?.growth, false);
  runtime.registry.provisionPage('buyer-place', input, '0'.repeat(64));
  const prefs = { pageWide: true, keys: [], incidents: true, maintenance: false, lang: 'en' } as const;
  runtime.consent.enroll(binding, 'buyer@example.test', { ...prefs, keys: [] }, 'fixture-net');
  const [mail] = readdirSync(config.mailDir);
  assert.ok(mail);
  const message = JSON.parse(readFileSync(path.join(config.mailDir, mail), 'utf8')) as { verificationUrl: string };
  const proof = new URL(message.verificationUrl).searchParams.get('proof');
  assert.ok(proof);
  const verified = runtime.consent.confirm(proof);
  assert.ok(verified);
  assert.equal(contracts.summary('synthetic-buyer')?.usage.subscribers, 1);
  assert.equal(contracts.summary('synthetic-learnstack')?.usage.subscribers, 0);
  assert.equal(contracts.reconcileFixture('synthetic-buyer', { ...active, id: 'fixture-grace', version: 3, state: 'grace' }), 'applied');
  const previousMail = readdirSync(config.mailDir).length;
  assert.deepEqual(runtime.consent.enroll(binding, 'other@example.test', { ...prefs, keys: [] }, 'fixture-net'), { holdNew: true });
  assert.equal(readdirSync(config.mailDir).length, previousMail);
  assert.deepEqual(runtime.consent.enroll(binding, 'buyer@example.test', { ...prefs, keys: [] }, 'fixture-net'), { holdNew: true });
  assert.equal(readdirSync(config.mailDir).length, previousMail + 1);
  now = Date.UTC(2027, 0, 1);
  const downgrade = { ...active, id: 'fixture-downgrade', version: 6, period: '2027-01', plan: 'launch' } as const;
  assert.equal(contracts.reconcileFixture('synthetic-buyer', { ...downgrade, id: 'fixture-new-period-grace', version: 5, state: 'grace' }), 'applied');
  assert.equal(contracts.summary('synthetic-buyer')?.plan.name, 'Team');
  assert.equal(contracts.reconcileFixture('synthetic-buyer', { ...downgrade, id: 'fixture-delayed-downgrade', version: 4 }), 'obsolete');
  assert.equal(contracts.summary('synthetic-buyer')?.growth, false);
  assert.equal(contracts.reconcileFixture('synthetic-buyer', downgrade), 'applied');
  assert.equal(contracts.summary('synthetic-buyer')?.usage.pages, 2);
  assert.equal(contracts.summary('synthetic-buyer')?.plan.pages, 1);
  assert.throws(() => contracts.reconcileFixture('synthetic-buyer', { ...active, id: 'fixture-old-conflict', state: 'grace' }), /same version/u);
  const checks = runtime.stores.environment(paidScope.envId).all<{ id: string; key: string }>('SELECT id,key FROM components WHERE kind=? ORDER BY key', ['measured']);
  const registrations = checks.map(({ id: componentId, key }) => ({ componentId, series: key, kind: 'probe' as const, region: 'a' as const,
    producer: 'fixture-runner', map: 'fixture-map', release: 'fixture-release', targetRevision: 'fixture-target', activeFrom: now + 60_000 }));
  assert.throws(() => runtime.intake.registerSet(paidScope, registrations), /evidence sources are outside/u);
  const permitted = registrations.slice(0, 3);
  runtime.intake.registerSet(paidScope, permitted);
  runtime.intake.registerSet(paidScope, [{ ...permitted[0]!, region: 'b', producer: 'fixture-runner-b' }]);
  assert.equal(contracts.summary('synthetic-buyer')?.usage.checks, 3);
  const switchAt = now + 120_000;
  runtime.intake.retireSeries(paidScope, permitted[2]!.series, switchAt);
  assert.doesNotThrow(() => runtime.intake.registerSet(paidScope, [{ ...registrations[3]!, activeFrom: switchAt }]));
  const [admin, approver] = await runtime.staff.bootstrapOrganization(paidScope.orgId, [
    { email: 'buyer-admin@example.test', displayName: 'Buyer administrator' },
    { email: 'buyer-reviewer@example.test', displayName: 'Buyer reviewer' },
  ]);
  assert.ok(admin && approver);
  const challenge = await runtime.staff.beginLogin(admin.email, admin.password);
  const login = runtime.staff.finishLogin(challenge.challenge, challenge.csrf, totpCode(admin.totpSecret, now - 30_000));
  runtime.staff.reverify(login.session, totpCode(admin.totpSecret, now));
  const third = await enrollFixture(runtime.staff, await runtime.staff.invite(login.session, paidScope.orgId, 'buyer-three@example.test', 'Buyer responder'));
  const fourth = await enrollFixture(runtime.staff, await runtime.staff.invite(login.session, paidScope.orgId, 'buyer-four@example.test', 'Buyer operator'));
  runtime.staff.insertGrant(third.id, 'responder', paidScope, admin.id, approver.id, 'fixture-seat', now + 60_000);
  assert.throws(() => runtime.staff.insertGrant(fourth.id, 'product_operator', paidScope, admin.id, approver.id, 'fixture-seat', now + 60_000), /new staff access is outside/u);
  assert.throws(() => runtime.registry.provisionPage('buyer-excess', page('synthetic-buyer', 'buyer-excess'), '0'.repeat(64)), /outside its plan/u);
  assert.equal(contracts.reconcileFixture('synthetic-buyer', { ...downgrade, id: 'fixture-close', version: 7, state: 'closed' }), 'applied');
  assert.equal(contracts.reconcileFixture('synthetic-buyer', { ...downgrade, id: 'fixture-delayed-active', version: 8 }), 'obsolete');
  const withdrawal = runtime.consent.withdrawalProof(verified.management);
  assert.ok(withdrawal);
  runtime.consent.withdraw(withdrawal);
  assert.equal(contracts.summary('synthetic-buyer')?.usage.subscribers, 0);
  assert.equal((await reader.request('http://buyer.localhost/v1/status')).status, 200);
  now = Date.parse(review);
  assert.equal(contracts.summary('synthetic-learnstack')?.growth, false);
  assert.equal(contracts.summary('synthetic-relavium')?.growth, true);
  contracts.reviewSponsorship('synthetic-learnstack', review, '2027-08-01T00:00:00Z');
  assert.equal(contracts.summary('synthetic-learnstack')?.growth, true);
  assert.throws(() => parseLocalBillingEvent('{"id":"fixture-one","id":"fixture-two"}'), /duplicate JSON key/u);
});
