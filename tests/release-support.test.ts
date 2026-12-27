import { edition } from '../src/release/hodeconnect/content.ts';
import { operationsMail } from './support/hodeconnect.ts';
import { eligible as mailEligible } from '../src/release/hodeconnect/intent.ts';
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { compareIdentifiers } from '../src/domain/identifiers.ts';
import { randomToken } from '../src/lib/crypto.ts';
import { day, minute } from '../src/release/core.ts';
import { target, type Ticket } from '../src/release/support/model.ts';
import { cleanupSupport, validateSupport } from '../src/release/support/schema.ts';
import { release } from './support/release.ts';

const domain = 'example.org',
  hour = 60 * minute;
const inquiry = {
  subject: 'general',
  plan: 'team',
  email: 'owner@one.test',
  website: '',
  message: 'Anonymous inquiry text only',
};
const opening = {
  scope: domain + '/',
  subject: 'Example · service',
  message: 'First shared message',
  locale: 'tr',
  priority: 'normal',
  category: 'service',
};
type Fields = Record<string, string>;
async function setup(t: TestContext) {
  const env = release(t, true);
  const { store, staff, signIn } = env;
  const { db, now } = store;
  staff[0]!.roles.push('support', 'finance');
  staff[0]!.financeDomains = [domain];
  for (const s of staff) s.supportDomains = [domain];
  const customer = await signIn('management', inquiry.email);
  const other = await signIn('management', 'other@one.test');
  const first = await signIn('admin', staff[1]!.email);
  const second = await signIn('admin', staff[0]!.email);
  for (const [name, id] of [
    [domain, customer.principal],
    ['second.example.org', other.principal],
  ] as const) {
    db.run('INSERT INTO trial_history VALUES(?,?,?)', ['trial-' + name, name, now]);
    db.run('INSERT INTO platforms VALUES(?,?,?,?,?)', [name, id, 'team', now + 15 * day, now + 15 * day]);
  }
  const send = (user: typeof first, action: string, fields: Fields = {}) =>
    user.post('/support', { operation: randomToken(18), action, ...fields });
  async function open(fields: Fields = {}) {
    const res = await send(customer, 'open', { ...opening, ...fields });
    assert.equal(res.status, 303);
    return new URL(res.headers.get('location')!, 'https://example.test').searchParams.get('id')!;
  }
  const row = (id: string) => db.get<Ticket>('SELECT * FROM support_case WHERE id=?', [id])!;
  return { ...env, db, customer, other, first, second, send, open, row };
}
function value(html: string, key: string) {
  const match = html.match(new RegExp('name="' + key + '" value="([^"]+)"', 'u'));
  assert.ok(match, key);
  return match[1]!;
}
test('Only the original inquiry receipt and matching verified author can explicitly link a case once', async (t) => {
  const { store, db, customer, other, request, open, send } = await setup(t);
  assert.equal(
    (
      await request(
        'management',
        '/support',
        { ...opening, operation: randomToken(18), action: 'open' },
        customer.token
      )
    ).status,
    403
  );
  assert.equal(db.get('SELECT 1 FROM support_case'), undefined);
  const receipt = await request('site', '/contact', inquiry);
  assert.equal(receipt.status, 201);
  const [contact, proof] = [...(await receipt.text()).matchAll(/<code>([\w-]+)<\/code>/gu)].map((m) => m[1]!) as [
    string,
    string,
  ];
  assert.equal(proof.length, 32);
  const duplicate = await (await request('site', '/contact', inquiry)).text();
  assert.ok(duplicate.includes(contact) && !duplicate.includes(proof));
  assert.equal(duplicate.match(/<code>/gu)?.length, 1);
  const fields = { ...opening, contact, proof };
  assert.equal((await send(other, 'open', { ...fields, scope: 'second.example.org/' })).status, 403);
  assert.equal((await send(customer, 'open', { ...fields, proof: '' })).status, 403);
  const id = await open({ contact, proof });
  assert.equal((await send(customer, 'open', fields)).status, 403);
  const content = await (await customer.get('/support?id=' + id)).text();
  assert.ok(content.includes(contact) && !content.includes(inquiry.message) && !content.includes(proof));
  assert.equal((await other.get('/support?id=' + id)).status, 403);
  assert.equal(db.get<{ ticket: string }>('SELECT ticket FROM support_link WHERE contact=?', [contact])!.ticket, id);
  validateSupport(db.raw, store.config.secret);
});
test('Support starts with the form, then lists the author’s subjects and actionable filters without exposing them to staff', async (t) => {
  const { customer, first, open } = await setup(t);
  const start = await (await customer.get('/support?lang=tr')).text();
  assert.match(start, /id="new-case"/u);
  assert.doesNotMatch(start, /class="case-filters"/u);
  const id = await open({ subject: 'Service <issue>' });
  const queue = await (
    await customer.get('/support?domain=%20EXAMPLE.ORG&reference=' + id.slice(0, 10) + '%20&lang=tr')
  ).text();
  assert.match(queue, /Service &lt;issue&gt;/u);
  assert.match(queue, /Filtreleri temizle/u);
  assert.match(queue, /href="#new-case"/u);
  assert.ok(queue.includes('/support?id=' + id));
  assert.match(queue, /Türkçe · 1 mesaj/u);
  const staff = await (await first.get('/support')).text();
  assert.ok(staff.includes(id) && !staff.includes('issue') && !staff.includes(opening.message));
  assert.doesNotMatch(staff, /#new-case/u);
});
test('Only a current customer-visible reply notifies the case owner through HodeConnect', async (t) => {
  const { store, first, customer, open, send } = await setup(t);
  const mail = operationsMail(store);
  const id = await open();
  assert.equal((await send(first, 'claim', { id, version: '1', purpose: 'service' })).status, 303);
  const audience = value(await (await first.get('/support?id=' + id)).text(), 'audience');
  const message = 'Customer-visible reply stays inside the portal';
  assert.equal((await send(first, 'reply', { id, version: '2', audience, message })).status, 303);
  assert.equal((await send(first, 'note', { id, version: '3', note: 'Internal note' })).status, 303);
  assert.deepEqual(mail().map((j) => j.edition), [edition('support-reply')]);
  const job = mail()[0]!;
  assert.ok(mailEligible(store, job));
  assert.equal(job.locale, 'tr-TR');
  const body = store.open('hc-body/' + job.id, job.payload);
  assert.ok(!body.includes(message) && !body.includes(opening.subject));
  assert.equal((await send(customer, 'reply', { id, version: '2', message: 'Thank you' })).status, 303);
  assert.equal(mailEligible(store, job), false);
  assert.equal(mail().length, 1);
});
test('Assistance has separate visibility, stale handoffs fail and customer transcript grants redeem once', async (t) => {
  const { store, db, customer, first, second, open, send, row } = await setup(t);
  const id = await open(),
    path = '/support?id=' + id;
  const post = (user: typeof first, action: string, version: number, fields: Fields = {}) =>
    send(user, action, { id, version: String(version), ...fields });
  assert.equal((await first.get(path)).status, 403);
  assert.equal((await post(first, 'claim', 1, { purpose: 'access' })).status, 409);
  assert.equal((await post(first, 'claim', 1, { purpose: 'service' })).status, 303);
  const audience = value(await (await first.get(path)).text(), 'audience');
  assert.equal((await post(first, 'reply', 2, { audience, message: 'Visible response one' })).status, 303);
  const marker = 'Private operational explanation';
  const before = row(id);
  const note = { operation: randomToken(18), note: marker };
  assert.equal((await post(first, 'note', 3, note)).status, 303);
  assert.equal((await post(first, 'note', 3, note)).status, 303);
  assert.equal((await post(first, 'note', 3, { ...note, note: 'Changed' })).status, 409);
  assert.equal((await post(first, 'reply', 4, { ...note, message: 'Invalid field mix' })).status, 400);
  const after = row(id);
  assert.deepEqual({ ...before, version: 4 }, { ...after });
  assert.ok((await (await first.get(path)).text()).includes(marker));
  assert.equal((await second.get(path)).status, 403);
  assert.equal((await post(first, 'export', 4)).status, 403);
  const stale = value(await (await first.get(path)).text(), 'audience');
  assert.equal((await post(first, 'handoff', 4, { target: second.principal })).status, 303);
  assert.equal((await post(first, 'reply', 4, { audience: stale, message: 'Stale' })).status, 403);
  assert.equal((await first.get(path)).status, 403);
  const audience2 = value(await (await second.get(path)).text(), 'audience');
  assert.equal((await post(second, 'reply', 5, { audience: stale, message: 'Stale' })).status, 403);
  assert.equal((await post(second, 'reply', 5, { audience: audience2, message: 'Visible response two' })).status, 303);
  const html = await (await customer.get(path)).text();
  assert.ok(html.includes('Visible response one') && html.includes('Visible response two') && !html.includes(marker));
  assert.match(html, /Shared history · 3/u);
  const localized = await (await customer.get(path + '&lang=tr')).text();
  assert.match(localized, /Talep açıldı<\/small>/u);
  assert.match(localized, /Yanıt<\/small>/u);
  const conflict = await post(customer, 'reply', 1, { message: 'Unsaved <draft>' });
  assert.equal(conflict.status, 409);
  const form = await conflict.text();
  assert.match(form, /thread changed/u);
  assert.match(form, /Unsaved &lt;draft&gt;<\/textarea>/u);
  assert.ok(form.includes('Visible response two') && !form.includes(marker));
  assert.match(form, /Shared history · 3/u);
  assert.equal(row(id).version, 6);
  const search = await (await customer.get('/support?reference=' + id)).text();
  assert.match(search, /Messages 3/u);
  assert.ok(!search.includes(marker));
  const notices = db.all('SELECT * FROM support_notice WHERE ticket=?', [id]);
  assert.equal(notices.length, 2);
  assert.ok(!JSON.stringify([...notices, ...db.all('SELECT * FROM events WHERE entity=?', [id])]).includes(marker));
  assert.equal((await post(customer, 'export', 3)).status, 303);
  const grant = value(await (await customer.get(path)).text(), 'grant');
  const download = await post(customer, 'download', 3, { grant });
  assert.equal(download.status, 200);
  const body = await download.text();
  assert.ok(!body.includes(marker));
  assert.deepEqual(
    JSON.parse(body).messages.map((m: { ordinal: number }) => m.ordinal),
    [1, 2, 3]
  );
  assert.equal((await post(customer, 'download', 3, { grant })).status, 403);
  validateSupport(db.raw, store.config.secret);
});
test('Business targets skip weekends, preserve overdue replies and pause only while waiting on the customer', async (t) => {
  const friday = Date.UTC(2026, 11, 18, 16);
  assert.equal(target(friday, 'team-v1', 'normal'), Date.UTC(2026, 11, 21, 12));
  assert.equal(target(friday, 'scale-v1', 'urgent'), friday + hour);
  assert.equal(target(friday + hour, 'launch-v1', 'normal'), Date.UTC(2026, 11, 21, 17));
  const { store, customer, signIn, advance, first, send, row, open } = await setup(t);
  const id = await open();
  const due = row(id).due;
  advance(due - store.now + minute);
  const author = await signIn('management', inquiry.email, 'team', customer.key);
  const staff = await signIn('admin', store.config.staff[1]!.email);
  assert.equal((await first.get('/support')).status, 401);
  assert.equal((await send(author, 'reply', { id, version: '1', message: 'Delayed follow-up' })).status, 303);
  assert.equal(row(id).due, due);
  assert.ok((await (await staff.get('/support?state=overdue')).text()).includes(id));
  assert.equal((await send(staff, 'claim', { id, version: '2', purpose: 'service' })).status, 303);
  async function transition(action: string) {
    const audience = value(await (await staff.get('/support?id=' + id)).text(), 'audience');
    assert.equal(
      (await send(staff, action, { id, version: String(row(id).version), message: 'Action and reason', audience }))
        .status,
      303
    );
  }
  await transition('wait');
  assert.ok(!(await (await staff.get('/support?state=overdue')).text()).includes(id));
  advance(minute);
  assert.equal((await send(author, 'reply', { id, version: '3', message: 'Requested detail' })).status, 303);
  assert.ok(row(id).due > store.now);
  await transition('investigate');
  await transition('resolve');
  await transition('close');
  assert.equal(row(id).resolved! - row(id).opened, 13 * hour + 2 * minute);
  assert.equal((await send(author, 'reopen', { id, version: '7', message: 'Symptoms have returned' })).status, 303);
  assert.equal(row(id).resolved, null);
  validateSupport(store.db.raw, store.config.secret);
});
test('Assistance, export and admission checks expire independently of case retention', async (t) => {
  const { db, store, customer, first, open, send, advance, signIn } = await setup(t);
  const id = await open(),
    path = '/support?id=' + id;
  assert.equal((await send(first, 'claim', { id, version: '1', purpose: 'service' })).status, 303);
  const deadline = store.now + 5 * minute;
  advance(4 * minute);
  assert.equal((await send(customer, 'export', { id, version: '1' })).status, 303);
  const detail = await (await customer.get(path)).text();
  const grant = value(detail, 'grant');
  assert.equal(
    db.get<{ expires: number }>('SELECT expires FROM support_export WHERE id=?', [grant])!.expires,
    deadline
  );
  assert.ok(detail.includes(new Date(deadline).toISOString()));
  advance(minute);
  assert.ok(!(await (await customer.get(path)).text()).includes(grant));
  assert.equal((await send(customer, 'download', { id, version: '1', grant })).status, 401);
  advance(25 * minute);
  const again = await signIn('admin', store.config.staff[1]!.email);
  assert.equal((await again.get(path)).status, 403);
  cleanupSupport(store);
  assert.equal(db.get('SELECT 1 FROM support_export'), undefined);
  assert.equal(db.get('SELECT 1 FROM support_assignment WHERE ended IS NULL'), undefined);
  assert.equal((await send(again, 'claim', { id, version: '2', purpose: 'service' })).status, 303);
  db.run('UPDATE platform_term SET retired=? WHERE domain=?', [store.now, domain]);
  assert.equal((await again.get(path)).status, 403);
  advance(90 * day);
  cleanupSupport(store);
  assert.equal(db.get('SELECT 1 FROM support_case'), undefined);
});
test('Financial and privacy scopes require separate duties, revocation also cancels a pending download', async (t) => {
  const { db, store, first, second, customer, other, open, send } = await setup(t);
  assert.equal((await send(customer, 'open', { ...opening, category: 'billing' })).status, 403);
  const id = await open();
  assert.equal((await first.get('/support?id=' + id)).status, 403);
  db.run("UPDATE support_case SET category='billing' WHERE id=?", [id]);
  const path = '/support?id=' + id;
  assert.ok(!(await (await first.get('/support')).text()).includes(id));
  assert.equal((await send(first, 'claim', { id, version: '1', purpose: 'billing' })).status, 403);
  assert.equal((await send(second, 'claim', { id, version: '1', purpose: 'billing' })).status, 303);
  assert.equal((await second.get(path)).status, 200);
  assert.equal((await customer.get(path)).status, 403);
  db.run(
    `INSERT INTO team_request VALUES('approved',?,'',0,?,'session',?,'subject','invite','["billing"]',NULL,
   1,1,?,0,'accepted',?)`,
    [domain, other.principal, customer.principal, store.now + minute, store.now]
  );
  db.run("INSERT INTO team_grant VALUES(?,'',?,'billing',1,'approved')", [domain, customer.principal]);
  assert.equal((await customer.get(path)).status, 200);
  assert.equal((await send(customer, 'export', { id, version: '1' })).status, 303);
  db.run('DELETE FROM team_grant WHERE principal=?', [customer.principal]);
  assert.equal(db.get('SELECT 1 FROM support_export'), undefined);
  assert.equal((await customer.get(path)).status, 403);
  db.run("UPDATE support_case SET category='privacy' WHERE id=?", [id]);
  assert.equal((await second.get(path)).status, 403);
});
test('The support form pairs each topic with an eligible scope and preserves drafts after a role change', async (t) => {
  const { db, store, customer, other, send } = await setup(t);
  const second = 'second.example.org';
  db.run(
    `INSERT INTO team_request VALUES('approved',?,'',0,?,'session',?,'subject','invite','["billing","support"]',NULL,
   1,1,?,0,'accepted',?)`,
    [second, other.principal, customer.principal, store.now + minute, store.now]
  );
  for (const role of ['billing', 'support'])
    db.run("INSERT INTO team_grant VALUES(?,'',?,?,1,'approved')", [second, customer.principal, role]);
  const form = await (await customer.get('/support')).text();
  const topic = 'billing/' + second + '/';
  assert.ok(form.includes('value="' + topic + '"'));
  assert.ok(form.includes('value="service/' + domain + '/"'));
  assert.ok(!form.includes('value="billing/' + domain + '/"'));
  assert.ok(!form.includes('value="privacy/'));
  const fields = { topic, message: opening.message, subject: opening.subject, locale: 'en', priority: 'normal' };
  assert.equal((await send(customer, 'open', fields)).status, 303);
  assert.equal((await send(customer, 'open', { ...opening, topic })).status, 400);
  assert.ok(db.get("SELECT 1 FROM support_case WHERE domain=? AND category='billing'", [second]));
  db.run("DELETE FROM team_grant WHERE domain=? AND role='support'", [second]);
  const billingOnly = await (await customer.get('/support')).text();
  assert.ok(billingOnly.includes('value="' + topic + '"'));
  for (const category of ['service', 'access', 'closure']) {
    const denied = category + '/' + second + '/';
    assert.ok(!billingOnly.includes('value="' + denied + '"'));
    assert.equal((await send(customer, 'open', { ...fields, topic: denied })).status, 403);
  }
  db.run("DELETE FROM team_grant WHERE domain=? AND role='billing'", [second]);
  const response = await customer.post('/support?lang=tr', {
    ...fields,
    operation: randomToken(18),
    action: 'open',
    contact: 'old-contact-reference',
    proof: 'old-secret-code',
  });
  assert.equal(response.status, 403);
  const html = await response.text();
  assert.match(html, /Geçerli bir konu seçin/u);
  assert.ok(html.includes(opening.subject) && html.includes(opening.message));
  assert.ok(!html.includes(topic) && !html.includes('old-contact-reference') && !html.includes('old-secret-code'));
  assert.equal(db.all('SELECT 1 FROM support_case').length, 1);
});
test('Queue pages stay bounded across tied deadlines, filters and tenant boundaries', async (t) => {
  const { db, store, customer, other, first, second } = await setup(t);
  const ids = Array.from({ length: 2500 }, () => randomToken(18)).sort(compareIdentifiers);
  db.transaction(() => {
    const insert = db.raw
      .prepare(`INSERT INTO support_case(id,domain,customer,category,locale,subject,priority,calendar,
   state,version,publicVersion,opened,updated,due) VALUES(?,?,?,'service','en',?,'normal','team-v1','open',1,1,?,?,?)`);
    const append = db.raw.prepare("INSERT INTO support_message VALUES(?,1,?,'open',?,?)");
    for (const id of ids) {
      insert.run(
        id,
        domain,
        customer.principal,
        store.seal('support/subject/' + id, 'Service'),
        store.now - day,
        store.now - day,
        store.now - minute
      );
      append.run(id, customer.principal, store.seal('support/message/' + id + '/1', 'Message'), store.now - day);
    }
  });
  const path = '/support?state=overdue&domain=' + domain;
  const times: number[] = [];
  for (let i = 0; i < 20; i++) {
    const start = performance.now();
    const html = await (await first.get(path)).text();
    times.push(performance.now() - start);
    assert.ok(html.includes(ids[0]!) && html.includes(ids[24]!) && !html.includes(ids[25]!));
    assert.equal(html.match(/name="id"/gu)?.length, 25);
    assert.ok(Buffer.byteLength(html) < 64000);
  }
  const next = await (await first.get(path + '&after=' + (store.now - minute) + '.' + ids[24])).text();
  assert.ok(next.includes(ids[25]!) && !next.includes('name="id" value="' + ids[24] + '"'));
  assert.ok(!(await (await other.get(path)).text()).includes(ids[0]!));
  assert.ok((await (await customer.get(path + '&reference=' + ids.at(-1))).text()).includes(ids.at(-1)!));
  // Revoked agents occupy the entire first page in the unfiltered ordering.
  db.transaction(() => {
    for (const [index, id] of ids.slice(0, 55).entries()) {
      db.run("UPDATE support_case SET state='assigned' WHERE id=?", [id]);
      db.run(
        `INSERT INTO support_assignment(ticket,agent,purpose,generation,started,expires)
        SELECT ?,principal,'service',generation,?,? FROM account_state WHERE principal=?`,
        [id, store.now, store.now + 30 * minute, index < 28 ? first.principal : second.principal]
      );
    }
  });
  store.config.staff[1]!.supportDomains = [];
  for (const user of [second, customer]) {
    const page = async (state: string, after = '') =>
      (await user.get('/support?state=' + state + (after && '&after=' + (store.now - minute) + '.' + after))).text();
    const open = await page('open');
    assert.ok(open.includes(ids[0]!) && open.includes(ids[24]!) && !open.includes(ids[25]!));
    const more = await page('open', ids[24]);
    assert.ok(more.includes(ids[25]!) && !more.includes(ids[28]!) && more.includes(ids[55]!));
    const assigned = await page('assigned');
    assert.ok(!assigned.includes(ids[0]!) && assigned.includes(ids[28]!) && assigned.includes(ids[52]!));
    const rest = await page('assigned', ids[52]);
    assert.ok(rest.includes(ids[53]!) && rest.includes(ids[54]!) && !rest.includes(ids[55]!));
  }
  db.run('UPDATE support_assignment SET started=?,expires=? WHERE agent=?', [
    store.now - 30 * minute,
    store.now,
    second.principal,
  ]);
  const filter = '&reference=' + ids[28];
  assert.ok((await (await second.get('/support?state=open' + filter)).text()).includes('Take this case'));
  assert.ok(!(await (await second.get('/support?state=assigned' + filter)).text()).includes('Assigned to'));
  t.diagnostic(
    '2,500 synthetic overdue cases · 25 rows · 20 list requests · p95 ' +
      times.sort((a, b) => a - b)[18]!.toFixed(2) +
      ' ms'
  );
});
test('Bilingual guide distinguishes applicants, platform owners and private page eligibility', async (t) => {
  const { db, signIn, customer } = await setup(t);
  const applicant = await signIn('management', 'customer@one.test');
  const read = async (user: typeof customer, q: string) => (await user.get('/help?' + q)).text();
  const before = await read(applicant, 'lang=en&topic=apply');
  assert.match(before, /contact\.html\?topic=general/u);
  assert.match(before, /href="\/applications\?lang=en">View applications/u);
  const guide = await read(customer, 'lang=tr&topic=people');
  assert.match(guide, /href="\/support\?lang=tr">Destek taleplerini aç/u);
  assert.doesNotMatch(guide, /iletisim\.html\?topic=general/u);
  assert.ok(
    before.includes('Apply and correct a draft') &&
      !before.includes('Plan and deadlines') &&
      !before.includes('Before closure')
  );
  assert.match(await read(customer, 'lang=tr&topic=support'), /Destek talebini izleme/u);
  assert.match(await read(customer, 'lang=en&topic=people'), /Staff your team/u);
  assert.doesNotMatch(await read(customer, 'lang=en&topic=restricted'), /Select your Scale platform/u);
  db.run("UPDATE platforms SET plan='scale' WHERE domain=?", [domain]);
  assert.match(await read(customer, 'lang=en&topic=restricted'), /Select your Scale platform/u);
});
test('Staff authority changes block old sessions, and escalation cannot enter the customer queue', async (t) => {
  const { store, first, second, customer, open, send, db } = await setup(t);
  const id = await open();
  assert.equal((await send(first, 'claim', { id, version: '1', purpose: 'service' })).status, 303);
  assert.equal((await send(first, 'escalate', { id, version: '2', note: 'Review internal handoff' })).status, 303);
  assert.ok((await (await second.get('/support?state=escalated')).text()).includes(id));
  assert.equal((await customer.get('/support?state=escalated')).status, 422);
  store.config.staff[1]!.supportDomains = [];
  assert.equal((await first.get('/support?id=' + id)).status, 401);
  assert.ok((await (await second.get('/support')).text()).includes('Take this case'));
  assert.equal((await send(second, 'claim', { id, version: '3', purpose: 'service' })).status, 303);
  assert.ok(db.get('SELECT 1 FROM support_assignment WHERE agent=? AND ended IS NOT NULL', [first.principal]));
  assert.equal((await send(second, 'release', { id, version: '4' })).status, 303);
  assert.equal((await second.get('/support?id=' + id)).status, 403);
  validateSupport(db.raw, store.config.secret);
});
test('Private entries never change public pagination or the scope of a pending transcript', async (t) => {
  const { store, first, customer, open, send, db, row } = await setup(t);
  const id = await open(),
    path = '/support?id=' + id;
  assert.equal((await send(first, 'claim', { id, version: '1', purpose: 'service' })).status, 303);
  for (let i = 2; i <= 26; i++) {
    if (i === 25) {
      assert.equal(
        (await send(first, 'note', { id, version: String(row(id).version), note: 'Never show note' })).status,
        303
      );
    }
    assert.equal(
      (await send(customer, 'reply', { id, version: String(i - 1), message: 'Shared ' + i + ' end' })).status,
      303
    );
  }
  const one = await (await customer.get(path)).text(),
    two = await (await customer.get(path + '&after=25')).text();
  assert.ok(one.includes('Shared 25 end') && !one.includes('Shared 26 end'));
  assert.ok(two.includes('Shared 26 end') && !two.includes('Shared 25 end'));
  assert.ok(!(one + two).includes('Never show note'));
  assert.match(one, /after=25[^"]*#messages">Latest messages/u);
  assert.match(two, /#messages">Previous messages/u);
  for (const reader of [customer, first]) {
    const inbox = await (await reader.get('/support')).text();
    assert.ok(inbox.includes(path + '&amp;after=25'));
  }
  const stale = await send(customer, 'reply', { id, version: '25', message: 'Please check again' });
  assert.equal(stale.status, 409);
  const form = await stale.text();
  assert.ok(form.includes('Shared 26 end') && !form.includes('Never show note'));
  assert.equal(value(form, 'version'), '26');
  assert.equal((await send(customer, 'export', { id, version: '26' })).status, 303);
  const grant = value(await (await customer.get(path)).text(), 'grant');
  assert.equal((await send(customer, 'reply', { id, version: '26', message: 'New text after grant' })).status, 303);
  assert.equal((await send(customer, 'download', { id, version: '27', grant })).status, 403);
  validateSupport(db.raw, store.config.secret);
  db.run("UPDATE support_message SET body='changed' WHERE ticket=? AND ordinal=25", [id]);
  assert.throws(() => validateSupport(db.raw, store.config.secret));
});
test('Long transcripts retain every public message in separately redeemable files', async (t) => {
  const { store, first, customer, open, send, db, row } = await setup(t);
  const id = await open(),
    path = '/support?id=' + id;
  assert.equal((await send(first, 'claim', { id, version: '1', purpose: 'service' })).status, 303);
  db.transaction(() => {
    for (let ordinal = 2; ordinal <= 500; ordinal++) {
      const text = store.seal('support/message/' + id + '/' + ordinal, 'Shared ' + ordinal);
      db.run("INSERT INTO support_message VALUES(?,?,?,'reply',?,?)", [
        id,
        ordinal,
        customer.principal,
        text,
        store.now,
      ]);
    }
    db.run('UPDATE support_case SET publicVersion=500,version=501 WHERE id=?', [id]);
  });
  const single = await (await customer.get(path)).text();
  assert.doesNotMatch(single, /Next file/u);
  assert.match(single, /after=25[^"]*#messages">Next messages/u);
  assert.match(single, /after=475[^"]*#messages">Latest messages/u);
  assert.equal((await send(first, 'note', { id, version: '501', note: 'Internal detail' })).status, 303);
  assert.equal((await send(customer, 'reply', { id, version: '500', message: 'Last public reply' })).status, 303);
  const version = String(row(id).publicVersion);
  assert.equal(version, '501');
  const operation = randomToken(18);
  const requested = await send(customer, 'export', { id, version, operation });
  assert.equal(requested.status, 303);
  const firstFile = await (await customer.get(path)).text();
  assert.match(firstFile, /1–500.*501/u);
  assert.match(firstFile, /exportAfter=500.*Next file/u);
  const grant = value(firstFile, 'grant');
  assert.equal((await send(customer, 'export', { id, version, operation, exportAfter: '500' })).status, 409);
  for (const exportAfter of ['-500', '499', '1000'])
    assert.equal((await send(customer, 'export', { id, version, exportAfter })).status, 422);
  const second = await send(customer, 'export', { id, version, exportAfter: '500' });
  assert.equal(second.status, 303);
  const next = second.headers.get('location')!;
  assert.ok(next.includes('exportAfter=500'));
  const lastFile = await (await customer.get(next)).text();
  assert.match(lastFile, /501–501.*501/u);
  assert.match(lastFile, /Last public reply/u);
  assert.doesNotMatch(lastFile, /Shared 2</u);
  assert.doesNotMatch(lastFile, /Next file/u);
  const lastGrant = value(lastFile, 'grant');
  assert.notEqual(lastGrant, grant);
  const download = (token: string, exportAfter: string) =>
    send(customer, 'download', { id, version, grant: token, exportAfter });
  assert.equal((await download(grant, '500')).status, 403);
  const ordinals: number[] = [];
  for (const [token, after, last] of [
    [grant, 0, 500],
    [lastGrant, 500, 501],
  ] as const) {
    const response = await download(token, String(after));
    assert.equal(response.status, 200);
    assert.ok(response.headers.get('content-disposition')!.includes('-' + (after + 1) + '-' + last + '.json'));
    const content = await response.text();
    assert.doesNotMatch(content, /Internal detail/u);
    const file = JSON.parse(content);
    assert.deepEqual(file.range, { after, next: last === 500 ? 500 : null, total: 501 });
    ordinals.push(...file.messages.map((m: { ordinal: number }) => m.ordinal));
    assert.equal((await download(token, String(after))).status, 403);
  }
  assert.deepEqual(
    ordinals,
    Array.from({ length: 501 }, (_, i) => i + 1)
  );
  validateSupport(db.raw, store.config.secret);
});
test('Support closure and transcript stay available after commercial expiry but not retirement', async (t) => {
  const { store, customer, advance, signIn, send, db } = await setup(t);
  advance(15 * day);
  const author = await signIn('management', inquiry.email, 'team', customer.key);
  const result = await send(author, 'open', { ...opening, category: 'closure' });
  assert.equal(result.status, 303);
  const id = new URL(result.headers.get('location')!, 'https://example.test').searchParams.get('id')!;
  assert.equal((await send(author, 'export', { id, version: '1' })).status, 303);
  db.run('UPDATE platform_term SET retired=? WHERE domain=?', [store.now, domain]);
  assert.equal(db.get('SELECT 1 FROM support_export'), undefined);
  assert.equal((await author.get('/support?id=' + id)).status, 403);
});

test('billing cases need both support and finance scope before filtering and readback', async (t) => {
  const { open, db, staff, signIn, advance, send } = await setup(t);
  const id = await open();
  const email = staff[0]!.email;
  staff[0]!.financeDomains = ['second.example.org'];
  advance(minute);
  const limited = await signIn('admin', email);
  assert.match(await (await limited.get('/support')).text(), new RegExp(id, 'u'));
  db.run("UPDATE support_case SET category='billing' WHERE id=?", [id]);
  assert.ok(!(await (await limited.get('/support')).text()).includes(id));
  assert.equal((await limited.get('/support?id=' + id)).status, 403);
  staff[0]!.financeDomains = [domain];
  advance(minute);
  const authorized = await signIn('admin', email);
  assert.ok((await (await authorized.get('/support')).text()).includes(id));
  assert.equal((await send(authorized, 'claim', { id, version: '1', purpose: 'billing' })).status, 303);
  assert.equal((await authorized.get('/support?id=' + id)).status, 200);
});

test('a portfolio shortcut only narrows the form to authorized destinations', async (t) => {
  const { customer, other } = await setup(t);
  const own = await (await customer.get('/support?lang=tr&for=' + domain)).text();
  assert.match(own, /Destek konusu/u);
  assert.ok(own.includes('value="service/' + domain + '/"'));
  assert.doesNotMatch(own, /value="(?:billing|privacy)\//u);
  const alternate = await (await other.get('/support?for=' + domain)).text();
  assert.match(alternate, /That platform is unavailable/u);
  assert.doesNotMatch(alternate, /value="service\/example\.org\//u);
  assert.match(alternate, /value="service\/second\.example\.org\//u);
});
