import { strict as assert } from 'node:assert';
import test, { type TestContext } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PLANS, estimate } from '../src/domain/plans.ts';
import { offerRevision } from '../src/release/admissions/entry.ts';
import { day, minute } from '../src/release/core.ts';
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
    const fields = {
      action: 'issue',
      domain,
      operation: hidden(await form.text(), 'operation'),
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
  const operation = hidden(await (await finance.get(route(a))).text(), 'operation');
  const request = { domain: a, operation, action: 'quote', version: '0', cents: '22550' };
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
  db.run('DELETE FROM team_grant WHERE domain=?', [a]);
  assert.equal((await other.post('/billing', accept)).status, 403);
});
