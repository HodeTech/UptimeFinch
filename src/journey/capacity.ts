import { parseStrictJson } from '../lib/strict-json.ts';

const interval = 300_000;
const duration = 72 * 3_600_000;
const MiB = 1024 ** 2;
const GiB = 1024 * MiB;
const fields = ['at', 'uptime', 'available', 'total', 'free', 'volume', 'cpu', 'wait', 'steal'] as const;
type Sample = Record<(typeof fields)[number], number>;

function valid(s: Sample, now: number) {
  return (
    s &&
    Object.keys(s).length === fields.length &&
    fields.every((k) => Object.hasOwn(s, k) && Number.isSafeInteger(s[k]) && s[k] >= 0) &&
    s.at > 0 &&
    s.at <= now &&
    s.total > 0 &&
    s.volume > 0 &&
    s.cpu > 0 &&
    s.uptime > 0 &&
    s.available <= s.total &&
    s.free <= s.volume &&
    s.wait + s.steal <= s.cpu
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

function parseSample(line: string, now: number) {
  const sample = parseStrictJson(line, 1024, 2) as Sample;
  if (!valid(sample, now)) throw new Error('invalid counter');
  return sample;
}

// Linux host counters only. Do not put account names, request data or process lists into samples.
function sampleRates(prev:Sample,s:Sample,holds:Set<string>){
  const {gap,ticks}=counterDelta(prev,s);
  if(gap>interval+60_000) holds.add('sample-gap');
  if(gap<interval-60_000 || ticks<1000){
    holds.add('insufficient-sample');
    return {wait:0,steal:0};
  }
  return {wait:(100*(s.wait-prev.wait))/ticks,steal:(100*(s.steal-prev.steal))/ticks};
}
export function summarizeWindow(input: string, now: number, baseline: boolean) {
  const rows = input.trim().split('\n');
  if (!input.trim() || rows.length > 2000 || !Number.isSafeInteger(now)) throw new Error('invalid sample set');
  let prev: Sample | undefined;
  let first: number | undefined;
  let available = Infinity,
    free = Infinity,
    peakWait = 0,
    peakSteal = 0;
  const minimumMemory = 2 * GiB + (baseline ? 640 * MiB : 0);
  const diskReserve = baseline ? 10 * GiB : 0;
  const holds = new Set<string>();
  for (const line of rows) {
    const s = parseSample(line, now);
    first ??= s.at;
    if (prev) {
      const rates=sampleRates(prev,s,holds);
      peakWait=Math.max(peakWait,rates.wait);
      peakSteal=Math.max(peakSteal,rates.steal);
    }
    available = Math.min(available, s.available);
    free = Math.min(free, s.free);
    if (s.available < minimumMemory) holds.add('memory');
    if (s.free - diskReserve < s.volume / 5) holds.add('disk');
    prev = s;
  }
  if (!prev || first === undefined) throw new Error('missing counters');
  if (prev.at - first < duration) holds.add('short-window');
  return {
    samples: rows.length,
    first,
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

export function compareCapacity(before: string, during: string, now: number) {
  const baseline = summarizeWindow(before, now, true);
  const shared = summarizeWindow(during, now, false);
  if (baseline.last >= shared.first || baseline.total !== shared.total || baseline.volume !== shared.volume)
    throw new Error('windows must be sequential on the same machine');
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
