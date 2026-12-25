import { readFileSync, statfsSync, statSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { compareCapacity, duration, interval, summarizeWindow } from '../src/journey/capacity.ts';

function readWindow(path: string) {
  const file = statSync(path);
  if (!file.isFile() || file.size > 2 * 1024 * 1024) throw new Error('Expected a regular sample file up to 2 MiB');
  return readFileSync(path, 'utf8');
}
function sample(path: string) {
  if (process.platform !== 'linux') throw new Error('Linux is required for sampling');
  const memory = readFileSync('/proc/meminfo', 'utf8');
  const bytes = (field: string) => Number(new RegExp(String.raw`^${field}:\s+(\d+) kB`, 'mu').exec(memory)?.[1]) * 1024;
  const disk = statfsSync(path);
  const uptime = Math.floor(Number(readFileSync('/proc/uptime', 'utf8').split(' ')[0]) * 1000);
  const stats = readFileSync('/proc/stat', 'utf8');
  const times = stats.split('\n')[0]!.trim().split(/\s+/u).slice(1, 9).map(Number);
  const row = {
    at: Date.now(),
    uptime,
    available: bytes('MemAvailable'),
    total: bytes('MemTotal'),
    free: disk.bavail * disk.bsize,
    volume: disk.blocks * disk.bsize,
    ...(production
      ? {
          cores: stats.match(/^cpu\d+\s/gmu)?.length ?? 0,
          idle: times[3],
          swap: bytes('SwapTotal') - bytes('SwapFree'),
        }
      : {}),
    cpu: times.reduce((a, b) => a + b, 0),
    wait: times[4],
    steal: times[7],
  };
  if (!Object.values(row).every(Number.isSafeInteger)) throw new Error('Invalid system counters');
  return row;
}

// Stream aggregate rows to the operator. Never install a timer or write on the host.
async function collect(path: string) {
  const first = sample(path);
  console.log(JSON.stringify(first));
  let previous = first;
  while (Math.min(previous.at - first.at, previous.uptime - first.uptime) < duration) {
    await sleep(interval);
    const next = sample(path);
    const gap = next.at - previous.at;
    if (
      gap < interval - 60_000 ||
      gap > interval + 60_000 ||
      Math.abs(next.uptime - previous.uptime - gap) > 5000 ||
      Math.abs(next.at - first.at - (next.uptime - first.uptime)) > 5000
    )
      throw new Error('Sampling interrupted');
    console.log(JSON.stringify(next));
    previous = next;
  }
}

const production = process.argv[2] === '--shared-cx33';
const [action, first, second, ...extra] = process.argv.slice(production ? 3 : 2);
try {
  if (extra.length || !first) throw new Error('Unexpected capacity arguments');
  if (action === 'sample' && second === undefined) console.log(JSON.stringify(sample(first)));
  else if (production && action === 'collect' && second === undefined) await collect(first);
  else if (action === 'baseline' && second === undefined) {
    const baseline = summarizeWindow(readWindow(first), Date.now(), true, production);
    console.log(JSON.stringify({ baseline, approval: 'held' }, null, 2));
    if (baseline.holds.length) process.exitCode = 2;
  } else if (action === 'compare' && second) {
    const report = compareCapacity(readWindow(first), readWindow(second), Date.now(), production);
    console.log(JSON.stringify(report, null, 2));
    if (report.headroom === 'held') process.exitCode = 2;
  } else throw new Error('Unknown capacity operation');
} catch {
  console.error(
    'Invalid capacity input. Use optional --shared-cx33 then sample MOUNT on Linux, --shared-cx33 collect MOUNT for 72 hours, baseline FILE or compare BASELINE CANDIDATE. Approval held.'
  );
  process.exitCode = 1;
}
