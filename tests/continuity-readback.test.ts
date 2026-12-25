import test from 'node:test';
import assert from 'node:assert/strict';
import { checkReadback, worksheet } from '../src/journey/readback.ts';
import { applicationPlans } from '../src/domain/application-intake.mjs';
import { register, assess } from '../src/journey/qualification.ts';

const revision = '3'.repeat(40);
test('two independent networks must agree on every checked binding, denial and conditional reassignment', () => {
  const rows = worksheet(revision).map((row, i) => {
    const current = i >= 10;
    const day = 86400000;
    const verified = current ? day + 195 : i >= 6 ? day + 155 : 50;
    const ok = i < 4 || current;
    const code = ok ? 200 : 503;
    return {
      ...row,
      host: 'status.example.org',
      page: current ? '7_new-ID' : '9_old-ID',
      generation: current ? 2 : 1,
      proof: current ? 'second' : 'first',
      reference: 'ref-' + i,
      network: 'net-' + (i % 2),
      credential: 'peer-' + (i % 2),
      observed: (i >= 4 ? day : 0) + 100 + i * 10,
      verified,
      nextVerification: verified + 600000,
      tlsExpires: day * 3,
      snapshot: (current ? 'c' : i >= 6 ? 'e' : 'd').repeat(64),
      validUntil: verified + day,
      purge: row.phase === 'withdrawn' ? 'proof-' + i : '',
      html: code,
      api: code,
      feed: code,
      previousValidator: current,
    };
  });
  const check = (input: unknown) => checkReadback(JSON.stringify(input), revision, 86400220);
  assert.equal(check(rows).approval, 'held');
  assert.throws(() => check(rows.slice(1)));
  for (const [index, change] of [
    [1, { network: 'net-0' }],
    [1, { credential: 'peer-0' }],
    [2, { api: 304 }],
    [5, { html: 200 }],
    [5, { api: 404 }],
    [7, { feed: 410 }],
    [6, { feed: 200 }],
    [9, { observed: 200 }],
    [8, { purge: '' }],
    [6, { validUntil: 86400159 }],
    [10, { previousValidator: false }],
    [10, { snapshot: 'd'.repeat(64) }],
    [11, { page: '9_old-ID' }],
    [11, { reference: 'ref-0' }],
    [11, { secret: 'x' }],
  ] as const)
    assert.throws(() => check(rows.map((row, i) => (index === i ? { ...row, ...change } : row))));
});
test('pre-opening R12 is last in hosted evidence and each offer remains separately visible', () => {
  const rows = register(revision).map((r) => ({
    ...r,
    owner: 'a',
    reviewer: 'b',
    observed: 100,
    expires: 200,
    reference: 'ref-' + r.gate.toLowerCase(),
    outcome: 'pass',
  }));
  const ordered = assess(revision, 199, JSON.stringify(rows.map((r, i) => ({ ...r, observed: 100 + i }))));
  assert.ok(ordered.reports.slice(0,-1).every((r) => r.exceptions.length === 0));
  const available: readonly string[] = applicationPlans();
  assert.deepEqual(ordered.offers.filter(o=>o.evidence !== 'held').map(o=>o.plan),available);
  assert.equal(ordered.roadmap.at(-1)?.state==='held', available.length!==3);
  const result = assess(
    revision,
    150,
    JSON.stringify(
      rows.filter((r) => r.gate !== 'offer-scale').map((r) => (r.gate === 'R12' ? { ...r, observed: 99 } : r))
    )
  );
  assert.equal(result.reports[0]!.exceptions.find((r) => r.gate === 'R12')?.reason, 'out-of-order');
  assert.equal(result.offers[2]!.evidence, 'held');
  assert.ok(result.offers.every((r) => r.sales === 'held'));
  assert.equal(result.separateScope.length, 3);
});
