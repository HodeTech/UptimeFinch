export type Region = 'a' | 'b';

export const RAW_STATES = ['operational', 'degraded', 'down', 'unknown'] as const;
export type RawState = (typeof RAW_STATES)[number];

export const PROBE_RESULTS = [
  'pass',
  'dns',
  'tls',
  'connect',
  'timeout',
  'response',
  'runner',
] as const;
export type ProbeResult = (typeof PROBE_RESULTS)[number];

export const TRAFFIC_COUNTER_KEYS = [
  'ok',
  'supplier',
  'service',
  'throttle',
  'timeout',
  'interrupted',
  'uncertain',
  'limit',
  'balance',
  'invalid',
  'cancel',
] as const;
export type TrafficCounterKey = (typeof TRAFFIC_COUNTER_KEYS)[number];

export const FAILURE_COUNTER_KEYS = [
  'supplier',
  'service',
  'throttle',
  'timeout',
  'interrupted',
  'uncertain',
] as const;
export type FailureCounterKey = (typeof FAILURE_COUNTER_KEYS)[number];

export const EXCLUDED_COUNTER_KEYS = ['limit', 'balance', 'invalid', 'cancel'] as const;
export type ExcludedCounterKey = (typeof EXCLUDED_COUNTER_KEYS)[number];

export interface TrafficCounts {
  ok: number;
  supplier: number;
  service: number;
  throttle: number;
  timeout: number;
  interrupted: number;
  uncertain: number;
  limit: number;
  balance: number;
  invalid: number;
  cancel: number;
}

export interface PerformanceStat {
  n: number;
  p50: number;
  p95: number;
}

export interface TrafficPerformance {
  queueMs?: PerformanceStat;
  firstMs?: PerformanceStat;
  finishMs?: PerformanceStat;
  rateTenths?: PerformanceStat;
}

export interface ProbeVote {
  region: Region;
  result: ProbeResult;
  observedAt: number;
}

export interface TrafficBucket {
  startAt: number;
  observedAt: number;
  complete: boolean;
  counts: TrafficCounts;
  performance?: TrafficPerformance;
}

export type GraphNode =
  | {
      key: string;
      kind: 'measured';
      source: { type: 'probe'; series: string } | { type: 'traffic'; series: string; region?: 'all' | Region } | { type: 'none' };
      registrationRevision?: string;
      dependsOn: readonly string[];
    }
  | {
      key: string;
      kind: 'manual';
      dependsOn: readonly string[];
    };

export type TrafficRegion = 'all' | Region;

export interface SlotInputs {
  probeVotes?: Readonly<Record<string, { a?: ProbeVote; b?: ProbeVote }>>;
  traffic?: Readonly<Record<string, Partial<Record<TrafficRegion, TrafficBucket>>>>;
}

export interface SlotInputMetadata {
  probeEvents?: Readonly<Record<string, { a?: { eventId: string; revision: number; receivedAt: number; observedAt: number }; b?: { eventId: string; revision: number; receivedAt: number; observedAt: number } }>>;
  trafficEvents?: Readonly<Record<string, Partial<Record<TrafficRegion, { eventId: string; revision: number; receivedAt: number; observedAt: number }>>>>;
}

export interface RegionVoteDetail {
  state: 'operational' | 'down' | 'missing';
  result: ProbeResult | null;
  observedAt: number | null;
}

export interface ProbeClassification {
  state: RawState;
  missingRegions: Region[];
  failedRegions: Region[];
  validVotes: number;
  regions: { a: RegionVoteDetail; b: RegionVoteDetail };
  evidenceAt: number | null;
}

export interface TrafficClassification {
  state: RawState;
  complete: boolean;
  counts: TrafficCounts;
  N: number;
  F: number;
  excluded: number;
  qualifying: boolean;
  lowVolumeFailure: boolean;
  evidenceAt: number | null;
  performance?: TrafficPerformance;
}

export interface SourceProvenance {
  kind: 'probe' | 'traffic';
  series: string;
  region: 'all' | Region;
  eventId: string;
  revision: number;
  receivedAt: number;
  observedAt: number;
}

export interface RawMinute {
  state: RawState;
  ownState: RawState;
  manual: boolean;
  inherited: boolean;
  inheritedFailure: boolean;
  inheritedFrom: string[];
  missingRegions: Region[];
  failedRegions: Region[];
  validVotes: number;
  evidenceAt: number | null;
  inheritedEvidenceAt?: number | null;
  sources?: SourceProvenance[];
  regions?: { a: RegionVoteDetail; b: RegionVoteDetail };
  traffic?: TrafficClassification;
}

export function emptyTrafficCounts(): TrafficCounts {
  return {
    ok: 0,
    supplier: 0,
    service: 0,
    throttle: 0,
    timeout: 0,
    interrupted: 0,
    uncertain: 0,
    limit: 0,
    balance: 0,
    invalid: 0,
    cancel: 0,
  };
}
