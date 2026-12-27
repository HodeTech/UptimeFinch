import { edition } from '../src/release/hodeconnect/content.ts';
import { operationsMail } from './support/hodeconnect.ts';
import { eligible as mailEligible } from '../src/release/hodeconnect/intent.ts';
import { strict as assert } from 'node:assert';
import { execFileSync } from 'node:child_process';
import { closeRestricted, reconcileRestricted, withdraw } from '../src/release/restricted/storage.ts';
import { copyFileSync, mkdirSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { day, minute, Store } from '../src/release/core.ts';
import { getPage, publishOne, refreshOne } from '../src/release/publication.ts';
import { invalidate } from '../src/release/reader-data/blocks-writer.ts';
import { validateTerms } from '../src/release/operations/terms.ts';
import { reminderWork, reminders, term, validateDecisions } from '../src/release/operations/deadlines.ts';
import { Continuity, exitScope } from '../src/release/operations/continuity.ts';
import { release } from './support/release.ts';
import { hidden } from './support/admissions.ts';
const domain = 'example.com',
  host = 'status.example.com';
const path = '/portfolio?domain=' + domain;
async function fixture(t: TestContext, limited = false) {
  const env = release(t, true);
  const { store, signIn } = env;
  for (const member of store.config.staff) {
    if (limited && member.roles.includes('operations')) continue;
    member.roles.push('terms');
    member.reviewDomains = [domain];
  }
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
  const redeem = async (kind: 'percent' | 'days') => {
    db.run("INSERT INTO promotions VALUES('promo','use',?,'trial',?,1,NULL,NULL,?,?,1,1,1,NULL,NULL)", [
      store.hash('code', 'local'),
      kind,
      store.now,
      store.now + day,
    ]);
    const page = { id: 'ready', version: String(getPage(store, 'ready').r.version) };
    const preview = await owner.post('/redeem', { ...page, action: 'preview', code: 'local' });
    assert.equal(preview.status, 200);
    const html = await preview.text();
    return owner.post('/redeem', {
      ...page,
      action: 'apply',
      promotion: hidden(html, 'promotion'),
      stamp: hidden(html, 'stamp'),
      at: hidden(html, 'at'),
    });
  };
  return { ...env, db, ledger, ledgerPath, dir, owner, other, first, second, proposal, propose, redeem, cap };
}
test('Only the latest confirmed term change is eligible for HodeConnect delivery', async (t) => {
  const { store, second, propose, cap } = await fixture(t);
  const mail = operationsMail(store);
  const change = await propose(cap - day);
  assert.equal(mail().length, 0);
  assert.equal((await second.post('/portfolio', change)).status, 303);
  assert.deepEqual(mail().map((j) => j.edition), [edition('term-correction')]);
  assert.ok(mailEligible(store, mail()[0]!));
  const restore = await propose(cap, '2');
  assert.equal((await second.post('/portfolio', restore)).status, 303);
  assert.deepEqual(mail().map((j) => mailEligible(store, j)), [false, true]);
});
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
test('A discount preserves the corrected trial deadline and its reminders across reconciliation', async (t) => {
  const { store, cap, db, first, second, proposal, propose, advance, redeem, ledger } = await fixture(t);
  assert.equal((await second.post('/portfolio', await propose(cap - day))).status, 303);
  assert.equal((await redeem('percent')).status, 303);
  assert.equal((await first.post('/portfolio', proposal(cap, '2'))).status, 409);
  assert.equal(term(store, domain).until, cap - day);
  advance(7 * day);
  assert.equal(reminderWork(store), 'recorded');
  ledger.reconcile();
  advance(4 * day);
  assert.equal(reminderWork(store), 'recorded');
  assert.equal(db.all("SELECT 1 FROM term_notice WHERE reference LIKE 'days/%'").length, 2);
  validateTerms(db.raw);
  validateDecisions(db.raw);
});
test('Campaign service days supersede pending trial reminders even after reconciliation', async (t) => {
  const { store, cap, advance, redeem, ledger } = await fixture(t);
  assert.equal((await redeem('days')).status, 303);
  assert.equal(term(store, domain).until, cap + day);
  advance(8 * day);
  assert.equal(reminderWork(store), 'obsolete');
  ledger.reconcile();
  advance(4 * day);
  assert.equal(reminderWork(store), 'idle');
});
test('A discount during grace leaves an existing publication and its proof deadline unchanged', async (t) => {
  const { store, dir, second, propose, advance, redeem } = await fixture(t);
  const verified = store.now;
  assert.equal((await second.post('/portfolio', await propose(verified + minute))).status, 303);
  assert.equal(publishOne(store, dir), true);
  const file = join(dir, host + '.json');
  const snapshot = readFileSync(file, 'utf8');
  advance(2 * minute);
  assert.equal((await redeem('percent')).status, 303);
  assert.equal(getPage(store, 'ready').r.verified, verified);
  assert.equal(publishOne(store, dir), false);
  assert.equal(readFileSync(file, 'utf8'), snapshot);
});
for (const kind of ['percent', 'days'] as const)
  test(`Only a service extension can restore publication at expiry (${kind})`, async (t) => {
    const { store, db, dir, second, propose, advance, redeem } = await fixture(t);
    const deadline = store.now + minute;
    assert.equal((await second.post('/portfolio', await propose(deadline))).status, 303);
    advance(minute);
    db.run('UPDATE pages SET verified=0');
    assert.equal(await refreshOne(store), 'idle');
    assert.equal((await redeem(kind)).status, 303);
    const extended = kind === 'days';
    assert.equal(getPage(store, 'ready').r.verified, extended ? store.now : 0);
    assert.equal(term(store, domain).until, extended ? deadline + day : deadline);
    assert.equal(publishOne(store, dir), true);
    assert.equal(existsSync(join(dir, host + '.json')), extended);
    validateTerms(db.raw);
    validateDecisions(db.raw);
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
test('A hold arriving during DNS proof blocks writeback', async (t) => {
  const { store, db, advance } = await fixture(t);
  advance(11 * minute);
  const previous = db.get('SELECT verified,checked FROM pages');
  store.config.prove = async () => {
    store.onHold = () => true;
    return true;
  };
  assert.equal(await refreshOne(store), 'idle');
  assert.equal(store.onHold(), true);
  assert.deepEqual(db.get('SELECT verified,checked FROM pages'), previous);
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

test('A scoped reviewer sees retention deadlines only for their own domains', async (t) => {
  const { first, store, db, signIn, second, advance } = await fixture(t);
  const now = store.now;
  db.run('UPDATE platform_term SET retired=? WHERE domain=?', [now, domain]);
  db.run("INSERT INTO exit_receipt VALUES(?,'retired-ref',?,?,'digest')", [domain, now, now + 30 * day]);
  const queue = await (await first.get('/retirement')).text();
  assert.ok(queue.includes(new Date(now + 30 * day).toISOString()));
  assert.match(queue, /example\.com/u);
  const peer = store.config.staff[1]!;
  peer.reviewDomains = [];
  advance(minute);
  const unassigned = await signIn('admin', peer.email, '', second.key);
  assert.equal((await unassigned.get('/retirement?domain=' + domain)).status, 403);
  assert.doesNotMatch(await (await unassigned.get('/retirement')).text(), /example\.com/u);
});

test('A missing independent write rolls back term and custody decisions before a response', async (t) => {
  const { ledger, db, store, first, second, owner, cap, propose, dir, ledgerPath } = await fixture(t);
  const proposal = await propose(cap - day);
  const file = join(dir, host + '.json');
  assert.equal(publishOne(store, dir), true);
  assert.ok(existsSync(file));
  db.run('UPDATE pages SET retry=?', [cap]);
  const prior = join(dir, 'prior.sqlite');
  db.run('VACUUM INTO ?', [prior]);
  ledger.db.exec('PRAGMA query_only=ON');
  assert.equal((await second.post('/portfolio', proposal)).status, 503);
  assert.equal(term(store, domain).until, cap);
  assert.equal(db.get('SELECT 1 FROM term_decision'), undefined);
  assert.equal(existsSync(file), false);
  assert.ok(db.get("SELECT 1 FROM pages WHERE id='ready' AND dirty=1 AND retry=0"));
  assert.equal(publishOne(store, dir), true);
  assert.ok(existsSync(file));
  assert.equal((await owner.post('/account', { action: 'terminate' })).status, 503);
  assert.equal((await owner.get('/account')).status, 200);
  ledger.db.exec('PRAGMA query_only=OFF');
  assert.equal((await second.post('/portfolio', proposal)).status, 303);
  assert.equal(existsSync(file), false);
  const old = new Store(prior, store.config, store.clock);
  t.after(() => old.db.close());
  assert.throws(() => new Continuity(old, ledgerPath));
  assert.equal((await first.get(path)).status, 200);
});

test('Checkpoint captures a consistent platform and both witnesses, and refuses stale withdrawals', async (t) => {
  const { store, dir } = await fixture(t);
  const source = join(dir, 'writer'),
    output = join(dir, 'checkpoint'),
    custody = join(dir, 'ledger');
  for (const path of [source, output, custody]) mkdirSync(path, { mode: 0o700 });
  const path = join(source, 'platform.sqlite'),
    ledgerFile = join(custody, 'continuity.sqlite');
  const local = new Store(path, store.config, store.clock);
  const ledger = new Continuity(local, ledgerFile, true);
  reconcileRestricted(local);
  const helper = readFileSync('infra/release/snapshot.py', 'utf8')
    .replaceAll('/var/lib/uf-writer/platform.sqlite', path)
    .replaceAll('/var/lib/uf-customer-ledger', custody);
  try {
    execFileSync('python3', ['-I', '-c', helper], { cwd: output, timeout: 10000 });
    for (const file of ['platform', 'restricted', 'continuity']) assert.ok(existsSync(join(output, file + '.sqlite')));
    withdraw(local, 'binding', 'removed');
  } finally {
    closeRestricted(local);
    ledger.db.close();
    local.db.close();
  }
  copyFileSync(join(output, 'restricted.sqlite'), join(source, 'restricted.sqlite'));
  const restored = new Store(path, store.config, store.clock);
  const current = new Continuity(restored, ledgerFile);
  try {
    assert.throws(() => reconcileRestricted(restored));
  } finally {
    current.db.close();
    restored.db.close();
  }
});

test('Rollback preserves the transaction error and repairs projections even if the witness and another repair fail', async (t) => {
  const { store, db, dir, ledger } = await fixture(t);
  assert.equal(publishOne(store, dir), true);
  db.run('UPDATE pages SET retry=?', [store.now + day]);
  ledger.db.exec("CREATE TRIGGER refuse_proof BEFORE INSERT ON aborted BEGIN SELECT RAISE(ABORT,'proof failed'); END");
  let attempted = 0;
  assert.throws(
    () =>
      db.transaction(() => {
        db.afterRollback(() => {
          attempted++;
          throw new Error('repair failed');
        });
        db.exec(`PRAGMA defer_foreign_keys=ON;
          UPDATE account_state SET generation=generation+1;
          UPDATE pages SET verified=0;
          INSERT INTO team_scope VALUES ('missing',1)`);
      }),
    /FOREIGN KEY/u
  );
  assert.equal(ledger.paused, true);
  assert.equal(attempted, 1);
  assert.equal(existsSync(join(dir, host + '.json')), false);
  assert.ok(db.get("SELECT 1 FROM pages WHERE id='ready' AND dirty=1 AND retry=0"));
  const original = new Error('no confirmed rollback');
  assert.throws(
    () =>
      db.transaction(() => {
        db.afterRollback(() => attempted++);
        db.exec('ROLLBACK');
        throw original;
      }),
    (error) => error === original
  );
  assert.equal(attempted, 1);
});

test('A lost local commit after the independent fence holds the writer for reconciliation', async (t) => {
  const { store, db, ledger, ledgerPath, dir } = await fixture(t);
  assert.throws(
    () =>
      db.transaction(() => {
        db.exec(
          "PRAGMA defer_foreign_keys=ON; UPDATE account_state SET generation=generation+1; INSERT INTO team_scope VALUES ('missing',1)"
        );
      }),
    /FOREIGN KEY/u
  );
  assert.equal(ledger.paused, true);
  assert.equal(publishOne(store, dir), false);
  assert.equal(existsSync(join(dir, host + '.json')), false);
  assert.ok(db.get("SELECT 1 FROM pages WHERE id='ready' AND dirty=1 AND retry=0"));
  assert.throws(() => db.transaction(() => db.run('UPDATE account_state SET generation=generation+1')));
  assert.equal(term(store, domain).version, 1);
  const file = join(dir, 'rolled-back.sqlite');
  db.run('VACUUM INTO ?', [file]);
  const reopened = new Store(file, store.config, store.clock);
  const resumed = new Continuity(reopened, ledgerPath);
  try {
    assert.equal(resumed.paused, false);
    reopened.db.transaction(() => reopened.db.run('UPDATE account_state SET generation=generation+1'));
    assert.equal(
      reopened.db.get<{ revision: number }>('SELECT revision FROM continuity_anchor')?.revision,
      resumed.db.get<{ revision: number }>('SELECT revision FROM anchor')?.revision
    );
  } finally {
    resumed.db.close();
    reopened.db.close();
  }
});

test('Retirement leaves a shared owner signed into their other platform and preserves a closure receipt', async (t) => {
  const { db, store, cap, first, owner } = await fixture(t);
  const other = 'example.org';
  db.run("INSERT INTO trial_history VALUES('other',?,?)", [other, store.now]);
  db.run("INSERT INTO platforms VALUES(?,?,'launch',?,?)", [other, owner.principal, cap, cap]);
  const request = { domain, scope: exitScope(store, domain), confirm: domain, action: 'request' };
  assert.equal((await owner.post('/retirement', request)).status, 303);
  const closed = '/retirement?domain=' + domain;
  const reference = hidden(await (await first.get(closed)).text(), 'reference');
  assert.equal((await first.post('/retirement', { ...request, action: 'confirm', reference })).status, 303);
  assert.equal((await owner.get('/page?id=ready')).status, 403);
  assert.equal((await owner.get('/portfolio?domain=' + other)).status, 200);
  assert.match(await (await owner.get(closed)).text(), /Access withdrawn/);
});

test('Trial managers can repair invalid dates without losing reason or time zone', async (t) => {
  const { first, cap, proposal } = await fixture(t);
  const form = { ...proposal(cap - day), zone: 'America/New_York' };
  const retry = await first.post('/portfolio', { ...form, deadline: '2027-02-30' });
  assert.equal(retry.status, 422);
  const html = await retry.text();
  assert.match(html, /2027-02-30/);
  assert.match(html, /Scheduled end correction/);
  assert.match(html, /America\/New_York/);
  assert.match((await first.post('/portfolio', form)).headers.get('location')!, /zone=America\/New_York/);
});

test('portfolio and plan preserve deadlines and scope while owner controls stay off the staff screen', async (t) => {
  const { owner, first, other, db } = await fixture(t);
  const list = await (await owner.get('/portfolio?lang=tr&zone=Asia/Tokyo&filter=active')).text();
  assert.match(list, /Platformu aç/u);
  assert.match(list, /zone=Asia\/Tokyo&amp;filter=active/u);
  const screen = await (await owner.get(path + '&lang=tr&zone=Asia/Tokyo&filter=active')).text();
  assert.ok(screen.includes('zone=Asia%2FTokyo&amp;filter=active'));
  assert.match(screen, /<h1>example\.com<\/h1>/u);
  assert.ok(screen.includes('/page?id=ready'));
  assert.ok(screen.includes('/team?domain=' + domain));
  assert.ok(screen.includes('/support?for=' + domain));
  assert.ok(screen.includes('/billing?domain=' + domain + '&amp;zone=Asia/Tokyo'));
  assert.match(screen, /<details class="work-more"><summary>Süre ayrıntıları/u);
  const plans = await (await owner.get('/billing?domain=' + domain + '&zone=Asia/Tokyo&lang=tr')).text();
  assert.match(plans, /Asia\/Tokyo/u);
  assert.match(plans, /Planlanmış ödeme yok/u);
  assert.match(plans, /<progress aria-label="Ekip üyeleri"/u);
  const staff = await (await first.get(path)).text();
  assert.match(staff, /Trial corrections/u);
  assert.doesNotMatch(staff, /href="\/(?:page|team|support|billing)\?(?:id|domain|for)=/u);
  db.run("UPDATE pages SET verified=0 WHERE id='ready'");
  const unverified = await (await owner.get(path)).text();
  assert.match(unverified, /Check domain verification/u);
  assert.doesNotMatch(unverified, /href="\/sources\?id=/u);
  assert.equal((await other.get('/billing?domain=' + domain)).status, 403);
});

test('Operations access alone cannot read an unassigned portfolio or its detail', async (t) => {
  const { second: ops } = await fixture(t, true);
  const list = await ops.get('/portfolio');
  assert.equal(list.status, 200);
  assert.doesNotMatch(await list.text(), /example\.com/u);
  assert.equal((await ops.get(path)).status, 403);
});
