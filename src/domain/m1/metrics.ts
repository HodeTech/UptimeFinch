import type { RawState } from './types.ts';

export interface PeriodCounts {
  D: number;
  G: number;
  H: number;
  U: number;
}

export interface Rational {
  numerator: bigint;
  denominator: bigint;
}

const SCALE_DIGITS = 3;

/** Round a nonnegative rational half up to a fixed decimal string, scaled by 100. */
export function formatPercentOf(numerator: number | bigint, denominator: number | bigint): string {
  const n = BigInt(numerator);
  const d = BigInt(denominator);
  if (d <= 0n) {
    throw new RangeError('denominator must be positive');
  }
  if (n < 0n) {
    throw new RangeError('numerator must be nonnegative');
  }
  const scale = 10n ** BigInt(SCALE_DIGITS);
  const scaledNumerator = n * 100n * scale;
  const rounded = (2n * scaledNumerator + d) / (2n * d);
  const whole = rounded / scale;
  const fraction = rounded % scale;
  return `${whole}.${fraction.toString().padStart(SCALE_DIGITS, '0')}%`;
}

export function formatRatioHalfUp(numerator: number | bigint, denominator: number | bigint, digits = 3): string {
  const n = BigInt(numerator);
  const d = BigInt(denominator);
  if (d <= 0n) throw new RangeError('denominator must be positive');
  if (n < 0n) throw new RangeError('numerator must be nonnegative');
  const scale = 10n ** BigInt(digits);
  const value = (2n * n * scale + d) / (2n * d);
  const whole = value / scale;
  const fraction = value % scale;
  return digits === 0 ? `${whole}` : `${whole}.${fraction.toString().padStart(digits, '0')}`;
}

export interface PeriodMetrics {
  E: number;
  K: number;
  D: number;
  G: number;
  H: number;
  U: number;
  outsideObservationPeriod: boolean;
  coverageFraction: Rational | null;
  observedAvailabilityFraction: Rational | null;
  lowerBoundFraction: Rational | null;
  upperBoundFraction: Rational | null;
  coverageDisplay: string;
  observedAvailabilityDisplay: string;
  lowerBoundDisplay: string;
  upperBoundDisplay: string;
}

export function computePeriodMetrics(counts: PeriodCounts): PeriodMetrics {
  const { D, G, H, U } = counts;
  const E = D + G + H + U;
  const K = E - U;
  if (E === 0) {
    return {
      E: 0,
      K: 0,
      D,
      G,
      H,
      U,
      outsideObservationPeriod: true,
      coverageFraction: null,
      observedAvailabilityFraction: null,
      lowerBoundFraction: null,
      upperBoundFraction: null,
      coverageDisplay: 'Outside observation period',
      observedAvailabilityDisplay: 'Outside observation period',
      lowerBoundDisplay: 'Outside observation period',
      upperBoundDisplay: 'Outside observation period',
    };
  }
  const coverageFraction: Rational = { numerator: BigInt(100 * K), denominator: BigInt(E) };
  const lowerBoundFraction: Rational = { numerator: BigInt(100 * (H + G)), denominator: BigInt(E) };
  const upperBoundFraction: Rational = { numerator: BigInt(100 * (E - D)), denominator: BigInt(E) };
  const observedAvailabilityFraction: Rational | null =
    K === 0 ? null : { numerator: BigInt(100 * (K - D)), denominator: BigInt(K) };
  return {
    E,
    K,
    D,
    G,
    H,
    U,
    outsideObservationPeriod: false,
    coverageFraction,
    observedAvailabilityFraction,
    lowerBoundFraction,
    upperBoundFraction,
    coverageDisplay: formatPercentOf(K, E),
    observedAvailabilityDisplay:
      observedAvailabilityFraction === null
        ? 'Unknown'
        : formatPercentOf(K - D, K),
    lowerBoundDisplay: formatPercentOf(H + G, E),
    upperBoundDisplay: formatPercentOf(E - D, E),
  };
}

export function parsePercentFraction(value: string): Rational {
  const match = /^(\d+)(?:\.(\d+))?$/.exec(value);
  if (!match) throw new RangeError('invalid percent value');
  const whole = match[1] ?? '0';
  const fraction = match[2] ?? '';
  const denominator = 10n ** BigInt(fraction.length);
  const numerator = BigInt(whole + fraction);
  return { numerator, denominator };
}

export type ObjectiveVerdict = 'pass' | 'miss' | 'indeterminate' | 'provisional' | 'not-applicable';

export interface ObjectiveCompareOptions {
  fullMonthElapsed: boolean;
  gatewayScope: boolean;
  targetPercent?: string;
}

/**
 * Compare a fully elapsed gateway month to an internal target using conservative
 * bounds. Partial periods stay provisional and non-gateway scopes never inherit
 * the internal gateway objective.
 */
export function compareObjectiveBounds(
  metrics: PeriodMetrics,
  options: ObjectiveCompareOptions,
): ObjectiveVerdict {
  if (!options.gatewayScope) return 'not-applicable';
  if (!options.fullMonthElapsed) return 'provisional';
  if (!metrics.lowerBoundFraction || !metrics.upperBoundFraction) {
    return 'indeterminate';
  }
  const target = parsePercentFraction(options.targetPercent ?? '99.9');
  const lower = metrics.lowerBoundFraction;
  const upper = metrics.upperBoundFraction;
  const lowerPass = lower.numerator * target.denominator >= target.numerator * lower.denominator;
  if (lowerPass) return 'pass';
  const upperMiss = upper.numerator * target.denominator < target.numerator * upper.denominator;
  return upperMiss ? 'miss' : 'indeterminate';
}

export interface DayAggregate {
  counts: PeriodCounts;
  metrics: PeriodMetrics;
  worstKnown: RawState | null;
  gapCount: number;
  allGap: boolean;
}

export interface ExpectedMinuteRange {
  startAt: number;
  endAt: number;
}

export function aggregateMinutes(
  minutes: readonly { startAt: number; state: RawState }[],
  expected?: ExpectedMinuteRange,
): DayAggregate {
  const seen = new Map<number, RawState>();
  for (const minute of minutes) {
    if (!Number.isFinite(minute.startAt) || minute.startAt % 60_000 !== 0) {
      throw new RangeError('minute start must be aligned to an epoch minute');
    }
    if (seen.has(minute.startAt)) {
      throw new RangeError('duplicate UTC minute in aggregate');
    }
    seen.set(minute.startAt, minute.state);
  }
  if (expected) {
    if (expected.startAt % 60_000 !== 0 || expected.endAt % 60_000 !== 0 || expected.endAt < expected.startAt) {
      throw new RangeError('expected range must be aligned half-open minutes');
    }
    for (const startAt of seen.keys()) {
      if (startAt < expected.startAt || startAt >= expected.endAt) {
        throw new RangeError('minute lies outside the expected range');
      }
    }
    for (let startAt = expected.startAt; startAt < expected.endAt; startAt += 60_000) {
      if (!seen.has(startAt)) seen.set(startAt, 'unknown');
    }
  }
  let D = 0;
  let G = 0;
  let H = 0;
  let U = 0;
  for (const state of seen.values()) {
    if (state === 'down') D += 1;
    else if (state === 'degraded') G += 1;
    else if (state === 'operational') H += 1;
    else U += 1;
  }
  const counts = { D, G, H, U };
  let worstKnown: RawState | null = null;
  if (D > 0) worstKnown = 'down';
  else if (G > 0) worstKnown = 'degraded';
  else if (H > 0) worstKnown = 'operational';
  return {
    counts,
    metrics: computePeriodMetrics(counts),
    worstKnown,
    gapCount: U,
    allGap: seen.size > 0 && H + G + D === 0,
  };
}

export interface Interval {
  startAt: number;
  endAt: number;
}

/** Merge overlapping or adjacent half-open UTC intervals. */
export function unionIntervals(intervals: readonly Interval[]): Interval[] {
  const sorted = intervals
    .map((interval) => {
      if (!Number.isFinite(interval.startAt) || !Number.isFinite(interval.endAt)) {
        throw new RangeError('interval bounds must be finite');
      }
      if (interval.endAt < interval.startAt) throw new RangeError('interval end precedes start');
      return { startAt: interval.startAt, endAt: interval.endAt };
    })
    .filter((interval) => interval.endAt > interval.startAt)
    .sort((left, right) => left.startAt - right.startAt || left.endAt - right.endAt);
  const merged: Interval[] = [];
  for (const interval of sorted) {
    const last = merged[merged.length - 1];
    if (last && interval.startAt <= last.endAt) {
      last.endAt = Math.max(last.endAt, interval.endAt);
    } else {
      merged.push({ ...interval });
    }
  }
  return merged;
}

export function intervalMinutes(intervals: readonly Interval[]): number {
  return unionIntervals(intervals).reduce((sum, interval) => sum + (interval.endAt - interval.startAt) / 60_000, 0);
}

export function intervalOverlapMs(left: Interval, right: Interval): number {
  return Math.max(0, Math.min(left.endAt, right.endAt) - Math.max(left.startAt, right.startAt));
}

/** Gap minutes inside a half-open range not covered by the union of intervals. */
export function intervalGapMinutes(intervals: readonly Interval[], range: Interval): number {
  if (range.endAt < range.startAt) throw new RangeError('range end precedes start');
  const clipped = intervals
    .map((interval) => ({
      startAt: Math.max(interval.startAt, range.startAt),
      endAt: Math.min(interval.endAt, range.endAt),
    }))
    .filter((interval) => interval.endAt > interval.startAt);
  const covered = intervalMinutes(clipped);
  return (range.endAt - range.startAt) / 60_000 - covered;
}

export function equivalentDowntimeDescription(minutes: number, millisecondsPerMinute: number): string {
  const totalSeconds = Math.round(minutes * (millisecondsPerMinute / 1000));
  const wholeMinutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  const minutesLabel = wholeMinutes === 1 ? 'minute' : 'minutes';
  const secondsLabel = seconds === 1 ? 'second' : 'seconds';
  return `${wholeMinutes} ${minutesLabel} ${seconds} ${secondsLabel}`;
}
