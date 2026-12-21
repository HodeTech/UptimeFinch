import assert from 'node:assert/strict';
import test from 'node:test';
import { portals } from '../src/release/app.ts';
import { origins } from '../src/release/core.ts';
import { Telemetry } from '../src/release/telemetry.ts';
import { gauges } from '../src/release/diagnostics.ts';
import { deliver } from '../src/release/mail.ts';
import { release } from './support/release.ts';
test('bounded operation labels, redacted diagnostics and correlated provider outcomes', async (t) => {
  const { store, signIn } = release(t),
    records: string[] = [];
  const monitor = new Telemetry('a'.repeat(40), (s) => records.push(s));
  t.after(() => monitor.close());
  const apps = portals(store, monitor);
  const email = 'secret@example.test',
    message = 'sensitive message body';
  const bad = await monitor.route('admin', apps.admin, new Request(origins.admin + '/help?contact=' + email));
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
  monitor.sample(gauges(store));
  const view = (cookie: string) =>
    monitor.route('admin', apps.admin, new Request(origins.admin + '/diagnostics', { headers: { cookie } }));
  assert.equal((await view(agent.token)).status, 403);
  const report = await (await view(op.token)).text();
  assert.match(report, /mail_unconfirmed/u);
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
