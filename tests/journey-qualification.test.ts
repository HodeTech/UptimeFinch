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
  const review = (rows: unknown[]) => assess(rev, 1500, JSON.stringify(rows), []);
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
  assert.equal(sandbox.roadmap[8]?.outstanding, 1);
  assert.equal(sandbox.roadmap[8]?.total, 16);
  assert.equal(sandbox.roadmap[8]?.next?.gate, 'settlement');
  assert.equal(sandbox.roadmap[9]?.blockedBy, 'F06-09');
  const state = (id: string) => sandbox.checklist.find((row) => row.id === id)!;
  assert.ok(
    sandbox.reports[3]?.exceptions.some((e) => e.blockedByGate === 'settlement' && e.reason === 'prerequisite')
  );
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

test('sandbox chronology cannot skip failed collection, cancellation or reconciliation', () => {
  const revision = 'a'.repeat(40);
  const records = register(revision).map((row, i) => ({
    ...row,
    owner: 'seller',
    reviewer: 'finance',
    reference: 'receipt-' + i,
    observed: 100 + i * 3,
    expires: 999,
    outcome: 'pass',
  }));
  const sandbox = records.filter((row) => row.stage === 'sandbox');
  for (const current of sandbox.slice(1)) {
    const rows = records.map((row) => (row === current ? { ...row, observed: row.observed - 4 } : row));
    const report = assess(revision, 500, JSON.stringify(rows));
    assert.ok(
      report.reports[3]?.exceptions.some((e) => e.gate === current.gate && e.reason === 'out-of-order'),
      current.gate
    );
    assert.equal(report.checklist.find((r) => r.id === 'P5-FINANCE')?.state, 'held');
    assert.equal(report.reports[2]?.state, 'awaiting independent verification');
    assert.ok(report.offers.every((o) => o.evidence === 'held' && o.sales === 'held'));
  }
});

test('roadmap view accounts for all receipts in execution order and never exposes references', () => {
  const rev = 'd'.repeat(40);
  const rows = register(rev).map((row, i) => ({
    ...row,
    owner: 'authority',
    reviewer: 'reviewer',
    reference: 'restricted-' + i,
    observed: 10 + i,
    expires: 200,
    outcome: 'pass',
  }));
  const run = (input: unknown) => assess(rev, 150, JSON.stringify(input), []).roadmap;
  const missing = run([]);
  assert.equal(missing.length, 11);
  assert.equal(
    missing.reduce((n, r) => n + r.outstanding, 0),
    95
  );
  assert.equal(missing[0]?.next?.gate, 'runtime-comparison');
  assert.equal(missing.at(-1)?.blockedBy, 'F06-01');
  assert.ok(run(rows).every((r) => r.state === 'awaiting independent verification'));
  for (const gate of ['deployment-reversal', 'operational-support', 'R03', 'isolation-restore']) {
    const early = run(rows.map((row) => (row.gate === gate ? { ...row, observed: 1 } : row)));
    assert.equal(early.find((r) => r.next)?.next?.reason, 'out-of-order');
  }
  // Public readback and independent publishing may be exercised before runtime selection.
  const parallel = run(
    rows.map((row) => (['custom-host', 'independent-bulletin'].includes(row.gate) ? { ...row, observed: 1 } : row))
  );
  assert.ok(parallel.every((r) => r.state === 'awaiting independent verification'));
  for (const row of rows) {
    const report = run(rows.filter((r) => r !== row));
    const step = report.find((r) => r.state === 'held')!;
    assert.ok(step);
    assert.equal(report.reduce((n, r) => n + r.outstanding, 0), 1, row.gate);
    assert.equal(step.next?.gate, row.gate);
    assert.ok(!JSON.stringify(report).includes('restricted-'));
    const index = report.indexOf(step);
    const subsequent = report.slice(index + 1);
    for (const task of subsequent) {
      const parallel = ['F06-03', 'F06-04'].includes(task.id);
      assert.equal(task.blockedBy, parallel ? undefined : step.id);
      assert.equal(task.state, parallel ? 'awaiting independent verification' : 'held');
      assert.equal(task.next, undefined);
    }
  }
});

test('an offer paused in the build holds rollout even with otherwise complete evidence', () => {
  const rev = 'c'.repeat(40);
  const rows = register(rev).map((row, i) => ({
    ...row,
    owner: 'authority',
    reviewer: 'reviewer',
    reference: 'observed-' + i,
    observed: 10 + i,
    expires: 200,
    outcome: 'pass',
  }));
  for (const plan of ['launch', 'team', 'scale'] as const) {
    const assessment = assess(rev, 150, JSON.stringify(rows), [plan]);
    assert.equal(assessment.roadmap.at(-1)?.outstanding, 1);
    assert.equal(assessment.roadmap.at(-1)?.total, 7);
    assert.equal(assessment.roadmap.at(-1)?.next?.reason, 'offer paused');
    assert.equal(assessment.checklist.find((r) => r.id === 'P7-ROLLOUT')?.state, 'held');
    assert.equal(assessment.offers.find((o) => o.plan === plan)?.evidence, 'held');
    assert.equal(assessment.offers.filter((o) => o.evidence === 'held').length, 1);
    assert.equal(assessment.reports.at(-2)?.state, 'awaiting independent verification');
  }
});
