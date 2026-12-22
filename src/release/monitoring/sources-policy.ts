import type { DatabaseSync } from 'node:sqlite';
import { isContractId } from '../../domain/contracts.ts';
import { MINUTE_MS, isMinuteAligned, parseUtc } from '../../domain/time.ts';
import { readSource } from '../../integrations/onboarding.ts';
import { AppError } from '../../lib/errors.ts';
import { parseStrictJson } from '../../lib/strict-json.ts';
import { check, type Actor, type Store } from '../core.ts';
import { identity } from '../identity.ts';
import { authorized, getPage } from '../publication.ts';
import type { MonitoringSettings, Registration, TargetPolicy } from './types.ts';

export function valid(value: unknown, path: string, status = 422): asserts value {
  if (!value) throw new AppError(status, 'invalid', 'Source validation failed', { detail: { path } });
}
function parseSource(source: unknown) {
  try {
    const result = readSource(source, 'source', 'staging');
    if (result.kind === 'probe') {
      const url = new URL(result.url);
      valid(
        result.url === (source as { url: string }).url &&
          /^\/[A-Za-z0-9_./-]{0,239}$/u.test(url.pathname) &&
          !/(^|\.)(?:uptimefinch\.com|internal|home|lan|localdomain)$/u.test(url.hostname),
        'source.url'
      );
    }
    return result;
  } catch (error) {
    if (error instanceof AppError) throw error;
    const path =
      error instanceof Error && /^source[.a-zA-Z]*:/u.test(error.message) ? error.message.split(':')[0]! : 'source';
    throw new AppError(422, 'invalid', 'Invalid source', { detail: { path } });
  }
}

export interface Draft {
  version: '1.0';
  pageId: string;
  binding: number;
  serviceId: string;
  expectedVersion: number;
  effectiveFrom: string;
  map: string;
  release: string;
  source: ReturnType<typeof readSource>;
  dependsOn: string[];
}
export function parseDraft(raw: string): Draft {
  const obj = parseStrictJson(raw, 65536, 16) as Draft;
  valid(obj && typeof obj === 'object' && Object.keys(obj).length === 10, 'manifest');
  const { version, pageId, binding, serviceId, expectedVersion, effectiveFrom, map, release, dependsOn } = obj;
  valid(version === '1.0', 'version');
  valid(typeof pageId === 'string' && /^[\w-]{1,128}$/u.test(pageId), 'pageId');
  valid(Number.isSafeInteger(binding) && binding > 0, 'binding');
  valid(isContractId(serviceId), 'serviceId');
  valid(Number.isSafeInteger(expectedVersion) && expectedVersion >= 0, 'expectedVersion');
  try {
    valid(isMinuteAligned(parseUtc(effectiveFrom)), 'effectiveFrom');
  } catch {
    throw new AppError(422, 'invalid', 'Expected UTC minute', { detail: { path: 'effectiveFrom' } });
  }
  valid(isContractId(map), 'map');
  valid(isContractId(release), 'release');
  const source = parseSource(obj.source);
  valid(
    Array.isArray(dependsOn) &&
      dependsOn.length < 50 &&
      dependsOn.every(isContractId) &&
      new Set(dependsOn).size === dependsOn.length &&
      (source.kind !== 'manual' || !dependsOn.length),
    'dependsOn'
  );
  return {
    version,
    pageId,
    binding,
    serviceId,
    expectedVersion,
    effectiveFrom,
    map,
    release,
    source,
    dependsOn: dependsOn.sort(),
  };
}

function validScope(x: { page: string; binding: number; key: string }) {
  return (
    x &&
    typeof x.page === 'string' &&
    /^[\w-]{1,128}$/u.test(x.page) &&
    Number.isSafeInteger(x.binding) &&
    x.binding > 0 &&
    isContractId(x.key)
  );
}
function validatePolicy(policy: TargetPolicy) {
  valid(
    validScope(policy) &&
      [policy.map, policy.release, policy.owner, policy.marker].every(isContractId) &&
      Number.isSafeInteger(policy.expires) &&
      policy.expires > 0 &&
      parseSource(policy.source).kind !== 'manual',
    'targets'
  );
}
export function validateTargets(settings: MonitoringSettings) {
  valid(Array.isArray(settings.targets) && settings.targets.length <= 1000, 'targets');
  const keys = new Set<string>();
  for (const policy of settings.targets) {
    validatePolicy(policy);
    const id = JSON.stringify([policy.page, policy.binding, policy.key, policy.source.targetRevision]);
    valid(!keys.has(id), 'targets');
    keys.add(id);
  }
  const results = settings.diagnostics ?? [];
  valid(Array.isArray(results) && results.length <= 2000, 'diagnostics');
  for (const result of results) {
    valid(
      validScope(result) &&
        isContractId(result.targetRevision) &&
        isContractId(result.marker) &&
        ['a', 'b', 'all'].includes(result.region) &&
        Number.isSafeInteger(result.durationMs) &&
        result.durationMs >= 0 &&
        Number.isSafeInteger(result.bytes) &&
        result.bytes >= 0,
      'diagnostics'
    );
  }
}

export function sourceScope(store: Store, page: string, user?: Actor) {
  const { r, contract } = getPage(store, page);
  if (user) {
    if (user.portal === 'management') check(user.id === r.owner, 403);
    else
      check(
        user.portal === 'admin' &&
          user.roles.includes('review') &&
          store.person(user.email)?.monitorDomains?.includes(r.domain),
        403
      );
  }
  check(
    store.config.monitoring &&
      contract &&
      contract.until > store.now &&
      authorized(store, r) &&
      r.host.endsWith('.' + r.domain) &&
      r.verified <= store.now,
    403
  );
  const owner = store.db.get<{ email: string }>("SELECT email FROM principals WHERE id=? AND portal='management'", [
    r.owner,
  ]);
  const customer = store.config.customers?.find(
    (x) => x.access === 'owner' && x.email === owner?.email && x.domain === r.domain
  );
  check(customer, 403);
  const lineage = store.hash('trial-lineage', JSON.stringify([customer.customer, customer.platform]));
  check(store.db.get('SELECT 1 FROM trial_history WHERE lineage=? AND domain=?', [lineage, r.domain]), 403);
  const { binding } = identity(store, page);
  return { r, contract, binding, lineage };
}

export function targets(store: Store, page: string, binding: number, at = store.now) {
  const unsafe = new Set(store.config.hosts);
  return (store.config.monitoring?.targets ?? []).filter(
    (p) =>
      p.page === page &&
      p.binding === binding &&
      p.expires > at &&
      (p.source.kind !== 'probe' || !unsafe.has(new URL(p.source.url).hostname))
  );
}
export function policyFor(store: Store, draft: Draft) {
  const { pageId, binding, serviceId, source, map, release } = draft;
  if (source.kind === 'manual') return;
  const rows = targets(store, pageId, binding).filter(
    (p) => p.key === serviceId && p.source.targetRevision === source.targetRevision
  );
  const match = rows[0];
  valid(
    match &&
      rows.length === 1 &&
      match.map === map &&
      match.release === release &&
      JSON.stringify(parseSource(match.source)) === JSON.stringify(source),
    'source.targetRevision'
  );
  validatePolicy(match);
  return match;
}

interface StoredRegistration extends Omit<Registration, 'from' | 'to' | 'source' | 'dependsOn'> {
  starts: number;
  ends: number | null;
  source: string;
  series: string;
  dependsOn: string;
  suspended: number;
}
function registration(row: StoredRegistration): Registration {
  const { page, binding, key, source, dependsOn, map, release, starts, ends, revision, marker, owner } = row;
  return {
    page,
    binding,
    key,
    source: JSON.parse(source),
    dependsOn: JSON.parse(dependsOn),
    map,
    release,
    from: starts,
    to: ends,
    revision,
    marker,
    owner,
  };
}
export function registrations(store: Store, page: string, binding: number, at: number): Registration[] {
  return store.db
    .all<StoredRegistration>(
      `SELECT r.* FROM source_registration r JOIN service s ON s.page=r.page AND s.publicKey=r.key
 WHERE r.page=? AND r.binding=? AND r.starts<=? AND (r.ends IS NULL OR r.ends>?) AND (s.retiredAt IS NULL OR s.retiredAt>?) ORDER BY r.key`,
      [page, binding, at, at, at]
    )
    .map(registration);
}
// Historical lookup above never silently changes an earlier map after revocation.
// Every new submission or dispatch must additionally pass the live authority check.
function allowedRows(
  store: Store,
  page: string,
  binding: number,
  at?: number,
  revision?: string
): StoredRegistration[] {
  try {
    if (store.onHold() || sourceScope(store, page).binding !== binding) return [];
    const rows = store.db.all<StoredRegistration>(
      `SELECT r.* FROM source_registration r JOIN service s ON s.page=r.page AND s.publicKey=r.key
     WHERE r.page=? AND r.binding=? AND r.suspended=0 AND s.retiredAt IS NULL
       AND (? IS NULL OR r.revision=?) AND (? IS NULL OR (r.starts<=? AND (r.ends IS NULL OR r.ends>?)
       AND NOT EXISTS (SELECT 1 FROM source_draft d WHERE d.page=r.page AND d.binding=r.binding AND d.key=r.key AND d.state='approved' AND d.effective<=?)))`,
      [page, binding, revision ?? null, revision ?? null, at ?? null, at ?? null, at ?? null, at ?? null]
    );
    const policies = targets(store, page, binding, Math.max(at ?? 0, store.now));
    return rows.filter((row) => {
      const source = JSON.parse(row.source);
      const matches = policies.filter((p) => p.key === row.key && p.source.targetRevision === source.targetRevision);
      const p = matches[0];
      return (
        p &&
        matches.length === 1 &&
        p.owner === row.owner &&
        p.marker === row.marker &&
        p.map === row.map &&
        p.release === row.release &&
        JSON.stringify(parseSource(p.source)) === row.source
      );
    });
  } catch (error) {
    if (error instanceof AppError) return [];
    throw error;
  }
}
export function currentTargets(store: Store, page: string, binding: number, at: number): Set<string> {
  return new Set(allowedRows(store, page, binding, at).map((row) => row.revision));
}
export function currentTarget(store: Store, row: Registration, at?: number): boolean {
  const [active] = allowedRows(store, row.page, row.binding, at, row.revision);
  return (
    !!active &&
    active.key === row.key &&
    active.owner === row.owner &&
    active.marker === row.marker &&
    active.map === row.map &&
    active.release === row.release &&
    active.source === JSON.stringify(parseSource(row.source))
  );
}

export function validateSources(db: DatabaseSync) {
  for (const r of db.prepare('SELECT * FROM source_registration').iterate()) {
    const row = registration(r as unknown as StoredRegistration);
    validatePolicy({ ...row, expires: 1 });
    check(
      row.source.series === r.series &&
        Array.isArray(row.dependsOn) &&
        row.dependsOn.length < 50 &&
        row.dependsOn.every(isContractId) &&
        new Set(row.dependsOn).size === row.dependsOn.length &&
        !row.dependsOn.includes(row.key)
    );
  }
  check(
    !db
      .prepare(
        `SELECT 1 FROM source_registration a JOIN source_registration b
 ON a.page=b.page AND a.binding=b.binding AND a.rowid<b.rowid AND (a.key=b.key OR a.series=b.series)
 AND (a.ends IS NULL OR a.ends>b.starts) AND (b.ends IS NULL OR b.ends>a.starts) LIMIT 1`
      )
      .get()
  );
  for (const r of db.prepare('SELECT * FROM source_draft').iterate()) {
    const draft = parseDraft(String(r.candidate));
    check(
      draft.pageId === r.page &&
        draft.binding === r.binding &&
        draft.serviceId === r.key &&
        draft.expectedVersion + 1 === r.version &&
        (draft.source.kind === 'manual' ? null : draft.source.targetRevision) === r.target &&
        parseUtc(draft.effectiveFrom) === r.effective &&
        typeof r.stamp === 'string' &&
        /^[a-f0-9]{64}$/u.test(r.stamp)
    );
    if (['approved', 'active', 'passed'].includes(String(r.state)))
      check(r.result === 'matched' && typeof r.tested === 'number' && r.expires === r.tested + 10 * MINUTE_MS);
    if (['approved', 'active'].includes(String(r.state)))
      check(r.reviewer && r.reviewed && r.credential && r.reviewer !== r.submittedBy);
  }
  check(
    !db
      .prepare(
        `SELECT 1 FROM source_command c JOIN source_draft d ON d.id=c.draft
   WHERE c.page<>d.page OR c.binding<>d.binding OR length(c.digest)<>64`
      )
      .get()
  );
}
