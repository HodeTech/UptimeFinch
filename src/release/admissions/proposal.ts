import { parse } from 'tldts';
import { canonicalizeHostname } from '../../domain/domains.ts';
import { PLANS, type Plan } from '../../domain/plans.ts';
import { parseOnboardingManifest, validateSourceMap, type OnboardingManifest } from '../../integrations/manifest.ts';
import { AppError } from '../../lib/errors.ts';
import { parseStrictJson } from '../../lib/strict-json.ts';
import { check, field, plan, type Store } from '../core.ts';
import { colors } from '../public.ts';
import { oneLine, validate } from '../publication.ts';
import { pilotOffer, offerRevision, termsRevision, type Application, type Locale } from './entry.ts';

export type Candidate = {
  company: string;
  title: string;
  domain: string;
  host: string;
  plan: Plan;
  primary: Locale;
  color: keyof typeof colors;
  manifest: OnboardingManifest;
};
export function template(id: string, plan: Plan, locale: Locale): Candidate {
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
  try {
    return parseOnboardingManifest(raw);
  } catch (error) {
    if (error instanceof AppError) throw error;
    const path =
      error instanceof Error
        ? /^(?:components|page|owners|scope|map|release|version|manifest)[.\w[\]]{0,64}(?=:)/u.exec(error.message)?.[0]
        : undefined;
    valid(false, path ?? 'manifest');
  }
}
export function normalize(id: string, data: Candidate): Candidate {
  valid(
    data &&
      typeof data === 'object' &&
      Object.keys(data).length === 8 &&
      ['company', 'title', 'domain', 'host', 'plan', 'primary', 'color', 'manifest'].every((k) =>
        Object.hasOwn(data, k)
      ),
    'manifest'
  );
  const manifest = parseManifest(JSON.stringify(data.manifest));
  const domain = host(data.domain, 'domain'),
    requested = host(data.host, 'host');
  valid(
    requested.endsWith('.' + domain) &&
      requested.length <= 238 &&
      !/(^|\.)(?:uptimefinch\.com|localhost|local|internal|stage\.example|bulletin\.example)$/u.test(domain),
    'host'
  );
  const offer = plan(data.plan),
    cap = PLANS[offer];
  const title = text(data.title, 'title');
  validate({
    version: 1,
    plan: offer,
    host: requested,
    title,
    color: data.color,
    primary: data.primary,
    languages: ['en', 'tr'],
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
  valid(data.primary === 'en' || data.primary === 'tr', 'primary');
  valid(typeof data.color === 'string' && Object.hasOwn(colors, data.color), 'color');
  valid(fixed(manifest) === fixed(template(id, offer, data.primary).manifest), 'scope');
  valid(manifest.components.length <= cap.components, 'components');
  valid(manifest.components.filter((x) => x.source.kind === 'probe').length <= cap.checks, 'checks');
  valid(manifest.components.filter((x) => x.source.kind === 'traffic').length <= cap.series, 'series');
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
  return {
    company: text(data.company, 'company'),
    title,
    domain,
    host: requested,
    plan: offer,
    primary: data.primary,
    color: data.color,
    manifest,
  };
}
export function settings(d: Candidate) {
  return JSON.stringify({
    title: d.title,
    primary: d.primary,
    languages: ['en', 'tr'],
    color: d.color,
    plan: d.plan,
    labels: Object.fromEntries(d.manifest.components.map((c) => [c.key, c.labels])),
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
  const { productName, titles } = d.manifest.page;
  valid(text(productName, 'page.productName', 240) === productName, 'page.productName');
  for (const locale of ['en', 'tr'] as const) {
    const path = 'page.titles.' + locale;
    valid(text(titles[locale], path, 240) === titles[locale], path);
  }
  valid(!!parse(d.domain, { allowPrivateDomains: true }).domain, 'domain');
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
 UNION ALL SELECT 1 FROM admission_application WHERE id<>? AND host IN (SELECT value FROM json_each(?)) AND state IN ('submitted','preparing','ready')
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
export function guided(a: Application, f: URLSearchParams) {
  const d: Candidate = JSON.parse(a.candidate),
    m = d.manifest;
  const count = m.components.length;
  const selected = plan(field(f, 'plan'));
  const next = {
    ...d,
    company: field(f, 'company'),
    title: field(f, 'title'),
    domain: field(f, 'domain'),
    host: field(f, 'host'),
    plan: selected,
    primary: field(f, 'primary') as Locale,
    color: field(f, 'color') as Candidate['color'],
  };
  const keys = ['company', 'title', 'domain', 'host', 'plan', 'primary', 'color', 'product', 'en', 'tr'];
  m.page.productName = field(f, 'product');
  m.page.titles = { en: field(f, 'en'), tr: field(f, 'tr') };
  const result: OnboardingManifest['components'] = [];
  for (let index = 0; index <= count; index++) {
    const old = m.components[index];
    const read = (name: string) => {
      const key = name + index;
      keys.push(key);
      return field(f, key);
    };
    const en = read('en'),
      tr = read('tr'),
      kind = read('kind'),
      url = read('url'),
      remove = read('remove');
    if (remove === 'on' || (!old && !en && !tr && !url)) continue;
    let key = old?.key ?? 'service-' + (index + 1);
    while (!old && m.components.some((x) => x.key === key)) key += 'a';
    const original = old?.source;
    let source: OnboardingManifest['components'][number]['source'];
    if (kind === 'manual') source = { kind };
    else if (kind === 'probe')
      source =
        original?.kind === 'probe'
          ? { ...original, url }
          : { kind, url, targetRevision: 'v1', series: key, producers: { a: 'west', b: 'east' } };
    else {
      valid(kind === 'traffic', 'components[' + index + '].source.kind');
      source =
        original?.kind === 'traffic'
          ? original
          : { kind, series: key, targetRevision: 'v1', producer: 'aggregate', region: 'all' };
    }
    result.push({ key, labels: { en, tr }, source, dependsOn: kind === 'manual' ? [] : (old?.dependsOn ?? []) });
  }
  m.components = result;
  exact(f, keys);
  return next;
}
export function exact(f: URLSearchParams, keys: string[]) {
  const allowed = new Set(['csrf', 'id', 'version', 'action', 'operation', ...keys]);
  for (const key of f.keys()) check(allowed.has(key) && f.getAll(key).length === 1, 400);
}
export function readCandidate(raw: string) {
  return parseStrictJson(raw, 90000, 20) as Candidate;
}
