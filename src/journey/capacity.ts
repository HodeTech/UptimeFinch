import { parseStrictJson } from '../lib/strict-json.ts';

export const interval = 300_000;
export const duration = 72 * 3_600_000;
const tolerance = 60_000;
const MiB = 1024 ** 2;
const GiB = 1024 * MiB;
const fields = ['at', 'uptime', 'available', 'total', 'free', 'volume', 'cpu', 'wait', 'steal'] as const;
const sharedFields = [...fields, 'idle', 'cores', 'swap'] as const;
type Sample = Record<(typeof sharedFields)[number], number>;
type Clock = Pick<Sample, 'at' | 'uptime'>;

// Only controlled messages can be reported by the CLI. System errors can include private paths.
export class CapacityError extends Error {}

function clockDrift(start: Clock, next: Clock) {
  return Math.abs(next.at - start.at - (next.uptime - start.uptime)) > 5000;
}

function cadence(first: Clock, prev: Clock, next: Clock, index: number) {
  const gap = next.at - prev.at;
  if (gap > interval + tolerance) return 'sample-gap';
  if (gap < interval - tolerance) return 'insufficient-sample';
  // Bound the error from the original schedule as well as each adjacent gap.
  if (Math.abs(next.at - first.at - index * interval) > tolerance) return 'off-cadence';
}

export async function collectWindow<T extends Clock>(
  sample: () => T,
  wait: (ms: number) => Promise<void>,
  emit: (row: T) => void
) {
  const first = sample();
  emit(first);
  let previous = first;
  let index = 1;
  while (Math.min(previous.at - first.at, previous.uptime - first.uptime) < duration) {
    await wait(first.at + index * interval - previous.at);
    const next = sample();
    if (clockDrift(first, next) || clockDrift(previous, next)) throw new CapacityError('discontinuous clock');
    const issue = cadence(first, previous, next, index);
    if (issue) throw new CapacityError('Sampling interrupted (' + issue + ')');
    emit(next);
    previous = next;
    index++;
  }
}

function valid(s: Sample, now: number, production: boolean) {
  const required = production ? sharedFields : fields;
  return (
    s &&
    Object.keys(s).length === required.length &&
    required.every((k) => Object.hasOwn(s, k) && Number.isSafeInteger(s[k]) && s[k] >= 0) &&
    s.at > 0 &&
    s.at <= now &&
    s.total > 0 &&
    s.volume > 0 &&
    s.cpu > 0 &&
    s.uptime > 0 &&
    s.available <= s.total &&
    s.free <= s.volume &&
    s.wait + s.steal <= s.cpu &&
    (!production || (s.cores > 0 && s.idle + s.wait + s.steal <= s.cpu))
  );
}

function counterDelta(prev: Sample, s: Sample, production: boolean) {
  const ticks = s.cpu - prev.cpu;
  const wait = s.wait - prev.wait;
  const steal = s.steal - prev.steal;
  if (
    s.at <= prev.at ||
    ticks <= 0 ||
    s.uptime <= prev.uptime ||
    wait < 0 ||
    steal < 0 ||
    wait + steal > ticks ||
    prev.volume !== s.volume ||
    prev.total !== s.total ||
    clockDrift(prev, s)
  )
    throw new CapacityError('discontinuous counters');
  const idle = production ? s.idle - prev.idle : 0;
  if (production && (s.cores !== prev.cores || idle < 0 || idle + wait + steal > ticks))
    throw new CapacityError('invalid cpu counters');
  return { ticks, wait: (100 * wait) / ticks, steal: (100 * steal) / ticks, idle: idle / ticks };
}

function parseSample(line: string, now: number, production: boolean) {
  let sample: Sample;
  try {
    sample = parseStrictJson(line, 1024, 2) as Sample;
  } catch {
    throw new CapacityError('Invalid sample JSON');
  }
  if (!valid(sample, now, production)) throw new CapacityError('invalid counter');
  return sample;
}

// Linux host counters only. Do not put account names, request data or process lists into samples.
function windowSummary(input: string, now: number, baseline: boolean, production: boolean, checkFreshness: boolean) {
  const rows = input.trim().split('\n');
  if (!input.trim() || rows.length > 2000 || !Number.isSafeInteger(now)) throw new CapacityError('invalid sample set');
  let prev: Sample | undefined;
  let first: Sample | undefined;
  let available = Infinity,
    free = Infinity,
    peakWait = 0,
    peakSteal = 0;
  const minimumMemory = 2 * GiB + (baseline ? 640 * MiB : 0);
  const diskReserve = baseline ? 10 * GiB : 0;
  const holds = new Set<string>();
  let busy = 0,
    peakBusy = 0;
  for (const [index, line] of rows.entries()) {
    const s = parseSample(line, now, production);
    if (production && s.swap > 0) holds.add('swap');
    first ??= s;
    if (production && clockDrift(first, s)) throw new CapacityError('discontinuous clock');
    if (prev) {
      const { ticks, wait, steal, idle } = counterDelta(prev, s, production);
      const issue = cadence(first, prev, s, index);
      // A missing sample already accounts for the shift in subsequent timestamps.
      if (issue && !(issue === 'off-cadence' && holds.has('sample-gap'))) holds.add(issue);
      if (ticks < 1000) holds.add('insufficient-sample');
      if (issue === 'sample-gap' || issue === 'insufficient-sample' || ticks < 1000) {
        busy = 0;
      } else {
        peakWait = Math.max(peakWait, wait);
        peakSteal = Math.max(peakSteal, steal);
        if (production) {
          peakBusy = Math.max(peakBusy, 100 * (1 - idle));
          busy = idle < 0.3 ? busy + (s.uptime - prev.uptime) : 0;
          if (busy >= 900000) holds.add('sustained-cpu');
          if (baseline && idle * s.cores < 2) holds.add('cpu-reserve');
        }
      }
    }
    available = Math.min(available, s.available);
    free = Math.min(free, s.free);
    const memory = production ? s.total / 4 + (baseline ? 2 * GiB : 0) : minimumMemory;
    const disk = production ? s.volume / 4 + (baseline ? 20 * GiB : 0) : s.volume / 5 + diskReserve;
    if (s.available < memory) holds.add('memory');
    if (s.free < disk) holds.add('disk');
    prev = s;
  }
  if (!prev || first === undefined) throw new CapacityError('missing counters');
  const elapsed = production ? Math.min(prev.at - first.at, prev.uptime - first.uptime) : prev.at - first.at;
  if (elapsed < duration) holds.add('short-window');
  if (production && checkFreshness && now - prev.at > interval + tolerance) holds.add('stale-window');
  return {
    ...(production ? { peakBusy, cores: prev.cores } : {}),
    samples: rows.length,
    remainingMs: Math.max(0, duration - elapsed),
    first: first.at,
    last: prev.at,
    total: prev.total,
    volume: prev.volume,
    available,
    free,
    peakWait,
    peakSteal,
    holds: [...holds],
  };
}

export function summarizeWindow(input: string, now: number, baseline: boolean, production = false) {
  return windowSummary(input, now, baseline, production, true);
}

export function compareCapacity(before: string, during: string, now: number, production = false) {
  // A paired baseline is judged at the start of the trial, not at the end of both windows.
  const baseline = windowSummary(before, now, true, production, false);
  const shared = summarizeWindow(during, now, false, production);
  if (
    baseline.last >= shared.first ||
    baseline.total !== shared.total ||
    baseline.volume !== shared.volume ||
    baseline.cores !== shared.cores
  )
    throw new CapacityError('windows must be sequential on the same machine');
  if (production && shared.first - baseline.last > 24 * 3_600_000) baseline.holds.push('baseline-gap');
  return {
    baseline,
    shared,
    headroom: baseline.holds.length || shared.holds.length ? 'held' : 'awaiting operator review',
    approval: 'held',
    unverified: [
      'host identity',
      'neighbor latency and errors',
      'restart and pressure history',
      'disk quota',
      'publication lag',
      'restore',
    ],
  };
}
