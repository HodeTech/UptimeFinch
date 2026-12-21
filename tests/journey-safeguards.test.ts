import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { Database } from '../src/db/database.ts';
import { DAY_MS } from '../src/domain/time.ts';
import { service, setupLedger } from '../src/journey/applications.ts';
import { minute, ref } from '../src/journey/identity.ts';
import { management } from '../src/journey/management.ts';
import { portfolio } from '../src/journey/portfolio.ts';
import { workforce } from '../src/journey/review.ts';
import { journey } from './support/journey.ts';
import { setup } from './support/workspaces.ts';

const origin = 'http://localhost:8787';

test('Only empty stores can finish a first pairing interrupted between custody stamps', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'journey-custody-'));
  const db = new Database(join(root, 'registry.sqlite'), [], Date.now);
  const ledger = new Database(join(root, 'history.sqlite'), [], Date.now);
  t.after(() => {
    db.close();
    ledger.close();
    rmSync(root, { recursive: true, force: true });
  });
  db.exec("CREATE TABLE custody(id TEXT PRIMARY KEY); INSERT INTO custody VALUES('pending')");
  setupLedger(db, ledger);
  assert.ok(ledger.get("SELECT 1 FROM custody WHERE id='pending'"));
  db.exec('DETACH DATABASE custody_store; CREATE TABLE applications(id TEXT PRIMARY KEY)');
  ledger.exec('DELETE FROM custody');
  assert.throws(() => setupLedger(db, ledger), { status: 503 });
  assert.ok(!ledger.get('SELECT * FROM custody'));
});

test('Malformed uploads authenticate before decoding and invalid password lengths get one response', async (t) => {
  const { web, auth, register } = journey(t);
  const { token } = await register('account@sample.test');
  for (const password of ['short', 'x'.repeat(257)]) {
    for (const email of ['account@sample.test', 'unknown@sample.test'])
      await assert.rejects(auth.enter(email, password, 'local'), { status: 422 });
  }
  const malformed = (cookie: string, csrf: string) =>
    web.request(origin + '/import', {
      method: 'POST',
      headers: { cookie, origin, 'content-type': 'multipart/form-data; boundary=sample' },
      body: '--sample\r\nContent-Disposition: form-data; name="csrf"\r\n\r\n' + csrf + '\r\n',
    });
  const valid = auth.session(token).csrf;
  assert.equal((await malformed('', valid)).status, 401);
  assert.equal((await malformed('finch-account-local=' + token, 'wrong')).status, 403);
  assert.equal((await malformed('finch-account-local=' + token, valid)).status, 422);
});

test('Review assignments expire and cannot rebind to a replacement grant before sync', async (t) => {
  const { apps, desk, register, submit, workforce, advance } = journey(t);
  const { first } = await workforce();
  const a = submit((await register('review@sample.test')).owner, 'task.test');
  apps.attest(a.id, a.version, a.domain, 'fixture-party', 'fixture-lineage', 'pass');
  const proof = apps.evidence(a)!;
  desk.sync();
  desk.act(first, a.id, a.version, 'claim', '', '');
  desk.db.run('UPDATE role_grants SET id=? WHERE user_id=?', [ref(), first.userId]);
  assert.throws(() => desk.act(first, a.id, a.version, 'recommend', '', proof), { status: 403 });
  assert.throws(() => desk.act(first, a.id, a.version, 'declined', 'reason', ''), { status: 403 });
  desk.sync();
  desk.act(first, a.id, a.version, 'claim', '', '');
  advance(15 * minute);
  desk.sync();
  assert.ok(desk.db.get('SELECT 1 FROM inbox WHERE id=? AND assigned IS NULL', [a.id]));
  apps.edit(a.owner, a.id, a.version);
  desk.sync();
  assert.ok(!desk.db.get('SELECT 1 FROM inbox WHERE closed IS NULL'));
  assert.ok(!desk.db.get('SELECT 1 FROM task_search'));
  const next = submit(a.owner, a.domain);
  apps.edit(a.owner, a.id, next.version);
  desk.sync();
  assert.ok(!desk.db.get('SELECT 1 FROM inbox WHERE closed IS NULL'));
});

test('A staged measured workspace needs a fresh observer check before activation', async (t) => {
  const { apps, runtime, register, submit, advance } = journey(t);
  const { owner } = await register('sensor@sample.test');
  const a = submit(owner, 'observed.test');
  apps.edit(owner, a.id, a.version);
  const draft = apps.get(a.id);
  const manifest = JSON.parse(draft.manifest);
  manifest.components = [service('main', 'Main', 'Ana', 'traffic', '')];
  apps.save(owner, a.id, draft.version, { ...draft, manifest: JSON.stringify(manifest) }, 4);
  const b = apps.get(a.id);
  apps.submit(owner, b.id, b.version, b.digest);
  apps.attest(b.id, b.version, b.domain, 'fixture-party', 'fixture-lineage', 'pass');
  apps.approve(b.id, b.version, b.digest, apps.evidence(b)!, 'first', 'second');
  runtime.registry.addPlacementSlot('available');
  apps.db.exec("CREATE TRIGGER hold BEFORE INSERT ON terms BEGIN SELECT RAISE(ABORT,'hold'); END");
  assert.throws(() => apps.place(b.id, 'second'), /hold/u);
  apps.db.exec('DROP TRIGGER hold');
  assert.equal(apps.reserved(b.id), true);
  advance(10 * minute);
  assert.throws(() => apps.place(b.id, 'second'), { status: 409 });
  assert.equal(apps.history.get('SELECT 1 FROM consumed'), undefined);
});

test('A staged reservation cannot block the active account at renewal', async (t) => {
  const { activate, billing, apps, runtime, submit } = await setup(t);
  const a = await activate('payer.test', 'team');
  const first = billing.quote(a.id, a.owner);
  billing.accept(a.id, first.invoice, a.owner);
  assert.equal(billing.simulate(a.id, first.invoice, 'settled', 1), 'applied');
  const b = submit(a.owner, 'staged.test');
  apps.attest(b.id, b.version, b.domain, apps.term(a.id).party, b.id, 'pass');
  apps.approve(b.id, b.version, b.digest, apps.evidence(b)!, 'first', 'second');
  runtime.registry.addPlacementSlot('extension');
  apps.db.exec("CREATE TRIGGER hold BEFORE INSERT ON terms BEGIN SELECT RAISE(ABORT,'hold'); END");
  assert.throws(() => apps.place(b.id, 'second'), /hold/u);
  apps.db.exec('DROP TRIGGER hold');
  apps.reopen(b.id, b.version, 'second');
  const renewal = billing.quote(a.id, a.owner);
  billing.accept(a.id, renewal.invoice, a.owner);
  assert.equal(billing.simulate(a.id, renewal.invoice, 'settled', 1), 'applied');
  assert.equal(billing.state(a.id).source, renewal.invoice);
  assert.equal(apps.db.get('SELECT 1 FROM terms WHERE id=?', [b.id]), undefined);
});

test('A shared checkout cannot be split by sponsoring another page', async (t) => {
  const { activate, billing, ops, apps, runtime, submit, clock } = await setup(t);
  const a = await activate('first-scope.test', 'scale');
  const b = submit(a.owner, 'second-scope.test');
  apps.attest(b.id, b.version, b.domain, apps.term(a.id).party, b.id, 'pass');
  apps.approve(b.id, b.version, b.digest, apps.evidence(b)!, 'first', 'second');
  runtime.registry.addPlacementSlot('next-scope');
  apps.place(b.id, 'second');
  for (const id of [a.id, b.id]) ops.db.run("INSERT INTO memberships VALUES(?,?,'billing')", [id, a.owner]);
  const quote = billing.quote(a.id, a.owner);
  billing.accept(a.id, quote.invoice, a.owner);
  assert.throws(() => billing.sponsor(b.id, 'fixture-ref', 'fixture-owner', 'fixture-review', clock() + 30 * DAY_MS), {
    status: 409,
  });
  assert.equal(billing.simulate(a.id, quote.invoice, 'settled', 1), 'applied');
  assert.equal(billing.state(b.id).source, quote.invoice);
});

test('An additional sponsored page shares the original deadline, usage and independent bulletin', async (t) => {
  const { activate, billing, ops, apps, advance, clock, runtime, submit, session, pages } = await setup(t);
  const initial = await activate('sponsor.test', 'scale');
  const until = clock() + 64 * DAY_MS;
  billing.sponsor(initial.id, 'fixture-order', 'fixture-one', 'fixture-two', until);
  advance(DAY_MS);
  const second = submit(initial.owner, 'extra.test');
  apps.attest(second.id, second.version, second.domain, initial.id, second.id, 'pass');
  apps.approve(second.id, second.version, second.digest, apps.evidence(second)!, 'first', 'second');
  runtime.registry.addPlacementSlot('extension');
  apps.place(second.id, 'second');
  assert.equal(billing.state(second.id).state, 'sponsored');
  assert.equal(billing.state(second.id).until, until);
  assert.equal(billing.usagePeriod(initial.id), billing.usagePeriod(second.id));
  assert.equal(apps.term(initial.id).start, apps.term(second.id).start);
  assert.equal(ops.usage(initial.id).pages, 2);
  const { m, scope } = pages.target(second.id);
  const binding = apps.db.get<{ fallback_url: string }>('SELECT fallback_url FROM host_bindings WHERE page_id=?', [
    scope.pageId,
  ]);
  assert.equal(binding?.fallback_url, m.page.fallbackUrl);
  assert.equal(new URL(binding!.fallback_url).port, '8900');
  const s = await session(initial);
  const response = await management(apps, pages).request(origin + '/workspace?id=' + second.id + '&tab=settings', {
    headers: { cookie: 'finch-account-local=' + s.raw },
  });
  assert.equal(response.status, 200);
  assert.ok((await response.text()).includes(m.page.fallbackUrl));
  advance(63 * DAY_MS);
  assert.equal(billing.state(second.id).state, 'expired');
});

test('A private article and editable manifest survive failed validation', async (t) => {
  const { apps, one, pages, team } = await setup(t);
  const { owner } = await team();
  const app = management(apps, pages);
  const headers = { origin, cookie: 'finch-account-local=' + owner.raw };
  const post = (fields: Record<string, string>) =>
    app.request(origin + '/workspace', {
      method: 'POST',
      headers,
      body: new URLSearchParams({ id: one.id, revision: '0', csrf: owner.csrf, ...fields }),
    });
  const article = await post({
    action: 'article',
    key: 'main',
    report: 'new',
    stage: 'investigating',
    next: 'invalid',
    en: 'Temporary interruption',
    tr: 'Geçici kesinti',
  });
  assert.equal(article.status, 303);
  const location = article.headers.get('location')!;
  assert.match(location, /draft=.*issue=article/u);
  const draft = await app.request(new URL(location, origin), { headers });
  assert.match(await draft.text(), /Temporary interruption/u);
  const manifest = await post({ action: 'manifest', document: '{"title":"A & B"' });
  assert.equal(manifest.status, 422);
  assert.match(await manifest.text(), /A &amp; B/u);
  const immutable = JSON.parse(apps.get(one.id).manifest);
  immutable.productName = 'Invalid product';
  immutable.page.titles.en = 'Retain this title';
  const invalid = await post({ action: 'manifest', document: JSON.stringify(immutable) });
  assert.equal(invalid.status, 422);
  assert.match(await invalid.text(), /Retain this title/u);
  assert.ok(!apps.db.get('SELECT 1 FROM page_proposals'));
});

test('Witness confirmation and audit roll back together and a customer cannot reconcile another workspace', async (t) => {
  const { ops, one, desk, workforce: staff, advance, register, apps, pages } = await setup(t);
  const { first, second, tokens, code } = await staff();
  const office = workforce(desk, portfolio(ops, desk));
  const request = ops.invite(one.id, one.owner, 'viewer@one.test', 'viewer');
  const decision = (index: number, action: string) => {
    advance(minute);
    const origin = 'http://127.0.0.1:8788';
    return office.request(origin + '/office', {
      method: 'POST',
      headers: { origin, cookie: 'finch-desk-local=' + tokens[index] },
      body: new URLSearchParams({
        action,
        request,
        tab: 'seats',
        code: code(index),
        csrf: index ? second.csrf : first.csrf,
      }),
    });
  };
  assert.equal((await decision(0, 'seat-propose')).status, 303);
  assert.equal((await decision(0, 'seat-propose')).status, 409);
  ops.db.exec("CREATE TRIGGER hold BEFORE INSERT ON witnessed_seats BEGIN SELECT RAISE(ABORT,'hold'); END");
  assert.equal((await decision(1, 'seat-confirm')).status, 503);
  assert.equal(ops.pending(request).approver, null);
  assert.ok(!ops.db.get("SELECT 1 FROM journey_audit WHERE action='seat.witness'"));
  ops.db.exec('DROP TRIGGER hold');
  assert.equal((await decision(1, 'seat-confirm')).status, 303);
  const pairing = ops.pending(request).approver;
  assert.ok(pairing);
  assert.equal((await decision(1, 'seat-confirm')).status, 403);
  assert.ok(ops.verifyWitness?.(request, first.userId, second.userId));
  desk.db.run("DELETE FROM capabilities WHERE role='approve'");
  const { token } = await register('other@different.test');
  const response = await management(apps, pages).request(origin + '/applications', {
    headers: { cookie: 'finch-account-local=' + token },
  });
  assert.equal(response.status, 200);
  assert.equal(ops.pending(request).approver, pairing);
  ops.reconcileWitnesses();
  assert.equal(ops.pending(request).approver, null);
});

test('Support budgets are scoped to the actor and closed tickets leave the queue', async (t) => {
  const { one, ops, desk, workforce: staff, advance } = await setup(t);
  const { first, tokens } = await staff();
  const office = workforce(desk, portfolio(ops, desk));
  const open = () => ops.open(one.id, one.owner, 'Support', 'service', 'normal', 'en', 'Sample');
  const ticket = open();
  ops.claim(ticket, first.userId);
  ops.reply(ticket, 2, first.userId, true, 'resolve', 'Fixed');
  ops.reply(ticket, 3, first.userId, true, 'close', 'Closed');
  assert.throws(() => ops.claim(ticket, first.userId), { status: 409 });
  const queue = await office.request('http://127.0.0.1:8788/office?tab=support', {
    headers: { cookie: 'finch-desk-local=' + tokens[0] },
  });
  assert.equal(queue.status, 200);
  assert.ok(!(await queue.text()).includes(ticket));
  for (let i = 1; i < 10; i++) open();
  assert.throws(open, { status: 429 });
  advance(10 * minute);
  const active = open();
  for (let i = 1; i <= 30; i++) ops.reply(active, i, one.owner, false, 'reply', 'Update');
  assert.throws(() => ops.reply(active, 31, one.owner, false, 'reply', 'Update'), { status: 429 });
});

test('Journey retention removes old private data and preserves eligibility and active accounts', async (t) => {
  const { one, activate, ops, pages, apps, desk, register, team, advance } = await setup(t);
  const { owner, admin } = await team();
  const active = await activate('other.test', 'team');
  const draft = await register('abandoned@sample.test');
  const id = apps.create(draft.owner);
  ops.invite(active.id, active.owner, 'pending@other.test', 'admin');
  ops.open(one.id, one.owner, 'Support', 'service', 'normal', 'en', 'Sample');
  pages.approve(one.id, admin, pages.propose(one.id, owner, 'retire', 0, ''));
  desk.sync();
  advance(401 * DAY_MS);
  ops.purge();
  desk.purge();
  ops.purge();
  apps.reconcile();
  assert.equal(apps.get(one.id).manifest, '');
  assert.throws(() => apps.get(id));
  assert.throws(() => apps.accounts.account(draft.owner));
  assert.ok(!apps.accounts.account(one.owner).factor);
  assert.ok(apps.db.get('SELECT 1 FROM applicants WHERE id=? AND email IS NULL AND password IS NULL AND factor IS NULL', [one.owner]));
  assert.equal(apps.accounts.account(active.owner).email, active.email);
  for (const table of [
    'team_requests',
    'cases',
    'conversations',
    'submissions',
    'proofs',
    'account_mail',
    'journey_audit',
  ])
    assert.ok(!apps.db.get('SELECT 1 FROM ' + table), table);
  assert.ok(apps.history.get('SELECT 1 FROM consumed WHERE id=?', [one.id]));
});

test('Bulletin withdrawal promotes staged private custody and resumes after an interrupted promotion', (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'journey-bulletin-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const id = ref();
  const command = (action: string) =>
    spawnSync(
      process.execPath,
      ['--import', import.meta.resolve('tsx'), resolve('scripts/journey-bulletin.ts'), action, id],
      { cwd, encoding: 'utf8' }
    );
  const enroll = command('enroll');
  assert.equal(enroll.status, 0, enroll.stderr);
  const file = join(cwd, 'data/journey/customer/bulletin/custody', id + '.json');
  const initial = readFileSync(file, 'utf8');
  chmodSync(file, 0o644);
  assert.notEqual(command('withdraw').status, 0);
  chmodSync(file, 0o600);
  const result = command('withdraw');
  assert.equal(result.status, 0, result.stderr);
  const current = readFileSync(file, 'utf8');
  assert.equal(JSON.parse(current).version, 2);
  assert.ok(!existsSync(file + '.next'));
  renameSync(file, file + '.next');
  writeFileSync(file, initial, { mode: 0o600 });
  const recovered = command('withdraw');
  assert.equal(recovered.status, 0, recovered.stderr);
  assert.equal(readFileSync(file, 'utf8'), current);
  assert.ok(!existsSync(file + '.next'));
});
