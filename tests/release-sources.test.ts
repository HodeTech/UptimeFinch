import { test } from 'node:test';
import assert from 'node:assert/strict';
import { release } from './support/release.ts';
import { seedMonitor } from './support/monitors.ts';

test('owner can open a source dashboard only for an approved page', async (t) => {
  const { store, signIn } = release(t);
  const user = await signIn('management', 'owner@one.test');
  seedMonitor(store, user.principal);
  assert.equal((await user.get('/sources?id=p')).status, 200);
  const other = await signIn('management', 'other@one.test');
  assert.equal((await other.get('/sources?id=p')).status, 403);
});

import { day, minute } from '../src/release/core.ts';
import { sha256Hex } from '../src/lib/crypto.ts';
import { formatUtc } from '../src/domain/time.ts';
import {
  cleanSources,
  currentTarget,
  registrations,
  sourceWork,
  validateSources,
  validateTargets,
  type SourceJob,
} from '../src/release/monitoring/sources.ts';
import type { Draft } from '../src/release/monitoring/sources-policy.ts';
import type { Registration, TargetPolicy } from '../src/release/monitoring/types.ts';

function probe(name: string): Registration['source'] {
  return {
    kind: 'probe',
    series: 'series-' + name,
    url: 'https://api.example.com/ready/' + name,
    targetRevision: 'rev-' + name,
    producers: { a: 'west-' + name, b: 'east-' + name },
  };
}
function traffic(name: string): Registration['source'] {
  return {
    kind: 'traffic',
    series: 'series-' + name,
    producer: 'exporter',
    targetRevision: 'rev-' + name,
    region: 'all',
  };
}

async function rehearsal(t: Parameters<typeof release>[0]) {
  const f = release(t),
    { store, signIn } = f;
  const owner = await signIn('management', 'owner@one.test');
  f.staff[1]!.monitorDomains = ['example.com'];
  const reviewer = await signIn('admin', 'bo@two.test');
  const seed = seedMonitor(store, owner.principal, {
    plan: 'launch',
    services: ['Web', 'API', 'Portal', 'Chat', 'Mail', 'Voice', 'Media'],
  });
  const { keys, page, binding } = seed,
    config = store.config.monitoring!;
  const from = store.now + 2 * minute;
  function propose(index: number, source: Registration['source'], expectedVersion = 0): Draft {
    const key = keys[index]!,
      map = 'map-seven',
      release = 'build-nine';
    const target: TargetPolicy = {
      key,
      page,
      binding,
      map,
      release,
      source,
      owner: 'platform',
      marker: 'ready',
      expires: from + minute,
    };
    config.targets.push(target);
    const writers = source.kind === 'probe' ? Object.entries(source.producers) : [[source.region, source.producer]];
    for (const [region, producer] of writers) {
      const grant = config.grants.find((g) => g.producer === producer);
      if (grant) grant.series.push(source.series);
      else
        config.grants.push({
          page,
          binding,
          audience: 'ingest.uptimefinch.com',
          series: [source.series],
          producer: producer!,
          from: store.now,
          expires: from + minute,
          digest: sha256Hex('bearer/' + producer),
          certificate: sha256Hex('cert/' + producer),
        });
      (config.diagnostics ??= []).push({
        key,
        page,
        binding,
        region: region as 'a' | 'b' | 'all',
        targetRevision: source.targetRevision,
        marker: target.marker,
        durationMs: 500,
        bytes: 40,
      });
    }
    return {
      version: '1.0',
      pageId: page,
      binding,
      serviceId: key,
      expectedVersion,
      effectiveFrom: formatUtc(from),
      map,
      release,
      source,
      dependsOn: [],
    };
  }
  const preview = (d: Draft | string) =>
    owner.post('/sources', { id: page, action: 'import', manifest: typeof d === 'string' ? d : JSON.stringify(d) });
  const latest = (d: Draft) =>
    store.db.get<SourceJob>('SELECT * FROM source_draft WHERE key=? ORDER BY version DESC LIMIT 1', [d.serviceId])!;
  const submit = async (d: Draft) => {
    const result = await preview(d);
    assert.equal(result.status, 200);
    const submitFields = hidden(await result.text(), 'submit');
    assert.equal((await owner.post('/sources', submitFields)).status, 303);
    return submitFields;
  };
  const approve = async (d: Draft) => {
    const id = latest(d).id;
    const v = await reviewer.get('/sources?id=p');
    assert.equal(v.status, 200);
    const approval = hidden(await v.text(), 'approve', id);
    assert.equal((await reviewer.post('/sources', approval)).status, 303);
    return approval;
  };
  return { ...f, ...seed, owner, reviewer, config, propose, from, preview, submit, approve, latest };
}
function hidden(html: string, action: string, id = ''): Record<string, string> {
  const f = html.match(/<form .*?<\/form>/gsu)?.find((x) => x.includes('value="' + action + '"') && x.includes(id));
  assert.ok(f, action + ' form');
  return {
    action,
    ...Object.fromEntries(
      [...f.matchAll(/type="hidden" name="(\w+)" value="([^"]*)"/gu)].map((m) => [
        m[1],
        m[2]!.replaceAll('&quot;', '"'),
      ])
    ),
  };
}

test('guided and JSON previews agree. At full capacity cut over producers exactly at T without touching public state', async (t) => {
  const {
    store,
    advance,
    config,
    owner,
    reviewer,
    keys,
    register,
    propose,
    from,
    preview,
    approve,
    latest,
    page,
    binding,
  } = await rehearsal(t);
  const prior = register(probe('old'));
  register(probe('beta'), { key: keys[1] });
  register(probe('gamma'), { key: keys[2] });
  const d = propose(0, probe('next'));
  validateTargets(config);
  const before = store.db.all('SELECT * FROM pages');
  const screen = await (await owner.get('/sources?id=p&lang=tr')).text();
  assert.match(screen, /<h1>Hizmet izleme<\/h1>/u);
  const option = screen.match(/<option value="([a-f0-9]+)"[^>]*>Web · HTTPS · a \+ b · series-next/u)![1]!;
  const guided = await owner.post('/sources', { action: 'preview', id: page, option, effectiveFrom: d.effectiveFrom });
  assert.equal(guided.status, 200);
  const form = hidden(await guided.text(), 'submit');
  const json = await (await preview(d)).text();
  assert.match(json, /3\/3 \(0\)/u);
  assert.equal(form.stamp, hidden(json, 'submit').stamp);
  assert.equal(latest(d), undefined);
  assert.deepEqual(store.db.all('SELECT * FROM pages'), before);
  for (let attempt = 0; attempt < 2; attempt++) assert.equal((await owner.post('/sources', form)).status, 303);
  assert.equal(latest(d).state, 'queued');
  assert.equal((await owner.post('/sources', { ...form, stamp: 'stale' })).status, 409);
  assert.equal(sourceWork(store), 'passed');
  assert.equal(sourceWork(store), 'idle');
  assert.equal(latest(d).expires, store.now + 10 * minute);
  const approval = await approve(d);
  assert.equal((await reviewer.post('/sources', approval)).status, 303);
  assert.equal(latest(d).state, 'approved');
  assert.equal(sourceWork(store), 'idle');
  advance(2 * minute);
  assert.equal(currentTarget(store, prior, from), false);
  assert.equal(currentTarget(store, prior, from - 1), true);
  assert.equal(sourceWork(store), 'active');
  const beforeT = registrations(store, page, binding, from - 1).find((x) => x.key === keys[0])!;
  assert.deepEqual(beforeT, { ...prior, to: from });
  const active = registrations(store, page, binding, from);
  assert.equal(active.length, 3);
  const live = active.find((x) => x.key === keys[0])!;
  assert.deepEqual(live.source, d.source);
  assert.ok(currentTarget(store, live, from));
  assert.equal(currentTarget(store, prior, from), false);
  assert.equal(latest(d).state, 'active');
  assert.deepEqual(store.db.all('SELECT * FROM pages'), before);
  for (const table of ['observation', 'usage_entry', 'publication_event', 'investigation'])
    assert.equal(store.db.get('SELECT 1 FROM ' + table), undefined);
  validateSources(store.db.raw);
  config.targets.at(-1)!.marker = 'changed';
  assert.equal(currentTarget(store, live), false);
  store.db.run("UPDATE source_registration SET series='invalid' WHERE ends IS NOT NULL");
  assert.throws(() => validateSources(store.db.raw));
});

test('two simultaneous additions to a Launch page with two targets leave one on hold', async (t) => {
  const { store, register, keys, propose, submit, approve, advance, page, binding } = await rehearsal(t);
  register(probe('one'));
  register(probe('two'), { key: keys[1] });
  const requests = [propose(2, probe('three')), propose(3, probe('four'))];
  await Promise.all(requests.map(submit));
  for (const _ of requests) assert.equal(sourceWork(store), 'passed');
  await Promise.all(requests.map(approve));
  advance(2 * minute);
  assert.equal(sourceWork(store), 'active');
  assert.equal(sourceWork(store), 'held');
  assert.equal(registrations(store, page, binding, store.now).length, 3);
  assert.equal(sourceWork(store), 'idle');
});

test('target edits supersede evidence and deny stale approvals and withdrawn staff', async (t) => {
  const { store, staff, owner, reviewer, propose, submit, latest, approve, advance } = await rehearsal(t);
  const one = propose(0, probe('old'));
  await submit(one);
  assert.equal(sourceWork(store), 'passed');
  const stale = hidden(await (await reviewer.get('/sources?id=p')).text(), 'approve');
  const two = propose(0, probe('edited'), 1);
  await submit(two);
  assert.equal(latest(two).tested, null);
  assert.equal((await reviewer.post('/sources', stale)).status, 409);
  assert.equal((await owner.post('/sources', stale)).status, 403);
  assert.equal(sourceWork(store), 'passed');
  const approval = await approve(two);
  staff[1]!.monitorDomains = [];
  assert.equal((await reviewer.post('/sources', approval)).status, 403);
  advance(2 * minute);
  assert.equal(sourceWork(store), 'held');
  assert.equal(store.db.get('SELECT 1 FROM source_registration'), undefined);
  assert.equal(store.db.get('SELECT 1 FROM m1_cursor'), undefined);
});

test('stale credentials, policy drift, absent diagnostics and wrong markers cannot establish evidence', async (t) => {
  const { store, config, propose, submit, approve, advance, latest } = await rehearsal(t);
  const a = propose(0, probe('one')),
    b = propose(1, traffic('two')),
    c = propose(2, traffic('three')),
    d = propose(3, probe('four'));
  await submit(a);
  config.diagnostics![0]!.marker = 'wrong';
  assert.equal(sourceWork(store), 'failed');
  assert.equal(latest(a).result, 'mismatch');
  await submit(b);
  config.diagnostics!.splice(2, 1);
  assert.equal(sourceWork(store), 'failed');
  assert.equal(latest(b).result, 'unavailable');
  for (const request of [c, d]) {
    await submit(request);
    assert.equal(sourceWork(store), 'passed');
    await approve(request);
  }
  config.grants.find((g) => g.producer === 'exporter')!.revoked = store.now;
  config.targets[3]!.expires = store.now + minute;
  advance(2 * minute);
  assert.equal(sourceWork(store), 'held');
  assert.equal(sourceWork(store), 'held');
  assert.equal(store.db.get('SELECT 1 FROM source_registration'), undefined);
});
test('strict import, endpoint scope, duplicate keys, inactive dependencies and stale credentials', async (t) => {
  const { store, propose, preview, keys, config, staff, signIn, owner } = await rehearsal(t);
  const d = propose(0, probe('safe'));
  for (const [payload, status] of [
    [JSON.stringify(d).replace('"source":', '"so\\u0075rce":{},"source":'), 400],
    ['{', 400],
    [JSON.stringify(d).padEnd(65537), 413],
    [{ ...d, extra: 'field' }, 422],
    [{ ...d, version: '1.1' }, 422],
    [{ ...d, binding: 9 }, 403],
    [{ ...d, pageId: 'foreign' }, 403],
    [{ ...d, expectedVersion: 1 }, 409],
    [{ ...d, dependsOn: [keys[0]] }, 422],
    [{ ...d, dependsOn: [keys[1]] }, 422],
    [{ ...d, dependsOn: [keys[1], keys[1]] }, 422],
    [{ ...d, serviceId: 'retired' }, 422],
    [{ ...d, effectiveFrom: '2026-12-21T00:00:01Z' }, 422],
    [{ ...d, effectiveFrom: formatUtc(store.now) }, 409],
    ...[
      'http://api.example.com',
      'https://status.example.com/',
      'https://127.0.0.1/',
      'https://a.example:1234/',
      'https://api.example.com/outside',
      'https://api.example.com/?private=never-echo',
    ].map((url) => [{ ...d, source: { ...d.source, url } }, 422]),
  ]) {
    const result = await preview(payload as Draft);
    assert.equal(result.status, status);
    assert.doesNotMatch(await result.text(), /never-echo/u);
  }
  assert.equal((await preview(JSON.stringify(d).padEnd(65536))).status, 200);
  assert.equal(
    (await owner.post('/sources', { id: 'p', action: 'import', manifest: JSON.stringify(d), csrf: 'bad' })).status,
    403
  );
  staff[0]!.monitorDomains = ['other.test'];
  const wrong = await signIn('admin', 'alice@one.test');
  assert.equal((await wrong.get('/sources?id=p')).status, 403);
  assert.doesNotMatch(await (await wrong.get('/sources')).text(), /status.example.com/u);
  assert.equal(store.db.get('SELECT 1 FROM source_draft'), undefined);
  config.targets.push(config.targets[0]!);
  assert.throws(() => validateTargets(config));
});

test('manual cutover closes the old interval, retains history, and rejects an occupied live slot', async (t) => {
  const { store, register, keys, from, page, binding, submit, approve, advance } = await rehearsal(t);
  register(probe('first'));
  const prior = register(probe('second'), { key: keys[1] });
  for (const key of keys.slice(0, 2)) {
    const manual: Draft = {
      version: '1.0',
      pageId: page,
      binding,
      serviceId: key,
      source: { kind: 'manual' },
      expectedVersion: 0,
      map: 'manual',
      release: 'manual',
      dependsOn: [],
      effectiveFrom: formatUtc(from),
    };
    await submit(manual);
    assert.equal(sourceWork(store), 'passed');
    await approve(manual);
  }
  store.db.run(
    `INSERT INTO observer_run(page,binding,series,slot,region,registration,producer,heartbeat,started)
  VALUES(?,?,?,?,'a',?,'west-second',?,?)`,
    [page, binding, prior.source.series, from, prior.revision, from, from]
  );
  advance(2 * minute);
  assert.deepEqual([sourceWork(store), sourceWork(store)].sort(), ['active', 'held']);
  assert.deepEqual(registrations(store, page, binding, from), [prior]);
  assert.equal(registrations(store, page, binding, from - 1).length, 2);
  validateSources(store.db.raw);
});

test('aggregate capacity, dependency closure and suspended authority survive independent changes', async (t) => {
  const { store, register, keys, propose, preview, binding, page, advance } = await rehearsal(t);
  const regs = keys.slice(0, 5).map((key, index) => register(traffic('n' + index), { key }));
  const full = await preview(propose(5, traffic('extra')));
  assert.equal(full.status, 409);
  assert.match(await full.text(), /source.quota/u);
  const first = regs[0]!;
  assert.equal(currentTarget(store, first, store.now), true);
  advance(minute);
  store.db.run('UPDATE service SET retiredAt=? WHERE page=? AND publicKey=?', [store.now, page, first.key]);
  assert.equal(currentTarget(store, first, store.now), false);
  assert.equal(registrations(store, page, binding, store.now).length, 4);
  assert.equal(registrations(store, page, binding, store.now - minute).length, 5);
  const d = propose(5, traffic('fresh'));
  assert.equal((await preview({ ...d, dependsOn: [first.key] })).status, 422);
  assert.equal((await preview({ ...d, dependsOn: [regs[1]!.key] })).status, 200);
  store.db.run("UPDATE pages SET proof='replacement'");
  assert.equal(currentTarget(store, regs[1]!, store.now), false);
  assert.equal((await preview(d)).status, 403);
});
test('changing a target within the same series requires a new wire map and preserves safe JSON on conflict', async (t) => {
  const { register, preview, propose, config } = await rehearsal(t);
  const original = probe('one');
  register(original);
  const draft = propose(0, { ...probe('two'), series: original.series });
  const response = await preview(draft);
  assert.equal(response.status, 409);
  assert.match(await response.text(), /name="manifest" required>[^<]+rev-two/u);
  draft.map = 'map-eight';
  config.targets.at(-1)!.map = draft.map;
  assert.equal((await preview(draft)).status, 200);
});

test('a shared gateway stays registered until its dependents are removed', async (t) => {
  const { store, signIn } = release(t);
  const user = await signIn('management', 'owner@one.test');
  const { keys, register } = seedMonitor(store, user.principal, { services: ['Web', 'API', 'Mail'] });
  for (const [i, series] of ['web', 'api', 'mail'].entries())
    register(
      { kind: 'traffic', series, region: 'all', targetRevision: 'map-v1', producer: 'exporter' },
      { key: keys[i], dependsOn: i ? [keys[0]!] : [] }
    );
  const response = await user.post('/manage', {
    id: 'p',
    version: '1',
    title: 'Example',
    host: 'status.example.com',
    plan: 'team',
    color: 'forest',
    action: 'settings',
    services: 'API\nMail',
    primary: 'en',
    show_en: 'on',
    show_tr: 'on',
  });
  assert.equal(response.status, 422);
  assert.match(await response.text(), /Remove monitoring dependencies/);
  assert.equal(store.db.get('SELECT 1 FROM service WHERE retiredAt IS NOT NULL'), undefined);
});

import { issue } from './release-intake-fixture.ts';
import { evaluateOne } from '../src/release/monitoring/evaluate.ts';
import { load, vote } from './release-evaluate-fixture.ts';
import { projection } from '../src/release/reader-data/projection.ts';

test('approving a near manual cutover expires the existing file and the next generation drops the vote on time', async (t) => {
  const { store, page, binding, register, config, submit, approve, advance } = await rehearsal(t);
  const start = store.now,
    source = probe('first');
  if (source.kind !== 'probe') throw Error('expected probe');
  const a = register(source);
  for (const writer of Object.values(source.producers))
    config.grants.push(issue(page, binding, writer, source.series, start).grant);
  load(store, [vote(a, start, 'a'), vote(a, start, 'b')]);
  advance(120001);
  evaluateOne(store);
  const effective = start + 3 * minute;
  const d: Draft = {
    version: '1.0',
    pageId: page,
    binding,
    serviceId: a.key,
    expectedVersion: 0,
    effectiveFrom: formatUtc(effective),
    map: 'manual',
    release: 'manual',
    source: { kind: 'manual' },
    dependsOn: [],
  };
  const invalidated: string[] = [];
  store.invalidateProjection = (h) => invalidated.push(h);
  store.db.run('UPDATE pages SET dirty=0');
  await submit(d);
  assert.equal(sourceWork(store), 'passed');
  assert.deepEqual(invalidated, []);
  await approve(d);
  assert.deepEqual(invalidated, ['status.example.com']);
  assert.ok(store.db.get('SELECT 1 FROM pages WHERE dirty=1'));
  const data = projection(store, page, binding, ['en', 'tr'], 'launch');
  assert.equal(data.live[0]?.state, 'operational');
  assert.equal(data.transitions?.[0]?.at, effective);
  assert.equal(data.transitions?.[0]?.items[0]?.state, 'unknown');
});

test('same-scope downgrade allows a net reduction despite both quotas still being exceeded', async (t) => {
  const { store, keys, register, from, page, binding, preview, propose, owner } = await rehearsal(t);
  for (let n = 0; n < 5; n++) register(probe('p' + n), { key: keys[n] });
  const other = seedMonitor(store, owner.principal, {
    page: 'other',
    plan: 'launch',
    services: ['One', 'Two', 'Three', 'Four', 'Five', 'Six'],
  });
  other.keys.forEach((key, n) => other.register(traffic('x' + n), { key }));
  const manual: Draft = {
    version: '1.0',
    pageId: page,
    binding,
    serviceId: keys[0]!,
    expectedVersion: 0,
    effectiveFrom: formatUtc(from),
    map: 'manual',
    release: 'manual',
    source: { kind: 'manual' },
    dependsOn: [],
  };
  assert.equal((await preview(manual)).status, 200);
  assert.equal((await preview(propose(0, probe('safe')))).status, 200);
  assert.equal((await preview(propose(5, traffic('overflow')))).status, 409);
  assert.equal((await preview(propose(5, probe('overflow-probe')))).status, 409);
});
test('a manual transition can retire one of two now protected probes without changing the other', async (t) => {
  const { store, page, binding, keys, from, register, config, submit, approve, advance } = await rehearsal(t);
  register(probe('first'));
  const retained = register(probe('second'), { key: keys[1] });
  config.targets = [];
  config.bulletinHosts = ['api.example.com'];
  const manual: Draft = {
    version: '1.0',
    pageId: page,
    binding,
    serviceId: keys[0]!,
    expectedVersion: 0,
    effectiveFrom: formatUtc(from),
    map: 'manual',
    release: 'manual',
    source: { kind: 'manual' },
    dependsOn: [],
  };
  await submit(manual);
  assert.equal(sourceWork(store), 'passed');
  await approve(manual);
  advance(2 * minute);
  assert.equal(sourceWork(store), 'active');
  assert.equal(registrations(store, page, binding, from - 1).length, 2);
  assert.deepEqual(registrations(store, page, binding, from), [retained]);
  assert.equal(currentTarget(store, retained), false);
});
test('the source checker rejects status and independent bulletin targets, duplicate diagnostics and oversized requests', async (t) => {
  const { config, preview, propose, owner, request } = await rehearsal(t);
  const d = propose(0, probe('safe'));
  config.bulletinHosts = ['api.example.com'];
  assert.throws(() => validateTargets(config));
  assert.equal((await preview(d)).status, 422);
  config.bulletinHosts = [];
  assert.throws(() => validateTargets(config, ['api.example.com']));
  config.diagnostics!.push(config.diagnostics![0]!);
  assert.throws(() => validateTargets(config));
  const response = await preview(JSON.stringify(d).padEnd(65537));
  assert.equal(response.status, 413);
  assert.match(await response.text(), /aria-describedby="source-error".*name="manifest"/u);
  assert.equal(
    (
      await request(
        'management',
        '/sources',
        { action: 'import', manifest: JSON.stringify(d), id: 'p', csrf: owner.csrf },
        owner.token,
        { origin: 'https://other.test' }
      )
    ).status,
    403
  );
});
test('activation proof uses a single clock, expires, and approval checks the five-minute session boundary', async (t) => {
  const { store, propose, submit, latest, reviewer, advance, signIn, config } = await rehearsal(t);
  const d = propose(0, probe('one'));
  d.effectiveFrom = formatUtc(store.now + 9 * minute);
  config.targets[0]!.expires = store.now + 12 * minute;
  for (const g of config.grants) g.expires = store.now + 12 * minute;
  await submit(d);
  let drift = 0;
  Object.defineProperty(store, 'now', { configurable: true, get: () => store.clock() + drift++ });
  assert.equal(sourceWork(store), 'passed');
  const proof = latest(d);
  assert.equal(proof.expires, proof.tested! + 10 * minute);
  Reflect.deleteProperty(store, 'now');
  const html = await (await reviewer.get('/sources?id=p')).text();
  const form = hidden(html, 'approve');
  assert.match(html, /api\.example\.com\/ready\/one.*west-one/u);
  advance(5 * minute);
  const stale = await reviewer.post('/sources', form);
  assert.equal(stale.status, 403);
  assert.match(await stale.text(), /five minutes/u);
  advance(proof.expires! - store.now);
  const fresh = await signIn('admin', 'bo@two.test');
  assert.equal((await fresh.post('/sources', { ...form, csrf: fresh.csrf })).status, 409);
  assert.equal(latest(d).state, 'passed');
});
test('concurrent drafts share a version fence, failed cutover refreshes the projection, old commands expire', async (t) => {
  const { store, propose, submit, preview, latest, approve, owner, advance, staff } = await rehearsal(t);
  const a = propose(0, probe('one')),
    b = propose(0, probe('two'));
  const stale = hidden(await (await preview(b)).text(), 'submit');
  await submit(a);
  assert.equal((await owner.post('/sources', stale)).status, 409);
  assert.equal(sourceWork(store), 'passed');
  const invalidated: string[] = [];
  store.invalidateProjection = (host) => invalidated.push(host);
  await approve(a);
  store.db.run('UPDATE pages SET dirty=0');
  staff[1]!.monitorDomains = [];
  advance(2 * minute);
  assert.equal(sourceWork(store), 'held');
  assert.equal(latest(a).holdReason, 'authority');
  assert.equal(invalidated.length, 2);
  assert.ok(store.db.get('SELECT 1 FROM pages WHERE dirty=1'));
  validateSources(store.db.raw, store.config.secret);
  assert.throws(() => validateSources(store.db.raw, 'incorrect'));
  advance(91 * day);
  cleanSources(store);
  assert.equal(store.db.get('SELECT * FROM source_command'), undefined);
  assert.equal(store.db.get('SELECT * FROM source_draft'), undefined);
  assert.ok(store.db.get('SELECT 1 FROM source_version WHERE version=1'));
});
test('source change requests debit a rolling per-actor budget before parsing', async (t) => {
  const { store, owner, preview, propose, advance } = await rehearsal(t);
  const d = propose(0, probe('one'));
  store.db.run(
    "WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n WHERE i<119) INSERT INTO monitoring_attempt SELECT ?,'sources',? FROM n",
    [owner.principal, store.now]
  );
  assert.equal((await preview('{')).status, 400);
  assert.equal((await preview(d)).status, 429);
  advance(minute);
  assert.equal((await preview(d)).status, 200);
});

test('offline review rejects cyclic and unknown graph edges and active drafts detached from the approved mapping', async (t) => {
  const { store, register, propose, submit, approve, advance, keys } = await rehearsal(t);
  const a = register(traffic('first'));
  const b = register(traffic('second'), { key: keys[1], dependsOn: [a.key] });
  const d = propose(2, probe('last'));
  await submit(d);
  assert.equal(sourceWork(store), 'passed');
  await approve(d);
  advance(2 * minute);
  assert.equal(sourceWork(store), 'active');
  const verify = () => validateSources(store.db.raw, store.config.secret);
  verify();
  for (const dep of ['missing', b.key]) {
    store.db.run('UPDATE source_registration SET dependsOn=? WHERE key=?', [JSON.stringify([dep]), a.key]);
    assert.throws(verify);
  }
  store.db.run("UPDATE source_registration SET dependsOn='[]' WHERE key=?", [a.key]);
  verify();
  store.db.run("UPDATE source_registration SET release='different' WHERE key=?", [keys[2]!]);
  assert.throws(verify);
});

test('retiring or detaching an open registration starts retention without deleting referenced evidence', async (t) => {
  for (const sql of ["UPDATE pages SET proof='next'", 'UPDATE service SET retiredAt=1']) {
    const { store, register, advance } = await rehearsal(t);
    const row = register(probe('one'));
    load(store, [vote(row, store.now, 'a')]);
    store.db.run(sql);
    cleanSources(store);
    assert.ok(store.db.get('SELECT 1 FROM source_registration WHERE ends IS NOT NULL'));
    advance(401 * day);
    cleanSources(store);
    assert.ok(store.db.get('SELECT 1 FROM source_registration'));
    store.db.run('DELETE FROM m1_dirty');
    store.db.run('DELETE FROM observation');
    cleanSources(store);
    assert.equal(store.db.get('SELECT 1 FROM source_registration'), undefined);
  }
});

test('the guided source editor opens on the active policy with existing dependencies and synthetic JSON examples', async (t) => {
  const { register, keys, owner, propose } = await rehearsal(t);
  propose(0, probe('first-option'));
  const root = register(traffic('gateway'), { key: keys[1] });
  register(probe('current'), { dependsOn: [root.key] });
  const page = await (await owner.get('/sources?id=p')).text();
  assert.match(page, /selected>Web · HTTPS .*?series-current/u);
  assert.ok(page.includes('value="' + root.key + '" checked'));
  assert.match(page, /example-a/u);
  assert.doesNotMatch(page, /west-current|ready\/first-option/u);
  assert.match(page, /name="url0" value="https:\/\/api.example.com\/ready\/current"/u);
  assert.doesNotMatch(page.split('readonly>')[1]!.split('</textarea>')[0]!, /ready\/current/u);
});

test('An owner can request a connection before provisioning, receive a correction and withdraw without dispatch', async (t) => {
  const { store, owner, reviewer, keys, config, signIn } = await rehearsal(t);
  delete store.config.monitoring;
  const read = async (user = owner) => (await user.get('/sources?id=p')).text();
  const initial = await read();
  const key = keys[0]!;
  const post = {
    ...hidden(initial, 'request', key),
    kind0: 'check',
    url0: 'https://api.example.com/status',
    marker0: 'ok',
  };
  const other = await signIn('management', 'other@one.test');
  assert.equal((await other.post('/sources', { ...post, csrf: other.csrf })).status, 403);
  assert.equal((await owner.post('/sources', { ...post, csrf: 'missing' })).status, 403);
  for (const url0 of [
    'https://api.example.com/?token=never-enter',
    'https://status.example.com',
    'https://api.example.org',
    'https://127.0.0.1/check',
    'https://api.example.com:4000/ready',
  ]) {
    const failed = await owner.post('/sources', { ...post, url0 });
    assert.equal(failed.status, 422, url0);
    assert.doesNotMatch(await failed.text(), /never-enter/u);
  }
  assert.equal((await owner.post('/sources', post)).status, 303);
  assert.equal((await owner.post('/sources', post)).status, 409);
  const overview = async () => (await owner.get('/')).text();
  const home = await overview();
  assert.match(home, /Monitoring · 1 request/u);
  assert.ok(!home.includes(post.url0));
  const guide = await (await owner.get('/help?topic=monitoring')).text();
  assert.match(guide, /Automatic monitoring and connections/u);
  assert.match(guide, /href="\/sources\?lang=en"/u);
  const review = await read(reviewer);
  assert.ok(review.includes(post.url0));
  const back = { ...hidden(review, 'return-request', key), reason: 'predicate' };
  assert.equal((await owner.post('/sources', { ...back, csrf: owner.csrf })).status, 403);
  assert.equal((await reviewer.post('/sources', back)).status, 303);
  const edit = await read();
  assert.match(edit, /Changes requested/u);
  assert.ok(edit.includes('value="ok"'));
  const change = { ...hidden(edit, 'request', key), kind0: 'counter', series0: 'api', region0: 'b' };
  assert.equal((await owner.post('/sources', change)).status, 303);
  assert.equal((await reviewer.post('/sources', back)).status, 409);
  const next = await read();
  assert.match(next, /api · Region B/u);
  assert.equal((await owner.post('/sources', { ...change, ...hidden(next, 'request', keys[1]!) })).status, 422);
  assert.equal((await owner.post('/sources', hidden(next, 'withdraw-request', key))).status, 303);
  assert.doesNotMatch(await overview(), /Monitoring · 1 request/u);
  assert.equal((await owner.post('/sources', post)).status, 409);
  assert.equal(store.db.get('SELECT 1 FROM monitor_request WHERE payload IS NOT NULL'), undefined);
  assert.equal(store.db.get('SELECT 1 FROM source_draft'), undefined);
  assert.equal(store.db.get('SELECT 1 FROM source_registration'), undefined);
  assert.equal(config.targets.length, 0);
});

test('The exact approved policy can start a test. Edits revoke stale previews and cancel scheduled changes, leaving live data alone', async (t) => {
  const { owner, store, keys, propose, preview, advance, approve, register, latest, binding, page } =
    await rehearsal(t);
  const live = register(probe('original'));
  const d = propose(0, probe('new'));
  const screen = async () => (await owner.get('/sources?id=p')).text();
  const old = hidden(await (await preview(d)).text(), 'submit');
  const request = async () =>
    owner.post('/sources', {
      ...hidden(await screen(), 'request', keys[0]!),
      kind0: 'check',
      url0: 'https://api.example.com/ready/new',
      marker0: 'ready',
    });
  assert.equal((await request()).status, 303);
  assert.equal((await owner.post('/sources', old)).status, 409);
  const form = hidden(await screen(), 'preview');
  const next = await owner.post('/sources', form);
  assert.equal(next.status, 200);
  assert.equal((await owner.post('/sources', hidden(await next.text(), 'submit'))).status, 303);
  assert.equal(sourceWork(store), 'passed');
  await approve(d);
  assert.equal(latest(d).state, 'approved');
  assert.equal((await owner.post('/sources', hidden(await screen(), 'withdraw-request'))).status, 303);
  assert.equal(latest(d).state, 'superseded');
  advance(2 * minute);
  assert.equal(sourceWork(store), 'idle');
  assert.deepEqual(registrations(store, page, binding, store.now), [live]);
});

test('Successful activation clears only the matching private request', async (t) => {
  const { owner, store, keys, propose, advance, approve } = await rehearsal(t);
  const key = keys[0]!;
  const d = propose(0, traffic('stats'));
  const read = async () => (await owner.get('/sources?id=p')).text();
  assert.equal(
    (
      await owner.post('/sources', {
        ...hidden(await read(), 'request', key),
        kind0: 'counter',
        series0: 'series-stats',
        region0: 'all',
      })
    ).status,
    303
  );
  const preview = await owner.post('/sources', hidden(await read(), 'preview'));
  assert.equal(preview.status, 200);
  assert.equal((await owner.post('/sources', hidden(await preview.text(), 'submit'))).status, 303);
  assert.equal(
    (
      await owner.post('/sources', {
        ...hidden(await read(), 'request', keys[1]!),
        kind0: 'check',
        url0: 'https://api.example.com/check',
      })
    ).status,
    303
  );
  assert.equal(sourceWork(store), 'passed');
  await approve(d);
  advance(2 * minute);
  assert.equal(sourceWork(store), 'active');
  assert.deepEqual(
    store.db.all<{ key: string }>('SELECT key FROM monitor_request WHERE payload IS NOT NULL').map((r) => r.key),
    [keys[1]]
  );
  assert.match(await read(), /Waiting for data/u);
});

test('Connection requests respect remaining plan capacity without double-counting a replacement', async (t) => {
  const { owner, keys, register } = await rehearsal(t);
  register(probe('first'));
  register(probe('second'), { key: keys[1] });
  const read = async () => (await owner.get('/sources?id=p')).text();
  const request = async (n: number) =>
    owner.post('/sources', {
      ...hidden(await read(), 'request', keys[n]!),
      kind0: 'check',
      url0: 'https://api.example.com/ready/' + n,
    });
  assert.equal((await request(2)).status, 303);
  assert.equal((await request(3)).status, 422);
  assert.equal((await request(0)).status, 303);
});
test('pending monitoring additions share platform capacity across pages', async (t) => {
  const { owner, store, keys, register } = await rehearsal(t);
  register(probe('one'));
  register(probe('two'), { key: keys[1] });
  const other = seedMonitor(store, owner.principal, { page: 'q', plan: 'launch' });
  const request = async (id: string, key: string) =>
    owner.post('/sources', {
      ...hidden(await (await owner.get('/sources?id=' + id)).text(), 'request', key),
      kind0: 'check',
      url0: 'https://api.example.com/' + id,
    });
  assert.equal((await request('q', other.keys[0]!)).status, 303);
  assert.equal((await request('p', keys[2]!)).status, 422);
  assert.equal((await request('p', keys[0]!)).status, 303);
});
