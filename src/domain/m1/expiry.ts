import type { RawState } from './types.ts';

export const EVIDENCE_TTL_MS = 240_000;
export const SNAPSHOT_CREATION_TTL_MS = 180_000;
export const WATERMARK_TTL_MS = 240_000;
export const READ_CACHE_MAX_SECONDS = 30;
export const MAX_OVERRIDE_MINUTES = 60;

export function hasFreshRecovery(sample: {
  state: string | null;
  last_at: number | null;
  watermark: number | null;
  clean_streak: number | null;
}, now: number): boolean {
  return sample.state === 'operational' && (sample.clean_streak ?? 0) >= 3 &&
    sample.last_at !== null && sample.last_at <= now && now < sample.last_at + EVIDENCE_TTL_MS &&
    sample.watermark !== null && sample.watermark <= now && now < sample.watermark + WATERMARK_TTL_MS;
}

export interface ExpiryEvidence {
  state: RawState;
  manual?: boolean;
  evidenceAt: number | null;
  inheritedFailure?: boolean;
  inheritedEvidenceAt?: number | null;
}

export function freshnessEvidenceAt(evidence: ExpiryEvidence): number | null {
  const inheritedAt = evidence.inheritedEvidenceAt;
  if (evidence.inheritedFailure) return inheritedAt ?? null;
  if (inheritedAt == null) return evidence.evidenceAt;
  if (evidence.evidenceAt === null) return inheritedAt;
  return Math.max(inheritedAt, evidence.evidenceAt);
}

function pageExpiresAt(generatedAt: number, watermarkAt: number | null): number {
  const creationDeadline = generatedAt + SNAPSHOT_CREATION_TTL_MS;
  return watermarkAt === null ? creationDeadline : Math.min(creationDeadline, watermarkAt + WATERMARK_TTL_MS);
}

export function computeSnapshotExpiresAt(input: {
  generatedAt: number;
  watermarkAt: number | null;
  evidence: readonly ExpiryEvidence[];
  overrideDeadlines?: readonly number[];
}): number {
  let deadline = pageExpiresAt(input.generatedAt, input.watermarkAt);
  for (const item of input.evidence) {
    if (item.manual === true) continue;
    if (item.state === 'unknown') continue;
    const evidenceAt = freshnessEvidenceAt(item);
    if (evidenceAt !== null) {
      deadline = Math.min(deadline, evidenceAt + EVIDENCE_TTL_MS);
    }
  }
  for (const overrideDeadline of input.overrideDeadlines ?? []) {
    deadline = Math.min(deadline, overrideDeadline);
  }
  return deadline;
}

export interface ExpirableState {
  state: RawState;
  manual?: boolean;
  evidenceAt: number | null;
  inheritedFailure?: boolean;
  inheritedEvidenceAt?: number | null;
}

export interface SnapshotFreshnessContext {
  now: number;
  expiresAt?: number | null;
  watermarkAt?: number | null;
}

/**
 * Apply M1 display expiry. Manual-only components never manufacture an
 * automated state. When the snapshot deadline is reached or no watermark
 * exists, every non-manual observed state becomes unknown while notices are
 * left untouched by the projection layer.
 */
export function applyEvidenceExpiry<T extends ExpirableState>(
  items: readonly T[],
  now: number,
  context: { expiresAt?: number | null; watermarkAt?: number | null } = {},
): Array<T & { expired: boolean; state: RawState }> {
  const snapshotExpired =
    (context.expiresAt != null && now >= context.expiresAt) ||
    context.watermarkAt === null;
  return items.map((item) => {
    if (item.manual === true) {
      return { ...item, state: 'unknown' as RawState, expired: false };
    }
    if (snapshotExpired) {
      return { ...item, expired: true, state: 'unknown' as RawState };
    }
    const evidenceAt = freshnessEvidenceAt(item);
    const expired =
      evidenceAt === null || now >= evidenceAt + EVIDENCE_TTL_MS;
    if (!expired) {
      const directExpired = item.evidenceAt === null || now >= item.evidenceAt + EVIDENCE_TTL_MS;
      const inherited = directExpired && item.inheritedEvidenceAt != null;
      return { ...item, inheritedFailure: item.inheritedFailure || inherited, expired: false, state: item.state };
    }
    return { ...item, expired: true, state: 'unknown' as RawState };
  });
}

export interface SnapshotEvaluationInput<T extends ExpirableState> {
  generatedAt: number;
  watermarkAt: number | null;
  evidence: readonly T[];
  overrideDeadlines?: readonly number[];
  now: number;
}

export interface SnapshotEvaluation<T extends ExpirableState> {
  expiresAt: number;
  stale: boolean;
  noWatermark: boolean;
  items: Array<T & { expired: boolean; state: RawState }>;
}

/**
 * Evaluate a stored snapshot against the current reader clock. Snapshot
 * deadlines and missing watermarks force observed states to unknown; the caller
 * must then recompute group and page roll-ups from the returned item states.
 */
export function evaluateSnapshot<T extends ExpirableState>(
  input: SnapshotEvaluationInput<T>,
): SnapshotEvaluation<T> {
  const pageDeadline = pageExpiresAt(input.generatedAt, input.watermarkAt);
  const stale = input.now >= pageDeadline;
  const items = applyEvidenceExpiry(input.evidence, input.now, {
    expiresAt: pageDeadline,
    watermarkAt: input.watermarkAt,
  });
  const expiresAt = computeSnapshotExpiresAt({
    generatedAt: input.generatedAt,
    watermarkAt: input.watermarkAt,
    evidence: items,
    overrideDeadlines: input.overrideDeadlines?.filter((deadline) => deadline > input.now),
  });
  return { expiresAt, stale, noWatermark: input.watermarkAt === null, items };
}

export function overrideExpiryAt(approvedAt: number, until: number): number {
  if (until <= approvedAt) {
    throw new RangeError('override expiry must be after approval');
  }
  if (until - approvedAt > MAX_OVERRIDE_MINUTES * 60_000) {
    throw new RangeError('override expiry exceeds 60 minutes');
  }
  return until;
}
