import { activateFixtureBinding } from '../scripts/fixture-binding.ts';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createConfig } from '../src/config.ts';
import { loadOnboardingManifest, provisionOnboardingPage } from '../src/integrations/onboarding.ts';
import { randomToken } from '../src/lib/crypto.ts';
import { createRuntime } from '../src/runtime.ts';
import { PublishedBindings } from '../src/services/bindings.ts';
import { createPublicApp } from '../src/web/public.ts';

const relavium = new URL('../fixtures/onboarding/relavium.json', import.meta.url);
const learnstack = new URL('../fixtures/onboarding/learnstack.json', import.meta.url);

test('placement resumes after a private commit, preserves neighbor reads and rejects changed scope', async (t) => {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'uptimefinch-placement-'));
  const config = createConfig({ dataDir, secret: randomToken(), clock: () => Date.UTC(2026, 11, 1) });
  const first = loadOnboardingManifest(relavium);
  const second = loadOnboardingManifest(learnstack);
  second.scope.orgId = 'synthetic-education';
  let runtime = createRuntime(config);
  t.after(() => {
    runtime.delivery.close();
    runtime.stores.close();
    rmSync(dataDir, { recursive: true, force: true });
  });
  const bindings = new PublishedBindings(config.publicBindingsDir, config.clock);
  const reader = createPublicApp(config, bindings);
  const read = (hostname: string) => reader.request(`http://${hostname}/v1/status?lang=tr`);
  const place = (manifest: typeof first) => provisionOnboardingPage(runtime.registry, 'first-setup', manifest);
  assert.throws(() => place(first), /no local placement capacity/u);
  assert.equal(runtime.stores.getEnvironmentInfo(first.scope.envId), undefined);
  runtime.registry.addPlacementSlot('slot-a');
  runtime.registry.addPlacementSlot('slot-b');
  runtime.registry.addPlacementSlot('slot-b');
  const retained = { envId: 'prior-env', pageId: 'prior-page', id: 'prior-binding', generation: 3,
    publicKey: first.page.key, hostname: first.page.hostname, fallbackUrl: first.page.fallbackUrl };
  bindings.publish(retained);
  assert.throws(() => place(first), /independent hostname already assigned/u);
  assert.equal(bindings.find(first.page.hostname)?.id, retained.id);
  bindings.withdraw(first.page.hostname);
  const neighbor = place(first);
  assert.equal(neighbor.slotId, 'slot-a');
  runtime.flushProjections();
  assert.equal((await read(first.page.hostname)).status, 404, 'workspace creation keeps its hostname private');
  activateFixtureBinding(runtime.stores, neighbor.scope);
  runtime.projector.publish(neighbor.scope);
  const before = await (await read(first.page.hostname)).text();
  assert.match(before, /unknown/u);

  const db = runtime.stores.registry;
  db.exec(`CREATE TRIGGER fixture_interrupt BEFORE UPDATE OF ready_at ON local_provisioning
    BEGIN SELECT RAISE(ABORT, 'fixture interruption'); END;`);
  assert.throws(() => place(second), /fixture interruption/u);
  const envId = second.scope.envId;
  assert.ok(runtime.stores.getEnvironmentInfo(envId));
  assert.equal(runtime.stores.getActiveEnvironmentInfo(envId), undefined);
  assert.deepEqual(runtime.stores.listActiveEnvironmentIds(), [first.scope.envId]);
  assert.equal((await read(second.page.hostname)).status, 404);
  assert.equal(await (await read(first.page.hostname)).text(), before);
  const interrupted = runtime.stores.environment(envId).get<{ id: string }>('SELECT id FROM pages');
  assert.ok(interrupted);
  assert.throws(() => place({ ...second, scope: { ...second.scope, orgId: first.scope.orgId } }), /conflicts/u);
  assert.throws(() => place({ ...second, release: 'different-release' }), /conflicts/u);
  assert.throws(() => provisionOnboardingPage(runtime.registry, 'different-request', second), /conflicts/u);

  runtime.delivery.close();
  runtime.stores.close();
  runtime = createRuntime(config);
  runtime.stores.registry.exec('DROP TRIGGER fixture_interrupt');
  const recovered = place(second);
  assert.equal(recovered.slotId, 'slot-b');
  assert.equal(recovered.scope.pageId, interrupted.id);
  assert.deepEqual(place(second), recovered);
  const store = runtime.stores.environment(envId);
  assert.equal(store.get<{ n: number }>('SELECT COUNT(*) AS n FROM pages')?.n, 1);
  assert.equal(store.get<{ n: number }>('SELECT COUNT(*) AS n FROM components')?.n, second.components.length);
  assert.equal(store.get<{ n: number }>("SELECT COUNT(*) AS n FROM projection_requests WHERE reason='initial-page'")?.n, 1);
  const events = runtime.stores.registry.all<{ action: string; org_id: string }>(
    "SELECT action,org_id FROM audit_events WHERE env_id=? AND action LIKE 'provision.%' ORDER BY rowid", [envId]);
  assert.deepEqual(events.map((event) => [event.action, event.org_id]), [
    ['provision.reserve', second.scope.orgId], ['provision.ready', second.scope.orgId],
  ]);
  activateFixtureBinding(runtime.stores, recovered.scope);
  runtime.projector.publish(recovered.scope);
  const response = await read(second.page.hostname);
  assert.equal(response.status, 200);
  const status = await response.json() as { components: { key: string; label: string; state: string }[] };
  assert.deepEqual(status.components.map(({ key, label, state }) => [key, label, state]),
    second.components.map(({ key, labels }) => [key, labels.tr, 'unknown']));
  assert.equal(await (await read(first.page.hostname)).text(), before);
  assert.notEqual(store.path, runtime.stores.environment(first.scope.envId).path);
  assert.throws(() => bindings.publish(retained), /unowned/u);
  bindings.withdraw(first.page.hostname);
  bindings.publish(retained);
  assert.throws(() => runtime.projector.publish(neighbor.scope), /no active binding/u);
  assert.equal(bindings.find(first.page.hostname)?.id, retained.id);
  bindings.closeEnvironment('retired-fixture');
  assert.throws(() => place({ ...second, scope: { ...second.scope, envId: 'retired-fixture' } }), /public retirement fence/u);
  runtime.delivery.close();
  runtime.stores.close();
  rmSync(store.path);
  runtime = createRuntime(config);
  assert.throws(() => place(second), /review its recovery record/u);
});
