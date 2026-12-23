import test from 'node:test';
import assert from 'node:assert/strict';
import { checkReadback, worksheet } from '../src/journey/readback.ts';
import { register, assess } from '../src/journey/qualification.ts';

const revision = '3'.repeat(40);
test('two independent networks must agree on every checked binding, denial and conditional reassignment', () => {
  const rows = worksheet(revision).map((row, i) => {
    const current = i >= 10;
    const ok = i < 4 || current;
    const code = ok ? 200 : 503;
    return {
      ...row,
      host: 'status.example.org',
      page: current ? 'new' : 'old',
      generation: current ? 2 : 1,
      proof: current ? 'second' : 'first',
      reference: 'ref-' + i,
      network: 'net-' + (i % 2),
      credential: 'peer-' + (i % 2),
      observed: 100 + i * 10,
      verified: current ? 195 : 50,
      nextVerification: 300,
      tlsExpires: 400,
      snapshot: (current ? 'c' : 'd').repeat(64),
      validUntil: current ? 400 : 140,
      html: code,
      api: code,
      feed: code,
      previousValidator: current,
    };
  });
  const check = (input: unknown) => checkReadback(JSON.stringify(input), revision, 220);
  assert.equal(check(rows).approval, 'held');
  assert.throws(() => check(rows.slice(1)));
  for (const [index, change] of [
    [1, { network: 'net-0' }],
    [1, { credential: 'peer-0' }],
    [2, { api: 304 }],
    [5, { html: 200 }],
    [6, { feed: 200 }],
    [9, { observed: 200 }],
    [10, { previousValidator: false }],
    [10, { snapshot: 'd'.repeat(64) }],
    [11, { page: 'old' }],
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
