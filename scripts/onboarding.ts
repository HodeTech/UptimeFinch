import { activateFixtureBinding } from '../scripts/fixture-binding.ts';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createConfig, publicOrigin } from '../src/config.ts';
import { SLOT_CLOSE_DELAY_MS } from '../src/domain/m1/slot.ts';
import { emptyTrafficCounts } from '../src/domain/m1/types.ts';
import { MINUTE_MS, formatUtc, parseUtc } from '../src/domain/time.ts';
import { loadOnboardingManifest, provisionOnboardingPage, registerOnboardingFixture, validateOnboardingSet, type OnboardingManifest } from '../src/integrations/onboarding.ts';
import { randomToken } from '../src/lib/crypto.ts';
import { createRuntime } from '../src/runtime.ts';
import { PublishedBindings } from '../src/services/bindings.ts';
import { BulletinPublisher, BulletinReader } from '../src/services/bulletin.ts';
import { createIngestApp } from '../src/web/ingest.ts';
import { createPublicApp } from '../src/web/public.ts';

async function rehearse(manifests: readonly OnboardingManifest[]) {
  if (manifests.some(({ scope }) => scope.stage !== 'local')) throw new Error('Rehearsal requires local manifests');
  const dataDir = mkdtempSync(path.join(tmpdir(), 'uptimefinch-onboarding-'));
  try {
    const start = parseUtc('2026-12-01T10:01:00Z');
    let now = start - MINUTE_MS;
    const config = createConfig({ secret: randomToken(), dataDir, clock: () => now });
    const runtime = createRuntime(config);
    const publisher = new BulletinPublisher(config.bulletinDir, config.clock);
    try {
      manifests.forEach((_, index) => runtime.registry.addPlacementSlot(`slot-${index + 1}`));
      const setups = manifests.map((manifest, index) => {
        const request = `rehearsal-${index + 1}`;
        const placement = provisionOnboardingPage(runtime.registry, request, manifest);
        assert.deepEqual(provisionOnboardingPage(runtime.registry, request, manifest), placement);
        activateFixtureBinding(runtime.stores, placement.scope);
        return registerOnboardingFixture(runtime.registry, runtime.intake, manifest, placement.scope, start);
      });
      const reader = createPublicApp(config, new PublishedBindings(config.publicBindingsDir, config.clock));
      const ingest = createIngestApp(config, runtime.intake);
      const bulletin = new BulletinReader(path.join(config.bulletinDir, 'public'), config.clock);
      const intakeUrl = `${publicOrigin(config, config.serviceHost)}/v1/observations`;
      let stored = 0;
      now = start + MINUTE_MS;
      for (const setup of setups) {
        const tokens = new Map<string, string>();
        for (const [producer, credential] of setup.credentials) tokens.set(producer, await runtime.intake.token(credential));
        for (const [index, registration] of setup.registrations.entries()) {
          const id = `onboarding-observation-${index + 1}`;
          const { kind, series, region, producer, map, release } = registration;
          const common = { schema: '1.0', id, kind, series, region, producer, map, release, start: formatUtc(start), revision: 1 };
          const event = kind === 'probe' ? { ...common, observed: formatUtc(start + 4_000), durationMs: 20, result: 'pass' }
            : { ...common, observed: formatUtc(now), complete: true, counts: { ...emptyTrafficCounts(), ok: 20 } };
          const submit = () => ingest.request(intakeUrl, { method: 'POST', headers: {
            'Content-Type': 'application/json', 'Idempotency-Key': id, Authorization: `Bearer ${tokens.get(producer)}`,
          }, body: JSON.stringify(event) });
          assert.equal((await submit()).status, 202, 'registered synthetic observation should be stored');
          assert.equal((await submit()).status, 200, 'identical replay should receive the existing receipt');
          stored += 1;
        }
      }
      now = start + SLOT_CLOSE_DELAY_MS + 1;
      for (const [index, { scope }] of setups.entries()) {
        const manifest = manifests[index]!;
        runtime.evaluator.run(scope.envId);
        runtime.projector.publish(scope);
        const { hostname, fallbackUrl, key, titles } = manifest.page;
        const origin = publicOrigin(config, hostname);
        const response = await reader.request(`${origin}/v1/status?lang=tr`);
        assert.equal(response.status, 200, 'synthetic main host should resolve to its page');
        const status = await response.json() as { page: string; components: { key: string; label: string; state: string }[] };
        assert.equal(status.page, key);
        assert.deepEqual(status.components.map(({ key: componentKey, label }) => [componentKey, label]),
          manifest.components.map((item) => [item.key, item.labels.tr]), 'components must match the current host only');
        const expected = manifest.components.map(({ key: componentKey, source }) =>
          [componentKey, source.kind === 'manual' ? 'unknown' : 'operational']);
        assert.deepEqual(status.components.map(({ key: componentKey, state }) => [componentKey, state]), expected,
          'synthetic evidence should reach the intended measured components');
        assert.equal(runtime.stores.environment(scope.envId).get<{ count: number }>('SELECT COUNT(*) AS count FROM delivery_intents')?.count, 0,
          'onboarding rehearsal must leave sends disabled');
        const fallbackHost = new URL(fallbackUrl).hostname;
        publisher.provision(fallbackHost, 'onboarding-rehearsal', titles.en, origin);
        assert.equal(bulletin.read(fallbackHost)?.status, 200, 'separate synthetic bulletin should remain readable');
      }
      assert.equal((await reader.request('https://unregistered.invalid/v1/status')).status, 404, 'unknown host must not expose a tenant');
      return { scope: 'local-synthetic', pages: setups.length, stored, duplicateReceipts: stored, sends: 0 };
    } finally {
      publisher.close();
      runtime.delivery.close();
      runtime.stores.close();
    }
  } finally {
    rmSync(dataDir, { recursive: true, force: true });
  }
}

try {
  const args = process.argv.slice(2);
  const runRehearsal = args[0] === '--rehearse';
  const files = runRehearsal ? args.slice(1) : args;
  if (!files.length) throw new Error('Usage: npm run onboarding:check -- [--rehearse] MANIFEST.json [MANIFEST.json ...]');
  const manifests = files.map((file) => {
    try {
      return loadOnboardingManifest(file);
    } catch (error) {
      throw new Error(`${JSON.stringify(file)}: ${error instanceof Error ? error.message : 'validation failed'}`);
    }
  });
  validateOnboardingSet(manifests);
  const rehearsal = runRehearsal ? await rehearse(manifests) : undefined;
  const profiles = manifests.map(({ scope, page, map, release, components }) => ({
    ...scope, page: page.key, hostname: page.hostname, map, release, components: components.length,
  }));
  process.stdout.write(`${JSON.stringify({ version: '1.0', profiles, rehearsal }, null, 2)}\n`);
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : 'Onboarding check failed'}\n`);
  process.exitCode = 1;
}
