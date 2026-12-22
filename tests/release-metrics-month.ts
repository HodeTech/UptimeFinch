import test from 'node:test';
import assert from 'node:assert/strict';
import { day, minute } from '../src/release/core.ts';
import { compareObjectiveBounds } from '../src/domain/m1/index.ts';
import { cleanHistory, evaluateOne, monthHistory } from '../src/release/monitoring/evaluate.ts';
import { cleanIntake } from '../src/release/monitoring/intake-events.ts';
import { arrangement, gateway, traffic, vote, bucket, load } from './release-evaluate-fixture.ts';

// Full 30-day SQLite replay, run separately with
// node --disable-warning=ExperimentalWarning --import tsx --test tests/release-metrics-month.ts
test('November 2026 · 43,200 finalized minutes, overlapping and disjoint losses, coverage and a late arrival', async (t) => {
  const start = Date.UTC(2026, 10, 1);
  const { store, register, keys, page, binding, advance } = await arrangement(
    t,
    ['Entry', 'Disjoint', 'Overlap', 'Gap'],
    start
  );
  const end = start + 30 * day;
  store.db.run('UPDATE platforms SET until=?', [end + 2 * day]);
  const entry = register(gateway);
  const routes = ['apart', 'overlap', 'gap'].map((name, i) =>
    register(traffic(name), { key: keys[i + 1], dependsOn: [entry.key] })
  );
  const [apart, overlap, gap] = routes as [typeof entry, typeof entry, typeof entry];
  // Derive expectations independently from half-open integer interval unions.
  const expected = new Map([entry, ...routes].map((r) => [r.key, { down: new Set<number>(), gaps: 0 }]));
  const slide = (now: number) => advance(now - store.now);
  for (let index = 0; index < 43200; index += 8) {
    const batch = [];
    for (let n = index; n < index + 8; n++) {
      const slot = start + n * minute;
      const failed = n >= 600 && n < 610;
      const result = failed ? 'timeout' : 'pass';
      batch.push(vote(entry, slot, 'a', result), vote(entry, slot, 'b', result));
      if (failed) for (const x of expected.values()) x.down.add(n);
      for (const r of [apart, overlap]) {
        const begins = r === apart ? 660 : 605;
        const outage = n >= begins && n < begins + 40;
        if (outage) expected.get(r.key)!.down.add(n);
        batch.push(bucket(r, slot, outage ? 0 : 20, outage ? 20 : 0));
      }
      if (n < 720 || n > 770) batch.push(bucket(gap, slot, 20));
      else if (n > 720) expected.get(gap.key)!.gaps++;
    }
    slide(start + (index + 9) * minute + 1);
    load(store, batch.toReversed());
    assert.equal(evaluateOne(store), 'observed');
    if (index === 2160) {
      load(store, [bucket(gap, start + 720 * minute, 20, 0, day)]);
      assert.equal(evaluateOne(store), 'revised');
    }
    if (index % 64 === 0) {
      cleanHistory(store);
      cleanIntake(store);
    }
  }
  slide(end + day);
  const display = ['99.977%', '99.884%', '99.896%', '99.977%'];
  for (const [i, r] of [entry, ...routes].entries()) {
    const stats = monthHistory(store, page, binding, r.key, start);
    const oracle = expected.get(r.key)!;
    assert.deepEqual(
      [stats.E, stats.D, stats.U, stats.observedAvailabilityDisplay, stats.provisional, stats.partial],
      [43200, oracle.down.size, oracle.gaps, display[i], false, false]
    );
  }
  const original = monthHistory(store, page, binding, gap.key, start, 'observed');
  const revised = monthHistory(store, page, binding, gap.key, start);
  assert.equal(original.U, 51);
  assert.deepEqual(
    [revised.coverageDisplay, revised.lowerBoundDisplay, revised.upperBoundDisplay],
    ['99.884%', '99.861%', '99.977%']
  );
  assert.equal(compareObjectiveBounds(revised, { fullMonthElapsed: true, gatewayScope: true }), 'indeterminate');
  assert.equal(store.db.get('SELECT 1 FROM publication_event'), undefined);
});
