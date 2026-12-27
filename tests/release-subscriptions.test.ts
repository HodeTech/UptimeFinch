import { compareEntries, compareText, minute } from '../src/release/core.ts';
import { fanout, start } from '../src/release/subscribers/worker.ts';
import {
  claim,
  feedback,
  finish,
  usage,
  cleanSubscriptions,
  acceptedUsage,
  type Feedback,
  type Intent,
} from '../src/release/subscribers/ledger.ts';
import { Database } from '../src/db/database.ts';
import { available, Journal, journalMigrations, proof, reconcile } from '../src/release/subscribers/journal.ts';
import { hmacSha256Hex } from '../src/lib/crypto.ts';
import { removals } from '../src/release/subscribers/routes.ts';
import { portals } from '../src/release/app.ts';
import { Telemetry } from '../src/release/telemetry.ts';
import { reader } from './support/reader.ts';
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { release } from './support/release.ts';
import { randomToken, sha256Hex } from '../src/lib/crypto.ts';
import { identity, services } from '../src/release/identity.ts';
import { refreshOne, publishOne } from '../src/release/publication.ts';
import { day } from '../src/release/core.ts';
import { oneClickUrl, pageInfo, target } from '../src/release/subscribers/consent.ts';
import { restoreUnits, inspect } from '../src/release/subscribers/recovery.ts';
import { subscribe, origin } from '../src/release/subscribers/routes.ts';
import { runDelivery, type Envelope } from '../src/release/subscribers/worker.ts';

const address = 'Visitor+Web@example.invalid';
async function setup(t: TestContext) {
  const env = release(t);
  const { store, signIn } = env;
  const { db } = store;
  const owner = await signIn('management', 'owner@one.test');
  const dir = mkdtempSync(tmpdir() + '/uf-subs-');
  const journal = new Journal(dir + '/journal', store.clock, true);
  t.after(() => {
    journal.db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  store.config.subscribers = {
    mode: 'qualification',
    from: 'updates@alerts.uptimefinch.com',
    account: 'sandbox',
    region: 'eu',
    key: randomToken(),
    callback: randomToken(),
    daily: 10000,
    rate: 10,
    recipients: [sha256Hex(address.toLowerCase())],
  };
  reconcile(store, journal);
  store.config.hosts = [];
  for (const page of ['a', 'b']) {
    const domain = page + '.example.com',
      host = 'status.' + domain;
    store.config.hosts.push(host);
    db.run("INSERT INTO platforms VALUES(?,?,'launch',?,?)", [
      domain,
      owner.principal,
      store.now + 10 * day,
      store.now + 10 * day,
    ]);
    db.run(
      "INSERT INTO pages(id,owner,domain,host,settings,state,proof,verified,updated,dirty) VALUES(?,?,?,?,?,'active','proof',?,?,1)",
      [
        page,
        owner.principal,
        domain,
        host,
        JSON.stringify({
          host,
          title: page.toUpperCase(),
          primary: 'en',
          languages: ['en', 'tr', 'fr', 'de', 'es'],
          version: 1,
          plan: 'launch',
          color: 'forest',
          services: ['Web', 'API'],
        }),
        store.now,
        store.now,
      ]
    );
    publishOne(store, dir);
  }
  const app = subscribe(store, journal);
  const sent: Envelope[] = [];
  const pump = () =>
    runDelivery(store, journal, async (mail) => {
      sent.push(mail);
      return { result: 'accepted', message: randomToken(), at: store.now };
    });
  return { ...env, db, journal, owner, app, pump, sent, dir };
}
test('removal links use one page alias and a configured locale on the independent service', async (t) => {
  const { store, journal } = await setup(t);
  const app = removals(() => journal);
  const { alias } = identity(store, 'a');
  const rendered = async (query: string) => (await app.request(origin + '/removed?' + query)).text();
  assert.ok((await rendered('lang=tr&page=' + alias)).includes(`href="/p/${alias}/status?lang=tr"`));
  for (const query of ['page=' + alias + '&page=' + alias, 'page=wrong-format', 'page=', 'lang=unknown']) {
    const html = await rendered(query);
    assert.ok(!html.includes('href="/p/'));
    assert.ok(html.includes('href="https://uptimefinch.com/"'));
  }
});

test('return after removal requires the same admitted, current projection with the writer stopped', async (t) => {
  const env = await setup(t);
  const { store, journal, dir } = env;
  const { alias } = identity(store, 'a');
  const removal = removals(() => journal);
  const host = 'status.a.example.com';
  const hint = sha256Hex(host);
  const html = await (await removal.request(origin + '/removed?lang=tr&page=' + alias + '&site=' + hint)).text();
  const path = '/return/' + hint + '/' + alias + '?lang=tr';
  assert.ok(html.includes('href="' + path + '"'));
  const status = reader(dir, store.clock, store.config.hosts, () => false);
  const back = await status.request(origin + path);
  assert.equal(back.status, 303);
  assert.equal(back.headers.get('location'), 'https://' + host + '/?lang=tr');
  assert.equal(back.headers.get('referrer-policy'), 'no-referrer');
  assert.equal((await status.request('https://' + host + path)).status, 404);
  assert.equal(
    (await status.request(origin + path.replace(hint, sha256Hex('status.unknown.example.com')))).status,
    404
  );
  const other = await status.request(origin + path.replace(alias, identity(store, 'b').alias));
  assert.equal(other.headers.get('location'), 'https://uptimefinch.com/tr.html');
  const expired = reader(dir, () => store.now + 2 * day, store.config.hosts);
  assert.equal((await expired.request(origin + path)).headers.get('location'), 'https://uptimefinch.com/tr.html');
});

test('command and feedback order preserves stored UTF-16 keys and entry boundaries', () => {
  const fields = [
    ['text_en', 'Z'],
    ['event', 'b'],
    ['event', 'A'],
    ['at', 10],
    ['attempt', '0123'],
  ];
  assert.deepEqual(fields.sort(compareEntries), [
    ['at', 10],
    ['attempt', '0123'],
    ['event', 'A'],
    ['event', 'b'],
    ['text_en', 'Z'],
  ]);
  assert.deepEqual(['ä', 'A', 'a', 'Z', '10', '2', 'A'].sort(compareText), ['10', '2', 'A', 'A', 'Z', 'a', 'ä']);
});

test('verification requires a deliberate action for a single current challenge', async (t) => {
  const { store, app, pump, sent, db } = await setup(t);
  const { alias, binding } = identity(store, 'a');
  const params = new URLSearchParams({
    email: address,
    mode: 'selected',
    key: services(store, 'a')[0]!.publicKey,
    incident: 'on',
    locale: 'en',
    policy: '1',
    binding: String(binding),
  });
  const res = await app.request(origin + '/p/' + alias + '/requests', {
    method: 'POST',
    headers: { origin, 'x-real-ip': '192.0.2.1' },
    body: params,
  });
  assert.equal(res.status, 303);
  await pump();
  assert.equal(sent[0]?.to, address);
  assert.equal(db.all('SELECT * FROM enrollment').length, 0);
});

type Env = Awaited<ReturnType<typeof setup>>;
function form(env: Env, path: string, fields: Record<string, string> | URLSearchParams, cookie = '', ip = '192.0.2.2') {
  return env.app.request(origin + path, {
    method: 'POST',
    headers: { origin, cookie, 'x-real-ip': ip },
    body: new URLSearchParams(fields),
  });
}
function requestLink(env: Env, page = 'a', extra: Record<string, string> = {}) {
  const { alias, binding } = identity(env.store, page);
  return form(env, '/p/' + alias + '/requests', {
    email: address,
    mode: 'all',
    incident: 'on',
    maintenance: 'on',
    locale: 'tr',
    policy: '1',
    binding: String(binding),
    ...extra,
  });
}
function cookie(r: Response) {
  return r.headers.get('set-cookie')!.split(';')[0]!;
}
function extract(v: string, key: string) {
  return new RegExp('name="' + key + '" value="([^"]+)"', 'u').exec(v)![1]!;
}
async function openLink(env: Env, link: string) {
  const landed = await env.app.request(link);
  assert.equal(landed.status, 303);
  const token = cookie(landed),
    location = landed.headers.get('location')!;
  assert.ok(!location.includes('proof'));
  assert.match(landed.headers.get('cache-control')!, /no-store/u);
  assert.equal(landed.headers.get('referrer-policy'), 'no-referrer');
  const page = await env.app.request(origin + location, { headers: { cookie: token } });
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.ok(!html.includes(address) && !html.includes(new URL(link).searchParams.get('proof')!));
  return { token, csrf: extract(html, 'csrf'), html, location };
}
function mailLink(mail: Envelope, action = 'confirm') {
  return new RegExp(origin + '/' + action + '[?][^\\s]+', 'u').exec(mail.text)![0];
}
async function challenge(env: Env, page = 'a', fields: Record<string, string> = {}) {
  assert.equal((await requestLink(env, page, fields)).status, 303);
  assert.equal(await env.pump(), 'submitted');
  return openLink(env, mailLink(env.sent.at(-1)!));
}
async function enroll(env: Env, page = 'a', fields: Record<string, string> = {}) {
  const ctx = await challenge(env, page, fields);
  const response = await form(env, '/confirm', { csrf: ctx.csrf }, ctx.token);
  assert.equal(response.status, 303);
  const manage = cookie(response);
  const html = await (await env.app.request(origin + '/preferences', { headers: { cookie: manage } })).text();
  return {
    manage,
    csrf: extract(html, 'csrf'),
    version: extract(html, 'version'),
    generation: env.db.get<{ generation: string }>(
      'SELECT * FROM enrollment WHERE page=? AND withdrawn IS NULL ORDER BY id DESC',
      [page]
    )!.generation,
  };
}
async function publish(env: Env, page = 'a', extra: Record<string, string> = {}, project = true) {
  const { version } = env.db.get<{ version: number }>('SELECT version FROM pages WHERE id=?', [page])!;
  const update = {
    id: page,
    version: String(version),
    action: 'publish',
    service: 'Web',
    kind: 'incident',
    text_en: 'Web delay',
    text_tr: 'Web gecikmesi',
    text_de: 'Langsam',
    text_es: 'Lento',
    text_fr: 'Lent',
    operation: randomToken(18),
    claim: identity(env.store, page).alias,
    notify: 'on',
    ...(extra.action === 'correct' ? { confirm_fr: 'on', confirm_es: 'on', confirm_de: 'on' } : {}),
    ...extra,
  };
  if (extra.notify === '') Reflect.deleteProperty(update, 'notify');
  assert.equal((await env.owner.post('/manage', update)).status, 303);
  if (project) assert.ok(publishOne(env.store, env.dir));
  return update;
}
function event(env: Env, mail: Envelope, kind: Feedback['kind'] = 'delivered', at = env.store.now): Feedback {
  const { providerId, accepted } = env.db.get<Intent>('SELECT * FROM delivery_intent WHERE id=?', [mail.intent])!;
  return {
    account: 'sandbox',
    region: 'eu',
    event: randomToken(),
    intent: mail.intent,
    attempt: mail.attempt,
    target: mail.target,
    message: providerId ?? randomToken(),
    kind,
    acceptedAt: accepted ?? at,
    at,
  };
}
test('five locale reader and no-script forms, scope validation, network and hidden per-address budgets', async (t) => {
  const env = await setup(t);
  const { alias, binding } = identity(env.store, 'a');
  const view = reader(env.dir, env.store.clock);
  for (const lang of ['tr', 'en', 'fr', 'de', 'es']) {
    const html = await (await view.request('https://status.a.example.com/?lang=' + lang)).text();
    assert.ok(html.includes(origin + '/p/' + alias + '/subscribe?binding=' + binding + '&amp;lang=' + lang));
    const page = await env.app.request(origin + '/p/' + alias + '/subscribe?binding=' + binding + '&lang=' + lang);
    assert.equal(page.status, 200);
    assert.match(await page.text(), new RegExp('<html lang="' + lang + '"', 'u'));
  }
  const invalid = await requestLink(env, 'a', { mode: 'selected', key: services(env.store, 'b')[0]!.publicKey });
  assert.equal(invalid.status, 422);
  assert.match(await invalid.text(), /name="incident" value="on" checked/u);
  const bad = await env.app.request(origin + '/p/' + alias + '/requests', {
    method: 'POST',
    headers: { origin: 'https://status.a.example.com' },
    body: 'a',
  });
  assert.equal(bad.status, 403);
  const responses = await Promise.all(
    Array.from({ length: 9 }, (_, i) =>
      requestLink(env, 'a', { email: i === 8 ? 'ineligible@example.invalid' : i % 2 ? address.toLowerCase() : address })
    )
  );
  assert.ok(
    responses.every(
      (x) => x.status === 303 && x.headers.get('location') === '/check?lang=en&page=' + identity(env.store, 'a').alias
    )
  );
  assert.equal((await requestLink(env)).status, 429);
  assert.equal(env.db.all('SELECT * FROM challenge').length, 1);
  assert.equal(env.db.all('SELECT * FROM delivery_intent').length, 3);
  assert.equal(await env.pump(), 'submitted');
  assert.equal(await env.pump(), 'idle');
  assert.equal(env.sent.length, 1);
});
test('confirmation retries a pending language switch but rejects a removed locale after publication', async (t) => {
  const env = await setup(t);
  const { db, store, dir } = env;
  const change = (locale: string) => {
    db.run(
      "UPDATE pages SET settings=json_set(settings,'$.primary',?,'$.languages',json_array(?)),dirty=1 WHERE id='a'",
      [locale, locale]
    );
  };
  change('tr');
  assert.ok(publishOne(store, dir));
  const { csrf, token, location } = await challenge(env);
  const preview = () => env.app.request(origin + location, { headers: { cookie: token } });
  const confirm = () => form(env, '/confirm', { csrf }, token);
  change('en');
  assert.equal((await preview()).status, 503);
  assert.equal((await confirm()).status, 503);
  assert.ok(publishOne(store, dir));
  assert.equal((await preview()).status, 410);
  assert.equal((await confirm()).status, 410);
  assert.equal(db.get('SELECT 1 FROM enrollment'), undefined);
});

test('replacement, preview, expiry, replay, hidden destinations and narrowing or widening permissions', async (t) => {
  const env = await setup(t);
  const first = await challenge(env),
    second = await challenge(env);
  assert.equal(env.db.all('SELECT * FROM enrollment').length, 0);
  assert.equal((await form(env, '/confirm', { csrf: first.csrf }, first.token)).status, 410);
  const results = await Promise.all([1, 2].map(() => form(env, '/confirm', { csrf: second.csrf }, second.token)));
  assert.deepEqual(results.map((x) => x.status).sort(), [303, 410]);
  const manage = cookie(results.find((x) => x.status === 303)!);
  const html = await (await env.app.request(origin + '/preferences', { headers: { cookie: manage } })).text();
  const csrf = extract(html, 'csrf');
  const service = services(env.store, 'a')[0]!.publicKey;
  assert.equal(
    (
      await form(
        env,
        '/preferences',
        { csrf, version: '1', locale: 'de', policy: '1', mode: 'selected', key: service, incident: 'on' },
        manage
      )
    ).status,
    303
  );
  const wide = await form(
    env,
    '/preferences',
    { csrf, version: '2', locale: 'fr', policy: '1', mode: 'all', incident: 'on' },
    manage
  );
  assert.equal(wide.headers.get('location'), '/check?lang=en&page=' + identity(env.store, 'a').alias);
  assert.equal(env.db.all('SELECT * FROM preference').length, 2);
  assert.ok(!JSON.stringify(env.db.all('SELECT * FROM destination')).includes(address));
  assert.equal(await env.pump(), 'submitted');
  const link = mailLink(env.sent.at(-1)!);
  env.advance(day);
  assert.equal((await env.app.request(link)).status, 410);
  cleanSubscriptions(env.store, env.journal);
  assert.equal(env.db.all('SELECT * FROM challenge').length, 0);
});
test('frozen audience, localized handoff, correction, independent removal under hold and stale generation', async (t) => {
  const env = await setup(t);
  const { store, db, journal } = env;
  await publish(env);
  const a = await enroll(env, 'a', { mode: 'selected', key: services(store, 'a')[0]!.publicKey });
  await enroll(env, 'b');
  assert.equal(fanout(store), 0);
  await publish(env, 'a', { service: 'API' });
  assert.equal(fanout(store), 0);
  const posted = await publish(env, 'a', { affected: 'API' });
  assert.equal(fanout(store), 1);
  assert.equal((await env.owner.post('/manage', posted)).status, 303);
  const silent = {
    ...posted,
    text_en: 'Replaced',
    confirm_tr: 'on',
    confirm_de: 'on',
    confirm_fr: 'on',
    confirm_es: 'on',
    action: 'correct',
    notice: '3',
    operation: randomToken(18),
    version: String(Number(posted.version) + 1),
  };
  Reflect.deleteProperty(silent, 'notify');
  const pending = await env.owner.post('/manage', silent);
  assert.equal(pending.status, 409);
  assert.match(await pending.text(), /Delivery is still pending or uncertain/u);
  assert.equal(fanout(store), 0);
  assert.equal(await env.pump(), 'submitted');
  const mail = env.sent.at(-1)!;
  assert.ok(mail.text.includes('Web gecikmesi') && mail.text.includes('Web · API') && mail.text.includes('#n-3'));
  assert.equal(await env.pump(), 'idle');
  assert.equal(feedback(store, journal, event(env, mail)), 'matched');
  await publish(env, 'b');
  assert.equal(fanout(store), 1);
  assert.equal(await env.pump(), 'submitted');
  assert.ok(env.sent.at(-1)!.text.includes('status.b.example.com'));
  const corrected = await publish(env, 'a', {
    action: 'correct',
    notice: '3',
    text_en: 'Fixed',
    text_tr: 'Düzeltildi',
  });
  assert.equal((await env.owner.post('/manage', corrected)).status, 303);
  assert.equal(fanout(store), 1);
  const lease = claim(store)!;
  const link = mailLink(mail, 'unsubscribe');
  const browser = await openLink(env, link);
  assert.equal(db.all('SELECT * FROM destination').length, 2);
  const independent = removals(() => journal);
  const withdraw = () =>
    independent.request(origin + '/unsubscribe', {
      method: 'POST',
      headers: { origin, cookie: browser.token },
      body: new URLSearchParams({ csrf: browser.csrf }),
    });
  assert.equal((await withdraw()).status, 303);
  assert.equal(
    start(store, journal, lease, () => false),
    'stale'
  );
  assert.equal(db.all('SELECT * FROM destination').length, 1);
  assert.equal(db.get<Intent>('SELECT * FROM delivery_intent WHERE id=?', [lease.id])!.state, 'withheld');
  const again = await enroll(env);
  assert.notEqual(again.generation, a.generation);
  assert.equal((await withdraw()).status, 303);
  reconcile(store, journal);
  assert.equal(db.all('SELECT * FROM destination').length, 2);
  const one = mail.headers['List-Unsubscribe']!.slice(1, -1);
  assert.equal(
    (await env.app.request(one, { method: 'POST', body: new URLSearchParams({ 'List-Unsubscribe': 'One-Click' }) }))
      .status,
    204
  );
  const del = await openLink(env, mailLink(mail, 'deletion'));
  assert.equal((await form(env, '/deletion', { csrf: del.csrf }, del.token)).status, 303);
  assert.equal(db.all("SELECT * FROM removal WHERE action='deletion'").length, 1);
  const page = await (await env.owner.get('/page?id=a&tab=delivery')).text();
  assert.ok(page.includes('Platform usage') && !page.includes(address) && !page.includes(a.generation));
});
test('one-click checks proof and form, counts redacted outcomes and stops pending notifications for one list', async (t) => {
  const env = await setup(t);
  const { store, db, journal } = env;
  const { generation } = await enroll(env);
  const second = await enroll(env, 'b');
  await publish(env);
  assert.equal(fanout(store), 1);
  const url = oneClickUrl(store, generation, 'tr', identity(store, 'a').alias);
  let outage = false;
  const app = removals(() => {
    if (outage) throw new Error('Unavailable');
    return journal;
  }, store);
  const logs: string[] = [];
  const telemetry = new Telemetry('test', (line) => logs.push(line));
  t.after(() => telemetry.close());
  const scan = await app.request(url);
  assert.equal(scan.status, 410);
  assert.equal(scan.headers.get('set-cookie'), null);
  const form = new URLSearchParams({ 'List-Unsubscribe': 'One-Click' });
  const post = (link: string, body: URLSearchParams | FormData | string, headers: Record<string, string> = {}) =>
    telemetry.route('withdrawal', app, new Request(link, { method: 'POST', body, headers }));
  const multipart = new FormData();
  multipart.append('List-Unsubscribe', 'One-Click');
  multipart.append('List-Unsubscribe', 'One-Click');
  const file = new FormData();
  file.append('List-Unsubscribe', new Blob(['One-Click']), 'value');
  const browser = origin + '/unsubscribe?proof=' + proof(store, 'unsubscribe', generation);
  assert.equal((await post(url, form, { origin: 'https://other.example.org' })).status, 403);
  assert.equal((await post(browser, form)).status, 404);
  assert.equal((await post(url + '&proof=duplicate', form)).status, 403);
  assert.equal((await post(origin + '/unsubscribe?proof=broken', form)).status, 403);
  assert.equal((await post(url, new URLSearchParams({ 'List-Unsubscribe': 'wrong' }))).status, 403);
  assert.equal((await post(url, new URLSearchParams({ 'List-Unsubscribe': 'One-Click', extra: 'field' }))).status, 422);
  assert.equal((await post(url, multipart)).status, 422);
  assert.equal((await post(url, file)).status, 422);
  assert.equal((await post(url, 'broken', { 'Content-Type': 'multipart/form-data; boundary=test' })).status, 400);
  assert.equal((await post(url, multipart, { 'Content-Encoding': 'gzip' })).status, 415);
  const oversized = new FormData();
  oversized.append('List-Unsubscribe', 'x'.repeat(2049));
  assert.equal((await post(url, oversized)).status, 413);
  outage = true;
  const temporary = await post(url, form);
  assert.equal(temporary.status, 503);
  assert.equal(temporary.headers.get('retry-after'), '60');
  assert.ok(journal.removable(store, generation));
  assert.ok(db.get("SELECT 1 FROM delivery_intent WHERE generation=? AND state='pending'", [generation]));
  outage = false;
  multipart.set('List-Unsubscribe', 'One-Click');
  for (const body of [multipart, form]) {
    const response = await post(url, body);
    assert.equal(response.status, 204);
    assert.equal(response.headers.get('location'), null);
    assert.equal(response.headers.get('set-cookie'), null);
    assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
    assert.equal(db.all("SELECT 1 FROM removal WHERE action='one-click'").length, 1);
    assert.equal(journal.db.all('SELECT seq FROM revocation').length, 1);
  }
  assert.ok(
    db.get("SELECT 1 FROM delivery_intent WHERE generation=? AND state='withheld' AND canceled IS NOT NULL", [generation])
  );
  assert.equal(db.get('SELECT 1 FROM destination WHERE generation=?', [generation]), undefined);
  assert.ok(journal.removable(store, second.generation));
  assert.ok(db.get('SELECT 1 FROM destination WHERE generation=?', [second.generation]));
  await publish(env);
  assert.equal(fanout(store), 1);
  assert.equal(db.all("SELECT 1 FROM delivery_intent WHERE generation=? AND state='withheld'", [generation]).length, 2);
  assert.equal(await env.pump(), 'idle');
  const metrics = telemetry.metrics();
  for (const [result, count] of Object.entries({ applied: 1, replayed: 1, invalid: 10, temporary: 1 }))
    assert.ok(metrics.includes(`uptimefinch_one_click_total{result="${result}"} ${count}\n`));
  const output = logs.join('\n') + metrics;
  for (const secret of [generation, address, proof(store, 'one-click', generation), 'List-Unsubscribe', 'proof='])
    assert.ok(!output.includes(secret));
});

test('a one-click withdrawal during writer downtime blocks a leased notification before handoff', async (t) => {
  const env = await setup(t);
  const { store, db, journal } = env;
  const { generation } = await enroll(env);
  await publish(env);
  fanout(store);
  const job = claim(store)!;
  const app = removals(() => journal);
  const response = await app.request(oneClickUrl(store, generation, 'tr', identity(store, 'a').alias), {
    method: 'POST',
    body: new URLSearchParams({ 'List-Unsubscribe': 'One-Click' }),
  });
  assert.equal(response.status, 204);
  assert.equal(available(store), false);
  assert.equal(start(store, journal, job, () => false), 'stale');
  assert.ok(db.get("SELECT 1 FROM delivery_intent WHERE id=? AND state='withheld'", [job.id]));
  assert.equal(db.get('SELECT 1 FROM usage_entry WHERE intent=?', [job.id]), undefined);
});

test('one-click replay applies a durable withdrawal after a temporary failure in the writer', async (t) => {
  const env = await setup(t);
  const { store, db, journal } = env;
  const { generation } = await enroll(env);
  const url = oneClickUrl(store, generation, 'tr', identity(store, 'a').alias);
  const post = () => env.app.request(url, {
    method: 'POST',
    body: new URLSearchParams({ 'List-Unsubscribe': 'One-Click' }),
  });
  db.exec(`CREATE TEMP TRIGGER interrupted BEFORE UPDATE OF withdrawn ON enrollment
           BEGIN SELECT RAISE(ABORT, 'temporary'); END`);
  assert.equal((await post()).status, 503);
  assert.equal(available(store), false);
  assert.equal(journal.removable(store, generation), false);
  assert.ok(db.get('SELECT 1 FROM destination WHERE generation=?', [generation]));
  db.exec('DROP TRIGGER interrupted');
  assert.equal((await post()).status, 204);
  assert.equal(journal.db.all('SELECT seq FROM revocation').length, 1);
  assert.equal(db.all('SELECT 1 FROM removal').length, 1);
  assert.equal(db.get('SELECT 1 FROM destination WHERE generation=?', [generation]), undefined);
  assert.equal(available(store), true);
});

test('subscriber acceptance requires an independent provider receipt and timestamp even after a one-click request', async (t) => {
  const env = await setup(t);
  const { store, db, journal } = env;
  await enroll(env);
  await publish(env);
  fanout(store);
  const job = claim(store)!;
  const mail = start(store, journal, job, () => false);
  assert.ok(typeof mail !== 'string');
  const accepted = usage(store, job.domain, 'launch').accepted;
  assert.equal(finish(store, job.id, job.token, { result: 'accepted', message: '', at: store.now }), 'uncertain');
  assert.equal(finish(store, job.id, job.token, { result: 'accepted', message: randomToken(), at: NaN }), 'uncertain');
  const url = mail.headers['List-Unsubscribe']!.slice(1, -1);
  const response = await env.app.request(url, {
    method: 'POST',
    body: new URLSearchParams({ 'List-Unsubscribe': 'One-Click' }),
  });
  assert.equal(response.status, 204);
  const row = db.get<Intent>('SELECT * FROM delivery_intent WHERE id=?', [job.id])!;
  assert.ok(row.canceled && row.state === 'uncertain' && !row.providerId && !row.accepted);
  assert.equal(journal.db.get('SELECT 1 FROM handoffs WHERE token=? AND receipt IS NOT NULL', [job.token]), undefined);
  assert.equal(await env.pump(), 'idle');
  assert.equal(usage(store, job.domain, 'launch').accepted, accepted);
  assert.equal(usage(store, job.domain, 'launch').reserved, 1);
  const confirmed = event(env, mail, 'accepted');
  assert.equal(feedback(store, journal, confirmed), 'matched');
  assert.equal(feedback(store, journal, confirmed), 'duplicate');
  assert.equal(usage(store, job.domain, 'launch').accepted, accepted + 1);
  assert.equal(usage(store, job.domain, 'launch').reserved, 0);
  assert.equal(db.get('SELECT 1 FROM report_consent WHERE generation=?', [row.generation]), undefined);
});

test('uncertain handoff retains usage across rollover, callback correlation, global suppression and delayed delivery', async (t) => {
  const env = await setup(t);
  const { store, journal, db } = env;
  await enroll(env);
  await enroll(env, 'b');
  await publish(env);
  fanout(store);
  const lease = claim(store)!;
  assert.ok(lease);
  const mail = start(store, journal, lease, () => false);
  assert.equal(typeof mail, 'object');
  if (typeof mail === 'string') throw Error();
  const prior = store.now;
  env.advance(2 * minute);
  assert.equal(await env.pump(), 'idle');
  assert.equal(usage(store, lease.domain, 'launch').reserved, 1);
  assert.equal(db.get<Intent>('SELECT * FROM delivery_intent WHERE id=?', [lease.id])!.state, 'uncertain');
  env.advance(12 * day);
  const confirmation = event(env, mail, 'accepted', prior);
  const send = (e: Feedback, signed = true) => {
    const stamp = String(store.now),
      raw = JSON.stringify(e);
    return env.app.request(origin + '/events', {
      method: 'POST',
      body: raw,
      headers: {
        'content-type': 'application/json',
        'x-real-ip': '192.0.2.1',
        'x-event-time': stamp,
        'x-event-signature': signed ? hmacSha256Hex(store.config.subscribers!.callback, stamp + '.' + raw) : 'bad',
      },
    });
  };
  assert.equal((await send(confirmation, false)).status, 403);
  assert.equal((await send({ ...confirmation, event: randomToken(), target: 'unknown' })).status, 202);
  assert.equal((await send(confirmation)).status, 200);
  assert.equal((await send(confirmation)).status, 200);
  assert.equal(acceptedUsage(store, lease.domain, '2026-12').accepted, 2);
  assert.equal(usage(store, lease.domain, 'launch').reserved, 0);
  assert.equal(usage(store, lease.domain, 'launch').accepted, 0);
  assert.equal((await send(event(env, mail, 'complaint'))).status, 200);
  assert.equal((await send(event(env, mail, 'delivered'))).status, 200);
  assert.ok(journal.blocked(mail.target));
  db.run('UPDATE pages SET verified=?', [store.now]);
  db.run('UPDATE platforms SET until=?', [store.now + day]);
  assert.equal((await requestLink(env, 'b')).status, 303);
  assert.equal(db.all('SELECT * FROM challenge').length, 0);
});
test('last unit, refusal, backoff, crash before dispatch and separate dual decisions after uncertainty', async (t) => {
  const env = await setup(t);
  const { db, store, journal } = env;
  db.run(
    `WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n WHERE i<1499) INSERT INTO usage_entry SELECT i,'a.example.com','2026-12',1,1,i FROM n`
  );
  await requestLink(env);
  const first = claim(store)!;
  env.advance(minute + 1);
  assert.equal(
    start(store, journal, first, () => false),
    'stale'
  );
  const next = claim(store)!;
  assert.equal(typeof start(store, journal, next, () => false), 'object');
  assert.equal(usage(store, next.domain, 'launch').remaining, 0);
  assert.equal(finish(store, next.id, next.token, { result: 'temporary', retryAfter: 2 * minute }, 0), 'pending');
  assert.equal(usage(store, next.domain, 'launch').remaining, 1);
  env.advance(minute);
  assert.equal(await env.pump(), 'idle');
  env.advance(minute);
  assert.equal(
    await runDelivery(store, journal, async () => {
      throw Error();
    }),
    'uncertain'
  );
  const monitor = new Telemetry('synthetic', () => {});
  t.after(() => monitor.close());
  const { admin } = portals(store, monitor);
  env.staff[0]!.roles.push('operations');
  const a = await env.signIn('admin', env.staff[0]!.email),
    b = await env.signIn('admin', env.staff[1]!.email);
  const action = (actor: typeof a, name: string) =>
    admin.request('https://admin.uptimefinch.com/sender', {
      method: 'POST',
      headers: { cookie: actor.token, origin: 'https://admin.uptimefinch.com' },
      body: new URLSearchParams({ item: next.id, action: name, csrf: actor.csrf }),
    });
  assert.equal((await action(a, 'abandon')).status, 303);
  assert.equal((await action(a, 'abandon')).status, 409);
  assert.equal((await action(b, 'abandon')).status, 303);
  assert.equal(await env.pump(), 'idle');
  assert.equal((await action(b, 'resume')).status, 303);
  assert.equal((await action(a, 'resume')).status, 303);
  const uncertain = db.get<Intent>('SELECT * FROM delivery_intent WHERE id=?', [next.id])!;
  const late = event(env, { intent: next.id, attempt: uncertain.token, target: uncertain.target } as Envelope);
  env.advance(33 * day);
  cleanSubscriptions(store, journal);
  assert.equal(usage(store, next.domain, 'launch').reserved, 1);
  assert.equal((await action(a, 'adjust')).status, 401);
  const firstOperator = await env.signIn('admin', env.staff[0]!.email);
  const second = await env.signIn('admin', env.staff[1]!.email);
  assert.equal((await action(firstOperator, 'adjust')).status, 303);
  assert.equal((await action(firstOperator, 'adjust')).status, 409);
  assert.equal((await action(second, 'adjust')).status, 303);
  assert.equal(usage(store, next.domain, 'launch').reserved, 0);
  assert.equal(db.get<Intent>('SELECT * FROM delivery_intent WHERE id=?', [next.id])!.state, 'abandoned');
  assert.equal(feedback(store, journal, late), 'matched');
  assert.equal(feedback(store, journal, late), 'duplicate');
  assert.equal(acceptedUsage(store, next.domain, '2026-12').accepted, 1500);
  assert.equal(db.get<Intent>('SELECT * FROM delivery_intent WHERE id=?', [next.id])!.reason, 'late');
  assert.equal(await env.pump(), 'idle');
});
test('a missing journal holds removal and delivery without a success receipt', async (t) => {
  const env = await setup(t);
  const row = await enroll(env);
  const link = origin + '/deletion?proof=' + proof(env.store, 'deletion', row.generation);
  const { token, csrf } = await openLink(env, link);
  await publish(env);
  fanout(env.store);
  rmSync(env.journal.db.path);
  const { alias, binding } = identity(env.store, 'a');
  assert.equal((await env.app.request(origin + '/p/' + alias + '/subscribe?binding=' + binding)).status, 503);
  assert.throws(() => new Journal(env.journal.db.path, env.store.clock));
  assert.equal((await form(env, '/deletion', { csrf }, token)).status, 503);
  await assert.rejects(() => env.pump());
  assert.equal(env.sent.length, 1);
});
test('parallel confirmations contend for the last platform slot, pending challenges do not consume seats', async (t) => {
  const env = await setup(t);
  const second = 'second@example.invalid';
  env.store.config.subscribers!.recipients.push(sha256Hex(second));
  const a = await challenge(env),
    b = await challenge(env, 'a', { email: second });
  env.db.run(
    `WITH RECURSIVE ids(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM ids WHERE n<249)
 INSERT INTO enrollment(generation,page,binding,lookup,verified) SELECT 'prior'||n,'a',?,'prior'||n,? FROM ids`,
    [identity(env.store, 'a').binding, env.store.now]
  );
  const results = await Promise.all([a, b].map((ctx) => form(env, '/confirm', { csrf: ctx.csrf }, ctx.token)));
  assert.deepEqual(results.map((x) => x.status).sort(), [303, 409]);
  assert.equal(env.db.all("SELECT * FROM enrollment WHERE page='a'").length, 250);
  assert.equal(env.db.all('SELECT * FROM challenge').length, 1);
  await publish(env);
  assert.equal(fanout(env.store), 0);
  assert.equal(fanout(env.store), 0);
  assert.equal(fanout(env.store), 1);
  assert.equal(fanout(env.store), 0);
  assert.equal(env.db.all('SELECT * FROM delivery_intent WHERE seq IS NOT NULL').length, 1);
});
test('last-unit competition, one noisy platform, delayed refusal and three unique soft bounces', async (t) => {
  const env = await setup(t),
    { store, db, journal } = env;
  const second = 'second@example.invalid';
  store.config.subscribers!.recipients.push(sha256Hex(second));
  db.run(
    `WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n WHERE i<1499) INSERT INTO usage_entry SELECT i,'a.example.com','2026-12',1,1,i FROM n`
  );
  await requestLink(env);
  await requestLink(env, 'a', { email: second });
  const first = claim(store)!;
  assert.equal(typeof start(store, journal, first, () => false), 'object');
  assert.equal(await env.pump(), 'capacity');
  await requestLink(env, 'b');
  assert.equal(await env.pump(), 'submitted');
  assert.equal(finish(store, first.id, first.token, { result: 'refused' }), 'failed');
  env.advance(minute);
  assert.equal(await env.pump(), 'submitted');
  assert.equal(usage(store, 'a.example.com', 'launch').accepted, 1500);
  const mail = env.sent[0]!;
  const soft = event(env, mail, 'soft');
  for (const report of [soft, { ...soft, event: randomToken() }]) feedback(store, journal, report);
  assert.ok(!journal.blocked(mail.target));
  for (let i = 0; i < 2; i++) {
    await requestLink(env, 'b');
    assert.equal(await env.pump(), 'submitted');
    feedback(store, journal, event(env, env.sent.at(-1)!, 'soft'));
  }
  assert.ok(journal.blocked(mail.target));
});
test('permission loss, sender hold, audience restriction and proof generation prevent handoff', async (t) => {
  const env = await setup(t);
  const { store, journal, db } = env;
  const m = await enroll(env, 'a');
  const ctx = await challenge(env, 'b');
  db.run("UPDATE pages SET verified=0 WHERE id='b'");
  assert.equal((await form(env, '/confirm', { csrf: ctx.csrf }, ctx.token)).status, 404);
  await publish(env);
  fanout(store);
  assert.equal(
    (
      await form(
        env,
        '/preferences',
        {
          csrf: m.csrf,
          version: '1',
          mode: 'selected',
          key: services(store, 'a')[1]!.publicKey,
          maintenance: 'on',
          policy: '1',
          locale: 'en',
        },
        m.manage
      )
    ).status,
    303
  );
  assert.equal(await env.pump(), 'idle');
  await publish(env, 'a', { kind: 'maintenance', service: 'API' });
  fanout(store);
  const job = claim(store)!;
  assert.equal(
    start(store, journal, job, () => true),
    'paused'
  );
  env.advance(121 * minute);
  assert.equal(await env.pump(), 'idle');
  assert.equal(db.get<Intent>('SELECT * FROM delivery_intent WHERE id=?', [job.id])?.reason, 'expired');
  assert.equal(env.sent.length, 2);
});
test('journal commit failure rolls back activation, verification mail retains management and removal after landing expires', async (t) => {
  const env = await setup(t);
  const ctx = await challenge(env);
  const { journal, db } = env;
  journal.db.exec(`CREATE TABLE fail_commit(id TEXT REFERENCES marker(id) DEFERRABLE INITIALLY DEFERRED);
 CREATE TRIGGER fail AFTER INSERT ON capability BEGIN INSERT INTO fail_commit VALUES('absent'); END;`);
  assert.equal((await form(env, '/confirm', { csrf: ctx.csrf }, ctx.token)).status, 503);
  assert.equal(db.all('SELECT * FROM enrollment').length, 0);
  journal.db.exec(
    "DROP TRIGGER fail;CREATE TRIGGER fail_landing BEFORE INSERT ON landing BEGIN SELECT RAISE(ABORT,'landing failed');END;"
  );
  assert.equal((await form(env, '/confirm', { csrf: ctx.csrf }, ctx.token)).status, 503);
  assert.equal(db.all('SELECT * FROM enrollment').length, 0);
  assert.equal(db.all('SELECT * FROM challenge').length, 1);
  journal.db.exec('DROP TRIGGER fail_landing');
  assert.equal((await form(env, '/confirm', { csrf: ctx.csrf }, ctx.token)).status, 303);
  const active = await openLink(env, mailLink(env.sent[0]!, 'preferences'));
  env.advance(10 * minute);
  assert.equal((await env.app.request(origin + '/preferences', { headers: { cookie: active.token } })).status, 410);
  await openLink(env, mailLink(env.sent[0]!, 'preferences'));
  const link = await openLink(env, mailLink(env.sent[0]!, 'unsubscribe'));
  assert.equal((await form(env, '/unsubscribe', { csrf: link.csrf }, link.token)).status, 303);
  assert.equal(db.all('SELECT * FROM destination').length, 0);
});
test('restart drains the 101st independent withdrawal before permitting new handoffs', async (t) => {
  const env = await setup(t);
  const { store, journal, db } = env;
  const m = await enroll(env);
  await publish(env);
  fanout(store);
  journal.db.transaction(() => {
    for (let i = 0; i < 100; i++)
      journal.db.run("INSERT INTO revocation(receipt,generation,action,at) VALUES(?,?,'unsubscribe',?)", [
        randomToken(),
        randomToken(),
        store.now,
      ]);
  });
  journal.revoke('deletion', sha256Hex(proof(store, 'deletion', m.generation)));
  assert.equal(reconcile(store, journal), false);
  assert.equal(reconcile(store, journal), true);
  assert.equal(db.all('SELECT * FROM removal').length, 101);
  assert.equal(db.all('SELECT * FROM destination').length, 0);
  assert.equal(await env.pump(), 'idle');
});
test('late authenticated complaint survives intent retention and rejects an older journal with the same marker', async (t) => {
  const env = await setup(t);
  const { store, journal, db } = env;
  await enroll(env);
  const complaint = event(env, env.sent[0]!, 'complaint');
  env.advance(32 * day);
  cleanSubscriptions(store, journal);
  assert.equal(db.all('SELECT * FROM delivery_intent').length, 0);
  const path = env.dir + '/prior';
  journal.db.run('VACUUM INTO ?', [path]);
  const old = new Journal(path, store.clock);
  t.after(() => old.db.close());
  assert.equal(feedback(store, journal, complaint), 'matched');
  assert.equal(journal.blocked(complaint.target), true);
  assert.equal(old.blocked(complaint.target), false);
  assert.throws(() => reconcile(store, old));
  assert.equal(reconcile(store, journal), true);
});
test('a mixed edit removes permission immediately and reapproval never revives an older audience', async (t) => {
  const env = await setup(t);
  const { store, db } = env;
  const [web, api] = services(store, 'a');
  const m = await enroll(env, 'a', { mode: 'selected', key: web!.publicKey });
  await publish(env);
  const edit = await form(
    env,
    '/preferences',
    { version: '1', policy: '1', csrf: m.csrf, mode: 'selected', key: api!.publicKey, incident: 'on', locale: 'en' },
    m.manage
  );
  assert.equal(edit.status, 303);
  assert.deepEqual(
    JSON.parse(db.get<{ choices: string }>('SELECT choices FROM preference WHERE version=2')!.choices).keys,
    []
  );
  const replacement = await challenge(env, 'a', { mode: 'selected', key: web!.publicKey });
  assert.equal((await form(env, '/confirm', { csrf: replacement.csrf }, replacement.token)).status, 303);
  assert.equal(fanout(store), 1);
  assert.equal(await env.pump(), 'preferences');
  assert.equal(env.sent.length, 2);
});
test('an uncertain opening keeps a provisional resolution ordered until acceptance', async (t) => {
  const env = await setup(t);
  const { store, journal } = env;
  await enroll(env, 'a', { mode: 'selected', key: services(store, 'a')[0]!.publicKey });
  await publish(env, 'a', { affected: 'API' });
  assert.equal(fanout(store), 1);
  const lease = claim(store)!;
  const mail = start(store, journal, lease, () => false);
  assert.ok(typeof mail !== 'string');
  finish(store, lease.id, lease.token, { result: 'unknown' });
  await publish(env, 'a', { service: 'API', kind: 'resolved' });
  assert.equal(fanout(store), 1);
  assert.equal(await env.pump(), 'idle');
  assert.equal(feedback(store, journal, event(env, mail)), 'matched');
  assert.equal(await env.pump(), 'submitted');
  assert.equal(await env.pump(), 'idle');
});
test('only continuous permission carries a previous recipient across a long-running incident', async (t) => {
  for (const gap of [true, false]) {
    const env = await setup(t);
    const { store, db, journal } = env;
    const [web, api] = services(store, 'a');
    const m = await enroll(env, 'a', { mode: 'selected', key: web!.publicKey });
    await publish(env, 'a', { affected: 'API' });
    fanout(store);
    assert.equal(await env.pump(), 'submitted');
    if (gap) {
      const res = await form(
        env,
        '/preferences',
        {
          version: '1',
          policy: '1',
          csrf: m.csrf,
          mode: 'selected',
          key: api!.publicKey,
          incident: 'on',
          locale: 'en',
        },
        m.manage
      );
      assert.equal(res.status, 303);
      await enroll(env, 'a', { mode: 'selected', key: web!.publicKey });
    }
    db.run('UPDATE platforms SET until=?', [store.now + 40 * day]);
    env.advance(32 * day);
    db.run("UPDATE pages SET verified=? WHERE id='a'", [store.now]);
    cleanSubscriptions(store, journal);
    assert.equal(db.all('SELECT id FROM delivery_intent').length, 0);
    env.owner = await env.signIn('management', 'owner@one.test', 'team', env.owner.key);
    await publish(env, 'a', { service: 'API', kind: 'resolved' });
    assert.equal(fanout(store), gap ? 0 : 1);
    assert.equal(await env.pump(), gap ? 'idle' : 'submitted');
    if (!gap) assert.match(env.sent.at(-1)!.text, /Web · API/u);
  }
});
test('retirement removes obsolete challenges, addresses and leased notices in a single cleanup', async (t) => {
  const env = await setup(t);
  const { store, db, journal } = env;
  await enroll(env);
  await publish(env);
  fanout(store);
  const lease = claim(store)!;
  await requestLink(env);
  db.run("UPDATE pages SET verified=0,proof='replacement' WHERE id='a'");
  cleanSubscriptions(store, journal);
  assert.equal(db.all('SELECT id FROM challenge').length, 0);
  assert.equal(db.all('SELECT * FROM destination').length, 0);
  assert.equal(db.get<Intent>('SELECT * FROM delivery_intent WHERE id=?', [lease.id])!.state, 'withheld');
  assert.equal(await env.pump(), 'idle');
});
test('sender continuity and post-checkpoint accounting hold handoff without blocking withdrawal', async (t) => {
  for (const reason of ['sender', 'checkpoint']) {
    const env = await setup(t);
    const { store, db, journal } = env;
    await enroll(env);
    const removal = await openLink(env, mailLink(env.sent[0]!, 'unsubscribe'));
    await publish(env);
    fanout(store);
    if (reason === 'sender') store.config.subscribers!.account = 'other';
    else db.run('UPDATE sender_control SET handoff=NULL');
    await assert.rejects(env.pump);
    assert.equal(env.sent.length, 1);
    for (let i = 0; i < 100; i++)
      journal.db.run("INSERT INTO revocation(receipt,generation,action,at) VALUES(?,?,'unsubscribe',?)", [
        randomToken(),
        randomToken(),
        store.now,
      ]);
    assert.equal((await form(env, '/unsubscribe', { csrf: removal.csrf }, removal.token)).status, 303);
    assert.equal(db.all('SELECT * FROM destination').length, 0);
    assert.equal(db.get<Intent>('SELECT * FROM delivery_intent WHERE seq=1')!.state, 'withheld');
    assert.equal(reconcile(store, journal), true);
    env.advance(91 * day);
    cleanSubscriptions(store, journal);
    assert.equal(db.all('SELECT * FROM removal').length, 0);
  }
});
test('maintenance-only audience waits for reviewed copy and a translation cannot create another dispatch', async (t) => {
  const env = await setup(t);
  const { store, db } = env;
  const { alias, binding } = identity(store, 'a');
  assert.equal(
    (
      await form(env, '/p/' + alias + '/requests', {
        binding: String(binding),
        email: address,
        mode: 'all',
        maintenance: 'on',
        locale: 'tr',
        policy: '1',
      })
    ).status,
    303
  );
  assert.equal(await env.pump(), 'submitted');
  const landing = await openLink(env, mailLink(env.sent.at(-1)!));
  assert.equal((await form(env, '/confirm', { csrf: landing.csrf }, landing.token)).status, 303);
  await publish(env);
  assert.equal(fanout(store), 0);
  const opening = await publish(env, 'a', { kind: 'maintenance', text_en: 'Maintenance window' });
  assert.equal(fanout(store), 1);
  db.run(`UPDATE notices SET stale='["tr"]' WHERE id=2`);
  assert.equal(await env.pump(), 'translation');
  assert.equal(usage(store, 'a.example.com', 'launch').accepted, 1);
  const correction: Record<string, string> = {
    ...opening,
    notice: '2',
    version: '3',
    operation: randomToken(18),
    action: 'correct',
    text_tr: 'Planlı bakım',
  };
  delete correction.notify;
  assert.equal((await env.owner.post('/manage', correction)).status, 303);
  assert.equal(await env.pump(), 'idle');
  assert.ok(publishOne(store, env.dir));
  assert.equal(fanout(store), 0);
  env.advance(minute);
  assert.equal(await env.pump(), 'submitted');
  assert.match(env.sent.at(-1)!.text, /Planlı bakım/u);
  assert.equal(await env.pump(), 'idle');
  assert.equal(db.all('SELECT * FROM delivery_intent WHERE seq IS NOT NULL').length, 1);
});
test('a journaled cancellation prevents a definitively refused notice retry without spending another unit', async (t) => {
  const env = await setup(t);
  const { store, journal } = env;
  await enroll(env);
  await publish(env);
  assert.equal(fanout(store), 1);
  const lease = claim(store)!;
  const mail = start(store, journal, lease, () => false);
  assert.ok(typeof mail !== 'string');
  assert.equal(finish(store, lease.id, lease.token, { result: 'temporary' }, 1), 'pending');
  const browser = await openLink(env, mailLink(env.sent[0]!, 'unsubscribe'));
  assert.equal((await form(env, '/unsubscribe', { csrf: browser.csrf }, browser.token)).status, 303);
  env.advance(2 * minute);
  assert.equal(await env.pump(), 'idle');
  const counts = usage(store, lease.domain, 'launch');
  assert.equal(counts.accepted, 1);
  assert.equal(counts.reserved, 0);
});
test('DNS outage suspends access without changing the claim, proof replacement retires it', async (t) => {
  const env = await setup(t),
    { store, db, journal } = env;
  const m = await enroll(env);
  const { alias, binding } = identity(store, 'a');
  const link = origin + '/p/' + alias + '/subscribe?binding=' + binding;
  store.config.hosts = ['status.a.example.com'];
  env.advance(11 * minute);
  store.config.prove = async () => false;
  assert.equal(await refreshOne(store), 'unconfirmed');
  assert.equal((await env.app.request(link)).status, 404);
  publishOne(store, env.dir);
  env.advance(2 * day);
  cleanSubscriptions(store, journal);
  assert.ok(db.get('SELECT 1 FROM destination WHERE generation=?', [m.generation]));
  store.config.prove = async () => true;
  assert.equal(await refreshOne(store), 'verified');
  publishOne(store, env.dir);
  assert.equal(identity(store, 'a').alias, alias);
  assert.equal((await env.app.request(link)).status, 200);
  db.run("UPDATE pages SET proof='another' WHERE id='a'");
  assert.equal((await env.app.request(link)).status, 404);
  cleanSubscriptions(store, journal);
  assert.equal(db.get('SELECT 1 FROM destination'), undefined);
});
test('registry, sender, configuration and platform holds block both link projection and fanout', async (t) => {
  const env = await setup(t),
    { store, db } = env;
  await enroll(env);
  await publish(env);
  const { alias, binding } = identity(store, 'a');
  const url = origin + '/p/' + alias + '/subscribe?binding=' + binding;
  const config = store.config.subscribers!;
  for (const hold of ['settings', 'platform', 'accounting', 'paused', 'identity']) {
    config.paused = hold === 'settings';
    store.onHold = () => hold === 'platform';
    config.region = hold === 'identity' ? 'us' : 'eu';
    db.run('UPDATE sender_control SET paused=?,accounting=?', [
      hold === 'paused' ? 'paused' : null,
      Number(hold === 'accounting'),
    ]);
    db.run("UPDATE pages SET dirty=1 WHERE id='a'");
    publishOne(store, env.dir);
    const res = await reader(env.dir, store.clock).request('https://status.a.example.com/');
    assert.doesNotMatch(await res.text(), /subscribe\.uptimefinch/u);
    assert.equal((await env.app.request(url)).status, 503);
    assert.equal(fanout(store), 0);
  }
  assert.equal(db.all('SELECT * FROM delivery_intent WHERE seq IS NOT NULL').length, 0);
  config.region = 'eu';
  assert.ok(available(store));
  assert.equal(fanout(store), 1);
});
test('extra fields keep subscriber input, stale versions and wrong CSRF cannot update a preference', async (t) => {
  const env = await setup(t);
  const { alias, binding } = identity(env.store, 'a');
  env.db.run("UPDATE pages SET settings=json_set(settings,'$.primary','de') WHERE id='a'");
  const enrollPage = await env.app.request(origin + '/p/' + alias + '/subscribe?binding=' + binding);
  assert.match(await enrollPage.text(), /html lang="de"/u);
  const invalid = await requestLink(env, 'a', { extra: 'x' });
  assert.equal(invalid.status, 422);
  assert.ok((await invalid.text()).includes(address));
  const m = await enroll(env);
  const edit = { csrf: m.csrf, version: '1', locale: 'es', policy: '1', incident: 'on', mode: 'all' };
  const f = new URLSearchParams(edit);
  f.append('locale', 'en');
  const r = await form(env, '/preferences', f, m.manage);
  assert.equal(r.status, 422);
  const html = await r.text();
  assert.match(html, /value="es" selected/u);
  assert.equal(extract(html, 'csrf'), m.csrf);
  assert.equal((await form(env, '/preferences', { ...edit, csrf: 'bad' }, m.manage)).status, 403);
  assert.equal((await form(env, '/preferences', edit, m.manage)).status, 303);
  assert.equal((await form(env, '/preferences', edit, m.manage)).status, 409);
});
test('suppression remains effective on key rotation and identity drift and during revocation backlog', async (t) => {
  const env = await setup(t),
    { store, journal, db } = env;
  await enroll(env);
  const mail = env.sent[0]!,
    s = store.config.subscribers!;
  s.key = randomToken();
  assert.ok(available(store));
  db.run("UPDATE sender_control SET accounting=1,paused='paused'");
  for (let i = 0; i < 101; i++)
    journal.db.run("INSERT INTO revocation(receipt,generation,action,at) VALUES(?,?,'one-click',?)", [
      randomToken(),
      randomToken(),
      store.now,
    ]);
  assert.equal(feedback(store, journal, event(env, mail, 'hard')), 'matched');
  assert.ok(journal.blocked(mail.target));
  reconcile(store, journal);
  db.run('UPDATE sender_control SET accounting=0,paused=NULL');
  for (const k of ['region', 'account', 'from'] as const) {
    const prior = s[k];
    s[k] = 'changed';
    assert.equal(available(store), false);
    assert.ok(journal.blocked(target(store, address)));
    s[k] = prior;
  }
});
test('upgrade a populated v1 journal with a pending deletion, retaining its scope, witness and suppression', async (t) => {
  const env = await setup(t);
  const { store, db, journal, dir } = env;
  const { generation } = await enroll(env);
  const other = await enroll(env, 'b');
  const path = dir + '/legacy';
  const legacy = new Database(path, journalMigrations.slice(0, 1), store.clock);
  const contact = target(store, address);
  const receipt = randomToken(18);
  try {
    legacy.run('ATTACH DATABASE ? AS source', [journal.db.path]);
    for (const table of ['marker', 'capability', 'last_handoff', 'progress']) {
      legacy.exec('INSERT INTO main.' + table + ' SELECT * FROM source.' + table);
    }
    legacy.run("INSERT INTO suppression VALUES(?,'hard',?)", [contact, store.now]);
    legacy.run("INSERT INTO revocation(receipt,generation,action,at) VALUES(?,?,'deletion',?)", [
      receipt,
      generation,
      store.now,
    ]);
  } finally {
    legacy.close();
  }
  const upgraded = new Journal(path, store.clock);
  try {
    assert.equal(upgraded.anchor, journal.anchor);
    assert.equal(reconcile(store, upgraded), true);
    assert.equal(upgraded.blocked(contact), true);
    assert.ok(
      upgraded.db.get("SELECT 1 FROM withdrawal_scope WHERE generation=? AND domain='a.example.com' AND page='a'", [
        generation,
      ])
    );
    assert.ok(db.get("SELECT 1 FROM removal WHERE receipt=? AND domain='a.example.com' AND page='a'", [receipt]));
    assert.ok(!db.get('SELECT 1 FROM destination WHERE generation=?', [generation]));
    assert.ok(db.get('SELECT 1 FROM destination WHERE generation=?', [other.generation]));
    assert.ok(upgraded.removable(store, other.generation));
    assert.ok(db.get('SELECT 1 FROM sender_control WHERE accounting=0 AND cursor=1'));
  } finally {
    upgraded.db.close();
  }
  const reopened = new Journal(path, store.clock);
  try {
    assert.equal(reconcile(store, reopened), true);
    assert.equal(db.all('SELECT * FROM removal').length, 1);
  } finally {
    reopened.db.close();
  }
});
test('journal schema drift cannot be accepted on reopen', async (t) => {
  const env = await setup(t);
  env.journal.db.exec('DROP TRIGGER witness_removal');
  assert.throws(() => new Journal(env.journal.db.path, env.store.clock));
});
test('publication readback classifies every event even outside the 30 message window', async (t) => {
  const env = await setup(t),
    { store, db } = env;
  for (let i = 1; i <= 31; i++) {
    const res = await env.owner.post('/manage', {
      id: 'a',
      version: String(i),
      claim: identity(store, 'a').alias,
      operation: randomToken(18),
      action: 'publish',
      notify: 'on',
      kind: 'incident',
      service: 'Web',
      text_en: 'Issue ' + i,
      text_tr: 'Olay',
      text_fr: 'Incident',
      text_de: 'Problem',
      text_es: 'Problema',
    });
    assert.equal(res.status, 303);
  }
  assert.ok(publishOne(store, env.dir));
  assert.equal(db.all('SELECT * FROM publication_receipt').length, 30);
  assert.ok(db.get("SELECT * FROM publication_skip WHERE seq=1 AND reason='superseded'"));
  assert.equal(identity(store, 'a').visible, 31);
  assert.equal(db.get('SELECT * FROM fanout WHERE seq=1'), undefined);
});
test('expired enrollments retain deletion scope and require fresh independent privacy evidence', async (t) => {
  const env = await setup(t),
    { store, db, journal } = env;
  const m = await enroll(env);
  const removal = journal.revoke('deletion', sha256Hex(proof(store, 'deletion', m.generation)));
  reconcile(store, journal);
  env.advance(91 * day);
  cleanSubscriptions(store, journal);
  assert.equal(db.get('SELECT * FROM enrollment'), undefined);
  const telemetry = new Telemetry('test', () => {});
  t.after(() => telemetry.close());
  const { admin } = portals(store, telemetry);
  const [first, second] = env.staff;
  first!.roles.push('operations');
  const a = await env.signIn('admin', first!.email),
    b = await env.signIn('admin', second!.email);
  const post = (x: typeof a, purpose = 'backup-erasure') =>
    admin.request('https://admin.uptimefinch.com/sender', {
      method: 'POST',
      headers: { cookie: x.token, origin: 'https://admin.uptimefinch.com' },
      body: new URLSearchParams({
        item: removal.receipt,
        csrf: x.csrf,
        action: 'erased',
        evidence: sha256Hex('independent test evidence'),
        purpose,
      }),
    });
  assert.equal((await post(a)).status, 403);
  for (const staff of env.staff) {
    staff.roles.push('privacy');
    staff.privacyDomains = ['b.example.com'];
  }
  assert.equal((await post(a)).status, 403);
  for (const staff of env.staff) staff.privacyDomains = ['a.example.com'];
  assert.equal((await post(a, '')).status, 403);
  assert.equal((await post(a)).status, 303);
  assert.equal((await post(a)).status, 409);
  assert.equal((await post(b)).status, 303);
  cleanSubscriptions(store, journal);
  assert.ok(db.get("SELECT 1 FROM removal WHERE reviewer=? AND page='a' AND reviewed IS NOT NULL", [b.principal]));
  assert.ok(db.get("SELECT 1 FROM events WHERE action='backup_reconciled'"));
  env.advance(91 * day);
  cleanSubscriptions(store, journal);
  assert.equal(db.get('SELECT 1 FROM removal'), undefined);
});
test('a gap requires a verifiable handoff chain and a proposal bound to journal progress', async (t) => {
  const env = await setup(t),
    { store, db, journal } = env;
  await enroll(env);
  db.run('UPDATE sender_control SET handoff=NULL');
  reconcile(store, journal);
  const plan = inspect(store, journal);
  assert.equal(plan.rows[0]?.outcome, 'accepted');
  journal.db.run('DELETE FROM handoffs');
  assert.throws(() => inspect(store, journal));
  assert.equal(available(store), false);
});
test('post-checkpoint acceptance of an existing reservation is reviewed and never resent', async (t) => {
  const env = await setup(t),
    { db, journal, store } = env;
  await requestLink(env);
  const job = claim(store)!;
  const mail = start(store, journal, job, () => false);
  if (typeof mail === 'string') throw Error(mail);
  const at = store.now,
    receipt = sha256Hex(JSON.stringify(['sandbox/eu/updates@alerts.uptimefinch.com', 'after']));
  journal.db.run("UPDATE handoffs SET outcome='accepted',accepted=?,receipt=? WHERE token=?", [at, receipt, job.token]);
  db.run("UPDATE delivery_intent SET state='uncertain' WHERE id=?", [job.id]);
  reconcile(store, journal);
  const during = { ...event(env, mail, 'complaint'), message: 'after', acceptedAt: at };
  assert.equal(feedback(store, journal, during), 'matched');
  assert.ok(journal.blocked(mail.target));
  assert.equal(usage(store, job.domain, 'launch').reserved, 1);
  const plan = inspect(store, journal);
  assert.equal(plan.rows.length, 1);
  assert.equal(plan.state.accounting, 1);
  db.transaction(() => restoreUnits(store, plan, sha256Hex('test'), ''));
  assert.equal(usage(store, job.domain, 'launch').accepted, 1);
  assert.equal(await env.pump(), 'idle');
  const late = { ...event(env, mail, 'complaint'), message: 'after', acceptedAt: at };
  assert.equal(feedback(store, journal, late), 'matched');
  assert.ok(journal.blocked(mail.target));
});
test('late complaint on pinned sender remains blocked after configuration drift is corrected', async (t) => {
  const env = await setup(t),
    { store, journal } = env;
  await enroll(env);
  const config = store.config.subscribers!,
    previous = config.from;
  config.from = 'other@alerts.uptimefinch.com';
  const complaint = event(env, env.sent[0]!, 'complaint');
  assert.equal(feedback(store, journal, complaint), 'matched');
  config.from = previous;
  await publish(env);
  fanout(store);
  assert.equal(await env.pump(), 'suppressed');
});
test('worker schedules whole-millisecond retries within 20% and honors a later gateway delay', async (t) => {
  const env = await setup(t);
  const { store, db, journal } = env;
  await requestLink(env);
  for (const minutes of [1, 5, 20, 60]) {
    const base = minutes * minute;
    const retryAfter = minutes === 5 ? 7 * minute : 0;
    const result = await runDelivery(store, journal, async () => ({ result: 'temporary', retryAfter }));
    assert.equal(result, 'pending');
    const { due } = db.get<{ due: number }>("SELECT due FROM delivery_intent WHERE state='pending'")!;
    const wait = due - store.now;
    assert.ok(Number.isSafeInteger(wait));
    if (retryAfter) assert.equal(wait, retryAfter);
    else assert.ok(wait >= base && wait <= base + base / 5);
    env.advance(wait);
  }
});
test('temporary outcomes back off with bounded jitter and exhaust after four retries', async (t) => {
  const env = await setup(t),
    { store, db, journal } = env;
  await requestLink(env);
  for (const delay of [1, 5, 20, 60, 0]) {
    const job = claim(store)!;
    assert.equal(typeof start(store, journal, job, () => false), 'object');
    assert.equal(finish(store, job.id, job.token, { result: 'temporary' }, 1), delay ? 'pending' : 'failed');
    assert.equal(usage(store, job.domain, 'launch').reserved, 0);
    if (delay) {
      const due = db.get<{ due: number }>('SELECT due FROM delivery_intent WHERE id=?', [job.id])!.due;
      assert.equal(due - store.now, delay * minute * 1.2);
      env.advance(due - store.now);
    }
  }
  assert.equal(await env.pump(), 'idle');
});
test('callback content, window, quarantine and known-message replay', async (t) => {
  const env = await setup(t),
    { store, db } = env;
  await enroll(env);
  const e = event(env, env.sent[0]!);
  const send = (raw: string, extra: Record<string, string> = {}, at = store.now) =>
    env.app.request(origin + '/events', {
      method: 'POST',
      body: raw,
      headers: {
        'content-type': 'application/json',
        'x-real-ip': '192.0.2.1',
        'x-event-time': String(at),
        'x-event-signature': hmacSha256Hex(store.config.subscribers!.callback, at + '.' + raw),
        ...extra,
      },
    });
  const raw = JSON.stringify(e);
  assert.equal((await send(raw, { 'content-type': 'text/plain' })).status, 415);
  assert.equal((await send(raw, { 'content-encoding': 'gzip' })).status, 415);
  assert.equal((await send('x'.repeat(8200))).status, 413);
  assert.equal((await send(raw, {}, store.now - 5 * minute)).status, 403);
  const bad = JSON.stringify({ ...e, target: 'missing' });
  assert.equal((await send(bad)).status, 202);
  assert.equal((await send(bad)).status, 202);
  assert.equal((await send(raw)).status, 409);
  for (let i = 0; i < 2; i++) assert.equal((await send(JSON.stringify({ ...e, event: randomToken() }))).status, 200);
  assert.equal(db.all('SELECT * FROM usage_entry').length, 1);
});
test('selected DE FR ES copy is the only update text in the envelope', async (t) => {
  for (const [locale, expected] of [
    ['de', 'Langsam'],
    ['fr', 'Lent'],
    ['es', 'Lento'],
  ] as const) {
    const env = await setup(t);
    await enroll(env, 'a', { locale });
    await publish(env);
    fanout(env.store);
    assert.equal(await env.pump(), 'submitted');
    assert.ok(env.sent.at(-1)!.text.includes(expected));
    assert.ok(!env.sent.at(-1)!.text.includes('Web delay'));
  }
});
test('a superseded witness still protects a recent checkpoint after an idle quarter', async (t) => {
  const env = await setup(t),
    { store, db, journal } = env;
  journal.suppress(sha256Hex('A'), 'hard', 'a', store.now);
  reconcile(store, journal);
  env.advance(91 * day);
  cleanSubscriptions(store, journal);
  const marker = db.get<{ witness: string }>('SELECT witness FROM sender_control')!.witness;
  journal.suppress(sha256Hex('B'), 'hard', 'b', store.now);
  reconcile(store, journal);
  env.advance(minute);
  cleanSubscriptions(store, journal);
  db.run("UPDATE sender_control SET witness=?,paused='restored'", [marker]);
  assert.equal(reconcile(store, journal), true);
  db.run("UPDATE sender_control SET suppression_scope='changed'");
  assert.throws(() => reconcile(store, journal));
});
test('quarantine replay preserves the same expiry for the encrypted body and feedback', async (t) => {
  const env = await setup(t),
    { store, journal, db } = env;
  await enroll(env);
  const unknown = { ...event(env, env.sent[0]!), target: 'missing' };
  assert.equal(feedback(store, journal, unknown), 'quarantined');
  env.advance(day);
  assert.equal(feedback(store, journal, unknown), 'quarantined');
  env.advance(29 * day + minute);
  cleanSubscriptions(store, journal);
  assert.equal(db.get('SELECT 1 FROM feedback'), undefined);
  assert.equal(db.get('SELECT 1 FROM unmatched'), undefined);
  assert.equal(feedback(store, journal, unknown), 'quarantined');
});
test('acceptance after an adjusted reservation restores one missing unit', async (t) => {
  const env = await setup(t),
    { store, journal, db } = env;
  await requestLink(env);
  const lease = claim(store)!;
  assert.equal(typeof start(store, journal, lease, () => false), 'object');
  db.run("UPDATE delivery_intent SET state='abandoned',reason='adjusted',canceled=? WHERE id=?", [store.now, lease.id]);
  db.run('DELETE FROM usage_entry WHERE intent=?', [lease.id]);
  journal.db.run("UPDATE handoffs SET outcome='accepted',accepted=?,receipt=?", [
    store.now,
    sha256Hex('adjusted-test'),
  ]);
  reconcile(store, journal);
  const plan = inspect(store, journal);
  assert.equal(plan.rows.length, 1);
  db.transaction(() => restoreUnits(store, plan, sha256Hex('evidence'), ''));
  assert.equal(usage(store, lease.domain, 'launch').accepted, 1);
  reconcile(store, journal);
  assert.equal(inspect(store, journal).state.accounting, 0);
});
test('two people rotate an idle sender, then verify a checkpoint before resuming', async (t) => {
  const env = await setup(t),
    { store, journal, db } = env;
  journal.suppress(target(store, address), 'hard', 'msg', store.now);
  reconcile(store, journal);
  store.config.subscribers!.account = 'new';
  const telemetry = new Telemetry('test', () => {});
  t.after(() => telemetry.close());
  const { admin } = portals(store, telemetry);
  env.staff[0]!.roles.push('operations');
  const a = await env.signIn('admin', env.staff[0]!.email),
    b = await env.signIn('admin', env.staff[1]!.email);
  const vote = (actor: typeof a, action: string, item: string, evidence = sha256Hex(action)) =>
    admin.request('https://admin.uptimefinch.com/sender', {
      method: 'POST',
      headers: { cookie: actor.token, origin: 'https://admin.uptimefinch.com' },
      body: new URLSearchParams({ csrf: actor.csrf, action, item, evidence }),
    });
  const { digest } = inspect(store, journal);
  for (const actor of [a, b]) assert.equal((await vote(actor, 'rotate', digest)).status, 303);
  assert.equal(available(store), false);
  const pause = db.get<{ paused: string }>('SELECT paused FROM sender_control')!.paused;
  assert.equal((await vote(a, 'resume', pause, '')).status, 403);
  for (const actor of [a, b]) assert.equal((await vote(actor, 'resume', pause)).status, 303);
  assert.ok(available(store));
  assert.ok(journal.blocked(target(store, address)));
});
test('narrowing remains possible during sender drift, wider grants stay pending', async (t) => {
  const env = await setup(t);
  const m = await enroll(env);
  env.store.config.subscribers!.account = 'new-sender';
  const fields = { csrf: m.csrf, policy: '1', version: '1', mode: 'all', locale: 'tr', incident: 'on' };
  const reduced = await form(env, '/preferences', fields, m.manage);
  assert.equal(reduced.status, 303);
  assert.match(reduced.headers.get('location')!, /^\/updated/u);
  const wider = await form(env, '/preferences', { ...fields, version: '2', maintenance: 'on' }, m.manage);
  assert.equal(wider.status, 303);
  assert.match(wider.headers.get('location')!, /^\/paused/u);
  assert.equal(env.db.get('SELECT 1 FROM challenge'), undefined);
});

test('withdrawing an unrelated notice retains the first visibility boundary and original delivery deadline', async (t) => {
  const env = await setup(t);
  const { store, owner, db, dir } = env;
  const first = await publish(env);
  const pending = await challenge(env);
  const second = { ...first, version: '2', operation: randomToken(18), text_en: 'Second notification' };
  assert.equal((await owner.post('/manage', second)).status, 303);
  const displayed = store.now;
  assert.throws(() =>
    publishOne(store, dir, () => {
      throw Error('interrupted after rename');
    })
  );
  const withdrawal = {
    action: 'withdraw',
    claim: first.claim,
    id: 'a',
    notice: '1',
    version: '3',
    operation: randomToken(18),
  };
  assert.equal((await owner.post('/manage', withdrawal)).status, 303);
  assert.equal((await form(env, '/confirm', { csrf: pending.csrf }, pending.token)).status, 503);
  env.advance(minute);
  assert.ok(publishOne(store, dir));
  assert.ok(db.get("SELECT 1 FROM publication_receipt WHERE page='a' AND seq=2 AND at=?", [displayed]));
  assert.equal((await form(env, '/confirm', { csrf: pending.csrf }, pending.token)).status, 303);
  assert.ok(db.get('SELECT 1 FROM preference WHERE boundary=2'));
});

test('an archived correction cannot request an undeliverable notification', async (t) => {
  const env = await setup(t);
  const first = await publish(env);
  await publish(env, 'a', { kind: 'resolved' });
  for (let n = 0; n < 29; n++) await publish(env, 'a', { kind: 'incident' });
  const fields = {
    ...first,
    action: 'correct',
    notice: '1',
    operation: randomToken(18),
    version: '32',
    text_en: 'Revised incident',
  };
  const res = await env.owner.post('/manage', fields);
  assert.equal(res.status, 422);
  assert.match(await res.text(), /archive only/u);
  assert.equal(identity(env.store, 'a').allocated, 31);
});

test('dispatch counts the same thirty visible reports as the reader after a withdrawal', async (t) => {
  const env = await setup(t);
  const { store, db, owner, dir } = env;
  await enroll(env, 'a');
  for (let n = 0; n < 31; n++) await publish(env, 'a', { notify: '' });
  const { version } = db.get<{ version: number }>("SELECT version FROM pages WHERE id='a'")!;
  assert.equal(
    (
      await owner.post('/manage', {
        id: 'a',
        version: String(version),
        claim: identity(store, 'a').alias,
        action: 'withdraw',
        notice: '31',
        operation: randomToken(18),
      })
    ).status,
    303
  );
  assert.ok(publishOne(store, dir));
  await publish(env, 'a', { action: 'correct', notice: '1', text_en: 'Corrected', text_tr: 'Düzeltildi' });
  assert.equal(fanout(store), 1);
  assert.equal(await env.pump(), 'submitted');
  assert.match(env.sent.at(-1)!.text, /Düzeltildi/u);
});

test('status stays reachable without exposing an unprojected first theme to subscribers', async (t) => {
  const { store, db, app } = await setup(t);
  const { alias, binding } = identity(store, 'a');
  db.run("UPDATE brand_visible SET appearance='{}',pending=1 WHERE page='a'");
  db.run("UPDATE pages SET settings=json_set(settings,'$.title','Unreleased'),dirty=1 WHERE id='a'");
  const info = pageInfo(store, 'a', binding);
  assert.equal(info.brand.title, 'UptimeFinch');
  assert.equal(info.labels, undefined);
  const url = origin + '/p/' + alias;
  assert.equal((await app.request(url + '/subscribe?binding=' + binding)).status, 503);
  const redirect = await app.request(url + '/status?lang=tr');
  assert.equal(redirect.status, 303);
  assert.equal(redirect.headers.get('location'), 'https://status.a.example.com/?lang=tr');
  db.run("UPDATE platforms SET until=0");
  assert.equal((await app.request(url + '/status')).status, 404);
});

test('a legacy update includes consent confirmed after allocation but before first visibility', async (t) => {
  const env = await setup(t);
  const { csrf, token } = await challenge(env);
  await publish(env, 'a', {}, false);
  assert.equal((await form(env, '/confirm', { csrf }, token)).status, 303);
  assert.ok(env.db.get('SELECT 1 FROM editorial_preference WHERE allocated=1'));
  assert.ok(publishOne(env.store, env.dir));
  assert.equal(fanout(env.store), 1);
  assert.equal(await env.pump(), 'submitted');
});
