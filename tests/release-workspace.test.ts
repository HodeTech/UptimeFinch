import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { release } from './support/release.ts';
import { validateRequestStore } from '../src/release/monitoring/requests.ts';
import { seedMonitor } from './support/monitors.ts';
import { identity, services, synchronize } from '../src/release/identity.ts';
import { bucket, gateway, load, traffic, vote } from './release-evaluate-fixture.ts';
import { cleanHistory, evaluateOne, validateEvaluation } from '../src/release/monitoring/evaluate.ts';
import { currentTarget } from '../src/release/monitoring/sources-policy.ts';
import { day, minute } from '../src/release/core.ts';
import { reader } from './support/reader.ts';
import { locales } from '../src/release/public.ts';
import { getPage, publishOne, refreshOne, validate } from '../src/release/publication.ts';
import { gauges } from '../src/release/diagnostics.ts';
import { deliver } from '../src/release/mail.ts';
const setup = {
  version: 1,
  title: 'Acme',
  plan: 'team',
  color: 'forest',
  primary: 'en',
  services: ['API', 'Web'],
  languages: ['en', 'tr'],
  host: 'status.example.com',
};
function get(text: string, key: string) {
  const value = new RegExp('name="' + key + '" value="([^"]*)"', 'u').exec(text)?.[1];
  assert.ok(value !== undefined, key);
  return value;
}
async function workspace(t: TestContext) {
  const env = release(t),
    { store, signIn } = env,
    { db } = store;
  const owner = await signIn('management', 'owner@one.test'),
    reviewer = await signIn('admin', 'alice@one.test'),
    operator = await signIn('admin', 'bo@two.test');
  store.config.hosts = [
    setup.host,
    'status.second.example.org',
    'status.example.org',
    'other.example.com',
    'status.example.net',
  ];
  store.config.prove = async () => true;
  async function apply(host = setup.host, actor = owner, id = '', version = '0') {
    const document = JSON.stringify({ ...setup, host });
    const result = await actor.post('/setup', { action: 'import', document, id, version });
    assert.equal(result.status, 200);
    const stamp = get(await result.text(), 'stamp');
    const response = await actor.post('/setup', { action: 'submit', document, id, version, stamp });
    assert.equal(response.status, 303);
    return new URL(response.headers.get('location')!, 'https://example.com').searchParams.get('id')!;
  }
  const marker = async (user: typeof reviewer, id: string) =>
    get(await (await user.get('/reviews?id=' + id)).text(), 'expectedVote');
  const approve = async (id: string, version = '1') => {
    const fields = { action: 'approve', id, version };
    const first = await reviewer.post('/reviews', { ...fields, expectedVote: await marker(reviewer, id) });
    if (first.status !== 303) return first;
    assert.equal(getPage(store, id).r.state, 'submitted');
    return operator.post('/reviews', { ...fields, expectedVote: await marker(operator, id) });
  };
  const activate = async (host = setup.host, actor = owner) => {
    const id = await apply(host, actor);
    assert.equal((await approve(id)).status, 303);
    return id;
  };
  return { ...env, owner, reviewer, operator, db, apply, approve, activate, marker };
}
async function reviewLanguages(owner: Awaited<ReturnType<typeof workspace>>['owner'], id: string, enabled: string[]) {
  const screen = async () => (await owner.get('/languages?id=' + id)).text();
  const base = (html: string) => ({
    id,
    claim: get(html, 'claim'),
    expectedRevision: get(html, 'expectedRevision'),
    operation: get(html, 'operation'),
  });
  const flags = (prefix: string) => Object.fromEntries(enabled.map((l) => [prefix + l, 'on']));
  assert.equal(
    (await owner.post('/languages', {
      ...base(await screen()),
      action: 'draft',
      primary: 'en',
      ...flags('show_'),
      ...flags('share_'),
    })).status,
    303
  );
  return async () => {
    const html = await screen();
    return owner.post('/languages', {
      ...base(html),
      action: 'apply',
      preview: get(html, 'preview'),
      ...flags('review_'),
    });
  };
}
test('strict setup, independent review, revalidation and platform terms survive changes of account', async (t) => {
  const { owner, reviewer, apply, approve, db, store, signIn } = await workspace(t);
  for (const plan of ['launch', 'team', 'scale'])
    assert.deepEqual(validate({ ...setup, languages: locales, plan }).settings.languages, locales);
  for (const input of [
    { services: ['API', 'api'] },
    { host: 'other.uptimefinch.com' },
    { host: 'example.com' },
    { host: 'localhost' },
    { primary: 'fr' },
    { languages: ['en', 'en'] },
    { services: [null] },
    { color: '<b>' },
    { bad: 1 },
  ]) {
    assert.throws(() => validate({ ...setup, ...input }));
  }
  assert.equal(
    (
      await owner.post('/setup', {
        action: 'import',
        document: '{"host":"status.example.com","host":"status.example.org"}',
      })
    ).status,
    422
  );
  const fields = { ...setup, version: '0', services: 'API', languages: '', show_en: 'on', action: 'preview' };
  assert.equal((await owner.post('/setup', fields)).status, 200);
  const id = await apply();
  assert.equal((await owner.post('/manage', { id, version: '1', action: 'publish' })).status, 403);
  assert.equal(
    (await reviewer.post('/reviews', { id, version: '1', action: 'changes', reason: 'Please check the name' })).status,
    303
  );
  assert.match(await (await owner.get('/page?id=' + id)).text(), /check the name/u);
  await apply(setup.host, owner, id, '2');
  assert.equal((await approve(id)).status, 409);
  store.config.prove = async () => false;
  assert.equal((await approve(id, '3')).status, 422);
  store.config.prove = async () => true;
  assert.equal((await approve(id, '3')).status, 303);
  assert.equal(await deliver(store, async () => 'accepted'), 'canceled');
  assert.equal(
    await deliver(store, async (_, body) => {
      assert.match(body, /owner@one.test/u);
      return 'accepted';
    }),
    'accepted'
  );
  const customer = await signIn('management', 'other@one.test');
  assert.equal((await customer.get('/page?id=' + id)).status, 403);
  const blocked = await customer.post('/setup', {
    action: 'import',
    document: JSON.stringify({ ...setup, host: 'other.example.com' }),
  });
  assert.equal(blocked.status, 422);
  assert.match(await blocked.text(), /domain in your invitation/u);
  assert.equal(db.all('SELECT 1 FROM platforms').length, 1);
  assert.equal(getPage(store, id).contract?.trialEnd, store.now + 15 * day);
});
test('review captures one trial instant and a damaged setup cannot block withdrawal', async (t) => {
  const { activate, store } = await workspace(t);
  let instant = store.now;
  Object.defineProperty(store, 'clock', { value: () => ++instant });
  const id = await activate();
  assert.equal(
    store.db.get<{ duration: number }>(
      'SELECT trialEnd-started AS duration FROM platforms JOIN trial_history USING(domain)'
    )?.duration,
    15 * day
  );
  const dir = mkdtempSync(tmpdir() + '/uf-');
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  assert.ok(publishOne(store, dir));
  const file = dir + '/' + setup.host + '.json';
  assert.ok(readFileSync(file, 'utf8'));
  store.db.run("UPDATE pages SET settings='{' WHERE id=?", [id]);
  instant += 11 * minute;
  store.config.prove = async () => false;
  assert.equal(await refreshOne(store), 'unconfirmed');
  assert.ok(publishOne(store, dir));
  assert.throws(() => readFileSync(file), { code: 'ENOENT' });
});
test('a recoverable setup error keeps the existing page, draft and correction field on language change', async (t) => {
  const { apply, owner } = await workspace(t);
  const id = await apply();
  const fields = {
    id,
    version: '1',
    action: 'preview',
    plan: 'team',
    host: setup.host,
    title: 'Retained draft',
    services: 'API\nAPI',
    show_en: 'on',
    primary: 'en',
    color: 'forest',
  };
  const result = await owner.post('/setup?lang=tr', fields);
  assert.equal(result.status, 422);
  const text = await result.text();
  assert.match(text, /farklı hizmet adları/u);
  assert.match(text, /name="services" aria-invalid="true" aria-describedby="setup-error service-help service-limit"/u);
  const form = text.split('action="/setup?lang=en">')[1]!.split('</form>')[0]!;
  assert.equal(get(form, 'id'), id);
  assert.equal(get(form, 'title'), fields.title);
  assert.equal(get(form, 'version'), '1');
  assert.equal(get(form, 'services'), fields.services);
  const translated = await owner.post('/setup?lang=en', { ...fields, action: 'translate', retry: get(form, 'retry') });
  assert.equal(translated.status, 422);
  assert.match(await translated.text(), /unique service names/u);
  const corrected = await owner.post('/setup?lang=en', {
    ...fields,
    services: 'API',
    action: 'translate',
    retry: 'preview',
  });
  assert.equal(corrected.status, 200);
  assert.doesNotMatch(await corrected.text(), /role="alert"|value="submit"/u);
  const invalidJSON = await owner.post('/setup?lang=tr', {
    id,
    version: '1',
    action: 'translate',
    retry: 'import',
    expanded: '1',
    document: '{',
  });
  assert.equal(invalidJSON.status, 422);
  assert.match(await invalidJSON.text(), /name="document" aria-invalid="true"/u);
});
test('member registration cannot reserve the namespace and concurrent publication cannot erase DNS withdrawal', async (t) => {
  const { activate, store, owner, signIn, advance } = await workspace(t);
  const member = await signIn('management', 'customer@one.test');
  assert.equal((await member.get('/setup')).status, 403);
  assert.equal((await member.post('/setup', { action: 'import', document: JSON.stringify(setup) })).status, 403);
  const id = await activate();
  advance(11 * minute);
  store.config.prove = async () => {
    const written = await owner.post('/manage', {
      id,
      version: '2',
      action: 'publish',
      kind: 'notice',
      service: 'API',
      text_en: 'Message',
      text_tr: 'Duyuru',
    });
    assert.equal(written.status, 303);
    return false;
  };
  assert.equal(await refreshOne(store), 'unconfirmed');
  assert.equal(getPage(store, id).r.verified, 0);
});
test('concurrent correction during DNS validation invalidates the old decision', async (t) => {
  const { apply, approve, owner, store } = await workspace(t);
  const id = await apply();
  store.config.prove = async () => {
    await apply(setup.host, owner, id, '1');
    return true;
  };
  assert.equal((await approve(id)).status, 409);
  assert.equal(getPage(store, id).r.state, 'submitted');
});
test('permission checks, complete visible languages, atomic publication and independent reader expiry', async (t) => {
  const { activate, owner, signIn, store, advance } = await workspace(t);
  const id = await activate(),
    other = await signIn('management', 'other@one.test');
  const post = (version: string, action: string, fields: Record<string, string> = {}) =>
    owner.post('/manage', { id, version, action, ...fields });
  const item = {
    kind: 'incident',
    service: 'API',
    text_en: 'Impact <b>here</b>',
    text_tr: 'Etkilenenler',
    text_fr: 'Interruption',
  };
  assert.equal((await post('2', 'publish', { ...item, text_tr: '' })).status, 422);
  assert.equal((await post('2', 'publish', item)).status, 303);
  assert.equal((await post('2', 'publish', item)).status, 409);
  const dir = mkdtempSync(tmpdir() + '/uf-');
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  assert.ok(publishOne(store, dir));
  const read = reader(dir, store.clock, [setup.host]);
  const url = 'https://' + setup.host + '/';
  const snapshot = readFileSync(dir + '/' + setup.host + '.json', 'utf8');
  assert.doesNotMatch(snapshot, /Interruption|owner|example\.test|proof|domain/u);
  for (const query of ['de', 'unknown', '']) {
    const response = await (await read.request(url + '?lang=' + query)).text();
    assert.match(response, /<html lang="en">/u);
    assert.match(response, /&lt;b&gt;here/u);
  }
  const file = dir + '/' + setup.host + '.json';
  writeFileSync(file, JSON.stringify({ ...JSON.parse(snapshot), languages: ['en', 'unknown'] }));
  assert.equal((await read.request(url)).status, 503);
  const partial = JSON.parse(snapshot);
  const reversed = { ...partial, items: [partial.items[0], { ...partial.items[0], id: 2 }] };
  writeFileSync(file, JSON.stringify(reversed));
  assert.equal((await read.request(url)).status, 503);
  delete partial.items[0].translations.tr;
  writeFileSync(file, JSON.stringify(partial));
  assert.equal((await read.request(url)).status, 503);
  writeFileSync(file, snapshot);
  assert.equal((await read.request('https://other.example.com/')).status, 404);
  const changes = {
    ...setup,
    services: 'API\nWeb',
    languages: '',
    version: '3',
    show_tr: 'on',
    show_en: 'on',
    show_de: 'on',
    show_fr: 'on',
    show_es: 'on',
  };
  const denied = await post('3', 'settings', changes);
  assert.equal(denied.status, 422);
  assert.match(await denied.text(), /Deutsch · Update #1 · v1 · API · Missing translation/u);
  const approveLanguages = await reviewLanguages(owner, id, locales);
  assert.equal((await approveLanguages()).status, 422);
  assert.equal(
    (await post('3', 'correct', { ...item, notice: '1', text_de: 'Störung', text_es: 'Interrupción' })).status,
    303
  );
  assert.equal((await post('4', 'settings', { ...changes, version: '4' })).status, 422);
  assert.equal((await approveLanguages()).status, 303);
  assert.equal((await read.request(url)).status, 200);
  assert.equal((await post('5', 'member', { email: 'other@one.test', role: 'viewer' })).status, 303);
  assert.equal((await other.post('/manage', { id, version: '6', action: 'publish', ...item })).status, 403);
  assert.equal((await other.get('/page?id=' + id + '&tab=term')).status, 403);
  assert.equal((await post('6', 'remove', { principal: other.principal })).status, 303);
  assert.equal((await other.get('/page?id=' + id)).status, 403);
  assert.ok(publishOne(store, dir));
  const rendered = {
    en: 'Impact &lt;b&gt;here&lt;/b&gt;',
    tr: item.text_tr,
    de: 'Störung',
    fr: item.text_fr,
    es: 'Interrupción',
  };
  for (const l of locales) {
    const text = await (await read.request(url + '?lang=' + l)).text();
    assert.ok(text.includes('<html lang="' + l + '">'));
    assert.ok(text.includes('<p>' + rendered[l] + '</p>'));
    assert.doesNotMatch(text, /undefined|<b>here/u);
  }
  advance(day / 2);
  assert.equal(await refreshOne(store), 'verified');
  assert.ok(publishOne(store, dir));
  store.config.prove = async () => false;
  advance(day);
  assert.equal(await refreshOne(store), 'unconfirmed');
  assert.throws(() => readFileSync(file), { code: 'ENOENT' });
  assert.equal((await read.request(url)).status, 503);
});
const offer = {
  action: 'issue',
  label: 'Launch',
  kind: 'days',
  amount: '30',
  plan: 'team',
  recipient: 'owner@one.test',
  starts: '2026-12-20T00:00',
  ends: '2027-01-31T00:00',
  uses: '1',
  people: '1',
  per: '1',
};
async function campaigns(t: TestContext) {
  const w = await workspace(t),
    { owner, operator, activate } = w;
  const id = await activate();
  async function issue(fields: Record<string, string> = {}) {
    const operation = get(await (await operator.get('/promotions')).text(), 'operation');
    const res = await operator.post('/promotions', { ...offer, ...fields, operation });
    assert.equal(res.status, 201);
    return (await res.text()).match(/<code>(UF-[\w-]+)<\/code>/u)![1]!;
  }
  const preview = (code: string, key = id, who = owner) =>
    who.post('/redeem', { action: 'preview', code, id: key, version: '2' });
  async function confirm(code: string, key = id, who = owner) {
    const res = await preview(code, key, who);
    assert.equal(res.status, 200);
    const html = await res.text();
    return () =>
      who.post('/redeem', {
        action: 'apply',
        promotion: get(html, 'promotion'),
        stamp: get(html, 'stamp'),
        at: get(html, 'at'),
        version: '2',
        id: key,
      });
  }
  return { ...w, id, issue, preview, confirm };
}
test('role, recipient, limits, revocation, freshness, quote and grant constraints', async (t) => {
  const { reviewer, operator, owner, issue, preview, confirm, db, id, store, advance } = await campaigns(t);
  assert.equal((await reviewer.get('/promotions')).status, 403);
  assert.equal((await reviewer.post('/promotions', offer)).status, 403);
  for (const fields of [
    { amount: '366' },
    { kind: 'percent', amount: '101' },
    { people: '2' },
    { ends: offer.starts },
    { per: '0' },
  ])
    assert.equal((await operator.post('/promotions', { ...offer, ...fields })).status, 422);
  const wrong = await issue({ recipient: 'other@one.test' });
  assert.equal((await preview(wrong)).status, 422);
  assert.equal((await preview(await issue({ plan: 'scale' }))).status, 422);
  const p = await issue();
  const confirmP = await confirm(p);
  const promotion = db.get<{ id: string }>('SELECT id FROM promotions WHERE digest=?', [store.hash('code', p)])!.id;
  assert.equal((await operator.post('/promotions', { action: 'revoke', id: promotion })).status, 303);
  assert.equal((await confirmP()).status, 422);
  const expire = await confirm(await issue({ ends: '2026-12-21T00:01' }));
  advance(minute);
  assert.equal((await expire()).status, 422);
  const percent = await issue({ kind: 'percent', amount: '25' });
  assert.doesNotMatch(JSON.stringify(db.all('SELECT * FROM promotions')), new RegExp(percent, 'u'));
  const apply = await confirm(percent);
  assert.equal((await apply()).status, 303);
  assert.match(await (await owner.get('/page?id=' + id + '&tab=term')).text(), /44\.25/u);
  assert.equal(getPage(store, id).contract?.until, getPage(store, id).contract?.trialEnd);
  advance(10 * minute);
  assert.equal((await operator.post('/promotions', offer)).status, 401);
});
test('one winner for competing grants and retries, separate service credit from trial', async (t) => {
  const { activate, confirm, preview, issue, db, id, store } = await campaigns(t);
  const second = await activate('status.example.org');
  const code = await issue();
  const a = await confirm(code);
  assert.equal((await preview(code, second)).status, 422);
  const results = await Promise.all([a(), a()]);
  assert.deepEqual(
    results.map((r) => r.status),
    [303, 303]
  );
  assert.equal(db.all('SELECT * FROM grants').length, 1);
  const winner = db.get<{ domain: string }>('SELECT domain FROM grants')!.domain;
  for (const key of [id, second]) {
    const term = getPage(store, key).contract!;
    assert.equal(term.until - term.trialEnd, term.domain === winner ? 30 * day : 0);
  }
});
test('distinct verified accounts and per-person budgets are enforced separately', async (t) => {
  const { signIn, activate, issue, confirm, preview } = await campaigns(t);
  const other = await signIn('management', 'other@one.test');
  const second = await activate('status.second.example.org', other);
  const third = await activate('status.example.net');
  const code = await issue({ recipient: '', uses: '2', people: '1', per: '2' });
  assert.equal((await (await confirm(code))()).status, 303);
  assert.equal((await preview(code, second, other)).status, 422);
  assert.equal((await (await confirm(code, third))()).status, 303);
});
test('resubmitting a promotion form never issues another code', async (t) => {
  const { operator, db } = await workspace(t);
  const operation = get(await (await operator.get('/promotions')).text(), 'operation');
  const apply = () => operator.post('/promotions', { ...offer, operation });
  const responses = await Promise.all([apply(), apply()]);
  assert.deepEqual(responses.map((r) => r.status).sort(), [201, 409]);
  assert.equal(db.all('select id from promotions').length, 1);
});
test('free days start on confirmation after expiry', async (t) => {
  const { issue, id, signIn, advance, confirm, db, owner } = await campaigns(t);
  const code = await issue({ amount: '1' });
  advance(16 * day);
  const user = await signIn('management', 'owner@one.test', '', owner.key);
  const apply = await confirm(code, id, user);
  advance(4 * minute);
  const repeated=await Promise.all([apply(),apply()]);
  assert.deepEqual(repeated.map(r=>r.status),[303,303]);
  assert.equal(db.get<{ ms: number }>('SELECT until-at ms FROM grants')!.ms, day);
});
test('renewal wakes the current monitoring binding across the domain without losing its pending minute', async (t) => {
  const { store, db, issue, id, owner, signIn, advance, confirm } = await campaigns(t);
  const code = await issue({ amount: '1' });
  const sibling = seedMonitor(store, owner.principal, { page: 'sibling' });
  const other = seedMonitor(store, owner.principal, { page: 'other', domain: 'example.org' });
  const scheduled = seedMonitor(store, owner.principal, { page: 'scheduled' });
  advance(15 * day - 3 * minute);
  const start = store.now;
  const route = sibling.register(traffic());
  other.register(traffic(), { from: start + minute });
  scheduled.register(traffic(), { from: start + 2 * minute });
  advance(2 * minute + 1);
  load(store, [bucket(route, start, 20), bucket(route, start + minute, 20)]);
  assert.equal(evaluateOne(store), 'observed');
  // Retiring the only source after receipt cannot discard its last outstanding minute.
  synchronize(store, sibling.page, ['API']);
  advance(minute);
  cleanHistory(store);
  const cursor = (page = 'sibling') =>
    db.get<{ nextSlot: number; watermark: number | null; due: number | null }>(
      'SELECT nextSlot,watermark,due FROM m1_cursor WHERE page=?',
      [page]
    )!;
  const dirty = () => db.all<{ slot: number }>("SELECT slot FROM m1_dirty WHERE page='sibling'");
  const pending = start + minute;
  assert.deepEqual({ ...cursor() }, { nextSlot: pending, watermark: pending, due: null });
  const user = await signIn('management', 'owner@one.test', '', owner.key);
  const apply = await confirm(code, id, user);
  assert.equal(evaluateOne(store), 'idle');
  assert.equal((await apply()).status, 303);
  assert.deepEqual({ ...cursor() }, { nextSlot: pending, watermark: pending, due: store.now });
  assert.deepEqual(
    dirty().map((r) => r.slot),
    [pending]
  );
  assert.equal(cursor('other').due, null);
  assert.equal(cursor('scheduled').due, start + 4 * minute + 1);
  assert.equal(evaluateOne(store), 'observed');
  assert.ok(db.get("SELECT 1 FROM m1_slot WHERE page='sibling' AND slot=?", [pending]));
  assert.equal(cursor().watermark, pending + minute);
  assert.deepEqual(dirty(), []);
});
for (const days of [14,15]) test('a late renewal after '+days+' days skips inactive minutes without creating missing votes or coverage cases', async (t) => {
  const { store, db, issue, id, owner, signIn, advance, confirm } = await campaigns(t);
  const code = await issue();
  if (days === 14) {
    db.run('UPDATE platform_term SET effectiveEnd=hardEnd-? WHERE domain=(SELECT domain FROM pages WHERE id=?)',[day,id]);
    db.run('UPDATE platforms SET until=trialEnd-? WHERE domain=(SELECT domain FROM pages WHERE id=?)',[day,id]);
  }
  advance(days * day - 2 * minute);
  const sibling = seedMonitor(store, owner.principal, { page: 'sibling' });
  const start = store.now;
  const probe = sibling.register(gateway);
  const votes = (slot: number) => [vote(probe, slot, 'a'), vote(probe, slot, 'b')];
  advance(2 * minute);
  load(store, [...votes(start), ...votes(start + minute)]);
  cleanHistory(store);
  advance(6 * minute + 1);
  const user = await signIn('management', 'owner@one.test', '', owner.key);
  const apply = await confirm(code, id, user);
  assert.equal((await apply()).status, 303);
  assert.equal(evaluateOne(store), 'observed');
  const slots = () => db.all<{ slot: number }>('SELECT slot FROM m1_slot ORDER BY slot').map((r) => r.slot);
  assert.deepEqual(slots(), [start, start + minute]);
  assert.equal(db.get('SELECT 1 FROM staff_signal'), undefined);
  assert.equal(db.get('SELECT 1 FROM investigation'), undefined);
  const resumed = start + 9 * minute;
  assert.equal(currentTarget(store, probe, start + minute), true);
  assert.equal(currentTarget(store, probe, resumed - minute), false);
  assert.equal(currentTarget(store, probe, resumed), true);
  assert.equal(evaluateOne(store), 'idle');
  advance(3 * minute);
  load(store, votes(resumed));
  assert.equal(evaluateOne(store), 'observed');
  assert.deepEqual(slots(), [start, start + minute, resumed]);
  validateEvaluation(db.raw);
});
test('changing an approved host stops publication and stale drafts need review', async (t) => {
  const { activate, owner, store } = await workspace(t);
  const id = await activate(),
    url = '/page?id=' + id;
  const dir = mkdtempSync(tmpdir() + '/uf-');
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  assert.match(await (await owner.get(url)).text(), /Publication queued/u);
  const item = {
    id,
    version: '2',
    action: 'publish',
    service: 'Web',
    kind: 'incident',
    text_en: 'First',
    text_tr: 'İlk',
    text_es: 'Uno',
  };
  assert.equal((await owner.post('/manage', item)).status, 303);
  assert.equal(
    (
      await owner.post('/manage', {
        ...item,
        version: '3',
        action: 'correct',
        notice: '1',
        text_en: 'Second',
        confirm_tr: 'on',
      })
    ).status,
    303
  );
  assert.ok(publishOne(store, dir));
  const readerApp = reader(dir, store.clock, store.config.hosts);
  assert.equal(
    (await readerApp.request('https://status.example.com', { headers: { host: 'STATUS.EXAMPLE.COM:443' } })).status,
    200
  );
  assert.match(await (await owner.get(url)).text(), /Uno/u);
  store.config.hosts!.splice(0, 1);
  store.db.run('UPDATE pages SET verified=0,dirty=1 WHERE id=?', [id]);
  assert.equal(await refreshOne(store), 'idle');
  assert.ok(publishOne(store, dir));
  assert.equal(gauges(store).dns_stale, 0);
  assert.equal((await readerApp.request('https://status.example.com')).status, 404);
  assert.equal((await owner.post('/manage', { ...item, version: '4' })).status, 403);
  assert.doesNotMatch(await (await owner.get(url + '&tab=design')).text(), /Publish changes/u);
  assert.throws(() => validate({ ...setup, services: ['A\ud800'] }));
  assert.throws(() => validate({ ...setup, services: ['Web  App', 'Web App'] }));
});
test('per-account cap still leaves capacity for a different principal', async (t) => {
  const { signIn, activate, issue, confirm, preview } = await campaigns(t);
  const other = await signIn('management', 'other@one.test');
  const second = await activate('status.second.example.org', other);
  const third = await activate('status.example.net');
  const code = await issue({ recipient: '', uses: '2', people: '2', per: '1' });
  assert.equal((await (await confirm(code))()).status, 303);
  assert.equal((await preview(code, third)).status, 422);
  assert.equal((await (await confirm(code, second, other))()).status, 303);
});

test('withdrawn sites back off without blocking renewal of another domain', async (t) => {
  const { activate, advance, store } = await workspace(t);
  const first = await activate(),
    second = await activate('status.example.org');
  const dir = mkdtempSync(tmpdir() + '/uf-');
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  while (publishOne(store, dir)) {}
  store.config.prove = async (_domain, host) => host !== setup.host;
  advance(day / 3);
  const results = [];
  for (let i = 0; i < 3; i++) {
    results.push(await refreshOne(store));
    publishOne(store, dir);
  }
  assert.deepEqual(results.sort(), ['idle', 'unconfirmed', 'verified']);
  assert.equal(getPage(store, first).r.verified, 0);
  assert.equal(getPage(store, second).r.verified, store.now);
});
test('additional pages show the existing plan and a preview cannot outlive fresh sign-in', async (t) => {
  const { owner, issue, preview, advance } = await campaigns(t);
  const apply = await owner.post('/setup', {
    action: 'import',
    document: JSON.stringify({ ...setup, plan: 'launch', host: 'other.example.com' }),
  });
  assert.equal(apply.status, 422);
  assert.match(await apply.text(), /existing domain plan · Team/u);
  const code = await issue();
  advance(9 * minute);
  const quote = await preview(code);
  assert.match(await quote.text(), /00:10:00 UTC/u);
});

test('one current decision per independent reviewer, shared domain proof, durable customer-platform consumption', async (t) => {
  const { apply, activate, operator, reviewer, db, store, advance, marker } = await workspace(t);
  const id = await apply(),
    vote = { id, version: '1', action: 'approve' };
  assert.equal((await reviewer.post('/reviews', { ...vote, expectedVote: await marker(reviewer, id) })).status, 303);
  assert.equal((await reviewer.post('/reviews', { ...vote, expectedVote: await marker(reviewer, id) })).status, 409);
  assert.equal(db.all('SELECT * FROM trial_history').length, 0);
  assert.equal((await operator.post('/reviews', { ...vote, expectedVote: await marker(operator, id) })).status, 303);
  const second = await activate('other.example.com');
  assert.equal(getPage(store, second).r.proof, getPage(store, id).r.proof);
  assert.equal(db.all('SELECT * FROM trial_history').length, 1);
  const next = await apply('status.example.org');
  const alias = store.config.customers!.find((x) => x.email === 'owner@one.test' && x.domain === 'example.org')!;
  alias.platform = 'example.com';
  const other = { ...vote, id: next };
  assert.equal((await reviewer.post('/reviews', { ...other, expectedVote: await marker(reviewer, next) })).status, 303);
  assert.equal((await operator.post('/reviews', { ...other, expectedVote: await marker(operator, next) })).status, 409);
  assert.equal(getPage(store, next).r.state, 'submitted');
  advance(10 * minute);
  assert.equal((await operator.post('/reviews', { ...other, expectedVote: await marker(operator, next) })).status, 401);
});

test('one damaged projection cannot starve another and fresh validators respect expiry, removal and reader budgets', async (t) => {
  const { activate, store, db, advance } = await workspace(t);
  const a = await activate(),
    b = await activate('status.example.org');
  const dir = mkdtempSync(tmpdir() + '/uf-');
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  db.run("UPDATE pages SET settings='broken',updated=0 WHERE id=?", [a]);
  assert.throws(() => publishOne(store, dir));
  assert.equal(gauges(store).publication_retrying, 1);
  assert.ok(publishOne(store, dir));
  assert.equal(getPage(store, b).r.dirty, 0);
  const app = reader(dir, store.clock, store.config.hosts);
  const url = 'https://status.example.org/';
  const first = await app.request(url);
  const tag = first.headers.get('etag');
  assert.ok(tag);
  assert.equal((await app.request(url, { headers: { 'if-none-match': tag } })).status, 304);
  assert.equal((await app.request('https://status.example.com/')).status, 503);
  assert.equal((await app.request(url + 'missing')).headers.get('cache-control'), 'no-store');
  const burst = await Promise.all(Array.from({ length: 45 }, () => app.request(url)));
  assert.ok(burst.some((resp) => resp.status === 429));
  advance(day);
  const expired = await app.request(url, { headers: { 'x-real-ip': '192.0.2.4', 'if-none-match': tag } });
  assert.equal(expired.status, 503);
  assert.equal(expired.headers.get('x-status-state'), 'unknown');
  assert.equal(expired.headers.get('cache-control'), 'no-store');
  rmSync(dir + '/status.example.org.json');
  assert.equal((await app.request(url, { headers: { 'x-real-ip': '192.0.2.4' } })).status, 503);
});

test('private translations survive a correction but cannot go live without confirmation', async (t) => {
  const { activate, owner } = await workspace(t);
  const id = await activate();
  const message = {
    id,
    action: 'publish',
    service: 'API',
    kind: 'notice',
    text_tr: 'Merhaba',
    text_en: 'Hi',
    text_de: 'Hallo',
  };
  const post = (version: string, fields: Record<string, string>) => owner.post('/manage', { id, version, ...fields });
  assert.equal((await post('2', message)).status, 303);
  const change = { ...message, action: 'correct', notice: '1', text_en: 'Hello' };
  const missing = await post('3', change);
  assert.equal(missing.status, 422);
  assert.match(await missing.text(), /name="confirm_tr"[^>]*aria-invalid="true"/u);
  assert.equal((await post('3', { ...change, confirm_tr: 'on' })).status, 303);
  const approveLanguages = await reviewLanguages(owner, id, ['en', 'tr', 'de']);
  const stale = await approveLanguages();
  assert.equal(stale.status, 422);
  assert.match(await stale.text(), /Deutsch · Update #1 · v2 · API · Review after correction/u);
  assert.equal((await post('4', { ...change, confirm_de: 'on' })).status, 303);
  assert.equal((await approveLanguages()).status, 303);
});

test('A second reviewer must see the current vote before completing a decision', async (t) => {
  const { apply, reviewer, operator, staff, advance, signIn, db, marker } = await workspace(t);
  const id = await apply();
  const action = { id, version: '1', action: 'approve' };
  const stale = await marker(operator, id);
  assert.equal((await reviewer.post('/reviews', action)).status, 409);
  assert.equal((await reviewer.post('/reviews', { ...action, expectedVote: await marker(reviewer, id) })).status, 303);
  const queue = async () => (await operator.get('/reviews')).text();
  assert.match(await queue(), /First vote recorded/);
  const expectedVote = get(await (await operator.get('/reviews?id=' + id)).text(), 'expectedVote');
  assert.notEqual(expectedVote, stale);
  assert.equal((await operator.post('/reviews', action)).status, 409);
  assert.equal((await operator.post('/reviews', { ...action, expectedVote: '' })).status, 409);
  assert.equal((await operator.post('/reviews', { ...action, expectedVote: stale })).status, 409);
  staff[0]!.roles = ['sales'];
  assert.doesNotMatch(await queue(), /First vote recorded/);
  staff[0]!.roles.push('review');
  advance(9 * minute);
  const next = await signIn('admin', staff[1]!.email);
  const activeMarker = await marker(next, id);
  assert.notEqual(activeMarker, expectedVote);
  assert.equal((await next.post('/reviews', { ...action, expectedVote })).status, 409);
  advance(minute + 1);
  const result = await next.post('/reviews', { ...action, expectedVote: activeMarker });
  assert.equal(result.status, 409);
  assert.match(await result.text(), /No vote was recorded/);
  assert.equal(db.all('SELECT * FROM approvals').length, 1);
  assert.equal(db.all('SELECT * FROM platforms').length, 0);
});

test('publish and correct errors preserve editable translations, selections and original concurrency tokens', async (t) => {
  const { owner, activate, db, store, advance } = await workspace(t);
  const id = await activate();
  const currentPage = await (await owner.get('/page?id=' + id)).text();
  assert.match(currentPage, /Email delivery paused/u);
  assert.doesNotMatch(currentPage, /name="notify"/u);
  const draft = {
    id,
    version: '2',
    action: 'publish',
    claim: get(currentPage, 'claim'),
    operation: get(currentPage, 'operation'),
    kind: 'maintenance',
    service: 'Web',
    affected: 'API',
    text_en: '<draft> & text',
    text_tr: '',
    text_fr: 'Brouillon',
  };
  const invalid = await owner.post('/manage', draft);
  assert.equal(invalid.status, 422);
  const html = await invalid.text();
  assert.doesNotMatch(html, /readonly|<draft>/u);
  assert.match(html, /name="text_tr"[^>]*aria-invalid="true"/u);
  assert.match(html, /name="text_en"[^>]*>&lt;draft&gt; &amp; text/u);
  assert.match(html, /name="text_fr"[^>]*>Brouillon/u);
  assert.match(html, /name="affected" value="API" checked/u);
  assert.match(html, /value="maintenance" selected/u);
  for (const key of ['version', 'claim', 'operation'] as const) assert.equal(get(html, key), draft[key]);
  const fixed = { ...draft, text_tr: 'Taslak' };
  assert.equal((await owner.post('/manage', { ...fixed, notify: 'on' })).status, 422);
  assert.equal((await owner.post('/manage', fixed)).status, 303);
  const reused = await owner.post('/manage', { ...fixed, text_en: 'Second draft' });
  assert.equal(reused.status, 409);
  assert.match(await reused.text(), /name="review" value="publish"/u);
  const stale = await owner.post('/manage', { ...fixed, operation: 's'.repeat(24) });
  assert.equal(stale.status, 409);
  const conflict = await stale.text();
  assert.equal(get(conflict, 'version'), '2');
  assert.equal(get(conflict, 'operation'), 's'.repeat(24));
  assert.match(conflict, /name="text_tr"[^>]*>Taslak/u);
  assert.match(conflict, /name="review" value="publish"/u);
  const reviewFields = { ...fixed, operation: get(conflict, 'operation'), review: 'publish', text_tr: 'Karşılaştır' };
  const review = await owner.post(
    '/manage',
    Object.fromEntries(Object.entries(reviewFields).filter(([key]) => key !== 'action'))
  );
  assert.equal(review.status, 200);
  const preview = await review.text();
  assert.equal(get(preview, 'version'), '3');
  assert.match(preview, /Select the services again/u);
  assert.doesNotMatch(preview, /name="affected" value="API" checked/u);
  assert.match(preview, /value="" selected[^>]*>Choose a current service/u);
  assert.notEqual(get(preview, 'operation'), get(conflict, 'operation'));
  assert.match(preview, /Current version[\s\S]*Taslak[\s\S]*Your draft[\s\S]*Karşılaştır/u);
  assert.match(preview, /name="action" value="publish"/u);
  assert.equal(db.all('SELECT * FROM publication_command').length, 1);
  const correction = {
    ...draft,
    action: 'correct',
    notice: '1',
    version: '3',
    operation: 'c'.repeat(24),
    text_en: 'Correction',
  };
  const rejected = await owner.post('/manage', correction);
  assert.equal(rejected.status, 422);
  const correctionHtml = await rejected.text();
  assert.equal(get(correctionHtml, 'notice'), '1');
  assert.match(correctionHtml, /name="text_en"[^>]*>Correction/u);
  assert.match(correctionHtml, /value="correct"/u);
  assert.equal(db.all('SELECT * FROM notices').length, 1);
  db.run('UPDATE budget SET hits=120 WHERE bucket=?', [store.hash('manage', owner.principal)]);
  const limited = await owner.post('/manage', { ...correction, text_tr: 'Düzeltme' });
  assert.equal(limited.status, 429);
  assert.match(await limited.text(), /name="text_tr"[^>]*>Düzeltme/u);
  advance(15 * minute);
  const fresh = {
    ...fixed,
    version: get(preview, 'version'),
    operation: get(preview, 'operation'),
    text_tr: 'Karşılaştır',
  };
  assert.equal((await owner.post('/manage', { ...fresh, review: 'publish' })).status, 400);
  assert.equal((await owner.post('/manage', fresh)).status, 303);
  assert.equal(db.all('SELECT * FROM notices').length, 2);
});

test('settings and rename errors identify the failure and keep editable fields', async (t) => {
  const { owner, activate } = await workspace(t);
  const id = await activate();
  assert.equal(
    (
      await owner.post('/manage', {
        id,
        version: '2',
        action: 'publish',
        kind: 'incident',
        service: 'API',
        text_en: 'Problem',
        text_tr: 'Sorun',
      })
    ).status,
    303
  );
  const fields = {
    id,
    version: '3',
    title: 'Changed title',
    plan: 'team',
    host: setup.host,
    color: 'ocean',
    action: 'settings',
    services: 'Web',
    primary: 'en',
    show_en: 'on',
    show_tr: 'on',
  };
  const history = await owner.post('/manage', fields);
  assert.equal(history.status, 422);
  const html = await history.text();
  assert.match(html, /Keep services with published history/u);
  assert.match(html, /name="services" aria-invalid="true"[^>]*>Web/u);
  assert.match(html, /name="title" value="Changed title"/u);
  assert.match(html, /value="ocean" selected/u);
  const locked = await owner.post('/manage', { ...fields, plan: 'scale' });
  assert.match(await locked.text(), /address and plan cannot be changed/u);
  const design = await (await owner.get('/page?id=' + id + '&tab=design')).text();
  const key = design.match(/<option value="([^"]+)"[^>]*>API<\/option>/u)![1]!;
  const rename = await owner.post('/manage', {
    id,
    version: '3',
    action: 'rename',
    claim: get(design, 'claim'),
    operation: get(design, 'operation'),
    key,
    label: 'Web',
  });
  assert.equal(rename.status, 422);
  const retry = await rename.text();
  assert.match(retry, /name="label" value="Web"[^>]*aria-invalid="true"/u);
  assert.equal(get(retry, 'operation'), get(design, 'operation'));
  assert.ok(retry.includes('value="' + key + '" selected'));
});

test('an active platform controls setup defaults and the overview separates approval from publication', async (t) => {
  const { owner, activate, store, db, signIn, advance } = await workspace(t);
  await activate();
  advance(minute);
  const again = await signIn('management', 'owner@one.test', '', owner.key, 'scale');
  assert.match(await (await again.get('/setup?plan=launch')).text(), /value="team" selected/u);
  const home = async () => (await again.get('/')).text();
  assert.match(await home(), /Approved · Team · Publication queued/u);
  store.config.hosts = [];
  assert.match(await home(), /Approved · Team · Suspended/u);
  db.run('UPDATE platforms SET until=?', [store.now]);
  assert.match(await home(), /Approved · Team · Expired/u);
  for (let i = 0; i < 60; i++) store.limit('setup', owner.principal, 100);
  const limited = await again.post('/setup', {
    action: 'preview',
    title: 'Draft after limit',
    services: 'Mail',
    plan: 'team',
  });
  assert.equal(limited.status, 429);
  assert.match(await limited.text(), /name="title" value="Draft after limit"/u);
});
test('a stale application keeps the proposed JSON and requires a new preview', async (t) => {
  const { owner, apply, db } = await workspace(t);
  const id = await apply();
  await apply(setup.host, owner, id, '1');
  const reply = await owner.post('/setup', {
    id,
    version: '1',
    document: JSON.stringify({ ...setup, title: 'Preserved draft' }),
    action: 'import',
  });
  assert.equal(reply.status, 409);
  const html = await reply.text();
  assert.match(html, /Current application[\s\S]*Preserved draft/u);
  assert.equal(get(html, 'version'), '2');
  assert.equal(db.get<{ version: number }>('SELECT version FROM pages WHERE id=?', [id])!.version, 2);
});

test('Active settings preserve branded identity and order while allowing service additions and retirements', async (t) => {
  const { activate, owner, store, db } = await workspace(t);
  const id = await activate();
  const catalog = services(store, id);
  const theme = {
    mode: 'shared',
    title: setup.title,
    plan: setup.plan,
    order: catalog.map((x) => x.publicKey),
    groups: {},
    asset: null,
    alt: '',
    hideBadge: false,
    color: setup.color,
  };
  db.run("INSERT INTO brand_revision VALUES('example.com',?,?,1,?,NULL,?)", [
    owner.principal,
    identity(store, id).binding,
    JSON.stringify(theme),
    store.now,
  ]);
  const edit = (fields: Record<string, string>) =>
    owner.post('/manage', {
      id,
      action: 'settings',
      title: setup.title,
      color: setup.color,
      host: setup.host,
      plan: setup.plan,
      primary: setup.primary,
      show_en: 'on',
      show_tr: 'on',
      services: 'API\nWeb',
      version: String(getPage(store, id).r.version),
      ...fields,
    });
  const design = await (await owner.get('/page?id=' + id + '&tab=design')).text();
  assert.match(design, /type="hidden" name="title" value="Acme"/u);
  const attempts: Record<string, string>[] = [{ title: 'Different' }, { color: 'ocean' }, { services: 'Web\nAPI\nMail' }];
  for (const changes of attempts) {
    const result = await edit(changes);
    assert.equal(result.status, 422);
    const retry = await result.text();
    assert.match(retry, /Use Branding to change/u);
    assert.match(retry, /\/brand\?id=/u);
    assert.equal(get(retry, 'title'), setup.title);
    assert.equal(get(retry, 'color'), setup.color);
  }
  assert.deepEqual(services(store, id), catalog);
  assert.equal((await edit({ services: 'API\nWeb\nMail' })).status, 303);
  assert.equal((await edit({ services: 'Web\nMail' })).status, 303);
  assert.deepEqual(services(store, id)[0], catalog[1]);
});

test('a competing platform can reserve the last campaign use exactly when the original hold expires', async (t) => {
  const { signIn, issue, confirm, preview, activate, advance, db } = await campaigns(t);
  const other = await signIn('management', 'other@one.test');
  const second = await activate('status.second.example.org', other);
  const code = await issue({ recipient: '' });
  const original = await confirm(code);
  advance(4 * minute);
  await confirm(code);
  assert.equal((await preview(code, second, other)).status, 422);
  advance(minute);
  const competing = await confirm(code, second, other);
  assert.equal((await original()).status, 409);
  assert.equal((await competing()).status, 303);
  assert.equal(db.get<{ principal: string }>('SELECT principal FROM grants')?.principal, other.principal);
});

test('campaign creation and revocation scopes, recovery copy and recipient privacy', async (t) => {
  const { staff, signIn, advance, operator } = await campaigns(t);
  const path = '/promotions';
  const operation = get(await (await operator.get(path)).text(), 'operation');
  staff[1]!.roles = staff[1]!.roles.filter((x) => x !== 'revokePromotions');
  advance(minute);
  const issuer = await signIn('admin', 'bo@two.test');
  const unavailable = await issuer.post(path, { ...offer, operation });
  assert.equal(unavailable.status, 503);
  assert.match(await unavailable.text(), /owner@one.test/);
  assert.doesNotMatch(await (await issuer.get(path)).text(), /name="operation"/);
  staff[0]!.roles.push('revokePromotions');
  const revoker = await signIn('admin', 'alice@one.test');
  assert.equal(
    (await issuer.post(path, { ...offer, operation: get(await (await issuer.get(path)).text(), 'operation') })).status,
    201
  );
  assert.equal((await revoker.post(path, { ...offer, operation })).status, 403);
  const markup = await (await revoker.get(path)).text();
  assert.ok(!markup.includes(offer.recipient));
  const id = get(markup, 'id');
  assert.equal((await issuer.post(path, { action: 'revoke', id })).status, 403);
  assert.equal((await revoker.post(path, { action: 'revoke', id })).status, 303);
});

test('the Team writer allows three pages and refuses another on the same domain', async (t) => {
  const { store, activate, owner, db } = await workspace(t);
  const extra = ['third.example.com', 'fourth.example.com'];
  store.config.hosts = [...store.config.hosts!, ...extra];
  for (const host of [setup.host, 'other.example.com', extra[0]!]) await activate(host);
  const document = JSON.stringify({ ...setup, host: extra[1] });
  const preview = await owner.post('/setup', { action: 'import', document, id: '', version: '0' });
  assert.match(await preview.text(), /Page limit reached/);
  assert.equal(db.all("SELECT * FROM pages WHERE state='active'").length, 3);
});

test('Invitation setup keeps monitoring private through edit, two reviews and first opening', async (t) => {
  const { owner, reviewer, db, approve } = await workspace(t);
  const document = JSON.stringify(setup);
  const base = { id: '', version: '0', document };
  const initial = await (await owner.post('/setup', { ...base, action: 'import' })).text();
  assert.match(initial, /Monitoring · optional/u);
  const url = 'https://api.example.com/readiness';
  const values = {
    ...base,
    stamp: get(initial, 'stamp'),
    kind0: 'check',
    url0: url,
    marker0: 'ready',
    kind1: 'counter',
    series1: 'frontend',
    region1: 'all',
  };
  const rejected = await owner.post('/setup', { ...values, action: 'submit', series1: '?invalid' });
  assert.equal(rejected.status, 422);
  assert.ok((await rejected.text()).includes(url));
  assert.equal(db.get('SELECT 1 FROM pages'), undefined);
  const editing = await (await owner.post('/setup', { ...values, action: 'edit' })).text();
  const edited = await owner.post('/setup', {
    ...base,
    action: 'import',
    connections: get(editing, 'connections').replaceAll('&quot;', '"'),
    connectionStamp: get(editing, 'connectionStamp'),
  });
  assert.equal(edited.status, 200);
  assert.ok((await edited.text()).includes(url));
  const result = await owner.post('/setup', { ...values, action: 'submit' });
  assert.equal(result.status, 303);
  const id = new URL(result.headers.get('location')!, 'https://example.com').searchParams.get('id')!;
  validateRequestStore(db.raw);
  assert.ok((await (await reviewer.get('/reviews?id=' + id)).text()).includes(url));
  assert.equal((await approve(id)).status, 303);
  assert.equal(db.get('SELECT 1 FROM monitor_request WHERE binding=0'), undefined);
  assert.equal(db.all('SELECT 1 FROM monitor_request WHERE binding>0').length, 2);
  assert.equal(db.get("SELECT 1 FROM pages WHERE settings LIKE '%readiness%'"), undefined);
  assert.equal(db.get('SELECT 1 FROM source_registration'), undefined);
  const page = await owner.get('/sources?id=' + id);
  assert.equal(page.status, 200);
  assert.ok((await page.text()).includes(url));
  validateRequestStore(db.raw);
  const verifyCleanup = (mutate: () => void, remaining = 0) => {
    db.exec('SAVEPOINT before_change');
    try {
      mutate();
      assert.equal(db.all('SELECT 1 FROM monitor_request WHERE page=?', [id]).length, remaining);
      validateRequestStore(db.raw);
    } finally {
      db.exec('ROLLBACK TO before_change; RELEASE before_change');
    }
  };
  verifyCleanup(() => db.run("UPDATE pages SET state='held' WHERE id=?", [id]));
  verifyCleanup(() => db.run('UPDATE pages SET owner=? WHERE id=?', [reviewer.principal, id]));
  verifyCleanup(() => db.run('UPDATE service SET retiredAt=1 WHERE page=? AND label=?', [id, 'API']), 1);
  verifyCleanup(() => {
    const claim = db.run('INSERT INTO host_claim(page,host) SELECT id,host FROM pages WHERE id=?', [id]);
    db.run('UPDATE page_identity SET binding=? WHERE page=?', [claim.lastInsertRowid, id]);
  });
  db.run("UPDATE monitor_request SET payload='{}'");
  assert.throws(() => validateRequestStore(db.raw));
});
