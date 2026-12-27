// Only inside the network-isolated check-edge fixture. Simulated staff sessions
// use the two different test devices on the private writer socket.
import { readFileSync, existsSync } from 'node:fs';
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { request } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as wait } from 'node:timers/promises';
import assert from 'node:assert/strict';
assert.ok(
  existsSync('/.dockerenv') &&
    process.env.STATE_DIRECTORY === '/var/lib/uf-rehearsal' &&
    process.env.UF_DISPOSABLE === '1'
);
const db = new DatabaseSync('/var/lib/uf-rehearsal/platform.sqlite');
db.exec('PRAGMA busy_timeout=5000');
const cfg = JSON.parse(readFileSync('/run/uf-test-credentials/production.json'));
const hash = (value) => createHash('sha256').update(value).digest('hex');
const digest = (scope, value) =>
  createHmac('sha256', cfg.secret)
    .update(scope + '\0' + value)
    .digest('hex');
const key = () => randomBytes(32).toString('base64url');
const one = (sql) => db.prepare(sql).get();
const control = () => one('SELECT * FROM sender_control');
async function send(socket, path, actor, form, cookie) {
  const host = (actor ? 'admin' : 'subscribe') + '.uptimefinch.com';
  const headers = {
    host,
    origin: 'https://' + host,
    cookie: cookie ?? '',
    'content-type': 'application/x-www-form-urlencoded',
  };
  if (actor) {
    headers['x-uf-client'] = actor.certificate;
    headers.cookie = '__Host-uf-session=' + actor.session;
  }
  return new Promise((resolve, reject) => {
    const req = request(
      { socketPath: '/run/uf-' + socket + '.sock', method: form ? 'POST' : 'GET', headers, path },
      (res) => {
        let html = '';
        res.on('data', (x) => (html += x));
        res.on('end', () =>
          resolve({ status: res.statusCode, html, cookie: res.headers['set-cookie']?.[0].split(';')[0] })
        );
      }
    );
    req.on('error', reject);
    req.end(form ? new URLSearchParams(form).toString() : undefined);
  });
}
const subscriber = 'writer/subscriptions',
  removal = 'withdrawal/removal',
  admin = 'writer/portals';
assert.ok(control().paused && control().accounting);
assert.equal(one('SELECT 1 FROM enrollment WHERE manage IS NOT NULL OR withdrawn IS NULL'), undefined);
const { generation } = one("SELECT generation FROM enrollment WHERE page='public1'");
const { alias, binding } = one("SELECT alias,binding FROM page_identity WHERE page='public1'");
const path = '/p/' + alias + '/subscribe?binding=' + binding;
assert.equal((await send(subscriber, path)).status, 503);
assert.equal((await send(subscriber, '/p/' + alias + '/requests', null, { binding })).status, 503);
const proof = (action) => '/' + action + '?proof=' + digest('subscriber/' + action, generation);
assert.equal((await send(subscriber, proof('preferences'))).status, 410);
assert.equal((await send(subscriber, readFileSync('/run/uf-subscriber/old-confirm', 'utf8'))).status, 503);
const landing = await send(removal, proof('deletion'));
assert.equal(landing.status, 303);
const form = await send(removal, '/deletion', null, null, landing.cookie);
assert.equal(form.status, 200);
const csrf = form.html.match(/name="csrf" value="([^"]+)"/u)[1];
assert.equal((await send(removal, '/deletion', null, { csrf }, landing.cookie)).status, 303);
const deletion = () => one("SELECT * FROM removal WHERE action='deletion'");
for (let n = 0; n < 60 && !deletion(); n++) await wait(100);
assert.equal(deletion().domain, 'example.net');
const actors = cfg.staff.map((s) => {
  const id = key(),
    session = key(),
    csrf = key(),
    now = Date.now();
  const factor = digest('staff', JSON.stringify([s.identity, s.certificate, s.factor]));
  db.prepare(
    "INSERT INTO principals VALUES(?,'admin',?,?,0) ON CONFLICT(portal,email) DO UPDATE SET factor=excluded.factor"
  ).run(id, s.email, factor);
  const actor = db.prepare("SELECT id FROM principals WHERE portal='admin' AND email=?").get(s.email);
  db.prepare('INSERT INTO sessions VALUES(?,?,?,?,?,NULL)').run(hash(session), actor.id, csrf, now, now + 60000);
  return { session, csrf, certificate: s.certificate };
});
const vote = async (actor, action, item, extra = {}) =>
  (
    await send(admin, '/sender', actor, {
      csrf: actor.csrf,
      action,
      item,
      evidence: hash('fixture-evidence'),
      ...extra,
    })
  ).status;
const dashboard = await send(admin, '/diagnostics', actors[0]);
assert.equal(dashboard.status, 200);
const proposal = dashboard.html
  .split('<form')
  .find((f) => f.includes('value="accounting"'))
  .match(/name="item" value="([^"]+)"/u)[1];
assert.equal(await vote(actors[0], 'resume', control().paused), 409);
assert.equal(await vote(actors[0], 'accounting', proposal), 303);
assert.equal(await vote(actors[0], 'accounting', proposal), 409);
assert.equal(await vote(actors[1], 'accounting', proposal), 303);
assert.equal(control().accounting, 0);
assert.equal(one('SELECT count(*) n FROM usage_entry WHERE accepted IS NOT NULL').n, 7);
assert.equal((await send(subscriber, path)).status, 503);
assert.equal(await vote(actors[0], 'erased', deletion().receipt), 403);
for (const actor of actors)
  assert.equal(await vote(actor, 'erased', deletion().receipt, { purpose: 'backup-erasure' }), 303);
assert.ok(deletion().reviewed && one("SELECT 1 FROM events WHERE action='backup_reconciled'"));
for (const actor of actors) assert.equal(await vote(actor, 'resume', control().paused), 303);
assert.equal(control().paused, null);
assert.equal((await send(subscriber, readFileSync('/run/uf-subscriber/old-confirm', 'utf8'))).status, 410);
assert.equal((await send(subscriber, proof('preferences'))).status, 410);
assert.equal((await send(subscriber, path)).status, 404);
assert.equal(one("SELECT 1 FROM delivery_intent WHERE state IN ('pending','leased','submitting')"), undefined);
const later = one('SELECT * FROM usage_entry WHERE receipt IS NOT NULL ORDER BY rowid DESC LIMIT 1');
const timestamp = String(Date.now());
const complaint = JSON.stringify({
  account: 'sandbox',
  region: 'eu',
  event: key(),
  intent: later.intent,
  attempt: 'h'.repeat(43),
  target: 'f'.repeat(64),
  message: 'later',
  kind: 'complaint',
  acceptedAt: later.accepted,
  at: Number(timestamp),
});
await new Promise((resolve, reject) => {
  const req = request(
    {
      socketPath: '/run/uf-writer/subscriptions.sock',
      method: 'POST',
      path: '/events',
      headers: {
        host: 'subscribe.uptimefinch.com',
        'content-type': 'application/json',
        'x-real-ip': '192.0.2.45',
        'x-event-time': timestamp,
        'x-event-signature': createHmac('sha256', cfg.subscribers.callback)
          .update(timestamp + '.' + complaint)
          .digest('hex'),
      },
    },
    (res) => {
      assert.equal(res.statusCode, 200);
      res.resume();
      res.on('end', resolve);
    }
  );
  req.on('error', reject);
  req.end(complaint);
});
assert.ok(one("SELECT 1 FROM feedback WHERE matched=1 AND kind='complaint'"));
db.close();
console.log(
  'Approved runtime, preserved withdrawal, scoped deletion, checkpoint usage and separate dual resume passed.'
);
