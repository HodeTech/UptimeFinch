import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { collectWindow, compareCapacity, duration, interval, summarizeWindow } from '../src/journey/capacity.ts';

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

function sharedWindow(gap: number, intervals: number, weakInterval = -1, spikeMs = 0) {
  return Array.from({ length: intervals + 1 }, (_, index) => {
    const ticks = index * 1000 - (weakInterval >= 0 && index >= weakInterval ? 500 : 0);
    // Average 80% busy for the spike and 30% afterward, including mixed intervals.
    const busyTicks = weakInterval >= 0 ? ticks : (1000 * Math.min(index * gap, spikeMs)) / gap;
    return JSON.stringify({
      at: now - (intervals - index) * gap,
      uptime: 1000000 + gap * index,
      available: 4 * GiB,
      total: 8 * GiB,
      free: 40 * GiB,
      volume: 80 * GiB,
      cores: 4,
      swap: 0,
      cpu: 10000 + ticks,
      idle: 1000 + (7 * ticks) / 10 - busyTicks / 2,
      wait: 0,
      steal: 0,
    });
  }).join('\n');
}

test('a 72-hour duration cannot substitute for the five-minute sampling schedule', () => {
  const spike = 15 * 60000;
  const nominal = summarizeWindow(sharedWindow(interval, 864, -1, spike), now, false, true);
  assert.deepEqual(nominal.holds, ['sustained-cpu']);
  for (const gap of [240000, 360000]) {
    const report = summarizeWindow(sharedWindow(gap, duration / gap, -1, spike), now, false, true);
    assert.equal(report.remainingMs, 0);
    assert.deepEqual(report.holds, ['off-cadence']);
  }
  const valid = sharedWindow(300000, 864).split('\n');
  const second = JSON.parse(valid[1]!);
  valid[1] = JSON.stringify({ ...second, at: second.at + 60000, uptime: second.uptime + 60000 });
  assert.deepEqual(summarizeWindow(valid.join('\n'), now, false, true).holds, []);
});

test('insufficient counters break the consecutive busy period', () => {
  const data = sharedWindow(300000, 4, 2);
  assert.deepEqual(summarizeWindow(data, now, false, true).holds, ['insufficient-sample', 'short-window']);
  const later = sharedWindow(300000, 5, 2);
  assert.ok(summarizeWindow(later, now, false, true).holds.includes('sustained-cpu'));
});

test('collector corrects scheduling delay and waits for both clocks to reach 72 hours', async () => {
  for (const skew of [0, -1]) {
    let elapsed = 0;
    const timestamps: number[] = [];
    await collectWindow(
      () => ({ at: now + elapsed, uptime: 1000000 + elapsed + (elapsed > 0 ? skew : 0) }),
      async (ms) => {
        elapsed += ms + (elapsed + ms === duration ? 0 : 250);
      },
      (row) => timestamps.push(row.at)
    );
    assert.equal(timestamps.length, skew === 0 ? 865 : 866);
    assert.equal(timestamps[0], now);
    assert.equal(timestamps[1], now + interval + 250);
    assert.equal(timestamps[2], now + 2 * interval + 250);
    assert.equal(timestamps[864], now + duration);
  }
});

test('collector stops before emitting a broken interval or a discontinuous clock', async () => {
  for (const [gap, skew, reason] of [
    [interval + 60001, 0, /sample-gap/],
    [interval - 60001, 0, /insufficient-sample/],
    [interval, 5001, /discontinuous clock/],
    [interval, 3000, /discontinuous clock/],
    [interval + 60000, 0, /off-cadence/],
  ] as const) {
    let i = 0;
    const rows: number[] = [];
    await assert.rejects(
      collectWindow(
        () => ({ at: now + i * gap, uptime: 1000000 + i * (gap + skew) }),
        async () => {
          i++;
        },
        (row) => rows.push(row.at)
      ),
      reason
    );
    assert.equal(rows.length, i);
    assert.ok(i === 1 || i === 2);
  }
});

test('capacity CLI reports the clock failure without exposing paths or raw measurements', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'uf-synthetic-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'window.jsonl');
  const command = () =>
    spawnSync(process.execPath, ['--import', 'tsx', 'scripts/staging-capacity.ts', '--shared-cx33', 'baseline', file], {
      encoding: 'utf8',
    });
  const missing = command();
  assert.equal(missing.status, 1);
  assert.ok(!missing.stderr.includes(dir));
  const rows = sharedWindow(interval, 1).split('\n').map((line, i) =>
    JSON.stringify({ ...JSON.parse(line), at: 1000000 + i * interval })
  );
  const last = JSON.parse(rows[1]!);
  rows[1] = JSON.stringify({ ...last, uptime: last.uptime - 5001 });
  writeFileSync(file, rows.join('\n'));
  const invalid = command();
  assert.equal(invalid.status, 1);
  assert.match(invalid.stderr, /discontinuous clock.*Approval held/);
  assert.equal(invalid.stdout, '');
  assert.ok(!invalid.stderr.includes(file) && !invalid.stderr.includes('uptime'));
});
