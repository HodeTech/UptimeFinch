import type { PerformanceStat, TrafficPerformance } from './types.ts';

export function nearestRankPercentile(values: readonly number[], percentile: number): number {
  if (values.length === 0) throw new RangeError('percentile requires at least one value');
  if (percentile <= 0 || percentile > 100) throw new RangeError('percentile must be in (0, 100]');
  const sorted = [...values].sort((left, right) => left - right);
  const rank = Math.ceil((percentile * sorted.length) / 100);
  const index = Math.min(sorted.length - 1, Math.max(0, rank - 1));
  const picked = sorted[index];
  if (picked === undefined) throw new RangeError('unable to select percentile');
  return picked;
}

export function roundHalfUp(value: number): number {
  if (!Number.isFinite(value)) throw new RangeError('value must be finite');
  if (value < 0) throw new RangeError('value must be nonnegative');
  const whole = Math.floor(value);
  return value - whole >= 0.5 ? whole + 1 : whole;
}

export function summarizeSamples(values: readonly number[]): PerformanceStat | null {
  if (values.length < 20) return null;
  return {
    n: values.length,
    p50: roundHalfUp(nearestRankPercentile(values, 50)),
    p95: roundHalfUp(nearestRankPercentile(values, 95)),
  };
}

export function publishablePerformance(
  performance: TrafficPerformance | undefined,
): Partial<TrafficPerformance> | null {
  if (!performance) return null;
  const output: Partial<TrafficPerformance> = {};
  for (const key of ['queueMs', 'firstMs', 'finishMs', 'rateTenths'] as const) {
    const stat = performance[key];
    if (stat && stat.n >= 20 && stat.p50 <= stat.p95) {
      output[key] = stat;
    }
  }
  return Object.keys(output).length > 0 ? output : null;
}

export interface SlowAlertState {
  stage: 'clear' | 'alert';
  highStreak: number;
  lowStreak: number;
}

export function initialSlowAlertState(): SlowAlertState {
  return { stage: 'clear', highStreak: 0, lowStreak: 0 };
}

export function advanceSlowAlert(
  previous: SlowAlertState,
  observation: { qualified: boolean; firstP95Ms: number | null },
): SlowAlertState {
  if (!observation.qualified || observation.firstP95Ms === null) {
    return { stage: previous.stage, highStreak: 0, lowStreak: 0 };
  }
  if (observation.firstP95Ms > 5_000) {
    const highStreak = previous.highStreak + 1;
    return {
      stage: highStreak >= 2 ? 'alert' : previous.stage,
      highStreak,
      lowStreak: 0,
    };
  }
  const lowStreak = previous.lowStreak + 1;
  if (previous.stage === 'alert' && lowStreak >= 3) {
    return { stage: 'clear', highStreak: 0, lowStreak: 0 };
  }
  return { stage: previous.stage, highStreak: 0, lowStreak };
}
