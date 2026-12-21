// Disposable Docker installation. Intercept only the separate local subscriber transport.
import assert from 'node:assert/strict';
import { randomBytes, createHash, createCipheriv, hkdfSync } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { createServer } from 'node:http';
import { request } from 'node:https';
import { setTimeout as wait } from 'node:timers/promises';
import { once } from 'node:events';
assert.ok(existsSync('/.dockerenv') && process.env.UF_JOURNAL === '/var/lib/uf-journal');
const subscriber = 'subscribe.uptimefinch.com',
  site = 'status.example.com',
  portal = 'management.uptimefinch.com';
const key = () => randomBytes(32).toString('base64url');
const hash = (x) => createHash('sha256').update(x).digest('hex');
async function http(host, path, form, cookie = '') {
  return new Promise((resolve, reject) => {
    const req = request(
      {
        hostname: '127.0.0.1',
        port: 9443,
        servername: host,
        method: form ? 'POST' : 'GET',
        path,
        ca: readFileSync('/tmp/uf-ca'),
        headers: {
          host,
          cookie,
          ...(form ? { 'content-type': 'application/x-www-form-urlencoded', origin: 'https://' + host } : {}),
        },
      },
      (res) => {
        let html = '';
        res.on('data', (x) => (html += x));
        res.on('end', () =>
          resolve({
            status: res.statusCode,
            html,
            headers: res.headers,
            cookie: res.headers['set-cookie']?.[0].split(';')[0],
          })
        );
      }
    );
    req.on('error', reject);
    req.end(form ? new URLSearchParams(form).toString() : undefined);
  });
}
const csrf = (html) => html.match(/name="csrf" value="([^"]+)"/u)[1];
const db = new DatabaseSync('/var/lib/uf-writer/platform.sqlite');
db.exec('PRAGMA busy_timeout=3000');
const file = '/tmp/uf-visitor';
if (process.argv.includes('--stopped')) {
  const path = readFileSync(file, 'utf8');
  const landing = await http(subscriber, path);
  assert.equal(landing.status, 303);
  const form = await http(subscriber, landing.headers.location, null, landing.cookie);
  assert.equal(form.status, 200);
  const removed = await http(subscriber, '/unsubscribe', { csrf: csrf(form.html) }, landing.cookie);
  assert.equal(removed.status, 303);
  const j = new DatabaseSync('/var/lib/uf-journal/revocations.sqlite', { readOnly: true });
  assert.equal(j.prepare("SELECT count(*) n FROM revocation WHERE action='unsubscribe'").get().n, 1);
  j.close();
  assert.equal((await http(site, '/')).status, 200);
  console.log('Independent TLS removal and reader passed with writer stopped.');
} else {
  const cfg = JSON.parse(readFileSync('/tmp/credentials/production.json'));
  const messages = [];
  const gateway = createServer(async (req, res) => {
    assert.ok(req.headers.authorization === 'Bearer ' + cfg.subscribers.key);
    let body = '';
    for await (const bytes of req) body += bytes;
    const mail = JSON.parse(body);
    assert.ok(mail.to === 'reader@example.invalid');
    messages.push(mail);
    res.end(JSON.stringify({ result: 'accepted', message: key(), at: Date.now() }));
  });
  gateway.listen('/run/uf-subscriber/gateway.sock');
  await once(gateway, 'listening');
  const now = Date.now(),
    until = now + 1296000000;
  const iv = randomBytes(12),
    cipher = createCipheriv(
      'aes-256-gcm',
      hkdfSync('sha256', Buffer.from(cfg.secret), Buffer.alloc(0), Buffer.from('factor/publisher'), 32),
      iv
    );
  const sealed = Buffer.concat([cipher.update('C'.repeat(32)), cipher.final()]);
  const factor = [
    'v1',
    iv.toString('base64url'),
    cipher.getAuthTag().toString('base64url'),
    sealed.toString('base64url'),
  ].join('.');
  const session = key(),
    token = key();
  db.exec('BEGIN IMMEDIATE');
  db.prepare("INSERT INTO principals VALUES('publisher','management','staff@example.invalid',?,0)").run(factor);
  db.prepare("INSERT INTO sessions VALUES(?,'publisher',?,?,?,NULL)").run(hash(session), token, now, until);
  db.prepare("INSERT INTO trial_history VALUES('qualified','example.com',?)").run(now);
  db.prepare("INSERT INTO platforms VALUES('example.com','publisher','launch',?,?)").run(until, until);
  db.prepare(
    "INSERT INTO pages(id,owner,domain,host,settings,state,proof,verified,checked,updated,dirty) VALUES('public','publisher','example.com',?,?,'active','proof',?,?,?,1)"
  ).run(
    site,
    JSON.stringify({
      host: site,
      title: 'Controlled',
      primary: 'en',
      languages: ['en'],
      services: ['Web', 'API'],
      plan: 'launch',
      version: 1,
      color: 'forest',
    }),
    now,
    now,
    now
  );
  db.exec('COMMIT');
  async function untilReady(fn) {
    for (let i = 0; i < 100; i++) {
      if (fn()) return;
      await wait(75);
    }
    throw Error('Subscriber checkpoint timeout');
  }
  const clean = () => !db.prepare("SELECT dirty FROM pages WHERE id='public'").get().dirty;
  await untilReady(clean);
  const status = await http(site, '/');
  assert.equal(status.status, 200);
  assert.ok(!status.cookie);
  const link = status.html.match(/href="https:\/\/subscribe\.uptimefinch\.com([^"]+)"/u)[1].replaceAll('&amp;', '&');
  const form = await http(subscriber, link);
  assert.equal(form.status, 200);
  assert.match(form.headers['cache-control'], /no-store/u);
  const { alias, binding } = db.prepare('SELECT * FROM page_identity').get();
  const submit = await http(subscriber, '/p/' + alias + '/requests', {
    binding,
    email: 'reader@example.invalid',
    incident: 'on',
    mode: 'all',
    locale: 'en',
    policy: '1',
  });
  assert.equal(submit.status, 303);
  await untilReady(() => messages.length === 1);
  const confirmation = new URL(messages[0].text.match(/https:\/\/subscribe[^\s]+/u)[0]);
  const landing = await http(subscriber, confirmation.pathname + confirmation.search);
  assert.equal(landing.status, 303);
  const review = await http(subscriber, landing.headers.location, null, landing.cookie);
  assert.equal(review.status, 200);
  assert.equal(db.prepare('SELECT count(*) n FROM enrollment').get().n, 0);
  assert.equal((await http(subscriber, '/confirm', { csrf: csrf(review.html) }, landing.cookie)).status, 303);
  const post = await http(
    portal,
    '/manage',
    {
      id: 'public',
      csrf: token,
      claim: alias,
      operation: key().slice(0, 24),
      action: 'publish',
      version: '1',
      kind: 'incident',
      service: 'Web',
      affected: 'API',
      text_en: 'Service delay',
      notify: 'on',
    },
    '__Host-uf-session=' + session
  );
  assert.equal(post.status, 303);
  await untilReady(
    () =>
      messages.length === 2 && db.prepare('SELECT count(*) n FROM usage_entry WHERE accepted IS NOT NULL').get().n === 2
  );
  assert.ok(messages[1].text.includes('Service delay'));
  const remove = new URL(messages[1].text.match(/https:\/\/subscribe[^\s]+\/unsubscribe[^\s]+/u)[0]);
  writeFileSync(file, remove.pathname + remove.search, { mode: 0o600 });
  assert.equal(db.prepare('SELECT count(*) n FROM publication_receipt').get().n, 1);
  assert.equal(db.prepare('SELECT count(*) n FROM destination').get().n, 1);
  gateway.close();
  console.log('Packaged TLS enrollment, scanner, confirmation, publisher, one notice and two accepted units passed.');
}
db.close();
