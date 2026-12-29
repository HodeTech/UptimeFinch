import assert from 'node:assert/strict';
import test from 'node:test';
import { portals } from '../src/release/app.ts';
import { origins } from '../src/release/core.ts';
import { Telemetry } from '../src/release/telemetry.ts';
import { gauges } from '../src/release/diagnostics.ts';
import { deliver } from '../src/release/mail.ts';
import { release } from './support/release.ts';

test('nested provider operation names normalize every separator', (t) => {
  const telemetry = new Telemetry('test', () => {});
  t.after(() => telemetry.close());
  telemetry.mail('accounts', 'status.event.lookup', 200, 5);
  assert.match(telemetry.metrics(), /operation="hc_accounts_status_event_lookup"/u);
});

test('bounded operation labels, redacted diagnostics and correlated provider outcomes', async (t) => {
  const { store, signIn } = release(t),
    records: string[] = [];
  const monitor = new Telemetry('a'.repeat(40), (s) => records.push(s));
  t.after(() => monitor.close());
  const apps = portals(store, monitor);
  const email = 'secret@example.test',
    message = 'sensitive message body';
  const bad = await monitor.route('admin', apps.admin, new Request(origins.admin + '/unknown-route?contact=' + email));
  assert.equal(bad.status, 404);
  const req = new Request(origins.site + '/contact', {
    method: 'POST',
    body: new URLSearchParams({ email, message, website: '', subject: 'general', plan: 'team' }),
    headers: { origin: origins.site, 'x-real-ip': '192.0.2.1' },
  });
  const res = await monitor.route('site', apps.site, req);
  assert.equal(res.status, 201);
  const id = res.headers.get('x-request-id');
  assert.ok(id);
  assert.equal(gauges(store).mail_queued, 1);
  await monitor.task('mail', () => deliver(store, async () => 'held'));
  assert.equal(JSON.parse(records.at(-1)!).parent, id);
  await monitor.task('publication', async () => {
    throw new Error(message);
  });
  assert.match(records.at(-1)!, /"failure":"internal"/u);
  const denied = await monitor.route('admin', apps.admin, new Request(origins.admin + '/diagnostics'));
  assert.equal(denied.status, 401);
  assert.ok((await denied.text()).includes(denied.headers.get('x-request-id')!));
  const op = await signIn('admin', 'bo@two.test'),
    agent = await signIn('admin', 'alice@one.test');
  const guide = await monitor.route('admin', apps.admin, new Request(
    origins.admin + '/help?contact=' + email + '&q=' + encodeURIComponent(message), { headers: { cookie: op.token } }
  ));
  assert.equal(guide.status, 200);
  monitor.sample(gauges(store));
  const view = (cookie: string) =>
    monitor.route('admin', apps.admin, new Request(origins.admin + '/diagnostics', { headers: { cookie } }));
  assert.equal((await view(agent.token)).status, 403);
  const report = await (await view(op.token)).text();
  assert.match(report, /mail_unconfirmed/u);
  assert.doesNotMatch(report, /Review first/);
  monitor.sample({
    ...gauges(store),
    open_coverage_cases: 1,
    evaluation_delay_seconds: 61,
    continuity_paused: 1,
    shared_hold: 1,
    writes_paused: 1,
  });
  const delayed = await (await view(op.token)).text();
  assert.match(delayed, /Continuity is paused/);
  assert.doesNotMatch(delayed, /Planned maintenance is active/);
  assert.match(delayed, /Monitoring is behind schedule/);
  const tr = await monitor.route(
    'admin',
    apps.admin,
    new Request(origins.admin + '/diagnostics?lang=tr', {
      headers: { cookie: op.token },
    })
  );
  assert.match(await tr.text(), /Platform genelinde açık ölçüm incelemeleri/);
  await monitor.task('mail', () => 'idle');
  assert.equal(monitor.dashboard().rows.find((x) => x.name === 'mail')?.count, 1);
  const metrics = monitor.metrics();
  assert.match(metrics, /uptimefinch_last_error_seconds [1-9]/u);
  assert.match(metrics, /uptimefinch_mail_unconfirmed 1/u);
  assert.match(metrics, /uptimefinch_errors_total\{operation="publication"\} 1/u);
  for (const value of [email, message, '192.0.2.1', op.token, op.csrf, store.config.secret])
    assert.ok(![metrics, ...records].join('\n').includes(value));
  assert.doesNotMatch(report, /secret@example|sensitive message|192\.0\.2/u);
});

test('failed initialization is retryable, and recovery hold, future schema or migration drift reject a restart', async (t) => {
  const { Database } = await import('../src/db/database.ts');
  const { mkdtempSync, rmSync, existsSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const root = mkdtempSync(tmpdir() + '/uf-init-');
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const file = root + '/db';
  const migration = { version: 1, name: 'one', sql: 'CREATE TABLE sample(id INTEGER PRIMARY KEY)' };
  assert.throws(() => new Database(file, [{ ...migration, sql: 'INVALID SQL' }], Date.now));
  assert.ok(!existsSync(file));
  assert.throws(
    () =>
      new Database(file, [migration], Date.now, undefined, () => {
        throw new Error('authority unavailable');
      })
  );
  assert.ok(!existsSync(file));
  new Database(file, [migration], Date.now).close();
  assert.throws(() => new Database(file, [{ ...migration, sql: 'SELECT 1' }], Date.now), /unexpected SQLite/);
  const { Store } = await import('../src/release/core.ts');
  const { store } = release(t);
  const drift = root + '/schema';
  const sample = new Store(drift, store.config).db;
  sample.exec('DROP INDEX publication_queue');
  sample.close();
  assert.throws(() => new Store(drift, store.config), { status: 503 });
  const path = root + '/authority';
  const db = new Store(path, store.config).db;
  db.exec('CREATE TABLE recovery_hold(since INTEGER)');
  db.close();
  assert.throws(() => new Store(path, store.config));
});

test('registered staff device, invited addresses and network budgets are independent', async (t) => {
  const { networkKey } = await import('../src/web/network.ts');
  assert.equal(networkKey('::ffff:192.0.2.25'), '192.0.2.25');
  assert.equal(networkKey('2001:db8::1'), networkKey('2001:db8::2'));
  assert.throws(() => networkKey('fe80::1%en0'));
  const { request, store, staff } = release(t);
  const alice = staff[0]!;
  alice.certificate = 'a'.repeat(64);
  for (let i = 0; i < 6; i++) assert.equal((await request('admin', '/access', { email: alice.email })).status, 200);
  assert.equal((await request('management', '/access', { email: 'unknown@example.test', plan: 'team' })).status, 200);
  assert.equal(store.db.all('SELECT * FROM letters').length, 0);
  assert.equal(
    (await request('admin', '/access', { email: alice.email }, '', { 'x-uf-client': alice.certificate })).status,
    200
  );
  assert.equal(store.db.all('SELECT * FROM letters').length, 1);
  for (const path of ['/manage', '/setup'])
    assert.equal((await request('management', path, { document: 'x'.repeat(170000) })).status, 401);
  const bad = await request('site', '/contact?lang=tr', {
    subject: 'pilot',
    plan: '',
    website: '',
    email: 'a@example',
    message: '<draft>',
  });
  assert.equal(bad.status, 422);
  assert.match(await bad.text(), /&lt;draft&gt;/u);
});
