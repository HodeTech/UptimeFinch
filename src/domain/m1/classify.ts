import type {
  ProbeClassification,
  ProbeVote,
  RawState,
  Region,
  RegionVoteDetail,
  TrafficBucket,
  TrafficClassification,
  TrafficCounts,
} from './types.ts';

function regionDetail(vote: ProbeVote | undefined, expectedRegion: Region): RegionVoteDetail {
  if (!vote || vote.region !== expectedRegion || vote.result === 'runner') {
    return { state: 'missing', result: vote?.result ?? null, observedAt: vote?.observedAt ?? null };
  }
  return {
    state: vote.result === 'pass' ? 'operational' : 'down',
    result: vote.result,
    observedAt: vote.observedAt,
  };
}

export function classifyExternalVotes(votes: { a?: ProbeVote; b?: ProbeVote }): ProbeClassification {
  const a = regionDetail(votes.a, 'a');
  const b = regionDetail(votes.b, 'b');
  const missingRegions: Region[] = [];
  const failedRegions: Region[] = [];
  if (a.state === 'missing') missingRegions.push('a');
  if (b.state === 'missing') missingRegions.push('b');
  if (a.state === 'down') failedRegions.push('a');
  if (b.state === 'down') failedRegions.push('b');

  let state: RawState;
  if (a.state === 'operational' && b.state === 'operational') {
    state = 'operational';
  } else if (a.state === 'down' && b.state === 'down') {
    state = 'down';
  } else if (a.state === 'down' || b.state === 'down') {
    state = 'degraded';
  } else {
    state = 'unknown';
  }

  const validTimes: number[] = [];
  if (a.state !== 'missing' && a.observedAt !== null) validTimes.push(a.observedAt);
  if (b.state !== 'missing' && b.observedAt !== null) validTimes.push(b.observedAt);
  const validVotes = (a.state === 'missing' ? 0 : 1) + (b.state === 'missing' ? 0 : 1);
  const evidenceAt = validTimes.length > 0 ? Math.max(...validTimes) : null;

  return { state, missingRegions, failedRegions, validVotes, regions: { a, b }, evidenceAt };
}

export function trafficTotals(counts: TrafficCounts): {
  N: number;
  F: number;
  excluded: number;
} {
  const failureCount =
    counts.supplier +
    counts.service +
    counts.throttle +
    counts.timeout +
    counts.interrupted +
    counts.uncertain;
  const N = counts.ok + failureCount;
  const excluded = counts.limit + counts.balance + counts.invalid + counts.cancel;
  return { N, F: failureCount, excluded };
}

/**
 * M1 traffic classification. A complete bucket below N=20 never passes or fails:
 * it is unknown and flags low-volume failures for private staff triage.
 */
export function classifyTraffic(bucket: TrafficBucket): TrafficClassification {
  const { N, F, excluded } = trafficTotals(bucket.counts);
  const complete = bucket.complete;
  const qualifying = complete && N >= 20;
  const lowVolumeFailure = complete && N < 20 && F > 0;
  let state: RawState;
  if (!qualifying) {
    state = 'unknown';
  } else if (5 * F >= 4 * N) {
    state = 'down';
  } else if (20 * F >= N) {
    state = 'degraded';
  } else {
    state = 'operational';
  }
  return {
    state,
    complete,
    counts: bucket.counts,
    N,
    F,
    excluded,
    qualifying,
    lowVolumeFailure,
    evidenceAt: qualifying ? bucket.observedAt : null,
    performance: bucket.performance,
  };
}

export interface TrafficRequestSuccess {
  ok: number;
  N: number;
  ratio: number | null;
  sufficient: boolean;
}

export function requestSuccess(totalOk: number, totalN: number): TrafficRequestSuccess {
  const sufficient = totalN >= 20;
  const ratio = sufficient ? totalOk / totalN : null;
  return { ok: totalOk, N: totalN, ratio, sufficient };
}
