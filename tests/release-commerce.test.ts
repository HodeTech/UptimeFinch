import { type Fact, receive, reconcile, statement, validateBook } from '../src/release/commerce/book.ts';
import { strict as assert } from 'node:assert';
import test, { type TestContext } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PLANS, estimate } from '../src/domain/plans.ts';
import { offerRevision } from '../src/release/admissions/entry.ts';
import { validateCosts } from '../src/release/commerce/resources.ts';
import { validateTeam } from '../src/release/team/schema.ts';
import { day, minute, Store } from '../src/release/core.ts';
import { renewalGap } from '../src/release/monitoring/sources-policy.ts';
import { Continuity } from '../src/release/operations/continuity.ts';
import { reminders } from '../src/release/operations/deadlines.ts';
import { validateTerms } from '../src/release/operations/terms.ts';
import { validateCommerce } from '../src/release/commerce/schema.ts';
import { release } from './support/release.ts';
import { hidden } from './support/admissions.ts';

const a = 'one.example',
  b = 'two.example';
async function setup(t: TestContext) {
  const env = release(t, true),
    { store, signIn, staff } = env;
  const { db, now } = store;
  staff[0]!.roles.push('finance');
  staff[0]!.financeDomains = [a, b];
  const finance = await signIn('admin', 'alice@one.test'),
    support = await signIn('admin', 'bo@two.test');
  const owner = await signIn('management', 'owner@one.test'),
    other = await signIn('management', 'other@one.test');
  const end = now + 15 * day;
  for (const [domain, customer] of [
    [a, owner],
    [b, other],
  ] as const) {
    db.run('INSERT INTO trial_history VALUES(?,?,?)', ['product-' + domain, domain, now]);
    db.run("INSERT INTO platforms VALUES(?,?,'scale',?,?)", [domain, customer.principal, end, end]);
    reminders(store, domain);
  }
  const dir = mkdtempSync(join(tmpdir(), 'uf-commercial-'));
  const ledger = new Continuity(store, join(dir, 'customer.sqlite'), true);
  t.after(() => {
    ledger.db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const route = (domain: string) => '/billing?domain=' + domain;
  const issue = async (domain = a, days = 365) => {
    const form = await finance.get(route(domain));
    assert.equal(form.status, 200);
    const markup = (await form.text()).split('<form').find((x) => x.includes('value="issue"'))!;
    const fields = {
      action: 'issue',
      domain,
      operation: hidden(markup, 'operation'),
      authority: hidden(markup, 'authority'),
      funding: 'Internal budget',
      days: String(days),
    };
    const result = await finance.post('/billing', fields);
    assert.equal(result.status, 201);
    const code = (await result.text()).match(/<code>(UF-S-[\w-]+)<\/code>/u)![1]!;
    assert.ok(!JSON.stringify(db.all('SELECT * FROM sponsor_offer')).includes(code));
    assert.equal((await finance.post('/billing', fields)).status, 409);
    return code;
  };
  const preview = async (code: string, domain = a, user = owner) => {
    const res = await user.post('/billing', { action: 'preview', domain, code });
    assert.equal(res.status, 200);
    const html = await res.text();
    assert.ok(!html.includes(code));
    return {
      domain,
      action: 'accept',
      offer: hidden(html, 'offer'),
      stamp: hidden(html, 'stamp'),
      at: hidden(html, 'at'),
    };
  };
  return { ...env, owner, other, finance, support, issue, preview, ledger, route, end, dir };
}
test('single offer projection preserves admission identity and integer first-month concessions', () => {
  assert.equal(offerRevision, '74848b50fb831359cbedcc755d4dbd349fffe5f9574007ba6318d8713f71a95f');
  assert.equal(estimate('team', 25).total, 4425);
  assert.equal(estimate('team').total, 5900);
  assert.equal(estimate('scale').quoteOnly, true);
  assert.equal(estimate('scale', 0, 22222).total, 22222);
  assert.equal(PLANS.launch.pages, 1);
  assert.throws(() => estimate('scale', 0, -1));
});
test('independent free placement before opening, scoped preview and replay', async (t) => {
  const { store, owner, other, finance, support, issue, preview, route, end } = await setup(t);
  const { db, now } = store;
  const code = await issue();
  assert.equal((await support.get(route(a))).status, 403);
  assert.equal((await owner.get(route(b))).status, 403);
  assert.equal((await other.post('/billing', { domain: b, code, action: 'preview' })).status, 422);
  const fields = await preview(code);
  assert.equal((await owner.post('/billing', { ...fields, stamp: 'wrong' })).status, 409);
  const applied = await Promise.all([owner.post('/billing', fields), owner.post('/billing', fields)]);
  assert.deepEqual(
    applied.map((r) => r.status),
    [303, 303]
  );
  assert.equal(db.all('SELECT * FROM sponsorship').length, 1);
  assert.equal(db.get<{ until: number }>('SELECT until FROM platforms WHERE domain=?', [a])!.until, now + 365 * day);
  assert.equal(db.get<{ trialEnd: number }>('SELECT trialEnd FROM platforms WHERE domain=?', [a])!.trialEnd, end);
  assert.equal(db.get<{ until: number }>('SELECT until FROM platforms WHERE domain=?', [b])!.until, end);
  reminders(store, a);
  assert.equal(db.all('SELECT * FROM term_reminder WHERE domain=?', [a]).length, 0);
  const text = await (await owner.get(route(a))).text();
  assert.match(text, /No payment scheduled/);
  assert.doesNotMatch(text, /checkout/i);
  assert.equal((await finance.post('/billing', { action: 'revoke', domain: a, offer: fields.offer })).status, 409);
  const second = await preview(await issue(b, 90), b, other);
  assert.equal((await other.post('/billing', second)).status, 303);
  assert.equal(db.all('SELECT * FROM sponsorship').length, 2);
  assert.equal(db.all('SELECT * FROM pages').length, 0);
  validateTerms(db.raw);
  validateCommerce(db.raw);
});
test('revocation and stale confirmation leave the original trial intact', async (t) => {
  const { owner, finance, preview, issue, advance, store } = await setup(t);
  const pending = await preview(await issue());
  assert.equal((await finance.post('/billing', { action: 'revoke', domain: a, offer: pending.offer })).status, 303);
  assert.equal((await owner.post('/billing', pending)).status, 409);
  const f = await preview(await issue());
  advance(5 * minute);
  assert.notEqual((await owner.post('/billing', f)).status, 303);
  assert.equal(store.db.all('SELECT * FROM sponsorship').length, 0);
});

test('negotiated estimate requires a current finance scope and explicit billing delegation', async (t) => {
  const { store, finance, owner, other, route } = await setup(t);
  const { db, now } = store;
  db.run(
    `INSERT INTO team_request VALUES('billing',?,'',0,?,'session',?,'account','invite','["billing"]',NULL,1,1,?,0,'accepted',?)`,
    [a, owner.principal, other.principal, now + day, now]
  );
  db.run("INSERT INTO team_grant VALUES(?,'',?,'billing',1,'billing')", [a, other.principal]);
  const markup = await (await finance.get(route(a))).text();
  const operation = hidden(markup, 'operation'),
    authority = hidden(markup, 'authority');
  const request = { domain: a, operation, authority, action: 'quote', version: '0', cents: '22550' };
  assert.equal((await finance.post('/billing', request)).status, 303);
  assert.equal((await finance.post('/billing', request)).status, 303);
  assert.equal((await finance.post('/billing', { ...request, cents: '100' })).status, 409);
  const html = await (await other.get(route(a))).text();
  assert.match(html, /225\.50/u);
  assert.doesNotMatch(await (await owner.get(route(a))).text(), /225\.50/u);
  const accept = { domain: a, quote: hidden(html, 'quote'), action: 'agree' };
  assert.equal((await owner.post('/billing', accept)).status, 403);
  assert.equal((await other.post('/billing', accept)).status, 303);
  assert.equal((await other.post('/billing', accept)).status, 303);
  assert.equal(db.all('SELECT * FROM quote_acceptance').length, 1);
  validateCommerce(db.raw);
  db.run("INSERT INTO team_transfer(domain,previousOwner,nextOwner,request,at) VALUES(?,?,?,'billing',?)", [
    a,
    owner.principal,
    other.principal,
    now,
  ]);
  assert.doesNotMatch(await (await other.get(route(a))).text(), /225\.50/u);
  db.run('DELETE FROM team_grant WHERE domain=?', [a]);
  assert.equal((await other.post('/billing', accept)).status, 403);
});

test('end at expiry fences pending extensions and a fresh authorization preserves earned rights', async (t) => {
  const { owner, issue, preview, store } = await setup(t);
  const first = await preview(await issue(a, 60));
  assert.equal((await owner.post('/billing', first)).status, 303);
  const next = await preview(await issue(a, 90));
  const stop = { domain: a, action: 'stop', offer: first.offer };
  assert.equal((await owner.post('/billing', stop)).status, 303);
  assert.equal((await owner.post('/billing', next)).status, 409);
  assert.equal((await owner.post('/billing', await preview(await issue(a, 120)))).status, 303);
  assert.equal((await owner.post('/billing', stop)).status, 409);
  validateCommerce(store.db.raw);
  store.db.run('DELETE FROM continuity_anchor');
  assert.throws(() => validateCommerce(store.db.raw));
});
test('expired intervals between successive funded terms stay outside measurement', async (t) => {
  const { store, signIn, owner, advance, end } = await setup(t);
  const { db, now } = store;
  db.run(
    `INSERT INTO pages(id,owner,domain,host,settings,state,proof,updated,verified,dirty)
 VALUES('ready',?,?, 'status.one.example','{}','active','proof',?,?,1)`,
    [owner.principal, a, now, now]
  );
  const gaps: number[] = [];
  for (const expiry of [end, end + 30 * day + 2 * minute]) {
    advance(expiry - store.now + 2 * minute);
    const admin = await signIn('admin', 'alice@one.test');
    const user = await signIn('management', 'owner@one.test', '', owner.key);
    const markup = (await (await admin.get('/billing?domain=' + a)).text())
      .split('<form')
      .find((x) => x.includes('value="issue"'))!;
    const res = await admin.post('/billing', {
      action: 'issue',
      operation: hidden(markup, 'operation'),
      authority: hidden(markup, 'authority'),
      funding: 'Internal budget',
      days: '30',
      domain: a,
    });
    assert.equal(res.status, 201);
    const code = (await res.text()).match(/<code>(UF-S-[\w-]+)<\/code>/u)![1]!;
    const preview = await (await user.post('/billing', { action: 'preview', domain: a, code })).text();
    assert.equal(
      (
        await user.post('/billing', {
          action: 'accept',
          offer: hidden(preview, 'offer'),
          at: hidden(preview, 'at'),
          stamp: hidden(preview, 'stamp'),
          domain: a,
        })
      ).status,
      303
    );
    gaps.push(expiry);
    for (const start of gaps) {
      assert.equal(renewalGap(store, 'ready', start - minute), undefined);
      assert.equal(renewalGap(store, 'ready', start)?.end, start + 2 * minute);
      assert.equal(renewalGap(store, 'ready', start + minute)?.start, start);
      assert.equal(renewalGap(store, 'ready', start + 2 * minute), undefined);
    }
  }
  validateTerms(db.raw);
  validateCommerce(db.raw);
});

test('finance form and issued code both expire on a change in delegated authority', async (t) => {
  const { store, finance, owner, other, route, issue, preview } = await setup(t);
  const markup = (await (await finance.get(route(a))).text()).split('<form').find((x) => x.includes('value="issue"'))!;
  const form = {
    action: 'issue',
    operation: hidden(markup, 'operation'),
    authority: hidden(markup, 'authority'),
    funding: 'Internal budget',
    days: '30',
    domain: a,
  };
  store.db.run('UPDATE account_state SET generation=generation+1 WHERE principal=?', [owner.principal]);
  assert.equal((await finance.post('/billing', form)).status, 409);
  const f = await preview(await issue(b), b, other);
  store.db.run('UPDATE account_state SET generation=generation+1 WHERE principal=?', [finance.principal]);
  assert.equal((await other.post('/billing', f)).status, 409);
});

async function agreement(t: TestContext, discount = 0) {
  const env = await setup(t);
  const voter = await env.signIn('management', 'customer@one.test');
  if (discount) {
    const {
      store: { db, now },
      end,
      owner,
    } = env;
    db.run("UPDATE platforms SET plan='team' WHERE domain=?", [a]);
    db.run("INSERT INTO promotions VALUES('promo','op','hash','test','percent',?,'team',NULL,?,?,1,1,1,NULL,NULL)", [
      discount,
      now,
      now + day,
    ]);
    db.run("INSERT INTO grants VALUES(?,'promo',?,?,?,?)", [
      a,
      owner.principal,
      now,
      estimate('team', discount).total,
      end,
    ]);
  }
  const { store, finance, owner, other, route } = env;
  const { db, now } = store;
  db.run(
    `INSERT INTO team_request VALUES('billing',?,'',0,?,'session',?,'account','invite','["billing"]',NULL,1,1,?,0,'accepted',?)`,
    [a, owner.principal, other.principal, now + day, now]
  );
  db.run("INSERT INTO team_grant VALUES(?,'',?,'billing',1,'billing')", [a, other.principal]);
  db.run("INSERT INTO team_vote VALUES('billing',1,?,'session','customer',?)", [voter.principal, now]);
  db.run("INSERT INTO team_receipt VALUES(?,'accept','digest','billing','accept',?)", [other.principal, now]);
  validateTeam(db.raw);
  const markup = await (await finance.get(route(a))).text();
  const offer = {
    domain: a,
    operation: hidden(markup, 'operation'),
    authority: hidden(markup, 'authority'),
    action: 'quote',
    version: '0',
    cents: discount ? '' : '5900',
  };
  assert.equal((await finance.post('/billing', offer)).status, 303);
  const quote = hidden(await (await other.get(route(a))).text(), 'quote');
  assert.equal((await other.post('/billing', { action: 'agree', domain: a, quote })).status, 303);
  const event: Fact = {
    environment: 'synthetic',
    merchant: 'lab',
    quote,
    domain: a,
    currency: 'USD',
    start: now,
    end: now + 30 * day,
    version: 1,
    id: 'event1',
    movement: 'movement1',
    kind: 'capture',
    amount: estimate('team', discount).total,
  };
  const fact = (version: number, kind: Fact['kind'], amount: number) => ({
    ...event,
    version,
    kind,
    amount,
    id: 'event' + version,
    movement: 'movement' + version,
  });
  return { ...env, event, fact };
}
test('receipt before application, ordering, duplicate movements, protected readback and restored mismatch', async (t) => {
  const { store, event, fact, finance, other, owner, support } = await agreement(t);
  const { db } = store;
  assert.equal(receive(store, event), 'pending');
  assert.equal(receive(store, fact(3, 'fee', 200)), 'pending');
  assert.equal(reconcile(store, event.quote), 1);
  assert.equal(receive(store, fact(2, 'refund', 1000)), 'pending');
  assert.equal(receive(store, fact(4, 'deposit', 4600)), 'pending');
  assert.equal(reconcile(store, event.quote), 3);
  assert.equal(receive(store, event), 'duplicate');
  assert.equal(receive(store, { ...event, id: 'retry' }), 'duplicate');
  assert.equal(receive(store, { ...event, amount: 5300 }), 'review');
  const row = statement(store, event.quote)!;
  assert.equal(row.capture - row.refund - row.fee, 4700);
  assert.equal(row.difference, 100);
  assert.equal(row.version, 4);
  assert.equal(row.state, 'mismatch');
  const doc = '/billing/statement?domain=' + a + '&id=' + event.quote;
  assert.equal((await other.get(doc)).status, 200);
  assert.equal((await owner.get(doc)).status, 403);
  assert.equal((await support.get(doc)).status, 403);
  assert.equal((await finance.get(doc.replace(a, b))).status, 403);
  assert.match(await (await finance.get('/billing?domain=' + a + '&filter=mismatch')).text(), /1\.00/);
  assert.doesNotMatch(await (await other.get(doc)).text(), /supplier|deposit|mismatch|fee/i);
  assert.equal(
    db.get<{ until: number }>('SELECT until FROM platforms WHERE domain=?', [a])!.until,
    store.now + 15 * day
  );
  validateBook(db.raw);
  db.run('DELETE FROM team_grant WHERE domain=?', [a]);
  assert.equal((await other.get(doc)).status, 403);
});
test('grace, recovery, bounded correction and denial without service side effects', async (t) => {
  const { store, event, fact } = await agreement(t);
  for (const invalid of [{ currency: 'EUR' }, { merchant: 'other' }, { version: 0 }, { domain: b }, { amount: 5899 }])
    assert.equal(receive(store, { ...event, ...invalid }), 'review');
  for (const [version, kind, amount] of [
    [1, 'failed', 5900],
    [2, 'capture', 5900],
    [3, 'credit', 500],
    [4, 'dispute', 1000],
    [5, 'reversal', 1000],
    [6, 'cancel', 0],
  ] as const) {
    assert.equal(receive(store, fact(version, kind, amount)), 'pending');
    assert.equal(reconcile(store, event.quote), 1);
  }
  assert.equal(receive(store, fact(7, 'refund', 6000)), 'review');
  assert.equal(reconcile(store, event.quote), 0);
  assert.equal(statement(store, event.quote)!.capture, 5900);
  assert.equal(statement(store, event.quote)!.refund, 0);
  assert.equal(statement(store, event.quote)!.credit, 500);
  assert.equal(store.db.all('SELECT * FROM sponsorship').length, 0);
  validateBook(store.db.raw);
});

function command(html: string, action: string) {
  const tag = html.split('<form').find((x) => x.includes('value="' + action + '"'))!;
  return { domain: a, action, stamp: hidden(tag, 'stamp'), request: hidden(tag, 'request') };
}
test('costs separate accepted and pending messages, are immutable and never reach management', async (t) => {
  const { store, finance, owner, route, issue, preview, advance, signIn } = await setup(t);
  const { db, now } = store;
  assert.equal((await owner.post('/billing', await preview(await issue()))).status, 303);
  for (const [id, at] of [
    ['accepted', now],
    ['held', null],
  ] as const) {
    db.run('INSERT INTO usage_entry VALUES(?,?,?,?,?,?)', [
      id,
      a,
      new Date(now).toISOString().slice(0, 7),
      now,
      at,
      at ? id : null,
    ]);
  }
  const form = command(await (await finance.get(route(a))).text(), 'cost');
  const f = { ...form, hosting: '3000', supplier: '15', staff: '2', support: '10', target: '20', storage: '5' };
  assert.equal((await owner.post('/billing', f)).status, 403);
  assert.equal((await finance.post('/billing', f)).status, 303);
  assert.equal((await finance.post('/billing', f)).status, 303);
  assert.equal((await finance.post('/billing', { ...f, hosting: '3311' })).status, 409);
  const reports = db.all<{ report: string }>('SELECT report FROM cost_record');
  assert.equal(reports.length, 1);
  const report = JSON.parse(reports[0]!.report);
  assert.equal(report.total, 4215);
  assert.equal(report.count.reserved, 1);
  assert.equal(report.count.accepted, 1);
  validateCosts(db.raw);
  assert.match(await (await finance.get(route(a))).text(), /42\.15/);
  assert.doesNotMatch(await (await owner.get(route(a))).text(), /42\.15|supplier/i);
  advance(15 * day);
  for (let i = 0; i < 99; i++)
    db.run("INSERT INTO usage_entry VALUES(?,?,'2026-12',?,?,?)", ['late' + i, a, now, now, 'late' + i]);
  db.run('UPDATE platform_term SET retired=? WHERE domain=?', [store.now, a]);
  const staff = await signIn('admin', 'alice@one.test');
  const html = await (await staff.get(route(a))).text();
  assert.match(html, /42\.16/);
  assert.doesNotMatch(html, /Record estimate/);
  validateCosts(db.raw);
});
test('change requests preserve service, record last usable date and reject stale state', async (t) => {
  const { store, other, route, end } = await agreement(t);
  const form = command(await (await other.get(route(a))).text(), 'request');
  const f = { ...form, requested: 'team' };
  assert.equal((await other.post('/billing', f)).status, 303);
  assert.equal((await other.post('/billing', f)).status, 303);
  assert.equal((await other.post('/billing', { ...f, requested: 'end' })).status, 409);
  const cancel = command(await (await other.get(route(a))).text(), 'request');
  assert.equal((await other.post('/billing', { ...cancel, requested: 'end' })).status, 303);
  assert.equal(store.db.all('SELECT * FROM term_request').length, 2);
  assert.equal(store.db.get<{ until: number }>('SELECT until FROM platforms WHERE domain=?', [a])!.until, end);
});
test('isolated checkpoint reconciles a missing deposit, replays without duplication, rejects earlier restore', async (t) => {
  const { store, finance, dir, event, fact } = await agreement(t);
  const earlier = join(dir, 'prior.sqlite'),
    snapshot = join(dir, 'recovery.sqlite');
  store.db.run('VACUUM INTO ?', [earlier]);
  for (const f of [event, fact(2, 'refund', 1000), fact(3, 'fee', 200), fact(4, 'deposit', 4600)]) receive(store, f);
  assert.equal(reconcile(store, event.quote), 4);
  const audit = {
    domain: a,
    quote: event.quote,
    action: 'review',
    version: '4',
    note: 'case-123',
    assignment: '0',
    issue: '',
  };
  assert.equal((await finance.post('/billing', audit)).status, 303);
  store.db.run('VACUUM INTO ?', [snapshot]);
  const stale = new Store(earlier, store.config, store.clock);
  assert.throws(() => new Continuity(stale, join(dir, 'customer.sqlite')));
  stale.db.close();
  const recovered = new Store(snapshot, store.config, store.clock);
  const ledger = new Continuity(recovered, join(dir, 'customer.sqlite'));
  t.after(() => {
    ledger.db.close();
    recovered.db.close();
  });
  assert.equal(receive(recovered, event), 'duplicate');
  assert.equal(receive(recovered, fact(5, 'deposit', 100)), 'pending');
  assert.equal(reconcile(recovered, event.quote), 1);
  assert.equal(statement(recovered, event.quote)?.difference, 0);
  assert.equal(reconcile(recovered, event.quote), 0);
  assert.equal(recovered.db.all('SELECT * FROM finance_entry').length, 5);
  for (const validate of [validateTeam, validateCommerce, validateTerms, validateCosts, validateBook])
    validate(recovered.db.raw);
});
test('future periods, disabled source and retirement never create additional service', async (t) => {
  const { store, event, advance } = await agreement(t);
  const later = { ...event, start: event.start + day };
  assert.equal(receive(store, later), 'pending');
  assert.equal(reconcile(store, event.quote), 0);
  advance(day);
  store.db.run('UPDATE platform_term SET retired=? WHERE domain=?', [store.now, a]);
  assert.equal(reconcile(store, event.quote), 0);
  assert.equal(statement(store, event.quote), undefined);
  assert.equal(store.db.all('SELECT * FROM sponsorship').length, 0);
});

test('first month applies once across estimates and overlapping simulated captures cannot stack', async (t) => {
  const { store, finance, other, event, route } = await agreement(t, 25);
  async function accept(version: number) {
    const html = await (await finance.get(route(a))).text();
    assert.equal(
      (
        await finance.post('/billing', {
          domain: a,
          action: 'quote',
          authority: hidden(html, 'authority'),
          operation: hidden(html, 'operation'),
          version: String(version),
        })
      ).status,
      303
    );
    const quote = store.db.get<{ id: string }>('SELECT id FROM commercial_quote WHERE version=?', [version + 1])!.id;
    assert.equal((await other.post('/billing', { domain: a, action: 'agree', quote })).status, 303);
    return quote;
  }
  const parallel = await accept(1);
  assert.equal(receive(store, event), 'pending');
  assert.equal(reconcile(store, event.quote), 1);
  const next = { ...event, id: 'next', movement: 'second', start: event.end, end: event.end + 30 * day };
  assert.equal(receive(store, { ...next, quote: parallel }), 'review');
  const quote = await accept(2);
  assert.equal(receive(store, { ...next, quote, amount: 5900, start: event.start }), 'review');
  assert.equal(receive(store, { ...next, quote, amount: 5900 }), 'pending');
  validateBook(store.db.raw);
  validateCommerce(store.db.raw);
});
test('aliases, review filters, gaps and an audited zero-effect disposition', async (t) => {
  const { store, finance, other, event, fact, route } = await agreement(t);
  const send = {
    domain: a,
    quote: event.quote,
    action: 'review',
    version: '0',
    assignment: '0',
    issue: '',
    note: 'case123',
  };
  assert.equal((await finance.post('/billing', send)).status, 409);
  receive(store, event);
  assert.equal(receive(store, { ...event, id: 'alias' }), 'duplicate');
  assert.equal(receive(store, { ...fact(2, 'refund', 200), id: 'alias' }), 'review');
  assert.equal(reconcile(store, event.quote), 1);
  assert.equal(receive(store, fact(3, 'credit', 500)), 'pending');
  for (const filter of ['review', 'pending']) {
    const page = await (await finance.get(route(a) + '&filter=' + filter)).text();
    assert.match(page, /Review required/);
    assert.doesNotMatch(page, /Contact support/);
  }
  assert.match(await (await other.get(route(a))).text(), /Unconfirmed/);
  receive(store, fact(2, 'refund', 5500));
  receive(store, fact(4, 'deposit', 400));
  assert.equal(reconcile(store, event.quote), 1);
  const current = async () => {
    const html = await (await finance.get(route(a))).text();
    return { ...send, version: '2', assignment: hidden(html, 'assignment'), issue: hidden(html, 'issue') };
  };
  const claim = await current();
  const invalid = await finance.post('/billing', { ...claim, note: 'two words' });
  assert.equal(invalid.status, 422);
  assert.match(await invalid.text(), /two words/);
  assert.equal((await finance.post('/billing', claim)).status, 303);
  for (let i = 0; i < 2; i++) {
    const item = await current();
    assert.equal((await finance.post('/billing', { ...item, action: 'resolve' })).status, 303);
    if (statement(store, event.quote)!.version === 3 && !i) {
      const markup = await (await finance.get(route(a))).text();
      assert.equal(
        (await finance.post('/billing', { ...send, version: '3', issue: hidden(markup, 'issue') })).status,
        303
      );
      assert.equal(
        (await finance.post('/billing', { ...(await current()), version: '3', action: 'resolve' })).status,
        303
      );
      break;
    }
  }
  assert.equal(reconcile(store, event.quote), 1);
  assert.equal(statement(store, event.quote)?.difference, 0);
  assert.equal(statement(store, event.quote)?.credit, 0);
  assert.match(await (await finance.get(route(a) + '&filter=review')).text(), /No matching statements/);
  validateBook(store.db.raw);
});
test('review expires, grace starts no earlier than period, ended platforms retain finance history only', async (t) => {
  const { store, advance, signIn, finance, event, fact, route, other } = await agreement(t);
  const start = event.start + 5 * day;
  receive(store, { ...fact(1, 'failed', 5900), start });
  const claim = {
    domain: a,
    quote: event.quote,
    action: 'review',
    version: '0',
    assignment: '0',
    issue: '',
    note: 'case123',
  };
  assert.equal((await finance.post('/billing', claim)).status, 303);
  advance(5 * day);
  const staff = await signIn('admin', 'alice@one.test');
  const html = await (await staff.get(route(a))).text();
  assert.equal(
    (await staff.post('/billing', { ...claim, assignment: hidden(html, 'assignment'), note: 'late' })).status,
    303
  );
  assert.equal(reconcile(store, event.quote), 1);
  assert.equal(statement(store, event.quote)?.grace, start + 3 * day);
  receive(store, { ...fact(2, 'capture', 5900), start });
  assert.equal(reconcile(store, event.quote), 1);
  advance(1);
  store.db.run('UPDATE platform_term SET retired=? WHERE domain=?', [store.now, a]);
  assert.equal(receive(store, { ...fact(3, 'deposit', 5900), start }), 'pending');
  assert.equal(reconcile(store, event.quote), 1);
  const after = await (await staff.get(route(a))).text();
  assert.match(after, /Retired/);
  assert.doesNotMatch(after, /Issue one coupon/);
  assert.notEqual((await other.get(route(a))).status, 200);
  validateBook(store.db.raw);
});
test('sponsorship supersedes requests while previous settlements can still reconcile', async (t) => {
  const { store, owner, other, event, fact, finance, route, issue, preview } = await agreement(t);
  receive(store, event);
  reconcile(store, event.quote);
  const form = command(await (await other.get(route(a))).text(), 'request');
  assert.equal((await other.post('/billing', { ...form, requested: 'end' })).status, 303);
  assert.match(await (await finance.get(route(a))).text(), /Requested at term end/);
  assert.equal((await owner.post('/billing', await preview(await issue()))).status, 303);
  assert.doesNotMatch(await (await finance.get(route(a))).text(), /Requested at term end/);
  assert.equal(receive(store, fact(2, 'deposit', 5900)), 'pending');
  assert.equal(reconcile(store, event.quote), 1);
  assert.equal(statement(store, event.quote)?.difference, 0);
  validateBook(store.db.raw);
});

test('pooled private reservation blocks a downgrade until it expires', async (t) => {
  const { store, owner, other, route, advance } = await agreement(t);
  store.db.run(
    `INSERT INTO restricted_binding VALUES('one',?,'domain/one.example',?,'session',NULL,'issuer','link','cert','ref','asset','proof','hash',?,?,NULL,NULL,1,'pending')`,
    [a, owner.principal, store.now, store.now + minute]
  );
  const before = await (await other.get(route(a))).text();
  assert.match(before, /Review before reducing · Private pages/);
  const request = { ...command(before, 'request'), requested: 'launch' };
  assert.equal((await other.post('/billing', request)).status, 409);
  advance(minute);
  assert.doesNotMatch(await (await other.get(route(a))).text(), /Review before reducing · Private pages/);
  assert.equal((await other.post('/billing', request)).status, 409);
});

test('zero total is confirmed once without recording a simulated capture', async (t) => {
  const { store, finance, event, route } = await agreement(t, 100);
  assert.equal(receive(store, event), 'review');
  assert.equal(receive(store, { ...event, kind: 'waive' }), 'pending');
  assert.equal(reconcile(store, event.quote), 1);
  assert.equal(statement(store, event.quote)?.waived, true);
  const page = await (await finance.get(route(a))).text();
  assert.equal(
    (
      await finance.post('/billing', {
        domain: a,
        action: 'quote',
        operation: hidden(page, 'operation'),
        authority: hidden(page, 'authority'),
        version: '1',
      })
    ).status,
    303
  );
  assert.equal(
    store.db.get<{ n: number }>("SELECT json_extract(terms,'$.total') n FROM commercial_quote WHERE version=2")!.n,
    5900
  );
  validateBook(store.db.raw);
  validateCommerce(store.db.raw);
});
test('late refund and settlement return have independent queue status', async (t) => {
  const { store, finance, event, fact, route } = await agreement(t);
  for (const item of [event, fact(2, 'deposit', 5900), fact(3, 'refund', 1000), fact(4, 'dispute', 100)]) {
    assert.equal(receive(store, item), 'pending');
    assert.equal(reconcile(store, event.quote), 1);
  }
  for (const status of ['refunded', 'disputed', 'mismatch']) {
    assert.match(await (await finance.get(route(a) + '&filter=' + status)).text(), /Review required/);
  }
  assert.equal(receive(store, fact(5, 'debit', 5901)), 'review');
  assert.equal(receive(store, fact(5, 'debit', 1100)), 'pending');
  assert.equal(reconcile(store, event.quote), 1);
  assert.equal(statement(store, event.quote)?.difference, 0);
  validateBook(store.db.raw);
});
test('pre-capture cancellation clears grace, queue and hold eligibility', async (t) => {
  const { store, other, event, fact, route } = await agreement(t);
  receive(store, fact(1, 'failed', 5900));
  receive(store, fact(2, 'cancel', 0));
  assert.equal(reconcile(store, event.quote), 2);
  const doc = (await (await other.get('/billing/statement?domain=' + a + '&id=' + event.quote)).json()) as {
    status: string;
    simulation: { grace: number };
  };
  assert.equal(doc.status, 'ending');
  assert.equal(doc.simulation.grace, 0);
  assert.match(await (await other.get(route(a))).text(), /Ends at expiry/);
  assert.equal(receive(store, fact(3, 'hold', 0)), 'review');
  validateBook(store.db.raw);
});
test('a late first ordinal defines the period, and a newly scoped reviewer can dispose the conflicting row', async (t) => {
  const { store, event, fact, route, finance, staff, signIn, advance } = await agreement(t);
  const late = { ...fact(2, 'fee', 500), start: event.end, end: event.end + 30 * day };
  assert.equal(receive(store, late), 'pending');
  assert.equal(receive(store, event), 'pending');
  assert.equal(reconcile(store, event.quote), 1);
  const issue = hidden(await (await finance.get(route(a))).text(), 'issue');
  const claim = {
    domain: a,
    action: 'review',
    quote: event.quote,
    version: '1',
    assignment: '0',
    issue,
    note: 'case01',
  };
  assert.equal((await finance.post('/billing', claim)).status, 303);
  staff[0]!.financeDomains = [];
  staff[1]!.financeDomains = [a];
  staff[1]!.roles.push('finance');
  advance(minute);
  const rep = await signIn('admin', 'bo@two.test');
  const take = async () => hidden(await (await rep.get(route(a))).text(), 'assignment');
  assert.equal((await rep.post('/billing', { ...claim, assignment: await take() })).status, 303);
  assert.equal((await rep.post('/billing', { ...claim, assignment: await take(), action: 'resolve' })).status, 303);
  assert.equal(statement(store, event.quote)?.fee, 0);
  assert.equal(statement(store, event.quote)?.version, 2);
  validateBook(store.db.raw);
});
test('acceptance and sponsor history remain restorable after temporary command receipts expire', async (t) => {
  const { store, advance, owner, preview, issue } = await agreement(t);
  assert.equal((await owner.post('/billing', await preview(await issue()))).status, 303);
  advance(91 * day);
  store.cleanup();
  for (const validate of [validateTeam, validateTerms, validateCommerce, validateBook]) validate(store.db.raw);
  store.db.run(`INSERT INTO commercial_quote SELECT 'bad',domain,2,issuer,issued,expires,terms,
 json_set(scope,'$[1].ownership',42),'bad-operation' FROM commercial_quote WHERE version=1`);
  assert.throws(() => validateCommerce(store.db.raw));
});
