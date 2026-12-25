import { parseStrictJson } from '../lib/strict-json.ts';

export const interval = 300_000;
export const duration = 72 * 3_600_000;
const MiB = 1024 ** 2;
const GiB = 1024 * MiB;
const fields = ['at', 'uptime', 'available', 'total', 'free', 'volume', 'cpu', 'wait', 'steal'] as const;
const sharedFields = [...fields, 'idle', 'cores', 'swap'] as const;
type Sample = Record<(typeof sharedFields)[number], number>;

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

function counterDelta(prev: Sample, s: Sample) {
  const gap = s.at - prev.at;
  const ticks = s.cpu - prev.cpu;
  if (
    gap <= 0 ||
    ticks <= 0 ||
    s.uptime <= prev.uptime ||
    s.wait < prev.wait ||
    s.steal < prev.steal ||
    s.wait - prev.wait + s.steal - prev.steal > ticks ||
    prev.volume !== s.volume ||
    prev.total !== s.total ||
    Math.abs(s.uptime - prev.uptime - gap) > 5000
  )
    throw new Error('discontinuous counters');
  return { gap, ticks };
}

function parseSample(line: string, now: number, production: boolean) {
  const sample = parseStrictJson(line, 1024, 2) as Sample;
  if (!valid(sample, now, production)) throw new Error('invalid counter');
  return sample;
}

// Linux host counters only. Do not put account names, request data or process lists into samples.
function sampleRates(prev: Sample, s: Sample, holds: Set<string>) {
  const { gap, ticks } = counterDelta(prev, s);
  if (gap > interval + 60_000) holds.add('sample-gap');
  if (gap < interval - 60_000 || ticks < 1000) {
    holds.add('insufficient-sample');
    return { wait: 0, steal: 0 };
  }
  return { wait: (100 * (s.wait - prev.wait)) / ticks, steal: (100 * (s.steal - prev.steal)) / ticks };
}
function windowSummary(input: string, now: number, baseline: boolean, production: boolean, checkFreshness: boolean) {
  const rows = input.trim().split('\n');
  if (!input.trim() || rows.length > 2000 || !Number.isSafeInteger(now)) throw new Error('invalid sample set');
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
  for (const line of rows) {
    const s = parseSample(line, now, production);
    if (production && s.swap > 0) holds.add('swap');
    first ??= s;
    if (production && Math.abs(s.at - first.at - (s.uptime - first.uptime)) > 5000)
      throw new Error('discontinuous clock');
    if (prev) {
      const rates = sampleRates(prev, s, holds);
      peakWait = Math.max(peakWait, rates.wait);
      peakSteal = Math.max(peakSteal, rates.steal);
      if (production) {
        const idle = (s.idle - prev.idle) / (s.cpu - prev.cpu);
        if (s.cores !== prev.cores || idle < 0 || idle + (rates.wait + rates.steal) / 100 > 1.0000001)
          throw new Error('invalid cpu counters');
        peakBusy = Math.max(peakBusy, 100 * (1 - idle));
        busy = idle < 0.3 ? busy + (s.uptime - prev.uptime) : 0;
        if (busy >= 900000) holds.add('sustained-cpu');
        if (baseline && idle * s.cores < 2) holds.add('cpu-reserve');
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
  if (!prev || first === undefined) throw new Error('missing counters');
  const elapsed = production ? Math.min(prev.at - first.at, prev.uptime - first.uptime) : prev.at - first.at;
  if (elapsed < duration) holds.add('short-window');
  if (production && checkFreshness && now - prev.at > interval + 60_000) holds.add('stale-window');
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
    throw new Error('windows must be sequential on the same machine');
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
