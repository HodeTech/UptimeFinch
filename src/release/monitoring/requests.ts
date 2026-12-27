import { reservedApplication } from '../admissions/reservations.ts';
import { reservedHost } from '../../domain/domains.ts';
import type { DatabaseSync } from 'node:sqlite';
import { isContractId } from '../../domain/contracts.ts';
import { PLANS, type Plan } from '../../domain/plans.ts';
import { readSource } from '../../integrations/manifest.ts';
import { AppError } from '../../lib/errors.ts';
import { check, field, type Store } from '../core.ts';
import { identity, services } from '../identity.ts';
import type { Registration } from './types.ts';

export type Preference =
  | { kind: 'probe'; url: string; marker: string }
  | { kind: 'traffic'; series: string; region: 'all' | 'a' | 'b' };
export interface ConnectionRequest {
  key: string;
  preference: Preference;
}
export interface StoredRequest {
  key: string;
  version: number;
  correction: string;
  payload: string | null;
}
export const controls = ['kind', 'url', 'marker', 'series', 'region'];
export function invalid(path: string): never {
  throw new AppError(422, 'invalid', 'Invalid monitoring preference', { detail: { path } });
}

export function preference(source: Registration['source'], marker: string): Preference {
  return source.kind === 'probe'
    ? { kind: 'probe', url: source.url, marker }
    : { kind: 'traffic', series: source.series, region: source.region };
}

export function normalizePreference(p: Preference, domain: string, host: string, i: string): Preference {
  if (!p || typeof p !== 'object' || Object.keys(p).length !== 3) invalid('kind' + i);
  if (p.kind === 'traffic') {
    if (!isContractId(p.series)) invalid('series' + i);
    if (!['a', 'b', 'all'].includes(p.region)) invalid('region' + i);
    return { kind: 'traffic', series: p.series, region: p.region };
  }
  if (p.kind !== 'probe') invalid('kind' + i);
  if (!isContractId(p.marker)) invalid('marker' + i);
  try {
    const parsed = readSource(
      {
        kind: 'probe',
        series: 'request',
        targetRevision: 'pending',
        url: p.url,
        producers: { a: 'region-a', b: 'region-b' },
      },
      'source',
      'staging',
      true
    );
    if (parsed.kind !== 'probe') invalid('url' + i);
    const u = new URL(parsed.url);
    if (
      (p.url !== u.href && p.url + '/' !== u.href) ||
      !/^\/[A-Za-z0-9_./-]{0,239}$/u.test(u.pathname) ||
      (u.hostname !== domain && !u.hostname.endsWith('.' + domain)) ||
      u.hostname === host ||
      /(^|\.)(uptimefinch\.com|local|localhost|internal|home|lan|localdomain)$/u.test(u.hostname)
    )
      invalid('url' + i);
    return { kind: 'probe', url: u.href, marker: p.marker };
  } catch {
    invalid('url' + i);
  }
}

export function readPreference(f: URLSearchParams, i: string): Preference | undefined {
  const get = (k: string) => field(f, k + i).trim();
  switch (get('kind')) {
    case 'manual':
      return;
    case 'check':
      return { kind: 'probe', url: get('url'), marker: get('marker') || 'ready' };
    case 'counter':
      return { kind: 'traffic', series: get('series'), region: (get('region') || 'all') as 'all' | 'a' | 'b' };
    default:
      invalid('kind' + i);
  }
}

export function validatePreferences(
  requests: ConnectionRequest[],
  keys: string[],
  domain: string,
  host: string,
  plan: Plan
) {
  if (!Array.isArray(requests) || requests.length > keys.length) invalid('components');
  const used = new Set<string>(),
    series = new Set<string>();
  let checks = 0;
  const result = requests.map((entry) => {
    if (!entry || Object.keys(entry).length !== 2 || !keys.includes(entry.key) || used.has(entry.key))
      invalid('components');
    const key = entry.key;
    used.add(key);
    const index = String(keys.indexOf(key));
    const preference = normalizePreference(entry.preference, domain, host, index);
    if (preference.kind === 'probe') checks++;
    else {
      if (series.has(preference.series)) invalid('series' + index);
      series.add(preference.series);
    }
    return { key, preference };
  });
  if (checks > PLANS[plan].checks) invalid('checks');
  if (series.size > PLANS[plan].series) invalid('series');
  return result;
}

export function checkDestination(store: Store, p: Preference, index: string) {
  if (p.kind !== 'probe') return;
  const name = new URL(p.url).hostname;
  if (
    reservedHost(
      name,
      new Set([...(store.config.hosts ?? []), ...(store.config.monitoring?.bulletinHosts ?? [])])
    ) ||
    store.db.get(
      `WITH RECURSIVE names(h) AS (SELECT ? UNION ALL SELECT substr(h,instr(h,'.')+1) FROM names WHERE instr(h,'.')>0)
      SELECT 1 FROM host_claim WHERE host IN names UNION ALL SELECT 1 FROM pages WHERE host IN names
      UNION ALL SELECT 1 FROM admission_application a WHERE host IN names AND ${reservedApplication} LIMIT 1`,
      [name]
    )
  )
    invalid('url' + index);
}

export function requestRows(store: Store, page: string, binding: number, owner: string) {
  const rows = store.db.all<StoredRequest>(
    'SELECT key,version,correction,payload FROM monitor_request WHERE page=? AND binding=? AND owner=? ORDER BY key',
    [page, binding, owner]
  );
  return new Map(rows.map((x) => [x.key, x]));
}

export function saveRequest(
  store: Store,
  page: string,
  binding: number,
  owner: string,
  key: string,
  p?: Preference,
  correction = ''
) {
  const saved = store.db.run(
    `INSERT INTO monitor_request(page,binding,key,owner,version,payload,correction,updated)
 VALUES(?,?,?,?,1,?,?,?) ON CONFLICT(page,binding,key) DO UPDATE SET payload=excluded.payload,
 correction=excluded.correction,version=version+1,updated=excluded.updated WHERE owner=excluded.owner`,
    [page, binding, key, owner, p ? JSON.stringify(p) : null, correction, store.now]
  );
  check(saved.changes === 1, 409);
}

export function stagedRequests(store: Store, page: string, owner: string) {
  return [...requestRows(store, page, 0, owner).values()].flatMap((r) =>
    r.payload ? [{ key: r.key, preference: JSON.parse(r.payload) as Preference }] : []
  );
}

export function carryRequests(store: Store, page: string, owner: string, requests: ConnectionRequest[]) {
  const { binding } = identity(store, page);
  const catalog = services(store, page);
  for (const { key, preference } of requests) {
    const service = catalog.find((s) => s.label === key);
    check(service, 409);
    saveRequest(store, page, binding, owner, service.publicKey, preference);
  }
  store.db.run('DELETE FROM monitor_request WHERE page=? AND binding=0', [page]);
}

export function validateRequestStore(db: DatabaseSync) {
  const rows = db.prepare(`SELECT q.*,p.host,p.domain,p.owner currentOwner,p.state,
  i.binding currentBinding,s.publicKey,j.value label
  FROM monitor_request q LEFT JOIN pages p ON p.id=q.page
  LEFT JOIN page_identity i ON i.page=q.page
  LEFT JOIN service s ON s.page=q.page AND s.publicKey=q.key AND s.retiredAt IS NULL
  LEFT JOIN json_each(p.settings,'$.services') j ON q.binding=0 AND j.value=q.key`);
  for (const r of rows.iterate()) {
    check(
      r.owner === r.currentOwner &&
        (r.binding === 0
          ? (r.state === 'submitted' || r.state === 'changes') &&
            r.label === r.key &&
            r.payload !== null &&
            r.correction === ''
          : r.state === 'active' && r.currentBinding === r.binding && r.publicKey === r.key),
      503
    );
    if (r.payload !== null)
      check(
        JSON.stringify(
          normalizePreference(JSON.parse(String(r.payload)), String(r.domain), String(r.host), '')
        ) === r.payload,
        503
      );
  }
}

// A preview can round-trip a validated draft through an edit without saving it.
// Match by service name, never by index after a rename or reorder.
export function setupPreferences(
  store: Store,
  f: URLSearchParams,
  owner: string,
  keys: string[],
  domain: string,
  host: string,
  plan: Plan
) {
  const id = field(f, 'id');
  let requested: ConnectionRequest[];
  if (f.has('kind0')) {
    requested = keys.flatMap((key, i) => {
      const preference = readPreference(f, String(i));
      return preference ? [{ key, preference }] : [];
    });
  } else if (f.has('connections')) {
    const raw = field(f, 'connections');
    check(field(f, 'connectionStamp') === store.hash('setup-connections', JSON.stringify([owner, id, raw])), 409);
    requested = (JSON.parse(raw) as ConnectionRequest[]).filter((x) => keys.includes(x.key));
  } else requested = id ? stagedRequests(store, id, owner).filter((x) => keys.includes(x.key)) : [];
  const result = validatePreferences(requested, keys, domain, host, plan);
  for (const q of result) checkDestination(store, q.preference, String(keys.indexOf(q.key)));
  return result;
}
