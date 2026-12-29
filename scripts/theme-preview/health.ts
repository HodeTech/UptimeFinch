import {
  advanceDisplay,
  classifyExternalVotes,
  computePeriodMetrics,
  initialDisplayState,
  SLOT_CLOSE_DELAY_MS,
  type RawState,
} from '../../src/domain/m1/index.ts';

import { minuteStartOf, MINUTE_MS } from '../../src/domain/time.ts';

// Local preview only. Four independent two-region synthetic probe pairs.
// Every service gets an explicit observation per finalized UTC minute.
export const now = Date.UTC(2026, 11, 29, 9, 10, 1);
export const day = 86400000;
export const today = Math.floor(now / day) * day;
// A receipt exactly at the cutoff is included. The evaluator closes the minute on the next tick.
export function finalizedEnd(at: number) {
  return minuteStartOf(at - SLOT_CLOSE_DELAY_MS - 1) + MINUTE_MS;
}
export const end = finalizedEnd(now);
type Segment = [daysAgo: number, clock: string, duration: number];
const schedule: { outages: Segment[]; planned: Segment[] }[] = [
  {
    outages: [
      [74, '09:15', 13],
      [38, '07:30', 6],
      [16, '09:22', 8],
    ],
    planned: [
      [83, '02:00', 30],
      [56, '01:30', 25],
      [26, '03:00', 40],
      [6, '02:30', 20],
    ],
  },
  {
    outages: [
      [81, '14:32', 22],
      [47, '16:10', 14],
      [21, '10:19', 9],
    ],
    planned: [
      [68, '05:30', 25],
      [34, '04:15', 30],
      [12, '03:00', 40],
    ],
  },
  {
    outages: [[62, '17:28', 11]],
    planned: [
      [75, '00:30', 20],
      [43, '01:15', 45],
      [18, '00:00', 30],
      [3, '04:00', 30],
    ],
  },
  {
    outages: [
      [69, '13:25', 16],
      [33, '12:01', 18],
      [9, '08:40', 12],
    ],
    planned: [
      [51, '03:30', 35],
      [28, '04:25', 20],
      [14, '01:30', 15],
    ],
  },
];
function interval([age, clock, length]: Segment) {
  const [h = 0, m = 0] = clock.split(':').map(Number);
  const begin = today - age * day + (60 * h + m) * 60000;
  return { begin, until: begin + length * 60000 };
}
const match = (at: number, ranges: ReturnType<typeof interval>[]) => ranges.some((x) => x.begin <= at && at < x.until);
export function summarize(c: { D: number; G: number; H: number; U: number }) {
  const v = computePeriodMetrics(c);
  return {
    E: v.E,
    K: v.K,
    D: v.D,
    U: v.U,
    G: v.G,
    coverage: v.coverageDisplay,
    value: v.K >= 20 ? v.observedAvailabilityDisplay : null,
  };
}
const buckets = { operational: 'H', degraded: 'G', down: 'D', unknown: 'U' } as const;
export function dayTone(summary: { D: number; G: number; U: number; maintenance: number }) {
  if (summary.D) return 'down';
  if (summary.G) return 'slow';
  if (summary.U) return 'unknown';
  return summary.maintenance ? 'planned' : 'up';
}
export function build(service: number, resolved: boolean) {
  const series = schedule[service];
  if (!series) throw new Error('Unknown sample service');
  const outage = series.outages.map(interval);
  if (service === 1) outage.push(interval([0, '08:45', resolved ? 21 : 24]));
  const plans = series.planned.map(interval);
  let live = initialDisplayState();
  const days: Array<{
    date: number;
    D: number;
    G: number;
    U: number;
    H: number;
    maintenance: number;
    tone: 'down' | 'slow' | 'unknown' | 'planned' | 'up';
  }> = [];
  for (let age = 89; age >= 0; age--) {
    const date = today - age * day;
    const summary = { D: 0, G: 0, U: 0, H: 0, maintenance: 0, date };
    for (let at = date; at < Math.min(end, date + day); at += 60000) {
      const result = match(at, outage) ? 'timeout' : 'pass';
      const state: RawState = classifyExternalVotes({
        a: { region: 'a', result, observedAt: at + 4000 },
        b: { region: 'b', result, observedAt: at + 6000 },
      }).state;
      live = advanceDisplay(live, state);
      summary[buckets[state]]++;
      if (match(at, plans)) summary.maintenance++;
    }
    days.push({ ...summary, tone: dayTone(summary) });
  }
  const window = (length: number) =>
    summarize(
      days.slice(-length).reduce((sum, x) => ({ D: sum.D + x.D, H: sum.H + x.H, U: sum.U + x.U, G: sum.G + x.G }), {
        D: 0,
        H: 0,
        U: 0,
        G: 0,
      })
    );
  return { days, live: live.display, windows: { 30: window(30), 90: window(90) } };
}
