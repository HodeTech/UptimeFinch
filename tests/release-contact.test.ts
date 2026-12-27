import test from 'node:test';
import assert from 'node:assert/strict';
import { release } from './support/release.ts';
import { deliver } from '../src/release/mail.ts';
import { day, minute } from '../src/release/core.ts';
const message = {
  subject: 'plans',
  plan: 'team',
  email: 'Ada@customer.test',
  message: 'Hello <b>team</b> & support',
  website: '',
};
test('contact receipt uses a fixed localized destination and never copies unrelated fields to the response', async (t) => {
  const { request } = release(t);
  for (const [lang, path] of [
    ['en', '/iletisim.html'],
    ['tr', '/contact.html'],
  ] as const) {
    const response = await request('site', '/contact?lang=' + lang + '&source=private-campaign', message);
    assert.equal(response.status, 201);
    const html = await response.text();
    assert.ok(html.includes('href="' + path + '"'));
    assert.doesNotMatch(html, /private-campaign|customer\.test|Hello/u);
    assert.match(html, /<code>[\w-]{24}<\/code>/u);
  }
});
test('contact is text only, bounded, encrypted and deduplicated with durable topic routing', async (t) => {
  const { request, store, advance } = release(t);
  const submit = (values = message, headers = {}) => request('site', '/contact', values, '', headers);
  assert.equal((await submit(message, { 'content-type': 'multipart/form-data' })).status, 415);
  assert.equal((await submit({ ...message, website: 'auto' })).status, 400);
  assert.equal((await submit({ ...message, subject: 'missing' })).status, 422);
  assert.equal((await submit()).status, 201);
  assert.equal((await submit()).status, 201);
  assert.equal((await submit()).status, 429);
  const { db } = store;
  const tickets = db.all<{ body: string }>('SELECT * FROM contacts');
  assert.equal(tickets.length, 1);
  assert.ok(!tickets[0]!.body.includes('Hello'));
  const calls: string[] = [];
  assert.equal(
    await deliver(store, async (id) => {
      calls.push(id);
      throw new Error('provider timeout');
    }),
    'queued'
  );
  advance(3 * minute);
  assert.equal(
    await deliver(store, async (id, body) => {
      calls.push(id);
      assert.deepEqual(JSON.parse(body).to, ['alice@one.test']);
      assert.doesNotMatch(body, /customer|Hello/);
      return 'accepted';
    }),
    'accepted'
  );
  assert.equal(calls[0], calls[1]);
  assert.equal(await deliver(store, async () => 'held'), 'idle');
});
test('inbox checks role and current ownership, closures and reopens are traceable', async (t) => {
  const { request, store, signIn, advance } = release(t);
  const alice = await signIn('admin', 'alice@one.test'),
    bo = await signIn('admin', 'bo@two.test');
  assert.equal((await request('site', '/contact', message)).status, 201);
  const id = store.db.get<{ id: string }>('SELECT id FROM contacts')!.id;
  const detail = '/inbox?id=' + id;
  assert.equal((await bo.get(detail)).status, 403);
  assert.equal((await bo.post('/inbox', { id, action: 'claim', version: '1' })).status, 403);
  assert.match(await (await alice.get(detail)).text(), /&lt;b&gt;team/);
  const act = (action: string, version: string) => alice.post('/inbox', { id, action, version });
  assert.equal((await act('closed', '1')).status, 403);
  assert.equal((await act('claim', '1')).status, 303);
  assert.match(await (await alice.get('/inbox')).text(), /Alice · In progress/u);
  assert.equal((await act('closed', '1')).status, 409);
  assert.equal((await act('waiting', '2')).status, 303);
  assert.equal((await act('closed', '3')).status, 303);
  assert.match(await (await alice.get('/inbox?closed=1&lang=tr')).text(), /Alice · Kapandı/u);
  assert.equal((await act('working', '4')).status, 303);
  assert.equal((await act('closed', '5')).status, 303);
  assert.equal(await deliver(store, async () => 'accepted'), 'canceled');
  advance(91 * day);
  store.cleanup();
  assert.equal(store.db.get('SELECT 1 FROM contacts'), undefined);
});
test('customer verification, origin, scope, logout and staff directory changes', async (t) => {
  const { request, store, signIn, staff } = release(t);
  const user = await signIn('management', 'customer@one.test');
  assert.equal((await user.get('/help?lang=tr&q=DNS')).status, 200);
  assert.equal((await request('admin', '/inbox', undefined, user.token)).status, 401);
  assert.equal(
    (await request('management', '/logout', { csrf: user.csrf }, user.token, { origin: 'https://example.org' })).status,
    403
  );
  assert.equal((await user.post('/logout', {})).status, 303);
  assert.equal((await user.get('/help')).status, 401);
  const admin = await signIn('admin', 'alice@one.test');
  staff.shift();
  assert.equal((await admin.get('/inbox')).status, 403);
  assert.equal((await request('admin', '/access', { email: 'missing@one.test' })).status, 200);
  assert.equal(store.db.get("SELECT 1 FROM letters WHERE state='queued'"), undefined);
});

test('eligible ownership, duty rotation and a fresh ticket after closure', async (t) => {
  const { request, store, signIn, staff } = release(t);
  const a = await signIn('admin', 'alice@one.test'),
    b = await signIn('admin', 'bo@two.test');
  await request('site', '/contact', message);
  const id = store.db.get<{ id: string }>('SELECT id FROM contacts')!.id;
  const act = (action: string, version: string, actor = a) => actor.post('/inbox', { id, action, version });
  assert.equal((await act('claim', '1')).status, 303);
  staff[1]!.roles.push('sales');
  assert.equal((await act('claim', '2', b)).status, 403);
  assert.equal((await act('waiting', '2')).status, 303);
  assert.match(await (await a.get('/inbox?id=' + id)).text(), /Resume/u);
  staff[0]!.roles = ['review'];
  assert.match(await (await b.get('/inbox')).text(), /Unassigned · Waiting/u);
  assert.equal(await deliver(store, async () => 'held'), 'canceled');
  assert.equal(
    await deliver(store, async (_, body) => {
      assert.deepEqual(JSON.parse(body).to, ['bo@two.test']);
      return 'accepted';
    }),
    'accepted'
  );
  assert.equal((await act('claim', '3', b)).status, 303);
  assert.equal((await act('closed', '4', b)).status, 303);
  assert.equal((await request('site', '/contact', message)).status, 201);
  assert.equal(store.db.all('SELECT id FROM contacts').length, 2);
  assert.equal((await act('working', '5', b)).status, 409);
});
test('returning customer uses existing factor and a new sign-in replaces the earlier session', async (t) => {
  const { signIn, advance } = release(t);
  const first = await signIn('management', 'customer@one.test');
  advance(minute);
  const next = await signIn('management', 'customer@one.test', '', first.key, 'launch');
  assert.match(await (await next.get('/signin?plan=launch')).text(), /name="intent" value="launch"/u);
  assert.equal((await first.get('/')).status, 401);
  assert.equal((await next.get('/')).status, 200);
  assert.equal(first.principal, next.principal);
});
test('mail adapter distinguishes provider acceptance, uncertain delivery and rejection', async (t) => {
  const { resend } = await import('../src/release/mail.ts');
  const send = resend('placeholder');
  for (const [status, receipt, state] of [
    [200, { id: 'receipt' }, 'accepted'],
    [200, { id: 1 }, 'retry'],
    [429, {}, 'retry'],
    [503, {}, 'retry'],
    [403, {}, 'held'],
  ] as const) {
    const fake = t.mock.method(globalThis, 'fetch', async (_url: unknown, opts: RequestInit) => {
      assert.equal(new Headers(opts.headers).get('Idempotency-Key'), 'uf-same');
      return Response.json(receipt, { status });
    });
    assert.equal(await send('same', '{}'), state);
    fake.mock.restore();
  }
});
test('ambiguous and damaged deliveries stay held even after a duty change', async (t) => {
  const { store, staff, request, advance } = release(t);
  staff[1]!.roles.push('sales');
  await request('site', '/contact', message);
  assert.equal(await deliver(store, async () => 'held'), 'held');
  const pending = store.db.get<{ recipient: string }>("select recipient from letters where state='queued'")!;
  staff.find((s) => store.hash('recipient', s.email) === pending.recipient)!.roles = ['review'];
  assert.equal(await deliver(store, async () => 'accepted'), 'canceled');
  assert.equal(await deliver(store, async () => 'accepted'), 'idle');
  store.enqueue('contact', 'alice@one.test', 'unknown', 'a', 'b');
  store.db.run("UPDATE letters SET payload='broken' WHERE state='queued'");
  assert.equal(await deliver(store, async () => 'accepted'), 'held');
  await request('site', '/contact', { ...message, message: 'another question' });
  assert.equal(
    await deliver(store, async () => {
      advance(2 * minute);
      return 'accepted';
    }),
    'stale'
  );
});
test('plan intent on sign-in alone cannot enroll a new account', async (t) => {
  const { request, store } = release(t);
  assert.equal((await request('management', '/access', { email: 'new@one.test', intent: 'team' })).status, 200);
  assert.equal(await deliver(store, async () => 'held'), 'idle');
});

test('validation and throttling keep an editable email and route the language link to the correct first step', async (t) => {
  const { request } = release(t);
  for (const offer of [true, false]) {
    const draft = await request('management', '/access', {
      email: 'invalid',
      plan: offer ? 'scale' : '',
      intent: offer ? '' : 'scale',
    });
    assert.equal(draft.status, 422);
    const html = await draft.text();
    assert.match(html, /name="email" value="invalid"[^>]*aria-invalid="true"/u);
    assert.ok(html.includes('href="/' + (offer ? 'signup' : 'signin') + '?lang=tr&amp;plan=scale"'));
    assert.doesNotMatch(html, /href="\/verify/u);
  }
  for (let i = 0; i < 13; i++) await request('management', '/access', { email: 'invalid' });
  const limited = await request('management', '/access', { plan: 'launch', email: 'synthetic@example.invalid' });
  assert.equal(limited.status, 429);
  const html = await limited.text();
  assert.match(html, /name="email" value="synthetic@example.invalid"/u);
  assert.match(html, /name="plan" value="launch"/u);
  assert.doesNotMatch(html, /aria-invalid/u);
  for (const field of ['email', 'message', 'subject'] as const) {
    const invalid = await request('site', '/contact', { ...message, [field]: 'bad' });
    assert.equal(invalid.status, 422);
    const result = await invalid.text();
    assert.match(result, new RegExp('name="' + field + '"[^>]*aria-invalid="true"'));
    assert.equal(result.match(/aria-invalid/gu)?.length, 1);
  }
});

test('stale contact offers return a localized, editable draft without creating a ticket or notifying staff', async (t) => {
  for (const lang of ['en', 'tr']) {
    const { request, store } = release(t);
    const submit = (subject: string, plan: string) => request('site', '/contact?lang=' + lang, { ...message, subject, plan });
    store.rehearsalHolds = ['team'];
    const response = await submit('plans', 'team');
    assert.equal(response.status, 409);
    const html = await response.text();
    assert.match(html, lang === 'en' ? /paused/ : /duraklatıldı/);
    assert.match(html, /Hello &lt;b&gt;team&lt;\/b&gt; &amp; support/);
    assert.match(html, /Ada@customer.test/);
    assert.doesNotMatch(html, /value="team"/);
    store.rehearsalHolds = ['launch', 'team', 'scale'];
    for (const [subject, plan] of [['pilot', ''], ['plans', 'custom']] as const) {
      const paused = await submit(subject, plan);
      assert.equal(paused.status, 409);
      assert.doesNotMatch(await paused.text(), /value="(?:pilot|custom|team|launch|scale)"/);
    }
    assert.equal(store.db.get('SELECT 1 FROM contacts'), undefined);
    assert.equal(store.db.get('SELECT 1 FROM letters'), undefined);
    assert.equal((await submit('general', '')).status, 201);
    store.rehearsalHolds = ['team'];
    assert.equal((await submit('pilot', 'launch')).status, 201);
  }
});

test('the staff inbox distinguishes scheduled mail, review and intentional stops from failed delivery', async (t) => {
  const { request, store, signIn } = release(t);
  const staff = await signIn('admin', 'alice@one.test');
  await request('site', '/contact', message);
  const { db } = store;
  const id = db.get<{ id: string }>('SELECT id FROM contacts')!.id;
  db.run("INSERT INTO hc_feed(scope) VALUES('local')");
  db.run(`INSERT INTO hc_outbox(id,scope,purpose,business,recipient,series,created,expires,due,related)
    VALUES('ticket','local','support-inquiry','ticket','recipient','series',1,2,1,?)`, [store.hash('hc-inquiry', id)]);
  for (const [state, reason, label] of [
    ['scheduled', null, 'Scheduled'], ['review', 'restore', 'Needs review'],
    ['stopped', 'prior_api', 'Stopped'], ['stopped', 'restore', 'Stopped'],
    ['stopped', 'provider', 'Delivery failed'], ['stopped', 'review_closed', 'Stopped'],
    ['queued', 'reconcile_missing', 'Needs review'], ['submitted', 'reconcile_conflict', 'Needs review'],
    ['pending', 'classification', 'On hold'],
  ] as const) {
    db.run("UPDATE hc_outbox SET state=?,reason=? WHERE id='ticket'", [state, reason]);
    const html = await (await staff.get('/inbox?id=' + id)).text();
    assert.ok(html.includes(label), label);
    if (label !== 'Delivery failed') assert.doesNotMatch(html, /Delivery failed/);
  }
});

test('the inbox distinguishes delivery evidence, cancellation and unknown outcomes in both languages', async (t) => {
  const { request, store, signIn } = release(t);
  const staff = await signIn('admin', 'alice@one.test');
  await request('site', '/contact', message);
  const { db } = store;
  const id = db.get<{ id: string }>('SELECT id FROM contacts')!.id;
  db.run("INSERT INTO hc_feed(scope) VALUES('local')");
  db.run(`INSERT INTO hc_outbox(id,scope,purpose,business,recipient,series,created,expires,due,related,api)
    VALUES('ticket','local','operations','ticket','recipient','series',1,2,1,?,2)`, [store.hash('hc-inquiry', id)]);
  db.run("INSERT INTO hc_proof(job,scope,generation) VALUES('ticket','local',1)");
  async function labels(en: string, tr: string) {
    for (const [lang, label] of [['en', en], ['tr', tr]] as const) {
      const html = await (await staff.get('/inbox?id=' + id + '&lang=' + lang)).text();
      assert.ok(html.includes(label + ' 1'), label);
    }
  }
  db.run('UPDATE hc_outbox SET uncertain=1');
  await labels('Outcome unknown', 'Sonuç belirsiz');
  db.run("UPDATE hc_outbox SET uncertain=0,state='queued',admitted=1");
  await labels('Accepted by HodeConnect', 'HodeConnect kabul etti');
  db.run('UPDATE hc_outbox SET cancel=1');
  await labels('Cancellation requested', 'İptal istendi');
  db.run("UPDATE hc_outbox SET reason='reconcile_missing'");
  await labels('Needs review', 'İnceleme gerekiyor');
  db.run("UPDATE hc_outbox SET reason=NULL,state='cancelled'");
  await labels('Cancelled', 'İptal');
  db.run("UPDATE hc_outbox SET state='submitted',cancel=0");
  db.run('UPDATE hc_proof SET providerAcceptedAt=2');
  await labels('Accepted by provider', 'Sağlayıcı kabul etti');
  db.run('UPDATE hc_proof SET deliveredAt=3');
  await labels('Delivered to mail server', 'Posta sunucusuna iletildi');
});
