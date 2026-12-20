import { isContractId } from '../domain/contracts.ts';
import { canonicalizeHostname } from '../domain/domains.ts';
import { randomUUID } from 'node:crypto';
import { sha256Hex } from '../lib/crypto.ts';
import { AppError } from '../lib/errors.ts';
import type { AuditService } from './audit.ts';
import type { StaffAccess } from './staff.ts';
import { isReservedServiceHost, pageFor } from './registry.ts';
import type { Binding } from './registry.ts';
import { bindingIdentity, PublishedBindings } from './bindings.ts';
import { outsideReadback } from './domains.ts';

export const JOINT_CASES = ['H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'H7'] as const;
export type JointCase = typeof JOINT_CASES[number];

export const EXTERNAL_OPENING_GATES = [
  'matched Portal and UptimeFinch candidate revisions with all required H evidence',
  'approved controlled hosts, independent public reads and fallback publication',
  'separately administered staff identity, recovery custody and staffed coverage',
  'approved processors, contact retention and suppression reconciliation',
  'verified provider quotas and authenticated delivery feedback',
  'representative keyboard, screen-reader and EN/TR comprehension trials',
  'production capacity, actual cost and authorized rollback',
  'explicit public opening authorization',
] as const;

export interface CandidateInput {
  revision: string;
  fixture: string;
  map: string;
  method: 'M1';
  evidence: readonly { case: JointCase; passed: boolean; source: string }[];
}

export function localCandidate(input: CandidateInput) {
  if (input.method !== 'M1' || !/^[a-f0-9]{7,64}$/u.test(input.revision) || !isContractId(input.fixture) || !isContractId(input.map) ||
      new Set(input.evidence.map((row) => row.case)).size !== input.evidence.length ||
      input.evidence.some((row) => typeof row.passed !== 'boolean' || !JOINT_CASES.includes(row.case) || !row.source.trim())) {
    throw new AppError(422, 'invalid', 'candidate evidence must identify unique scoped fixtures');
  }
  const cases = JOINT_CASES.map((caseId) => {
    const entry = input.evidence.find((row) => row.case === caseId);
    return { case: caseId, local: entry === undefined ? 'unverified' : entry.passed ? 'passed' : 'failed', source: entry?.source ?? null,
      joint: 'unverified' } as const;
  });
  return {
    id: sha256Hex(JSON.stringify([input.revision, input.fixture, input.map, input.method, cases])),
    revision: input.revision, fixture: input.fixture, map: input.map, method: input.method,
    scope: 'local-synthetic' as const, cases, localReady: cases.every((entry) => entry.local === 'passed'),
    publicOpening: 'held' as const, externalGates: EXTERNAL_OPENING_GATES,
  };
}

export type LocalCandidate = ReturnType<typeof localCandidate>;

export async function rehearseOpening(input: {
  candidate: LocalCandidate;
  staff: StaffAccess;
  audit: AuditService;
  sessionToken: string;
  authority: { mode: 'local-synthetic'; candidateId: string; expectedHost: string; authorizedBy: string };
  bindings: PublishedBindings;
  next: Binding;
  clock: () => number;
  readback: Pick<Parameters<typeof outsideReadback>[0], 'a' | 'b'>;
  sendsHeld: () => boolean;
}) {
  const { candidate, authority, next, bindings } = input;
  const stores = input.staff.stores;
  const verified = localCandidate({ ...candidate, evidence: candidate.cases.map(row => ({
    case: row.case, source: row.source ?? 'missing', passed: row.local === 'passed',
  })) });
  const fallback = new URL(next.fallbackUrl);
  if (!verified.localReady || verified.id !== candidate.id || authority.mode !== 'local-synthetic' || authority.candidateId !== candidate.id || authority.expectedHost !== next.hostname ||
      !isContractId(authority.authorizedBy) || !candidate.localReady || !next.hostname.endsWith('.localhost') ||
      canonicalizeHostname(next.hostname) !== next.hostname || next.hostname.endsWith('-bulletin.localhost') ||
      !fallback.hostname.endsWith('-bulletin.localhost') || fallback.pathname !== '/' || !input.sendsHeld()) {
    throw new AppError(403, 'scope', 'local opening authorization and a complete synthetic candidate are required');
  }
  function authorize() {
    const current = pageFor(stores, next.envId, next.pageId);
    const actor = input.staff.authenticate(input.sessionToken, false);
    const row = stores.registry.get(`SELECT 1 FROM host_bindings WHERE state='active' AND id=? AND env_id=? AND page_id=?
      AND generation=? AND hostname=? AND public_key=? AND fallback_url=? AND proof_verified_at IS NULL`,
    [next.id, next.envId, next.pageId, next.generation, next.hostname, next.publicKey, next.fallbackUrl]);
    if (!current || !row || isReservedServiceHost(stores, next.hostname) || next.expiresAt || next.trial ||
        actor.userId !== authority.authorizedBy || !bindings.owns(next.hostname, next) ||
        !stores.environment(next.envId).get('SELECT 1 FROM send_authority WHERE id=1 AND enabled=0')) {
      throw new AppError(403, 'scope', 'current synthetic opening authority is required');
    }
    input.staff.requireGrant(actor, current.scope, ['communications_owner']);
    return current.scope;
  }
  const scope = authorize();
  const record = (outcome: 'allowed' | 'denied') => input.audit.record({ scope, action: 'opening.rehearse',
    actor: { type: 'staff', id: authority.authorizedBy }, targetType: 'candidate', targetId: verified.id, outcome }, 'registry');
  if (bindings.trialFor(next.hostname)) throw new AppError(409, 'conflict', 'a rehearsal already owns this host');
  const previous = bindings.find(next.hostname);
  if (previous && (previous.envId !== next.envId || previous.pageId !== next.pageId)) {
    throw new AppError(409, 'conflict', 'another audience owns this host');
  }
  const trial = { ...next, trial: `opening-${randomUUID()}` };
  const ownsTrial = () => bindings.trialFor(next.hostname) === trial.trial;
  bindings.publish(trial, trial.expiresAt ?? undefined);
  try {
    const reads = await outsideReadback({ mainHost: trial.hostname, fallbackHost: fallback.hostname, page: trial.publicKey,
      clock: input.clock, binding: bindingIdentity(trial), ...input.readback });
    if (!ownsTrial() || !bindings.find(next.hostname) || reads.some((row) => row.main !== 'fresh' || row.fallback !== 'readable') || !input.sendsHeld()) {
      throw new AppError(409, 'conflict', 'opening readback or held send state failed');
    }
    authorize();
    record('allowed');
    bindings.publish({ ...trial, trial: undefined }, trial.expiresAt ?? undefined);
    return { opened: true as const, reads, sendsHeld: true, externalOpening: 'held' as const };
  } catch (error) {
    if (ownsTrial()) {
      if (previous) bindings.publish(previous, previous.expiresAt ?? undefined);
      else bindings.withdraw(next.hostname);
    }
    record('denied');
    throw error;
  }
}

export function monthlyPlanningCost(input: {
  pages: number; probeTargets: number; trafficSeries: number; pageViews: number; deliveryIntents: number; archiveGb: number;
}) {
  const events = 43_200 * (2 * input.probeTargets + input.trafficSeries);
  const invocations = events + input.pageViews + 43_200 * input.pages + 3 * input.deliveryIntents + 100_000 * input.pages;
  const databaseWrites = 8 * events + 12 * input.deliveryIntents + 200_000 * input.pages;
  const databaseReads = 50 * events + 20 * input.deliveryIntents + 1_000_000 * input.pages;
  const databaseGb = events * 7 / 30 * 0.000001 + 0.5 * input.pages;
  const databaseExcess = 0.001 * Math.max(databaseReads / 1e6 - 25_000, 0) +
    Math.max(databaseWrites / 1e6 - 50, 0) + 0.75 * Math.max(databaseGb - 5, 0);
  const compute = 0.30 * Math.max(invocations / 1e6 - 10, 0) + 0.02 * Math.max(5 * invocations / 1e6 - 30, 0);
  const notices = 0.00016 * input.deliveryIntents + 0.0000006 * Math.max(input.deliveryIntents - 100_000, 0);
  const archive = 0.023 * input.archiveGb + 0.009 * input.pages;
  return {
    model: 'roadmap planning inputs', events, invocations, databaseWrites, databaseReads, databaseGb, databaseExcess,
    edgeMonthlyUsd: Math.round((13 + compute + databaseExcess + notices + archive) * 100) / 100,
    portableMonthlyUsd: Math.round((26 + notices + archive) * 100) / 100,
  };
}
