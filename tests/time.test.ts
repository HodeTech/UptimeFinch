import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatUtc,
  formatZonedDateTime,
  isFullMonthElapsed,
  isMinuteAligned,
  isMonthRevisionSealed,
  isValidTimeZone,
  minuteEndOf,
  minuteStartOf,
  monthRevisionSealedAt,
  parseUtc,
  timeZoneOffsetMinutes,
  TimeFormatError,
  utcMonthBounds,
} from '../src/domain/time.ts';

test('strict RFC 3339 UTC parsing accepts valid whole-second instants including years 0000-0099', () => {
  assert.equal(parseUtc('2026-12-01T10:00:00Z'), Date.UTC(2026, 11, 1, 10, 0, 0));
  assert.equal(parseUtc('2028-02-29T23:59:59Z'), Date.UTC(2028, 1, 29, 23, 59, 59));
  assert.equal(formatUtc(Date.UTC(2026, 11, 1, 10, 3, 0)), '2026-12-01T10:03:00Z');
  const year50 = parseUtc('0050-01-01T00:00:00Z');
  assert.equal(formatUtc(year50), '0050-01-01T00:00:00Z');
  assert.equal(formatUtc(parseUtc('0000-01-01T00:00:00Z')), '0000-01-01T00:00:00Z');
  const year10000 = new Date(0);
  year10000.setUTCFullYear(10000, 0, 1);
  assert.throws(() => formatUtc(year10000.getTime()), TimeFormatError);
});

test('strict parser rejects offsets, fractional seconds, invalid dates and out-of-range fields', () => {
  const invalid = [
    '2026-12-01T10:00:00+00:00',
    '2026-12-01T10:00:00.000Z',
    '2026-12-01 10:00:00Z',
    '2026-02-30T10:00:00Z',
    '2026-13-01T10:00:00Z',
    '2026-12-01T24:00:00Z',
    '2026-12-01T10:60:00Z',
    '2026-12-01T10:00:60Z',
    '2026-12-01T10:00:00',
  ];
  for (const value of invalid) {
    assert.throws(() => parseUtc(value), TimeFormatError, value);
  }
  assert.throws(() => formatUtc(1_500), TimeFormatError);
  assert.throws(() => minuteEndOf(1_500), TimeFormatError);
});

test('minute arithmetic aligns to epoch minutes', () => {
  const instant = Date.UTC(2026, 11, 1, 10, 3, 42, 500);
  assert.equal(minuteStartOf(instant), Date.UTC(2026, 11, 1, 10, 3, 0));
  assert.equal(minuteEndOf(Date.UTC(2026, 11, 1, 10, 3, 0)), Date.UTC(2026, 11, 1, 10, 4, 0));
  assert.equal(isMinuteAligned(Date.UTC(2026, 11, 1, 10, 3, 0)), true);
  assert.equal(isMinuteAligned(instant), false);
});

test('zoned display uses explicit offsets and crosses daylight transitions', () => {
  assert.equal(isValidTimeZone('Europe/Berlin'), true);
  assert.equal(isValidTimeZone('Not/AZone'), false);
  assert.equal(isValidTimeZone('+01:00'), false);
  assert.equal(timeZoneOffsetMinutes(parseUtc('0050-01-01T00:00:00Z'), 'UTC'), 0);
  assert.equal(timeZoneOffsetMinutes(parseUtc('0000-01-01T00:00:00Z'), 'UTC'), 0);
  const winter = parseUtc('2026-03-29T00:30:00Z');
  const afterSpring = parseUtc('2026-03-29T01:30:00Z');
  assert.equal(timeZoneOffsetMinutes(winter, 'Europe/Berlin'), 60);
  assert.equal(timeZoneOffsetMinutes(afterSpring, 'Europe/Berlin'), 120);
  assert.equal(
    formatZonedDateTime(winter, 'Europe/Berlin', { seconds: true }),
    '29 Mar 2026, 01:30:00 (UTC+01:00)',
  );
  assert.equal(
    formatZonedDateTime(afterSpring, 'Europe/Berlin', { seconds: true }),
    '29 Mar 2026, 03:30:00 (UTC+02:00)',
  );
  assert.equal(formatZonedDateTime(winter, 'UTC'), '29 Mar 2026, 00:30 UTC');
  assert.equal(
    formatZonedDateTime(parseUtc('2026-11-01T05:30:00Z'), 'America/New_York'),
    '1 Nov 2026, 01:30 (UTC-04:00)',
  );
  assert.equal(
    formatZonedDateTime(parseUtc('2026-11-01T06:30:00Z'), 'America/New_York'),
    '1 Nov 2026, 01:30 (UTC-05:00)',
  );
  assert.equal(
    formatZonedDateTime(parseUtc('2026-11-01T07:30:00Z'), 'America/New_York'),
    '1 Nov 2026, 02:30 (UTC-05:00)',
  );
  assert.equal(
    formatZonedDateTime(parseUtc('2026-12-01T00:00:00Z'), 'Asia/Kolkata'),
    '1 Dec 2026, 05:30 (UTC+05:30)',
  );
  assert.equal(
    formatZonedDateTime(parseUtc('2026-12-01T00:00:00Z'), 'America/St_Johns'),
    '30 Nov 2026, 20:30 (UTC-03:30)',
  );
});

test('UTC month helpers gate full-month objectives and seal revisions 24 hours after month end', () => {
  const november = utcMonthBounds(2026, 10);
  assert.equal(formatUtc(november.start), '2026-11-01T00:00:00Z');
  assert.equal(formatUtc(november.end), '2026-12-01T00:00:00Z');
  assert.equal(
    isFullMonthElapsed({ monthStart: november.start, scopeActiveFrom: november.start, now: november.end }),
    true,
  );
  assert.equal(
    isFullMonthElapsed({ monthStart: november.start, scopeActiveFrom: november.start, now: november.end - 1_000 }),
    false,
  );
  assert.equal(
    isFullMonthElapsed({
      monthStart: november.start,
      scopeActiveFrom: november.start + 60_000,
      now: november.end,
    }),
    false,
  );
  assert.equal(monthRevisionSealedAt(november.end), november.end + 86_400_000);
  assert.equal(isFullMonthElapsed({
    monthStart: november.start,
    scopeActiveFrom: november.start,
    scopeRetiredAt: november.end - 60_000,
    now: november.end,
  }), false);
  assert.equal(isMonthRevisionSealed(november.end, november.end + 86_399_999), false);
  assert.equal(isMonthRevisionSealed(november.end, november.end + 86_400_000), true);
  assert.throws(() => utcMonthBounds(2026, 12), TimeFormatError);
});
