import { poolUsage, reservedUsage } from './capacity.ts';
import { preference, saveRequest } from './requests.ts';
import { PROBE_MAX_DURATION_MS } from '../../domain/m1/slot.ts';
import { diagnosticResult, resultWindow } from './field.ts';
import { endorse, endorsedBy } from '../operations/endorsement.ts';
import { validateSourceMap, readSource } from '../../integrations/onboarding.ts';
import { minuteStartOf, parseUtc } from '../../domain/time.ts';
import { PLANS } from '../../domain/plans.ts';
import { randomToken } from '../../lib/crypto.ts';
import { AppError } from '../../lib/errors.ts';
import { check, day, minute, type Store, type Actor } from '../core.ts';
import { services } from '../identity.ts';
import { startMonitoring } from './evaluate.ts';
import { granted } from './intake-grants.ts';
import {
  parseDraft,
  policyFor,
  protectedHosts,
  registrations,
  sourceScope,
  valid,
  type Draft,
} from './sources-policy.ts';
import type { Registration } from './types.ts';

export { registrations, currentTarget, validateTargets, validateSources } from './sources-policy.ts';
export { sourceSchema } from './sources-schema.ts';
export { sourceRoutes } from './sources-ui.ts';

type Scope = ReturnType<typeof sourceScope>;
export interface SourceJob {
  id: string;
  page: string;
  binding: number;
  key: string;
  version: number;
  candidate: string;
  stamp: string;
  marker: string;
  owner: string;
  submittedBy: string;
  submitted: number;
  effective: number;
  state: 'queued' | 'passed' | 'failed' | 'approved' | 'active' | 'held' | 'superseded';
  tested: number | null;
  expires: number | null;
  result: string | null;
  holdReason: string | null;
  reviewer: string | null;
  credential: string | null;
  reviewed: number | null;
}

function closeRegistration(store: Store, page: string, binding: number, key: string, from: number) {
  store.db.run('UPDATE source_registration SET ends=? WHERE page=? AND binding=? AND key=? AND ends IS NULL', [
    from,
    page,
    binding,
    key,
  ]);
}
// The writer has already serialized authorization, quota and graph validation.
export function insertRegistration(store: Store, r: Registration) {
  closeRegistration(store, r.page, r.binding, r.key, r.from);
  store.db.run(
    `INSERT INTO source_registration(page,binding,key,revision,starts,ends,source,series,map,release,dependsOn,marker,owner)
 VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      r.page,
      r.binding,
      r.key,
      r.revision,
      r.from,
      r.to,
      JSON.stringify(readSource(r.source, 'source', 'staging', true)),
      r.source.series,
      r.map,
      r.release,
      JSON.stringify(r.dependsOn),
      r.marker,
      r.owner,
    ]
  );
  startMonitoring(store, r.page, r.binding, r.from);
}
export function usage(store: Store, scope: Scope, at: number, editing?: string) {
  const { domain, id } = scope.r;
  const { pool, organization } = store.db.get<{ pool: string; organization: string | null }>(
    'SELECT t.pool,w.organization FROM platform_term t LEFT JOIN admission_workspace w USING(domain) WHERE t.domain=?',
    [domain]
  )!;
  const totals = poolUsage(store, pool, at, editing ? { page: id, key: editing } : undefined);
  if (organization) {
    const reserved = reservedUsage(store, organization, pool);
    totals.checks += reserved.checks;
    totals.series += reserved.series;
  }
  const { checks, series } = PLANS[scope.contract.plan];
  return { ...totals, maxChecks: checks, maxSeries: series };
}
export function latestJobs(store: Store, scope: Scope) {
  return store.db.all<SourceJob>(
    `SELECT d.* FROM service s JOIN source_draft d ON d.rowid=(
  SELECT rowid FROM source_draft WHERE page=s.page AND binding=? AND key=s.publicKey ORDER BY version DESC LIMIT 1)
  WHERE s.page=? AND s.retiredAt IS NULL ORDER BY d.submitted DESC,d.id`,
    [scope.binding, scope.r.id]
  );
}
function latest(store: Store, d: Draft) {
  return store.db.get<SourceJob>(
    'SELECT * FROM source_draft WHERE page=? AND binding=? AND key=? ORDER BY version DESC LIMIT 1',
    [d.pageId, d.binding, d.serviceId]
  );
}

function validateHistory(store: Store, d: Draft, policy: ReturnType<typeof policyFor>) {
  const { pageId, binding, serviceId, source } = d;
  // A retired key cannot inadvertently transfer a still-reserved series.
  if (source.kind !== 'manual') {
    valid(
      !store.db.get(
        `SELECT 1 FROM source_registration r JOIN service s ON s.page=r.page AND s.publicKey=r.key
          WHERE r.page=? AND r.binding=? AND r.series=? AND r.key<>? AND (r.ends IS NULL OR s.retiredAt IS NOT NULL)`,
        [pageId, binding, source.series, serviceId]
      ),
      'source.series',
      409
    );
    // The wire identifies a target by series and map. A changed destination
    // under a historical map would misattribute an old writer's new sample.
    valid(
      !store.db.get(
        `SELECT 1 FROM source_registration WHERE page=? AND binding=? AND series=? AND map=?
       AND (key<>? OR source<>? OR owner<>? OR marker<>?) LIMIT 1`,
        [pageId, binding, source.series, d.map, serviceId, JSON.stringify(source), policy!.owner, policy!.marker]
      ),
      'map',
      409
    );
    // Compaction may have removed the draft while its mapping is retained.
    valid(
      !store.db.get(
        `SELECT 1 FROM source_registration WHERE page=? AND binding=? AND key=? AND
      json_extract(source,'$.targetRevision')=? AND (source<>? OR owner<>? OR marker<>?) LIMIT 1`,
        [pageId, binding, serviceId, source.targetRevision, JSON.stringify(source), policy!.owner, policy!.marker]
      ),
      'source.targetRevision',
      409
    );
    const earlier = store.db.get<SourceJob>(
      'SELECT * FROM source_draft WHERE page=? AND binding=? AND key=? AND target=? ORDER BY version DESC LIMIT 1',
      [pageId, binding, serviceId, source.targetRevision]
    );
    if (earlier) {
      const old = parseDraft(earlier.candidate);
      valid(
        JSON.stringify(old.source) === JSON.stringify(source) &&
          earlier.marker === policy?.marker &&
          earlier.owner === policy?.owner,
        'source.targetRevision',
        409
      );
      if (earlier.version <= d.expectedVersion)
        valid(earlier.submitted + minute <= store.now, 'source.targetRevision', 409);
    }
  }
}

export function sourceVersions(store: Store, scope: Scope) {
  return new Map(
    store.db
      .all<{
        key: string;
        version: number;
      }>('SELECT key,version FROM source_version WHERE page=? AND binding=?', [scope.r.id, scope.binding])
      .map((r) => [r.key, r.version])
  );
}

export function invalidateSchedule(store: Store, page: string) {
  const row = store.db.get<{ host: string }>("SELECT host FROM pages WHERE id=? AND state='active'", [page]);
  if (!row) return;
  store.db.run('DELETE FROM projection_switch WHERE page=?', [page]);
  store.db.run('UPDATE pages SET dirty=1,retry=0 WHERE id=?', [page]);
  store.invalidateProjection?.(row.host);
}

function validateDraftGraph(store: Store, d: Draft, active: ReturnType<typeof services>, existing: Registration[]) {
  const { serviceId, source, dependsOn, pageId } = d;
  const remaining = existing.filter((x) => x.key !== serviceId);
  const graph = active.map(({ publicKey: key }) => {
    if (key === serviceId) return { key, source, dependsOn };
    return remaining.find((x) => x.key === key) ?? { key, source: { kind: 'manual' as const }, dependsOn: [] };
  });
  try {
    // Manual cutover only removes a target. Keep every retained edge in
    // graph validation without reauthorizing any existing endpoint.
    validateSourceMap(graph, source.kind === 'manual' ? new Set() : protectedHosts(store, pageId));
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    const path = message.includes('producer') ? 'source.producer' : 'dependsOn';
    throw new AppError(422, 'invalid', 'Map conflict', {
      detail: { path: message.includes('series') ? 'source.series' : path },
    });
  }
}

function inspect(store: Store, scope: Scope, d: Draft, applying = false) {
  const { pageId, binding, serviceId, source } = d;
  const effective = parseUtc(d.effectiveFrom);
  valid(pageId === scope.r.id && scope.binding === binding, 'binding', 409);
  valid(
    (applying
      ? effective === minuteStartOf(store.now)
      : effective > store.now && effective < store.now + 10 * minute) && scope.contract.until > effective,
    'effectiveFrom',
    409
  );
  const policy = policyFor(store, d);
  if (policy) {
    valid(policy.expires > effective, 'source.targetRevision', 409);
    valid(granted(store, policy) && granted(store, policy, effective), 'source.producer', 409);
  }
  const active = services(store, pageId);
  valid(
    active.some((x) => x.publicKey === serviceId),
    'serviceId'
  );
  const existing = registrations(store, pageId, binding, effective);
  const previous = existing.find((x) => x.key === serviceId);
  validateHistory(store, d, policy);
  // A skew-tolerant receipt might already exist when approval arrives just before T.
  if (applying && previous) {
    const slot = [pageId, binding, previous.source.series, effective];
    valid(
      !store.db.get('SELECT 1 FROM observation WHERE page=? AND binding=? AND series=? AND slot=?', slot) &&
        !store.db.get(
          'SELECT 1 FROM observer_run WHERE page=? AND binding=? AND series=? AND slot=? AND started IS NOT NULL',
          slot
        ),
      'effectiveFrom',
      409
    );
  }
  validateDraftGraph(store, d, active, existing);
  const counts = usage(store, scope, effective, serviceId);
  const delta = (kind: 'probe' | 'traffic') => Number(source.kind === kind) - Number(previous?.source.kind === kind);
  const checks = delta('probe'),
    series = delta('traffic');
  valid(
    (checks <= 0 || counts.checks + checks <= counts.maxChecks) &&
      (series <= 0 || counts.series + series <= counts.maxSeries),
    'source.quota',
    409
  );
  const owner = policy?.owner ?? 'manual',
    marker = policy?.marker ?? 'manual';
  const request = store.db.get<{ version: number }>(
    'SELECT version FROM monitor_request WHERE page=? AND binding=? AND key=?',
    [d.pageId, d.binding, d.serviceId]
  );
  const stamp = store.hash(
    'source-review',
    JSON.stringify([
      d,
      scope.lineage,
      scope.r.owner,
      scope.contract.plan,
      previous?.revision,
      owner,
      marker,
      policy?.expires,
      ...(request ? [request.version] : []),
    ])
  );
  return { stamp, effective, owner, marker, counts, checks, series, previous };
}
export function previewSource(store: Store, scope: Scope, d: Draft) {
  valid((sourceVersions(store, scope).get(d.serviceId) ?? 0) === d.expectedVersion, 'expectedVersion', 409);
  return inspect(store, scope, d);
}
function currentReview(store: Store, scope: Scope, job: SourceJob, applying = false) {
  const d = parseDraft(job.candidate);
  valid(job.submittedBy === scope.r.owner && latest(store, d)?.id === job.id, 'expectedVersion', 409);
  const info = inspect(store, scope, d, applying);
  valid(
    info.stamp === job.stamp &&
      info.effective === job.effective &&
      info.marker === job.marker &&
      info.owner === job.owner,
    'source',
    409
  );
  return d;
}
function command(store: Store, actor: Actor, scope: Scope, operation: string, content: unknown, commit: () => string) {
  check(!store.onHold(), 503);
  check(/^[\w-]{24}$/u.test(operation));
  const { r, binding } = scope;
  const key = [r.id, binding, actor.id, operation];
  const digest = store.hash('source-command', JSON.stringify([key, actor.portal, content]));
  const receipt = store.db.get<{ digest: string; draft: string }>(
    'SELECT digest,draft FROM source_command WHERE page=? AND binding=? AND actor=? AND operation=?',
    key
  );
  if (receipt) {
    check(receipt.digest === digest, 409);
    return receipt.draft;
  }
  const id = commit();
  store.db.run('INSERT INTO source_command VALUES(?,?,?,?,?,?,?)', [...key, digest, id, store.now]);
  return id;
}
export function submitSource(store: Store, user: Actor, d: Draft, operation: string, stamp: string) {
  return store.db.transaction(() => {
    const scope = sourceScope(store, d.pageId, user);
    check(user.portal === 'management' && scope.binding === d.binding, 403);
    return command(store, user, scope, operation, ['submit', d, stamp], () => {
      const info = previewSource(store, scope, d);
      valid(info.stamp === stamp, 'source', 409);
      const prior = latest(store, d);
      if (prior) {
        if (prior.state === 'approved') invalidateSchedule(store, d.pageId);
        store.db.run(
          "UPDATE source_draft SET state='superseded' WHERE id=? AND state IN ('queued','passed','approved')",
          [prior.id]
        );
      }
      const id = randomToken(18);
      store.db.run(
        `INSERT INTO source_draft(id,page,binding,key,version,candidate,target,stamp,marker,owner,submittedBy,submitted,effective,state)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,'queued')`,
        [
          id,
          d.pageId,
          d.binding,
          d.serviceId,
          d.expectedVersion + 1,
          JSON.stringify(d),
          d.source.kind === 'manual' ? null : d.source.targetRevision,
          stamp,
          info.marker,
          info.owner,
          user.id,
          store.now,
          info.effective,
        ]
      );
      store.event(user.id, 'source_submitted', id, 'monitoring', 'source');
      return id;
    });
  });
}
export function approveSource(store: Store, user: Actor, page: string, id: string, operation: string, stamp: string) {
  return store.db.transaction(() => {
    const scope = sourceScope(store, page, user);
    check(user.portal === 'admin' && user.issued > store.now - 5 * minute, 403);
    return command(store, user, scope, operation, ['approve', id, stamp], () => {
      const job = store.db.get<SourceJob>('SELECT * FROM source_draft WHERE page=? AND binding=? AND id=?', [
        page,
        scope.binding,
        id,
      ]);
      check(
        job?.state === 'passed' &&
          job.stamp === stamp &&
          job.expires &&
          job.expires > store.now &&
          job.expires > job.effective,
        409
      );
      check(job.submittedBy !== user.id, 403);
      currentReview(store, scope, job);
      store.db.run("UPDATE source_draft SET state='approved',reviewer=?,credential=?,reviewed=? WHERE id=?", [
        user.id,
        endorse(store, user),
        store.now,
        id,
      ]);
      // Older generations cannot anticipate a newly approved cutover.
      if (job.effective < store.now + 3 * minute) {
        invalidateSchedule(store, page);
      }
      store.event(user.id, 'source_approved', id, 'monitoring', 'source');
      return id;
    });
  });
}
// The writer reads authorized diagnostics without making outbound requests.
function diagnostic(store: Store, job: SourceJob, d: Draft) {
  const { source } = d;
  if (source.kind === 'manual') return 'matched';
  const regions = source.kind === 'probe' ? ['a', 'b'] : [source.region];
  if (store.config.monitoring?.mode === 'external') return diagnosticResult(store, job.id, regions);
  for (const region of regions) {
    const matches = (store.config.monitoring?.diagnostics ?? []).filter(
      (v) =>
        v.page === job.page &&
        v.binding === job.binding &&
        v.key === job.key &&
        v.targetRevision === source.targetRevision &&
        v.region === region
    );
    const r = matches[0];
    if (!r || matches.length !== 1) return 'unavailable';
    if (r.durationMs > PROBE_MAX_DURATION_MS || r.bytes > 65536 || r.durationMs < 0 || r.bytes < 0) return 'limits';
    if (r.marker !== job.marker) return 'mismatch';
  }
  return 'matched';
}

function activate(store: Store, job: SourceJob, d: Draft) {
  const reviewer = store.db.get<{ email: string }>("SELECT email FROM principals WHERE id=? AND portal='admin'", [
    job.reviewer,
  ]);
  const person = reviewer && store.person(reviewer.email);
  const domain = store.db.get<{ domain: string }>('SELECT domain FROM pages WHERE id=?', [job.page])!.domain;
  check(
    person?.roles.includes('review') &&
      person.monitorDomains?.includes(domain) &&
      endorsedBy(store, job.reviewer!, person, job.credential),
    403
  );
  check(
    job.result === 'matched' &&
      job.expires &&
      job.expires > store.now &&
      job.tested !== null &&
      job.reviewed !== null &&
      job.reviewed >= job.tested,
    409
  );
  const { page, binding, key, effective, marker, owner } = job;
  if (d.source.kind === 'manual') closeRegistration(store, page, binding, key, effective);
  else
    insertRegistration(store, {
      page,
      binding,
      key,
      source: d.source,
      map: d.map,
      release: d.release,
      dependsOn: d.dependsOn,
      marker,
      owner,
      revision: job.id,
      from: effective,
      to: null,
    });
  if (d.source.kind !== 'manual') {
    const request = store.db.get<{ owner: string; payload: string }>(
      'SELECT owner,payload FROM monitor_request WHERE page=? AND binding=? AND key=?',
      [page, binding, key]
    );
    if (request?.payload === JSON.stringify(preference(d.source, marker)))
      saveRequest(store, page, binding, request.owner, key);
  }
  store.db.run("UPDATE source_draft SET state='active' WHERE id=?", [job.id]);
  store.db.run('UPDATE pages SET dirty=1,retry=0 WHERE id=?', [page]);
  store.event(job.reviewer!, 'source_activated', job.id, 'monitoring', 'source');
}

function queuedSource(store: Store) {
  const sql = "SELECT * FROM source_draft WHERE state='queued' ORDER BY submitted,id";
  if (store.config.monitoring?.mode !== 'external') return store.db.get<SourceJob>(sql + ' LIMIT 1');
  return store.db
    .all<SourceJob>(sql + ' LIMIT 64')
    .find(
      (job) =>
        store.now - job.submitted >= resultWindow ||
        job.effective <= store.now ||
        diagnostic(store, job, parseDraft(job.candidate)) !== 'unavailable'
    );
}

export function sourceWork(store: Store): string {
  if (!store.config.monitoring || store.onHold()) return 'idle';
  return store.db.transaction(() => {
    const due = store.db.get<SourceJob>(
      "SELECT * FROM source_draft WHERE state='approved' AND effective<=? ORDER BY effective,id LIMIT 1",
      [store.now]
    );
    const job = due ?? queuedSource(store);
    if (!job) return 'idle';
    try {
      return store.db.transaction(() => {
        const d = currentReview(store, sourceScope(store, job.page), job, job.state === 'approved');
        if (job.state === 'approved') {
          activate(store, job, d);
          return 'active';
        }
        const result = diagnostic(store, job, d);
        const state = result === 'matched' ? 'passed' : 'failed';
        const tested = store.now;
        store.db.run('UPDATE source_draft SET tested=?,expires=?,result=?,state=? WHERE id=?', [
          tested,
          tested + 10 * minute,
          result,
          state,
          job.id,
        ]);
        store.event('diagnostic', 'source_' + state, job.id, 'monitoring', 'source');
        return state;
      });
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      const path = error.detail?.path;
      const reason = error.status === 403 ? 'authority' : typeof path === 'string' ? path : 'source';
      store.db.run("UPDATE source_draft SET state='held',holdReason=? WHERE id=?", [reason, job.id]);
      if (
        job.state === 'approved' &&
        store.db.get('SELECT 1 FROM page_identity WHERE page=? AND binding=?', [job.page, job.binding])
      )
        invalidateSchedule(store, job.page);
      store.event('diagnostic', 'source_held', job.id, 'monitoring', 'source', 'held');
      return 'held';
    }
  });
}

// Draft payloads and idempotency receipts are private operational data.
// Keep version high-water marks independent from expiring payloads. Preserve
// the complete 400-day comparison horizon and references still needed by replay.
export function cleanSources(store: Store) {
  const { db, now } = store;
  db.transaction(() => {
    // Old bindings and retired services never reactivate. Close their open
    // intervals at the first sweep without changing any retained receipt.
    db.run(
      `UPDATE source_registration SET ends=max(starts+60000,?,
       coalesce((SELECT max(slot)+60000 FROM observation o WHERE o.registration=source_registration.revision),0),
       coalesce((SELECT max(slot)+60000 FROM observer_run a WHERE a.registration=source_registration.revision),0),
       coalesce((SELECT watermark FROM m1_cursor c WHERE c.page=source_registration.page AND c.binding=source_registration.binding),0))
       WHERE rowid IN (
       SELECT r.rowid FROM source_registration r JOIN service s ON s.page=r.page AND s.publicKey=r.key
       LEFT JOIN page_identity i USING(page,binding) WHERE r.ends IS NULL
       AND (s.retiredAt IS NOT NULL OR i.page IS NULL) LIMIT 500)`,
      [minuteStartOf(now) + minute]
    );
    db.run(
      'DELETE FROM monitoring_attempt WHERE rowid IN (SELECT rowid FROM monitoring_attempt WHERE at<=? ORDER BY at LIMIT 4096)',
      [now - minute]
    );
    db.run(
      'DELETE FROM source_command WHERE rowid IN (SELECT rowid FROM source_command WHERE at<? ORDER BY at LIMIT 500)',
      [now - 90 * day]
    );
    db.run(
      `DELETE FROM source_draft WHERE rowid IN (SELECT d.rowid FROM source_draft d
       WHERE submitted<? AND state NOT IN ('approved','queued')
       AND NOT EXISTS(SELECT 1 FROM source_command c WHERE c.draft=d.id)
       ORDER BY submitted LIMIT 500)`,
      [now - 90 * day]
    );
    db.run(
      `DELETE FROM source_registration WHERE rowid IN (SELECT r.rowid FROM source_registration r
       WHERE ends<? AND NOT EXISTS(SELECT 1 FROM observation o WHERE o.registration=r.revision)
       AND NOT EXISTS(SELECT 1 FROM observer_run o WHERE o.registration=r.revision)
       AND NOT EXISTS(SELECT 1 FROM m1_slot s WHERE s.page=r.page AND s.binding=r.binding AND s.slot>=r.starts AND s.slot<r.ends)
       AND NOT EXISTS(SELECT 1 FROM source_draft d WHERE d.id=r.revision)
       AND NOT EXISTS(SELECT 1 FROM source_registration q WHERE q.page=r.page AND q.binding=r.binding
          AND q.starts>=r.starts AND q.starts<r.ends AND r.key IN (SELECT value FROM json_each(q.dependsOn)))
       ORDER BY ends LIMIT 500)`,
      [now - 400 * day]
    );
  });
}
