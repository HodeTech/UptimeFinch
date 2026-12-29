import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { release } from './support/release.ts';
import { acceptOwner, termsRevision } from '../src/release/admissions/entry.ts';
import { fixture, reviewers, nonce, hidden } from './support/admissions.ts';
import { day, minute, origins, Store } from '../src/release/core.ts';
import { validateAdmissions } from '../src/release/admissions/validate.ts';
import { recheck, validateProposal, visitorLanguages, type Candidate } from '../src/release/admissions/proposal.ts';
import { validateTerms } from '../src/release/operations/terms.ts';
import { Continuity } from '../src/release/operations/continuity.ts';

test('An application is resumed privately before workspace or trial creation', async (t) => {
  const { store, signIn } = release(t);
  const user = await signIn('management', 'owner@one.test');
  store.config.operations = true;
  acceptOwner(store, user.principal, 'owner@one.test', 'team', 'tr');
  acceptOwner(store, user.principal, 'owner@one.test', 'scale', 'en');
  assert.equal(store.db.all('SELECT 1 FROM admission_application').length, 1);
  assert.deepEqual(
    { ...store.db.get<{ plan: string; locale: string }>('SELECT plan,locale FROM admission_application') },
    { plan: 'team', locale: 'tr' }
  );
  assert.equal(store.db.get('SELECT 1 FROM pages'), undefined);
  assert.equal(store.db.get('SELECT 1 FROM trial_history'), undefined);
});

const path = '/applications';
test('Both admissions use one private request with a verified owner and a held invitation receipt', async (t) => {
  const env = release(t, true),
    { signIn, store } = env;
  const sales = await signIn('admin', 'alice@one.test'),
    other = await signIn('admin', 'bo@two.test');
  const invite = { action: 'invite', plan: 'scale', locale: 'tr', email: 'person@example.test', operation: nonce() };
  assert.equal((await other.post(path, invite)).status, 403);
  for (const op of [invite.operation, invite.operation, nonce()])
    assert.equal((await sales.post(path, { ...invite, operation: op })).status, 303);
  const { user, id, get } = await fixture(env);
  assert.equal(get().plan, 'scale');
  assert.equal(get().locale, 'tr');
  assert.equal(store.db.all('SELECT 1 FROM admission_notice').length, 1);
  assert.equal((await user.get(path + '?id=' + id)).status, 200);
  assert.equal((await user.get('/setup')).status, 403);
  assert.equal((await user.get(path + '/workspace?id=' + id)).status, 403);
  assert.equal((await user.get('/opening?id=' + id)).status, 403);
  assert.equal((await sales.post(path, { ...invite, operation: nonce(), locale: 'en', plan: 'team' })).status, 303);
  assert.equal(store.db.all('SELECT 1 FROM admission_notice').length, 2);
  assert.equal(get().plan, 'scale');
});
test('Wizard and UTF-8 v1 import agree for all plans and locales, invalid imports retain the last revision', async (t) => {
  for (const offer of ['launch', 'team', 'scale'] as const)
    for (const locale of ['tr', 'en']) {
      const env = release(t, true),
        { store } = env;
      const admin = await env.signIn('admin', 'alice@one.test');
      await admin.post(path, {
        action: 'invite',
        plan: offer,
        locale,
        email: 'person@example.test',
        operation: nonce(),
      });
      const { user, id, wizard, data, get, raw, upload, save } = await fixture(env, 'person@example.test', offer);
      assert.equal(get().locale, locale);
      const template = (await (await user.get(path + '/template?id=' + id)).json()) as Candidate['manifest'];
      const label = 'ş'.repeat(240);
      template.components[0]!.labels.tr = label;
      const document = JSON.stringify(template);
      const exact = document + ' '.repeat(65536 - Buffer.byteLength(document));
      const uploaded = await upload(exact);
      assert.equal(uploaded.status, 200);
      const imported = await uploaded.text();
      const guided = await raw({ ...wizard, ...data(), tr0: label, action: 'preview' });
      assert.equal(guided.status, 200);
      assert.equal(hidden(await guided.text(), 'digest'), hidden(imported, 'digest'));
      await save(imported);
      const before = get();
      for (const source of [
        exact + ' ',
        document.replace('"owners":{', '"owners":{"\\u0064omain":"bad",'),
        document.replace('"staging"', '"production"'),
        document.replace(id, 'another'),
        document.replace('"Product"', '" Product "'),
        document.replace('"Service status"', '"Service\\ud800"'),
        document.replace('"Hizmet durumu"', '"Hizmet�"'),
        new Uint8Array([0xff]),
        '['.repeat(17) + ']'.repeat(17),
      ]) {
        const result = await upload(source);
        assert.ok([400, 413, 422].includes(result.status), String(result.status));
        assert.ok(!(await result.text()).includes('"owners":{'));
        assert.deepEqual(get(), before);
      }
      const other = await env.signIn('management', 'second@example.test', 'team');
      assert.equal((await upload(document, other)).status, 403);
      assert.equal((await other.get(path + '/template?id=' + id)).status, 403);
      assert.equal(store.db.all('SELECT 1 FROM admission_task').length, 0);
      validateAdmissions(store.db.raw, store.config.secret);
    }
});
test('current wizard and v1 import preserve the same bilingual candidate across plans and languages', async (t) => {
  for (const plan of ['launch', 'team', 'scale'] as const)
    for (const primary of ['en', 'tr'] as const) {
      const app = await fixture(release(t, true), 'person@example.test', plan);
      const fields = { ...app.fields, ...app.data(), primary, rows: '1' };
      const template = JSON.parse(app.get().candidate).manifest as Candidate['manifest'];
      template.page.productName = template.page.titles.en = template.page.titles.tr = fields.title;
      const label = 'ş'.repeat(240);
      template.components[0]!.labels.tr = label;
      const json = JSON.stringify(template);
      const manifest = new File([json, ' '.repeat(65536 - Buffer.byteLength(json))], 'input.json');
      const imported = await app.raw({ ...fields, manifest, action: 'import' });
      assert.equal(imported.status, 200);
      const review = await imported.text();
      const wizard = { ...fields, en0: 'API', tr0: label, kind0: 'manual', action: 'preview' };
      const preview = await app.raw({ ...wizard, show_en: 'on', show_tr: 'on' });
      assert.equal(preview.status, 200);
      const html = await preview.text();
      for (const key of ['digest', 'candidate']) assert.equal(hidden(html, key), hidden(review, key));
      const single = await app.raw(wizard);
      assert.equal(single.status, 200);
      assert.notEqual(hidden(await single.text(), 'digest'), hidden(review, 'digest'));
    }
});

test('previously reviewed v1 applications keep their original bytes through save and submission', async (t) => {
  const env = release(t, true);
  const app = await fixture(env);
  const current = app.get();
  const legacy = { ...JSON.parse(current.candidate), ...app.fields } as Candidate;
  assert.equal(legacy.audience, undefined);
  const { candidate, digest } = validateProposal(env.store, current, legacy);
  assert.equal(Object.hasOwn(JSON.parse(candidate), 'audience'), false);
  const saved = await app.raw({ ...app.data(), action: 'save', candidate, digest, terms: termsRevision });
  assert.equal(saved.status, 303);
  const checkLegacy = () => {
    const existing = app.get();
    assert.equal(existing.candidate, candidate);
    assert.equal(existing.digest, digest);
    assert.deepEqual(visitorLanguages(recheck(env.store, existing)), ['en', 'tr']);
    validateAdmissions(env.store.db.raw, env.store.config.secret);
  };
  checkLegacy();
  const preview = await app.upload(JSON.stringify(legacy.manifest));
  assert.equal(preview.status, 200);
  const next = JSON.parse(hidden(await preview.text(), 'candidate')) as Candidate;
  assert.deepEqual(next.audience, { languages: ['en', 'tr'], names: {} });
  checkLegacy();
  await app.submit();
  checkLegacy();
});

test('Multipart imports recognize full boundary lines across chunks and preserve boundary-like labels', async (t) => {
  const env = release(t, true);
  const app = await fixture(env);
  const manifest = JSON.parse(app.get().candidate).manifest as Candidate['manifest'];
  manifest.components[0]!.labels.en = 'API--b';
  const fields = { csrf: app.user.csrf, ...app.fields, ...app.data(), action: 'import' };
  const header =
    Object.entries(fields)
      .map(([key, value]) => '--b\r\nContent-Disposition: form-data; name="' + key + '"\r\n\r\n' + value + '\r\n')
      .join('') +
    '--b\r\nContent-Disposition: form-data; name="manifest"; filename="a--b.json"\r\nContent-Type: application/json; charset=utf-8\r\n\r\n';
  const send = (payload: string, trailer = '\r\n--b--') => {
    const data = Buffer.from(header + payload + trailer);
    return env.apps.management.request(origins.management + path, {
      method: 'POST',
      headers: {
        origin: origins.management,
        cookie: app.user.token,
        'content-type': 'multipart/form-data; boundary=b',
      },
      body: new ReadableStream({
        start(controller) {
          for (let i = 0; i < data.length; i += 3) controller.enqueue(data.subarray(i, i + 3));
          controller.close();
        },
      }),
      duplex: 'half',
    } as RequestInit);
  };
  const body = JSON.stringify(manifest);
  for (const end of ['\r\n--b--', '\r\n--b--\r\n']) {
    const result = await send(body, end);
    assert.equal(result.status, 200);
    assert.match(await result.text(), /API--b/u);
  }
  assert.equal((await send(body, '\r\n--b-X')).status, 400);
  assert.equal((await send(body, '\r\n--b--\r\nextra')).status, 400);
  const oversized = await send(body + '\r\n--bX' + ' '.repeat(65536));
  assert.equal(oversized.status, 413);
  assert.match(await oversized.text(), /65[.,]536/);
});
test('When saving a reviewed application fails, only a valid same-version candidate is preserved', async (t) => {
  const env = release(t, true);
  const app = await fixture(env);
  const before = app.get().candidate;
  const preview = await app.raw({ ...app.data(), ...app.wizard, title: 'Reviewed title', action: 'preview' });
  assert.equal(preview.status, 200);
  const body = await preview.text();
  const failed = await app.raw({
    ...app.data(),
    action: 'save',
    candidate: hidden(body, 'candidate'),
    digest: hidden(body, 'digest'),
    terms: 'old',
  });
  assert.equal(failed.status, 409);
  assert.match(await failed.text(), /value="Reviewed title"/u);
  assert.equal(app.get().candidate, before);
  const suffix = await app.raw({
    ...app.data(),
    ...app.wizard,
    domain: 'co.uk',
    host: 'status.example.co.uk',
    action: 'preview',
  });
  assert.equal(suffix.status, 422);
});

test('A stale wizard cannot reapply indexed edits to services replaced by another tab', async (t) => {
  const app = await fixture(release(t, true));
  const stale = { ...app.data(), ...app.wizard, en0: 'Stale label', remove0: 'on', action: 'preview' };
  const { manifest } = JSON.parse(app.get().candidate) as Candidate;
  manifest.components[0]!.key = 'replacement';
  manifest.components[0]!.labels.en = 'Saved label';
  await app.save(await (await app.upload(JSON.stringify(manifest))).text());
  const saved = app.get();
  const conflict = await app.raw(stale);
  assert.equal(conflict.status, 409);
  const html = await conflict.text();
  assert.match(html, /latest saved values/);
  assert.match(html, /name="en0" value="Saved label"/);
  assert.doesNotMatch(html, /Stale label|name="remove0" checked/);
  assert.equal(hidden(html, 'version'), String(saved.version));
  const invalid = await app.raw({
    ...app.data(),
    ...app.wizard,
    en0: 'Correctable label',
    host: '',
    action: 'preview',
  });
  assert.equal(invalid.status, 422);
  assert.match(await invalid.text(), /name="en0" value="Correctable label"/);
  assert.deepEqual(app.get(), saved);
});
test('An applicant and assigned reviewer can compare product, services, sources and dependencies', async (t) => {
  const env = release(t, true);
  const app = await fixture(env);
  await app.apply();
  assert.equal((await app.user.post(path, { ...app.data(), action: 'edit' })).status, 303);
  const { manifest } = JSON.parse(app.get().candidate) as Candidate;
  manifest.page.productName = 'Desk & Tools';
  manifest.components = [
    {
      key: 'gateway',
      labels: { en: 'Gateway', tr: 'Ağ geçidi' },
      source: {
        kind: 'probe',
        series: 'health',
        targetRevision: 'v2',
        url: 'https://alpha.example.com/ready',
        producers: { a: 'runner-west', b: 'runner-east' },
      },
      dependsOn: [],
    },
    {
      key: 'checkout',
      labels: { en: 'Checkout', tr: 'Ödeme' },
      source: { kind: 'traffic', series: 'sales', targetRevision: 'v3', producer: 'exporter', region: 'b' },
      dependsOn: ['gateway'],
    },
  ];
  const extended = structuredClone(manifest);
  extended.components.push({
    key: 'orders',
    labels: { en: 'Orders', tr: 'Sipariş' },
    source: { kind: 'traffic', series: 'orders', targetRevision: 'v3', producer: 'exporter', region: 'b' },
    dependsOn: ['gateway', 'checkout'],
  });
  const digest = async () => hidden(await (await app.upload(JSON.stringify(extended))).text(), 'digest');
  const firstOrder = await digest();
  extended.components[2]!.dependsOn.reverse();
  assert.equal(await digest(), firstOrder);
  const preview = await app.upload(JSON.stringify(manifest));
  assert.equal(preview.status, 200);
  const html = await preview.text();
  const compare = (page: string) => {
    assert.match(page, /<code>main<\/code>/);
    assert.match(page, /Product name · Desk &amp; Tools/);
    assert.match(page, /<code>gateway<\/code>/);
    assert.match(page, /A runner-west · B runner-east/);
    assert.match(page, /<code>checkout<\/code>/);
    assert.match(page, /Series · sales/);
    assert.match(page, /Target revision · v3/);
    assert.match(page, /Producer · exporter/);
    assert.match(page, /Region · b/);
    assert.match(page, /Dependencies · gateway/);
  };
  compare(html);
  await app.save(html);
  await app.submit();
  const { first, second, act } = await reviewers(env, app);
  const detail = path + '?id=' + app.id;
  assert.doesNotMatch(await (await first.get(detail)).text(), /Desk &amp; Tools|runner-west/);
  assert.equal((await act(first, 'claim')).status, 303);
  compare(await (await first.get(detail)).text());
  assert.equal((await second.get(detail)).status, 403);
  assert.match(await (await first.get(detail + '&lang=tr')).text(), /Bağımlılıklar · gateway/);
});
test('Returned work supersedes old authority. A private placement can be retried once after an interrupted readback', async (t) => {
  const env = release(t, true),
    { store } = env,
    { db } = store;
  const app = await fixture(env);
  await app.apply();
  const { first, second, act, verify } = await reviewers(env, app);
  const stale = await verify();
  assert.equal((await first.post(path, stale)).status, 403);
  assert.equal((await act(first, 'changes', { reason: 'Update the services.' })).status, 303);
  assert.match(await (await app.user.get(path + '?id=' + app.id)).text(), /Update the services/);
  assert.equal((await act(app.user, 'edit')).status, 303);
  await app.apply();
  assert.equal((await second.post(path, stale)).status, 409);
  const fields = await verify();
  assert.equal(db.all("SELECT 1 FROM admission_task WHERE state='open'").length, 1);
  db.exec("CREATE TRIGGER stop_readback BEFORE INSERT ON admission_workspace BEGIN SELECT RAISE(ABORT,'pause'); END;");
  assert.equal((await second.post(path, fields)).status, 503);
  assert.equal(app.get().state, 'preparing');
  assert.equal(db.all('SELECT 1 FROM trial_history').length, 0);
  assert.equal(db.all('SELECT 1 FROM host_claim').length, 0);
  assert.equal(db.all('SELECT 1 FROM admission_placement').length, 1);
  db.exec('DROP TRIGGER stop_readback');
  const start = store.now;
  const retries = await Promise.all([second.post(path, fields), second.post(path, fields)]);
  assert.deepEqual(
    retries.map((x) => x.status),
    [303, 303]
  );
  assert.equal(app.get().state, 'ready');
  assert.equal(db.all('SELECT 1 FROM admission_workspace').length, 1);
  assert.equal(db.get<{ started: number }>('SELECT started FROM trial_history')!.started, start);
  assert.equal(db.get<{ trialEnd: number }>('SELECT trialEnd FROM platforms')!.trialEnd, start + 15 * day);
  assert.equal(db.all('SELECT 1 FROM host_claim').length, 0);
  assert.equal(db.all("SELECT 1 FROM admission_notice WHERE kind='ready'").length, 1);
  assert.equal((await app.user.get(path + '/workspace?id=' + app.id)).status, 200);
  assert.equal((await app.user.get('/opening?id=' + app.id)).status, 200);
  const list = await (await app.user.get('/applications?lang=tr')).text();
  assert.ok(list.includes('/applications/workspace?id=' + app.id));
  assert.match(list, /Çalışma alanını aç/u);
  assert.match(list, /Yeni başvuru oluştur/u);
  const platform = await (await app.user.get('/portfolio?lang=tr&domain=' + app.fields.domain)).text();
  assert.match(platform, /Kuruluma devam et/u);
  validateAdmissions(db.raw, store.config.secret);
  validateTerms(db.raw);
  db.run("UPDATE admission_placement SET receipt='tampered'");
  assert.throws(() => validateAdmissions(db.raw, store.config.secret));
});
test('A failed independent trial write leaves the placement private and retryable', async (t) => {
  const env = release(t, true);
  const { store } = env;
  const ledger = new Continuity(store, ':memory:', true);
  t.after(() => ledger.db.close());
  const app = await fixture(env);
  await app.apply();
  const { second, verify } = await reviewers(env, app);
  const approve = await verify();
  const workspace = path + '/workspace?id=' + app.id;
  ledger.db.exec('PRAGMA query_only=ON');
  assert.equal((await second.post(path, approve)).status, 503);
  assert.equal(app.get().state, 'preparing');
  assert.equal((await app.user.get(workspace)).status, 403);
  for (const table of ['platforms', 'admission_workspace', 'trial_history', 'term_reminder'])
    assert.equal(store.db.get('SELECT 1 FROM ' + table), undefined);
  assert.equal(store.db.get("SELECT 1 FROM admission_notice WHERE kind='ready'"), undefined);
  assert.equal(ledger.db.get('SELECT 1 FROM consumed'), undefined);
  const pilot = await env.signIn('management', 'owner@one.test');
  assert.equal((await pilot.get('/setup')).status, 403);
  assert.equal((await pilot.post('/setup', { action: 'submit' })).status, 403);
  assert.equal((await second.post('/reviews', { action: 'approve' })).status, 404);
  ledger.db.exec('PRAGMA query_only=OFF');
  env.advance(minute);
  for (let i = 0; i < 2; i++) assert.equal((await second.post(path, approve)).status, 303);
  assert.equal((await app.user.get(workspace)).status, 200);
  assert.deepEqual(ledger.db.all('SELECT * FROM consumed'), store.db.all('SELECT * FROM trial_history'));
  assert.equal(ledger.db.get<{ started: number }>('SELECT started FROM consumed')!.started, store.now);
  validateAdmissions(store.db.raw, store.config.secret);
  validateTerms(store.db.raw);
});

for (const rotated of [false, true])
  test('Witnessed placement after interrupted commit, replaced reviewer credentials = ' + rotated, async (t) => {
    const env = release(t, true);
    const { store } = env;
    const ledger = new Continuity(store, ':memory:', true);
    t.after(() => ledger.db.close());
    const app = await fixture(env);
    await app.apply();
    const { second, verify } = await reviewers(env, app);
    const approve = await verify();
    const write = ledger.consume.bind(ledger);
    const start = store.now;
    const fault = t.mock.method(ledger, 'consume', (...args: Parameters<typeof write>) => {
      write(...args);
      throw new Error('Lost writer commit');
    });
    assert.equal((await second.post(path, approve)).status, 503);
    fault.mock.restore();
    assert.equal(app.get().state, 'preparing');
    assert.equal(store.db.get('SELECT 1 FROM trial_history'), undefined);
    assert.equal(ledger.db.get<{ started: number }>('SELECT started FROM consumed')!.started, start);
    const { lineage, domain } = ledger.db.get<{ lineage: string; domain: string }>('SELECT * FROM consumed')!;
    assert.throws(() => ledger.resume(domain, lineage, 'first', 'different-placement'));
    store.db.exec("DELETE FROM admission_placement; UPDATE admission_task SET state='held'");
    env.advance(day + minute);
    const next = await reviewers(env, app);
    const { reservation } = store.db.get<{ reservation: string }>('SELECT reservation FROM admission_task')!;
    if (rotated) {
      store.db.run("UPDATE account_state SET status='suspended',generation=generation+1 WHERE principal=?", [
        next.first.principal,
      ]);
      store.db.run("UPDATE account_state SET status='active',generation=generation+1 WHERE principal=?", [
        next.first.principal,
      ]);
      assert.equal((await next.act(next.second, 'retry', { reservation })).status, 403);
      assert.equal(store.db.get('SELECT 1 FROM trial_history'), undefined);
      return;
    }
    const review = await (await next.second.get(path + '?id=' + app.id)).text();
    assert.match(review, /value="retry"/u);
    assert.doesNotMatch(review, /value="reopen"/u);
    assert.equal((await next.act(next.first, 'reopen')).status, 409);
    assert.equal((await next.act(next.first, 'retry', { reservation })).status, 403);
    store.config.prove = async () => false;
    assert.equal((await next.act(next.second, 'retry', { reservation })).status, 409);
    store.config.prove = async () => true;
    assert.equal((await next.act(next.second, 'retry', { reservation })).status, 303);
    assert.equal(app.get().state, 'ready');
    assert.equal(store.db.get<{ started: number }>('SELECT started FROM trial_history')!.started, start);
    assert.equal(store.db.get<{ trialEnd: number }>('SELECT trialEnd FROM platforms')!.trialEnd, start + 15 * day);
    assert.equal(store.db.all("SELECT 1 FROM admission_notice WHERE kind='ready'").length, 1);
    ledger.reconcile();
    validateAdmissions(store.db.raw, store.config.secret);
    validateTerms(store.db.raw);
  });

test('A pre-approval checkpoint cannot restart a witnessed trial under a new reservation or product alias', async (t) => {
  const env = release(t, true);
  const { store } = env;
  const dir = mkdtempSync(join(tmpdir(), 'uf-trial-'));
  const file = join(dir, 'ledger.sqlite');
  const snapshot = join(dir, 'before.sqlite');
  const ledger = new Continuity(store, file, true);
  t.after(() => {
    ledger.db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const app = await fixture(env);
  await app.apply();
  const { second, verify } = await reviewers(env, app);
  const approve = await verify();
  store.db.run('VACUUM INTO ?', [snapshot]);
  assert.equal((await second.post(path, approve)).status, 303);
  const original = ledger.db.get('SELECT * FROM consumed');
  env.advance(minute);
  const restored = new Store(snapshot, store.config, store.clock);
  try {
    // The prepaid period advances the independent fence at activation. A snapshot
    // from before approval must now be rejected before it can serve any request.
    assert.throws(() => new Continuity(restored, file), { status: 503 });
    assert.equal(ledger.blocked('beta.example.com', 'other-lineage', 'first'), true);
    assert.equal(restored.db.get('SELECT 1 FROM admission_workspace'), undefined);
    assert.equal(restored.db.get('SELECT 1 FROM trial_history'), undefined);
    assert.deepEqual(ledger.db.all('SELECT * FROM consumed'), [original]);
  } finally {
    restored.db.close();
  }
});

test('An expired or revoked reviewer cannot authorize the final activation', async (t) => {
  const env = release(t, true);
  const app = await fixture(env);
  await app.apply();
  const { first, second, verify } = await reviewers(env, app);
  const fields = await verify();
  env.store.db.run('DELETE FROM sessions WHERE principal=?', [first.principal]);
  assert.equal((await second.post(path, fields)).status, 403);
  env.advance(5 * minute);
  assert.equal((await second.post(path, fields)).status, 401);
  assert.equal(env.store.db.all('SELECT 1 FROM trial_history').length, 0);
});

test('Proof checks respect receipts, cooldown and current ownership before approval', async (t) => {
  const env = release(t, true);
  const app = await fixture(env);
  await app.apply();
  const { first, second, act } = await reviewers(env, app);
  assert.equal((await act(first, 'claim')).status, 303);
  const request = { ...app.data(), action: 'check', organization: 'company', product: 'first' };
  let checks = 0;
  env.store.config.prove = async () => {
    checks++;
    await new Promise<void>((resolve) => setImmediate(resolve));
    return true;
  };
  const concurrent = await Promise.all([first.post(path, request), first.post(path, request)]);
  assert.deepEqual(
    concurrent.map((response) => response.status),
    [303, 303]
  );
  assert.equal((await first.post(path, request)).status, 303);
  assert.equal((await first.post(path, { ...request, product: 'other' })).status, 409);
  assert.equal((await first.post(path, { ...request, operation: nonce() })).status, 429);
  assert.equal(checks, 1);
  const evidence = env.store.db.get<{ evidence: string }>('SELECT evidence FROM admission_task')!.evidence;
  assert.equal((await act(first, 'recommend', { evidence })).status, 303);
  const approve = { ...app.data(), action: 'approve', evidence };
  env.store.config.prove = async () => false;
  assert.equal((await second.post(path, approve)).status, 409);
  assert.equal(app.get().state, 'submitted');
  assert.equal(env.store.db.get('SELECT 1 FROM trial_history'), undefined);
  env.store.config.prove = async () => true;
  assert.equal((await second.post(path, approve)).status, 303);
  env.store.config.prove = async () => false;
  assert.equal((await second.post(path, approve)).status, 303);
});

test('After an interrupted placement, a fresh review can activate the revision without duplicate notices', async (t) => {
  const env = release(t, true);
  const { db } = env.store;
  const app = await fixture(env);
  await app.apply();
  const original = await reviewers(env, app);
  const approve = await original.verify();
  db.exec("CREATE TRIGGER pause BEFORE INSERT ON admission_workspace BEGIN SELECT RAISE(ABORT,'pause'); END;");
  assert.equal((await original.second.post(path, approve)).status, 503);
  db.exec('DROP TRIGGER pause');
  const notice = db.get("SELECT * FROM admission_notice WHERE kind='approved'");
  assert.ok(notice);
  const { reservation } = db.get<{ reservation: string }>('SELECT reservation FROM admission_task')!;
  env.store.config.prove = async () => false;
  assert.equal((await original.act(original.second, 'retry', { reservation })).status, 409);
  assert.equal((await original.second.post(path, approve)).status, 409);
  assert.equal(db.get('SELECT 1 FROM trial_history'), undefined);
  env.advance(6 * minute);
  const next = await reviewers(env, app);
  assert.equal((await next.act(next.second, 'retry', { reservation })).status, 409);
  assert.equal(db.get('SELECT 1 FROM trial_history'), undefined);
  assert.equal((await next.act(next.first, 'reopen')).status, 303);
  const renewed = await next.verify();
  assert.equal((await next.second.post(path, approve)).status, 409);
  assert.equal((await next.second.post(path, renewed)).status, 303);
  assert.equal(app.get().state, 'ready');
  assert.deepEqual(db.all("SELECT * FROM admission_notice WHERE kind='approved'"), [notice]);
  assert.equal(db.all("SELECT 1 FROM admission_notice WHERE kind='ready'").length, 1);
  assert.equal(db.all('SELECT 1 FROM trial_history').length, 1);
  validateAdmissions(db.raw, env.store.config.secret);
});

test('The trial begins at private readback after five days in review, with a half-open 360 hour window', async (t) => {
  const env = release(t, true);
  const start = Date.UTC(2027, 0, 10, 9);
  const { store, advance } = env;
  advance(start - 5 * day - store.now);
  const app = await fixture(env);
  await app.apply();
  advance(5 * day);
  assert.equal(store.db.get('SELECT 1 FROM trial_history'), undefined);
  const { first, second, verify } = await reviewers(env, app);
  assert.match(await (await first.get(path + '?q=Acme')).text(), /alpha|Acme/);
  const final = await verify();
  assert.equal((await second.post(path, final)).status, 303);
  assert.equal(
    store.db.get<{ trialEnd: number }>('SELECT trialEnd FROM platforms')!.trialEnd,
    Date.UTC(2027, 0, 25, 9)
  );
  assert.equal(store.db.get<{ until: number }>('SELECT until FROM platforms')!.until, Date.UTC(2027, 1, 25, 9));
  const route = path + '/workspace?id=' + app.id;
  advance(46 * day - 1);
  const owner = await env.signIn('management', 'person@example.test', '', app.user.key);
  assert.equal((await owner.get(route)).status, 200);
  advance(1);
  assert.equal((await owner.get(route)).status, 403);
  assert.equal(store.db.get<{ started: number }>('SELECT started FROM trial_history')!.started, start);
});
test('A measured application requires the exact approved target and two diagnostics, with no M1 or publication effects', async (t) => {
  const env = release(t, true),
    { store } = env;
  const app = await fixture(env);
  const raw = await app.raw({
    ...app.data(),
    ...app.wizard,
    kind0: 'probe',
    url0: 'https://alpha.example.com/ready',
    action: 'preview',
  });
  assert.equal(raw.status, 200);
  await app.save(await raw.text());
  await app.submit();
  const { first, act } = await reviewers(env, app);
  assert.equal((await act(first, 'claim')).status, 303);
  const verify = () => act(first, 'check', { organization: 'company', product: 'first' });
  assert.equal((await verify()).status, 422);
  const m = (JSON.parse(app.get().candidate) as Candidate).manifest;
  const c = m.components[0]!;
  assert.ok(c.source.kind === 'probe');
  const scope = { page: app.id, binding: app.get().version, key: c.key, marker: 'ready' };
  const diagnostic = { ...scope, targetRevision: c.source.targetRevision, durationMs: 10, bytes: 100 };
  const targets = [
    { ...scope, map: m.map, release: m.release, owner: 'verified', source: c.source, expires: store.now + day },
  ];
  store.config.monitoring = { targets, grants: [], diagnostics: [{ ...diagnostic, region: 'a' }] };
  assert.equal((await verify()).status, 409);
  store.config.monitoring.diagnostics!.push({ ...diagnostic, region: 'b' });
  assert.equal((await verify()).status, 303);
  const evidence = store.db.get<{ evidence: string }>('SELECT evidence FROM admission_task')!.evidence;
  store.config.monitoring.diagnostics![0]!.marker = 'different';
  assert.equal((await act(first, 'recommend', { evidence })).status, 409);
  for (const table of ['pages', 'host_claim', 'trial_history', 'source_registration', 'm1_slot', 'delivery_intent'])
    assert.equal(store.db.get('SELECT 1 FROM ' + table), undefined);
});
test('A renamed application cannot claim a consumed product lineage, shared hosting permits unrelated customers', async (t) => {
  const env = release(t, true),
    { store } = env;
  const firstApp = await fixture(env);
  await firstApp.apply();
  const { first, second, verify } = await reviewers(env, firstApp);
  assert.equal((await second.post(path, await verify())).status, 303);
  const other = await fixture(env, 'another@example.test', 'launch', 'beta.example.com');
  await other.apply();
  store.config.prove = async () => true;
  const request = (action: string, fields: Record<string, string> = {}) =>
    first.post(path, { ...other.data(), action, ...fields });
  assert.equal((await request('claim')).status, 303);
  assert.equal((await request('check', { organization: 'changed', product: 'first' })).status, 409);
  assert.equal((await request('check', { organization: 'changed', product: 'different' })).status, 303);
  assert.equal((await other.user.get(path + '/workspace?id=' + firstApp.id)).status, 403);
  assert.equal(store.db.all('SELECT 1 FROM admission_workspace').length, 1);
});

test('Guided HTTP and traffic requests follow service keys through review, editing and save', async (t) => {
  const env = release(t, true);
  const { raw, data, wizard, save, get, id, user } = await fixture(env);
  const url0 = 'http://api.alpha.example.com/health';
  const preview = {
    ...data(),
    ...wizard,
    action: 'preview',
    kind0: 'check',
    url0,
    marker0: 'ok',
    en1: 'Web',
    tr1: 'Site',
    kind1: 'counter',
    series1: 'frontend',
    region1: 'a',
  };
  const invalid = await raw({ ...preview, url0: url0 + '?secret=never-echo' });
  assert.equal(invalid.status, 422);
  assert.doesNotMatch(await invalid.text(), /never-echo/u);
  const response = await raw(preview);
  assert.equal(response.status, 200);
  const html = await response.text();
  const candidate = hidden(html, 'candidate'),
    digest = hidden(html, 'digest');
  const review = await raw({ ...data(), action: 'revise', candidate, digest });
  assert.equal(review.status, 200);
  const edit = await review.text();
  assert.ok(edit.includes(url0));
  assert.match(edit, /value="frontend"/u);
  await save(html);
  const saved = JSON.parse(get().candidate) as Candidate;
  assert.deepEqual(saved.requests, [
    { key: 'main', preference: { kind: 'probe', url: url0, marker: 'ok' } },
    { key: 'service-2', preference: { kind: 'traffic', series: 'frontend', region: 'a' } },
  ]);
  assert.ok(saved.manifest.components.every((c) => c.source.kind === 'manual'));
  assert.ok((await (await user.get('/applications?id=' + id)).text()).includes(url0));
  validateAdmissions(env.store.db.raw, env.store.config.secret);
});

test('Changing the primary language without script keeps the previous translation in the preview', async (t) => {
  const { raw, data, wizard } = await fixture(release(t, true));
  const page = await raw({
    ...data(),
    ...wizard,
    action: 'preview',
    rows: '1',
    primary: 'tr',
    previousPrimary: 'en',
    show_tr: 'on',
    tr0: 'Ödeme',
    en0: 'Payments',
  });
  assert.equal(page.status, 200);
  const draft = JSON.parse(hidden(await page.text(), 'candidate'));
  assert.deepEqual(draft.manifest.components[0].labels, { en: 'Payments', tr: 'Ödeme' });
  assert.deepEqual(draft.audience.languages, ['en', 'tr']);
});

test('A full Scale application survives editing and resubmitting all five languages', async (t) => {
  const { raw, data, fields } = await fixture(release(t, true), 'person@example.test', 'scale');
  const services: Record<string, string> = {};
  for (const locale of ['en', 'tr', 'de', 'fr', 'es']) {
    if (locale !== fields.primary) services['show_' + locale] = 'on';
    for (let i = 0; i < 50; i++) {
      services[locale + i] = (locale + i).padEnd(240, '界');
      services['kind' + i] = 'manual';
      for (const key of ['url', 'marker', 'series', 'region']) services[key + i] = '';
    }
  }
  const preview = { ...fields, ...services, rows: '50', action: 'preview' };
  const first = await raw({ ...data(), ...preview });
  assert.equal(first.status, 200);
  const html = await first.text();
  const candidate = hidden(html, 'candidate');
  const revision = await raw({ ...data(), action: 'revise', candidate, digest: hidden(html, 'digest') });
  assert.equal(revision.status, 200);
  const form = await revision.text();
  const next = await raw({
    ...data(),
    ...preview,
    basis: hidden(form, 'basis'),
    proofOfBasis: hidden(form, 'proofOfBasis'),
  });
  assert.equal(next.status, 200);
  assert.equal(hidden(await next.text(), 'candidate'), candidate);
});
