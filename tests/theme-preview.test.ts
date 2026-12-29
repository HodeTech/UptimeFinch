import assert from 'node:assert/strict';
import test from 'node:test';
import { build, dayTone, end, finalizedEnd, now, summarize } from '../scripts/theme-preview/health.ts';

test('Preview waits until after the M1 cutoff and accounts for all three recovery checks', () => {
  const cutoff = Date.UTC(2026, 11, 29, 9, 10);
  assert.equal(finalizedEnd(cutoff), Date.UTC(2026, 11, 29, 9, 8));
  assert.equal(finalizedEnd(cutoff + 1), Date.UTC(2026, 11, 29, 9, 9));
  assert.ok(now > cutoff);
  assert.equal(end,finalizedEnd(now));
  const api = build(1,true);
  assert.equal(api.live, 'operational');
  assert.equal(api.windows[30].K,42309);
  assert.equal(api.windows[90].K,128709);
});

test('Missing evidence cannot supply uptime or conceal a degraded day', () => {
  const empty = {H:0,D:0,G:0,U:1440,maintenance:0};
  assert.equal(dayTone(empty),'unknown');
  assert.equal(dayTone({...empty,G:1}),'slow');
  assert.equal(dayTone({...empty,D:1,maintenance:1}),'down');
  assert.equal(summarize(empty).value,null);
  assert.equal(summarize({...empty,H:19,U:1421}).value,null);
  assert.equal(summarize({...empty,H:19,D:1,U:1420}).value,'95.000%');
});
