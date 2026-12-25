import type { DatabaseSync } from 'node:sqlite';
import { isContractId } from '../../domain/contracts.ts';
import { MINUTE_MS, isMinuteAligned, parseUtc } from '../../domain/time.ts';
import { compareIdentifiers } from '../../domain/identifiers.ts';
import { reservedHost, canonicalizeHostname } from '../../domain/domains.ts';
import { hmacSha256Hex } from '../../lib/crypto.ts';
import { readSource, validateSourceMap } from '../../integrations/onboarding.ts';
import { AppError } from '../../lib/errors.ts';
import { parseStrictJson } from '../../lib/strict-json.ts';
import { check, type Actor, type Store } from '../core.ts';
import { identity } from '../identity.ts';
import { authorized, getPage, readUntil } from '../publication.ts';
import type { MonitoringSettings, Registration, TargetPolicy } from './types.ts';

export function valid(value: unknown, path: string, status = 422): asserts value {
  if (!value) throw new AppError(status, 'invalid', 'Source validation failed', { detail: { path } });
}
function parseSource(source: unknown) {
  try {
    const result = readSource(source, 'source', 'staging', true);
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
    dependsOn: dependsOn.toSorted(compareIdentifiers),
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
export function validateTargets(settings: MonitoringSettings, hosts: readonly string[] = []) {
  const bulletins = settings.bulletinHosts ?? [];
  valid(
    Array.isArray(bulletins) && bulletins.length <= 1000 && bulletins.every((x) => canonicalizeHostname(x) === x),
    'bulletinHosts'
  );
  const protectedHosts = new Set([...hosts, ...bulletins]);
  valid(Array.isArray(settings.targets) && settings.targets.length <= 1000, 'targets');
  const keys = new Set<string>();
  for (const policy of settings.targets) {
    validatePolicy(policy);
    if (policy.source.kind === 'probe' && policy.source.url.startsWith('http:'))
      valid(policy.allowHttp === true, 'source.url');
    valid(
      policy.source.kind !== 'probe' || !reservedHost(new URL(policy.source.url).hostname, protectedHosts),
      'source.url'
    );
    const id = JSON.stringify([policy.page, policy.binding, policy.key, policy.source.targetRevision]);
    valid(!keys.has(id), 'targets');
    keys.add(id);
  }
  const results = settings.diagnostics ?? [];
  valid(Array.isArray(results) && results.length <= 2000, 'diagnostics');
  const diagnosticKeys = new Set<string>();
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
    const key = JSON.stringify([result.page, result.binding, result.key, result.targetRevision, result.region]);
    valid(!diagnosticKeys.has(key), 'diagnostics');
    diagnosticKeys.add(key);
  }
}

export function sourceScope(store: Store, page: string, user?: Actor, readback = false, requestsOnly = false) {
  const { r, contract } = getPage(store, page);
  if (store.config.operations)
    check(store.db.get('SELECT 1 FROM platform_term WHERE domain=? AND retired IS NULL', [r.domain]), 403);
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
    (store.config.monitoring || requestsOnly) &&
      contract &&
      (readback ? readUntil(store, contract, r) : contract.until) > store.now &&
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
  const managed =
    store.config.operations &&
    store.db.get<{ lineage: string }>(
      `SELECT h.lineage FROM trial_history h JOIN platform_term t USING(domain)
     WHERE h.domain=? AND t.retired IS NULL AND
       (EXISTS(SELECT 1 FROM admission_workspace w WHERE w.domain=h.domain AND w.owner=? AND w.lineage=h.lineage)
        OR EXISTS(SELECT 1 FROM team_transfer x WHERE x.domain=h.domain AND x.nextOwner=?))`,
      [r.domain, r.owner, r.owner]
    );
  check(managed || customer, 403);
  const lineage = managed
    ? managed.lineage
    : store.hash('trial-lineage', JSON.stringify([customer!.customer, customer!.platform]));
  check(store.db.get('SELECT 1 FROM trial_history WHERE lineage=? AND domain=?', [lineage, r.domain]), 403);
  const { binding } = identity(store, page);
  return { r, contract, binding, lineage };
}

function protectedPage(db: DatabaseSync, page: string) {
  // The pilot schema predates customer workspaces. Setup itself stores no fallback URL.
  const hasWorkspace = db
    .prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='admission_workspace'")
    .get();
  const fallback = hasWorkspace
    ? "(SELECT json_extract(manifest,'$.page.fallbackUrl') FROM admission_workspace WHERE id=pages.id)"
    : 'NULL';
  return db.prepare(`SELECT host,${fallback} fallback FROM pages WHERE id=?`).get(page) as
    { host: string; fallback: string | null } | undefined;
}
export function protectedHosts(store: Store, page: string) {
  const record = protectedPage(store.db.raw, page);
  const reserved = new Set([...(store.config.hosts ?? []), ...(store.config.monitoring?.bulletinHosts ?? [])]);
  if (record) reserved.add(record.host);
  if (record?.fallback) reserved.add(new URL(record.fallback).hostname);
  return reserved;
}
export function targets(store: Store, page: string, binding: number, at = store.now) {
  const unsafe = protectedHosts(store, page);
  return (store.config.monitoring?.targets ?? []).filter(
    (p) =>
      p.page === page &&
      p.binding === binding &&
      p.expires > at &&
      (p.source.kind !== 'probe' ||
        ((!p.source.url.startsWith('http:') || p.allowHttp === true) &&
          !reservedHost(new URL(p.source.url).hostname, unsafe)))
  );
}
export function policyFor(store: Store, draft: Draft) {
  const { pageId, binding, serviceId, source, map, release } = draft;
  if (source.kind === 'manual') return;
  if (source.kind === 'probe')
    valid(!reservedHost(new URL(source.url).hostname, protectedHosts(store, pageId)), 'source.url');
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
export function registrations(
  store: Store,
  page: string,
  binding: number,
  at: number,
  evaluating = false
): (Registration & { retired?: boolean })[] {
  // Retirement suspends every registration for a key, including past maps.
  // Keep those maps through their last active slot, without reviving a
  // suspended registration belonging to a service that is still active.
  return store.db
    .all<StoredRegistration & { retiredAt: number | null }>(
      `SELECT r.*,s.retiredAt FROM source_registration r JOIN service s ON s.page=r.page AND s.publicKey=r.key
 WHERE r.page=? AND r.binding=? AND (?=0 OR r.suspended=0 OR s.retiredAt IS NOT NULL)
 AND r.starts<=? AND (r.ends IS NULL OR r.ends>?) AND (s.retiredAt IS NULL OR s.retiredAt>?) ORDER BY r.key`,
      [page, binding, Number(evaluating), at, at, at]
    )
    .map((row) => (row.retiredAt === null ? registration(row) : { ...registration(row), retired: true }));
}
// A late grant or renewal never authorizes the intervening slot starts.
export function renewalGap(store: Store, page: string, slot: number) {
  return store.db.get<{ start: number; end: number }>(
    `WITH scope AS (SELECT p.domain FROM pages p JOIN platforms a ON a.domain=p.domain AND a.owner=p.owner WHERE p.id=?)
    SELECT x.basis AS start,g.at AS end FROM scope JOIN grants g USING(domain)
    JOIN grant_attribution x USING(domain) WHERE x.basis<=? AND g.at>?
    UNION ALL SELECT o.previous,s.accepted FROM scope JOIN sponsorship s USING(domain)
    JOIN sponsor_offer o ON o.id=s.offer WHERE o.previous<=? AND s.accepted>? ORDER BY 2 DESC LIMIT 1`,
    [page, slot, slot, slot, slot]
  );
}

// Historical lookup above never silently changes an earlier map after revocation.
// Every new submission or dispatch must additionally pass the live authority check.
function allowedRows(
  store: Store,
  page: string,
  binding: number,
  at = store.now,
  revision?: string
): StoredRegistration[] {
  try {
    if (store.onHold() || sourceScope(store, page, undefined, revision === undefined).binding !== binding) return [];
    if (at < store.now && renewalGap(store, page, at)) return [];
    const rows = store.db.all<StoredRegistration>(
      `SELECT r.* FROM source_registration r JOIN service s ON s.page=r.page AND s.publicKey=r.key
     WHERE r.page=? AND r.binding=? AND r.suspended=0 AND s.retiredAt IS NULL
       AND (? IS NULL OR r.revision=?) AND (r.starts<=? AND (r.ends IS NULL OR r.ends>?)
       AND NOT EXISTS (SELECT 1 FROM source_draft d WHERE d.page=r.page AND d.binding=r.binding AND d.key=r.key AND d.state='approved' AND d.effective<=?))`,
      [page, binding, revision ?? null, revision ?? null, at, at, at]
    );
    const policies = targets(store, page, binding, Math.max(at, store.now));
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

// Verify each interval boundary in order. Ended dependencies legitimately
// become unknown placeholders, but every new map must resolve at activation.
function validateGraphHistory(db: DatabaseSync) {
  const current = new Map<string, Registration>();
  let binding = 0,
    start = -1;
  function verify() {
    if (!current.size) return;
    const graph = [...current.values()].map((row) => ({
      ...row,
      dependsOn: row.dependsOn.filter((dep) => {
        if (row.from === start) check(current.has(dep), 503);
        return current.has(dep);
      }),
    }));
    validateSourceMap(graph, new Set());
  }
  for (const item of db.prepare('SELECT * FROM source_registration ORDER BY binding, starts').iterate()) {
    const r = registration(item as unknown as StoredRegistration);
    if (binding !== r.binding || start !== r.from) {
      verify();
      if (binding !== r.binding) current.clear();
      binding = r.binding;
      start = r.from;
      for (const [key, v] of current) if (v.to !== null && v.to <= start) current.delete(key);
    }
    check(!current.has(r.key), 503);
    current.set(r.key, r);
  }
  verify();
}

function validateCommands(db: DatabaseSync, secret?: string) {
  for (const c of db
    .prepare(
      `SELECT c.*,d.candidate,d.stamp,d.submittedBy,d.reviewer
     FROM source_command c JOIN source_draft d ON d.id=c.draft`
    )
    .iterate()) {
    const submitted = c.actor === c.submittedBy;
    check((submitted || c.actor === c.reviewer) && /^[a-f0-9]{64}$/u.test(String(c.digest)));
    if (!secret) continue;
    const content = submitted ? ['submit', parseDraft(String(c.candidate)), c.stamp] : ['approve', c.draft, c.stamp];
    const digest = hmacSha256Hex(
      secret,
      'source-command\0' +
        JSON.stringify([[c.page, c.binding, c.actor, c.operation], submitted ? 'management' : 'admin', content])
    );
    check(digest === c.digest);
  }
}

interface RestorePolicy {
  hosts: readonly string[];
  monitoring: MonitoringSettings;
}

function verifyRestoredProbe(db: DatabaseSync, row: Registration, policy: RestorePolicy) {
  const source = row.source;
  if (source.kind !== 'probe') return;
  const url = new URL(source.url);
  const page = protectedPage(db, row.page);
  const reserved = new Set([...policy.hosts, ...(policy.monitoring.bulletinHosts ?? [])]);
  if (page) reserved.add(page.host);
  if (page?.fallback) reserved.add(new URL(page.fallback).hostname);
  valid(page && !reservedHost(url.hostname, reserved), 'source.url');
  if (url.protocol === 'http:')
    valid(
      policy.monitoring.targets.some(
        (p) =>
          p.allowHttp === true &&
          p.page === row.page &&
          p.binding === row.binding &&
          p.key === row.key &&
          p.map === row.map &&
          p.release === row.release &&
          p.owner === row.owner &&
          p.marker === row.marker &&
          JSON.stringify(parseSource(p.source)) === JSON.stringify(source)
      ),
      'source.url'
    );
}

export function validateSources(db: DatabaseSync, secret?: string, policy?: RestorePolicy) {
  validateCommands(db, secret);
  for (const r of db.prepare('SELECT * FROM source_registration').iterate()) {
    const row = registration(r as unknown as StoredRegistration);
    validatePolicy({ ...row, expires: 1 });
    if (policy && !r.suspended && row.to === null) verifyRestoredProbe(db, row, policy);
    check(
      row.source.series === r.series &&
        Array.isArray(row.dependsOn) &&
        row.dependsOn.length < 50 &&
        row.dependsOn.every(isContractId) &&
        new Set(row.dependsOn).size === row.dependsOn.length &&
        !row.dependsOn.includes(row.key)
    );
  }
  validateGraphHistory(db);
  const applied = db.prepare('SELECT * FROM source_registration WHERE revision=?');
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
    if (r.state === 'active' && draft.source.kind !== 'manual') {
      const record = applied.get(String(r.id));
      check(record);
      check(
        record.page === r.page &&
          record.binding === r.binding &&
          record.key === r.key &&
          record.starts === r.effective &&
          record.map === draft.map &&
          record.release === draft.release &&
          record.source === JSON.stringify(draft.source) &&
          record.dependsOn === JSON.stringify(draft.dependsOn) &&
          record.owner === r.owner &&
          record.marker === r.marker
      );
    }
    if (['approved', 'active', 'passed'].includes(String(r.state)))
      check(r.result === 'matched' && typeof r.tested === 'number' && r.expires === r.tested + 10 * MINUTE_MS);
    if (['approved', 'active'].includes(String(r.state)))
      check(
        r.reviewer &&
          typeof r.reviewed === 'number' &&
          Number(r.tested) <= r.reviewed &&
          r.reviewed < Number(r.expires) &&
          r.credential &&
          r.reviewer !== r.submittedBy
      );
  }
  check(
    !db
      .prepare(
        `SELECT 1 FROM source_command c JOIN source_draft d ON d.id=c.draft
   WHERE c.page<>d.page OR c.binding<>d.binding OR length(c.digest)<>64
   UNION ALL SELECT 1 FROM source_draft d LEFT JOIN source_version v USING(page,binding,key)
   WHERE v.version IS NULL OR v.version<d.version`
      )
      .get()
  );
}
