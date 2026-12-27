import { reservedApplication } from './reservations.ts';
import {
  validatePreferences,
  checkDestination,
  readPreference,
  type ConnectionRequest,
} from '../monitoring/requests.ts';
import { parse } from 'tldts';
import { reservedHost, canonicalizeHostname } from '../../domain/domains.ts';
import { PLANS, type Plan } from '../../domain/plans.ts';
import {
  validateManifestValue,
  MAX_MANIFEST_BYTES,
  validateSourceMap,
  type OnboardingManifest,
} from '../../integrations/manifest.ts';
import { AppError } from '../../lib/errors.ts';
import { parseStrictJson } from '../../lib/strict-json.ts';
import { check, field, type Store } from '../core.ts';
import { colors, locales, type Language } from '../public.ts';
import { oneLine, validate } from '../publication.ts';
import { order } from './payment.ts';
import { accepting, pilotOffer, offerRevision, termsRevision, type Application } from './entry.ts';

export type Candidate = {
  company: string;
  title: string;
  domain: string;
  host: string;
  plan: Plan;
  primary: Language;
  // Absent on original, dual-language candidates. V1 always retains EN and TR.
  audience?: { languages: Language[]; names: Partial<Record<Language, string[]>> };
  color: keyof typeof colors;
  manifest: OnboardingManifest;
  // Optional private requests have no producer identity or dispatch authority.
  requests?: ConnectionRequest[];
};
export function template(id: string, plan: Plan, locale: Language): Candidate {
  const manifest: OnboardingManifest = {
    version: '1.0',
    scope: { orgId: 'org-' + id, productId: 'product-' + id, envId: 'env-' + id, stage: 'staging' },
    page: {
      key: 'status',
      productName: 'Product',
      environmentName: 'Staging',
      titles: { en: 'Service status', tr: 'Hizmet durumu' },
      hostname: id + '.stage.example',
      fallbackUrl: 'https://' + id + '.bulletin.example/',
    },
    owners: {
      product: id,
      responder: 'responder-' + id,
      publisher: 'publisher-' + id,
      backupPublisher: 'alternate-' + id,
      domain: 'domain-' + id,
      privacy: 'privacy-' + id,
    },
    map: 'map-' + id,
    release: 'release-' + id,
    components: [{ key: 'main', labels: { en: 'API', tr: 'API' }, source: { kind: 'manual' }, dependsOn: [] }],
  };
  return { company: '', title: '', domain: '', host: '', plan, primary: locale, color: 'forest', manifest };
}
function valid(value: unknown, path: string): asserts value {
  if (!value) throw new AppError(422, 'invalid', 'Check application field', { detail: { path } });
}
function proposalPlan(value: string): Plan {
  valid(typeof value === 'string' && Object.hasOwn(PLANS, value), 'plan');
  return value as Plan;
}
function host(value: string, path: string) {
  try {
    return canonicalizeHostname(value);
  } catch {
    valid(false, path);
  }
}
function text(value: string, path: string, max = 64) {
  try {
    return oneLine(value, max);
  } catch {
    valid(false, path);
  }
}
function fixed(m: OnboardingManifest) {
  return JSON.stringify([
    m.scope,
    m.page.key,
    m.page.hostname,
    m.page.fallbackUrl,
    m.page.environmentName,
    m.map,
    m.release,
    m.owners,
  ]);
}
export function parseManifest(raw: string) {
  return checkedManifest(() => parseStrictJson(raw, MAX_MANIFEST_BYTES, 16));
}
function checkedManifest(read: () => unknown) {
  try {
    return validateManifestValue(read());
  } catch (error) {
    if (error instanceof AppError) throw error;
    const path =
      error instanceof Error
        ? /^(?:components|page|owners|scope|map|release|version|manifest)[.\w[\]]{0,64}(?=:)/u.exec(
            error.message
          )?.[0]
        : undefined;
    valid(false, path ?? 'manifest');
  }
}
export function visitorLanguages(d: Candidate): Language[] {
  return d.audience?.languages ?? ['en', 'tr'];
}

export function visitorName(d: Candidate, index: number, language: Language) {
  const item = d.manifest.components[index]!;
  return language === 'en' || language === 'tr' ? item.labels[language] : (d.audience?.names[language]?.[index] ?? '');
}

function validatedAudience(data: Candidate, count: number) {
  if (!Object.hasOwn(data, 'audience')) return undefined;
  const audience = data.audience;
  valid(audience && typeof audience === 'object' && Object.keys(audience).length === 2, 'primary');
  const { languages, names } = audience;
  valid(
    Array.isArray(languages) &&
      languages.length <= locales.length &&
      languages.every((l) => locales.includes(l)) &&
      languages.includes(data.primary) &&
      new Set(languages).size === languages.length,
    'primary'
  );
  const extra = languages.filter((l) => l !== 'en' && l !== 'tr');
  valid(
    names && typeof names === 'object' && !Array.isArray(names) && Object.keys(names).length === extra.length,
    'primary'
  );
  for (const l of extra) {
    const column = names[l];
    valid(Array.isArray(column) && column.length === count, 'components');
    const seen = new Set<string>();
    for (const [i, name] of column.entries()) {
      const path = l + i;
      valid(text(name, path, 240) === name && !/[<>]/u.test(name) && !seen.has(name.toLowerCase()), path);
      seen.add(name.toLowerCase());
    }
  }
  return { languages, names };
}

export function normalize(id: string, data: Candidate): Candidate {
  valid(
    data &&
      typeof data === 'object' &&
      Object.keys(data).length ===
        8 + Number(Object.hasOwn(data, 'requests')) + Number(Object.hasOwn(data, 'audience')) &&
      ['company', 'title', 'domain', 'host', 'plan', 'primary', 'color', 'manifest'].every((k) =>
        Object.hasOwn(data, k)
      ),
    'manifest'
  );
  const manifest = checkedManifest(() => data.manifest);
  const audience = validatedAudience(data, manifest.components.length);
  const domain = host(data.domain, 'domain'),
    requested = host(data.host, 'host');
  valid(
    requested.endsWith('.' + domain) &&
      requested.length <= 238 &&
      !/(^|\.)(?:uptimefinch\.com|localhost|local|internal|stage\.example|bulletin\.example)$/u.test(domain),
    'host'
  );
  const offer = proposalPlan(data.plan),
    cap = PLANS[offer];
  const title = text(data.title, 'title');
  validate({
    version: 1,
    plan: offer,
    host: requested,
    title,
    color: data.color,
    primary: data.primary,
    languages: visitorLanguages(data),
    services: manifest.components.map((c) => c.key),
  });
  for (const language of ['en', 'tr'] as const) {
    const seen = new Set<string>();
    for (const [i, x] of manifest.components.entries()) {
      const label = x.labels[language];
      valid(
        oneLine(label, 240) === label && !seen.has(label.toLowerCase()),
        'components[' + i + '].labels.' + language
      );
      seen.add(label.toLowerCase());
    }
  }
  valid(audience || data.primary === 'en' || data.primary === 'tr', 'primary');
  valid(typeof data.color === 'string' && Object.hasOwn(colors, data.color), 'color');
  valid(fixed(manifest) === fixed(template(id, offer, data.primary).manifest), 'scope');
  valid(manifest.components.length <= cap.components, 'components');
  for (const [i, item] of manifest.components.entries()) {
    if (item.source.kind === 'probe') {
      const url = new URL(item.source.url);
      valid(
        (url.hostname === domain || url.hostname.endsWith('.' + domain)) &&
          url.hostname !== requested &&
          /^\/[A-Za-z0-9_./-]{0,239}$/u.test(url.pathname),
        'components[' + i + '].source.url'
      );
    }
  }
  const requests = validatePreferences(
    data.requests === undefined ? [] : data.requests,
    manifest.components.map((c) => c.key),
    domain,
    requested,
    offer
  );
  valid(
    requests.every((q) => manifest.components.some((c) => c.key === q.key && c.source.kind === 'manual')),
    'components'
  );
  for (const kind of ['probe', 'traffic'] as const) {
    const active = manifest.components.filter((c) => c.source.kind === kind);
    const pending = requests.filter((q) => q.preference.kind === kind);
    const limit = kind === 'probe' ? 'checks' : 'series';
    valid(active.length + pending.length <= cap[limit], limit);
  }
  const series = new Set(manifest.components.flatMap((c) => (c.source.kind === 'manual' ? [] : [c.source.series])));
  for (const q of requests) if (q.preference.kind === 'traffic') valid(!series.has(q.preference.series), 'series');
  return {
    company: text(data.company, 'company'),
    title,
    domain,
    host: requested,
    plan: offer,
    primary: data.primary,
    color: data.color,
    manifest,
    ...(requests.length ? { requests } : {}),
    ...(audience ? { audience } : {}),
  };
}
export function settings(d: Candidate) {
  return JSON.stringify({
    title: d.title,
    primary: d.primary,
    languages: visitorLanguages(d),
    color: d.color,
    plan: d.plan,
    labels: Object.fromEntries(
      d.manifest.components.map((c, i) => [
        c.key,
        Object.fromEntries(visitorLanguages(d).map((l) => [l, visitorName(d, i, l)])),
      ])
    ),
  });
}
export function checkProbeHost(store: Store, page: string, host: string) {
  const now = store.now;
  const conflict = store.config.monitoring?.targets.some(
    (p) => p.page !== page && p.expires > now && p.source.kind === 'probe' && new URL(p.source.url).hostname === host
  );
  check(!conflict, 409);
}
export function validateProposal(store: Store, a: Application, data: Candidate, revision = offerRevision) {
  const d = normalize(a.id, data);
  if (a.state === 'draft' && !accepting(store, d.plan)) valid(order(store, a.id)?.plan === d.plan, 'plan');
  if (a.state === 'draft' && store.config.monitoring?.mode === 'external')
    valid(
      d.manifest.components.every((c) => c.source.kind === 'manual'),
      'externalSource'
    );
  const { productName, titles } = d.manifest.page;
  valid(text(productName, 'page.productName', 240) === productName, 'page.productName');
  for (const locale of ['en', 'tr'] as const) {
    const path = 'page.titles.' + locale;
    valid(text(titles[locale], path, 240) === titles[locale], path);
  }
  valid(!!parse(d.domain, { allowPrivateDomains: true }).domain, 'domain');
  if (a.state === 'draft')
    check(
      !store.db.get(
        `SELECT 1 FROM platforms WHERE domain=?
      UNION ALL SELECT 1 FROM trial_history WHERE domain=?
      UNION ALL SELECT 1 FROM admission_application a WHERE domain=? AND id<>? AND ${reservedApplication} LIMIT 1`,
        [d.domain, d.domain, d.domain, a.id]
      ),
      409
    );
  checkProbeHost(store, a.id, d.host);
  const reserved = new Set([...(store.config.hosts ?? []), ...(store.config.monitoring?.bulletinHosts ?? [])]);
  check(
    !reserved.has(d.host) &&
      !reserved.has(d.manifest.page.hostname) &&
      !reserved.has(new URL(d.manifest.page.fallbackUrl).hostname),
    409
  );
  const probes = d.manifest.components.flatMap((c) =>
    c.source.kind === 'probe' ? [new URL(c.source.url).hostname] : []
  );
  for (const { key, preference } of d.requests ?? []) {
    checkDestination(store, preference, String(d.manifest.components.findIndex((c) => c.key === key)));
    if (preference.kind === 'probe') probes.push(new URL(preference.url).hostname);
  }
  for (const name of [d.host, d.manifest.page.hostname, new URL(d.manifest.page.fallbackUrl).hostname])
    reserved.add(name);
  check(!probes.some((host) => reservedHost(host, reserved)), 409);
  const names = JSON.stringify([
    d.host,
    d.manifest.page.hostname,
    new URL(d.manifest.page.fallbackUrl).hostname,
    ...probes,
  ]);
  check(
    !store.db.get(
      `SELECT 1 FROM pages WHERE host IN (SELECT value FROM json_each(?))
 UNION ALL SELECT 1 FROM host_claim WHERE host IN (SELECT value FROM json_each(?))
 UNION ALL SELECT 1 FROM admission_application a WHERE id<>? AND host IN (SELECT value FROM json_each(?)) AND ${reservedApplication}
 LIMIT 1`,
      [names, names, a.id, names]
    ),
    409
  );
  try {
    validateSourceMap(d.manifest.components, reserved);
  } catch {
    valid(false, 'components');
  }
  const candidate = JSON.stringify(d);
  valid(Buffer.byteLength(candidate) <= 320 * 1024, 'candidate');
  const digest = store.hash(
    'admission-candidate',
    JSON.stringify([a.id, a.owner, revision, termsRevision, a.locale, candidate])
  );
  return { d, candidate, digest };
}
export function recheck(store: Store, a: Application) {
  const current = validateProposal(store, a, JSON.parse(a.candidate), a.offer);
  check(
    (a.offer === offerRevision || a.offer === pilotOffer) &&
      a.terms === termsRevision &&
      a.accepted &&
      current.digest === a.digest &&
      current.candidate === a.candidate &&
      current.d.plan === a.plan &&
      current.d.host === a.host &&
      current.d.domain === a.domain,
    409
  );
  return current.d;
}
export const maxRows = 50;

export function formRows(f: URLSearchParams, fallback: number) {
  if (!f.has('rows')) return fallback;
  const rows = Number(field(f, 'rows'));
  check(Number.isInteger(rows) && rows >= 1 && rows <= maxRows, 400);
  return rows;
}

export function editorKeys(rows: number) {
  const columns = [...locales, 'kind', 'url', 'marker', 'series', 'region', 'remove'];
  return [
    'company',
    'title',
    'domain',
    'host',
    'plan',
    'primary',
    'color',
    'product',
    'en',
    'tr',
    'rows',
    'basis',
    'proofOfBasis',
    'previousPrimary',
    'panel',
    ...locales.map((l) => 'show_' + l),
    ...Array.from({ length: rows }, (_, i) => columns.map((k) => k + i)).flat(),
  ];
}

export function guided(a: Application, f: URLSearchParams) {
  const d: Candidate = JSON.parse(a.candidate);
  const m = d.manifest;
  const modern = f.has('rows');
  const rows = formRows(f, m.components.length + 1);
  exact(f, editorKeys(rows));
  if (modern) check(rows >= m.components.length, 400);
  const primary = field(f, 'primary') as Language;
  valid(locales.includes(primary), 'primary');
  const enabled = locales.filter((l) => l === primary || field(f, 'show_' + l) === 'on');
  const names: NonNullable<Candidate['audience']>['names'] = {};
  const title = field(f, 'title').trim().normalize('NFC');
  const next: Candidate = {
    ...d,
    company: field(f, 'company').trim().normalize('NFC'),
    title,
    domain: field(f, 'domain').trim(),
    host: field(f, 'host').trim(),
    plan: proposalPlan(field(f, 'plan')),
    primary,
    color: field(f, 'color') as Candidate['color'],
  };
  if (modern) {
    // Guided applications use the public title. Preserve distinct imported metadata.
    for (const k of ['company', 'title'] as const) next[k] = text(next[k], k);
    if (!d.title || m.page.productName === d.title) m.page.productName = next.title;
    for (const l of ['en', 'tr'] as const) if (!d.title || m.page.titles[l] === d.title) m.page.titles[l] = next.title;
    next.audience = { languages: enabled, names };
  } else {
    m.page.productName = field(f, 'product');
    m.page.titles = { en: field(f, 'en'), tr: field(f, 'tr') };
    delete next.audience;
  }
  const requests: ConnectionRequest[] = [];
  const result: OnboardingManifest['components'] = [];
  const reserved = new Set(m.components.map((item) => item.key));
  const seen = new Set<string>();
  for (let i = 0; i < rows; i++) {
    const old = m.components[i];
    const kind = field(f, 'kind' + i);
    const en = field(f, 'en' + i),
      tr = field(f, 'tr' + i);
    if (field(f, 'remove' + i) === 'on' || (!modern && !old && !en && !tr && (!kind || kind === 'manual'))) continue;
    let key = old?.key ?? 'service-' + (i + 1);
    while (!old && reserved.has(key)) key += 'a';
    reserved.add(key);
    let labels = { en, tr };
    if (modern) {
      valid(result.length < PLANS[next.plan].components, 'components');
      const main = text(field(f, primary + i), primary + i, 240);
      labels = { en: main, tr: main };
      for (const l of enabled) {
        const label = text(field(f, l + i).trim() || main, l + i, 240);
        const unique = l + '/' + label.toLowerCase();
        valid(!/[<>]/u.test(label) && !seen.has(unique), l + i);
        seen.add(unique);
        if (l === 'en' || l === 'tr') labels[l] = label;
        else {
          names[l] ??= [];
          names[l].push(label);
        }
      }
    }
    const original = old?.source;
    let source: OnboardingManifest['components'][number]['source'];
    if (kind === 'check' || kind === 'counter') {
      requests.push({ key, preference: readPreference(f, String(i))! });
      source = { kind: 'manual' };
    } else if (kind === 'manual') source = { kind };
    else if (kind === 'probe') {
      const url = field(f, 'url' + i);
      valid(!modern || original?.kind === kind, 'kind' + i);
      source =
        original?.kind === 'probe'
          ? { ...original, url }
          : { kind, url, targetRevision: 'v1', series: key, producers: { a: 'west', b: 'east' } };
    } else {
      valid(kind === 'traffic' && (!modern || original?.kind === kind), 'kind' + i);
      source =
        original?.kind === 'traffic'
          ? original
          : { kind, series: key, targetRevision: 'v1', producer: 'aggregate', region: 'all' };
    }
    result.push({ key, labels, source, dependsOn: source.kind === 'manual' ? [] : (old?.dependsOn ?? []) });
  }
  valid(result.length, 'components');
  m.components = result;
  if (requests.length) next.requests = requests;
  else delete next.requests;
  return next;
}
export function exact(f: URLSearchParams, keys: string[]) {
  const allowed = new Set(['csrf', 'id', 'version', 'action', 'operation', ...keys]);
  for (const key of f.keys()) check(allowed.has(key) && f.getAll(key).length === 1, 400);
}
export function readCandidate(raw: string) {
  return parseStrictJson(raw, 320 * 1024, 20) as Candidate;
}
