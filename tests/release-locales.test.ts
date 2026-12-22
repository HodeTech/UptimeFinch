import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { release } from './support/release.ts';
import { day, type Actor } from '../src/release/core.ts';
import { execute, getReport } from '../src/release/editorial/engine.ts';
import type { Action, Candidate } from '../src/release/editorial/types.ts';
import { identity, services } from '../src/release/identity.ts';
import { getPage } from '../src/release/publication.ts';

function value(html: string, name: string) {
  const result = new RegExp('name="' + name + '" value="([^"]+)"', 'u').exec(html);
  assert.ok(result, name);
  return result[1]!;
}

async function fixture(t: TestContext) {
  const env = release(t);
  const { store, signIn } = env;
  const { db } = store;
  const owner = await signIn('management', 'owner@one.test');
  const other = await signIn('management', 'other@one.test');
  store.config.hosts = [];
  for (const [id, domain, actor] of [
    ['a', 'example.com', owner],
    ['b', 'second.example.org', other],
  ] as const) {
    const host = 'status.' + domain;
    store.config.hosts.push(host);
    db.run("INSERT INTO platforms VALUES(?,?,'team',?,?)", [domain, actor.principal, store.now + day, store.now + day]);
    db.run(
      "INSERT INTO pages(id,owner,domain,host,settings,state,proof,verified,updated,dirty) VALUES(?,?,?,?,?,'active','proof',?,?,1)",
      [
        id,
        actor.principal,
        domain,
        host,
        JSON.stringify({
          version: 1,
          plan: 'team',
          host,
          title: 'Acme',
          primary: 'tr',
          languages: ['tr', 'de'],
          services: ['Web'],
          color: 'ocean',
        }),
        store.now,
        store.now,
      ]
    );
  }
  const key = services(store, 'a')[0]!.publicKey;
  const route = '/languages?id=a';
  const screen = async () => (await owner.get(route)).text();
  const base = (html: string) =>
    Object.fromEntries(['id', 'claim', 'expectedRevision', 'operation'].map((k) => [k, value(html, k)]));
  const draft = (html: string, fields: Record<string, string> = {}) => ({
    ...base(html),
    action: 'draft',
    show_tr: 'on',
    show_de: 'on',
    show_es: 'on',
    primary: 'es',
    [key + '_tr']: 'Site',
    [key + '_de']: 'Webseite',
    [key + '_es']: 'Sitio web',
    ...fields,
  });
  const apply = (html: string) => ({
    ...base(html),
    action: 'apply',
    preview: value(html, 'preview'),
    review_tr: 'on',
    review_de: 'on',
    review_es: 'on',
  });
  return {
    ...env,
    db,
    owner,
    other,
    key,
    base,
    route,
    screen,
    draft,
    apply,
    claim: identity(store, 'a'),
    live: () => getPage(store, 'a'),
  };
}

test('Owner reviews a private language set with service labels and cannot publish a missing or stale translation', async (t) => {
  const { owner, other, route, screen, draft, apply, live, key, store } = await fixture(t);
  assert.equal((await other.get(route)).status, 403);
  const html = await screen();
  assert.match(html, /name="expectedRevision"/u);
  assert.doesNotMatch(html.match(/<select name="primary"[^>]*>.*?<\/select>/su)?.[0] ?? '', /value="fr"/u);
  assert.equal((await owner.post('/languages', draft(html, { primary: 'fr' }))).status, 422);
  assert.equal((await owner.post('/languages', draft(html, { [key + '_es']: '' }))).status, 303);
  const receipt = async (query: string) => (await owner.get(route + '&receipt=' + query)).text();
  assert.match(await receipt('1'), /Change recorded · v1/u);
  assert.doesNotMatch(await receipt('2'), /Change recorded/u);
  assert.doesNotMatch(await receipt('1%3Ctest%3E'), /Change recorded|<test>/u);
  const missing = await screen();
  assert.match(missing, /Español · Web/u);
  assert.equal((await owner.post('/languages', apply(missing))).status, 422);
  assert.deepEqual(live().settings.languages, ['tr', 'de']);
  const request = draft(missing);
  assert.equal((await owner.post('/languages', request)).status, 303);
  assert.equal((await owner.post('/languages', request)).status, 303);
  assert.equal((await owner.post('/languages', { ...request, primary: 'de' })).status, 409);
  assert.equal((await owner.post('/languages', draft(missing, { operation: randomToken(18) }))).status, 409);
  const preview = await screen();
  assert.match(preview, /Sitio web/u);
  assert.equal(live().settings.primary, 'tr');
  assert.equal((await owner.post('/languages', apply(preview))).status, 303);
  assert.equal((await owner.post('/languages', apply(preview))).status, 303);
  assert.equal(live().settings.primary, 'es');
  assert.deepEqual(live().settings.languages, ['tr', 'de', 'es']);
  assert.equal(getPage(store, 'b').settings.primary, 'tr');
});

import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { randomToken, sha256Hex } from '../src/lib/crypto.ts';
import { reader } from '../src/release/public.ts';
import { publishOne } from '../src/release/publication.ts';
import { validateLocales, publicLabels } from '../src/release/branding/locales.ts';
import { Journal, reconcile } from '../src/release/subscribers/journal.ts';
import { fanout, runDelivery, type Envelope } from '../src/release/subscribers/worker.ts';
import { origin, subscribe } from '../src/release/subscribers/routes.ts';

function directory(t: TestContext) {
  const dir = mkdtempSync(tmpdir() + '/uf-locales-');
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('The previous locale set restores to a private draft and requires a fresh review on its original claim', async (t) => {
  const { owner, other, base, screen, draft, apply, key, live, claim, store, db } = await fixture(t);
  const dir = directory(t);
  const save = async (fields: Record<string, string>) => {
    assert.equal((await owner.post('/languages', fields)).status, 303);
    assert.equal((await owner.post('/languages', apply(await screen()))).status, 303);
    while (publishOne(store, dir)) {}
  };
  const restore = async () => ({ ...base(await screen()), action: 'restore' });
  assert.equal((await owner.post('/languages', await restore())).status, 409);
  await save(draft(await screen()));
  const stale = await restore();
  const { show_de: _de, ...remove } = draft(await screen(), { [key + '_tr']: 'Yeni site', primary: 'tr' });
  await save(remove);
  assert.equal((await owner.post('/languages', stale)).status, 409);
  const html = await screen();
  assert.match(html, /value="restore"/u);
  assert.doesNotMatch(html, /Webseite/u);
  const load = await restore();
  assert.equal((await other.post('/languages', load)).status, 403);
  assert.equal((await owner.post('/languages', { ...load, primary: 'de' })).status, 400);
  assert.equal((await owner.post('/languages', load)).status, 303);
  assert.equal((await owner.post('/languages', load)).status, 303);
  const preview = await screen();
  assert.match(preview, /Webseite/u);
  assert.doesNotMatch(preview, /value="restore"/u);
  assert.equal((await owner.post('/languages', await restore())).status, 409);
  const { review_de: _vote, ...partial } = apply(preview);
  assert.equal((await owner.post('/languages', partial)).status, 422);
  validateLocales(db.raw);
  assert.deepEqual(live().settings.languages, ['tr', 'es']);
  assert.equal(publicLabels(store, 'a', claim.binding)?.[key]?.tr, 'Yeni site');
  assert.equal(publicLabels(store, 'a', claim.binding)?.[key]?.de, undefined);
  const home = () => readFileSync(dir + '/status.example.com.json', 'utf8');
  assert.doesNotMatch(home(), /Webseite/u);
  assert.equal((await owner.post('/languages', apply(preview))).status, 303);
  assert.equal(live().settings.primary, 'es');
  assert.equal(publicLabels(store, 'a', claim.binding)?.[key]?.tr, 'Site');
  assert.ok(publishOne(store, dir));
  assert.match(home(), /Webseite/u);
  db.run("UPDATE page_locale SET prior='{}' WHERE page='a'");
  assert.throws(() => validateLocales(db.raw));
});

test('A previous locale revision cannot assign retired labels to a new service with the same name', async (t) => {
  const { owner, screen, base, draft, apply, live, store, db, key } = await fixture(t);
  const update = async (fields: Record<string, string>) => {
    assert.equal((await owner.post('/languages', fields)).status, 303);
    assert.equal((await owner.post('/languages', apply(await screen()))).status, 303);
  };
  await update(draft(await screen()));
  const { show_de: _de, ...remove } = draft(await screen());
  await update(remove);
  for (const names of ['API', 'API\nWeb']) {
    assert.equal((await owner.post('/manage', {
      id: 'a',
      action: 'settings',
      services: names,
      version: String(live().r.version),
      title: 'Acme',
      host: live().r.host,
      plan: 'team',
      color: 'ocean',
      show_tr: 'on',
      show_es: 'on',
      primary: 'es',
    })).status, 303);
  }
  assert.ok(services(store, 'a').every((service) => service.publicKey !== key));
  assert.equal((await owner.post('/languages', { ...base(await screen()), action: 'restore' })).status, 303);
  validateLocales(db.raw);
  const html = await screen();
  assert.doesNotMatch(html, /Webseite/u);
  assert.match(html, /Deutsch · Web · Enter a name/u);
  assert.equal((await owner.post('/languages', apply(html))).status, 422);
});

test('Changing every enabled language keeps only the approved primary original in earlier timeline rows', async (t) => {
  const { store, db, owner, other, key, claim, screen, draft, apply } = await fixture(t);
  const dir = directory(t);
  const journal = new Journal(':memory:', store.clock, true);
  t.after(() => journal.db.close());
  assert.ok(reconcile(store, journal));
  db.run("INSERT INTO members VALUES('a',?,'editor')", [other.principal]);
  const actor = (id: string): Actor => ({
    id,
    portal: 'management',
    issued: store.now,
    expires: store.now + day,
    email: 'publisher@example.invalid',
    csrf: '',
    roles: [],
    plan: 'team',
  });
  const report = 'timeline';
  const current = () => getReport(store, 'a', claim.binding, report);
  const act = (action: Action, candidate?: Candidate) =>
    execute(store, actor(action === 'approve' || action === 'publish' ? other.principal : owner.principal), {
      page: 'a',
      report,
      action,
      version: current().version,
      operation: randomToken(18),
      reason: 'reviewed',
      confirm: true,
      candidate,
    });
  function flush() {
    while (publishOne(store, dir)) {}
  }
  function publish(text: Candidate['text']) {
    act('save', {
      keys: [key],
      stage: 'investigating',
      reason: 'uncertain-impact',
      change: 'update',
      text,
      next: store.now + 60000,
      notify: false,
    });
    act('submit');
    act('approve');
    act('publish');
    flush();
  }
  publish({ en: 'Prepared copy', de: 'Erste Meldung', tr: 'İlk bildirim' });
  publish({ de: 'Neue Meldung', tr: 'Yeni bildirim', es: 'Nuevo aviso' });
  const { show_tr: _tr, show_de: _de, ...spanish } = draft(await screen());
  assert.equal((await owner.post('/languages', spanish)).status, 303);
  const { review_tr: _rt, review_de: _rd, ...approve } = apply(await screen());
  assert.equal((await owner.post('/languages', approve)).status, 303);
  flush();
  const site = reader(dir, store.clock);
  const read = (path: string) => site.request('https://status.example.com' + path);
  const link = '/history?lang=es&report=' + current().anchor;
  const detail = await (await read(link)).text();
  assert.match(detail, /Nuevo aviso/u);
  assert.match(detail, /Traducción no disponible.*?<p lang="tr">İlk bildirim/u);
  const files = () =>
    readdirSync(dir)
      .map((name) => readFileSync(dir + '/' + name, 'utf8'))
      .join('');
  assert.doesNotMatch(files(), /Prepared copy|Erste Meldung|Neue Meldung|Yeni bildirim/u);
  assert.doesNotMatch(await (await read('/?lang=es')).text(), /İlk bildirim/u);
  assert.equal((await read('/v1/updates?lang=tr')).status, 404);
  act('withdraw');
  flush();
  assert.doesNotMatch(files(), /İlk bildirim|Nuevo aviso/u);
  assert.equal((await read(link)).status, 404);
});

test('A corrected message invalidates approval, publication preserves all five reviewed copies and enrollment labels', async (t) => {
  const { store, owner, claim, key, draft, screen, apply, live, db } = await fixture(t);
  const dir = directory(t);
  while (publishOne(store, dir)) {}
  const visitor = reader(dir, store.clock);
  const host = 'https://status.example.com';
  const create = {
    id: 'a',
    service: 'Web',
    kind: 'maintenance',
    text_tr: 'Bakım',
    text_de: 'Wartung',
    text_en: 'Work',
    text_fr: 'Travaux',
  };
  const save = (fields: Record<string, string>) =>
    owner.post('/manage', { ...create, version: String(live().r.version), ...fields });
  assert.equal((await save({ action: 'publish' })).status, 303);
  assert.ok(publishOne(store, dir));
  const html = await screen();
  const all = draft(html, { show_en: 'on', share_en: 'on', show_fr: 'on', [key + '_fr']: 'Site internet' });
  const options = await owner.post('/languages', { ...all, action: 'options' });
  assert.equal(options.status, 200);
  assert.match(await options.text(), /<option lang="es" value="es" selected/u);
  assert.equal((await owner.post('/languages', all)).status, 303);
  const incomplete = await screen();
  assert.match(incomplete, /Español · Update #1 · v1 · Web · Missing translation/u);
  const vote = apply(incomplete);
  const request = { ...vote, review_en: 'on', review_fr: 'on' };
  assert.equal((await owner.post('/languages', request)).status, 422);
  assert.deepEqual(live().settings.languages, ['tr', 'de']);
  assert.equal(publicLabels(store, 'a', claim.binding), undefined);
  assert.equal((await save({ action: 'correct', notice: '1', text_es: 'Mantenimiento' })).status, 303);
  assert.equal((await owner.post('/languages', request)).status, 409);
  const approved = await screen();
  assert.equal((await owner.post('/languages', apply(approved))).status, 422);
  assert.equal((await owner.post('/languages', { ...apply(approved), review_en: 'on', review_fr: 'on' })).status, 303);
  assert.equal(publicLabels(store, 'a', claim.binding)?.[key]?.es, 'Sitio web');
  assert.equal(publicLabels(store, 'a', identity(store, 'b').binding), undefined);
  validateLocales(db.raw);
  assert.ok(publishOne(store, dir));
  const home = await visitor.request(host + '/');
  const body = await home.text();
  assert.match(body, /<html lang="es"/u);
  assert.match(body, /Sitio web/u);
  assert.match(body, /Mantenimiento/u);
  for (const [lang, label] of [
    ['en', 'Web'],
    ['tr', 'Site'],
    ['de', 'Webseite'],
    ['fr', 'Site internet'],
    ['es', 'Sitio web'],
  ] as const) {
    const page = await (await visitor.request(host + '/?lang=' + lang)).text();
    assert.ok(page.includes(label));
    assert.ok(page.includes('<html lang="' + lang + '"'));
    assert.equal((await visitor.request(host + '/v1/updates?lang=' + lang)).status, 200);
  }
  assert.match(await (await visitor.request(host + '/v1/status?lang=tr')).text(), /Site/u);
  const bad = await owner.post('/manage', {
    id: 'a',
    version: String(live().r.version),
    action: 'settings',
    services: 'Web',
    title: 'Acme',
    color: 'forest',
    host: live().r.host,
    plan: 'team',
    primary: 'de',
    show_de: 'on',
  });
  assert.equal(bad.status, 422);
  assert.deepEqual(live().settings.languages, ['en', 'tr', 'de', 'fr', 'es']);
  db.run("UPDATE page_locale SET labels=? WHERE page='a'", [
    JSON.stringify({ [services(store, 'b')[0]!.publicKey]: { es: 'Una' } }),
  ]);
  assert.throws(() => validateLocales(db.raw));
});

async function subscribed(t: TestContext) {
  const env = await fixture(t);
  const { store, claim, key } = env;
  const dir = directory(t);
  const journal = new Journal(dir + '/journal', store.clock, true);
  t.after(() => journal.db.close());
  const address = 'student@example.invalid';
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
  reconcile(store, journal);
  while (publishOne(store, dir)) {}
  const app = subscribe(store, journal);
  const sent: Envelope[] = [];
  const pump = () =>
    runDelivery(store, journal, async (mail) => {
      sent.push(mail);
      return { result: 'accepted', message: randomToken(), at: store.now };
    });
  const form = (path: string, f: Record<string, string>, cookie = '') =>
    app.request(origin + path, {
      headers: { origin, cookie, 'x-real-ip': '192.0.2.12' },
      method: 'POST',
      body: new URLSearchParams(f),
    });
  const start = '/p/' + claim.alias;
  const choices = { locale: 'de', mode: 'selected', key, incident: 'on', policy: '1' };
  const subscribeFields = { ...choices, binding: String(claim.binding), email: address };
  assert.equal((await form(start + '/requests', subscribeFields)).status, 303);
  assert.equal(await pump(), 'submitted');
  const check = await app.request(sent[0]!.text.match(/https:\/\/subscribe\.uptimefinch\.com\/confirm\?\S+/u)![0]);
  const token = check.headers.get('set-cookie')!.split(';')[0]!;
  const review = await app.request(origin + check.headers.get('location'), { headers: { cookie: token } });
  const confirmed = await form('/confirm', { csrf: value(await review.text(), 'csrf') }, token);
  const cookie = confirmed.headers.get('set-cookie')!.split(';')[0]!;
  const edit = async () => (await app.request(origin + '/preferences?lang=tr', { headers: { cookie } })).text();
  const current = await edit();
  const settings = { ...choices, csrf: value(current, 'csrf'), version: value(current, 'version') };
  return { ...env, dir, app, start, subscribeFields, form, cookie, edit, settings, pump, sent, journal };
}

test('Subscription choices stay on one visible catalog until readback and honor removals immediately', async (t) => {
  const { owner, store, key, screen, draft, apply, live, dir, app, start, subscribeFields, form, edit } =
    await subscribed(t);
  const enroll = (lang: string) =>
    app.request(origin + start + '/subscribe?binding=' + subscribeFields.binding + '&lang=' + lang);
  const update = async (fields: Record<string, string>) => {
    assert.equal((await owner.post('/languages', fields)).status, 303);
    assert.equal((await owner.post('/languages', apply(await screen()))).status, 303);
  };
  await update(draft(await screen(), { [key + '_de']: 'Name A' }));
  assert.match(await (await enroll('es')).text(), /<html lang="tr"/u);
  assert.equal((await form(start + '/requests', { ...subscribeFields, locale: 'es' })).status, 422);
  assert.ok(publishOne(store, dir));
  await update(draft(await screen(), { [key + '_de']: 'Name B' }));
  const add = await owner.post('/manage', {
    id: 'a',
    action: 'settings',
    services: 'Web\nName A',
    version: String(live().r.version),
    title: 'Acme',
    host: live().r.host,
    plan: 'team',
    color: 'ocean',
    show_de: 'on',
    show_tr: 'on',
    show_es: 'on',
    primary: 'es',
  });
  assert.equal(add.status, 303);
  const labels = async () =>
    [...(await (await enroll('de')).text()).matchAll(/name="key" value="[^"]+"> ([^<]+)/gu)].map((m) => m[1]);
  assert.deepEqual(await labels(), ['Name A']);
  const added = services(store, 'a')[1]!.publicKey;
  assert.equal((await form(start + '/requests', { ...subscribeFields, key: added })).status, 422);
  assert.ok(publishOne(store, dir));
  assert.deepEqual(await labels(), ['Name B', 'Name A']);

  const replace: Record<string, string> = draft(await screen(), { primary: 'tr', share_tr: 'on' });
  delete replace.show_de;
  delete replace.show_es;
  await update(replace);
  assert.match(await (await enroll('de')).text(), /<html lang="tr"/u);
  assert.ok(publishOne(store, dir));
  const onlySpanish: Record<string, string> = draft(await screen(), { share_es: 'on' });
  delete onlySpanish.show_tr;
  delete onlySpanish.show_de;
  await update(onlySpanish);
  assert.equal((await enroll('es')).status, 503);
  assert.equal((await form(start + '/requests', { ...subscribeFields, locale: 'es' })).status, 503);
  assert.match(await edit(), /href="\/unsubscribe\?proof=/u);
  assert.ok(publishOne(store, dir));
  assert.match(await (await enroll('es')).text(), /<html lang="es"/u);
});

test('Removing and restoring a language cannot silently resume the subscriber, a queued intent or a previous proof', async (t) => {
  const env = await subscribed(t);
  const { store, db, owner, claim, live, draft, apply, screen, advance } = env;
  const { dir, app, start, subscribeFields, form, cookie, edit, settings, pump, sent, journal } = env;
  const publish = async (project = true) => {
    const response = await owner.post('/manage', {
      id: 'a',
      version: String(live().r.version),
      action: 'publish',
      service: 'Web',
      kind: 'incident',
      text_tr: 'Kesinti',
      text_de: 'Störung',
      text_es: 'Interrupción',
      operation: randomToken(18),
      claim: claim.alias,
      notify: 'on',
    });
    assert.equal(response.status, 303);
    if (project) assert.ok(publishOne(store, dir));
  };
  await publish();
  assert.equal(fanout(store), 1);
  assert.equal((await form(start + '/requests', subscribeFields)).status, 303);
  const update = async (remove: boolean) => {
    const formData: Record<string, string> = draft(await screen());
    if (remove) delete formData.show_de;
    assert.equal((await owner.post('/languages', formData)).status, 303);
    assert.equal((await owner.post('/languages', apply(await screen()))).status, 303);
    assert.ok(publishOne(store, dir));
  };
  await update(true);
  assert.equal(db.all('SELECT * FROM challenge').length, 0);
  assert.equal(db.all("SELECT * FROM delivery_intent WHERE state='pending'").length, 0);
  assert.equal(await pump(), 'idle');
  const spanish = await app.request(origin + start + '/subscribe?binding=' + claim.binding + '&lang=es');
  const html = await spanish.text();
  assert.match(html, /data-accent="ocean"/u);
  assert.match(html, /Sitio web/u);
  assert.doesNotMatch(html, /Webseite/u);
  await update(false);
  const held = await edit();
  assert.match(held, /E-posta diliniz kaldırıldı/u);
  assert.match(held, /<option value="" selected>Dil seçin/u);
  assert.match(held, /name="key" value="[^"]+" checked/u);
  assert.equal((await form('/preferences', settings, cookie)).status, 409);
  await publish();
  assert.equal(fanout(store), 0);
  assert.equal(await pump(), 'idle');
  const replacement = value(held, 'replacement');
  assert.equal((await form('/preferences', { ...settings, replacement, locale: '' }, cookie)).status, 422);
  assert.equal((await form('/preferences', { ...settings, replacement, locale: 'es' }, cookie)).status, 303);
  assert.doesNotMatch(await edit(), /E-posta diliniz kaldırıldı/u);
  assert.equal(sent.length, 1);
  await publish();
  assert.equal(fanout(store), 1);
  assert.equal(await pump(), 'submitted');
  assert.match(sent[1]!.text, /Sitio web/u);
  assert.match(sent[1]!.text, /Interrupción/u);
  assert.equal(sent.length, 2);

  // ES remains enabled. Removing DE invalidates an already queued event and one
  // still waiting for projection, without putting this recipient back on hold.
  await publish();
  assert.equal(fanout(store), 1);
  await publish(false);
  const allocated = identity(store, 'a').allocated;
  await update(true);
  assert.ok(db.get("SELECT 1 FROM page_locale WHERE page='a' AND boundary=?", [allocated]));
  assert.ok(
    db.get("SELECT 1 FROM delivery_intent WHERE seq=? AND state='withheld' AND reason='superseded'", [allocated - 1])
  );
  assert.equal(fanout(store), 0);
  assert.ok(db.get('SELECT 1 FROM fanout WHERE seq=? AND finished IS NOT NULL', [allocated]));
  assert.equal(await pump(), 'idle');
  assert.doesNotMatch(await edit(), /E-posta diliniz kaldırıldı/u);
  await publish();
  assert.equal(fanout(store), 1);
  assert.equal(await pump(), 'submitted');
  assert.equal(sent.length, 3);

  // A temporary response can return after approval was revoked. The retry must
  // check its own event sequence again immediately before the next handoff.
  await publish();
  assert.equal(fanout(store), 1);
  const retry = await runDelivery(store, journal, async () => {
    await update(false);
    return { result: 'temporary' };
  });
  assert.equal(retry, 'pending');
  advance(120000);
  assert.equal(await pump(), 'superseded');
  assert.equal(sent.length, 3);
  validateLocales(db.raw);
  db.run("UPDATE page_locale SET boundary=boundary+10 WHERE page='a'");
  assert.throws(() => validateLocales(db.raw));
});

test('Only visible history and ongoing impact require translations after the archive window closes', async (t) => {
  const { store, db, owner, draft, screen, apply, live } = await fixture(t);
  for (const kind of ['notice', 'incident']) {
    const result = await owner.post('/manage', {
      id: 'a',
      version: String(live().r.version),
      action: 'publish',
      service: 'Web',
      kind,
      text_tr: 'Duyuru',
      text_de: 'Hinweis',
    });
    assert.equal(result.status, 303);
  }
  const then = store.now - 100 * day;
  db.run('UPDATE notices SET at=?,edited=?', [then, then]);
  db.run('UPDATE archive_report SET published=?', [then]);
  assert.equal((await owner.post('/languages', draft(await screen()))).status, 303);
  const preview = await screen();
  assert.doesNotMatch(preview, /Español · Update #1/u);
  assert.match(preview, /Español · Update #2/u);
  assert.equal((await owner.post('/languages', apply(preview))).status, 422);
});

test('Active settings cannot bypass review on a new page or after discarding its first draft', async (t) => {
  const { owner, draft, screen, live } = await fixture(t);
  const settings = {
    id: 'a',
    version: String(live().r.version),
    action: 'settings',
    title: 'Acme',
    host: live().r.host,
    plan: 'team',
    color: 'ocean',
    services: 'Web',
    show_tr: 'on',
    show_de: 'on',
    primary: 'de',
  };
  const page = await (await owner.get('/page?id=a&tab=design')).text();
  assert.doesNotMatch(page, /data-locale=|<select name="primary"/u);
  assert.match(page, /\/languages\?id=a/u);
  assert.equal((await owner.post('/manage', settings)).status, 422);
  assert.equal((await owner.post('/languages', draft(await screen()))).status, 303);
  const html = await screen();
  assert.equal(
    (
      await owner.post('/languages', {
        id: 'a',
        claim: value(html, 'claim'),
        expectedRevision: value(html, 'expectedRevision'),
        operation: value(html, 'operation'),
        action: 'discard',
      })
    ).status,
    303
  );
  const rejected = await owner.post('/manage', { ...settings, show_es: 'on' });
  assert.equal(rejected.status, 422);
  const retry = await rejected.text();
  assert.match(retry, /Use Languages and service names/u);
  assert.equal(value(retry, 'primary'), 'tr');
  assert.doesNotMatch(retry, /name="show_es"/u);
  assert.deepEqual(live().settings.languages, ['tr', 'de']);
});
