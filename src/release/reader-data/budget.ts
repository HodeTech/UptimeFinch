// A single sliding window per admitted host and client network covers both
// JSON routes. Bound cardinality without evicting an active client's debt.
export function readBudget(capacity = 8000) {
  const windows = new Map<string, number[]>();
  return (host: string, network: string, now: number) => {
    const key = host + '/' + network;
    const dates = windows.get(key) ?? [];
    while (dates.length && dates[0]! <= now - 60000) dates.shift();
    const minute = dates.length >= 120 ? dates[0]! + 60000 : 0;
    const burst = dates.length >= 30 ? dates.at(-30)! + 10000 : 0;
    const wait = Math.max(minute, burst) - now;
    if (wait > 0) return Math.ceil(wait / 1000);
    windows.delete(key);
    if (windows.size >= capacity) {
      const [old, hits] = windows.entries().next().value!;
      if (hits.at(-1)! > now - 60000) return 60;
      windows.delete(old);
    }
    dates.push(now);
    windows.set(key, dates);
    return 0;
  };
}
