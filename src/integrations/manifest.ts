import { isContractId } from '../domain/contracts.ts';
import { reservedHost, canonicalizeHostname } from '../domain/domains.ts';
import { validateGraph } from '../domain/m1/graph.ts';
import type { GraphNode, TrafficRegion } from '../domain/m1/types.ts';
import { parseStrictJson } from '../lib/strict-json.ts';
export const MAX_MANIFEST_BYTES = 64 * 1024;
const STAGES = ['local', 'staging', 'production'] as const;
const OWNER_ROLES = ['product', 'responder', 'publisher', 'backupPublisher', 'domain', 'privacy'] as const;
type Stage = (typeof STAGES)[number];
type Labels = { en: string; tr: string };
type Source =
  | { kind: 'manual' }
  | { kind: 'probe'; series: string; targetRevision: string; url: string; producers: { a: string; b: string } }
  | { kind: 'traffic'; series: string; targetRevision: string; producer: string; region: TrafficRegion };

export interface OnboardingManifest {
  version: '1.0';
  scope: { orgId: string; productId: string; envId: string; stage: Stage };
  page: {
    key: string;
    productName: string;
    environmentName: string;
    titles: Labels;
    hostname: string;
    fallbackUrl: string;
  };
  owners: Record<(typeof OWNER_ROLES)[number], string>;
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
  if (typeof value !== 'string' || !value.trim() || value.length > 240 ||
      value !== value.trim().normalize('NFC') || /[<>\p{Cc}\p{Cf}\p{Cs}\uFFFD\u2028\u2029]|\s{2}/u.test(value)) {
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

function endpoint(value: unknown, field: string, stage: Stage, publicHttp = false): URL {
  if (
    typeof value !== 'string' ||
    value.length > 1024 ||
    !/^https?:\/\/[^/@]+(?:\/|$)/u.test(value) ||
    /[\s\\?#\p{Cf}\p{Cc}]/u.test(value)
  ) {
    invalid(field, 'expected a fixed URL without query or fragment');
  }
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return invalid(field, 'expected an absolute URL');
  }
  if (
    url.username ||
    url.password ||
    (stage === 'local'
      ? url.protocol !== 'http:' && url.protocol !== 'https:'
      : (url.protocol !== 'https:' && !(publicHttp && url.protocol === 'http:')) || !!url.port)
  ) {
    invalid(
      field,
      publicHttp
        ? 'expected an HTTP or HTTPS URL without credentials on its default port'
        : 'expected a URL without credentials and with HTTPS on its default port outside local rehearsal'
    );
  }
  url.hostname = host(url.hostname, field, stage);
  return url;
}

export function readSource(value: unknown, field: string, stage: Stage, publicHttp = false): Source {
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
    return {
      kind,
      series: id(input.series, `${field}.series`),
      targetRevision: id(input.targetRevision, `${field}.targetRevision`),
      url: endpoint(input.url, `${field}.url`, stage, publicHttp).href,
      producers: { a, b },
    };
  }
  if (kind === 'traffic') {
    const input = fields(value, field, [...shared, 'producer', 'region']);
    const { region } = input;
    if (region !== 'all' && region !== 'a' && region !== 'b') invalid(`${field}.region`, 'expected all, a or b');
    return {
      kind,
      series: id(input.series, `${field}.series`),
      targetRevision: id(input.targetRevision, `${field}.targetRevision`),
      producer: id(input.producer, `${field}.producer`),
      region,
    };
  }
  return invalid(`${field}.kind`, 'expected manual, probe or traffic');
}

function readManifest(value: unknown): OnboardingManifest {
  const input = fields(value, 'manifest', ['version', 'scope', 'page', 'owners', 'map', 'release', 'components']);
  if (input.version !== '1.0') invalid('version', 'unsupported onboarding version');
  const scope = fields(input.scope, 'scope', ['orgId', 'productId', 'envId', 'stage']);
  const stage = STAGES.find((option) => option === scope.stage);
  if (!stage) invalid('scope.stage', 'expected local, staging or production');
  const page = fields(input.page, 'page', [
    'key',
    'productName',
    'environmentName',
    'titles',
    'hostname',
    'fallbackUrl',
  ]);
  const hostname = host(page.hostname, 'page.hostname', stage);
  const fallback = endpoint(page.fallbackUrl, 'page.fallbackUrl', stage);
  if (
    fallback.hostname === hostname ||
    (stage === 'local' &&
      (hostname.endsWith('-bulletin.localhost') ||
        !fallback.hostname.endsWith('-bulletin.localhost') ||
        fallback.pathname !== '/'))
  ) {
    invalid('page.fallbackUrl', 'expected a separate bulletin host');
  }
  const ownerInput = fields(input.owners, 'owners', OWNER_ROLES);
  const owners = Object.fromEntries(
    OWNER_ROLES.map((role) => [role, id(ownerInput[role], `owners.${role}`)])
  ) as OnboardingManifest['owners'];
  if (owners.publisher === owners.backupPublisher) invalid('owners', 'publisher and alternate must be distinct');
  if (!Array.isArray(input.components) || input.components.length < 1 || input.components.length > 50) {
    invalid('components', 'expected 1–50 components');
  }
  const components = input.components.map((entry: unknown, index) => {
    const path = `components[${index}]`;
    const item = fields(entry, path, ['key', 'labels', 'source', 'dependsOn']);
    if (!Array.isArray(item.dependsOn) || item.dependsOn.length > 49)
      invalid(`${path}.dependsOn`, 'expected at most 49 component keys');
    const dependsOn = item.dependsOn.map((dependency: unknown) => id(dependency, `${path}.dependsOn`));
    if (new Set(dependsOn).size !== dependsOn.length) invalid(`${path}.dependsOn`, 'duplicate dependency');
    return {
      key: id(item.key, `${path}.key`),
      labels: labels(item.labels, `${path}.labels`),
      source: readSource(item.source, `${path}.source`, stage),
      dependsOn,
    };
  });
  return {
    version: '1.0',
    scope: {
      orgId: id(scope.orgId, 'scope.orgId'),
      productId: id(scope.productId, 'scope.productId'),
      envId: id(scope.envId, 'scope.envId', 51),
      stage,
    },
    page: {
      key: id(page.key, 'page.key'),
      productName: label(page.productName, 'page.productName'),
      environmentName: label(page.environmentName, 'page.environmentName'),
      titles: labels(page.titles, 'page.titles'),
      hostname,
      fallbackUrl: fallback.href,
    },
    owners,
    map: id(input.map, 'map'),
    release: id(input.release, 'release'),
    components,
  };
}

export function parseOnboardingManifest(raw: string): OnboardingManifest {
  return validateManifestValue(parseStrictJson(raw, MAX_MANIFEST_BYTES, 16));
}

// For already parsed, independently byte-bounded application candidates.
export function validateManifestValue(value: unknown): OnboardingManifest {
  const manifest = readManifest(value);
  validateSourceMap(
    manifest.components,
    new Set([manifest.page.hostname, new URL(manifest.page.fallbackUrl).hostname])
  );
  return manifest;
}

type SourceComponent = Pick<OnboardingManifest['components'][number], 'key' | 'source' | 'dependsOn'>;
export function validateSourceMap(components: SourceComponent[], pageHosts: Set<string>): void {
  const series = new Set<string>();
  const producerRoles = new Map<string, string>();
  function assign(producer: string, role: string) {
    const prior = producerRoles.get(producer);
    if (prior && prior !== role)
      invalid('components', 'a producer cannot span probe regions or mix probe and traffic access');
    producerRoles.set(producer, role);
  }
  const byKey = new Map(components.map((item) => [item.key, item]));
  validateGraph(
    components.map(({ key, source, dependsOn }): GraphNode => {
      if (
        (source.kind === 'manual' && dependsOn.length > 0) ||
        dependsOn.some((dependency) => byKey.get(dependency)?.source.kind === 'manual')
      ) {
        invalid('components', 'manual components cannot participate in automated dependencies');
      }
      if (source.kind === 'manual') return { key, kind: 'manual', dependsOn };
      if (series.has(source.series)) invalid('components', 'an evidence series can belong to only one component');
      series.add(source.series);
      if (source.kind === 'probe') {
        if (reservedHost(new URL(source.url).hostname, pageHosts))
          invalid('components', 'product probes cannot target the status page or its bulletin');
        assign(source.producers.a, 'runner-a');
        assign(source.producers.b, 'runner-b');
      } else assign(source.producer, 'exporter');
      return { key, kind: 'measured', source: { type: source.kind, series: source.series }, dependsOn };
    })
  );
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
    if (
      components.some(({ source }) => source.kind === 'probe' && reservedHost(new URL(source.url).hostname, hosts))
    ) {
      invalid('components', 'product probes cannot target a status page or bulletin in this set');
    }
  }
}
