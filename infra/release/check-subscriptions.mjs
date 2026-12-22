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
        ca: readFileSync('/run/uf-test-credentials/ca.pem'),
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
const file = '/run/uf-subscriber/visitor';
if (process.argv.includes('--stopped')) {
  const path = readFileSync(file, 'utf8');
  const landing = await http(subscriber, path);
  assert.equal(landing.status, 303);
  const form = await http(subscriber, landing.headers.location, null, landing.cookie);
  assert.equal(form.status, 200);
  const action = form.html.match(/<form method="post" action="([^"]+)"/u)[1].replaceAll('&amp;', '&');
  assert.ok(action.startsWith('/unsubscribe?') && !action.includes('proof='));
  const removed = await http(subscriber, action, { csrf: csrf(form.html) }, landing.cookie);
  assert.equal(removed.status, 303);
  const done = await http(subscriber, removed.headers.location);
  assert.equal(done.status, 200);
  const link = done.html.match(/href="(\/return\/[^"]+)"/u)[1];
  const back = await http(subscriber, link);
  assert.equal(back.status, 303);
  const destination = new URL(back.headers.location);
  assert.equal(destination.origin, 'https://' + site);
  assert.equal((await http(site, destination.pathname + destination.search)).status, 200);
  const j = new DatabaseSync('/var/lib/uf-journal/revocations.sqlite', { readOnly: true });
  assert.equal(j.prepare("SELECT count(*) n FROM revocation WHERE action='unsubscribe'").get().n, 1);
  j.close();
  assert.equal((await http(site, '/')).status, 200);
  console.log('Independent TLS removal and reader passed with writer stopped.');
} else {
  const cfg = JSON.parse(readFileSync('/run/uf-test-credentials/production.json'));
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
  for (const [index, domain] of ['example.com', 'example.net'].entries()) {
    const site = 'status.' + domain,
      publisher = 'publisher' + index,
      page = 'public' + index;
    const now = Date.now(),
      until = now + 1296000000;
    const iv = randomBytes(12),
      cipher = createCipheriv(
        'aes-256-gcm',
        hkdfSync('sha256', Buffer.from(cfg.secret), Buffer.alloc(0), Buffer.from('factor/' + publisher), 32),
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
    db.prepare("INSERT INTO principals VALUES(?,'management',?,?,0)").run(
      publisher,
      publisher + '@example.invalid',
      factor
    );
    db.prepare('INSERT INTO sessions VALUES(?,?,?,?,?,NULL)').run(hash(session), publisher, token, now, until);
    db.prepare('INSERT INTO trial_history VALUES(?,?,?)').run(publisher, domain, now);
    db.prepare("INSERT INTO platforms VALUES(?,?,'launch',?,?)").run(domain, publisher, until, until);
    db.prepare(
      "INSERT INTO pages(id,owner,domain,host,settings,state,proof,verified,checked,updated,dirty) VALUES(?,?,?,?,?,'active','proof',?,?,?,1)"
    ).run(
      page,
      publisher,
      domain,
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
      throw new Error('Subscriber checkpoint timeout');
    }
    const clean = () => !db.prepare('SELECT dirty FROM pages WHERE id=?').get(page).dirty;
    await untilReady(clean);
    let status = await http(site, '/');
    for (let n = 0; n < 40 && !status.html.includes('subscribe.uptimefinch.com'); n++) {
      await wait(100);
      status = await http(site, '/');
    }
    assert.equal(status.status, 200);
    assert.ok(!status.cookie);
    const link = status.html.match(/href="https:\/\/subscribe\.uptimefinch\.com([^"]+)"/u)[1].replaceAll('&amp;', '&');
    const form = await http(subscriber, link);
    assert.equal(form.status, 200);
    assert.match(form.headers['cache-control'], /no-store/u);
    const { alias, binding } = db.prepare('SELECT * FROM page_identity WHERE page=?').get(page);
    const submit = await http(subscriber, '/p/' + alias + '/requests', {
      binding,
      email: 'reader@example.invalid',
      incident: 'on',
      ...(index
        ? { mode: 'all' }
        : {
            mode: 'selected',
            key: db.prepare("SELECT publicKey FROM service WHERE page=? AND label='Web'").get(page).publicKey,
          }),
      locale: 'en',
      policy: '1',
    });
    assert.equal(submit.status, 303);
    await untilReady(() => messages.length === 2 * index + 1);
    const confirmation = new URL(messages.at(-1).text.match(/https:\/\/subscribe[^\s]+/u)[0]);

    const landing = await http(subscriber, confirmation.pathname + confirmation.search);
    assert.equal(landing.status, 303);
    assert.match(landing.headers['referrer-policy'], /no-referrer/u);
    assert.match(landing.headers['cache-control'], /no-store/u);
    const review = await http(subscriber, landing.headers.location, null, landing.cookie);
    assert.equal(review.status, 200);
    assert.equal(db.prepare('SELECT count(*) n FROM enrollment').get().n, index);
    assert.equal((await http(subscriber, '/confirm', { csrf: csrf(review.html) }, landing.cookie)).status, 303);
    async function publish(extra, repeat = false) {
      const fields = {
        id: page,
        csrf: token,
        claim: alias,
        operation: key().slice(0, 24),
        action: 'publish',
        version: db.prepare('SELECT version FROM pages WHERE id=?').get(page).version,
        kind: 'incident',
        service: 'Web',
        text_en: 'Service delay ' + domain,
        notify: 'on',
        ...extra,
      };
      for (let n = 0; n < (repeat ? 2 : 1); n++) {
        const post = await http(portal, '/manage', fields, '__Host-uf-session=' + session);
        assert.equal(post.status, 303);
      }
      await untilReady(
        () => clean() && !db.prepare('SELECT 1 FROM fanout WHERE page=? AND finished IS NULL').get(page)
      );
    }
    if (!index) {
      await publish({ service: 'API' });
      assert.equal(db.prepare('SELECT count(*) n FROM delivery_intent WHERE seq IS NOT NULL').get().n, 0);
    }
    await publish({ affected: 'API' });
    const accepted = () =>
      db.prepare('SELECT count(*) n FROM usage_entry WHERE accepted IS NOT NULL AND domain=?').get(domain).n;
    await untilReady(() => accepted() === 2);
    assert.equal(messages.length, 2 * (index + 1));
    assert.ok(messages.at(-1).text.includes('Service delay ' + domain));
    if (!index) {
      const remove = new URL(messages.at(-1).text.match(/https:\/\/subscribe[^\s]+\/unsubscribe[^\s]+/u)[0]);
      writeFileSync(file, remove.pathname + remove.search, { mode: 0o600, flag: 'wx' });
    } else {
      const notice = db.prepare('SELECT id FROM notices WHERE page=?').get(page).id;
      await publish({ action: 'correct', notice, text_en: 'Correction for ' + domain }, true);
      await untilReady(() => accepted() === 3);
      assert.equal(messages.length, 5);
      assert.ok(messages.at(-1).text.includes('Correction for ' + domain));
    }
    assert.equal(db.prepare('SELECT count(*) n FROM publication_receipt WHERE page=?').get(page).n, 2);
    assert.equal(db.prepare('SELECT count(*) n FROM destination').get().n, index + 1);
  }
  // Preserve a live challenge across checkpoint creation. A GET proves it was
  // valid before quarantine and leaves it unconsumed.
  const { alias, binding } = db.prepare("SELECT alias,binding FROM page_identity WHERE page='public1'").get();
  assert.equal(
    (
      await http(subscriber, '/p/' + alias + '/requests', {
        binding,
        email: 'reader@example.invalid',
        mode: 'all',
        locale: 'en',
        incident: 'on',
        policy: '1',
      })
    ).status,
    303
  );
  for (let i = 0; i < 100 && messages.length < 6; i++) await wait(75);
  assert.equal(messages.length, 6);
  const fresh = new URL(messages.at(-1).text.match(/https:\/\/subscribe[^\s]+/u)[0]);
  writeFileSync('/run/uf-subscriber/old-confirm', fresh.pathname + fresh.search, { mode: 0o600, flag: 'wx' });
  const old = await http(subscriber, fresh.pathname + fresh.search);
  assert.equal(old.status, 303);
  assert.equal((await http(subscriber, old.headers.location, null, old.cookie)).status, 200);
  gateway.close();
  console.log(
    'Packaged TLS scanner, two tenants, scoped enrollment, two notices, one correction and a pending verification (six accepted units) passed.'
  );
}
db.close();
