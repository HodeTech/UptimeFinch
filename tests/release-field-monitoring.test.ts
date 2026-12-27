import { reader } from './support/reader.ts';
import { rotation } from '../src/release/monitoring/rotation.ts';
import { mkdtempSync, writeFileSync, rmSync, symlinkSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { totpCode } from '../src/lib/crypto.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { collect, exportTraffic, TrafficMinute } from '../src/collector/collect.ts';
import { TransientDeliveryError, type Channel } from '../src/collector/channel.ts';
import { approvedEndpoint } from '../src/collector/http.ts';
import { classify } from '../src/collector/sample.ts';
import { type Store, day, minute } from '../src/release/core.ts';
import type { TargetPolicy } from '../src/release/monitoring/types.ts';
import { validateSources, validateTargets } from '../src/release/monitoring/sources.ts';
import { observations } from '../src/release/monitoring/intake.ts';
import { sourceWork } from '../src/release/monitoring/sources.ts';
import { dailyRates, validateDisclosures } from '../src/release/monitoring/disclosure.ts';
import { evaluateOne, liveDisplay } from '../src/release/monitoring/evaluate.ts';
import { projection } from '../src/release/reader-data/projection.ts';
import { history, measurements } from '../src/release/reader-data/history.ts';
import { present } from '../src/release/reader-data/presentation.ts';
import type { Published } from '../src/release/reader-data/types.ts';
import { screened } from '../src/release/reader-data/verify.ts';
import { intakeFixture, issue, origin, ready, startAt } from './release-intake-fixture.ts';
import { arrangement, traffic, bucket, load } from './release-evaluate-fixture.ts';
import { formatUtc } from '../src/domain/time.ts';

function local(store: Store, who: ReturnType<typeof issue>): Channel {
  const app = observations(store);
  return {
    producer: who.grant.producer,
    async submit(path, body, until) {
      const response = await app.request(origin + path, {
        method: 'POST',
        body: JSON.stringify(body),
        headers: {
          ...who.headers,
          ...('id' in body ? { 'idempotency-key': String(body.id) } : {}),
          ...(until ? { 'x-uf-certificate-until': String(until) } : {}),
        },
      });
      if (!response.ok) throw new Error('status ' + response.status);
      return (await response.json()) as Record<string, unknown>;
    },
  };
}
const pin = '93.184.216.34'; // offline input to the injected transport only

test('Field checks need a matching assignment and keep TLS metadata private', async (t) => {
  const f = await intakeFixture(t);
  const { store, settings, west, east, user, count, advance } = f;
  settings.mode = 'external';
  const p = settings.targets[0]!;
  let calls = 0;
  const sample = async () => {
    calls++;
    return { result: 'pass' as const, durationMs: 185, until: store.now + 5 * day };
  };
  const check = (region: 'a' | 'b') =>
    collect(p, region, pin, local(store, region === 'a' ? west : east), sample, store.clock);
  assert.equal(await check('a'), 'stored');
  assert.equal(await check('a'), 'idle');
  assert.equal(await check('b'), 'stored');
  validateSources(store.db.raw, store.config.secret, { monitoring: settings, hosts: [] });
  assert.throws(() =>
    validateSources(store.db.raw, store.config.secret, { monitoring: settings, hosts: ['gateway.example.com'] })
  );
  assert.equal(calls, 2);
  assert.equal(count('observation'), 2);
  const screen = await (await user.get('/sources?id=p&lang=tr&days=7')).text();
  assert.match(screen, /TLS sertifikası bitişi/u);
  assert.match(screen, /Yenilemeyi kontrol edin/u);
  assert.match(screen, /p95 185 ms/u);
  assert.match(screen, /Veri alınıyor/u);
  assert.ok(screen.includes(ready.url));
  assert.ok(!JSON.stringify(projection(store, p.page, p.binding, ['en', 'tr'], 'team')).includes(ready.url));
  assert.ok(!JSON.stringify(projection(store, p.page, p.binding, ['en', 'tr'], 'team')).includes('certificate'));
  advance(minute);
  await assert.rejects(collect({ ...p, marker: 'other' }, 'a', pin, local(store, west), sample, store.clock), /403/u);
  await assert.rejects(collect(p, 'b', pin, local(store, west), sample, store.clock), /region/u);
  store.onHold = () => true;
  await assert.rejects(check('a'), /503/u);
  assert.equal(calls, 2);
});

test('Plain HTTP needs operator opt-in. The original HTTPS contract and protected targets stay strict', async (t) => {
  const { settings } = await intakeFixture(t);
  const target = settings.targets[0]!;
  for (const address of ['127.0.0.1', '169.254.169.254', '::1', '10.0.0.1', '0.0.0.0', '192.168.1.2', '203.0.113.3'])
    assert.throws(() => approvedEndpoint(target, address));
  for (const url of [
    'https://gateway.example.com/?id=1',
    'https://gateway.example.com:8443/',
    'https://uptimefinch.com/',
  ])
    assert.throws(() => approvedEndpoint({ ...target, source: { ...ready, url } }, pin));
  target.source = { ...ready, url: 'http://gateway.example.com/ready' };
  assert.throws(() => validateTargets(settings));
  assert.throws(() => approvedEndpoint(target, pin));
  target.allowHttp = true;
  validateTargets(settings);
  assert.equal(approvedEndpoint(target, pin).protocol, 'http:');
  assert.throws(() => validateTargets(settings, ['gateway.example.com']));
  for (const [status, body] of [
    [302, 'ok'],
    [200, '{"ready":false}'],
    [200, 'x'.repeat(1024)],
  ] as const)
    assert.equal(classify({ status, body, durationMs: 22 }, 'ready'), 'response');
});

async function queueDiagnostic(
  fixture: Awaited<ReturnType<typeof intakeFixture>>,
  source: TargetPolicy['source']
) {
  const { store, settings, user } = fixture;
  settings.mode = 'external';
  const old = settings.targets[0]!;
  const next = { ...old, source, map: 'map-eight' };
  settings.targets.push(next);
  const draft = {
    version: '1.0',
    pageId: old.page,
    binding: old.binding,
    serviceId: old.key,
    expectedVersion: 0,
    map: next.map,
    release: old.release,
    source,
    dependsOn: [],
    effectiveFrom: formatUtc(startAt + 5 * minute),
  };
  const preview = await user.post('/sources', { id: old.page, action: 'import', manifest: JSON.stringify(draft) });
  assert.equal(preview.status, 200);
  const fields = Object.fromEntries(
    [...(await preview.text()).matchAll(/type="hidden" name="(\w+)" value="([^"]*)"/gu)].map((m) => [
      m[1]!,
      m[2]!.replaceAll('&quot;', '"'),
    ])
  );
  assert.equal((await user.post('/sources', { ...fields, action: 'submit' })).status, 303);
  assert.equal(sourceWork(store), 'idle');
  return next;
}

test('External source enrollment requires two matching diagnostic results. Neither vote enters history', async (t) => {
  const fixture = await intakeFixture(t);
  const { store, settings, west, east, advance, count } = fixture;
  const old = settings.targets[0]!;
  const next = await queueDiagnostic(fixture, {
    ...ready,
    targetRevision: 'target-next',
    url: 'https://gateway.example.com/new',
  });
  const sample = async () => ({ result: 'pass' as const, durationMs: 6500 });
  advance(minute);
  assert.equal(await collect(old, 'a', pin, local(store, west), sample, store.clock), 'stored');
  assert.equal(await collect(next, 'a', pin, local(store, west), sample, store.clock), 'diagnostic');
  assert.equal(sourceWork(store), 'idle');
  assert.equal(await collect(next, 'b', pin, local(store, east), sample, store.clock), 'diagnostic');
  assert.equal(sourceWork(store), 'passed');
  assert.equal(count('observation'), 1);
});

test('A complete pending traffic export validates the connection without recording a history event', async (t) => {
  const fixture = await intakeFixture(t);
  const { store, settings, advance, count } = fixture;
  const source = traffic();
  const { page, binding } = fixture.scope;
  const exporter = issue(page, binding, 'exporter', source.series);
  settings.grants.push(exporter.grant);
  const next = await queueDiagnostic(fixture, source);
  advance(minute);
  const complete = new TrafficMinute(next, startAt);
  complete.record('ok', startAt);
  const channel = local(store, exporter);
  const partial = new TrafficMinute(next, startAt).close(false, store.now);
  assert.equal(await exportTraffic(next, partial, channel, store.now), 'inactive');
  assert.equal(sourceWork(store), 'idle');
  assert.equal(await exportTraffic(next, complete.close(true, store.now), channel, store.now), 'diagnostic');
  assert.equal(sourceWork(store), 'passed');
  assert.equal(count('observation'), 0);
});

test('An exporter counts completed requests once and excludes invalid input from the success denominator', async (t) => {
  const f = await arrangement(t);
  const { store, start, owner, page, binding, advance } = f;
  const r = f.register(traffic());
  const settings = store.config.monitoring!;
  settings.mode = 'external';
  const target = settings.targets[0]!;
  const token = issue(page, binding, 'exporter', 'route', start);
  settings.grants = [token.grant];
  const counter = new TrafficMinute(target, start);
  for (let i = 0; i < 19; i++) counter.record('ok', start);
  counter.record('timeout', start + 59_999);
  counter.record('invalid', start);
  assert.throws(() => counter.record('ok', start + minute));
  assert.throws(() => counter.close(true, start));
  advance(minute);
  const event = counter.close(true, store.now);
  assert.throws(() => counter.record('ok', start));
  assert.throws(() => counter.close(true, store.now));
  const partial = new TrafficMinute(target, start);
  partial.record('ok', start);
  assert.ok(Object.values(partial.close(false, store.now).counts).every((n) => n === 0));
  store.db.run('UPDATE source_registration SET ends=? WHERE revision=?', [start + minute, r.revision]);
  const send = () => exportTraffic(target, event, local(store, token), store.now);
  assert.equal(await send(), 'stored');
  assert.equal(await send(), 'duplicate');
  await assert.rejects(exportTraffic(target, { ...event, map: 'other' }, local(store, token), store.now));
  f.run(start + 121000);
  const d = f.totals(r.key);
  assert.deepEqual([d.G, d.ok, d.attempts], [1, 19, 20]);
  const html = await (await owner.get('/sources?id=p&days=30')).text();
  assert.match(html, /95\.000%/u);
  assert.match(html, /19 \/ 1/u);
});

test('Service-day approval is scoped, expires at read time and never discloses raw counts', async (t) => {
  const f = await arrangement(t);
  const { store, staff, start, page, binding } = f;
  const r = f.register(traffic());
  const settings = store.config.monitoring!;
  const approval = {
    page,
    binding,
    key: r.key,
    registration: r.revision,
    version: 1,
    approvedAt: start,
    expires: start + day,
    evidence: 'b'.repeat(64),
    reviewers: ['alice', 'bob'] as [string, string],
  };
  for (const [i, person] of staff.entries()) {
    person.identity = approval.reviewers[i]!;
    person.monitorDomains = ['example.com'];
  }
  validateDisclosures([approval]);
  assert.throws(() => validateDisclosures([{ ...approval, reviewers: ['bob', 'bob'] }]));
  for (let i = 1; i <= 2; i++)
    settings.grants.push(issue(page, binding, 'exporter', 'route', start + i * 15 * minute).grant);
  load(
    store,
    Array.from({ length: 21 }, (_, i) => bucket(r, start + i * minute, i ? 20 : 0, i ? 0 : 20))
  );
  for (let i = 0; i < 21; i++) f.run(start + (i + 2) * minute + 1);
  const snapshot = (): Published => ({
    title: 'Example',
    host: 'status.example.com',
    page,
    binding,
    version: 1,
    services: ['Web', 'API'],
    languages: ['en', 'tr'],
    primary: 'en',
    color: 'forest',
    expires: start + 2 * day,
    items: [],
    data: projection(store, page, binding, ['en', 'tr'], 'team'),
  });
  assert.ok(snapshot().data.days.every((d) => !d.rates));
  settings.publicDays = [approval];
  assert.ok(snapshot().data.days.every((d) => !d.rates));
  const alice = await f.signIn('admin', staff[0]!.email);
  const bob = await f.signIn('admin', staff[1]!.email);
  const stamp = async (actor: typeof alice) =>
    (await (await actor.get('/sources?id=p')).text()).match(/name="decision" value="([^"]+)"/u)?.[1] ?? '';
  const vote = (actor: typeof alice, decision: string) =>
    actor.post('/sources', { action: 'daily', id: 'p', decision, code: totpCode(actor.key, store.now) });
  const first = await stamp(alice);
  assert.ok(first);
  assert.equal((await vote(alice, first)).status, 422);
  f.advance(31000);
  assert.equal((await vote(alice, first)).status, 303);
  assert.equal((await vote(bob, first)).status, 409);
  const second = await stamp(bob);
  assert.ok(second);
  assert.equal((await vote(alice, second)).status, 403);
  assert.ok(snapshot().data.days.every((d) => !d.rates));
  assert.equal((await vote(bob, second)).status, 303);
  const movingTime = store.now;
  let time = movingTime;
  const ticking = t.mock.method(store, 'clock', () => time++);
  const s = snapshot();
  ticking.mock.restore();
  assert.equal(s.data.days.find((d) => d.key === r.key)?.rates?.until, s.data.generated + 180000);
  const row = s.data.days.find((d) => d.key === r.key)!;
  assert.equal(row.rates?.uptime, '95.238%');
  assert.equal(row.rates?.coverage, '100.000%');
  assert.equal(row.rates?.success, '95.238%');
  assert.ok(!JSON.stringify(s.data.days).includes('attempts'));
  assert.ok(screened(s));
  assert.equal(row.rates?.unknown, 0);
  row.rates!.coverage = '0.000%';
  assert.equal(screened(s), false);
  row.rates!.coverage = '100.000%';
  const dir = mkdtempSync(tmpdir() + '/uf-rates-');
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(dir + '/' + s.host + '.json', JSON.stringify({ ...s, page: 'p' + '3'.repeat(32) }));
  let now = row.rates!.until - 100;
  const app = reader(dir, () => now, [s.host]);
  const url = 'https://' + s.host + '/';
  const before = await app.request(url);
  assert.match(await before.text(), /95\.238%/u);
  now += 100;
  const after = await app.request(url, { headers: { 'if-none-match': before.headers.get('etag')! } });
  assert.equal(after.status, 200);
  assert.doesNotMatch(await after.text(), /95\.238%/u);
  const query = new URLSearchParams({ service: r.key, view: 'measured' });
  assert.match(history(s, 'en', store.now, query).body, /95\.238%/u);
  assert.match(measurements(s, 'tr', present(s, store.now), store.now), /%95,238/u);
  assert.doesNotMatch(history(s, 'en', approval.expires, query).body, /95\.238%/u);
  const partial = structuredClone(s);
  const dayRow = partial.data.days.find((d) => d.key === r.key)!;
  delete dayRow.rates!.uptime;
  assert.equal(screened(partial), false);
  dayRow.rates!.coverage = '90.476%';
  dayRow.rates!.unknown = 2;
  dayRow.rates!.degraded = 7;
  assert.equal(screened(partial), true);
  const empty = structuredClone(partial);
  const emptyRow = empty.data.days.find((d) => d.key === r.key)!;
  emptyRow.rates = { until: dayRow.rates!.until, incomplete: true, sparse: true };
  assert.equal(screened(empty), false);
  const translations = {
    en: 'Insufficient data',
    tr: 'Yetersiz veri',
    de: 'Zu wenig Daten',
    fr: 'Données insuffisantes',
    es: 'Datos insuficientes',
  };
  for (const l of ['en', 'tr', 'de', 'fr', 'es'] as const) {
    const body = history(partial, l, store.now, query).body;
    assert.ok(body.includes(translations[l]), l);
    assert.ok(body.includes('7 ' + { tr: 'dk', de: 'Min.', en: 'min', es: 'min', fr: 'min' }[l]), l);
  }
  settings.publicDays = [{ ...approval, version: 2 }];
  assert.ok(snapshot().data.days.every((d) => !d.rates));
  settings.publicDays = [approval];
  let withdrawn = false;
  store.invalidateProjection = () => {
    withdrawn = true;
  };
  f.advance(31000);
  assert.equal((await vote(bob, await stamp(bob))).status, 303);
  assert.ok(snapshot().data.days.some((d) => d.rates));
  assert.equal((await vote(alice, await stamp(alice))).status, 303);
  assert.ok(withdrawn);
  assert.ok(snapshot().data.days.every((d) => !d.rates));
  const enabled = store.db.get<{ actor: string; entity: string }>(
    "SELECT actor,entity FROM events WHERE action='daily_decision' ORDER BY seq LIMIT 1"
  )!;
  for (const event of ['daily_decision', 'restore-approved']) {
    store.event(enabled.actor, 'daily_decision', enabled.entity, 'monitoring');
    assert.ok(snapshot().data.days.some((d) => d.rates));
    store.event('operator', event, 'fixture', 'system');
    assert.ok(snapshot().data.days.every((d) => !d.rates));
  }
  row.rates!.success = '101.000%';
  assert.equal(screened(s), false);
  const totals = f.totals(r.key);
  assert.equal(dailyRates({ ...totals, H: 18, attempts: 19, ok: 18 }, { start, until: start + day }), undefined);
  const gap = dailyRates({ ...totals, H: 0, D: 0, U: 20, attempts: 0, ok: 0 }, { start, until: start + day });
  assert.equal(gap?.coverage, '0.000%');
  assert.equal(gap?.uptime, undefined);
});

test('Credential rotation keeps the roster fixed, accepts overlap and closes on malformed policy or permissions', async (t) => {
  const { settings, west, scope, store, send } = await intakeFixture(t);
  settings.mode = 'external';
  settings.rotateGrants = true;
  const dir = mkdtempSync(tmpdir() + '/uf-rotation-');
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = dir + '/grants.json';
  const save = (data: unknown) => writeFileSync(file, JSON.stringify(data), { mode: 0o600 });
  const fresh = issue(scope.page, scope.binding);
  fresh.grant.certificate = west.grant.certificate;
  save([...settings.grants, fresh.grant]);
  const rotate = rotation(settings, file, process.getuid!());
  assert.equal(rotate(), 'rotated');
  assert.equal(rotate(), 'idle');
  assert.equal(settings.grants.length, 3);
  assert.equal((await send()).status, 202);
  assert.equal((await send(undefined, { authorization: 'Bearer ' + fresh.bearer })).status, 200);
  save([fresh.grant]);
  rotate();
  assert.equal((await send()).status, 401);
  save([{ ...fresh.grant, series: ['unauthorized'] }]);
  assert.throws(rotate);
  assert.equal(settings.grants.length, 0);
  save([fresh.grant]);
  chmodSync(file, 0o650);
  assert.throws(rotate);
  chmodSync(file, 0o644);
  assert.throws(rotate);
  assert.equal(store.config.monitoring!.grants.length, 0);
  chmodSync(file, 0o600);
  assert.throws(rotation({ ...settings, grants: [fresh.grant] }, file, process.getuid!() + 1));
  writeFileSync(file, Buffer.alloc(524289));
  assert.throws(rotate);
  rmSync(file);
  assert.throws(rotate);
  save([fresh.grant]);
  const link = dir + '/link';
  symlinkSync(file, link);
  assert.throws(rotation({ ...settings, grants: [fresh.grant] }, link, process.getuid!()));
  assert.equal(rotate(), 'rotated');
});

test('Two regions move from failed checks through a missing minute to a verified recovery without notices', async (t) => {
  const { store, settings, west, east, count, advance, user } = await intakeFixture(t);
  settings.mode = 'external';
  const p = settings.targets[0]!;
  const expected = ['degraded', 'down', 'unknown', 'degraded', 'degraded', 'operational'];
  for (let i = 0; i < 8; i++) {
    advance(startAt + i * minute + 2000 - store.now);
    if (i < 6) {
      const sample = async () => ({ result: i < 2 ? ('tls' as const) : ('pass' as const), durationMs: 130 });
      assert.equal(await collect(p, 'a', pin, local(store, west), sample, store.clock), 'stored');
      if (i !== 2) assert.equal(await collect(p, 'b', pin, local(store, east), sample, store.clock), 'stored');
    }
    if (i < 2) continue;
    evaluateOne(store);
    const item = liveDisplay(store, p.page, p.binding).items[0]!;
    assert.equal(item.state, expected[i - 2]);
    if (i === 5 || i === 6) assert.equal(item.recoveryChecks, i - 4);
  }
  const screen = await (await user.get('/sources?id=p&days=1')).text();
  assert.match(screen, /60\.000%/u);
  assert.match(screen, /83\.333%/u);
  assert.equal(count('notices'), 0);
  assert.equal(count('delivery_intent'), 0);
});

test('A rejected diagnostic does not discard an active probe or a closed traffic bucket', async (t) => {
  const { store, settings, west, count } = await intakeFixture(t);
  settings.mode = 'external';
  const actual = local(store, west);
  const channel: Channel = {
    producer: actual.producer,
    async submit(path, body, until) {
      if ('job' in body) throw new Error('Expired job');
      const result = await actual.submit(path, body, until);
      return path === '/v1/checks' ? { ...result, job: 'expired' } : result;
    },
  };
  assert.equal(
    await collect(
      settings.targets[0]!,
      'a',
      pin,
      channel,
      async () => ({ result: 'pass', durationMs: 18 }),
      store.clock
    ),
    'stored'
  );
  assert.equal(count('observation'), 1);
  const f = await arrangement(t);
  f.register(traffic());
  const target = f.store.config.monitoring!.targets[0]!;
  const event = new TrafficMinute(target, f.start).close(true, f.start + minute);
  const failed: Channel = {
    producer: 'exporter',
    async submit(path, body) {
      if ('job' in body) throw new Error('Expired job');
      if (path === '/v1/checks') return { job: 'expired', enabled: true };
      return { id: event.id, state: 'stored' };
    },
  };
  assert.equal(await exportTraffic(target, event, failed, f.start + minute), 'stored');
  assert.equal(
    await exportTraffic(
      target,
      { ...event, complete: false },
      {
        producer: 'exporter',
        async submit() {
          return { job: 'expired', enabled: false };
        },
      },
      f.start + minute
    ),
    'inactive'
  );
});

test('A missing region, a silent collector and an expired grant are different from a failed service check', async (t) => {
  const { user, advance, send } = await intakeFixture(t);
  const read = async () => (await user.get('/sources?id=p')).text();
  assert.match(await read(), /Waiting for data/u);
  advance(4000);
  assert.equal((await send()).status, 202);
  assert.match(await read(), /One region missing/u);
  advance(4 * minute);
  assert.match(await read(), /No recent data/u);
  advance(11 * minute);
  assert.match(await read(), /Authorization required/u);
});

test('An early timer retries only the authorization at the minute boundary within clock tolerance', async (t) => {
  const { settings, west } = await intakeFixture(t);
  const target = settings.targets[0]!;
  let requests = 0,
    probes = 0;
  const check = async () => {
    probes++;
    return { result: 'pass' as const, durationMs: 30 };
  };
  const channel: Channel = {
    producer: west.grant.producer,
    async submit(path, body) {
      requests++;
      if (path === '/v1/observations') return { state: 'stored', id: (body as { id: string }).id };
      return requests === 1 ? { now: startAt - 1, start: false } : { now: startAt, start: true, enabled: true };
    },
  };
  const run = () => collect(target, 'a', pin, channel, check, () => startAt + 2000);
  assert.equal(await run(), 'stored');
  assert.deepEqual([requests, probes], [3, 1]);
  channel.submit = async () => {
    requests++;
    return { now: startAt - 3001, start: false };
  };
  assert.equal(await run(), 'missed');
  assert.deepEqual([requests, probes], [4, 1]);
  const bodies: object[] = [];
  channel.submit = async (path, body) => {
    if (path === '/v1/checks') return { now: startAt, start: true, enabled: true };
    bodies.push(body);
    if (bodies.length === 1) throw new TransientDeliveryError(1);
    return { state: 'duplicate', id: (body as { id: string }).id };
  };
  assert.equal(await run(), 'duplicate');
  assert.equal(probes, 2);
  assert.equal(bodies.length, 2);
  assert.deepEqual(bodies[0], bodies[1]);
});

test('Restoring an HTTP registration requires its exact opt-in and excludes protected hosts', async (t) => {
  const { store, settings } = await intakeFixture(t);
  const target = settings.targets[0]!;
  const url = 'http://gateway.example.com/health/ready';
  target.source = { ...ready, url };
  store.db.run('UPDATE source_registration SET source=?', [JSON.stringify(target.source)]);
  const check = () => validateSources(store.db.raw, store.config.secret, { monitoring: settings, hosts: [] });
  assert.throws(check);
  target.allowHttp = true;
  check();
  settings.bulletinHosts = ['gateway.example.com'];
  assert.throws(check);
});
