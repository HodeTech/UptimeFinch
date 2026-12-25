import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, readFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { applicationPlans } from '../src/domain/application-intake.mjs';
import { release } from './support/release.ts';
import { fixture, reviewers, nonce, hidden, type User } from './support/admissions.ts';
import { origins, day, Store, migrationsForRelease } from '../src/release/core.ts';
import { Database } from '../src/db/database.ts';
import { platform } from '../src/release/team/authority.ts';
import { validateTeam } from '../src/release/team/schema.ts';
import { registerPool, validateTerms } from '../src/release/operations/terms.ts';
import { validateLocales } from '../src/release/branding/locale-data.ts';
import { validateAdmissions } from '../src/release/admissions/validate.ts';
import { validateBrand } from '../src/release/branding/model.ts';
import { publishOne, refreshOne } from '../src/release/publication.ts';

test('The isolated signup build preserves the chosen plan and language for every pricing card and the finder', (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'uf-signup-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  cpSync(new URL('../website/', import.meta.url), join(cwd, 'website'), {
    recursive: true,
    filter: (source) => !source.endsWith('/dist'),
  });
  for (const name of ['catalog.json', 'catalog.mjs', 'application-intake.mjs', 'application-holds.json'])
    cpSync(new URL('../src/domain/' + name, import.meta.url), join(cwd, 'src/domain/' + name));
  const offered = applicationPlans();
  execFileSync(process.execPath, ['website/build.mjs', '--release', '--applications'], { cwd });
  for (const [file, locale] of [
    ['pricing', 'en'],
    ['fiyatlar', 'tr'],
  ]) {
    const html = readFileSync(join(cwd, 'artifacts/applications-site/' + file + '.html'), 'utf8');
    for (const plan of offered) {
      const href = origins.management + '/signup?plan=' + plan + '&amp;lang=' + locale;
      assert.equal(html.split(href).length, plan === offered[0] ? 3 : 2);
      assert.ok(html.includes('href="' + href + '" class="button outline"'));
    }
    assert.equal(html.includes('data-journey'), !!offered.length);
    assert.equal(html.split('/signup?plan=').length - 1, offered.length ? offered.length + 1 : 0);
  }
  // Rebuild in place so previously available contact destinations must also disappear.
  const destination = join(cwd, 'artifacts/applications-site');
  for (const holds of [['scale'], ['launch', 'team', 'scale']]) {
    writeFileSync(join(cwd, 'src/domain/application-holds.json'), JSON.stringify(holds));
    execFileSync(process.execPath, ['website/build.mjs', '--release', '--applications'], { cwd });
    for (const file of ['index', 'tr', 'pricing', 'fiyatlar', 'contact', 'iletisim', 'faq', 'sss']) {
      const page = readFileSync(join(destination, file + '.html'), 'utf8');
      assert.doesNotMatch(page, /\bScale\b|plan=scale|value="scale"/);
      if (holds.length === 3) assert.doesNotMatch(page, /SWIFT|\/signup\?|#compare/);
    }
    for (const name of ['contact', 'iletisim'])
      assert.throws(() => readFileSync(join(destination, name+'-scale.html')), {code:'ENOENT'});
  }
});

test('Private approval, witnessed staffing and separate owner opening preserve a full-length label and reject stale authority', async (t) => {
  const env = release(t, true);
  const { store, signIn } = env;
  const { db } = store;
  const app = await fixture(env);
  const target = {
    page: 'another',
    binding: 1,
    key: 'check',
    owner: 'verified',
    marker: 'ready',
    map: 'map',
    release: 'release',
    expires: store.now + day,
    source: {
      kind: 'probe' as const,
      url: 'https://' + app.fields.host + '/ready',
      series: 'check',
      targetRevision: 'v1',
      producers: { a: 'west', b: 'east' },
    },
  };
  store.config.monitoring = { targets: [target], grants: [] };
  const preview = () => app.raw({ ...app.data(), ...app.wizard, action: 'preview' });
  assert.equal((await preview()).status, 409);
  target.page = app.id;
  assert.equal((await preview()).status, 200);
  target.page = 'another';
  target.expires = store.now;
  app.wizard.tr0 = 'ğ'.repeat(240);
  Object.assign(app.wizard, { kind0: 'check', url0: 'https://api.alpha.example.com/ready', marker0: 'ok' });
  const guided = await app.raw({
    ...app.data(), ...app.fields, action: 'preview', rows: '1', primary: 'fr', show_tr: 'on',
    tr0: app.wizard.tr0, fr0: 'Connexion', kind0: 'check', url0: app.wizard.url0, marker0: 'ok',
  });
  assert.equal(guided.status, 200);
  await app.save(await guided.text());
  await app.submit();
  const { verify, first, second } = await reviewers(env, app);
  assert.equal((await second.post('/applications', await verify())).status, 303);
  const { domain, host } = app.fields;
  const { id, user } = app;
  store.config.hosts = [host];
  const path = '/opening?id=' + id;
  const deputy = await signIn('management', 'deputy@example.test');
  const backup = await signIn('management', 'backup@example.test');
  assert.equal((await deputy.get(path)).status, 403);
  assert.match(await (await user.get(path)).text(), /Assign two administrators/);
  async function invite(target: User, roles: string[]) {
    const fields = new URLSearchParams({
      csrf: user.csrf,
      domain,
      version: String(platform(store, domain).version),
      action: 'invite',
      operation: nonce(),
      target: target.principal,
    });
    for (const role of roles) fields.append('role', role);
    const result = await env.apps.management.request(origins.management + '/team', {
      method: 'POST',
      headers: { cookie: user.token, origin: origins.management },
      body: fields,
    });
    assert.equal(result.status, 303);
    const request = new URL(result.headers.get('location')!, origins.management).searchParams.get('receipt')!;
    const act = (actor: User, action: string) =>
      actor.post('/team', {
        domain,
        request,
        action,
        version: String(db.get<{ version: number }>('SELECT version FROM team_request WHERE id=?', [request])!.version),
        operation: nonce(),
      });
    for (const actor of [first, second]) assert.equal((await act(actor, 'approve')).status, 303);
    assert.equal((await act(target, 'accept')).status, 303);
  }
  await invite(backup, ['backup', 'custodian']);
  await invite(deputy, ['admin', 'publisher', 'custodian']);
  assert.equal(db.get('SELECT 1 FROM pages'), undefined);
  const receipt = hidden(await (await user.get(path)).text(), 'receipt');
  const submit = () => user.post('/opening', { id, action: 'open', receipt });
  store.config.prove = async () => {
    db.run("UPDATE account_state SET status='suspended' WHERE principal=?", [deputy.principal]);
    return true;
  };
  assert.equal((await submit()).status, 409);
  assert.equal(db.get('SELECT 1 FROM host_claim'), undefined);
  db.run("UPDATE account_state SET status='active' WHERE principal=?", [deputy.principal]);
  store.config.prove = async () => {
    target.expires = store.now + day;
    return true;
  };
  assert.equal((await submit()).status, 409);
  assert.equal(db.get('SELECT 1 FROM host_claim'), undefined);
  target.expires = store.now;
  store.config.prove = async () => true;
  assert.deepEqual(
    (await Promise.all([submit(), submit()])).map((r) => r.status),
    [303, 303]
  );
  assert.equal(db.all('SELECT 1 FROM host_claim').length, 1);
  assert.equal(db.get<{ component: string }>('SELECT component FROM opening_service')!.component, 'main');
  assert.equal(db.get('SELECT 1 FROM source_registration'), undefined);
  const connections = await (await user.get('/sources?id=' + id + '&lang=tr')).text();
  assert.ok(connections.includes(app.wizard.tr0));
  assert.ok(connections.includes(app.wizard.url0));
  assert.match(connections, /Operasyon ekibinin doğrulaması bekleniyor/u);
  const labels = JSON.parse(db.get<{ labels: string }>('SELECT labels FROM page_locale')!.labels);
  assert.deepEqual(Object.values(labels), [{ tr: app.wizard.tr0, fr: 'Connexion' }]);
  const live = JSON.parse(db.get<{ settings: string }>('SELECT settings FROM pages')!.settings);
  assert.equal(live.primary, 'fr');
  assert.deepEqual(live.languages, ['tr', 'fr']);
  validateLocales(db.raw);
  validateTeam(db.raw);
  validateAdmissions(db.raw, store.config.secret);
  validateTerms(db.raw);
  const dir = mkdtempSync(join(tmpdir(), 'uf-opening-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  assert.equal(publishOne(store, dir), true);
  validateBrand(db.raw);
  assert.equal((await user.get('/page?id=' + id)).status, 200);
  assert.equal((await user.get('/updates?id=' + id)).status, 403);
  env.advance(60000);
  const publisher = await signIn('management', 'deputy@example.test', '', deputy.key);
  assert.equal((await publisher.get('/sources?id=' + id)).status, 403);
  for (const url of ['/page?id=' + id, '/updates?new=incident&id=' + id]) {
    const response = await publisher.get(url + '&lang=tr');
    assert.equal(response.status, 200);
    assert.ok((await response.text()).includes(app.wizard.tr0));
  }
  for (const action of ['member', 'publish', 'withdraw']) {
    assert.equal((await user.post('/manage', { id, action, version: '1' })).status, 403);
  }
  assert.equal(await refreshOne(store), 'idle');
});

test('v12 grants retain their original beneficiary and ceiling, including restore with populated accounts', (t) => {
  const { store } = release(t);
  const dir = mkdtempSync(join(tmpdir(), 'uf-legacy-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'platform.sqlite');
  const legacy = new Database(file, migrationsForRelease.slice(0, 12), store.clock);
  const start = store.now,
    end = start + 15 * day;
  legacy.run('INSERT INTO authority VALUES(1,?)', [store.hash('store', 'release')]);
  legacy.run("INSERT INTO principals VALUES('p','management','owner@one.test',?,0)", [
    store.seal('factor/p', 'A'.repeat(32)),
  ]);
  legacy.run("INSERT INTO trial_history VALUES('legacy','example.com',?)", [start]);
  legacy.run("INSERT INTO platforms VALUES('example.com','p','launch',?,?)", [end, end + day]);
  legacy.run("INSERT INTO promotions VALUES('gift','op','digest','Gift','days',1,NULL,NULL,?,?,1,1,1,'p',NULL)", [
    start,
    end,
  ]);
  legacy.run("INSERT INTO grants VALUES('example.com','gift','p',?,NULL,?)", [start, end + day]);
  legacy.close();
  const upgraded = new Store(file, store.config, store.clock);
  t.after(() => upgraded.db.close());
  const db = upgraded.db;
  validateTerms(db.raw);
  assert.equal(db.get<{ originT: number }>('SELECT originT FROM platform_term')!.originT, start);
  assert.equal(db.get<{ basis: number }>('SELECT basis FROM grant_attribution')!.basis, end);
  assert.throws(() => db.run('UPDATE platform_term SET originT=originT-1'));
  db.run('UPDATE platforms SET until=?', [end]);
  assert.throws(() => validateTerms(db.raw));
});

test('After a product transfer the pool retains one plan and accepts a verified remaining owner only', async (t) => {
  const { signIn, store } = release(t, true);
  const one = await signIn('management', 'one@example.test');
  const two = await signIn('management', 'two@example.test');
  const three = await signIn('management', 'three@example.test');
  const add = (domain: string, user: User, plan = 'team') => {
    const end = store.now + 15 * day;
    store.db.run('INSERT INTO platforms VALUES(?,?,?,?,?)', [domain, user.principal, plan, end, end]);
    registerPool(store, domain, 'company');
  };
  add('a', one);
  add('b', one);
  store.db.run("UPDATE platforms SET owner=? WHERE domain='b'", [two.principal]);
  assert.throws(() => add('c', three));
  assert.throws(() => add('d', two, 'scale'));
  add('e', one);
  assert.equal(store.db.all("SELECT 1 FROM platform_term WHERE pool LIKE 'org/%'").length, 3);
});
