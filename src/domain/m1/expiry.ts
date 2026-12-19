import type { RawState } from './types.ts';

export const EVIDENCE_TTL_MS = 240_000;
export const SNAPSHOT_CREATION_TTL_MS = 180_000;
export const WATERMARK_TTL_MS = 240_000;
export const READ_CACHE_MAX_SECONDS = 30;
export const MAX_OVERRIDE_MINUTES = 60;

export interface ExpiryEvidence {
  state: RawState;
  manual?: boolean;
  evidenceAt: number | null;
  inheritedFailure?: boolean;
  inheritedEvidenceAt?: number | null;
}

export function freshnessEvidenceAt(evidence: ExpiryEvidence): number | null {
  if (evidence.inheritedFailure && evidence.inheritedEvidenceAt != null) {
    return evidence.inheritedEvidenceAt;
  }
  return evidence.evidenceAt;
}

export function computeSnapshotExpiresAt(input: {
  generatedAt: number;
  watermarkAt: number | null;
  evidence: readonly ExpiryEvidence[];
  overrideDeadlines?: readonly number[];
}): number {
  const candidates: number[] = [input.generatedAt + SNAPSHOT_CREATION_TTL_MS];
  if (input.watermarkAt !== null) {
    candidates.push(input.watermarkAt + WATERMARK_TTL_MS);
  }
  for (const item of input.evidence) {
    if (item.manual === true) continue;
    if (item.state === 'unknown') continue;
    const evidenceAt = freshnessEvidenceAt(item);
    if (evidenceAt !== null) {
      candidates.push(evidenceAt + EVIDENCE_TTL_MS);
    }
  }
  for (const deadline of input.overrideDeadlines ?? []) {
    candidates.push(deadline);
  }
  return Math.min(...candidates);
}

export interface ExpirableState {
  state: RawState;
  manual?: boolean;
  evidenceAt: number | null;
  inheritedFailure?: boolean;
  inheritedEvidenceAt?: number | null;
}

export function applyEvidenceExpiry<T extends ExpirableState>(
  items: readonly T[],
  now: number,
): Array<T & { expired: boolean; state: RawState }> {
  return items.map((item) => {
    if (item.manual === true) {
      return { ...item, state: item.state, expired: false };
    }
    const evidenceAt = freshnessEvidenceAt(item);
    const expired =
      evidenceAt === null || now >= evidenceAt + EVIDENCE_TTL_MS;
    if (!expired) {
      return { ...item, expired: false, state: item.state };
    }
    return { ...item, expired: true, state: 'unknown' as RawState };
  });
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
