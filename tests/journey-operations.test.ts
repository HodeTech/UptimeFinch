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
    keys: ['main'],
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
test('J13 one scoped organization payment covers two Team pages and holds changes outside the reviewed offer', async (t) => {
  const { apps, ops, activate, runtime, submit, billing, advance } = await setup(t);
  const a = await activate('first.test', 'team');
  const party = apps.term(a.id).party;
  const add = (name: string) => {
    const next = submit(a.owner, name);
    apps.attest(next.id, next.version, name, party, next.id, 'pass');
    return next;
  };
  const b = add('second.test');
  runtime.registry.addPlacementSlot('second-slot');
  apps.approve(b.id, b.version, b.digest, apps.evidence(b)!, 'worker-a', 'worker-b');
  apps.place(b.id, 'worker-b');
  assert.equal(ops.usage(a.id).pages, 2);
  assert.throws(() => billing.quote(a.id, a.owner));
  for (const id of [a.id, b.id]) ops.db.run("INSERT INTO memberships VALUES(?,?,'billing')", [id, a.owner]);
  advance(12 * DAY_MS);
  const o = billing.quote(a.id, a.owner);
  assert.throws(() => billing.quote(b.id, a.owner));
  billing.accept(a.id, o.invoice, a.owner);
  assert.throws(() => billing.cancelRenewal(a.id, o.invoice, 0, a.owner));
  assert.equal(billing.simulate(a.id, o.invoice, 'settled', 1), 'applied');
  assert.equal(billing.state(b.id).source, o.invoice);
  assert.equal(billing.state(b.id).until, billing.state(a.id).until);
  assert.equal(billing.history(b.id)[0]?.invoice, o.invoice);
  assert.equal(billing.cancellable(b.id)?.invoice, o.invoice);
  const third = add('third.test');
  assert.ok(apps.evidence(third));
  ops.reserveMail('org-' + a.id, ref());
  const renewal = billing.quote(b.id, a.owner);
  billing.accept(b.id, renewal.invoice, a.owner);
  assert.throws(() => billing.cancelRenewal(a.id, o.invoice, 1, a.owner));
  assert.equal(billing.simulate(b.id, renewal.invoice, 'settled', 1), 'applied');
  advance(20 * DAY_MS);
  assert.equal(ops.usage(b.id).email, 1);
  advance(10 * DAY_MS);
  assert.equal(ops.usage(b.id).email, 0);
  assert.equal(billing.history(a.id)[0]?.invoice, renewal.invoice);
  assert.equal(billing.cancellable(a.id)?.invoice, renewal.invoice);
  apps.attest(third.id, third.version, third.domain, party, third.id, 'pass');
  runtime.registry.addPlacementSlot('third-slot');
  apps.approve(third.id, third.version, third.digest, apps.evidence(third)!, 'worker-a', 'worker-b');
  apps.place(third.id, 'worker-b');
  assert.equal(billing.state(third.id).source, renewal.invoice);
  assert.equal(billing.state(third.id).until, billing.state(a.id).until);
  assert.equal(billing.history(third.id)[0]?.invoice, renewal.invoice);
  assert.equal(ops.usage(a.id).pages, 3);
  assert.ok(!apps.evidence(add('fourth.test')));
  assert.throws(() => billing.cancelRenewal(a.id, renewal.invoice, 1, a.owner));
  ops.db.run("INSERT INTO memberships VALUES(?,?,'billing')", [third.id, a.owner]);
  billing.cancelRenewal(a.id, renewal.invoice, 1, a.owner);
  assert.equal(billing.state(third.id).state, 'ending');
});
test('J08 stale invitations return to customer approval when customer quorum becomes available', async (t) => {
  const { ops, register, one } = await setup(t);
  const b = await register('admin-b@one.test'),
    c = await register('third-c@one.test');
  const invite = ops.invite(one.id, one.owner, 'admin-b@one.test', 'admin');
  const another = ops.invite(one.id, one.owner, 'third-c@one.test', 'responder');
  ops.verifyWitness = () => true;
  for (const key of [invite, another]) ops.witness(key, 'a', 'b');
  ops.accept(invite, b.owner);
  assert.equal(ops.pending(another).approver, null);
  ops.reviewSeat(another, b.owner, 'approve');
  ops.accept(another, c.owner);
  assert.ok(ops.grants(one.id, c.owner).includes('responder'));
});
test('J10 long edits retain private text across step-up and templates exclude stale dates and notification recipients', async (t) => {
  const { one, team, pages, apps, advance, activate } = await setup(t);
  const { responder, admin } = await team();
  const web = management(apps, pages);
  const headers = { cookie: 'finch-account-local=' + responder.raw, origin: 'http://localhost:8787' };
  const body = new URLSearchParams({
    csrf: responder.csrf,
    id: one.id,
    action: 'article',
    en: 'Investigating',
    tr: 'İnceleniyor',
    key: 'main',
    stage: 'investigating',
    report: 'new',
    revision: '0',
    next: pages.suggestedNext(),
  });
  advance(6 * minute);
  const res = await web.request('http://localhost:8787/workspace', { method: 'POST', headers, body });
  assert.equal(res.status, 303);
  const page = await web.request(new URL(res.headers.get('location')!, headers.origin).href, { headers });
  const html = await page.text();
  assert.match(html, /İnceleniyor<\/textarea>/u);
  assert.match(html, /name="fresh"/u);
  assert.equal(pages.drafts(one.id, admin.subject).length, 0);
  assert.throws(() => pages.compose(one.id, responder.subject, { en: 'one' }, true));
  const other = await activate('other.test', 'team');
  pages.db.run("INSERT INTO memberships VALUES(?,?,'publisher')", [other.id, other.owner]);
  pages.compose(other.id, other.owner, { tr: 'Hazır', next: 'stale', notify: 'yes' }, true);
  assert.deepEqual(JSON.parse(pages.drafts(other.id, other.owner)[0]!.content), { en: '', tr: 'Hazır' });
});
test('J09 interrupted approval receipt recovers from environment evidence and cannot repeat the change', async (t) => {
  const { pages, team, one } = await setup(t);
  const { owner, admin } = await team();
  const appearance = pages.propose(
    one.id,
    owner,
    'appearance',
    0,
    JSON.stringify({ brand: 'Acme', en: 'Today', tr: 'Bugün', locale: 'tr' })
  );
  pages.db.exec(
    "CREATE TEMP TRIGGER stop_receipt BEFORE UPDATE OF applied ON page_proposals BEGIN SELECT RAISE(ABORT,'fixture'); END;"
  );
  assert.throws(() => pages.approve(one.id, admin, appearance));
  pages.db.exec('DROP TRIGGER stop_receipt');
  assert.equal(pages.target(one.id).page.editorial_version, 1);
  pages.tick();
  assert.ok(pages.db.get('SELECT 1 FROM page_proposals WHERE request=? AND applied IS NOT NULL', [appearance]));
  assert.throws(() => pages.approve(one.id, admin, appearance));
  assert.equal(pages.target(one.id).page.editorial_version, 1);
});
test('J14 closed scope retains only deletion review and accepts confirmed financial void', async (t) => {
  const { pages, team, one, ops, billing, clock, submit } = await setup(t);
  const { owner, admin, responder } = await team();
  const id = one.id;
  const { db, scope } = pages.target(id);
  const key = ref();
  db.run('INSERT INTO privacy_requests VALUES(?,?,?,1,?,NULL,NULL)', [key, scope.pageId, ref(), clock()]);
  ops.db.run("INSERT INTO memberships VALUES(?,?,'privacy')", [id, responder.subject]);
  const order = billing.quote(id, one.owner);
  billing.accept(id, order.invoice, one.owner);
  pages.approve(id, admin, pages.propose(id, owner, 'retire', 0, ''));
  assert.equal(ops.seats(id), 0);
  assert.equal(ops.usage(id).pages, 0);
  assert.throws(() => ops.grants(id, responder.subject));
  assert.throws(() => pages.privacyQueue(id, admin));
  assert.equal(pages.privacyQueue(id, responder).length, 1);
  pages.reviewPrivacy(id, responder, key, 'erasure');
  assert.throws(() => pages.reviewPrivacy(id, responder, key, 'erasure'));
  assert.equal(billing.simulate(id, order.invoice, 'settled', 1), 'held');
  assert.equal(billing.simulate(id, order.invoice, 'cancelled', 1), 'applied');
  assert.equal(billing.state(id).state, 'closed');
  const party = ops.apps.term(id).party;
  assert.ok(ops.apps.existingAgreement?.(party));
  const again = submit(one.owner, 'renamed.test');
  ops.apps.attest(again.id, again.version, again.domain, party, again.id, 'pass');
  assert.equal(ops.apps.evidence(again), undefined);
  assert.throws(() => ops.apps.approve(again.id, again.version, again.digest, 'old', 'a', 'b'));
});
test('J09 two independent dynamic readers retain separate reviewed service names, locale and headlines', async (t) => {
  const { pages, runtime, team, one, activate, session, advance } = await setup(t);
  const second = await activate('additional.test');
  const { owner, admin } = await team();
  const other = await session(second);
  for (const [actor, role] of [
    [admin.subject, 'admin'],
    [admin.subject, 'publisher'],
    [other.subject, 'publisher'],
    [other.subject, 'responder'],
  ])
    pages.db.run('INSERT INTO memberships VALUES(?,?,?)', [second.id, actor!, role!]);
  const reader = createPublicApp(runtime.stores.config, pages.directory, pages.consent, pages.readLocale);
  for (const [id, user, title] of [
    [one.id, owner, 'Garden'],
    [second.id, other, 'Forest'],
  ] as const) {
    const m = pages.presentation(id);
    const payload = () => JSON.stringify({ brand: title, locale: 'en', ...m.page.titles, document: JSON.stringify(m) });
    m.components[0]!.labels.en = title + ' search';
    m.page.titles.en = title + ' status';
    const p = pages.propose(id, user, 'appearance', 0, payload());
    m.components[0]!.key = 'replacement';
    assert.throws(() => pages.propose(id, user, 'appearance', 0, payload()));
    pages.approve(id, admin, p);
    pages.approve(id, admin, pages.propose(id, user, 'bind', 1, ''));
  }
  advance(minute);
  pages.tick();
  for (const [id, self, otherName] of [
    [one.id, 'Garden', 'Forest'],
    [second.id, 'Forest', 'Garden'],
  ] as const) {
    const html = await (await reader.request('http://' + pages.target(id).m.page.hostname + '/')).text();
    assert.ok(html.includes(self + ' search') && html.includes(self + ' status'));
    assert.ok(!html.includes(otherName));
  }
});
test('J09 delayed first binding does not publish after entitlement expires', async (t) => {
  const { pages, runtime, team, one, advance } = await setup(t);
  const { owner, admin } = await team();
  const p = pages.propose(one.id, owner, 'bind', 0, '');
  const publish = t.mock.method(runtime.projector, 'publish', () => {
    throw new Error('fixture interruption');
  });
  assert.throws(() => pages.approve(one.id, admin, p));
  publish.mock.restore();
  advance(16 * DAY_MS);
  pages.tick();
  assert.ok(!pages.target(one.id).binding);
});
test('J10 affected services survive draft, language switch, review, publication and correction', async (t) => {
  const { one, pages, apps, runtime, team } = await setup(t, true);
  const { owner, admin, responder } = await team();
  const id = one.id;
  pages.approve(id, admin, pages.propose(id, owner, 'bind', 0, ''));
  const web = management(apps, pages);
  const headers = { cookie: 'finch-account-local=' + responder.raw, origin: 'http://localhost:8787' };
  const body = new URLSearchParams({
    csrf: responder.csrf,
    id,
    action: 'save',
    en: 'Checking services',
    tr: 'Hizmetler inceleniyor',
    key: 'main',
    stage: 'investigating',
    report: 'new',
    revision: '0',
    next: pages.suggestedNext(),
  });
  body.append('key', 'search');
  const post = () => web.request(headers.origin + '/workspace?lang=tr', { method: 'POST', headers, body });
  const saved = await post();
  assert.equal(saved.status, 303);
  const url = new URL(saved.headers.get('location')!, headers.origin);
  const html = await (await web.request(url.href, { headers })).text();
  assert.match(html, /Etkilenen hizmetler/u);
  assert.match(html, /value="main" checked/u);
  assert.match(html, /value="search" checked/u);
  const href = html.match(/<a lang="en" href="([^"]+)"/u)?.[1];
  assert.ok(href);
  const alternate = new URL(href.replaceAll('&amp;', '&'), url);
  assert.equal(alternate.searchParams.get('draft'), url.searchParams.get('draft'));
  const switched = await (await web.request(alternate.href, { headers })).text();
  assert.match(switched, /Affected services/u);
  assert.match(switched, /value="main" checked/u);
  assert.match(switched, /value="search" checked/u);
  assert.match(switched, /Search <small>search/u);
  assert.match(switched, /Hizmetler inceleniyor<\/textarea>/u);
  assert.match(switched, /Checking services<\/textarea>/u);
  body.set('action', 'article');
  assert.equal((await post()).status, 303);
  const p = pages.db.get<{ request: string; payload: string }>(
    "SELECT request,payload FROM page_proposals WHERE kind='article' AND id=?",
    [id]
  )!;
  const item: Article = JSON.parse(p.payload);
  assert.deepEqual(item.keys, ['main', 'search']);
  for (const keys of [[], ['main', 'main'], ['main', 'other']])
    assert.throws(() => pages.propose(id, responder, 'article', 0, JSON.stringify({ ...item, keys })));
  const preview = await web.request(headers.origin + '/workspace?id=' + id, {
    headers: { cookie: 'finch-account-local=' + admin.raw },
  });
  assert.match(await preview.text(), /\(main\), Search \(search\)/u);
  pages.approve(id, admin, p.request);
  pages.tick();
  const binding = pages.target(id).binding!;
  for (const lang of ['en', 'tr'] as const) {
    const [entry] = runtime.snapshots.read(binding, lang).history.updates;
    assert.deepEqual(entry?.keys, item.keys);
    assert.equal(entry?.text, item[lang]);
  }
  const timeline = await (await web.request(url.href, { headers })).text();
  assert.match(timeline, /#1 · Hizmetler inceleniyor · [^<]+ \+1 · [^<]+<\/option>/u);
  assert.match(timeline, /<article>#1 · İnceleniyor/u);
  assert.match(timeline, /<label lang="tr">Türkçe<textarea/u);
  assert.match(timeline, /<label lang="en">English<textarea/u);
  const correction = { ...item, source: 1, en: 'Corrected', tr: 'Düzeltildi' };
  body.set('report', item.report);
  body.set('source', '1');
  body.set('revision', '2');
  body.set('en', correction.en);
  body.set('tr', correction.tr);
  body.set('key', 'search');
  const blocked = await post();
  assert.equal(blocked.status, 303);
  const recovered = new URL(blocked.headers.get('location')!, headers.origin);
  assert.equal(recovered.searchParams.get('issue'), 'notice');
  const recoverHtml = await (await web.request(recovered.href, { headers })).text();
  assert.match(recoverHtml, /Taslak kaydedildi. İlk hizmet seçimini/u);
  assert.match(recoverHtml, /Düzeltildi<\/textarea>/u);
  assert.match(recoverHtml, /<details open><summary>Bakım/u);
  assert.match(recoverHtml, /value="search" checked/u);
  assert.doesNotMatch(recoverHtml, /value="main" checked/u);
  const pending = () =>
    pages.db.get<{ request: string }>(
      "SELECT request FROM page_proposals WHERE kind='article' AND id=? AND applied IS NULL",
      [id]
    );
  assert.equal(pending(), undefined);
  body.append('key', 'main');
  assert.equal((await post()).status, 303);
  const review = await (
    await web.request(headers.origin + '/workspace?lang=tr&id=' + id, {
      headers: { cookie: 'finch-account-local=' + admin.raw },
    })
  ).text();
  assert.match(review, /Düzeltilen sürüm #1/u);
  assert.match(review, /Önceki hizmetler · [^<]+ \(main\), Arama \(search\)/u);
  assert.match(review, /Önerilen hizmetler · Arama \(search\), [^<]+ \(main\) · İnceleniyor/u);
  pages.approve(id, admin, pending()!.request);
  pages.tick();
  for (const lang of ['en', 'tr'] as const) {
    const amendment = runtime.snapshots.read(binding, lang).history.updates.find((u) => u.correctionOf === 1);
    assert.deepEqual(amendment?.keys, [...item.keys].reverse());
    assert.equal(amendment?.text, correction[lang]);
  }
});
test('J10 empty selection returns to a recoverable draft and in-flight single-service decisions still work', async (t) => {
  const { one, pages, apps, team } = await setup(t, true);
  const { admin, responder } = await team();
  const { id } = one;
  const web = management(apps, pages);
  const headers = { cookie: 'finch-account-local=' + responder.raw, origin: 'http://localhost:8787' };
  const body = new URLSearchParams({
    csrf: responder.csrf,
    id,
    action: 'article',
    en: 'In progress',
    tr: 'İnceleniyor',
    stage: 'investigating',
    report: 'new',
    revision: '0',
    next: pages.suggestedNext(),
  });
  const res = await web.request(headers.origin + '/workspace?lang=tr', { method: 'POST', headers, body });
  assert.equal(res.status, 303);
  const url = new URL(res.headers.get('location')!, headers.origin);
  assert.equal(url.hash, '#services');
  const page = await (await web.request(url.href, { headers })).text();
  assert.match(page, /role="alert" id="service-help">Taslak kaydedildi/u);
  assert.match(page, /İnceleniyor<\/textarea>/u);
  assert.doesNotMatch(page, /name="key" value="[^"]+" checked/u);
  assert.equal(pages.db.get("SELECT request FROM page_proposals WHERE kind='article' AND id=?", [id]), undefined);
  const legacy = {
    key: 'search',
    en: 'In progress',
    tr: 'İnceleniyor',
    stage: 'investigating',
    report: ref(),
    next: pages.suggestedNext(),
    notify: false,
  };
  const draft = pages.compose(id, responder.subject, { key: legacy.key, en: legacy.en, tr: legacy.tr }, false);
  const previous = await (
    await web.request(headers.origin + '/workspace?tab=incident&id=' + id + '&draft=' + draft, { headers })
  ).text();
  assert.match(previous, /value="search" checked/u);
  assert.doesNotMatch(previous, /value="main" checked/u);
  const request = ref();
  pages.db.run("INSERT INTO page_proposals VALUES(?,?,?,'article',?,0,?,NULL)", [
    request,
    id,
    responder.subject,
    JSON.stringify({ ...legacy, audience: JSON.stringify([null, null]) }),
    pages.ops.now + minute,
  ]);
  const review = await web.request(headers.origin + '/workspace?lang=tr&id=' + id, {
    headers: { cookie: 'finch-account-local=' + admin.raw },
  });
  assert.equal(review.status, 200);
  assert.match(await review.text(), /Arama \(search\)/u);
  pages.approve(id, admin, request);
  const env = pages.target(id);
  assert.equal(
    env.db.get<{ keys_json: string }>('SELECT keys_json FROM updates WHERE page_id=? AND revision=1', [env.scope.pageId])
      ?.keys_json,
    '["search"]'
  );
});
test('J10 a full service set and two maximal quoted translations fit private draft recovery', async (t) => {
  const { one, pages, team } = await setup(t);
  const { responder } = await team();
  const text = 'A "test". '.repeat(100);
  const input = {
    keys: Array.from({ length: 50 }, (_, i) => 's' + String(i).padStart(63, '0')),
    en: text,
    tr: text,
    stage: 'investigating',
    next: pages.suggestedNext(),
    source: '1',
    report: ref(),
  };
  pages.compose(one.id, responder.subject, input, false);
  assert.deepEqual(JSON.parse(pages.drafts(one.id, responder.subject)[0]!.content), input);
  assert.throws(() => pages.compose(one.id, responder.subject, { ...input, next: 'a'.repeat(17000) }, false));
});
test('J10 limits report choices to the timeline page and preserves an older draft selection', async (t) => {
  const { one, pages, apps, team, advance } = await setup(t, true);
  const { admin, responder } = await team();
  const { id } = one;
  const first = ref();
  const reports = Array.from({ length: 13 }, () => ref());
  for (let index = 0; index < 26; index++) {
    if (index === 15) advance(minute);
    const item: Article = {
      report: index === 0 ? first : reports[Math.floor((index - 1) / 2)]!,
      stage: 'investigating',
      keys: ['main', 'search'],
      en: 'Issue ' + index,
      tr: 'Olay ' + index,
      next: pages.suggestedNext(),
      notify: false,
    };
    pages.approve(id, admin, pages.propose(id, responder, 'article', 2 * index, JSON.stringify(item)));
  }
  const draft = pages.compose(id, responder.subject, { report: first, keys: ['main', 'search'], tr: 'Düzeltme' }, false);
  const web = management(apps, pages);
  const url = 'http://localhost:8787/workspace?id=' + id + '&lang=tr&tab=incident';
  const choices = async (query: string) => {
    const response = await web.request(url + query, { headers: { cookie: 'finch-account-local=' + responder.raw } });
    assert.equal(response.status, 200);
    const html = await response.text();
    const options = html.match(/<select name="report">([\s\S]+?)<\/select>/u)?.[1];
    assert.ok(options);
    return options;
  };
  const recent = await choices('');
  assert.equal(recent.match(/<option /gu)?.length, 14);
  assert.ok(!recent.includes(first));
  assert.ok((await choices('&page=2')).includes(first));
  const restored = await choices('&draft=' + draft);
  assert.ok(restored.includes('value="' + first + '" selected'));
  assert.equal(restored.match(/<option /gu)?.length, 15);
});

test('J09 approve a second translation without shortening the existing v1 titles or labels', async (t) => {
  const { pages, one, team } = await setup(t);
  const { owner, admin } = await team();
  const { id } = one;
  for (const version of [0, 1]) {
    const m = pages.presentation(id);
    if (version === 0) {
      m.page.titles.en = 'T'.repeat(240);
      m.components[0]!.labels.en = 'S'.repeat(240);
    } else {
      m.components[0]!.labels.tr = 'Arama';
    }
    const payload = (brand: string) =>
      JSON.stringify({ brand, locale: 'tr', ...m.page.titles, document: JSON.stringify(m) });
    assert.throws(() => pages.propose(id, owner, 'appearance', version, payload('a'.repeat(65))));
    pages.approve(id, admin, pages.propose(id, owner, 'appearance', version, payload('Example')));
  }
  const result = pages.presentation(id);
  assert.equal(result.page.titles.en, 'T'.repeat(240));
  assert.deepEqual(result.components[0]!.labels, { en: 'S'.repeat(240), tr: 'Arama' });
});
