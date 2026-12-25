import assert from 'node:assert/strict';
import test from 'node:test';
import { release } from './support/release.ts';
import { fixture, hidden, reviewers } from './support/admissions.ts';
import { normalize, settings, type Candidate } from '../src/release/admissions/proposal.ts';
import { validateAdmissions } from '../src/release/admissions/validate.ts';

test('A single Turkish name and a manual choice are sufficient through approval and workspace creation', async (t) => {
  const env = release(t, true);
  const app = await fixture(env);
  const path = '/applications?id=' + app.id + '&lang=tr';
  const empty = await (await app.user.get(path)).text();
  assert.match(empty, /name="tr0" value=""/u);
  assert.doesNotMatch(empty, /<input name="(?:product|tr|en)"|value="API"/u);
  const form = { ...app.data(), ...app.fields, primary: 'tr', rows: '1', tr0: ' Oturum   açma ', kind0: 'manual' };
  const extra = await app.raw({ ...form, action: 'add' });
  assert.equal(extra.status, 200);
  assert.match(await extra.text(), /name="tr1" value=""/u);
  const review = await (await app.raw({ ...form, action: 'preview' })).text();
  const candidate: Candidate = JSON.parse(hidden(review, 'candidate'));
  const live = JSON.parse(settings(candidate));
  assert.deepEqual(live.languages, ['tr']);
  assert.deepEqual(live.labels, { main: { tr: 'Oturum açma' } });
  assert.equal(candidate.requests, undefined);
  assert.equal(app.get().digest, '');
  await app.save(review);
  await app.submit();
  const submitted = await (await app.user.get(path)).text();
  assert.match(submitted, /TXT/u);
  assert.match(submitted, /CNAME/u);
  const { second, verify } = await reviewers(env, app);
  assert.equal((await second.post('/applications', await verify())).status, 303);
  const workspace = env.store.db.get<{ settings: string }>('SELECT settings FROM admission_workspace WHERE id=?', [
    app.id,
  ])!;
  assert.deepEqual(JSON.parse(workspace.settings), live);
  validateAdmissions(env.store.db.raw, env.store.config.secret);
});

test('Additional languages follow the visitor choice, independent of portal locale, with explicit fallback and duplicates checked', async (t) => {
  const app = await fixture(release(t, true));
  const form = {
    ...app.data(),
    ...app.fields,
    rows: '2',
    primary: 'fr',
    show_en: 'on',
    show_tr: 'on',
    show_de: 'on',
    show_es: 'on',
    fr0: 'Connexion',
    tr0: 'Giriş',
    de0: 'Anmeldung',
    kind0: 'manual',
    fr1: 'Recherche',
    tr1: 'Arama',
    kind1: 'manual',
  };
  const translated = await app.raw({ ...form, action: 'translate', panel: 'services' });
  assert.equal(translated.status, 200);
  assert.match(await translated.text(), /name="tr1" value="Arama"/u);
  const response = await app.raw({ ...form, action: 'preview', es1: 'connexion' });
  assert.equal(response.status, 422);
  assert.match(await response.text(), /href="#app-es1"/u);
  const review = await (await app.raw({ ...form, action: 'preview' })).text();
  const d: Candidate = JSON.parse(hidden(review, 'candidate'));
  const live = JSON.parse(settings(d));
  assert.equal(live.primary, 'fr');
  assert.deepEqual(live.languages, ['en', 'tr', 'de', 'fr', 'es']);
  assert.deepEqual(live.labels.main, {
    en: 'Connexion',
    tr: 'Giriş',
    de: 'Anmeldung',
    fr: 'Connexion',
    es: 'Connexion',
  });
  assert.deepEqual(d.manifest.components[0]!.labels, { en: 'Connexion', tr: 'Giriş' });
  assert.throws(() => normalize(app.id, { ...d, audience: { languages: ['fr'], names: { fr: ['One'] } } }));
  assert.throws(() => normalize(app.id, { ...d, audience: { languages: ['en'], names: {} } }));
  await app.save(review);
  const saved = await (await app.user.get('/applications?id=' + app.id + '&edit=1')).text();
  assert.match(saved, /name="de0" value="Anmeldung"/u);
});

test('Revision after removing a row keeps its remaining connection, highlights the right field and rejects a modified or stale edit basis', async (t) => {
  const app = await fixture(release(t, true));
  const form = {
    ...app.data(),
    ...app.fields,
    action: 'preview',
    rows: '2',
    primary: 'tr',
    tr0: 'Giriş',
    kind0: 'manual',
    tr1: 'Arama',
    kind1: 'check',
    url1: 'https://api.alpha.example.com/health',
    marker1: 'ok',
  };
  const first = await (await app.raw(form)).text();
  const edit = await (
    await app.raw({
      ...app.data(),
      action: 'revise',
      candidate: hidden(first, 'candidate'),
      digest: hidden(first, 'digest'),
    })
  ).text();
  const changed = {
    ...form,
    basis: hidden(edit, 'basis'),
    proofOfBasis: hidden(edit, 'proofOfBasis'),
    rows: '3',
    remove0: 'on',
    tr2: 'Sepet',
    kind2: 'manual',
  };
  assert.equal((await app.raw({ ...changed, basis: changed.basis + ' ' })).status, 409);
  const error = await app.raw({ ...changed, url1: 'invalid' });
  assert.equal(error.status, 422);
  assert.match(await error.text(), /href="#app-url1"/u);
  const next = await (await app.raw(changed)).text();
  const d: Candidate = JSON.parse(hidden(next, 'candidate'));
  assert.deepEqual(
    d.manifest.components.map((x) => x.key),
    ['service-2', 'service-3']
  );
  assert.deepEqual(d.requests, [{ key: 'service-2', preference: { kind: 'probe', url: form.url1, marker: 'ok' } }]);
  await app.save(next);
  assert.equal((await app.raw(changed)).status, 409);
  assert.equal(app.get().candidate, hidden(next, 'candidate'));
});

test('All 50 service rows fit in the bounded multipart editor including the five language fields', async (t) => {
  const app = await fixture(release(t, true), 'applicant@example.test', 'scale');
  const form: Record<string, string> = { ...app.data(), ...app.fields, action: 'preview', rows: '50', primary: 'es' };
  for (let i = 0; i < 50; i++) {
    for (const field of ['en', 'tr', 'fr', 'de', 'es', 'kind', 'marker', 'series', 'url', 'region'])
      form[field + i] = '';
    form['es' + i] = 'Servicio ' + i;
    form['kind' + i] = 'manual';
  }
  const response = await app.raw(form);
  assert.equal(response.status, 200);
  const d: Candidate = JSON.parse(hidden(await response.text(), 'candidate'));
  assert.equal(d.manifest.components.length, 50);
  assert.deepEqual(JSON.parse(settings(d)).labels['service-50'], { es: 'Servicio 49' });
  assert.equal((await app.raw({ ...form, rows: '51' })).status, 400);
});
