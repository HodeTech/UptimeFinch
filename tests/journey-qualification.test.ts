import assert from 'node:assert/strict';
import test from 'node:test';
import { assess, register } from '../src/journey/qualification.ts';

test('J15 J16 evidence is revision specific, independent and ordered. A comparison never opens a service', () => {
  const rev = 'b'.repeat(40);
  const records = register(rev).map((r) => ({
    ...r,
    owner: 'one',
    reviewer: 'two',
    reference: 'file-' + r.gate.toLowerCase(),
    observed: 1000,
    expires: 2000,
    outcome: 'pass',
  }));
  const review = (rows: unknown[]) => assess(rev, 1500, JSON.stringify(rows));
  const first = records[0]!;
  for (const patch of [
    { source: 'local' },
    { owner: 'two' },
    { revision: 'c'.repeat(40) },
    { stage: 'team' },
    { observed: 1501 },
    { x: 1 },
  ])
    assert.throws(() => review([{ ...first, ...patch }]));
  assert.throws(() => review([first, first]));
  assert.equal(review([]).reports.length, 6);
  for (const gate of ['H1', 'R13', 'J15', 'J16', 'checkout', 'offer-scale']) {
    for (const patch of [{ expires: 1500 }, { outcome: 'fail' }]) {
      const result = review(records.map((r) => (r.gate === gate ? { ...r, ...patch } : r)));
      assert.equal(result.reports.at(-1)?.state, 'held');
    }
  }
  const early = review(records.map((r) => (r.gate === 'R13' ? { ...r, observed: 500 } : r)));
  assert.equal(early.reports[2]?.exceptions[0]?.reason, 'out-of-order');
  assert.equal(early.reports[3]?.blockedBy, 'learnstack');
  for (const gate of ['first-period', 'J16', 'site-readback']) {
    assert.ok(
      review(records.map((r) => (r.gate === gate ? { ...r, observed: 950 } : r))).reports.some((r) =>
        r.exceptions.some((e) => e.gate === gate)
      )
    );
  }
  const result = review(records);
  assert.ok(result.reports.every((r) => r.state === 'awaiting independent verification'));
  assert.deepEqual([result.opening, result.liveMail, result.collection], ['held', 'held', 'held']);
});

test('A5 all open commercial rows have distinct evidence, independent sponsors precede provider qualification', () => {
  const revision = '3'.repeat(40);
  const records = register(revision).map((r) => ({
    ...r,
    owner: 'owner',
    reviewer: 'peer',
    reference: 'ref-' + r.gate.toLowerCase(),
    observed: 100,
    expires: 1000,
    outcome: 'pass',
  }));
  const review = (input: unknown) => assess(revision, 500, JSON.stringify(input));
  const empty = review([]);
  assert.equal(empty.checklist.length, 19);
  assert.deepEqual(empty.checklist.flatMap((r) => r.gates).sort(), records.map((r) => r.gate).sort());
  const sandbox = review(records.filter((r) => r.gate !== 'settlement'));
  const state = (id: string) => sandbox.checklist.find((row) => row.id === id)!;
  assert.ok(sandbox.reports[3]?.exceptions.some((e) => e.blockedByGate === 'settlement' && e.reason === 'prerequisite'));
  assert.equal(state('P6-LEARNSTACK').state, 'awaiting independent verification');
  assert.equal(state('P5-FINANCE').state, 'held');
  assert.equal(state('P7-TEAM').blockedBy, 'sandbox');
  for (const gate of [
    'checkout',
    'verified-callbacks',
    'failed-collection',
    'retry-recovery',
    'settlement',
    'reconciliation',
  ]) {
    for (const patch of [{ outcome: 'fail' }, { expires: 500 }, { observed: 50 }]) {
      const report = review(records.map((r) => (r.gate === gate ? { ...r, ...patch } : r)));
      for (const id of ['P5-FINANCE', 'P7-PROVIDER', 'P7-TEAM'])
        assert.equal(report.checklist.find((r) => r.id === id)?.state, 'held');
      assert.ok(report.reports[3]?.exceptions.some((item) => item.blockedByGate === gate));
    }
  }
  const early = review(records.filter((r) => r.gate !== 'J01'));
  assert.equal(early.checklist.find((r) => r.id === 'P2-PROOF')?.blockedByRequirement, 'P1-HOST');
  assert.equal(early.checklist.find((r) => r.id === 'P6-CONTINUITY')?.state, 'held');
  for (const change of [{ expires: 500 }, { outcome: 'fail' }, null]) {
    const migration = review(
      records.flatMap((r) => (r.gate !== 'provider-migration' ? [r] : change ? [{ ...r, ...change }] : []))
    );
    const finance = migration.checklist.find((r) => r.id === 'P5-FINANCE');
    assert.equal(finance?.state, 'held');
    assert.ok(finance?.outstanding.some((e) => e.gate === 'provider-migration'));
    assert.equal(migration.reports[2]?.state, 'awaiting independent verification');
  }
  const restore = review(records.filter((r) => r.gate !== 'financial-restore'));
  assert.equal(restore.reports[4]?.blockedBy, 'sandbox');
  assert.equal(restore.reports[2]?.state, 'awaiting independent verification');
  const outOfOrder = review(records.map((r) => (r.gate === 'trial-readback' ? { ...r, observed: 200 } : r)));
  assert.ok(
    outOfOrder.reports.at(-1)?.exceptions.some((e) => e.gate === 'site-readback' && e.reason === 'out-of-order')
  );
  assert.ok(review(records.filter((r) => r.gate !== 'assurance-review')).reports.every((r) => r.state === 'held'));
});
