import { readFileSync, statSync } from 'node:fs';
import { compareIdentifiers } from '../domain/identifiers.ts';
import { isMinuteAligned, MINUTE_MS, minuteStartOf } from '../domain/time.ts';
import { AppError } from '../lib/errors.ts';
import type { AuditService } from '../services/audit.ts';
import type { Intake, Registration } from '../services/intake.ts';
import { unpublishedFixturePage, type PageScope, type Registry, type SyntheticPage } from '../services/registry.ts';
import { sha256Hex } from '../lib/crypto.ts';

import { MAX_MANIFEST_BYTES, parseOnboardingManifest, validateSourceMap, type OnboardingManifest } from './manifest.ts';
export { parseOnboardingManifest, readSource, validateSourceMap, validateOnboardingSet, type OnboardingManifest } from './manifest.ts';

type RegistrationPlan = Omit<Registration, 'componentId' | 'activeFrom'> & { componentKey: string };
function invalid(field: string, message: string): never {
  throw new Error(`${field}: ${message}`);
}

function plannedRegistrations(manifest: OnboardingManifest): RegistrationPlan[] {
  const { map, release, page, components } = manifest;
  const pageHosts = new Set([page.hostname, new URL(page.fallbackUrl).hostname]);
  validateSourceMap(components, pageHosts);
  return components.flatMap(({ key, source }): RegistrationPlan[] => {
    if (source.kind === 'manual') return [];
    const common = { componentKey: key, series: source.series, kind: source.kind,
      targetRevision: source.targetRevision, map, release };
    if (source.kind === 'traffic') return [{ ...common, region: source.region, producer: source.producer }];
    return (['a', 'b'] as const).map((region) => ({ ...common, region, producer: source.producers[region] }));
  });
}

export function loadOnboardingManifest(path: string | URL): OnboardingManifest {
  const file = statSync(path);
  if (!file.isFile() || file.size > MAX_MANIFEST_BYTES) invalid('manifest', 'expected a regular JSON file of up to 64 KiB');
  return parseOnboardingManifest(new TextDecoder('utf-8', { fatal: true }).decode(readFileSync(path)));
}

function syntheticPage(manifest: OnboardingManifest, port: number): SyntheticPage {
  if (manifest.scope.stage !== 'local') invalid('scope.stage', 'only local manifests can be rehearsed');
  const { orgId, productId, envId } = manifest.scope;
  const fallback = new URL(manifest.page.fallbackUrl);
  if (!fallback.port) fallback.port = String(port);
  return {
    orgId, productId, envId, ...manifest.page, fallbackUrl: fallback.href,
    items: manifest.components.map(({ key, labels, source }) => ({ key, labels, kind: source.kind === 'manual' ? 'manual' : 'measured' })),
  };
}

export function provisionOnboardingPage(registry: Registry, requestId: string, manifest: OnboardingManifest) {
  return registry.provisionPage(requestId, syntheticPage(manifest, registry.stores.config.port), sha256Hex(JSON.stringify(manifest)));
}

function requireFutureStart(registry: Registry, activeFrom: number): void {
  if (!isMinuteAligned(activeFrom) || activeFrom <= minuteStartOf(registry.stores.config.clock())) {
    throw new RangeError('onboarding fixture requires a future UTC activation minute');
  }
}

/** Bootstrap an isolated synthetic page using the same registry and intake as the runtime. */
export function seedOnboardingFixture(registry: Registry, intake: Intake, manifest: OnboardingManifest, activeFrom: number, port = 8787) {
  requireFutureStart(registry, activeFrom);
  plannedRegistrations(manifest);
  let result: ReturnType<typeof registerOnboardingFixture> | undefined;
  registry.seedPage(syntheticPage(manifest, port), (scope) => {
    result = registerOnboardingFixture(registry, intake, manifest, scope, activeFrom);
  });
  if (!result) throw new Error('fixture registration did not complete');
  return result;
}

/** Give the staged fixture an initial evidence map and producer credentials. */
export function registerOnboardingFixture(registry: Registry, intake: Intake, manifest: OnboardingManifest, scope: PageScope, activeFrom: number) {
  requireFutureStart(registry, activeFrom);
  const plan = fixtureEvidencePlan(registry, manifest, scope, activeFrom);
  return registry.stores.registry.transaction(() => registry.stores.environment(scope.envId).transaction(() => {
    applyFixtureEvidenceMap(intake, scope, activeFrom, plan);
    const credentials = new Map(Array.from(plan.grants, ([producer, grant]) => [producer, intake.credential(scope, grant)]));
    return { scope, registrations: plan.registrations, credentials };
  }));
}

function fixtureEvidencePlan(registry: Registry, manifest: OnboardingManifest, scope: PageScope, activeFrom: number) {
  if (manifest.scope.stage !== 'local' || manifest.scope.orgId !== scope.orgId ||
      manifest.scope.productId !== scope.productId || manifest.scope.envId !== scope.envId) {
    invalid('scope', 'fixture registration requires the same local environment');
  }
  const plan = plannedRegistrations(manifest);
  const db = registry.stores.environment(scope.envId);
  const ids = new Map(db.all<{ id: string; key: string }>(`SELECT c.id,c.key FROM components c JOIN page_items i ON c.id=i.component_id
    WHERE i.env_id=? AND i.page_id=? AND c.env_id=i.env_id AND c.active=1 AND i.active=1`, [scope.envId, scope.pageId])
    .map(({ id: componentId, key }) => [key, componentId]));
  if (manifest.components.some(({ key }) => !ids.has(key))) invalid('components', 'fixture cannot find the approved component');
  const registrations = plan.map(({ componentKey, ...item }) => ({ ...item, componentId: ids.get(componentKey)!, activeFrom }));
  const edges = manifest.components.flatMap(({ key, dependsOn }) => dependsOn.map((required) => ({
    componentId: ids.get(key)!, requiresId: ids.get(required)!,
  })));
  const grants = new Map<string, { kind: 'runner' | 'exporter'; series: Set<string> }>();
  for (const { producer, kind, series } of registrations) {
    const grant = grants.get(producer);
    if (grant) grant.series.add(series);
    else grants.set(producer, { kind: kind === 'probe' ? 'runner' : 'exporter', series: new Set([series]) });
  }
  return { registrations, edges, grants: new Map(Array.from(grants, ([producer, grant]) =>
    [producer, { producer, kind: grant.kind, series: [...grant.series].sort(compareIdentifiers) }])) };
}

function applyFixtureEvidenceMap(intake: Intake, scope: PageScope, activeFrom: number, plan: ReturnType<typeof fixtureEvidencePlan>): void {
  if (plan.registrations.length) intake.registerSet(scope, plan.registrations);
  if (plan.edges.length) intake.setDependencies(scope, activeFrom, plan.edges);
}

/** Attach the first reviewed evidence map and ephemeral test producers to an existing private local placement. */
export function preparePrivateEvidence(registry: Registry, intake: Intake, audit: AuditService, requestId: string, manifest: OnboardingManifest) {
  const { envId, orgId } = manifest.scope;
  const database = registry.stores.registry;
  if (!database.get('SELECT 1 FROM local_provisioning WHERE env_id=? AND request_id=? AND ready_at IS NOT NULL', [envId, requestId]) ||
      registry.placementState(orgId, envId) !== 'ready') throw new AppError(409, 'conflict', 'a prepared private workspace is required');
  const { scope } = provisionOnboardingPage(registry, requestId, manifest);
  const db = registry.stores.environment(envId);
  return database.transaction(() => {
    requireUnpublishedFixture(registry, scope);
    const marker = db.get<{ detail_json: string }>(`SELECT detail_json FROM audit_events WHERE env_id=? AND page_id=?
      AND target_id=? AND action='setup.synthetic-evidence-map' LIMIT 1`, [envId, scope.pageId, requestId]);
    const activeFrom = marker ? Number((JSON.parse(marker.detail_json) as { activeFrom: number }).activeFrom)
      : minuteStartOf(registry.stores.config.clock()) + MINUTE_MS;
    if (!isMinuteAligned(activeFrom)) throw new AppError(409, 'conflict', 'review the recorded fixture map before retrying');
    const plan = fixtureEvidencePlan(registry, manifest, scope, activeFrom);
    // Validate existing grants and stage new ones under the registry lock before committing the environment map.
    const credentials = new Map(Array.from(plan.grants, ([producer, grant]) => {
      const row = database.get<{ id: string; kind: string; active: number; series_allowlist_json: string; origin: string | null; purpose: string }>(
        'SELECT id,kind,active,series_allowlist_json,origin,purpose FROM api_credentials WHERE env_id=? AND producer=?', [envId, producer]);
      if (!row) return [producer, intake.credential(scope, { ...grant, purpose: 'fixture' })];
      if (row.active !== 1 || row.kind !== grant.kind || row.origin !== null || row.purpose !== 'fixture' ||
          JSON.stringify((JSON.parse(row.series_allowlist_json) as string[]).sort(compareIdentifiers)) !== JSON.stringify(grant.series)) {
        throw new AppError(409, 'conflict', 'review existing producer authority before retrying');
      }
      return [producer, row.id];
    }));
    db.transaction(() => {
      if (marker) {
        const initial = db.all<{ series: string; region: string; producer: string; map_key: string; release_key: string; component_id: string; target_revision: string }>(
          'SELECT * FROM series_registrations WHERE env_id=? AND from_slot=? AND to_slot IS NULL', [envId, activeFrom]);
        const dependencies = db.get<{ effective_slot: number; edges_json: string }>(
          'SELECT effective_slot,edges_json FROM dependency_revisions ORDER BY effective_slot DESC LIMIT 1');
        if (initial.length !== plan.registrations.length || initial.some((row) => !plan.registrations.some((expected) =>
          expected.series === row.series && expected.region === row.region && expected.producer === row.producer && expected.map === row.map_key &&
          expected.release === row.release_key && expected.componentId === row.component_id && expected.targetRevision === row.target_revision)) ||
          dependencies?.edges_json !== JSON.stringify(plan.edges) || (plan.edges.length > 0 && dependencies.effective_slot !== activeFrom)) {
          throw new AppError(409, 'conflict', 'review changes to the staged evidence map before retrying');
        }
        return;
      }
      if (db.get('SELECT 1 FROM series_registrations LIMIT 1') || db.get(`SELECT 1 FROM dependency_revisions
        WHERE effective_slot>=0 OR json_array_length(edges_json)>0 LIMIT 1`)) {
        throw new AppError(409, 'conflict', 'workspace already has an evidence map');
      }
      applyFixtureEvidenceMap(intake, scope, activeFrom, plan);
      audit.record({ scope, actor: { type: 'bootstrap', id: 'local-evidence' }, action: 'setup.synthetic-evidence-map',
        targetType: 'placement-request', targetId: requestId, outcome: 'allowed', detail: { activeFrom } });
    }, false);
    return { scope, activeFrom, registrations: plan.registrations, credentials };
  });
}

export function requireUnpublishedFixture(registry: Registry, scope: PageScope): void {
  if (registry.placementState(scope.orgId, scope.envId) !== 'ready' || unpublishedFixturePage(registry.stores, scope.envId) !== scope.pageId) {
    throw new AppError(409, 'conflict', 'synthetic signal requires a private workspace that has never been published');
  }
}
