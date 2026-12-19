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

export type ObjectiveVerdict = 'pass' | 'miss' | 'indeterminate';

/**
 * Compare a fully elapsed gateway month to an internal target using conservative bounds.
 * Target is a percentage such as 99.9, converted to an exact fraction.
 */
export function compareObjectiveBounds(
  metrics: PeriodMetrics,
  targetPercent = '99.9',
): ObjectiveVerdict {
  if (!metrics.lowerBoundFraction || !metrics.upperBoundFraction) {
    return 'indeterminate';
  }
  const target = parsePercentFraction(targetPercent);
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

export function aggregateMinutes(
  minutes: readonly { startAt: number; state: RawState }[],
): DayAggregate {
  let D = 0;
  let G = 0;
  let H = 0;
  let U = 0;
  for (const minute of minutes) {
    if (minute.state === 'down') D += 1;
    else if (minute.state === 'degraded') G += 1;
    else if (minute.state === 'operational') H += 1;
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
    allGap: minutes.length > 0 && H + G + D === 0,
  };
}

export function equivalentDowntimeDescription(minutes: number, millisecondsPerMinute: number): string {
  const totalSeconds = minutes * (millisecondsPerMinute / 1000);
  const wholeMinutes = Math.floor(totalSeconds / 60);
  const seconds = Math.round(totalSeconds - wholeMinutes * 60);
  return `${wholeMinutes} minutes ${seconds} seconds`;
}
