import { validateSourceMap, readSource } from '../../integrations/onboarding.ts';
import { minuteStartOf, parseUtc } from '../../domain/time.ts';
import { PLANS } from '../../domain/plans.ts';
import { randomToken } from '../../lib/crypto.ts';
import { AppError } from '../../lib/errors.ts';
import { check, minute, type Store, type Actor } from '../core.ts';
import { services } from '../identity.ts';
import { startMonitoring } from './evaluate.ts';
import { granted } from './intake-grants.ts';
import { parseDraft, policyFor, registrations, sourceScope, valid, type Draft } from './sources-policy.ts';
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
      JSON.stringify(readSource(r.source, 'source', 'staging')),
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
export function usage(store: Store, scope: Scope, at: number) {
  const totals = store.db.get<{ checks: number; series: number }>(
    `SELECT count(*) FILTER (WHERE json_extract(r.source,'$.kind')='probe') checks,
 count(*) FILTER (WHERE json_extract(r.source,'$.kind')='traffic') series FROM pages p JOIN page_identity i ON i.page=p.id
 JOIN source_registration r ON r.page=i.page AND r.binding=i.binding JOIN service s ON s.page=r.page AND s.publicKey=r.key
 WHERE p.domain=? AND p.state='active' AND s.retiredAt IS NULL AND r.starts<=? AND (r.ends IS NULL OR r.ends>?)`,
    [scope.r.domain, at, at]
  )!;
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

function inspect(store: Store, scope: Scope, d: Draft, applying = false) {
  const { pageId, binding, serviceId, dependsOn, source } = d;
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
  // A retired key cannot inadvertently transfer a still-reserved series.
  if (source.kind !== 'manual') {
    valid(
      !store.db.get(
        'SELECT 1 FROM source_registration WHERE page=? AND binding=? AND series=? AND key<>? AND ends IS NULL',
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
  const remaining = existing.filter((x) => x.key !== serviceId);
  const graph = active.map(({ publicKey: key }) => {
    if (key === serviceId) return { key, source, dependsOn };
    return remaining.find((x) => x.key === key) ?? { key, source: { kind: 'manual' as const }, dependsOn: [] };
  });
  try {
    validateSourceMap(graph, new Set(store.config.hosts));
  } catch {
    throw new AppError(422, 'invalid', 'Map conflict', { detail: { path: 'dependsOn / source.series' } });
  }
  const counts = usage(store, scope, effective);
  const delta = (kind: 'probe' | 'traffic') => Number(source.kind === kind) - Number(previous?.source.kind === kind);
  const checks = delta('probe'),
    series = delta('traffic');
  valid(counts.checks + checks <= counts.maxChecks && counts.series + series <= counts.maxSeries, 'source.quota', 409);
  const owner = policy?.owner ?? 'manual',
    marker = policy?.marker ?? 'manual';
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
    ])
  );
  return { stamp, effective, owner, marker, counts, checks, series, previous };
}
export function previewSource(store: Store, scope: Scope, d: Draft) {
  valid((latest(store, d)?.version ?? 0) === d.expectedVersion, 'expectedVersion', 409);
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
      store.event(user.id, 'source_submitted', id);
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
        job &&
          job.state === 'passed' &&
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
        store.credential(store.person(user.email)!),
        store.now,
        id,
      ]);
      // Older generations cannot anticipate a newly approved cutover.
      if (job.effective < store.now + 3 * minute) {
        store.db.run('DELETE FROM projection_switch WHERE page=?', [page]);
        store.db.run('UPDATE pages SET dirty=1,retry=0 WHERE id=?', [page]);
        store.invalidateProjection?.(scope.r.host);
      }
      store.event(user.id, 'source_approved', id);
      return id;
    });
  });
}
// The adapter accepts only pre-recorded synthetic results. It has no network capability.
function diagnostic(store: Store, job: SourceJob, d: Draft) {
  const { source } = d;
  if (source.kind === 'manual') return 'matched';
  for (const region of source.kind === 'probe' ? ['a', 'b'] : [source.region]) {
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
    if (r.durationMs > 5000 || r.bytes > 65536 || r.durationMs < 0 || r.bytes < 0) return 'limits';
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
      store.credential(person) === job.credential,
    403
  );
  check(
    job.result === 'matched' &&
      job.expires &&
      job.expires > store.now &&
      job.tested &&
      job.reviewed &&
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
  store.db.run("UPDATE source_draft SET state='active' WHERE id=?", [job.id]);
  store.db.run('UPDATE pages SET dirty=1,retry=0 WHERE id=?', [page]);
  store.event(job.reviewer!, 'source_activated', job.id);
}

export function sourceWork(store: Store): string {
  if (!store.config.monitoring || store.onHold()) return 'idle';
  return store.db.transaction(() => {
    const job =
      store.db.get<SourceJob>(
        "SELECT * FROM source_draft WHERE state='approved' AND effective<=? ORDER BY effective,id LIMIT 1",
        [store.now]
      ) ?? store.db.get<SourceJob>("SELECT * FROM source_draft WHERE state='queued' ORDER BY submitted,id LIMIT 1");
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
        store.db.run('UPDATE source_draft SET tested=?,expires=?,result=?,state=? WHERE id=?', [
          store.now,
          store.now + 10 * minute,
          result,
          state,
          job.id,
        ]);
        store.event('diagnostic', 'source_' + state, job.id);
        return state;
      });
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      store.db.run("UPDATE source_draft SET state='held' WHERE id=?", [job.id]);
      store.event('diagnostic', 'source_held', job.id);
      return 'held';
    }
  });
}
