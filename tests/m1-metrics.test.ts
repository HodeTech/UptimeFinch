import test from 'node:test';
import assert from 'node:assert/strict';
import {
  aggregateMinutes,
  compareObjectiveBounds,
  computePeriodMetrics,
  equivalentDowntimeDescription,
  formatPercentOf,
  formatRatioHalfUp,
  intervalGapMinutes,
  intervalMinutes,
  intervalOverlapMs,
  parsePercentFraction,
  unionIntervals,
} from '../src/domain/m1/index.ts';

const FULL_GATEWAY_MONTH = { fullMonthElapsed: true, gatewayScope: true };

test('percent rendering uses half-up rounding to three decimals from exact rationals', () => {
  assert.equal(formatPercentOf(1, 3), '33.333%');
  assert.equal(formatPercentOf(2, 3), '66.667%');
  assert.equal(formatPercentOf(1, 8), '12.500%');
  assert.equal(formatPercentOf(1, 2000), '0.050%');
  // Exactly 0.0005 of a percent rounds half up at the third decimal.
  assert.equal(formatPercentOf(1, 200000), '0.001%');
  assert.equal(formatPercentOf(0, 10), '0.000%');
  assert.equal(formatPercentOf(10, 10), '100.000%');
  assert.equal(formatRatioHalfUp(1, 3), '0.333');
  assert.equal(formatRatioHalfUp(2, 3), '0.667');
  assert.equal(formatRatioHalfUp(1, 1, 0), '1');
  assert.throws(() => formatPercentOf(1, 0), RangeError);
  assert.throws(() => formatPercentOf(-1, 2), RangeError);
  assert.throws(() => formatRatioHalfUp(1, 0), RangeError);
});

test('November gateway month arithmetic matches the worked examples', () => {
  const E = 43_200;
  const gateway = computePeriodMetrics({ D: 10, G: 0, H: E - 10, U: 0 });
  assert.equal(gateway.coverageDisplay, '100.000%');
  assert.equal(gateway.observedAvailabilityDisplay, '99.977%');
  assert.equal(gateway.lowerBoundDisplay, '99.977%');
  assert.equal(gateway.upperBoundDisplay, '99.977%');
  assert.equal(compareObjectiveBounds(gateway, FULL_GATEWAY_MONTH), 'pass');

  const familyA = computePeriodMetrics({ D: 50, G: 0, H: E - 50, U: 0 });
  assert.equal(familyA.observedAvailabilityDisplay, '99.884%');

  const familyB = computePeriodMetrics({ D: 10, G: 0, H: E - 10, U: 0 });
  assert.equal(familyB.observedAvailabilityDisplay, '99.977%');

  const overlap = computePeriodMetrics({ D: 45, G: 0, H: E - 45, U: 0 });
  assert.equal(overlap.observedAvailabilityDisplay, '99.896%');
});

test('incomplete month exposes coverage, availability and conservative bounds', () => {
  const metrics = computePeriodMetrics({ D: 10, G: 0, H: 43_140, U: 50 });
  assert.equal(metrics.E, 43_200);
  assert.equal(metrics.K, 43_150);
  assert.equal(metrics.coverageDisplay, '99.884%');
  assert.equal(metrics.observedAvailabilityDisplay, '99.977%');
  assert.equal(metrics.lowerBoundDisplay, '99.861%');
  assert.equal(metrics.upperBoundDisplay, '99.977%');
  assert.equal(compareObjectiveBounds(metrics, FULL_GATEWAY_MONTH), 'indeterminate');
});

test('empty and fully unknown periods never invent availability', () => {
  const empty = computePeriodMetrics({ D: 0, G: 0, H: 0, U: 0 });
  assert.equal(empty.outsideObservationPeriod, true);
  assert.equal(empty.coverageDisplay, 'Outside observation period');
  assert.equal(empty.observedAvailabilityDisplay, 'Outside observation period');
  assert.equal(compareObjectiveBounds(empty, FULL_GATEWAY_MONTH), 'indeterminate');

  const unknown = computePeriodMetrics({ D: 0, G: 0, H: 0, U: 5 });
  assert.equal(unknown.coverageDisplay, '0.000%');
  assert.equal(unknown.observedAvailabilityDisplay, 'Unknown');
  assert.equal(unknown.lowerBoundDisplay, '0.000%');
  assert.equal(unknown.upperBoundDisplay, '100.000%');

  const allUnknownDown = computePeriodMetrics({ D: 3, G: 0, H: 0, U: 2 });
  assert.equal(allUnknownDown.coverageDisplay, '60.000%');
  assert.equal(allUnknownDown.observedAvailabilityDisplay, '0.000%');
});

test('objective verdict uses exact bounds and detects 43 vs 44 minute proxy sensitivity', () => {
  assert.equal(
    compareObjectiveBounds(computePeriodMetrics({ D: 43, G: 0, H: 43_157, U: 0 }), FULL_GATEWAY_MONTH),
    'pass',
  );
  const miss = computePeriodMetrics({ D: 44, G: 0, H: 43_156, U: 0 });
  assert.equal(compareObjectiveBounds(miss, FULL_GATEWAY_MONTH), 'miss');
  assert.equal(miss.observedAvailabilityDisplay, '99.898%');

  const degraded = computePeriodMetrics({ D: 0, G: 43, H: 43_157, U: 0 });
  assert.equal(degraded.observedAvailabilityDisplay, '100.000%');
  assert.equal(degraded.lowerBoundDisplay, '100.000%');
  assert.equal(degraded.upperBoundDisplay, '100.000%');
  assert.equal(compareObjectiveBounds(degraded, FULL_GATEWAY_MONTH), 'pass');

  assert.deepEqual(parsePercentFraction('99.9'), { numerator: 999n, denominator: 10n });
  assert.deepEqual(parsePercentFraction('99.95'), { numerator: 9995n, denominator: 100n });
});

test('objective verdict is provisional for partial periods and never inherited by routes', () => {
  const oneHealthyMinute = computePeriodMetrics({ D: 0, G: 0, H: 1, U: 0 });
  assert.equal(
    compareObjectiveBounds(oneHealthyMinute, { fullMonthElapsed: false, gatewayScope: true }),
    'provisional',
  );
  assert.equal(
    compareObjectiveBounds(oneHealthyMinute, { fullMonthElapsed: true, gatewayScope: false }),
    'not-applicable',
  );
  assert.equal(
    compareObjectiveBounds(oneHealthyMinute, { fullMonthElapsed: true, gatewayScope: true }),
    'pass',
  );
});

test('minute aggregates reject duplicate or unaligned minutes', () => {
  assert.throws(
    () =>
      aggregateMinutes([
        { startAt: 0, state: 'down' },
        { startAt: 0, state: 'down' },
      ]),
    RangeError,
  );
  assert.throws(() => aggregateMinutes([{ startAt: 30_000, state: 'down' }]), RangeError);
  assert.throws(() => aggregateMinutes([{ startAt: Number.NaN, state: 'down' }]), RangeError);
});

test('interval unions count overlapping failure minutes once', () => {
  const T = Date.UTC(2026, 10, 1, 10, 0, 0);
  const M = 60_000;
  const gateway = { startAt: T, endAt: T + 10 * M };
  const supplier = { startAt: T + 5 * M, endAt: T + 45 * M };
  assert.deepEqual(unionIntervals([supplier, gateway]), [
    { startAt: T, endAt: T + 45 * M },
  ]);
  assert.equal(intervalMinutes([supplier, gateway]), 45);
  assert.equal(intervalMinutes([supplier, gateway, { startAt: T - 10 * M, endAt: T }]), 55);
  assert.equal(intervalOverlapMs(gateway, supplier), 5 * M);
  assert.equal(intervalOverlapMs(gateway, { startAt: T - M, endAt: T }), 0);
  const hour = { startAt: T, endAt: T + 60 * M };
  assert.equal(intervalGapMinutes([gateway, supplier], hour), 15);
  assert.throws(
    () => unionIntervals([{ startAt: T + M, endAt: T }]),
    RangeError,
  );
});

test('aggregateMinutes fills omitted expected minutes as unknown and rejects out-of-range rows', () => {
  const M = 60_000;
  const aggregate = aggregateMinutes(
    [
      { startAt: 0, state: 'operational' },
      { startAt: 2 * M, state: 'down' },
    ],
    { startAt: 0, endAt: 4 * M },
  );
  assert.deepEqual(aggregate.counts, { D: 1, G: 0, H: 1, U: 2 });
  assert.equal(aggregate.gapCount, 2);
  assert.equal(aggregate.metrics.E, 4);
  assert.equal(aggregate.metrics.K, 2);
  const allMissing = aggregateMinutes([], { startAt: 0, endAt: 2 * M });
  assert.deepEqual(allMissing.counts, { D: 0, G: 0, H: 0, U: 2 });
  assert.equal(allMissing.allGap, true);
  assert.equal(allMissing.metrics.coverageDisplay, '0.000%');
  assert.throws(() => aggregateMinutes([{ startAt: 4 * M, state: 'down' }], { startAt: 0, endAt: 4 * M }), RangeError);
});

test('minute aggregates annotate worst known severity and gap count', () => {
  const minutes = [
    { startAt: 0, state: 'operational' as const },
    { startAt: 60_000, state: 'unknown' as const },
  ];
  const aggregate = aggregateMinutes(minutes);
  assert.deepEqual(aggregate.counts, { D: 0, G: 0, H: 1, U: 1 });
  assert.equal(aggregate.worstKnown, 'operational');
  assert.equal(aggregate.gapCount, 1);
  assert.equal(aggregate.allGap, false);

  const gap = aggregateMinutes([{ startAt: 0, state: 'unknown' }]);
  assert.equal(gap.worstKnown, null);
  assert.equal(gap.allGap, true);
  const bad = aggregateMinutes([
    { startAt: 0, state: 'unknown' },
    { startAt: 60_000, state: 'degraded' },
    { startAt: 120_000, state: 'down' },
  ]);
  assert.equal(bad.worstKnown, 'down');
  assert.equal(bad.gapCount, 1);
});

test('equivalent downtime formatting clarifies fractional minutes and carries seconds', () => {
  assert.equal(equivalentDowntimeDescription(43.2, 60_000), '43 minutes 12 seconds');
  assert.equal(equivalentDowntimeDescription(1.9999, 60_000), '2 minutes 0 seconds');
  assert.equal(equivalentDowntimeDescription(1, 60_000), '1 minute 0 seconds');
  assert.equal(equivalentDowntimeDescription(0.0166666667, 60_000), '0 minutes 1 second');
});
