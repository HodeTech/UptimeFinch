import type { RawState } from './types.ts';

export interface DisplayStreakState {
  readonly latched: boolean;
  readonly cleanStreak: number;
  readonly downStreak: number;
  readonly display: RawState;
  readonly recoveryChecks: 0 | 1 | 2;
}

export function initialDisplayState(): DisplayStreakState {
  return { latched: false, cleanStreak: 0, downStreak: 0, display: 'operational', recoveryChecks: 0 };
}

export function advanceDisplay(previous: DisplayStreakState, raw: RawState): DisplayStreakState {
  switch (raw) {
    case 'down': {
      const downStreak = previous.downStreak + 1;
      return {
        latched: true,
        cleanStreak: 0,
        downStreak,
        display: downStreak >= 2 ? 'down' : 'degraded',
        recoveryChecks: 0,
      };
    }
    case 'degraded':
      return {
        latched: true,
        cleanStreak: 0,
        downStreak: 0,
        display: 'degraded',
        recoveryChecks: 0,
      };
    case 'operational': {
      if (!previous.latched) {
        return {
          latched: false,
          cleanStreak: 0,
          downStreak: 0,
          display: 'operational',
          recoveryChecks: 0,
        };
      }
      const cleanStreak = previous.cleanStreak + 1;
      if (cleanStreak >= 3) {
        return {
          latched: false,
          cleanStreak: 0,
          downStreak: 0,
          display: 'operational',
          recoveryChecks: 0,
        };
      }
      return {
        latched: true,
        cleanStreak,
        downStreak: 0,
        display: 'degraded',
        recoveryChecks: cleanStreak === 1 ? 1 : 2,
      };
    }
    case 'unknown':
      return {
        latched: previous.latched,
        cleanStreak: 0,
        downStreak: 0,
        display: 'unknown',
        recoveryChecks: 0,
      };
  }
}

export interface RollupChild {
  state: RawState;
  manual?: boolean;
}

/** A summary is only as recent as its oldest contributing measured child. */
export function groupEvidenceAt(children: readonly { manual?: boolean; evidenceAt: number | null }[]): number | null {
  let oldest: number | null = null;
  for (const child of children) {
    if (child.manual) continue;
    if (child.evidenceAt === null) return null;
    oldest = oldest === null ? child.evidenceAt : Math.min(oldest, child.evidenceAt);
  }
  return oldest;
}

/**
 * M1 group rollup on displayed children, excluding manual-only components.
 * Down requires every measured visible child to be down.
 */
export function rollupGroup(children: readonly RollupChild[]): RawState {
  const measured = children.filter((child) => child.manual !== true);
  if (measured.length === 0) return 'unknown';
  if (measured.every((child) => child.state === 'down')) return 'down';
  if (measured.some((child) => child.state === 'down' || child.state === 'degraded')) {
    return 'degraded';
  }
  if (measured.some((child) => child.state === 'unknown')) return 'unknown';
  return 'operational';
}
