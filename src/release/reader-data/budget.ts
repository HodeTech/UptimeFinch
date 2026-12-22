import { createHash, randomBytes } from 'node:crypto';

// Keep active debt even under a flood of new network keys. Saturation uses a
// bounded set of shared lanes. Collisions can only tighten an individual limit.
export function readBudget(capacity = 8000, lanes = 2048) {
  const windows = new Map<string, number[]>();
  const overflow = new Map<number, number[]>();
  const salt = randomBytes(16);
  const lane = (key: string) => createHash('sha256').update(salt).update(key).digest().readUInt32BE(0) % lanes;
  return (host: string, network: string, now: number) => {
    const key = host + '/' + network;
    const prior = windows.get(key);
    if (prior) {
      windows.delete(key);
      windows.set(key, prior);
      return admit(prior, now);
    }
    if (windows.size >= capacity) {
      const [old, hits] = windows.entries().next().value!;
      if (hits.at(-1)! <= now - 60000) windows.delete(old);
    }
    if (overflow.size || windows.size >= capacity) {
      const slot = lane(key);
      const shared = overflow.get(slot) ?? [];
      if (windows.size >= capacity || (shared.at(-1) ?? -Infinity) > now - 60000) {
        overflow.set(slot, shared);
        return admit(shared, now);
      }
      overflow.delete(slot);
    }
    windows.set(key, [now]);
    return 0;
  };
}

function admit(dates: number[], now: number) {
  while (dates.length && dates[0]! <= now - 60000) dates.shift();
  const minute = dates.length >= 120 ? dates[0]! + 60000 : 0;
  const burst = dates.length >= 30 ? dates.at(-30)! + 10000 : 0;
  const wait = Math.max(minute, burst) - now;
  if (wait > 0) return Math.ceil(wait / 1000);
  dates.push(now);
  return 0;
}
