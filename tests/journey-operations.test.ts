import assert from 'node:assert/strict';
import test from 'node:test';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtempSync, rmSync } from 'node:fs';
import { StoreManager } from '../src/db/stores.ts';
import { createConfig } from '../src/config.ts';
import { BulletinPublisher } from '../src/services/bulletin.ts';
import { setup } from './support/workspaces.ts';
import { management } from '../src/journey/management.ts';
import { workforce as staffPortal } from '../src/journey/review.ts';
import { portfolio } from '../src/journey/portfolio.ts';
import type { Article } from '../src/journey/pages.ts';
import { createPublicApp } from '../src/web/public.ts';
import { DAY_MS } from '../src/domain/time.ts';
import { ref, minute } from '../src/journey/identity.ts';
import type { ProviderEvent } from '../src/journey/billing.ts';

test('J07 J08 invitations consume seats once and trial corrections preserve original bounds', async (t) => {
  const { one, ops, clock, billing, apps, advance } = await setup(t);
  const { id, owner } = one;
  ops.invite(id, owner, 'other@uf.test', 'admin');
  const pending = ops.invite(id, owner, 'other@uf.test', 'admin');
  const last = ops.invite(id, owner, 'last@uf.test', 'responder');
  assert.equal(ops.seats(id), 3);
  assert.throws(() => ops.invite(id, owner, 'fourth@uf.test', 'viewer'));
  ops.reviewSeat(last, owner, 'cancel');
  assert.equal(ops.seats(id), 2);
  assert.throws(() => ops.reviewSeat(pending, owner, 'approve'));
  const term = apps.term(id);
  assert.throws(() => billing.propose(id, 1, term.hard_end + 1, 'a', 'more'));
  const change = billing.propose(id, 1, term.hard_end - DAY_MS, 'a', 'correct');
  assert.throws(() => billing.confirm(change, 'a', () => true));
  billing.confirm(change, 'b', () => true);
  billing.confirm(billing.propose(id, 2, term.hard_end, 'b', 'undo'), 'a', () => true);
  advance(14 * DAY_MS);
  billing.reminders();
  billing.reminders();
  assert.equal(apps.db.all("SELECT * FROM account_mail WHERE kind='trial-1'").length, 1);
  advance(term.hard_end - clock() - 1);
  assert.ok(billing.active(id));
  advance(1);
  assert.ok(!billing.active(id));
  assert.throws(() => ops.invite(id, owner, 'expired@uf.test', 'viewer'));
  assert.equal(billing.history(id).length, 0);
});
test('J09 J10 public test binding, bilingual approval and correction stay within a single workspace', async (t) => {
  const { pages, ops, one, team, runtime, activate } = await setup(t);
  const control = await activate('two.test');
  const { owner, admin, responder } = await team();
  const id = one.id;
  assert.ok(ops.coverage(id));
  assert.throws(() => ops.grants(control.id, owner.subject));
  const appearance = pages.propose(
    id,
    owner,
    'appearance',
    0,
    JSON.stringify({ brand: 'Acme', en: 'Acme today', tr: 'Acme bugün', locale: 'tr' })
  );
  assert.throws(() => pages.approve(id, owner, appearance));
  pages.approve(id, admin, appearance);
  pages.approve(id, admin, pages.propose(id, owner, 'bind', 1, ''));
  const reader = createPublicApp(runtime.stores.config, pages.directory, pages.consent, pages.readLocale);
  const url = 'http://' + pages.target(id).m.page.hostname;
  const article: Article = {
    report: ref(),
    stage: 'investigating',
    en: 'Working on search.',
    tr: 'Arama inceleniyor.',
    next: pages.suggestedNext(),
    notify: false,
    key: 'main',
  };
  const request = pages.propose(id, responder, 'article', 1, JSON.stringify(article));
  pages.approve(id, admin, request);
  pages.tick();
  assert.match(await (await reader.request(url + '/?lang=tr')).text(), /Arama inceleniyor/u);
  assert.throws(() => pages.approve(id, admin, request));
  assert.throws(() => pages.propose(id, responder, 'article', 1, JSON.stringify(article)));
  assert.ok(!pages.target(control.id).binding);
  assert.equal((await reader.request('http://' + pages.target(control.id).m.page.hostname)).status, 404);
  assert.match(await (await reader.request(url + '/')).text(), /Arama inceleniyor/u);
  const download = pages.propose(id, owner, 'export', 3, JSON.stringify({ lang: 'en', purpose: 'review' }));
  assert.throws(() => pages.download(id, owner, download));
  pages.approve(id, admin, download);
  const transfer = pages.download(id, owner, download);
  assert.throws(() => pages.download(id, owner, download));
  assert.throws(() =>
    pages.propose(id, owner, 'import', 3, transfer.replace(pages.target(id).m.page.hostname, 'wrong.test'))
  );
  const imported = pages.propose(id, owner, 'import', 3, transfer);
  pages.approve(id, admin, imported);
  const record = pages.db.get<{ digest: string }>('SELECT digest FROM local_imports WHERE id=?', [id])!;
  pages.approve(id, admin, pages.propose(id, owner, 'reverse', 3, record.digest));
  assert.throws(() => pages.propose(id, owner, 'reverse', 3, record.digest));
  assert.throws(() => pages.propose(id, owner, 'import', 3, transfer));
  article.source = 1;
  article.en = 'Correction for search.';
  article.tr = 'Arama düzeltmesi.';
  pages.approve(id, admin, pages.propose(id, responder, 'article', 3, JSON.stringify(article)));
  pages.tick();
  assert.match(await (await reader.request(url + '/?lang=en')).text(), /Correction for search/u);
  assert.ok(!pages.stats(id).sender);
  pages.approve(id, admin, pages.propose(id, owner, 'sender', 5, ''));
  assert.equal(pages.stats(id).sender, 1);
});
test('J11 J12 internal support replies are scoped to time-limited assignments', async (t) => {
  const { ops, one, advance } = await setup(t);
  const key = ops.open(one.id, one.owner, 'Help', 'service', 'normal', 'tr', 'Demo');
  assert.throws(() => ops.ticket(key, 'another'));
  ops.claim(key, 'worker-a');
  ops.reply(key, 2, 'worker-a', true, 'note', 'Staff only');
  assert.equal(ops.ticket(key, one.owner).messages.length, 1);
  ops.reply(key, 3, 'worker-a', true, 'resolve', 'Fixed');
  ops.reply(key, 2, one.owner, false, 'reopen', 'Check again');
  assert.equal(ops.ticket(key, one.owner).messages.length, 3);
  advance(30 * minute);
  assert.throws(() => ops.ticket(key, 'worker-a', true));
});
test('J13 J16 fixture settlement deduplication, grace, recovery and cancellation', async (t) => {
  const { one, billing, advance } = await setup(t);
  const o = billing.quote(one.id, one.owner);
  assert.equal(o.invoice, billing.quote(one.id, one.owner).invoice);
  billing.accept(one.id, o.invoice, one.owner);
  const e: ProviderEvent = {
    kind: 'settled',
    merchant: 'fixture',
    mode: 'test',
    invoice: o.invoice,
    customer: one.id,
    amount: o.amount,
    currency: 'USD',
    event: ref(),
    transaction: ref(),
    version: 1,
  };
  assert.equal(billing.reconcile({ ...e, event: ref(), amount: 1 }), 'held');
  assert.equal(billing.reconcile(e), 'applied');
  assert.equal(billing.reconcile(e), 'applied');
  assert.equal(billing.reconcile({ ...e, event: ref() }), 'duplicate');
  assert.equal(
    billing.reconcile({ ...e, event: ref(), transaction: ref(), kind: 'refunded', amount: 125, version: 2 }),
    'applied'
  );
  assert.equal(billing.order(one.id, o.invoice).refunded, 125);
  advance(29 * DAY_MS);
  const renewal = billing.quote(one.id, one.owner);
  billing.accept(one.id, renewal.invoice, one.owner);
  advance(DAY_MS);
  assert.equal(billing.simulate(one.id, renewal.invoice, 'failed', 1), 'applied');
  assert.equal(billing.state(one.id).state, 'grace');
  assert.equal(billing.simulate(one.id, renewal.invoice, 'settled', 2), 'applied');
  assert.equal(billing.state(one.id).state, 'active');
  billing.simulate(one.id, renewal.invoice, 'cancelled', 3);
  assert.equal(billing.state(one.id).state, 'ending');
  assert.equal(billing.simulate(one.id, renewal.invoice, 'settled', 4), 'held');
  advance(30 * DAY_MS);
  assert.ok(!billing.active(one.id));
});
test('J14 reviewed private retirement revokes the workspace with no restart of the trial', async (t) => {
  const { one, pages, team, billing, apps } = await setup(t);
  const { owner, admin } = await team();
  const request = pages.propose(one.id, owner, 'retire', 0, '');
  pages.approve(one.id, admin, request);
  assert.equal(billing.state(one.id).state, 'closed');
  assert.throws(() => pages.target(one.id));
  assert.ok(apps.history.get('SELECT 1 FROM consumed WHERE id=?', [one.id]));
});
test('J08 J11 role-specific portal routes protect customer scope and staff field visibility', async (t) => {
  const { apps, one, team, activate, workforce, desk, pages, ops, clock } = await setup(t);
  const other = await activate('neighbour.test');
  const { owner, admin, responder } = await team();
  const { tokens, first, second } = await workforce();
  for (const role of ['audit', 'operations', 'portfolio'])
    desk.db.run('INSERT INTO capabilities VALUES(?,?,?)', [first.userId, role, clock() + minute]);
  const office = staffPortal(desk, portfolio(ops, desk));
  const customer = management(apps, pages);
  const staff = (tab: string, index: number) =>
    office.request('http://127.0.0.1:8788/office?lang=tr&tab=' + tab, {
      headers: { cookie: 'finch-desk-local=' + tokens[index] },
    });
  const client = (path: string, raw: string) =>
    customer.request('http://localhost:8787' + path, { headers: { cookie: 'finch-account-local=' + raw } });
  async function body(response: Response, path: string) {
    assert.equal(response.status, 200, path);
    return response.text();
  }
  const base = '/workspace?id=' + one.id + '&lang=tr&tab=';
  assert.match(await body(await client('/applications', admin.raw), 'platforms'), /one\.test/u);
  assert.doesNotMatch(await (await client('/applications', responder.raw)).text(), /neighbour\.test/u);
  for (const tab of ['home', 'team', 'incident', 'settings', 'support'])
    await body(await client(base + tab, owner.raw), tab);
  assert.equal((await client(base + 'billing', owner.raw)).status, 403);
  assert.equal((await client(base + 'team', responder.raw)).status, 403);
  assert.equal((await client('/workspace?id=' + other.id, admin.raw)).status, 403);
  const ticket = ops.open(one.id, one.owner, 'Callback', 'service', 'urgent', 'en', 'Example');
  ops.claim(ticket, first.userId);
  ops.reply(ticket, 2, first.userId, true, 'note', 'Private details');
  const quote = ops.billing.quote(one.id, one.owner);
  for (const tab of ['audit', 'operations', 'portfolio', 'trial', 'seats']) {
    const text = await body(await staff(tab, 0), tab);
    assert.doesNotMatch(text, /Private details/u);
    if (tab !== 'audit') assert.ok(!text.includes(quote.invoice));
  }
  assert.match(await body(await staff('support', 0), 'support'), /Private details/u);
  assert.doesNotMatch(await body(await client(base + 'support', owner.raw), 'customer support'), /Private details/u);
  assert.ok((await body(await staff('finance', 1), 'finance')).includes(quote.invoice));
  assert.equal((await staff('finance', 0)).status, 403);
  assert.equal((await staff('trial&filter=failed', 0)).status, 422);
  assert.equal((await staff('support', 1)).status, 403);
  desk.db.run('DELETE FROM capabilities WHERE subject=? AND role=?', [second.userId, 'finance']);
  assert.equal((await staff('finance', 1)).status, 403);
});
test('J13 J14 isolate sponsor reservations and reject a downgrade when use changes after acceptance', async (t) => {
  const { billing, one, ops, activate, clock } = await setup(t);
  const { id } = await activate('sponsor.test', 'scale');
  const until = clock() + 90 * DAY_MS;
  assert.throws(() => billing.sponsor(id, 'fixture-grant', 'fixture-funder', 'fixture-funder', until));
  billing.sponsor(id, 'fixture-grant', 'fixture-funder', 'fixture-custodian', until);
  assert.throws(() => billing.quote(id, one.owner));
  assert.equal(billing.state(id).state, 'sponsored');
  assert.equal(billing.history(id).length, 0);
  const key = ref();
  assert.ok(ops.reserveMail('org-' + id, key));
  assert.ok(ops.reserveMail('org-' + id, key));
  assert.equal(ops.usage(id).email, 1);
  assert.equal(ops.usage(one.id).email, 0);
  const other = await activate('package.test', 'team');
  const offer = billing.quote(other.id, other.owner, 'launch');
  billing.accept(other.id, offer.invoice, other.owner);
  const seats = ['a', 'b', 'c'].map((s) => ops.invite(other.id, other.owner, s + '@package.test', 'viewer'));
  assert.equal(billing.simulate(other.id, offer.invoice, 'settled', 1), 'held');
  ops.reviewSeat(seats[0]!, other.owner, 'cancel');
  assert.equal(billing.simulate(other.id, offer.invoice, 'settled', 1), 'applied');
  assert.equal(billing.state(other.id).plan, 'launch');
  assert.throws(() => ops.invite(other.id, other.owner, 'fourth@package.test', 'viewer'));
});
test('J09 J14 appearance restores from a checkpoint and a bound page needs verified withdrawal', async (t) => {
  const { one, team, runtime, pages, clock, billing } = await setup(t);
  const { owner, admin } = await team();
  const id = one.id;
  pages.approve(
    id,
    admin,
    pages.propose(id, owner, 'appearance', 0, JSON.stringify({ en: 'Today', tr: 'Bugün', locale: 'tr', brand: 'Example' }))
  );
  const { scope, m } = pages.target(id);
  const config = runtime.stores.config;
  const dir = mkdtempSync(join(tmpdir(), 'finch-restore-'));
  const target = new StoreManager(createConfig({ dataDir: dir, secret: config.secret, clock }));
  t.after(() => {
    target.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const at = '2026-12-01T09:00:00Z';
  target.registry.run('INSERT INTO organizations VALUES(?,?,?)', [scope.orgId, 'Review', at]);
  target.registry.run('INSERT INTO products VALUES(?,?,?,?)', [scope.productId, scope.orgId, 'App', at]);
  target.registry.run('INSERT INTO environments VALUES(?,?,?,0,?)', [scope.envId, scope.productId, 'Restore', at]);
  runtime.archives.capture(scope.envId, true);
  runtime.archives.restore(scope.envId, target, clock() + minute);
  assert.equal(
    target
      .environment(scope.envId)
      .get<{ locale: string }>('SELECT locale FROM journey_preferences WHERE page_id=?', [scope.pageId])?.locale,
    'tr'
  );
  pages.approve(id, admin, pages.propose(id, owner, 'bind', 1, ''));
  const close = pages.propose(id, owner, 'retire', 1, '');
  assert.throws(() => pages.approve(id, admin, close));
  const custodian = new BulletinPublisher(config.bulletinDir, clock);
  t.after(() => custodian.close());
  const host = new URL(m.page.fallbackUrl).hostname;
  const main = 'http://' + m.page.hostname;
  const token = custodian.provision(host, 'operator', 'Closing', main + '/');
  custodian.publish({
    hostname: host,
    expected: 1,
    token,
    publisher: 'operator',
    withdraw: true,
    lang: 'en',
    text: 'Closed',
    nextCheck: clock() + minute,
  });
  pages.approve(id, admin, close);
  assert.equal(billing.state(id).state, 'closed');
  assert.equal((await createPublicApp(config, pages.directory).request(main + '/')).status, 404);
  assert.ok(pages.db.get('SELECT 1 FROM page_proposals WHERE request=? AND applied IS NOT NULL', [close]));
});
test('J08 J11 J12 scoped assignments, fresh actions and customer-visible versions', async (t) => {
  const { one, ops, team, advance, pages, auth } = await setup(t);
  const { responder, owner, admin } = await team();
  const id = one.id;
  assert.throws(() => ops.open(id, responder.subject, 'Invoice', 'billing', 'normal', 'tr', 'Help'));
  const key = ops.open(id, responder.subject, 'Question', 'service', 'normal', 'tr', 'Help');
  ops.claim(key, 'staff');
  ops.reply(key, 2, 'staff', true, 'note', 'Internal');
  ops.reply(key, 1, responder.subject, false, 'reply', 'Thanks');
  assert.throws(() => ops.reply(key, 1, responder.subject, false, 'reply', 'Thanks'));
  const grantee = ops.apps.accounts.account(responder.subject);
  const request = ops.invite(id, owner.subject, grantee.email, 'operator');
  assert.throws(() => ops.witness(request, 'a', 'b'));
  ops.reviewSeat(request, admin.subject, 'approve');
  ops.accept(request, grantee.id);
  assert.throws(() => pages.propose(id, responder, 'appearance', 0, '{}'));
  advance(6 * minute);
  assert.throws(() => auth.fresh(owner, ''));
});
test('J13 J16 a void frees a confirmed failed renewal and stale cancellation cannot reopen a contract', async (t) => {
  const { billing, apps, one, advance, auth } = await setup(t);
  const { id, owner } = one;
  advance(14 * DAY_MS);
  billing.reminders();
  const o = billing.quote(id, owner);
  billing.accept(id, o.invoice, owner);
  const fact: ProviderEvent = {
    event: ref(),
    transaction: ref(),
    customer: id,
    merchant: 'fixture',
    mode: 'test',
    version: 1,
    invoice: o.invoice,
    currency: 'USD',
    amount: o.amount,
    kind: 'settled',
  };
  assert.equal(billing.reconcile({ ...fact, transaction: '' }), 'held');
  assert.equal(billing.reconcile({ ...fact, amount: 1 }), 'held');
  assert.equal(billing.reconcile(fact), 'held');
  assert.equal(billing.simulate(id, o.invoice, 'settled', 1), 'applied');
  const sent: string[] = [];
  auth.flush((_id, _to, kind) => sent.push(kind));
  assert.ok(!sent.includes('trial-1'));
  assert.ok(apps.existingAgreement?.(apps.term(id).party));
  const next = billing.quote(id, owner);
  billing.accept(id, next.invoice, owner);
  assert.equal(billing.simulate(id, o.invoice, 'cancelled', 2), 'held');
  assert.equal(billing.simulate(id, next.invoice, 'failed', 1), 'applied');
  advance(30 * DAY_MS);
  assert.equal(billing.state(id).state, 'grace');
  advance(30 * DAY_MS);
  assert.equal(billing.simulate(id, next.invoice, 'settled', 2), 'held');
  assert.equal(billing.simulate(id, next.invoice, 'cancelled', 2), 'applied');
  assert.notEqual(billing.quote(id, owner).invoice, next.invoice);
});
test('J08 J14 billing-only recovery after expiry respects witness withdrawal and queued notice cleanup', async (t) => {
  const { ops, pages, one, advance, team } = await setup(t);
  const { id } = one,
    { admin, owner } = await team();
  pages.approve(id, admin, pages.propose(id, owner, 'bind', 0, ''));
  const { binding, db } = pages.target(id);
  pages.consent.enroll(
    binding!,
    'subscriber@one.test',
    { pageWide: true, keys: [], incidents: true, maintenance: false, lang: 'tr' },
    'local'
  );
  assert.ok(db.get('SELECT 1 FROM verification_challenges'));
  advance(16 * DAY_MS);
  pages.tick();
  assert.ok(!db.get('SELECT 1 FROM verification_challenges'));
  const address = ops.apps.accounts.account(admin.subject).email;
  const r = ops.invite(id, owner.subject, address, 'billing');
  ops.witness(r, 'worker-a', 'worker-b');
  ops.verifyWitness = () => false;
  assert.throws(() => ops.accept(r, admin.subject));
  ops.verifyWitness = () => true;
  ops.accept(r, admin.subject);
  assert.ok(ops.grants(id, admin.subject).includes('billing'));
  assert.throws(() => ops.invite(id, owner.subject, address, 'viewer'));
});
