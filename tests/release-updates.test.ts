import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { randomToken } from '../src/lib/crypto.ts';
import { origins } from '../src/release/core.ts';
import { getReport } from '../src/release/editorial/engine.ts';
import { Journal, reconcile } from '../src/release/subscribers/journal.ts';
import { release } from './support/release.ts';
import { seedMonitor } from './support/monitors.ts';

async function fixture(t: TestContext, plan: 'team' | 'scale' | 'launch' = 'team', services?: string[]) {
  const env = release(t),
    { signIn, store, apps } = env;
  const owner = await signIn('management', 'owner@one.test', plan);
  const reviewer = await signIn('management', 'customer@one.test', plan);
  const other = await signIn('management', 'other@one.test', plan);
  const journal = new Journal(':memory:', store.clock, true);
  t.after(() => journal.db.close());
  assert.ok(reconcile(store, journal));
  const { keys, binding } = seedMonitor(store, owner.principal, { plan, services });
  seedMonitor(store, other.principal, { page: 'b', domain: 'second.example.org', plan });
  store.db.run("INSERT INTO members VALUES ('p',?,'editor')", [reviewer.principal]);
  const screen = await owner.get('/updates?id=p&new=incident');
  assert.equal(screen.status, 200);
  assert.match(screen.headers.get('content-security-policy')!, /connect-src 'self'/u);
  const form = await screen.text();
  const report = form.match(/name="report" value="(r[0-9a-f]{32})"/u)![1]!;
  const read = () => getReport(store, 'p', binding, report);
  const path = '/updates?id=p&report=' + report;
  const base = (action: string) => ({
    id: 'p',
    report,
    binding: String(binding),
    operation: randomToken(18),
    version: String(read().version),
    action,
  });
  const save = () => ({
    ...base('save'),
    stage: 'investigating',
    reason: 'uncertain-impact',
    change: 'update',
    notify: 'policy',
    en: 'Investigating intermittent delays',
    tr: 'Gecikmeler inceleniyor',
    keys: keys[0]!,
    next: '2026-12-21T00:30',
  });
  const vote = (action: string) => ({ ...base(action), confirm: 'on', review_en: 'on', review_tr: 'on' });
  const submit = (fields: Record<string, string>, json = false) => {
    const body = new URLSearchParams({ csrf: owner.csrf, ...fields });
    body.append('keys', keys[1]!);
    return apps.management.request(origins.management + '/updates', {
      method: 'POST',
      headers: {
        origin: origins.management,
        cookie: owner.token,
        accept: json ? 'application/json' : 'text/html',
      },
      body,
    });
  };
  const origin = origins.management;
  const api = (action: string, wire: Record<string, unknown>) =>
    apps.management.request(origin + '/v1/pages/p/updates', {
      method: 'POST',
      headers: {
        origin,
        cookie: owner.token,
        'x-csrf-token': owner.csrf,
        'content-type': 'application/json',
        'if-match': '"' + read().version + '"',
        'idempotency-key': 'update-' + action,
      },
      body: JSON.stringify({ ...wire, action }),
    });
  const createTemplate = async (en: string, tr = en) => {
    const form = await (await owner.get('/templates?id=p')).text();
    const field = (key: string) => form.match(new RegExp('name="' + key + '" value="([^"]+)"', 'u'))![1]!;
    const template = field('template');
    const saved = await owner.post('/templates', {
      id: 'p',
      action: 'save',
      claim: field('claim'),
      operation: field('operation'),
      template,
      revision: '0',
      name: 'Queue',
      category: 'incident',
      review: 'on',
      text_en: en,
      text_tr: tr,
    });
    assert.equal(saved.status, 303);
    return template + '.1';
  };
  return { ...env, owner, reviewer, other, path, keys, form, base, save, vote, submit, read, api, createTemplate };
}

test('private autosave recovers after sign-in, isolates scopes and preserves both copies on stale edits', async (t) => {
  const { owner, reviewer, other, store, path, keys, form, save, submit, read, signIn, advance } = await fixture(t);
  assert.match(form, /id="draft"/u);
  assert.match(form, /name="notify" type="radio" value="policy" checked/u);
  const page = await owner.get('/updates?id=p&lang=tr');
  assert.match(await page.text(), /Yeni olay/u);
  const draft = { ...save(), tr: '' };
  const autosave = await submit(draft, true);
  assert.equal(autosave.status, 200);
  const receipt = (await autosave.json()) as { version: number; location: string };
  assert.equal(receipt.version, 1);
  assert.match(receipt.location, /edit=1/u);
  assert.deepEqual(read().draft?.candidate.keys, keys);
  assert.equal((await submit(draft, true)).status, 200);
  assert.equal(read().version, 1);
  assert.equal(store.db.get('SELECT 1 FROM publication_event'), undefined);
  assert.match(await (await owner.get(path)).text(), /Missing translation/u);
  assert.doesNotMatch(await (await owner.get(path)).text(), /value="submit"/u);
  const denied = await other.get(path);
  assert.equal(denied.status, 403);
  assert.doesNotMatch(await denied.text(), /intermittent/u);
  assert.doesNotMatch(await (await other.get('/updates?id=b')).text(), /intermittent/u);
  const stale = { ...save(), en: 'Second draft' };
  assert.equal((await submit(save())).status, 303);
  const conflict = await reviewer.post('/updates', stale);
  assert.equal(conflict.status, 412);
  const comparison = await conflict.text();
  assert.match(comparison, /data-conflict/u);
  assert.match(comparison, /name="reconcile" required/u);
  assert.match(comparison, /intermittent delays/u);
  assert.match(comparison, /Second draft/u);
  assert.equal(read().version, 2);
  assert.equal(
    (await reviewer.post('/updates', { ...stale, version: '2', operation: randomToken(), reconcile: 'on' })).status,
    303
  );
  advance(31_000);
  store.db.run('DELETE FROM sessions WHERE principal=?', [owner.principal]);
  assert.equal((await owner.get(path)).status, 401);
  const again = await signIn('management', 'owner@one.test', 'team', owner.key);
  assert.match(await (await again.get('/updates?id=p')).text(), /Second draft/u);
  assert.match(await (await again.get(path + '&edit=1')).text(), /Second draft/u);
});

test('localized review requires exact confirmations and a separate publisher, then masks all portal copies', async (t) => {
  const { owner, reviewer, path, submit, save, vote, base, read, store } = await fixture(t);
  assert.equal((await submit(save())).status, 303);
  const preview = await (await owner.get(path)).text();
  assert.match(preview, /Notification preview/u);
  assert.match(preview, /name="review_tr"/u);
  assert.match(preview, /Estimated audience/u);
  const missing = await owner.post('/updates', { ...vote('submit'), review_tr: '' });
  assert.equal(missing.status, 422);
  const retry = await missing.text();
  assert.match(retry, /name="review_en" type="checkbox" required checked/u);
  assert.doesNotMatch(retry, /name="review_tr" type="checkbox" required checked/u);
  assert.match(retry, /name="confirm" required checked/u);
  assert.equal((await owner.post('/updates', { ...vote('submit'), confirm: '' })).status, 422);
  assert.equal((await owner.post('/updates', vote('submit'))).status, 303);
  assert.doesNotMatch(await (await owner.get(path)).text(), /value="approve"/u);
  assert.match(await (await reviewer.get(path + '&lang=tr')).text(), /Sürümü onayla/u);
  const unsafe = await reviewer.post('/updates', { ...base('return'), note: '<private>' });
  assert.equal(unsafe.status, 422);
  assert.match(await unsafe.text(), /plain-text reason/u);
  assert.equal((await reviewer.post('/updates', { ...base('return'), note: 'Clarify delays' })).status, 303);
  assert.match(await (await owner.get(path)).text(), /Clarify delays/u);
  assert.equal((await submit({ ...save(), notify: 'no', en: 'Updated explanation' })).status, 303);
  assert.equal((await owner.post('/updates', vote('submit'))).status, 303);
  assert.equal((await reviewer.post('/updates', vote('approve'))).status, 303);
  const publish = vote('publish');
  assert.equal((await reviewer.post('/updates', publish)).status, 303);
  assert.equal((await reviewer.post('/updates', publish)).status, 303);
  assert.equal(read().live?.candidate.notify, false);
  assert.equal(store.db.all('SELECT 1 FROM publication_event').length, 1);
  const accepted = await (await owner.get(path)).text();
  assert.match(accepted, /Awaiting public confirmation/u);
  assert.match(accepted, /Urgent withdrawal/u);
  assert.equal((await owner.post('/updates', { ...base('withdraw'), note: 'Privacy', confirm: 'on' })).status, 303);
  const restricted = await (await owner.get(path)).text();
  assert.match(restricted, /Withdrawn/u);
  assert.doesNotMatch(restricted, /intermittent|Updated explanation|Clarify delays/u);
  assert.equal(store.db.get('SELECT 1 FROM delivery_intent'), undefined);
});

for (const plan of ['team', 'scale'] as const) {
  test(plan + ' authors cannot publish their approved revision', async (t) => {
    const { owner, reviewer, path, submit, save, vote, read, store } = await fixture(t, plan);
    assert.equal((await submit(save())).status, 303);
    assert.equal((await owner.post('/updates', vote('submit'))).status, 303);
    assert.equal((await reviewer.post('/updates', vote('approve'))).status, 303);
    assert.doesNotMatch(await (await owner.get(path)).text(), /value="publish"/u);
    assert.match(await (await reviewer.get(path)).text(), /value="publish"/u);
    assert.equal((await owner.post('/updates', vote('publish'))).status, 403);
    assert.equal(read().draft?.state, 'approved');
    assert.equal(read().live, undefined);
    assert.equal(store.db.get('SELECT 1 FROM publication_event'), undefined);
  });
}

test('two publishers racing to approve record exactly one decision', async (t) => {
  const { owner, reviewer, other, save, submit, vote, store, read } = await fixture(t);
  store.db.run("INSERT INTO members VALUES ('p',?,'editor')", [other.principal]);
  assert.equal((await submit(save())).status, 303);
  assert.equal((await owner.post('/updates', vote('submit'))).status, 303);
  const actors = [reviewer, other];
  const results = await Promise.all(actors.map((user) => user.post('/updates', vote('approve'))));
  assert.deepEqual(results.map((r) => r.status).sort((a, b) => a - b), [303, 412]);
  assert.equal(read().draft?.reviewer, actors[results.findIndex((r) => r.status === 303)]!.principal);
  assert.equal(store.db.all("SELECT 1 FROM editorial_decision WHERE action='approve'").length, 1);
});

test('Launch preview, explicit notification choice, rejected cross-page edits and escaped errors', async (t) => {
  const { owner, save, submit, read, vote, path, store } = await fixture(t, 'launch');
  assert.equal((await owner.post('/updates', { ...save(), extra: 'unsafe' })).status, 400);
  assert.equal((await owner.post('/updates', { ...save(), binding: '0' })).status, 403);
  assert.equal((await owner.post('/updates', { ...save(), keys: 'other-key' })).status, 422);
  const invalid = await submit({ ...save(), en: '<unsafe>' });
  assert.equal(invalid.status, 422);
  assert.match(await invalid.text(), /&lt;unsafe&gt;/u);
  assert.equal(read().version, 0);
  assert.equal((await submit({ ...save(), notify: 'no' })).status, 303);
  assert.match(await (await owner.get(path)).text(), /Confirm preview/u);
  assert.equal((await owner.post('/updates', vote('submit'))).status, 303);
  assert.match(await (await owner.get(path)).text(), /Publish revision/u);
  assert.equal((await owner.post('/updates', vote('publish'))).status, 303);
  assert.equal(read().live?.candidate.notify, false);
  assert.equal(store.db.get('SELECT 1 FROM publication_event WHERE notify=1'), undefined);
});

test('an identical save after publication keeps its original default, and translations are page only', async (t) => {
  const { owner, save, submit, vote, read, path } = await fixture(t, 'launch');
  const opening = save();
  assert.equal((await submit(opening)).status, 303);
  assert.equal(read().draft?.candidate.notify, true);
  assert.equal((await owner.post('/updates', vote('submit'))).status, 303);
  assert.equal((await owner.post('/updates', vote('publish'))).status, 303);
  assert.equal((await submit(opening)).status, 303);
  assert.equal(read().version, 3);
  const next = { ...save(), sourceRevision: '1', change: 'translation', tr: 'Gecikmeleri inceliyoruz.' };
  assert.equal((await submit(next)).status, 303);
  assert.equal(read().draft?.candidate.notify, false);
  const preview = await (await owner.get(path)).text();
  assert.match(preview, /Changed since r1/u);
  assert.match(preview, /Translation only/u);
  assert.match(preview, /Page only/u);
  assert.equal((await submit({ ...next, notify: 'yes', operation: randomToken(18), version: '4' })).status, 303);
  assert.equal((await owner.post('/updates', vote('submit'))).status, 422);
  assert.equal(read().live?.revision, 1);
});

test('every prepared language requires review before release and incompatible text has a visible API warning', async (t) => {
  const { owner, reviewer, submit, save, vote, read, path } = await fixture(t);
  const entry = { ...save(), en: 'A'.repeat(1500), de: 'Verzögerung', fr: 'Retard', es: 'Retraso' };
  assert.equal((await submit(entry)).status, 303);
  const preview = await (await owner.get(path)).text();
  assert.match(preview, /Status API needs review/u);
  for (const lang of ['en', 'tr', 'es', 'de', 'fr'])
    assert.match(preview, new RegExp('name="review_' + lang + '"', 'u'));
  assert.equal((await owner.post('/updates', vote('submit'))).status, 422);
  const all = { review_es: 'on', review_fr: 'on', review_de: 'on' };
  assert.equal((await owner.post('/updates', { ...vote('submit'), ...all })).status, 303);
  assert.equal((await reviewer.post('/updates', { ...vote('approve'), ...all })).status, 303);
  const old = vote('publish');
  assert.equal((await submit({ ...entry, version: '3', operation: randomToken(18), es: 'Cambios' })).status, 303);
  const stale = await owner.post('/updates', { ...old, ...all });
  assert.equal(stale.status, 412);
  assert.doesNotMatch(await stale.text(), /required checked/u);
  assert.equal(read().draft?.reviewer, undefined);
  assert.equal(read().live, undefined);
});

test('bounded report navigation, scoped revocation and a stable back page', async (t) => {
  const { owner, reviewer, store, save, submit } = await fixture(t);
  for (let i = 1; i <= 21; i++)
    assert.equal((await submit({ ...save(), report: 'r' + i, en: 'Draft ' + i + ' body' })).status, 303);
  const html = await (await owner.get('/updates?id=p')).text();
  const next = html.match(/href="(\/updates\?id=p&amp;before=\d+&amp;lang=en)"/u)![1]!.replaceAll('&amp;', '&');
  assert.doesNotMatch(html, /Draft 1 body/u);
  assert.equal((await submit({ ...save(), report: 'r22' })).status, 303);
  const older = await (await owner.get(next)).text();
  assert.match(older, /Draft 1 body/u);
  assert.doesNotMatch(older, /Older reports|Draft 2 body/u);
  store.db.run("DELETE FROM members WHERE page='p' AND principal=?", [reviewer.principal]);
  assert.equal((await reviewer.get(next)).status, 403);
  assert.equal((await owner.get('/updates?id=p&before=invalid')).status, 400);
  assert.equal((await owner.get('/updates?id=p&before=0')).status, 400);
});

test('only a new update can opt in to a second notification at the same stage', async (t) => {
  const { owner, save, submit, vote, read, store } = await fixture(t, 'launch');
  const decide = (action: string) => owner.post('/updates', vote(action));
  assert.equal((await submit(save())).status, 303);
  assert.equal((await decide('submit')).status, 303);
  assert.equal((await decide('publish')).status, 303);
  const changed = { tr: 'Gecikmeleri inceliyoruz.', reason: 'progress' };
  for (const notify of ['yes', 'policy']) {
    assert.equal((await submit({ ...save(), ...changed, notify })).status, 303);
    const invalid = await decide('submit');
    assert.equal(invalid.status, 422);
    assert.match(await invalid.text(), /select Translation only/u);
  }
  assert.equal((await submit({ ...save(), ...changed, change: 'translation', sourceRevision: '1' })).status, 303);
  assert.equal((await decide('submit')).status, 303);
  assert.equal((await decide('publish')).status, 409);
  assert.equal(read().live!.revision, 1);
  assert.equal(store.db.all('SELECT 1 FROM publication_event').length, 1);
  assert.equal(
    (await submit({ ...save(), ...changed, en: 'Work continues on the queue.', notify: 'yes' })).status,
    303
  );
  assert.equal((await decide('submit')).status, 303);
  assert.equal((await decide('publish')).status, 303);
  assert.equal(store.db.all('SELECT 1 FROM publication_event WHERE notify=1').length, 2);
});

test('a downgraded page recovers template text as a new manual draft', async (t) => {
  const { owner, store, save, path, read, vote, createTemplate } = await fixture(t);
  const template = await createTemplate('Service delay', 'Hizmet gecikmesi');
  assert.equal((await owner.post('/updates', { ...save(), action: 'apply', template })).status, 303);
  assert.equal((await owner.post('/updates', vote('submit'))).status, 303);
  store.db.run("UPDATE platforms SET plan='launch' WHERE domain='example.com'");
  store.db.run("UPDATE pages SET settings=json_set(settings,'$.plan','launch') WHERE id='p'");
  assert.equal((await owner.post('/updates', vote('publish'))).status, 409);
  const edit = await (await owner.get(path + '&edit=1')).text();
  assert.match(edit, /Service delay/u);
  assert.match(edit, /name="pin" value=""/u);
  assert.doesNotMatch(edit, /Use a template/u);
  const recovered = { ...save(), pin: '', en: 'Service delay', tr: 'Hizmet gecikmesi' };
  assert.equal((await owner.post('/updates', recovered)).status, 303);
  assert.equal(read().draft?.candidate.template, undefined);
  assert.equal(read().draft?.state, 'draft');
  assert.equal((await owner.post('/updates', vote('publish'))).status, 409);
  assert.equal((await owner.post('/updates', vote('submit'))).status, 303);
  assert.equal((await owner.post('/updates', vote('publish'))).status, 303);
});

test('incompatible template variables explain how to recover and preserve manual input', async (t) => {
  const { owner, save, read, createTemplate } = await fixture(t, 'team', ['Web <Beta>', 'API']);
  const apply = (template: string, stage: string) =>
    owner.post('/updates', { ...save(), stage, action: 'apply', template });
  const next = await createTemplate('Update at {next}');
  const closed = await apply(next, 'resolved');
  assert.equal(closed.status, 422);
  const html = await closed.text();
  assert.ok(html.includes('template without {next}'));
  assert.match(html, /Requires next update/u);
  assert.match(html, /Investigating intermittent delays/u);
  const unsafe = await apply(await createTemplate('Checking {service}'), 'investigating');
  assert.equal(unsafe.status, 422);
  assert.ok((await unsafe.text()).includes('template without {service}'));
  assert.equal(read().version, 0);
  assert.equal((await apply(next, 'investigating')).status, 303);
  assert.equal(read().draft?.candidate.text.en, 'Update at 2026-12-21T00:30:00Z');
});

test('switching editing language preserves invalid and conflicting fields without a save', async (t) => {
  const { owner, save, submit, read } = await fixture(t);
  const draft = {
    ...save(),
    en: 'Private <text>',
    zone: 'Europe/Berlin',
    stage: 'scheduled',
    reason: 'maintenance',
    start: '2027-03-28T02:30',
    end: '2027-03-28T04:00',
    startOffset: '+01:00',
    endOffset: '+02:00',
  };
  const error = await owner.post('/updates', draft);
  assert.equal(error.status, 422);
  assert.match(await error.text(), /formaction="\/updates\?id=p&amp;new=maintenance&amp;lang=tr"/u);
  const toggle = { ...draft, action: 'language' };
  const changed = await owner.post('/updates?lang=tr', toggle);
  assert.equal(changed.status, 200);
  const html = await changed.text();
  assert.match(html, /Kaydedilmemiş değişiklikler/u);
  assert.match(html, /Private &lt;text&gt;/u);
  assert.match(html, /name="start" value="2027-03-28T02:30"/u);
  assert.match(html, /name="keys" type="checkbox" value="[^"]+" checked/u);
  assert.equal(read().version, 0);
  assert.equal((await submit({ ...draft, start: '2027-03-28T01:30', en: 'Current' })).status, 303);
  const stale = await owner.post('/updates?lang=tr', toggle);
  assert.equal(stale.status, 412);
  assert.match(await stale.text(), /Son kayıtlı sürüm/u);
  const comparison = await owner.post('/updates?lang=en', { ...toggle, version: '1', conflict: '1' });
  const contents = await comparison.text();
  assert.match(contents, /Latest saved revision/u);
  assert.match(contents, /Current/u);
  assert.match(contents, /Private &lt;text&gt;/u);
  assert.match(contents, /name="reconcile" required/u);
  const target = contents.match(/formaction="([^"]+)"/u)![1]!.replaceAll('&amp;', '&');
  assert.equal(target, '/updates?id=p&report=' + draft.report + '&edit=1&lang=tr');
  assert.match(await (await owner.get(target)).text(), /Current/u);
  assert.equal(read().version, 1);
});

test('editing a v1 draft retains its chosen stage before first publication', async (t) => {
  const { api, owner, read, keys, save, path, submit } = await fixture(t);
  const created = await api('draft', {
    schema: '1.0',
    report: read().report,
    keys,
    lang: 'en',
    text: 'Recovered',
    notify: false,
    stage: 'resolved',
    reason: 'recovery',
    next: null,
  });
  assert.equal(created.status, 201);
  const edit = await (await owner.get(path + '&edit=1')).text();
  const choices = edit.split('<select name="stage">')[1]!.split('</select>')[0]!;
  const stage = choices.match(/<option value="([^"]+)" selected/u)![1]!;
  assert.equal(stage, 'resolved');
  assert.match(edit, /The first publication requires · Investigating/u);
  assert.equal((await submit({ ...save(), stage, reason: 'recovery', en: 'Recovered', next: '' })).status, 303);
  assert.equal(read().draft?.candidate.stage, 'resolved');
});

test('held windows are marked on the report list and explain the available recovery on detail', async (t) => {
  const { owner, save, submit, vote, path, store } = await fixture(t, 'launch');
  const schedule = {
    ...save(),
    stage: 'scheduled',
    reason: 'maintenance',
    zone: 'UTC',
    start: '2026-12-21T01:00',
    end: '2026-12-21T02:00',
    startOffset: '+00:00',
    endOffset: '+00:00',
  };
  assert.equal((await submit(schedule)).status, 303);
  assert.equal((await owner.post('/updates', vote('submit'))).status, 303);
  assert.equal((await owner.post('/updates', vote('publish'))).status, 303);
  assert.doesNotMatch(await (await owner.get('/updates?id=p')).text(), /Automatic transitions paused/u);
  const translation = {
    ...schedule,
    version: '3',
    operation: randomToken(18),
    change: 'translation',
    sourceRevision: '1',
    tr: 'Bakım planlandı.',
  };
  assert.equal((await submit(translation)).status, 303);
  const preview = await (await owner.get(path)).text();
  assert.match(preview, /original recipient cutoff/u);
  assert.match(preview, /Notification preview/u);
  store.db.run("UPDATE maintenance_job SET state='held'");
  assert.match(await (await owner.get('/updates?id=p')).text(), /Automatic transitions paused/u);
  assert.match(await (await owner.get(path)).text(), /reschedule or cancel/u);
});

test('viewers cannot open report drafts or template copy', async (t) => {
  const { reviewer, store, save, submit, path } = await fixture(t);
  assert.equal((await submit(save())).status, 303);
  store.db.run("UPDATE members SET role='viewer' WHERE principal=?", [reviewer.principal]);
  for (const route of ['/updates?id=p', path, path + '&edit=1', '/templates?id=p']) {
    const denied = await reviewer.get(route);
    assert.equal(denied.status, 403);
    assert.doesNotMatch(await denied.text(), /intermittent/u);
  }
});

test('unfinished maintenance times survive autosave and cannot produce a schedule before completion', async (t) => {
  const { owner, save, submit, vote, path, read, store } = await fixture(t);
  const window = {
    stage: 'scheduled',
    reason: 'maintenance',
    zone: 'Europe/Istanbul',
    start: '2026-12-21T16:00',
    end: '',
    startOffset: '+03:00',
    endOffset: '+03:00',
  };
  assert.equal((await submit({ ...save(), ...window }, true)).status, 200);
  const preview = await (await owner.get(path)).text();
  assert.match(preview, /Complete the maintenance window/u);
  assert.doesNotMatch(preview, /value="submit"/u);
  const recovered = await (await owner.get(path + '&edit=1&lang=tr')).text();
  assert.match(recovered, /Gecikmeler inceleniyor/u);
  assert.match(recovered, /name="start" value="2026-12-21T16:00"/u);
  assert.match(recovered, /name="zone" value="Europe\/Istanbul"/u);
  assert.equal((await owner.post('/updates', vote('submit'))).status, 422);
  assert.equal(store.db.get('SELECT 1 FROM maintenance_job'), undefined);
  assert.equal((await submit({ ...save(), ...window, end: '2026-12-21T17:00' })).status, 303);
  assert.equal(read().draft?.candidate.draftWindow, undefined);
  assert.equal(read().draft?.candidate.interval?.begins, Date.UTC(2026, 11, 21, 13));
  assert.equal((await owner.post('/updates', vote('submit'))).status, 303);
});

test('adding a translation in the portal keeps v1 second precision through review and publication', async (t) => {
  const { owner, api, path, keys, save, submit, read, vote } = await fixture(t, 'launch');
  const wire = {
    schema: '1.0',
    report: read().report,
    stage: 'investigating',
    keys,
    lang: 'en',
    text: save().en,
    notify: false,
    reason: 'uncertain-impact',
    next: '2026-12-21T00:30:55Z',
    impact: 'degraded',
    until: '2026-12-21T00:20:42Z',
  };
  assert.equal((await api('draft', wire)).status, 201);
  const edit = await (await owner.get(path + '&edit=1')).text();
  const next = edit.match(/name="next" value="([^"]+)" type="datetime-local" step="1"/u)![1]!;
  const until = edit.match(/name="until" value="([^"]+)" type="datetime-local" step="1"/u)![1]!;
  assert.match(edit, /name="notify" type="radio" value="no" checked/u);
  const fields = { ...save(), next, until, impact: wire.impact, notify: 'no' };
  assert.equal((await submit({ ...fields, next: '2026-12-21T00:30:55.123' })).status, 422);
  assert.equal((await submit(fields)).status, 303);
  const preview = await (await owner.get(path)).text();
  assert.match(preview, /00:30:55 UTC/u);
  assert.match(preview, /00:20:42 UTC/u);
  assert.equal((await owner.post('/updates', vote('submit'))).status, 303);
  assert.equal((await api('publish', wire)).status, 201);
});

test('recovered drafts retain stage defaults or explicit opt-out when impact changes', async (t) => {
  const { owner, path, save, submit, read, vote } = await fixture(t, 'launch');
  assert.equal((await submit({ ...save(), notify: 'no' })).status, 303);
  assert.equal((await owner.post('/updates', vote('submit'))).status, 303);
  assert.equal((await owner.post('/updates', vote('publish'))).status, 303);
  for (const mode of ['policy', 'no', 'yes']) {
    const progress = { ...save(), reason: 'progress', sourceRevision: '1', notify: mode, en: 'Checking delays' };
    assert.equal((await submit(progress, true)).status, 200);
    assert.equal(read().draft?.candidate.notify, mode === 'yes');
    const edit = await (await owner.get(path + '&edit=1')).text();
    const notify = edit.match(/name="notify" type="radio" value="([^"]+)" checked/u)![1]!;
    assert.equal(notify, mode);
    assert.equal(
      (
        await submit({
          ...save(),
          notify,
          sourceRevision: '1',
          reason: 'confirmed-impact',
          impact: 'down',
          until: '2026-12-21T00:10',
        })
      ).status,
      303
    );
    assert.equal(read().draft?.candidate.notify, mode !== 'no');
  }
});

test('clearing expired emphasis is silent, and retries keep the choice made before expiry', async (t) => {
  const { owner, save, submit, vote, read, advance } = await fixture(t, 'launch');
  assert.equal((await submit({ ...save(), notify: 'no', impact: 'degraded', until: '2026-12-21T00:01' })).status, 303);
  assert.equal((await owner.post('/updates', vote('submit'))).status, 303);
  assert.equal((await owner.post('/updates', vote('publish'))).status, 303);
  const correction = () => ({ ...save(), sourceRevision: '1', change: 'correction', en: 'Checking delays' });
  const before = correction();
  assert.equal((await submit(before)).status, 303);
  assert.equal(read().draft?.candidate.notify, true);
  advance(60000);
  assert.equal((await submit(before)).status, 303);
  assert.equal((await submit({ ...before, en: 'Another edit' })).status, 409);
  assert.equal((await submit(correction())).status, 303);
  assert.equal(read().draft?.candidate.notify, false);
  assert.equal((await owner.post('/updates', vote('submit'))).status, 303);
});
