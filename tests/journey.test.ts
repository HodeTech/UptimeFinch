import test from 'node:test';
import assert from 'node:assert/strict';
import { journey } from './support/journey.ts';
import { minute } from '../src/journey/identity.ts';
import { trialMs, service } from '../src/journey/applications.ts';
import { totpCode, randomToken } from '../src/lib/crypto.ts';
import { parseOnboardingManifest } from '../src/integrations/onboarding.ts';
import { parseStrictJson } from '../src/lib/strict-json.ts';
import { PLANS } from '../src/services/commercial.ts';

test('J01 fixed plan and locale routing ignores unknown destinations and limits unverified access', async (t) => {
  const { web, auth, profile, mail, advance } = journey(t);
  const origin = 'http://localhost:8787';
  for (const [id, item] of Object.entries(PLANS))
    for (const lang of ['tr', 'en']) {
      const page = await web.request(origin + '/signup?plan=' + id + '&lang=' + lang);
      assert.equal(page.headers.get('cache-control'), 'no-store');
      const html = await page.text();
      assert.ok(html.includes(item.name) && html.includes('lang="' + lang + '"'));
    }
  for (const query of ['', 'plan=other', 'plan=team&next=/', 'plan=team&plan=team', 'lang=fr&plan=team']) {
    assert.match(await (await web.request(origin + '/signup?' + query)).text(), /Choose your plan/u);
  }
  const email = 'first@sample.test',
    pw = randomToken();
  const key = await auth.enter(email, pw, 'a', profile(email));
  assert.ok(key);
  const s = auth.session(key);
  assert.throws(() => auth.send(s));
  const first = mail.get(email)!;
  advance(minute);
  auth.send(s);
  if (first !== mail.get(email)) assert.throws(() => auth.prove(s, first, 'a'));
  assert.equal(await auth.enter(email, pw, 'a', profile(email)), null);
  const headers = { cookie: 'finch-account-local=' + key };
  assert.equal((await web.request(origin + '/applications', { headers })).status, 403);
  advance(10 * minute);
  assert.throws(() => auth.prove(s, mail.get(email)!, 'a'));
  const retry = await auth.enter(email, pw, 'a');
  assert.equal(auth.session(retry!).stage, 'email');
  const held = await auth.enter('held@sample.test', pw, 'b', profile('held@sample.test'));
  assert.ok(held);
  assert.equal(auth.session(held).stage, 'email');
  assert.ok(!mail.has('held@sample.test'));
});

test('J02 QR, recovery, rotated sessions and single-use factors', async (t) => {
  const { web, auth, mail, profile, clock, advance } = journey(t);
  const email = 'new@sample.test',
    pw = randomToken();
  const key = (await auth.enter(email, pw, 'a', profile(email)))!;
  const setup = auth.prove(auth.session(key), mail.get(email)!, 'a');
  assert.throws(() => auth.session(key));
  const page = await web.request('http://localhost:8787/resume', {
    headers: { cookie: 'finch-account-local=' + setup.token },
  });
  const html = await page.text();
  assert.match(html, /<svg/u);
  assert.ok(!html.includes('otpauth:'));
  const s = auth.session(setup.token),
    secret = auth.setup(s);
  assert.ok(html.includes(secret));
  const { codes, token } = auth.prove(s, totpCode(secret, clock()), 'a');
  assert.throws(() => auth.session(setup.token));
  const login = auth.session((await auth.enter(email, pw, 'a'))!);
  assert.throws(() => auth.prove(login, totpCode(secret, clock()), 'a'));
  const recovered = auth.prove(login, codes[0]!, 'a', true);
  assert.throws(() => auth.session(token));
  const fresh = auth.session(recovered.token);
  const resumed = auth.session((await auth.enter(email, pw, 'a'))!);
  assert.equal(resumed.stage, 'email');
  assert.throws(() => auth.setup(resumed), { status: 403 });
  advance(minute);
  auth.prove(fresh, totpCode(auth.setup(fresh), clock()), 'a');
  const again = auth.session((await auth.enter(email, pw, 'a'))!);
  assert.throws(() => auth.prove(again, codes[0]!, 'a', true));
});

test('J03 strict upload, valid boundary, stale edits and unauthorized scopes preserve the draft', async (t) => {
  const { apps, register, web, auth } = journey(t);
  const { owner, token } = await register('first@sample.test', 'launch');
  const id = apps.create(owner);
  const a = apps.get(id);
  const d = { ...a, domain: 'demo.test', host: 'status.demo.test' };
  const raw = a.manifest.padEnd(65536);
  assert.equal(parseOnboardingManifest(raw).scope.stage, 'staging');
  const source = parseOnboardingManifest(raw);
  const invalid = [
    raw + ' ',
    raw.trim().replace('"owners":{', '"owners":{"\\u0064omain":"alias",'),
    raw.trim().replace('"staging"', '"local"'),
    raw.trim().replace('"staging"', '"production"'),
    raw.trim().replace(a.id, 'other'),
    raw.trim().replace('1.0', '2.0'),
    JSON.stringify({
      ...source,
      components: Array.from({ length: 16 }, (_, i) => ({ ...source.components[0], key: 's' + i })),
    }),
  ];
  for (const manifest of invalid) assert.throws(() => apps.save(owner, id, 1, { ...d, manifest }, 4));
  assert.throws(() => parseStrictJson('['.repeat(17) + ']'.repeat(17), 65536, 16));
  assert.deepEqual(apps.get(id), a);
  apps.save(owner, id, 1, d, 2);
  const form = new FormData();
  form.set('version', '2');
  form.set('id', id);
  form.set('csrf', auth.session(token).csrf);
  form.set('manifest', new File([raw], 'setup.json', { type: 'application/json' }));
  const origin = 'http://localhost:8787';
  const upload = () =>
    web.request(origin + '/import', {
      method: 'POST',
      body: form,
      headers: { origin, cookie: 'finch-account-local=' + token },
    });
  assert.equal((await upload()).status, 200);
  form.append('other', 'extra');
  assert.equal((await upload()).status, 422);
  assert.equal(apps.get(id).version, 2);
  assert.throws(() => apps.save(owner, id, 1, d, 4));
  assert.throws(() => apps.get(id, 'other'));
});

test('J04–07 reviewed submission, corrections, delayed queue, exhausted placement and immutable trial lineage', async (t) => {
  const { apps, register, submit, workforce, desk, runtime, auth, advance, clock } = journey(t);
  const { first, second } = await workforce();
  const { owner, token } = await register('first@sample.test');
  const a = submit(owner, 'one.test');
  apps.submit(owner, a.id, a.version, a.digest);
  desk.sync();
  apps.db.run('UPDATE submissions SET ack=NULL');
  desk.sync();
  assert.equal(desk.db.all('SELECT id FROM inbox').length, 1);
  desk.act(first, a.id, a.version, 'claim', '', '');
  assert.throws(() => desk.act(first, a.id, a.version, 'recommend', '', ''));
  desk.act(first, a.id, a.version, 'changes', 'Please confirm name', '');
  apps.edit(owner, a.id, a.version);
  const b = submit(owner, 'one.test');
  assert.throws(() => desk.act(second, a.id, a.version, 'approve', '', ''));
  apps.attest(b.id, b.version, b.domain, 'party', 'product', 'pass');
  const proof = apps.evidence(b)!;
  desk.sync();
  desk.act(first, b.id, b.version, 'claim', '', '');
  desk.act(first, b.id, b.version, 'recommend', '', proof);
  assert.throws(() => desk.act(first, b.id, b.version, 'approve', '', proof));
  desk.db.run("UPDATE capabilities SET expires=0 WHERE role='review'");
  assert.throws(() => desk.act(second, b.id, b.version, 'approve', '', proof));
  desk.db.run("UPDATE capabilities SET expires=? WHERE role='review'", [clock() + 5 * minute]);
  assert.throws(() => desk.act(second, b.id, b.version, 'approve', '', proof), /capacity/u);
  assert.equal(apps.get(b.id).state, 'placing');
  assert.throws(() => apps.term(b.id));
  advance(minute);
  runtime.registry.addPlacementSlot('first');
  desk.act(second, b.id, b.version, 'retry', '', '');
  const term = apps.term(b.id);
  assert.equal(term.start, clock());
  assert.equal(term.deadline, clock() + trialMs);
  assert.throws(() => auth.session(token));
  apps.place(b.id, second.userId);
  assert.deepEqual(term, apps.term(b.id));
  const other = await register('other@sample.test');
  const again = submit(other.owner, 'renamed.test');
  apps.attest(again.id, again.version, again.domain, 'different', 'product', 'pass');
  assert.equal(apps.evidence(again), undefined);
  assert.throws(() => apps.attest(again.id, again.version, again.domain, 'different', 'new', 'pass'));
  const next = submit(owner, 'another.test');
  apps.attest(next.id, next.version, next.domain, 'party', 'second', 'pass');
  assert.ok(apps.evidence(next));
  assert.equal(apps.db.all("SELECT * FROM host_bindings WHERE state='active'").length, 0);
});

test('J02 interrupted setup supersedes the old key and isolates held account notices', async (t) => {
  const { auth, mail, profile, clock } = journey(t);
  const email = 'repeat@uf.test',
    pw = randomToken();
  const initial = (await auth.enter(email, pw, 'a', profile(email)))!;
  const first = auth.session(auth.prove(auth.session(initial), mail.get(email)!, 'a').token);
  const code = totpCode(auth.setup(first), clock());
  const restart = auth.session((await auth.enter(email, pw, 'a'))!);
  assert.equal(restart.stage, 'email');
  assert.throws(() => auth.setup(restart));
  auth.send(restart);
  const next = auth.session(auth.prove(restart, mail.get(email)!, 'a').token);
  assert.throws(() => auth.setup(first));
  assert.throws(() => auth.prove(first, code, 'a'));
  auth.prove(next, totpCode(auth.setup(next), clock()), 'a');
  const done: string[] = [];
  auth.notify('held', first.subject, 'test');
  auth.notify('ok', first.subject, 'test');
  auth.flush((id) => {
    if (id === 'held') throw new Error();
    done.push(id);
  });
  auth.flush((id) => done.push(id));
  assert.deepEqual(done, ['ok']);
});
test('J07 failed last write starts no clock, custody divergence blocks repeat assignments', async (t) => {
  const { apps, runtime, register, submit, advance, clock } = journey(t);
  const { owner } = await register('retry@uf.test');
  const a = submit(owner, 'retry.test');
  apps.attest(a.id, a.version, a.domain, 'company', 'platform', 'pass');
  apps.approve(a.id, a.version, a.digest, apps.evidence(a)!, 'staff-one', 'staff-two');
  runtime.registry.addPlacementSlot('slot-a');
  const other = await register('replacement@uf.test');
  apps.db.run('UPDATE applications SET owner=? WHERE id=?', [other.owner, a.id]);
  assert.throws(() => apps.place(a.id, 'staff-two'));
  apps.db.run('UPDATE applications SET owner=? WHERE id=?', [owner, a.id]);
  apps.db.run("UPDATE reservations SET party='other' WHERE id=?", [a.id]);
  assert.throws(() => apps.place(a.id, 'staff-two'));
  assert.ok(!apps.reserved(a.id));
  apps.db.run("UPDATE reservations SET party='company' WHERE id=?", [a.id]);
  apps.db.exec("CREATE TRIGGER abort_term BEFORE INSERT ON terms BEGIN SELECT RAISE(ABORT,'hold'); END");
  assert.throws(() => apps.place(a.id, 'staff-two'), /hold/u);
  assert.ok(!apps.history.get('SELECT * FROM consumed'));
  apps.db.exec('DROP TRIGGER abort_term');
  apps.db.run("UPDATE reservations SET lineage='other' WHERE id=?", [a.id]);
  assert.throws(() => apps.place(a.id, 'staff-two'));
  assert.ok(!apps.history.get('SELECT * FROM consumed'));
  apps.db.run("UPDATE reservations SET lineage='platform' WHERE id=?", [a.id]);
  apps.db.run('DELETE FROM domain_history WHERE domain=?', [a.domain]);
  apps.history.run('DELETE FROM anchors WHERE domain=?', [a.domain]);
  assert.throws(() => apps.place(a.id, 'staff-two'));
  assert.ok(!apps.history.get('SELECT * FROM consumed'));
  apps.db.run('INSERT INTO domain_history VALUES(?,?)', [a.domain, 'platform']);
  apps.history.run('INSERT INTO anchors VALUES(?,?)', [a.domain, 'platform']);
  advance(60 * minute);
  assert.throws(() => apps.place(a.id, 'staff-two'));
  assert.ok(!apps.history.get('SELECT * FROM consumed'));
  apps.reopen(a.id, a.version, 'staff-two');
  assert.throws(() => apps.edit(owner, a.id, a.version));
  apps.attest(a.id, a.version, a.domain, 'company', 'platform', 'pass');
  apps.approve(a.id, a.version, a.digest, apps.evidence(a)!, 'staff-one', 'staff-two');
  apps.place(a.id, 'staff-two');
  assert.equal(apps.term(a.id).start, clock());
  apps.db.run("UPDATE reservations SET party='other' WHERE id=?", [a.id]);
  assert.throws(() => apps.place(a.id, 'staff-two'));
  apps.db.run("UPDATE reservations SET party='company' WHERE id=?", [a.id]);
  apps.reconcile();
  apps.db.run("DELETE FROM memberships WHERE role='owner' AND id=?", [a.id]);
  assert.throws(() => apps.place(a.id, 'staff-two'));
  apps.db.run("INSERT INTO memberships VALUES(?,?,'owner')", [a.id, owner]);
  apps.reconcile();
  apps.history.run('DELETE FROM consumed');
  assert.throws(() => apps.reconcile());
  apps.db.run('DELETE FROM reservations WHERE id=?', [a.id]);
  assert.throws(() => apps.reconcile());
  apps.db.run('DELETE FROM terms WHERE id=?', [a.id]);
  assert.throws(() => apps.reconcile());
});
test('J06 a revoked intake grant sends a delayed pre-placement request back for review', async (t) => {
  const { apps, register, submit, workforce, desk, runtime } = journey(t);
  const { first, second } = await workforce();
  const a = submit((await register('hold@uf.test')).owner, 'hold.test');
  apps.attest(a.id, a.version, a.domain, 'company', 'platform', 'pass');
  const proof = apps.evidence(a)!;
  desk.sync();
  desk.act(first, a.id, a.version, 'claim', '', '');
  desk.act(first, a.id, a.version, 'recommend', '', proof);
  assert.throws(() => desk.act(second, a.id, a.version, 'approve', '', proof), /capacity/u);
  desk.db.run("DELETE FROM capabilities WHERE role='review'");
  runtime.registry.addPlacementSlot('slot-a');
  desk.act(second, a.id, a.version, 'retry', '', '');
  assert.equal(apps.get(a.id).state, 'submitted');
  assert.equal(apps.reserved(a.id), false);
});

test('J05 restores an acknowledged inbox and frees assignments when intake grants change', async (t) => {
  const { submit, register, desk, workforce, auth, profile } = journey(t);
  const { first } = await workforce();
  const a = submit((await register('work@acme.test')).owner, 'work.test');
  desk.sync();
  desk.db.run('DELETE FROM inbox');
  desk.sync();
  desk.act(first, a.id, a.version, 'claim', '', '');
  desk.db.run("DELETE FROM capabilities WHERE role='review'");
  desk.sync();
  assert.ok(desk.db.get('SELECT 1 FROM inbox WHERE assigned IS NULL AND id=?', [a.id]));
  await assert.rejects(auth.enter('operator1@finch.test', randomToken(), 'a', profile('operator1@finch.test')));
});

test('J03 wizard validation retains only current editable fields without changing the saved draft', async (t) => {
  const { apps, register, auth, web } = journey(t);
  const email = 'portal@sample.test';
  const { owner, token } = await register(email);
  const id = apps.create(owner);
  const origin = 'http://localhost:8787';
  const csrf = auth.session(token).csrf;
  const post = (step: number, values: Record<string, string>) =>
    web.request(origin + '/apply?lang=tr', {
      method: 'POST',
      body: new URLSearchParams({
        id,
        version: String(apps.get(id).version),
        step: String(step),
        csrf,
        action: 'next',
        ...values,
      }),
      headers: { origin, cookie: 'finch-account-local=' + token },
    });
  const platform = { name: 'Bir & İki', domain: 'sample.test', locale: 'tr' };
  const initial = apps.get(id);
  const retry = await post(1, { ...platform, host: 'status.invalid.test', password: 'unrelated-value' });
  assert.equal(retry.status, 422);
  assert.equal(retry.headers.get('cache-control'), 'no-store');
  const html = await retry.text();
  assert.match(html, /Taslak değişmedi/);
  assert.match(html, /value="Bir &amp; İki"/);
  assert.match(html, /value="status.invalid.test"/);
  assert.doesNotMatch(html, /unrelated-value/);
  assert.deepEqual(apps.get(id), initial);
  assert.equal((await post(1, platform)).status, 303);
  const stale = await post(1, { ...platform, version: '1', name: 'stale entry' });
  assert.equal(stale.status, 409);
  assert.doesNotMatch(await stale.text(), /stale entry/);
  const services = { en0: 'Search', tr0: 'Arama', kind0: 'probe' };
  const serviceRetry = await post(2, { ...services, en0: '<invalid>' });
  assert.equal(serviceRetry.status, 422);
  const form = await serviceRetry.text();
  assert.match(form, /value="&lt;invalid&gt;"/);
  assert.match(form, /value="probe" selected/);
  assert.match(form, /Hizmet 1 · EN/);
  assert.match(form, /aria-invalid="true" aria-describedby="entry-error"/);
  assert.equal((await post(2, { ...services, tr0: '' })).status, 422);
  assert.equal(apps.get(id).version, 2);
  assert.equal((await post(2, { ...services, en0: 'S'.repeat(240) })).status, 303);
  const titles = { en: 'Our status', tr: 'Durumumuz', nominee: email };
  const teamRetry = await post(3, titles);
  assert.equal(teamRetry.status, 422);
  const teamHtml = await teamRetry.text();
  assert.match(teamHtml, /value="Durumumuz"/);
  assert.match(teamHtml, /name="nominee"[^>]*aria-invalid="true"/);
  assert.match(await (await post(3, { ...titles, tr: 'x'.repeat(241) })).text(), /Sayfa başlığı · TR/);
  assert.equal(apps.get(id).version, 3);
  assert.equal((await post(3, { ...titles, nominee: '' })).status, 303);
  assert.equal(apps.get(id).step, 4);

  const saved = apps.get(id);
  const manifest = parseOnboardingManifest(saved.manifest);
  manifest.components.push({ ...service('api', 'API', 'API', 'traffic', ''), dependsOn: ['main'] });
  apps.save(owner, id, saved.version, { ...saved, manifest: JSON.stringify(manifest) }, 4);
  const imported = { ...services, en1: 'API', tr1: 'API', kind1: 'probe' };
  assert.equal((await post(2, imported)).status, 303);
  const revised = apps.get(id);
  assert.deepEqual(parseOnboardingManifest(revised.manifest).components[1]?.dependsOn, ['main']);
  const linked = await post(2, { ...imported, kind1: 'manual' });
  assert.equal(linked.status, 422);
  const linkedHtml = await linked.text();
  assert.match(linkedHtml, /Gerekli hizmet · 1/);
  assert.match(linkedHtml, /JSON dosyasını düzenleyip tekrar yükleyin/);
  assert.deepEqual(apps.get(id), revised);
});

test('J03 imported keys survive a source change and a newly reserved address can be corrected', async (t) => {
  const { apps, register, submit, web, auth } = journey(t);
  const { owner, token } = await register('setup@sample.test');
  const id = apps.create(owner);
  const draft = apps.get(id);
  const manifest = parseOnboardingManifest(draft.manifest);
  const key = 'k'.repeat(64);
  const component = service('related', 'API', 'API', 'traffic', '');
  assert.ok(component.source.kind === 'traffic');
  component.source.series = ('s-' + key).slice(0, 64);
  component.source.producer = 'runner-a';
  manifest.components = [service(key, 'Main', 'Ana', 'manual', ''), component];
  const domain = 'shared.test';
  apps.save(owner, id, 1, { ...draft, domain, host: 'status.' + domain, manifest: JSON.stringify(manifest) }, 4);
  const origin = 'http://localhost:8787';
  const post = (fields: Record<string, string>) =>
    web.request(origin + '/apply', {
      method: 'POST',
      body: new URLSearchParams({
        csrf: auth.session(token).csrf,
        id,
        version: String(apps.get(id).version),
        ...fields,
      }),
      headers: { origin, cookie: 'finch-account-local=' + token },
    });
  assert.equal(
    (
      await post({
        action: 'next',
        step: '2',
        en0: 'Main',
        tr0: 'Ana',
        kind0: 'probe',
        en1: 'API',
        tr1: 'API',
        kind1: 'traffic',
      })
    ).status,
    303
  );
  const updated = parseOnboardingManifest(apps.get(id).manifest);
  assert.equal(updated.components[0]?.key, key);
  assert.deepEqual(updated.components[1], component);
  assert.equal((await post({ action: 'next', step: '3', en: 'Title', tr: 'Başlık' })).status, 303);
  const ready = apps.get(id);
  const revised = parseOnboardingManifest(ready.manifest);
  revised.page.titles.en = 'Uncommitted file';
  const content = JSON.stringify(revised);
  const upload = () => {
    const form = new FormData();
    form.set('csrf', auth.session(token).csrf);
    form.set('id', id);
    form.set('version', String(ready.version));
    form.set('manifest', new File([content], 'setup.json', { type: 'application/json' }));
    return web.request(origin + '/import', {
      method: 'POST',
      body: form,
      headers: { origin, cookie: 'finch-account-local=' + token },
    });
  };
  assert.equal((await upload()).status, 200);
  submit((await register('other@another.test')).owner, domain);
  for (const response of [await upload(), await post({ action: 'import', manifest: content })]) {
    assert.equal(response.status, 409);
    const retry = await response.text();
    assert.match(retry, /status address is unavailable/);
    assert.match(retry, /name="host" value="status.shared.test"/);
    assert.doesNotMatch(retry, /Uncommitted file/);
    assert.match(retry, /upload the file again/);
    assert.match(retry, /name="host"[^>]*aria-invalid="true"/);
    assert.deepEqual(apps.get(id), ready);
  }
  const wrong = await post({ action: 'submit', digest: 'obsolete' });
  assert.equal(wrong.status, 409);
  assert.doesNotMatch(await wrong.text(), /name="host"/);
  const blocked = await post({ action: 'submit', digest: ready.digest });
  assert.equal(blocked.status, 409);
  const body = await blocked.text();
  assert.match(body, /status address is unavailable/);
  assert.match(body, /name="host" value="status.shared.test"/);
  assert.deepEqual(apps.get(id), ready);
  assert.equal(
    (await post({ action: 'next', step: '1', name: 'Main', domain, host: 'updates.shared.test', locale: 'en' })).status,
    303
  );
});
