import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { emptyTrafficCounts } from '../src/domain/m1/index.ts';
import {
  ContractError,
  validateEditorialCommandV1,
  validateObservationV1,
  validatePublicStatusV1,
} from '../src/domain/contracts.ts';
import { compareIdentifiers } from '../src/domain/identifiers.ts';
import { parseStrictJson } from '../src/lib/strict-json.ts';

const fixturesDir = new URL('../fixtures/v1/', import.meta.url);
function loadFixture(name: string): unknown {
  return JSON.parse(fs.readFileSync(new URL(name, fixturesDir), 'utf8')) as unknown;
}

function expectInvalid(fn: () => unknown): void {
  assert.throws(fn, (error: unknown) => error instanceof ContractError && error.code === 'invalid');
}

test('frozen v1 fixtures validate and normalize times', () => {
  const probe = validateObservationV1(loadFixture('observation-probe.json'));
  assert.equal(probe.kind, 'probe');
  assert.equal(probe.startAt, Date.UTC(2026, 11, 1, 10, 0, 0));
  if (probe.kind === 'probe') {
    assert.equal(probe.result, 'pass');
    assert.equal(probe.durationMs, 212);
  }
  const traffic = validateObservationV1(loadFixture('observation-traffic.json'));
  assert.equal(traffic.kind, 'traffic');
  if (traffic.kind === 'traffic') {
    assert.equal(traffic.counts.uncertain, 1);
    assert.equal(traffic.performance?.firstMs?.n, 20);
    assert.equal(traffic.performance?.queueMs, undefined);
  }
  const command = validateEditorialCommandV1(loadFixture('editorial-command.json'));
  assert.equal(command.action, 'publish');
  assert.deepEqual(command.keys, ['family-a']);
  assert.equal(command.nextAt, Date.UTC(2026, 11, 1, 10, 33, 0));
  const status = validatePublicStatusV1(loadFixture('public-status.json'));
  assert.equal(status.page, 'sample');
  assert.equal(status.components[1]?.state, 'down');
  assert.equal(status.notices[0]?.next, '2026-12-01T10:33:00Z');
});

test('observation validation rejects malformed structure, versions, times and limits', () => {
  const base = loadFixture('observation-probe.json') as Record<string, unknown>;
  expectInvalid(() => validateObservationV1({ ...base, extra: 1 }));
  expectInvalid(() => validateObservationV1({ ...base, id: 'Bad_ID' }));
  expectInvalid(() => validateObservationV1({ ...base, producer: null }));
  expectInvalid(() => validateObservationV1({ ...base, start: '2026-12-01T10:00:01Z' }));
  expectInvalid(() => validateObservationV1({ ...base, observed: '2026-12-01T10:00:11Z' }));
  expectInvalid(() => validateObservationV1({ ...base, observed: '2026-12-01T09:59:59Z' }));
  expectInvalid(() => validateObservationV1({ ...base, durationMs: 8_001 }));
  expectInvalid(() => validateObservationV1({ ...base, durationMs: -1 }));
  expectInvalid(() => validateObservationV1({ ...base, result: 'bogus' }));
  expectInvalid(() => validateObservationV1({ ...base, revision: 2 }));
  expectInvalid(() => validateObservationV1({ ...base, revision: 0 }));
  expectInvalid(() => validateObservationV1({ ...base, replaces: 'evt-prev' }));
  assert.throws(
    () => validateObservationV1({ ...base, schema: '2.0' }),
    (error: unknown) => error instanceof ContractError && error.code === 'version',
  );
  expectInvalid(() =>
    validateObservationV1({ ...base, observed: '2026-12-01T10:00:06Z' }, { nowMs: Date.UTC(2026, 11, 1, 10, 0, 0) }),
  );
  const revised = validateObservationV1({ ...base, revision: 2, replaces: 'evt-old' });
  assert.equal(revised.replaces, 'evt-old');
});

test('traffic validation enforces closed buckets, all counters and performance populations', () => {
  const traffic = loadFixture('observation-traffic.json') as Record<string, unknown>;
  const counts = traffic.counts as Record<string, number>;
  expectInvalid(() => validateObservationV1({ ...traffic, observed: '2026-12-01T10:00:59Z' }));
  expectInvalid(() => validateObservationV1({ ...traffic, observed: '2026-12-01T10:01:01Z' }));
  const end = Date.UTC(2026, 11, 1, 10, 1);
  for (const offset of [0, 2_000, 5_000]) {
    assert.equal(validateObservationV1(traffic, { nowMs: end - offset }).observedAt, end);
  }
  expectInvalid(() => validateObservationV1(traffic, { nowMs: end - 5_001 }));
  expectInvalid(() => validateObservationV1({ ...traffic, counts: { ...counts, ok: -1 } }));
  expectInvalid(() => validateObservationV1({ ...traffic, counts: { ...counts, ok: 1_000_001 } }));
  const missingCounter = { ...counts };
  delete missingCounter.cancel;
  expectInvalid(() => validateObservationV1({ ...traffic, counts: missingCounter }));
  expectInvalid(() => validateObservationV1({ ...traffic, complete: false, counts }));
  expectInvalid(() => validateObservationV1({ ...traffic, complete: false, counts: { ...counts, ok: 0, uncertain: 0, limit: 0, balance: 0 } }));
  expectInvalid(() =>
    validateObservationV1({
      ...traffic,
      complete: false,
      counts: { ...counts, ok: 0, uncertain: 0, limit: 0, balance: 0 },
      performance: traffic.performance,
    }),
  );
  expectInvalid(() =>
    validateObservationV1({ ...traffic, performance: { firstMs: { n: 19, p50: 1, p95: 2 } } }),
  );
  expectInvalid(() =>
    validateObservationV1({ ...traffic, performance: { firstMs: { n: 20, p50: 3, p95: 2 } } }),
  );
  expectInvalid(() =>
    validateObservationV1({ ...traffic, performance: { firstMs: { n: 21, p50: 1, p95: 2 } } }),
  );
  expectInvalid(() =>
    validateObservationV1({ ...traffic, performance: { finishMs: { n: 20, p50: 1, p95: 2 } } }),
  );
  expectInvalid(() =>
    validateObservationV1({ ...traffic, performance: { queueMs: { n: 30, p50: 1, p95: 2 } } }),
  );
  expectInvalid(() => validateObservationV1({ ...traffic, performance: {} }));
  const { performance: _omitted, ...withoutPerformance } = traffic;
  void _omitted;
  const incomplete = validateObservationV1({ ...withoutPerformance, complete: false, counts: emptyTrafficCounts() });
  assert.ok(incomplete.kind === 'traffic' && !incomplete.complete);
  const zero = validateObservationV1({
    ...withoutPerformance,
    counts: {
      ok: 0,
      supplier: 0,
      service: 0,
      throttle: 0,
      timeout: 0,
      interrupted: 0,
      uncertain: 0,
      limit: 0,
      balance: 0,
      invalid: 0,
      cancel: 0,
    },
  });
  if (zero.kind === 'traffic') {
    assert.equal(zero.complete, true);
    assert.equal(zero.performance, undefined);
  }
});

test('editorial command validation enforces v1 fields, plain text, keys and action rules', () => {
  const base = loadFixture('editorial-command.json') as Record<string, unknown>;
  expectInvalid(() => validateEditorialCommandV1({ ...base, extra: true }));
  expectInvalid(() => validateEditorialCommandV1({ ...base, report: 'not valid' }));
  expectInvalid(() => validateEditorialCommandV1({ ...base, keys: [] }));
  expectInvalid(() => validateEditorialCommandV1({ ...base, keys: ['family-a', 'family-a'] }));
  expectInvalid(() => validateEditorialCommandV1({ ...base, text: '<b>bad</b>' }));
  for (const text of ['Visit https://example.test', 'ftp://example.test', 'mailto:sample@example.test', '//example.test',
    'Go to javascript:example', 'data:application/json,example', 'ambiguous\u202e', '   ']) {
    expectInvalid(() => validateEditorialCommandV1({ ...base, text }));
  }
  assert.equal(validateEditorialCommandV1({ ...base, text: 'Metadata: restored.' }).text, 'Metadata: restored.');
  expectInvalid(() => validateEditorialCommandV1({ ...base, text: 'x'.repeat(1001) }));
  expectInvalid(() => validateEditorialCommandV1({ ...base, notify: 'yes' }));
  expectInvalid(() => validateEditorialCommandV1({ ...base, action: 'draft', notify: true }));
  expectInvalid(() => validateEditorialCommandV1({ ...base, stage: 'scheduled' }));
  expectInvalid(() => validateEditorialCommandV1({ ...base, next: null }));
  expectInvalid(() => validateEditorialCommandV1({ ...base, stage: 'resolved' }));
  expectInvalid(() => validateEditorialCommandV1({ ...base, action: 'correct' }));
  expectInvalid(() => validateEditorialCommandV1({ ...base, action: 'translate', notify: true }));
  expectInvalid(() => validateEditorialCommandV1({ ...base, impact: 'down' }));
  const override = validateEditorialCommandV1({ ...base, impact: 'down', until: '2026-12-01T10:30:00Z' });
  assert.equal(override.impact, 'down');
  assert.equal(override.untilAt, Date.UTC(2026, 11, 1, 10, 30));
  expectInvalid(() => validateEditorialCommandV1({ ...base, begins: '2026-12-01T10:00:30Z', ends: '2026-12-01T10:30:00Z', stage: 'scheduled', next: null }));
  expectInvalid(() => validateEditorialCommandV1({ ...base, begins: '2026-12-01T10:30:00Z', ends: '2026-12-01T10:00:00Z', stage: 'scheduled', next: null }));
  assert.throws(
    () => validateEditorialCommandV1({ ...base, schema: '2.0' }),
    (error: unknown) => error instanceof ContractError && error.code === 'version',
  );
  const corrected = validateEditorialCommandV1({
    ...base,
    action: 'correct',
    reason: 'correction',
    sourceRevision: 1,
  });
  assert.equal(corrected.sourceRevision, 1);
  const translated = validateEditorialCommandV1({
    ...base,
    action: 'translate',
    lang: 'tr',
    notify: false,
    sourceRevision: 1,
  });
  assert.equal(translated.lang, 'tr');
  const scheduled = validateEditorialCommandV1({
    ...base,
    stage: 'scheduled',
    reason: 'maintenance',
    next: null,
    begins: '2026-12-01T13:00:00Z',
    ends: '2026-12-01T13:10:00Z',
  });
  assert.equal(scheduled.beginsAt, Date.UTC(2026, 11, 1, 13, 0, 0));
});

test('public status validator enforces bounded arrays and required keys', () => {
  const base = loadFixture('public-status.json') as Record<string, unknown>;
  expectInvalid(() => validatePublicStatusV1({ ...base, extra: 1 }));
  expectInvalid(() => validatePublicStatusV1({ ...base, state: 'green' }));
  expectInvalid(() => validatePublicStatusV1({ ...base, components: [{ key: 'entry', label: '', state: 'operational', last: null }] }));
  expectInvalid(() => validatePublicStatusV1({ ...base, components: Array.from({ length: 51 }, () => ({ key: 'x', label: 'X', state: 'operational', last: null })) }));
  expectInvalid(() => validatePublicStatusV1({ ...base, notices: Array.from({ length: 21 }, () => (base.notices as unknown[])[0]) }));
  expectInvalid(() => validatePublicStatusV1({ ...base, expires: '2026-12-01T10:02:00Z' }));
  expectInvalid(() => validatePublicStatusV1({ ...base, stale: true }));
  const components = base.components as Record<string, unknown>[];
  assert.equal(validatePublicStatusV1({
    ...base,
    expires: '2026-12-01T10:02:00Z',
    stale: true,
    state: 'unknown',
    components: components.map((component) => ({ ...component, state: 'unknown' })),
  }).stale, true);
  expectInvalid(() => validatePublicStatusV1({ ...base, components: [components[0], components[0]] }));
  const [notice] = base.notices as Record<string, unknown>[];
  expectInvalid(() => validatePublicStatusV1({ ...base, notices: [{ ...notice, impact: 'down' }] }));
  expectInvalid(() => validatePublicStatusV1({ ...base, notices: [{ ...notice, keys: ['family-a', 'family-a'] }] }));
  expectInvalid(() => validatePublicStatusV1({ ...base, notices: [{ ...notice, keys: ['private-key'] }] }));
  expectInvalid(() => validatePublicStatusV1({ ...base, notices: [{ ...notice, text: '<b>status</b>' }] }));
});

test('strict JSON parser rejects duplicate keys and oversize bodies', () => {
  assert.throws(
    () => parseStrictJson('{"a":1,"a":2}', 1024),
    (error: unknown) => error instanceof Error && 'code' in error && (error as { code: string }).code === 'invalid',
  );
  assert.throws(
    () => parseStrictJson('{"outer":{"x":1,"x":2}}', 1024),
    (error: unknown) => error instanceof Error && 'code' in error && (error as { code: string }).code === 'invalid',
  );
  assert.throws(
    () => parseStrictJson('{"a":1,"a":2}', 5),
    (error: unknown) => error instanceof Error && 'code' in error && (error as { code: string }).code === 'size',
  );
  assert.throws(() => parseStrictJson(String.raw`[{"a":0,"\u0061":1}]`, 1024), /duplicate JSON key/u);
  assert.throws(() => parseStrictJson('{"a":"missing end}', 1024), /unterminated string/u);
  assert.deepEqual(parseStrictJson('[{"a":1},{"a":2}]', 1024, 2), [{ a: 1 }, { a: 2 }]);
  assert.deepEqual(parseStrictJson('{"a":"\\"quoted\\"","b":[{"c":1}]}', 1024), {
    a: '"quoted"',
    b: [{ c: 1 }],
  });
  assert.throws(
    () => parseStrictJson('{bad', 1024),
    (error: unknown) => error instanceof Error && 'code' in error && (error as { code: string }).code === 'invalid',
  );
});

test('canonical identifier order preserves punctuation, duplicates and revision text', () => {
  const values = ['api:2', 'api-v2', 'api', 'api0', 'api:10', 'api'];
  assert.deepEqual(values.sort(compareIdentifiers), ['api', 'api', 'api-v2', 'api0', 'api:10', 'api:2']);
});
