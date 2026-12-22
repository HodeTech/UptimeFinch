import assert from 'node:assert/strict';
import test from 'node:test';
import { randomToken } from '../src/lib/crypto.ts';
import {
  renderTemplate,
  templateDependencies,
  templateExists,
  templates,
  validateCalendar,
} from '../src/release/editorial/templates.ts';
import { localeBlockers } from '../src/release/branding/locale-data.ts';
import { seedMonitor } from './support/monitors.ts';
import { release } from './support/release.ts';

type Session = Awaited<ReturnType<ReturnType<typeof release>['signIn']>>;
async function templateFields(user: Session, path = '/templates?id=p') {
  const response = await user.get(path);
  assert.equal(response.status, 200);
  const html = await response.text();
  const read = (name: string) => html.match(new RegExp('name="' + name + '" value="([^"]+)"', 'u'))![1]!;
  return {
    id: 'p',
    action: 'save',
    claim: read('claim'),
    template: read('template'),
    revision: read('revision'),
    operation: read('operation'),
    category: 'maintenance',
    name: 'Database work',
    review: 'on',
    text_en: '{service} starts at {start}.',
    text_tr: '{service} için başlangıç {start}.',
  };
}

test('template revisions are scoped snapshots with reviewed typed substitutions and upcoming translations', async (t) => {
  const { store, signIn } = release(t);
  const owner = await signIn('management', 'owner@one.test');
  const { page, binding, keys } = seedMonitor(store, owner.principal);
  const other = seedMonitor(store, owner.principal, { page: 'q', domain: 'example.org', plan: 'scale' });
  const input = await templateFields(owner);
  const post = (change: Record<string, string> = {}) => owner.post('/templates', { ...input, ...change });
  const response = await post();
  assert.equal(response.status, 303);
  const receipt = response.headers.get('location')!;
  assert.match(await (await owner.get(receipt)).text(), /Template saved/u);
  assert.equal((await post()).headers.get('location'), receipt);
  const toggle = await owner.post('/templates?lang=tr', {
    ...(await templateFields(owner, receipt)),
    action: 'language',
    name: 'Unsaved',
  });
  const target = (await toggle.text()).match(/formaction="([^"]+)"/u)![1]!.replaceAll('&amp;', '&');
  assert.equal(target, '/templates?id=p&template=' + input.template + '&lang=en');
  assert.match(await (await owner.get(target)).text(), /Database work/u);
  assert.equal((await post({ name: 'Replay changed' })).status, 409);
  const conflict = await post({ operation: randomToken(18), text_en: 'Another update' });
  assert.equal(conflict.status, 409);
  assert.match(await conflict.text(), /Another update/u);
  const first = templates(store, page, binding)[0]!;
  assert.equal(first.revision, 1);
  assert.equal(templateExists(store, page, binding, first, 'incident'), false);
  assert.equal(templateExists(store, other.page, other.binding, first), false);
  assert.deepEqual(templates(store, page, other.binding), []);
  assert.throws(() => renderTemplate(store, page, binding, first, other.keys, store.now, null));
  assert.throws(() => renderTemplate(store, page, binding, first, keys, null, null));
  assert.deepEqual(renderTemplate(store, page, binding, first, keys, store.now, null), {
    en: 'Web, API starts at 2026-12-21T00:00:00Z.',
    tr: 'Web, API için başlangıç 2026-12-21T00:00:00Z.',
  });
  assert.equal(localeBlockers(['en', 'tr', 'es'], templateDependencies(store, page, binding))[0]?.locale, 'es');
  const edit = await templateFields(owner, receipt);
  assert.equal(
    (
      await owner.post('/templates', {
        ...edit,
        text_en: 'Work begins at {start}.',
        text_es: 'Comienza a las {start}.',
      })
    ).status,
    303
  );
  assert.equal(templates(store, page, binding)[0]!.revision, 2);
  assert.equal(templateExists(store, page, binding, first, 'maintenance'), true);
  assert.equal(
    renderTemplate(store, page, binding, first, keys, store.now, null).en,
    'Web, API starts at 2026-12-21T00:00:00Z.'
  );
  assert.deepEqual(localeBlockers(['es'], templateDependencies(store, page, binding)), []);
  assert.throws(() => store.db.run("UPDATE editorial_template SET name='Altered'"));
  validateCalendar(store.db.raw);
  store.db.run("UPDATE platforms SET plan='launch' WHERE domain='example.com'");
  assert.equal((await post()).status, 403);
  assert.deepEqual(templates(store, page, binding), []);
  assert.equal(templateExists(store, page, binding, first), false);
  store.db.run("UPDATE platforms SET plan='team' WHERE domain='example.com'");
  assert.equal(templates(store, page, binding)[0]?.revision, 2);
  assert.equal(templateExists(store, page, binding, first), true);
});

test('two editors racing on the same template cannot overwrite each other', async (t) => {
  const { store, signIn } = release(t);
  const owner = await signIn('management', 'owner@one.test');
  const editor = await signIn('management', 'customer@one.test');
  const { page, binding } = seedMonitor(store, owner.principal);
  store.db.run("INSERT INTO members VALUES ('p',?,'editor')", [editor.principal]);
  const saved = await owner.post('/templates', await templateFields(owner));
  const path = saved.headers.get('location')!;
  const changes = await Promise.all([owner, editor].map((user) => templateFields(user, path)));
  const names = ['Owner edit', 'Editor edit'];
  const results = await Promise.all(
    [owner, editor].map((user, i) => user.post('/templates', { ...changes[i]!, name: names[i]! }))
  );
  assert.deepEqual(results.map((r) => r.status).sort((a, b) => a - b), [303, 409]);
  const latest = templates(store, page, binding)[0]!;
  assert.equal(latest.revision, 2);
  assert.equal(latest.name, names[results.findIndex((r) => r.status === 303)]);
  validateCalendar(store.db.raw);
});

test('template management rejects unsafe variables, missing translations and withdrawn authority', async (t) => {
  const { store, signIn } = release(t);
  const owner = await signIn('management', 'owner@one.test');
  const member = await signIn('management', 'customer@one.test');
  const { page, binding, keys } = seedMonitor(store, owner.principal);
  const input = await templateFields(owner);
  const post = (change: Record<string, string> = {}) => owner.post('/templates?lang=tr', { ...input, ...change });
  assert.equal((await post({ csrf: 'invalid' })).status, 403);
  assert.equal((await post({ extra: 'field' })).status, 400);
  for (const text_en of [
    '{secret}',
    '{service.name}',
    '${service}',
    '{{service}}',
    '{next',
    'https://example.com',
    '<b>word</b>',
    'a'.repeat(1001),
  ]) {
    const rejected = await post({ text_en });
    assert.equal(rejected.status, 422);
    const html = await rejected.text();
    assert.match(html, /role="alert"/u);
    assert.match(html, /Duyuru şablonları/u);
    assert.ok(!html.includes('<b>word</b>'));
  }
  assert.equal((await post({ text_tr: '' })).status, 422);
  assert.equal((await post({ category: 'incident' })).status, 422);
  assert.equal((await post({ review: '' })).status, 422);
  assert.deepEqual(templates(store, page, binding), []);
  assert.equal((await member.get('/templates?id=p')).status, 403);
  store.db.run("INSERT INTO members(page,principal,role) VALUES('p',?,'editor')", [member.principal]);
  const accepted = {
    ...(await templateFields(member)),
    text_en: 'Next at {next}',
    text_tr: 'Sonraki {next}',
    category: 'incident',
  };
  assert.equal((await member.post('/templates', accepted)).status, 303);
  const item = templates(store, page, binding)[0]!;
  assert.throws(() => renderTemplate(store, page, binding, item, keys, null, null));
  assert.equal(renderTemplate(store, page, binding, item, keys, null, store.now).en, 'Next at 2026-12-21T00:00:00Z');
  store.db.run('DELETE FROM members WHERE principal=?', [member.principal]);
  assert.equal((await member.post('/templates', accepted)).status, 403);
  store.db.run("UPDATE pages SET proof='new-proof' WHERE id='p'");
  assert.equal((await post()).status, 409);
  assert.equal(store.db.get('SELECT 1 FROM editorial_template'), undefined);
  validateCalendar(store.db.raw);
});
