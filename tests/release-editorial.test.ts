import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { release } from './support/release.ts';
import { seedMonitor } from './support/monitors.ts';
import { day, minute, origins, type Actor } from '../src/release/core.ts';
import { Journal, reconcile } from '../src/release/subscribers/journal.ts';
import { fanout, runDelivery } from '../src/release/subscribers/worker.ts';
import { finish, type Result } from '../src/release/subscribers/ledger.ts';
import { publishOne } from '../src/release/publication.ts';
import {
  allowedPublication,
  decisions,
  editorialCleanup,
  execute,
  getReport,
  listReports,
  timeline,
  validateEditorial,
} from '../src/release/editorial/engine.ts';
import { deliveryState, estimate, validateBridge } from '../src/release/editorial/bridge.ts';
import { interval, held, runCalendar } from '../src/release/editorial/calendar.ts';
import { randomToken, sha256Hex } from '../src/lib/crypto.ts';
import type { Action, Candidate, Command } from '../src/release/editorial/types.ts';
import { AppError } from '../src/lib/errors.ts';

async function fixture(t: TestContext, plan: 'team' | 'launch' = 'team') {
  const env = release(t);
  const { store } = env;
  const { db } = store;
  const journal = new Journal(':memory:', store.clock, true);
  t.after(() => journal.db.close());
  assert.ok(reconcile(store, journal));
  const account = await env.signIn('management', 'owner@one.test');
  const other = await env.signIn('management', 'other@one.test');
  const actor = (id: string, email: string): Actor => ({
    id,
    email,
    plan,
    portal: 'management',
    issued: store.now,
    expires: store.now + day,
    csrf: '',
    roles: [],
  });
  const owner = actor(account.principal, 'owner@one.test');
  const editor = actor(other.principal, 'other@one.test');
  const { keys, binding, page } = seedMonitor(store, owner.id, { plan });
  seedMonitor(store, owner.id, { page: 'b', domain: 'example.org' });
  db.run("INSERT INTO members VALUES('p',?,'editor')", [editor.id]);
  const report = 'example-one';
  const current = () => getReport(store, page, binding, report);
  const c: Candidate = {
    keys,
    stage: 'investigating',
    reason: 'uncertain-impact',
    next: store.now + 90 * minute,
    change: 'update',
    text: { en: 'Slow responses', tr: 'Yavaş yanıtlar' },
    notify: false,
  };
  const command = (action: Action, fields: Partial<Command> = {}): Command => ({
    page,
    report,
    action,
    version: current().version,
    operation: randomToken(18),
    ...fields,
  });
  const act = (
    action: Action,
    fields: Partial<Command> = {},
    by = action === 'publish' && plan !== 'launch' ? editor : owner
  ) => execute(store, by, command(action, fields));
  const submit = (patch: Partial<Candidate> = {}) => {
    act('save', { candidate: { ...c, ...patch } });
    act('submit', { confirm: true });
  };
  const approve = (patch: Partial<Candidate> = {}) => {
    submit(patch);
    if (plan !== 'launch') act('approve', {}, editor);
  };
  const publish = (patch: Partial<Candidate> = {}) => {
    approve(patch);
    return act('publish');
  };
  return {
    ...env,
    page,
    report,
    keys,
    c,
    editor,
    owner,
    current,
    command,
    act,
    publish,
    approve,
    submit,
    db,
    journal,
    binding,
    account,
    publisher: other,
  };
}
const status = (code: number) => (err: unknown) => err instanceof AppError && err.status === code;

function projection(t: TestContext, store: ReturnType<typeof release>['store']) {
  const dir = mkdtempSync(join(tmpdir(), 'editorial-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return () => {
    for (let i = 0; i < 4 && publishOne(store, dir); i++);
    assert.equal(store.db.get("SELECT 1 FROM pages WHERE id='p' AND dirty=1"), undefined);
  };
}

async function cohort(t: TestContext) {
  const env = await fixture(t);
  const { store, db, journal, binding, keys } = env;
  const flush = projection(t, store);
  const address = 'visitor@example.invalid';
  store.config.subscribers = {
    mode: 'qualification',
    from: 'updates@alerts.uptimefinch.com',
    account: 'sandbox',
    region: 'eu',
    key: randomToken(),
    callback: randomToken(),
    daily: 100,
    rate: 10,
    recipients: [sha256Hex(address)],
  };
  assert.ok(reconcile(store, journal));
  const generation = randomToken();
  journal.register(store, generation, 'example.com', 'p');
  db.run("INSERT INTO enrollment(generation,page,binding,lookup,verified) VALUES(?,'p',?,'member',?)", [
    generation,
    binding,
    store.now,
  ]);
  db.run('INSERT INTO destination VALUES(?,?)', [generation, store.seal('destination/' + generation, address)]);
  function preference(version: number, boundary: number, incident: boolean) {
    const choices = { locale: 'en', all: false, incident, maintenance: true, keys: keys.slice(0, 1), policy: '1' };
    db.run('INSERT INTO preference VALUES(?,?,?,?,?,?)', [
      generation,
      version,
      boundary,
      JSON.stringify(choices),
      store.now,
      store.now,
    ]);
  }
  preference(1, 0, true);
  return { ...env, flush, preference };
}

for (const accepted of [true, false]) {
  test(`a late ${accepted ? 'acceptance' : 'refusal'} cannot expand the reviewed follow-up audience`, async (t) => {
    const { publish, current, store, journal, keys, flush } = await cohort(t);
    publish({ notify: true, keys: keys.slice(0, 1) });
    flush();
    assert.equal(fanout(store), 1);
    let complete!: (result: Result) => void;
    const sending = runDelivery(
      store,
      journal,
      () =>
        new Promise<Result>((resolve) => {
          complete = resolve;
        })
    );
    publish({
      notify: true,
      verified: true,
      keys: keys.slice(1),
      change: 'correction',
      reason: 'correction',
      sourceRevision: current().live!.revision,
    });
    assert.equal(current().live!.audience.count, 1);
    flush();
    assert.equal(fanout(store), 1);
    complete(accepted ? { result: 'accepted', message: randomToken(), at: store.now } : { result: 'refused' });
    assert.equal(await sending, accepted ? 'submitted' : 'failed');
    let calls = 0;
    const result = await runDelivery(store, journal, async () => {
      calls++;
      return { result: 'accepted', message: randomToken(), at: store.now };
    });
    assert.equal(result, accepted ? 'submitted' : 'preferences');
    assert.equal(calls, Number(accepted));
  });
}

test('uncertain receipts count once and a consent gap ends inherited eligibility', async (t) => {
  const { publish, current, store, journal, keys, flush, db, c, page, binding, preference } = await cohort(t);
  publish({ notify: true, keys: keys.slice(0, 1) });
  flush();
  assert.equal(fanout(store), 1);
  assert.equal(await runDelivery(store, journal, async () => ({ result: 'unknown' })), 'uncertain');
  const audience = () =>
    estimate(
      store,
      page,
      binding,
      { ...c, change: 'correction', reason: 'correction', keys: keys.slice(1), notify: true },
      current().notice
    );
  const preview = audience();
  assert.equal(preview.count, 1);
  const { id, token } = db.get<{ id: string; token: string }>(
    "SELECT id,token FROM delivery_intent WHERE state='uncertain'"
  )!;
  assert.equal(finish(store, id, token, { result: 'accepted', message: randomToken(), at: store.now }), 'submitted');
  assert.deepEqual(audience(), preview);
  preference(2, 1, false);
  const draftWindow = { zone: 'UTC', start: '', end: '', startOffset: '+00:00', endOffset: '+00:00' };
  assert.equal(estimate(store, page, binding, { ...c, stage: 'scheduled', draftWindow }, null).count, 1);
  preference(3, 1, true);
  assert.equal(audience().count, 0);
});

test('readback closes only empty reviewed fanout without subscriber configuration', async (t) => {
  const { publish, current, store, db } = await fixture(t);
  const flush = projection(t, store);
  const first = publish({ notify: true });
  const state = () => deliveryState(store, 'p', current().notice!);
  assert.equal(state().state, 'planning');
  flush();
  assert.equal(state().state, 'finished');
  assert.equal(db.get('SELECT 1 FROM delivery_intent'), undefined);
  publish({ change: 'correction', reason: 'correction', sourceRevision: first.revision });
  assert.equal(current().live!.candidate.change, 'correction');
});

test('nonempty reviewed fanout survives missing subscriber configuration', async (t) => {
  const { publish, current, store, flush } = await cohort(t);
  delete store.config.subscribers;
  publish({ notify: true });
  flush();
  assert.equal(deliveryState(store, 'p', current().notice!).state, 'planning');
});

test('two editors bind review to one private revision and replay only under a current grant', async (t) => {
  const { store, db, act, command, submit, c, owner, editor, current, binding, report } = await fixture(t);
  submit();
  assert.equal(db.get('SELECT 1 FROM notices'), undefined);
  assert.throws(() => act('approve'), status(403));
  assert.throws(() => act('publish'), status(409));
  const first = command('approve');
  execute(store, editor, first);
  assert.throws(() => execute(store, editor, { ...first, operation: 'second' }), status(412));
  act('save', { candidate: { ...c, text: { ...c.text, tr: 'Gecikme' } } });
  assert.throws(() => act('publish'), status(409));
  assert.equal(current().draft?.reviewer, undefined);
  act('submit', { confirm: true });
  act('approve', {}, editor);
  db.run("UPDATE pages SET version=version+1 WHERE id='p'");
  const stale = command('save', { candidate: c });
  const publish = command('publish');
  const receipt = execute(store, editor, publish);
  assert.equal(receipt.state, 'pending');
  assert.throws(() => execute(store, owner, stale), status(412));
  assert.deepEqual(execute(store, editor, publish), receipt);
  assert.throws(() => execute(store, editor, { ...publish, version: receipt.version }), status(409));
  assert.equal(db.all('SELECT * FROM publication_event').length, 1);
  assert.equal(listReports(store, 'b', binding).length, 0);
  assert.equal(timeline(store, 'p', binding, report).length, 2);
  assert.ok(allowedPublication(store, 'p', binding, current().notice!, receipt.revision));
  db.run('DELETE FROM members WHERE principal=?', [editor.id]);
  assert.throws(() => execute(store, editor, publish), status(403));
  assert.ok(!allowedPublication(store, 'p', binding, current().notice!, receipt.revision));
  validateEditorial(db.raw);
  validateBridge(db.raw);
});
test('return, resubmit, reject and cancel keep their reasons private and support recovery', async (t) => {
  const { act, submit, c, editor, current, db, report, binding, store } = await fixture(t);
  submit();
  assert.throws(() => act('return', {}, editor), status(422));
  act('return', { reason: 'Check both services' }, editor);
  assert.equal(current().draft?.state, 'returned');
  assert.throws(() => act('submit', { confirm: true }), status(409));
  submit();
  act('reject', { reason: 'Unconfirmed' }, editor);
  assert.equal(current().draft?.state, 'rejected');
  act('save', { candidate: { ...c, text: {}, keys: [], next: null } });
  assert.throws(() => act('submit', { confirm: true }), status(422));
  act('cancel', { reason: 'Superseded' });
  assert.equal(current().draft, undefined);
  assert.equal(timeline(store, 'p', binding, report)[0]?.state, 'cancelled');
  assert.deepEqual(
    decisions(store, 'p', binding, report)
      .filter((d) => ['return', 'cancel', 'reject'].includes(d.action))
      .map((d) => d.reason),
    ['Superseded', 'Unconfirmed', 'Check both services']
  );
  assert.equal(db.all('SELECT * FROM publication_event').length, 0);
  validateEditorial(db.raw);
});
test('old votes fail after role restoration, locale replacement, plan downgrade or deadline', async (t) => {
  const { act, approve, editor, db, advance } = await fixture(t);
  approve();
  db.run("UPDATE members SET role='viewer'");
  db.run("UPDATE members SET role='editor'");
  assert.throws(() => act('publish'), status(403));
  approve();
  db.run("UPDATE pages SET settings=json_set(settings,'$.primary','tr') WHERE id='p'");
  assert.throws(() => act('publish'), status(409));
  approve();
  advance(15 * minute);
  assert.throws(() => act('publish'), status(409));
  approve();
  db.run("UPDATE platforms SET plan='launch' WHERE domain='example.com'");
  db.run("UPDATE pages SET settings=json_set(settings,'$.plan','launch') WHERE id='p'");
  assert.throws(() => act('publish', {}, editor), status(409));
  db.run("UPDATE platforms SET plan='team' WHERE domain='example.com'");
  db.run("UPDATE pages SET settings=json_set(settings,'$.plan','team') WHERE id='p'");
  assert.throws(() => act('publish'), status(409));
});
test('Launch direct publication requires a complete preview, impact expiry, explicit verification and timely reopening', async (t) => {
  const { c, publish, current, act, submit, store, db, advance, binding, report } = await fixture(t, 'launch');
  assert.throws(() => submit({ text: { en: 'Incomplete' } }), status(422));
  assert.throws(() => submit({ impact: 'down', until: store.now + minute }), status(422));
  assert.throws(() => submit({ impact: 'degraded', until: store.now + 61 * minute }), status(422));
  assert.throws(() => submit({ text: { en: 'https://example.test/', tr: 'X' } }), status(422));
  publish({ impact: 'degraded', until: store.now + 60 * minute });
  const anchor = current().anchor;
  assert.ok(anchor);
  assert.throws(() => submit({ stage: 'resolved', verified: true, reason: 'recovery', next: null }), status(409));
  publish({ stage: 'identified', verified: true, reason: 'confirmed-impact' });
  publish({ stage: 'monitoring', reason: 'progress' });
  advance(minute);
  const resolution: Partial<Candidate> = { stage: 'resolved', reason: 'recovery', next: null };
  assert.throws(() => submit(resolution), status(422));
  publish({ ...resolution, verified: true });
  publish({ ...resolution, change: 'analysis' });
  publish();
  assert.equal(current().anchor, anchor);
  advance(minute);
  publish({ stage: 'monitoring', reason: 'progress' });
  publish({ ...resolution, verified: true });
  advance(31 * minute);
  assert.throws(() => submit(), status(409));
  assert.throws(() => act('approve'), status(403));
  assert.equal(timeline(store, 'p', binding, report).filter((e) => e.state === 'published').length, 8);
  assert.deepEqual(
    db.all<{ report: string }>('SELECT report FROM archive_report').map((r) => r.report),
    [anchor]
  );
  assert.equal(c.stage, 'investigating');
  validateEditorial(db.raw);
  validateBridge(db.raw);
});
test('correction and translation cannot broaden scope silently or bypass pending planning', async (t) => {
  const { publish, c, submit, approve, act, db, current } = await fixture(t);
  const first = publish();
  const correction: Partial<Candidate> = { change: 'correction', reason: 'correction', sourceRevision: first.revision };
  assert.throws(() => submit({ ...correction, keys: c.keys.slice(0, 1) }), status(409));
  const second = publish({ ...correction, text: { ...c.text, en: 'Updated timing' } });
  assert.throws(() => submit(correction), status(412));
  const translation: Partial<Candidate> = {
    ...correction,
    change: 'translation',
    sourceRevision: second.revision,
    text: { ...current().live!.candidate.text, es: 'Aviso' },
  };
  assert.throws(() => submit({ ...translation, notify: true }), status(422));
  publish(translation);
  const pending = publish({ notify: true });
  approve({ ...correction, sourceRevision: pending.revision });
  assert.throws(() => act('publish'), status(409));
  assert.equal(current().live?.revision, pending.revision);
  validateEditorial(db.raw);
});
test('urgent masking clears the whole timeline, draft and private reasons even after replay', async (t) => {
  const { approve, editor, act, c, command, owner, store, db, current, binding, report, journal } = await fixture(t);
  approve();
  const publication = command('publish');
  const original = execute(store, editor, publication);
  assert.equal(original.state, 'pending');
  act('save', { candidate: c });
  act('submit', { confirm: true, reason: 'private reason' });
  const withdrawal = command('withdraw', { reason: 'privacy' });
  const receipt = execute(store, owner, withdrawal);
  assert.equal(receipt.state, 'withdrawn');
  assert.deepEqual(execute(store, owner, withdrawal), receipt);
  assert.deepEqual(execute(store, editor, publication), { ...original, state: 'withdrawn' });
  assert.throws(() => execute(store, owner, publication), status(409));
  assert.equal(journal.db.all('SELECT 1 FROM editorial_withdrawal').length, 1);
  assert.ok(current().withdrawn);
  assert.deepEqual(timeline(store, 'p', binding, report), []);
  assert.ok(decisions(store, 'p', binding, report).every((d) => !d.reason));
  assert.throws(() => act('save', { candidate: c }), status(409));
  assert.ok(!db.get('SELECT 1 FROM editorial_event WHERE candidate IS NOT NULL'));
  validateEditorial(db.raw);
  validateBridge(db.raw);
});
test('Launch v1 author submits exactly the single-language preview before publication', async (t) => {
  const { apps, c, account, publisher, report, db, current } = await fixture(t, 'launch');
  const origin = origins.management;
  const post = (action: string, version: number, text = c.text.en, user = account) =>
    apps.management.request(origin + '/v1/pages/p/updates', {
      method: 'POST',
      headers: {
        origin,
        cookie: user.token,
        'x-csrf-token': user.csrf,
        'content-type': 'application/json',
        'if-match': '"' + version + '"',
        'idempotency-key': action + '-' + version,
      },
      body: JSON.stringify({
        schema: '1.0', action, report, keys: c.keys, stage: c.stage, lang: 'en',
        text, notify: false, reason: c.reason, next: new Date(c.next!).toISOString().replace('.000Z', 'Z'),
      }),
    });
  assert.equal((await post('draft', 0)).status, 201);
  assert.equal((await post('submit', 1)).status, 409); // TR is still enabled.
  db.run("UPDATE pages SET settings=json_set(settings,'$.languages',json_array('en')) WHERE id='p'");
  assert.equal((await post('draft', 1)).status, 201);
  assert.equal((await post('publish', 2)).status, 409);
  assert.equal((await post('submit', 2, 'Another version')).status, 409);
  assert.equal((await post('submit', 2, c.text.en, publisher)).status, 403);
  const submitted = { report, revision: 2, editorialVersion: 3, projection: 'private' };
  assert.deepEqual(await (await post('submit', 2)).json(), submitted);
  assert.equal(current().draft?.state, 'submitted');
  assert.equal((await post('publish', 3, 'Another version')).status, 409);
  assert.equal(db.get('SELECT 1 FROM publication_event'), undefined);
  const published = { ...submitted, editorialVersion: 4, projection: 'pending' };
  assert.deepEqual(await (await post('publish', 3)).json(), published);
  assert.deepEqual(await (await post('submit', 2)).json(), submitted);
  assert.deepEqual(await (await post('publish', 3)).json(), published);
  assert.equal(db.all('SELECT 1 FROM publication_event').length, 1);
  validateEditorial(db.raw);
});
test('v1 accepts a single locale and only publishes a matching preview, with strict errors and bounded retries', async (t) => {
  const { store, apps, c, account, publisher, report, approve, advance, db } = await fixture(t);
  const body = {
    schema: '1.0',
    action: 'draft',
    report,
    keys: c.keys,
    stage: c.stage,
    lang: 'en',
    text: 'Data: ingestion delayed at Café',
    notify: false,
    reason: c.reason,
    next: new Date(c.next!).toISOString().replace('.000Z', 'Z'),
  };
  const origin = origins.management;
  const post = (payload: unknown, headers: Record<string, string> = {}) =>
    apps.management.request(origin + '/v1/pages/p/updates', {
      method: 'POST',
      headers: {
        origin,
        cookie: account.token,
        'x-csrf-token': account.csrf,
        'content-type': 'application/json',
        'if-match': '"0"',
        'idempotency-key': 'draft-one',
        ...headers,
      },
      body: typeof payload === 'string' ? payload : JSON.stringify(payload),
    });
  const sample = JSON.stringify(body);
  const padded = (bytes: number) => sample + ' '.repeat(bytes - Buffer.byteLength(sample));
  assert.equal((await post(padded(8192))).status, 201);
  assert.deepEqual(await (await post(body)).json(), {
    report,
    revision: 1,
    editorialVersion: 1,
    projection: 'private',
  });
  assert.equal((await post(padded(8193))).status, 413);
  assert.equal((await post('{"schema":"1.0",' + sample.slice(1))).status, 400);
  assert.equal((await post({ ...body, schema: '1.1' })).status, 422);
  assert.equal((await post({ ...body, notify: true })).status, 422);
  assert.equal((await post({ ...body, translations: {} })).status, 422);
  assert.equal((await post(body, { 'if-match': '0' })).status, 412);
  assert.equal((await post(body, { 'x-csrf-token': 'incorrect' })).status, 403);
  assert.equal((await post(body, { origin: 'https://other.test' })).status, 403);
  assert.equal((await post(body, { cookie: '' })).status, 401);
  assert.equal((await post({ ...body, text: 'Different' })).status, 409);
  for (const text of ['data:image/png', 'javascript:alert(1)']) {
    assert.equal((await post({ ...body, text })).status, 422);
    assert.throws(() => approve({ text: { ...c.text, en: text } }), status(422));
  }
  approve({ text: { ...c.text, en: body.text } });
  const headers = {
    'if-match': '"4"',
    'idempotency-key': 'approved-one',
    cookie: publisher.token,
    'x-csrf-token': publisher.csrf,
  };
  assert.equal((await post({ ...body, action: 'publish', notify: true }, headers)).status, 409);
  const result = await post({ ...body, text: '  ' + body.text.normalize('NFD') + ' ', action: 'publish' }, headers);
  assert.equal(result.status, 201);
  assert.deepEqual(await result.json(), { report, revision: 2, editorialVersion: 5, projection: 'pending' });
  assert.equal((await post({ ...body, action: 'publish' }, headers)).status, 201);
  assert.equal(db.all('SELECT 1 FROM publication_event').length, 1);
  for (let k = 0; k < 30; k++) await post(body);
  const throttled = await post(body);
  assert.equal(throttled.status, 429);
  assert.equal(throttled.headers.get('retry-after'), '60');
  advance(91 * day);
  editorialCleanup(store);
  assert.equal(db.get('SELECT 1 FROM editorial_receipt'), undefined);
});

test('a changed preference invalidates audience approval even when the total is unchanged', async (t) => {
  const { store, db, binding, approve, current, act } = await fixture(t);
  db.run("INSERT INTO enrollment(generation,page,binding,lookup,verified) VALUES('g1','p',?,'member',?)", [
    binding,
    store.now,
  ]);
  db.run("INSERT INTO destination VALUES('g1','synthetic')");
  const preference = (version: number, locale: string) =>
    db.run("INSERT INTO preference VALUES('g1',?,0,?,?,?)", [
      version,
      JSON.stringify({ locale, all: true, incident: true, keys: [] }),
      store.now,
      store.now,
    ]);
  preference(1, 'en');
  approve({ notify: true });
  const initial = current().draft!.audience;
  assert.equal(initial.count, 1);
  preference(2, 'tr');
  assert.throws(() => act('publish'), status(409));
  assert.equal(db.get('SELECT 1 FROM publication_event'), undefined);
  approve({ notify: true });
  assert.equal(current().draft!.audience.count, 1);
  assert.notEqual(initial.digest, current().draft!.audience.digest);
  act('publish');
  assert.equal(db.get('SELECT 1 FROM delivery_intent'), undefined);
});
test('a responder can draft privately, with no publisher or setup reviewer authority', async (t) => {
  const { store, db, c, command, editor, owner, act } = await fixture(t);
  db.run("UPDATE members SET role='responder'");
  const save = command('save', { candidate: c });
  execute(store, editor, save);
  assert.throws(() => execute(store, owner, save), status(409));
  act('submit', { confirm: true }, editor);
  assert.throws(() => act('approve', {}, editor), status(403));
  act('approve');
  assert.throws(() => act('publish', {}, editor), status(403));
  assert.throws(() => act('publish', {}, { ...owner, portal: 'admin', roles: ['review'] }), status(403));
  assert.throws(() => act('publish', {}, { ...owner, expires: store.now }), status(403));
  act('publish', {}, owner);
  db.run("UPDATE members SET role='viewer'");
  assert.throws(() => execute(store, editor, save), status(403));
});
test('compaction removes all copies while preserving a different report and body-free evidence', async (t) => {
  const { store, db, publish, current, act, c, editor, owner } = await fixture(t);
  publish();
  const notice = current().notice;
  const other = act('save', { report: 'another', version: 0, candidate: c });
  assert.throws(() => db.run("UPDATE editorial_decision SET reason=''"));
  assert.throws(() => db.run('DELETE FROM editorial_decision'));
  assert.throws(() => db.run('UPDATE editorial_revision SET entry=NULL'));
  db.run('UPDATE archive_report SET compacted=? WHERE notice=?', [store.now, notice]);
  assert.ok(current().withdrawn);
  assert.equal(listReports(store, 'p', current().binding).length, 2);
  assert.equal(listReports(store, 'p', current().binding)[0]?.report, other.report);
  validateEditorial(db.raw);
  db.run("UPDATE editorial_report SET version=version+1 WHERE report='another'");
  assert.throws(() => validateEditorial(db.raw));
  assert.throws(() => act('save', { page: 'b', version: 0, candidate: c }, editor), status(403));
  assert.throws(() => act('save', { page: 'b', version: 0, candidate: c }, owner), status(422));
});
test('text-only typo corrections cannot resend. Verified action changes require their own reviewed decision', async (t) => {
  const { c, publish, submit, db } = await fixture(t);
  const first = publish();
  const patch: Partial<Candidate> = {
    change: 'correction',
    reason: 'correction',
    sourceRevision: first.revision,
    notify: true,
    text: { ...c.text, en: 'New instructions' },
  };
  assert.throws(() => submit(patch), status(422));
  publish({ ...patch, verified: true });
  assert.equal(db.all('SELECT 1 FROM publication_event WHERE notify=1').length, 1);
});
test('a held window requires new independent authority for the current phase and suppresses late starts', async (t) => {
  const { publish, submit, report, binding, db, store, advance, current } = await fixture(t);
  const schedule: Partial<Candidate> = {
    stage: 'scheduled',
    reason: 'maintenance',
    next: null,
    notify: true,
    interval: interval('UTC', '2026-12-21T00:02', '2026-12-21T00:03', '+00:00', '+00:00'),
  };
  publish(schedule);
  db.run("UPDATE members SET role='viewer'");
  advance(2 * minute);
  assert.ok(runCalendar(store));
  assert.ok(held(store, 'p', binding, report));
  db.run("UPDATE members SET role='editor'");
  const active: Partial<Candidate> = { ...schedule, stage: 'active', next: store.now + minute };
  assert.throws(() => submit(active), status(409));
  advance(minute);
  assert.throws(() => submit({ ...active, next: store.now + minute, notify: false }), status(409));
  publish({ ...active, stage: 'awaiting-verification', next: store.now + minute, notify: false });
  assert.equal(current().live?.candidate.stage, 'awaiting-verification');
  assert.ok(!held(store, 'p', binding, report));
  assert.equal(db.all('SELECT 1 FROM publication_event WHERE notify=1').length, 1);
  validateEditorial(db.raw);
});
test('Routine progress only reaches subscribers who match the current service scope', async (t) => {
  const { publish, current, store, journal, keys, flush } = await cohort(t);
  publish({ notify: true, keys: keys.slice(0, 1) });
  flush();
  assert.equal(fanout(store), 1);
  assert.equal(
    await runDelivery(store, journal, async () => ({ result: 'accepted', message: randomToken(), at: store.now })),
    'submitted'
  );
  publish({ notify: true, keys: keys.slice(1), reason: 'progress' });
  assert.equal(current().live!.audience.count, 0);
  flush();
  assert.equal(fanout(store), 0);
});

test('Silent language and typo edits preserve overdue deadlines without renewing expired impact', async (t) => {
  const { c, publish, submit, db, advance, store, current } = await fixture(t);
  const expiry = store.now + minute;
  const dates = { impact: 'degraded' as const, until: expiry, next: expiry };
  const first = publish(dates);
  const translation: Partial<Candidate> = {
    change: 'translation',
    sourceRevision: first.revision,
    reason: 'correction',
    next: expiry,
    text: { ...c.text, tr: 'Yanıtlar gecikiyor' },
  };
  assert.throws(() => submit(translation), status(422));
  advance(minute);
  const second = publish(translation);
  assert.equal(current().live!.candidate.impact, undefined);
  advance(1);
  const typo: Partial<Candidate> = {
    ...translation,
    change: 'correction',
    sourceRevision: second.revision,
    text: { ...translation.text, en: 'Slow responses.' },
  };
  assert.throws(() => submit({ ...typo, next: expiry - 1000 }), status(422));
  assert.throws(() => submit({ ...typo, ...dates }), status(422));
  assert.throws(() => submit({ ...typo, notify: true }), status(422));
  publish(typo);
  assert.equal(current().live!.candidate.next, expiry);
  assert.equal(db.get('SELECT 1 FROM publication_event WHERE notify=1'), undefined);
  validateEditorial(db.raw);
});

test('An unchanged expiry can pass during silent review but a backdated or renewed override cannot', async (t) => {
  const { c, publish, submit, approve, act, advance, store, current } = await fixture(t);
  const until = store.now + minute;
  const first = publish({ impact: 'degraded', until });
  const typo: Partial<Candidate> = {
    change: 'correction',
    sourceRevision: first.revision,
    reason: 'correction',
    impact: 'degraded',
    until,
    text: { ...c.text, en: 'Slow responses.' },
  };
  approve(typo);
  advance(minute);
  const second = act('publish');
  assert.equal(current().live!.candidate.until, until);
  const edit = { ...typo, sourceRevision: second.revision };
  assert.throws(() => submit({ ...edit, until: until - 1000 }), status(422));
  assert.throws(() => submit({ ...edit, impact: 'down' }), status(422));
  assert.throws(() => submit({ ...edit, until: until + minute }), status(409));
  assert.throws(() => submit({ impact: 'degraded', until }), status(422));
});

test('material correction delivery always needs human verification and a new review', async (t) => {
  const { submit, publish, current, keys, store } = await fixture(t);
  const opening = publish({ impact: 'degraded', until: store.now + minute });
  const correction: Partial<Candidate> = {
    change: 'correction', reason: 'correction', sourceRevision: opening.revision,
    impact: 'degraded', until: store.now + minute, notify: true,
  };
  for (const patch of [{ impact: 'down' as const }, { keys: keys.slice(1) }, { until: store.now + 2 * minute }]) {
    assert.throws(() => submit({ ...correction, ...patch }), status(422));
    assert.throws(() => submit({ ...correction, ...patch, notify: false, verified: true }), status(409));
  }
  publish({ ...correction, impact: 'down', verified: true });
  assert.equal(current().live!.candidate.impact, 'down');
});

test('private draft retention scrubs superseded and abandoned copy after 90 days without erasing published revisions', async (t) => {
  const { store, db, c, act, publish, current, advance, report, binding } = await fixture(t);
  const live = publish();
  act('save', { candidate: c });
  act('save', { candidate: c });
  act('submit', { confirm: true, reason: 'Sensitive note' });
  act('save', { candidate: c, report: 'abandoned', version: 0 });
  advance(90 * day);
  editorialCleanup(store);
  assert.ok(current().draft);
  assert.throws(() => db.run('UPDATE editorial_revision SET entry=NULL'));
  advance(1000);
  editorialCleanup(store);
  editorialCleanup(store);
  assert.equal(current().draft, undefined);
  assert.equal(current().live?.revision, live.revision);
  assert.equal(getReport(store, 'p', binding, 'abandoned').draft, undefined);
  assert.deepEqual(timeline(store, 'p', binding, report).map((x) => x.state), ['published']);
  assert.equal(db.get("SELECT 1 FROM editorial_decision WHERE reason='Sensitive note'"), undefined);
  assert.equal(db.get('SELECT 1 FROM editorial_private'), undefined);
  assert.throws(() => db.run("UPDATE editorial_revision SET entry=NULL WHERE state='published'"));
  validateEditorial(db.raw);
});

test('silent schedule translations preserve only the previously approved start and recipient cutoff', async (t) => {
  const { c, publish, current, store, db, advance, account, report } = await fixture(t);
  const flush = projection(t, store);
  const schedule: Partial<Candidate> = {
    stage: 'scheduled',
    reason: 'maintenance',
    next: null,
    notify: true,
    interval: interval('UTC', '2026-12-21T00:02', '2026-12-21T00:03', '+00:00', '+00:00'),
  };
  const opening = publish(schedule);
  flush();
  const translation: Partial<Candidate> = {
    ...schedule, change: 'translation', sourceRevision: opening.revision, notify: false,
    text: { ...c.text, tr: 'Bakım başlayacak' },
  };
  const translated = publish(translation);
  assert.equal(current().live?.startNotify, true);
  flush();
  const live = await (await account.get('/updates?id=p&report=' + report)).text();
  assert.match(live, /approved start notification remains scheduled/u);
  const correction: Partial<Candidate> = {
    ...translation, reason: 'correction', change: 'correction', sourceRevision: translated.revision,
    text: { ...translation.text, en: 'Work will begin' },
  };
  publish(correction);
  assert.equal(current().live?.startNotify, true);
  flush();
  advance(2 * minute);
  assert.ok(runCalendar(store));
  assert.equal(current().live?.candidate.notify, true);
  assert.equal(current().live?.candidate.text.tr, 'Bakım başlayacak');
  assert.equal(current().live?.startNotify, undefined);
  const events = db.all<{ boundary: number; notify: number }>(
    'SELECT t.boundary,e.notify FROM editorial_event t JOIN publication_event e USING(page,seq) ORDER BY seq'
  );
  assert.deepEqual(events.map((e) => [e.boundary, e.notify]), [[1, 1], [1, 0], [1, 0], [1, 1]]);
  assert.equal((await account.get('/updates?id=p')).status, 200);
  validateBridge(db.raw);
  validateEditorial(db.raw);
});

test('rebind retires pending approval, templates and scheduling without authorizing the next claim', async (t) => {
  const { publish, approve, owner, command, db, page, binding, store, current, c, report } = await fixture(t);
  const schedule: Partial<Candidate> = {
    stage: 'scheduled', reason: 'maintenance', next: null, notify: false,
    interval: interval('UTC', '2026-12-21T00:02', '2026-12-21T00:03', '+00:00', '+00:00'),
  };
  publish(schedule);
  approve({ ...schedule, text: { ...c.text, en: 'Change' } });
  const old = command('save', { candidate: c });
  execute(store, owner, old);
  db.run("INSERT INTO editorial_template VALUES(?,?,?,1,'Name','maintenance','{}',?,'team',?)",
    [page, binding, 't' + randomToken(18), owner.id, store.now]);
  db.run("UPDATE pages SET proof='renewed' WHERE id='p'");
  assert.equal(current().draft, undefined);
  assert.equal(current().live, undefined);
  const next = db.get<{ binding: number }>('SELECT binding FROM page_identity WHERE page=?', [page])!;
  assert.notEqual(binding, next.binding);
  assert.equal(getReport(store, page, next.binding, report).version, 0);
  assert.throws(() => execute(store, owner, old), status(409));
  assert.equal(db.get('SELECT 1 FROM editorial_template'), undefined);
  assert.equal(db.get('SELECT 1 FROM maintenance_job'), undefined);
  assert.ok(db.get('SELECT 1 FROM editorial_retirement WHERE page=? AND binding=? AND jobs=1 AND templates=1', [page, binding]));
  validateEditorial(db.raw);
  validateBridge(db.raw);
});
