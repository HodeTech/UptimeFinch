import { readFileSync, statSync } from 'node:fs';
import { compareIdentifiers } from '../domain/identifiers.ts';
import { isContractId } from '../domain/contracts.ts';
import { canonicalizeHostname } from '../domain/domains.ts';
import { validateGraph } from '../domain/m1/graph.ts';
import type { GraphNode, TrafficRegion } from '../domain/m1/types.ts';
import { isMinuteAligned, MINUTE_MS, minuteStartOf } from '../domain/time.ts';
import { AppError } from '../lib/errors.ts';
import type { AuditService } from '../services/audit.ts';
import { parseStrictJson } from '../lib/strict-json.ts';
import type { Intake, Registration } from '../services/intake.ts';
import { unpublishedFixturePage, type PageScope, type Registry, type SyntheticPage } from '../services/registry.ts';
import { sha256Hex } from '../lib/crypto.ts';

const MAX_MANIFEST_BYTES = 64 * 1024;
const STAGES = ['local', 'staging', 'production'] as const;
const OWNER_ROLES = ['product', 'responder', 'publisher', 'backupPublisher', 'domain', 'privacy'] as const;
type Stage = typeof STAGES[number];
type Labels = { en: string; tr: string };
type RegistrationPlan = Omit<Registration, 'componentId' | 'activeFrom'> & { componentKey: string };
type Source =
  | { kind: 'manual' }
  | { kind: 'probe'; series: string; targetRevision: string; url: string; producers: { a: string; b: string } }
  | { kind: 'traffic'; series: string; targetRevision: string; producer: string; region: TrafficRegion };

export interface OnboardingManifest {
  version: '1.0';
  scope: { orgId: string; productId: string; envId: string; stage: Stage };
  page: { key: string; productName: string; environmentName: string; titles: Labels; hostname: string; fallbackUrl: string };
  owners: Record<typeof OWNER_ROLES[number], string>;
  map: string;
  release: string;
  components: { key: string; labels: Labels; source: Source; dependsOn: string[] }[];
}

function invalid(field: string, message: string): never {
  throw new Error(`${field}: ${message}`);
}

function record(value: unknown, field: string): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) invalid(field, 'expected an object');
  return value as Record<string, unknown>;
}

function fields(value: unknown, field: string, keys: readonly string[]) {
  const object = record(value, field);
  if (Object.keys(object).some((key) => !keys.includes(key))) invalid(field, 'unknown field');
  for (const key of keys) if (!Object.hasOwn(object, key)) invalid(`${field}.${key}`, 'required');
  return object;
}

function id(value: unknown, field: string, max = 64): string {
  return isContractId(value) && value.length <= max ? value : invalid(field, 'expected a bounded lowercase identifier');
}

function label(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim() || value.length > 240 || /[<>\p{Cc}\p{Cf}]/u.test(value)) {
    invalid(field, 'expected plain text, 1–240 characters');
  }
  return value;
}

function labels(value: unknown, field: string): Labels {
  const { en, tr } = fields(value, field, ['en', 'tr']);
  return { en: label(en, `${field}.en`), tr: label(tr, `${field}.tr`) };
}

function host(value: unknown, field: string, stage: Stage): string {
  if (typeof value !== 'string') invalid(field, 'expected a DNS hostname');
  let name: string;
  try {
    name = canonicalizeHostname(value);
  } catch {
    return invalid(field, 'expected a DNS hostname');
  }
  if (stage === 'local' ? !name.endsWith('.localhost') : /\.(?:localhost|local)$/u.test(name)) {
    invalid(field, 'hostname does not match the declared environment');
  }
  return name;
}

function endpoint(value: unknown, field: string, stage: Stage): URL {
  if (typeof value !== 'string' || value.length > 1024 || !/^https?:\/\/[^/@]+(?:\/|$)/u.test(value) || /[\s\\?#\p{Cf}\p{Cc}]/u.test(value)) {
    invalid(field, 'expected a fixed URL without query or fragment');
  }
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return invalid(field, 'expected an absolute URL');
  }
  if (url.username || url.password || (stage === 'local'
    ? url.protocol !== 'http:' && url.protocol !== 'https:'
    : url.protocol !== 'https:' || !!url.port)) {
    invalid(field, 'expected a URL without credentials and with HTTPS on its default port outside local rehearsal');
  }
  url.hostname = host(url.hostname, field, stage);
  return url;
}

export function readSource(value: unknown, field: string, stage: Stage): Source {
  const kind = record(value, field).kind;
  if (kind === 'manual') {
    fields(value, field, ['kind']);
    return { kind };
  }
  const shared = ['kind', 'series', 'targetRevision'];
  if (kind === 'probe') {
    const input = fields(value, field, [...shared, 'url', 'producers']);
    const producers = fields(input.producers, `${field}.producers`, ['a', 'b']);
    const a = id(producers.a, `${field}.producers.a`);
    const b = id(producers.b, `${field}.producers.b`);
    if (a === b) invalid(`${field}.producers`, 'two regions require distinct producer identities');
    return { kind, series: id(input.series, `${field}.series`), targetRevision: id(input.targetRevision, `${field}.targetRevision`),
      url: endpoint(input.url, `${field}.url`, stage).href, producers: { a, b } };
  }
  if (kind === 'traffic') {
    const input = fields(value, field, [...shared, 'producer', 'region']);
    const { region } = input;
    if (region !== 'all' && region !== 'a' && region !== 'b') invalid(`${field}.region`, 'expected all, a or b');
    return { kind, series: id(input.series, `${field}.series`), targetRevision: id(input.targetRevision, `${field}.targetRevision`),
      producer: id(input.producer, `${field}.producer`), region };
  }
  return invalid(`${field}.kind`, 'expected manual, probe or traffic');
}

function readManifest(value: unknown): OnboardingManifest {
  const input = fields(value, 'manifest', ['version', 'scope', 'page', 'owners', 'map', 'release', 'components']);
  if (input.version !== '1.0') invalid('version', 'unsupported onboarding version');
  const scope = fields(input.scope, 'scope', ['orgId', 'productId', 'envId', 'stage']);
  const stage = STAGES.find((option) => option === scope.stage);
  if (!stage) invalid('scope.stage', 'expected local, staging or production');
  const page = fields(input.page, 'page', ['key', 'productName', 'environmentName', 'titles', 'hostname', 'fallbackUrl']);
  const hostname = host(page.hostname, 'page.hostname', stage);
  const fallback = endpoint(page.fallbackUrl, 'page.fallbackUrl', stage);
  if (fallback.hostname === hostname || (stage === 'local' &&
      (hostname.endsWith('-bulletin.localhost') || !fallback.hostname.endsWith('-bulletin.localhost') || fallback.pathname !== '/'))) {
    invalid('page.fallbackUrl', 'expected a separate bulletin host');
  }
  const ownerInput = fields(input.owners, 'owners', OWNER_ROLES);
  const owners = Object.fromEntries(OWNER_ROLES.map((role) => [role, id(ownerInput[role], `owners.${role}`)])) as OnboardingManifest['owners'];
  if (owners.publisher === owners.backupPublisher) invalid('owners', 'publisher and alternate must be distinct');
  if (!Array.isArray(input.components) || input.components.length < 1 || input.components.length > 50) {
    invalid('components', 'expected 1–50 components');
  }
  const components = input.components.map((entry: unknown, index) => {
    const path = `components[${index}]`;
    const item = fields(entry, path, ['key', 'labels', 'source', 'dependsOn']);
    if (!Array.isArray(item.dependsOn) || item.dependsOn.length > 49) invalid(`${path}.dependsOn`, 'expected at most 49 component keys');
    const dependsOn = item.dependsOn.map((dependency: unknown) => id(dependency, `${path}.dependsOn`));
    if (new Set(dependsOn).size !== dependsOn.length) invalid(`${path}.dependsOn`, 'duplicate dependency');
    return { key: id(item.key, `${path}.key`), labels: labels(item.labels, `${path}.labels`),
      source: readSource(item.source, `${path}.source`, stage), dependsOn };
  });
  return {
    version: '1.0',
    scope: { orgId: id(scope.orgId, 'scope.orgId'), productId: id(scope.productId, 'scope.productId'), envId: id(scope.envId, 'scope.envId', 51), stage },
    page: { key: id(page.key, 'page.key'), productName: label(page.productName, 'page.productName'),
      environmentName: label(page.environmentName, 'page.environmentName'), titles: labels(page.titles, 'page.titles'), hostname, fallbackUrl: fallback.href },
    owners, map: id(input.map, 'map'), release: id(input.release, 'release'), components,
  };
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
  return parseOnboardingManifest(readFileSync(path, 'utf8'));
}

export function parseOnboardingManifest(raw: string): OnboardingManifest {
  const manifest = readManifest(parseStrictJson(raw, MAX_MANIFEST_BYTES, 16));
  plannedRegistrations(manifest);
  return manifest;
}

type SourceComponent = Pick<OnboardingManifest['components'][number], 'key' | 'source' | 'dependsOn'>;
export function validateSourceMap(components: SourceComponent[], pageHosts: Set<string>): void {
  const series = new Set<string>();
  const producerRoles = new Map<string, string>();
  function assign(producer: string, role: string) {
    const prior = producerRoles.get(producer);
    if (prior && prior !== role) invalid('components', 'a producer cannot span probe regions or mix probe and traffic access');
    producerRoles.set(producer, role);
  }
  const byKey = new Map(components.map((item) => [item.key, item]));
  validateGraph(components.map(({ key, source, dependsOn }): GraphNode => {
    if ((source.kind === 'manual' && dependsOn.length > 0) ||
        dependsOn.some((dependency) => byKey.get(dependency)?.source.kind === 'manual')) {
      invalid('components', 'manual components cannot participate in automated dependencies');
    }
    if (source.kind === 'manual') return { key, kind: 'manual', dependsOn };
    if (series.has(source.series)) invalid('components', 'an evidence series can belong to only one component');
    series.add(source.series);
    if (source.kind === 'probe') {
      if (pageHosts.has(new URL(source.url).hostname)) invalid('components', 'product probes cannot target the status page or its bulletin');
      assign(source.producers.a, 'runner-a');
      assign(source.producers.b, 'runner-b');
    } else assign(source.producer, 'exporter');
    return { key, kind: 'measured', source: { type: source.kind, series: source.series }, dependsOn };
  }));
}

export function validateOnboardingSet(manifests: readonly OnboardingManifest[]): void {
  const environments = new Set<string>();
  const hosts = new Set<string>();
  const owners = new Map<string, string>();
  for (const { scope, page } of manifests) {
    if (environments.has(scope.envId)) invalid('scope.envId', 'duplicate initial environment in this set');
    environments.add(scope.envId);
    const prior = owners.get(scope.productId);
    if (prior && prior !== scope.orgId) invalid('scope.productId', 'a product ID cannot belong to two organizations');
    owners.set(scope.productId, scope.orgId);
    for (const name of [page.hostname, new URL(page.fallbackUrl).hostname]) {
      if (hosts.has(name)) invalid('page', 'a main or bulletin host is already reserved in this set');
      hosts.add(name);
    }
  }
  for (const { components } of manifests) {
    if (components.some(({ source }) => source.kind === 'probe' && hosts.has(new URL(source.url).hostname))) {
      invalid('components', 'product probes cannot target a status page or bulletin in this set');
    }
  }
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
