import { strict as assert } from 'node:assert';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { day, minute, Store } from '../src/release/core.ts';
import { publishOne, refreshOne } from '../src/release/publication.ts';
import { invalidate } from '../src/release/reader-data/blocks-writer.ts';
import { validateTerms } from '../src/release/operations/terms.ts';
import { reminderWork, reminders, term, validateDecisions } from '../src/release/operations/deadlines.ts';
import { Continuity, exitScope } from '../src/release/operations/continuity.ts';
import { release } from './support/release.ts';
import { hidden } from './support/admissions.ts';
const domain = 'example.com',
  host = 'status.example.com';
const path = '/portfolio?domain=' + domain;
async function fixture(t: TestContext) {
  const env = release(t, true);
  const { store, signIn, staff } = env;
  for (const member of staff) member.roles.push('terms');
  const owner = await signIn('management', 'owner@one.test');
  const other = await signIn('management', 'other@one.test');
  const first = await signIn('admin', 'alice@one.test');
  const second = await signIn('admin', 'bo@two.test');
  const { db, now } = store;
  const cap = now + 15 * day;
  store.config.hosts = [host];
  store.config.prove = async () => true;
  db.run('INSERT INTO trial_history VALUES(?,?,?)', ['lineage', domain, now]);
  db.run('INSERT INTO platforms VALUES(?,?,?,?,?)', [domain, owner.principal, 'launch', cap, cap]);
  db.run(
    `INSERT INTO pages(id,owner,domain,host,settings,state,proof,updated,verified,dirty)
 VALUES('ready',?,?,?,?, 'active','proof',?,?,1)`,
    [
      owner.principal,
      domain,
      host,
      JSON.stringify({
        version: 1,
        host,
        title: 'Status',
        plan: 'launch',
        color: 'forest',
        languages: ['en'],
        primary: 'en',
        services: ['API'],
      }),
      now,
      now,
    ]
  );
  const dir = mkdtempSync(join(tmpdir(), 'uf-continuity-'));
  store.invalidateProjection = (h) => invalidate(dir, h);
  const ledgerPath = join(dir, 'witness.sqlite');
  const ledger = new Continuity(store, ledgerPath, true);
  t.after(() => {
    ledger.db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const proposal = (deadline: number, version = '1') => ({
    domain,
    version,
    action: 'propose',
    deadline: new Date(deadline).toISOString(),
    reason: 'Scheduled end correction',
  });
  const propose = async (deadline: number, version = '1') => {
    const request = proposal(deadline, version);
    for (let i = 0; i < 2; i++) assert.equal((await first.post('/portfolio', request)).status, 303);
    const review = await second.get(path);
    assert.equal(review.status, 200);
    return { domain, action: 'confirm', proposal: hidden(await review.text(), 'proposal') };
  };
  return { ...env, db, ledger, ledgerPath, dir, owner, other, first, second, proposal, propose, cap };
}
test('Only two current trial managers can shorten and restore the same term within 360 hours', async (t) => {
  const { store, owner, first, second, other, db, cap, proposal, propose } = await fixture(t);
  assert.equal((await other.get(path)).status, 403);
  assert.doesNotMatch(await (await other.get('/portfolio')).text(), /example\.com/);
  for (const filter of ['active', 'soon', 'expired', 'closed', 'all'])
    assert.equal((await owner.get('/portfolio?filter=' + filter)).status, 200);
  assert.equal((await owner.post('/portfolio', proposal(cap - day))).status, 404);
  const change = await propose(cap - day);
  assert.equal((await first.post('/portfolio', change)).status, 403);
  assert.equal((await second.post('/portfolio', change)).status, 303);
  assert.equal((await second.post('/portfolio', change)).status, 409);
  const receipt = await (await owner.get(path + '&zone=America/New_York')).text();
  for (const value of ['Scheduled end correction', 'UTC', 'America/New_York']) assert.ok(receipt.includes(value));
  assert.equal(term(store, domain).until, cap - day);
  const restore = await propose(cap, '2');
  assert.equal((await second.post('/portfolio', restore)).status, 303);
  assert.equal(term(store, domain).until, cap);
  assert.equal((await first.post('/portfolio', proposal(cap + 1000, '3'))).status, 422);
  assert.equal((await first.post('/portfolio', proposal(cap - day, '1'))).status, 409);
  assert.equal(db.all('SELECT 1 FROM term_decision').length, 2);
  assert.equal(db.all('SELECT 1 FROM term_notice').length, 2);
  assert.equal(db.all('SELECT 1 FROM term_reminder WHERE version<>3').length, 0);
  validateTerms(db.raw);
  validateDecisions(db.raw);
  db.run('UPDATE platform_term SET version=1');
  assert.throws(() => validateDecisions(db.raw));
});
test('A terminated first vote and a lapsed proposed end cannot be confirmed', async (t) => {
  const { store, first, second, advance, propose, cap } = await fixture(t);
  const ended = await propose(store.now + minute);
  advance(minute);
  assert.equal((await second.post('/portfolio', ended)).status, 422);
  const stale = await propose(cap - day);
  await first.post('/logout', {});
  assert.equal((await second.post('/portfolio', stale)).status, 403);
  assert.equal(term(store, domain).until, cap);
});
test('Milestones are deduplicated by claim, discard superseded revisions and never revive at expiry', async (t) => {
  const { db, store, advance, signIn, cap, proposal } = await fixture(t);
  assert.equal(reminderWork(store), 'idle');
  advance(8 * day);
  db.run('INSERT INTO term_reminder VALUES(?,0,7,?)', [domain, store.now - 1]);
  assert.equal(reminderWork(store), 'obsolete');
  assert.equal(reminderWork(store), 'recorded');
  reminders(store, domain);
  assert.equal(reminderWork(store), 'idle');
  advance(6 * day);
  assert.equal(reminderWork(store), 'obsolete');
  assert.equal(reminderWork(store), 'recorded');
  advance(day);
  const later = await signIn('admin', 'alice@one.test');
  assert.equal((await later.post('/portfolio', proposal(cap + 1000))).status, 409);
  assert.equal(reminderWork(store), 'idle');
});
test('Grace is bounded by the latest proof, never creates new host authority and stops exactly at the boundary', async (t) => {
  const { db, store, dir, cap, advance } = await fixture(t);
  advance(15 * day - minute);
  db.run('UPDATE pages SET verified=?', [store.now]);
  assert.equal(publishOne(store, dir), true);
  const file = join(dir, host + '.json');
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).expires, cap + day - minute);
  advance(11 * minute);
  assert.equal(await refreshOne(store), 'verified');
  assert.equal(publishOne(store, dir), true);
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).expires, cap + day);
  advance(day - 10 * minute);
  assert.equal(await refreshOne(store), 'idle');
  db.run('UPDATE pages SET dirty=1');
  assert.equal(publishOne(store, dir), true);
  assert.equal(existsSync(file), false);
});
test('A pending DNS check cannot create authority at expiry or renew a lapsed proof during grace', async (t) => {
  const { db, store, dir, advance, cap } = await fixture(t);
  advance(15 * day - 1);
  let checks = 0;
  store.config.prove = async () => {
    checks++;
    advance(1);
    return true;
  };
  for (const proof of [0, cap - day + 1]) {
    db.run('UPDATE pages SET verified=?,checked=0,dirty=1', [proof]);
    assert.equal(await refreshOne(store), 'idle');
    assert.equal(db.get<{ verified: number }>('SELECT verified FROM pages')!.verified, proof);
    assert.equal(publishOne(store, dir), true);
    assert.equal(existsSync(join(dir, host + '.json')), false);
  }
  assert.equal(checks, 2);
});
test('Withdrawal survives an interrupted purge and restore to the checkpoint taken before the closure', async (t) => {
  const { owner, other, first, store, db, dir, ledger, ledgerPath } = await fixture(t);
  const file = join(dir, host + '.json');
  publishOne(store, dir);
  const closed = '/retirement?domain=' + domain;
  const request = { domain, scope: exitScope(store, domain), confirm: domain, action: 'request' };
  assert.equal((await other.post('/retirement', request)).status, 403);
  assert.equal((await owner.post('/retirement', request)).status, 303);
  assert.match(await (await owner.get(closed)).text(), /Awaiting approval/);
  assert.match(await (await first.get('/retirement')).text(), /example\.com/);
  const reference = hidden(await (await first.get(closed)).text(), 'reference');
  const snapshot = join(dir, 'before.sqlite');
  db.run('VACUUM INTO ?', [snapshot]);
  let stopped = true;
  store.invalidateProjection = (h) => {
    if (stopped) throw new Error('interrupted purge');
    invalidate(dir, h);
  };
  const confirm = { ...request, reference, action: 'confirm' };
  assert.equal((await first.post('/retirement', confirm)).status, 503);
  assert.equal(ledger.db.all('SELECT 1 FROM retirement').length, 1);
  assert.equal(ledger.paused, true);
  stopped = false;
  assert.equal((await first.post('/retirement', confirm)).status, 303);
  assert.equal(existsSync(file), false);
  assert.equal(ledger.paused, false);
  assert.equal((await owner.get('/page?id=ready')).status, 401);
  assert.match(await (await first.get(closed)).text(), /Retention review/);
  validateDecisions(db.raw);
  validateTerms(db.raw);
  assert.equal(ledger.blocked(domain, 'other'), true);
  assert.equal(ledger.blocked('new.example.org', 'lineage'), true);
  const old = new Store(snapshot, store.config, store.clock);
  t.after(() => old.db.close());
  old.invalidateProjection = (h) => invalidate(dir, h);
  assert.throws(() => new Continuity(old, join(dir, 'missing.sqlite'), true));
  const restored = new Continuity(old, ledgerPath);
  t.after(() => restored.db.close());
  restored.reconcile();
  assert.equal(old.db.all('SELECT 1 FROM exit_receipt').length, 1);
  assert.equal(await refreshOne(old), 'idle');
  assert.throws(() => old.db.run('UPDATE pages SET verified=?', [store.now]));
  assert.equal(old.db.all('SELECT 1 FROM trial_history').length, 1);
  validateDecisions(old.db.raw);
});
