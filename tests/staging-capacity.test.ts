import assert from 'node:assert/strict';
import test from 'node:test';
import { compareCapacity, summarizeWindow } from '../src/journey/capacity.ts';

const GiB = 1024 ** 3;
const now = Date.UTC(2026, 11, 21);
const window = (daysAgo: number, override: Record<string, number> = {}) =>
  Array.from({ length: 865 }, (_, i) =>
    JSON.stringify({
      at: now - daysAgo * 86400000 + 300000 * i,
      uptime: 1000000 + 300000 * i,
      total: 8 * GiB,
      available: 3 * GiB,
      volume: 80 * GiB,
      free: 30 * GiB,
      cpu: 10000 + 1000 * i,
      wait: i * 10,
      steal: i * 5,
      ...override,
    })
  ).join('\n');
test('A4 separate baseline and shared capacity include reserved resources, pressure and incomplete measurements', () => {
  const baseline = window(7);
  const shared = window(3, { available: 2 * GiB, free: 16 * GiB });
  const report = compareCapacity(baseline, shared, now);
  assert.equal(report.headroom, 'awaiting operator review');
  assert.equal(report.approval, 'held');
  assert.equal(report.shared.peakSteal, 0.5);
  assert.equal(report.shared.peakWait, 1);
  assert.deepEqual(summarizeWindow(shared, now, true).holds, ['memory', 'disk']);
  const reserved = 2 * GiB + 640 * 1024 ** 2;
  assert.deepEqual(summarizeWindow(window(7, { available: reserved, free: 26 * GiB }), now, true).holds, []);
  assert.deepEqual(summarizeWindow(window(7, { available: reserved - 1, free: 26 * GiB - 1 }), now, true).holds, [
    'memory',
    'disk',
  ]);
  const sparse = shared
    .split('\n')
    .slice(0, 500)
    .filter((_, i) => i !== 100)
    .join('\n');
  assert.deepEqual(compareCapacity(baseline, sparse, now).shared.holds, ['sample-gap', 'short-window']);
  const first = JSON.parse(shared.split('\n')[0]!);
  const tiny = { ...first, at: first.at + 1, uptime: first.uptime + 1, cpu: first.cpu + 1, wait: first.wait + 1 };
  const partial = summarizeWindow([first, tiny].map((s) => JSON.stringify(s)).join('\n'), now, false);
  assert.ok(partial.holds.includes('insufficient-sample'));
  assert.equal(partial.peakWait, 0);
  assert.throws(() => compareCapacity(shared, baseline, now));
  assert.throws(() => summarizeWindow(window(2), now, false));
  assert.throws(() => summarizeWindow(window(3, { wait: 99999999 }), now, false));
  assert.throws(() => summarizeWindow(window(3, { uptime: 1 }), now, false));
  assert.throws(() => summarizeWindow(shared.replace('{', '{"at":2,'), now, false));
});

test('Shared production reserves two cores and 2/20 GiB in addition to a quarter of both resources', () => {
  const data = (days: number, idle = 500, patch: Record<string, number> = {}) =>
    window(days, { available: 4 * GiB, free: 40 * GiB, ...patch })
      .split('\n')
      .map((line, i) => JSON.stringify({ ...JSON.parse(line), cores: 4, idle: idle * i, swap: 0 }))
      .join('\n');
  const before = data(6 + 1 / 288);
  const during = data(3, 400, { available: 2 * GiB, free: 20 * GiB });
  const skew = (perSample: number) =>
    during
      .split('\n')
      .map((line, i) => {
        const row = JSON.parse(line);
        return JSON.stringify({ ...row, uptime: row.uptime - perSample * i });
      })
      .join('\n');
  assert.throws(() => summarizeWindow(skew(100), now, false, true), /clock/);
  assert.equal(summarizeWindow(skew(1), now, false, true).remainingMs, 864);
  assert.deepEqual(summarizeWindow(skew(1), now, false, true).holds, ['short-window']);
  const partial = summarizeWindow(before.split('\n')[0]!, now, true, true);
  assert.equal(partial.remainingMs, 72 * 3600000);
  assert.deepEqual(partial.holds, ['short-window', 'stale-window']);
  assert.deepEqual(summarizeWindow(during, now + 360000, false, true).holds, []);
  assert.deepEqual(summarizeWindow(during, now + 360001, false, true).holds, ['stale-window']);
  assert.equal(compareCapacity(before, during, now, true).headroom, 'awaiting operator review');
  assert.throws(() => compareCapacity(window(7), during, now, true));
  const tight = data(3, 499, { available: 4 * GiB - 1, free: 40 * GiB - 1 });
  assert.deepEqual(new Set(summarizeWindow(tight, now, true, true).holds), new Set(['cpu-reserve', 'memory', 'disk']));
  const spike = during
    .split('\n')
    .map((line, i) => {
      const row = JSON.parse(line);
      return JSON.stringify({
        ...row,
        at: row.at - (i > 0 && i <= 3 ? 1000 : 0),
        idle: row.idle - Math.min(3, i) * 150,
      });
    })
    .join('\n');
  assert.ok(summarizeWindow(spike, now, false, true).holds.includes('sustained-cpu'));
  assert.ok(summarizeWindow(data(3, 290), now, false, true).holds.includes('sustained-cpu'));
  assert.ok(summarizeWindow(during.replace('"swap":0', '"swap":1'), now, false, true).holds.includes('swap'));
  assert.equal(compareCapacity(before, during, now + 360001, true).headroom, 'held');
  assert.equal(compareCapacity(data(8), during, now, true).headroom, 'held');
});
