import { PROBE_RESULTS, type ProbeResult } from '../../domain/m1/types.ts';
import { PROBE_MAX_DURATION_MS, REVISION_ADMISSION_MS } from '../../domain/m1/slot.ts';
import { fingerprint } from '../../collector/target.ts';
import { AppError } from '../../lib/errors.ts';
import { minuteStartOf } from '../../domain/time.ts';
import { type Store } from '../core.ts';
import { active, grantedThrough } from './intake-grants.ts';
import { currentTarget, parseDraft, registrations, targets } from './sources-policy.ts';
import type { MachineGrant } from './types.ts';

interface Result {
  at: number;
  result: ProbeResult;
}
interface Certificate {
  slot: number;
  until: number;
}
interface State {
  jobs: Map<string, Result>;
  claims: Map<string, { at: number; job: string | undefined }>;
  certificates: Map<string, Certificate>;
}
// A restart discards diagnostics and certificate hints. Neither can contribute
// a vote. Only durable, validated v1 receipts advance the evaluation cursor.
const states = new WeakMap<Store, State>();
function state(store: Store): State {
  let value = states.get(store);
  if (!value) {
    value = { jobs: new Map(), claims: new Map(), certificates: new Map() };
    states.set(store, value);
  }
  return value;
}
function remember<T>(map: Map<string, T>, key: string, value: T) {
  map.delete(key);
  map.set(key, value);
  if (map.size > 4096) map.delete(map.keys().next().value!);
}
export function certificate(store: Store, revision: string, region: string, slot: number, until?: number) {
  const map = state(store).certificates;
  const key = revision + '/' + region;
  const old = map.get(key);
  if (until !== undefined && (!old || slot >= old.slot)) {
    remember(map, key, { slot, until });
    return until;
  }
  return old?.slot === slot ? old.until : undefined;
}

const claimWindow = 90000;
export const resultWindow = claimWindow + PROBE_MAX_DURATION_MS + 5000;
export function diagnosticResult(store: Store, id: string, regions: string[]) {
  for (const region of regions) {
    const result = state(store).jobs.get(id + '/' + region);
    if (!result || result.at > store.now || store.now - result.at > resultWindow) return 'unavailable';
    if (result.result !== 'pass') return result.result;
  }
  return 'matched';
}

function requireScope(ok: unknown): asserts ok {
  if (!ok) throw new AppError(403, 'scope', 'Invalid check scope');
}
export function fieldCheck(store: Store, grant: MachineGrant, input: unknown) {
  const { page, binding, producer } = grant;
  const now = store.now;
  requireScope(store.config.monitoring?.mode === 'external' && active(grant, now) && !store.onHold());
  requireScope(input && typeof input === 'object' && !Array.isArray(input));
  const body = input as Record<string, unknown>;
  requireScope(typeof body.target === 'string');
  const target = targets(store, page, binding).find((t) => fingerprint(t) === body.target);
  requireScope(target && grant.series.includes(target.source.series));
  const { source, key } = target;
  const region = source.kind === 'traffic' ? source.region : body.region;
  requireScope(region === 'a' || region === 'b' || region === 'all');
  requireScope(
    body.region === region &&
      (source.kind === 'traffic'
        ? source.producer === producer
        : region !== 'all' && source.producers[region] === producer)
  );
  const draft = store.db.get<{ id: string; submitted: number; candidate: string }>(
    `SELECT id,submitted,candidate FROM source_draft WHERE page=? AND binding=? AND key=? AND target=?
      AND state='queued' AND effective>? AND marker=? AND owner=? AND submitted BETWEEN ? AND ?`,
    [
      page,
      binding,
      key,
      source.targetRevision,
      now,
      target.marker,
      target.owner,
      now - (body.job === undefined || source.kind === 'traffic' ? claimWindow : resultWindow),
      now,
    ]
  );
  const candidate = draft && parseDraft(draft.candidate);
  const pending =
    candidate &&
    candidate.source.kind !== 'manual' &&
    fingerprint({
      ...target,
      source: candidate.source,
      map: candidate.map,
      release: candidate.release,
    }) === body.target
      ? draft
      : undefined;
  const cache = state(store);
  if (body.job !== undefined) {
    requireScope(
      pending && pending.id === body.job && Object.keys(body).length === (body.result === undefined ? 5 : 6)
    );
    if (source.kind === 'probe') requireScope(cache.claims.get(body.target + '/' + region)?.job === pending.id);
    const duration = body.duration;
    const result = body.result ?? (body.passed ? 'pass' : 'response');
    requireScope(
      (body.result === undefined || (source.kind === 'probe' && body.result === result)) &&
        PROBE_RESULTS.includes(result as ProbeResult) &&
        body.passed === (result === 'pass')
    );
    requireScope(
      typeof body.passed === 'boolean' &&
        typeof duration === 'number' &&
        Number.isSafeInteger(duration) &&
        duration >= 0 &&
        duration <= PROBE_MAX_DURATION_MS &&
        grantedThrough(store, page, binding, producer, source.series, pending.submitted) > now
    );
    remember(cache.jobs, pending.id + '/' + region, { at: now, result: result as ProbeResult });
    return { received: true };
  }
  let slot = minuteStartOf(now);
  if (source.kind === 'traffic' && body.start !== undefined) {
    requireScope(
      Object.keys(body).length === 3 &&
        typeof body.start === 'number' &&
        Number.isSafeInteger(body.start) &&
        minuteStartOf(body.start) === body.start &&
        body.start + 60000 <= now &&
        now - body.start <= REVISION_ADMISSION_MS + 120000
    );
    slot = body.start;
  } else requireScope(Object.keys(body).length === 2);
  const registration = registrations(store, page, binding, slot).find(
    (r) => r.key === key && r.source.targetRevision === source.targetRevision
  );
  const enabled = !!registration && currentTarget(store, registration, slot);
  const job = pending?.id;
  if (source.kind === 'traffic') return { now, job, enabled };
  const id = body.target + '/' + region;
  const start =
    (job || enabled) &&
    now - slot <= 10000 &&
    (cache.claims.get(id)?.at ?? -1) < slot &&
    (!enabled ||
      !store.db.get('SELECT 1 FROM observation WHERE page=? AND binding=? AND series=? AND region=? AND slot=?', [
        page,
        binding,
        source.series,
        region,
        slot,
      ]));
  if (start) remember(cache.claims, id, { at: now, job });
  return { now, job, enabled, start: !!start };
}
