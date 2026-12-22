import assert from 'node:assert/strict';
import test from 'node:test';
import { AppError } from '../src/lib/errors.ts';
import { interval } from '../src/release/editorial/calendar.ts';

test('local folds require matching offsets, spring gaps and invalid calendar dates are rejected', () => {
  const berlin = 'Europe/Berlin';
  const fold = '2026-10-25T02:30';
  const early = interval(berlin, fold, fold, '+02:00', '+01:00');
  assert.equal(early.begins, Date.UTC(2026, 9, 25, 0, 30));
  assert.equal(early.ends, early.begins + 3600000);
  const reject = (field: string, ...args: Parameters<typeof interval>) =>
    assert.throws(
      () => interval(...args),
      (e: unknown) => e instanceof AppError && e.status === 422 && e.detail?.key === field
    );
  reject('startOffset', berlin, fold, fold, '', '+01:00');
  reject('startOffset', berlin, fold, fold, '+00:00', '+01:00');
  reject('end', berlin, fold, fold, '+01:00', '+02:00');
  reject('end', berlin, fold, fold, '+01:00', '+01:00');
  reject('zone', 'Nowhere', fold, fold, '+02:00', '+01:00');
  reject('zone', '+02:00', fold, fold, '+02:00', '+01:00');
  for (const offset of ['+01:00', '+02:00']) {
    reject('startOffset', berlin, '2026-03-29T02:10', fold, offset, '+01:00');
  }
  reject('end', 'UTC', fold, '2027-02-29T12:00', '+00:00', '+00:00');
  reject('start', 'UTC', '2026-01-01T00:00:01', fold, '+00:00', '+00:00');
  reject('endOffset', 'UTC', fold, fold, '+00:00', '-00:00');
  reject('startOffset', 'UTC', fold, fold, '+01:60', '+00:00');
});

test('year rollover and non-hour offsets resolve to aligned UTC instants', () => {
  const work = interval('Asia/Kathmandu', '2026-12-31T23:59', '2027-01-01T00:10', '+05:45', '+05:45');
  assert.equal(work.begins, Date.UTC(2026, 11, 31, 18, 14));
  assert.equal(work.ends, Date.UTC(2026, 11, 31, 18, 25));
});
