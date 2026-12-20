import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { loadOnboardingManifest, validateOnboardingSet } from '../src/integrations/onboarding.ts';

const relaviumFile = new URL('../fixtures/onboarding/relavium.json', import.meta.url);
const learnStackFile = new URL('../fixtures/onboarding/learnstack.json', import.meta.url);

test('onboarding accepts scoped product manifests without reserving global page keys', () => {
  const relavium = loadOnboardingManifest(relaviumFile);
  const learnStack = loadOnboardingManifest(learnStackFile);
  assert.equal(relavium.page.key, learnStack.page.key);
  assert.doesNotThrow(() => validateOnboardingSet([relavium, learnStack]));
  assert.throws(() => validateOnboardingSet([relavium, { ...learnStack, scope: { ...learnStack.scope, envId: relavium.scope.envId } }]),
    /duplicate initial environment/u);
  assert.throws(() => validateOnboardingSet([relavium, { ...learnStack, page: { ...learnStack.page, fallbackUrl: relavium.page.fallbackUrl } }]),
    /already reserved/u);
  const wrongOwner = { ...learnStack, scope: { ...learnStack.scope, productId: relavium.scope.productId, orgId: 'another-org' } };
  assert.throws(() => validateOnboardingSet([relavium, wrongOwner]), /two organizations/u);
  const probe = relavium.components.find(({ source }) => source.kind === 'probe')!.source;
  assert.ok(probe.kind === 'probe');
  probe.url = `http://${learnStack.page.hostname}/`;
  assert.throws(() => validateOnboardingSet([relavium, learnStack]), /status page or bulletin in this set/u);
});

test('onboarding rejects ambiguous input, unsafe endpoints and inconsistent evidence before registration', (t) => {
  const sandbox = mkdtempSync(path.join(tmpdir(), 'uptimefinch-manifest-test-'));
  t.after(() => rmSync(sandbox, { recursive: true, force: true }));
  const input = path.join(sandbox, 'product.json');
  const relavium = loadOnboardingManifest(relaviumFile);
  const valid = () => structuredClone(relavium);
  function verify(value: unknown, error?: RegExp) {
    writeFileSync(input, JSON.stringify(value));
    if (error) assert.throws(() => loadOnboardingManifest(input), error);
    else assert.doesNotThrow(() => loadOnboardingManifest(input));
  }

  writeFileSync(input, '{"version":"1.0","version":"1.0"}');
  assert.throws(() => loadOnboardingManifest(input), /duplicate JSON key/u);
  verify({ ...relavium, version: '2.0' }, /unsupported onboarding version/u);
  verify({ ...relavium, page: { ...relavium.page, productName: 'Example\u202eApp' } }, /plain text/u);
  verify({ ...relavium, page: { ...relavium.page, environmentName: 'Ex\u200bample' } }, /plain text/u);
  verify({ ...relavium, apiToken: 'synthetic-placeholder' }, /unknown field/u);
  verify({ ...relavium, page: { ...relavium.page, fallbackUrl: `${relavium.page.fallbackUrl}status` } }, /separate bulletin host/u);

  const staged = valid();
  staged.scope.stage = 'staging';
  staged.page.hostname = 'status-staging.relavium.example';
  staged.page.fallbackUrl = 'https://relavium-bulletin.example/';
  for (const { source } of staged.components) if (source.kind === 'probe') source.url = 'https://gateway-staging.relavium.example/health/ready';
  verify(staged);
  verify({ ...staged, page: { ...staged.page, fallbackUrl: 'http://relavium-bulletin.example/' } }, /HTTPS/u);
  verify({ ...staged, page: { ...staged.page, fallbackUrl: 'https://relavium-bulletin.example/?token=test' } }, /without query/u);
  verify({ ...staged, page: { ...staged.page, fallbackUrl: 'https://status-staging.relavium.example/' } }, /separate bulletin/u);
  verify({ ...staged, owners: { ...staged.owners, backupPublisher: staged.owners.publisher } }, /must be distinct/u);

  const first = valid();
  const gateway = first.components.find(({ key }) => key === 'gateway')!;
  gateway.dependsOn.push('family-a');
  verify(first, /cycle/u);
  gateway.dependsOn = ['billing'];
  verify(first, /manual components/u);
  gateway.dependsOn = ['missing'];
  verify(first, /unknown component/u);

  const [portal, signIn] = first.components.filter(({ source }) => source.kind === 'probe');
  const a = portal!.source;
  const b = signIn!.source;
  assert.ok(a.kind === 'probe' && b.kind === 'probe');
  gateway.dependsOn = [];
  b.producers = { a: a.producers.b, b: 'isolated-producer' };
  verify(first, /cannot span probe regions/u);
  b.producers = { ...a.producers };
  b.series = a.series;
  verify(first, /only one component/u);
  b.series = 'sign-in-marker';
  b.url = `http://${first.page.hostname}/`;
  verify(first, /cannot target the status page/u);
});
