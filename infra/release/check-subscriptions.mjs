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
async function untilReady(fn) {
  for (let i = 0; i < 100; i++) {
    if (fn()) return;
    await wait(75);
  }
  throw new Error('Subscriber checkpoint timeout');
}
function signedPath(mail, action, alias, siteHint = '') {
  const line = mail.text.split(/\s+/u).find((value) => value.startsWith('https://' + subscriber + '/' + action + '?'));
  assert.ok(line, 'Missing subscriber action');
  const proof = new URL(line).searchParams.get('proof') ?? '';
  assert.ok(/^[a-f0-9]{64}$/u.test(proof), 'Unexpected proof format');
  const params = new URLSearchParams({ proof, lang: 'en', page: alias });
  if (siteHint) params.set('site', siteHint);
  const expected = '/' + action + '?' + params;
  assert.ok(line === 'https://' + subscriber + expected, 'Unexpected subscriber action URL');
  return expected;
}
// Use a fixed local endpoint. Verify the exact expected response links separately.
// Never follow a response-supplied request target.
async function http(host, path, form, cookie = '') {
  assert.ok([subscriber, portal, site, 'status.example.net'].includes(host));
  assert.ok(/^\/[a-z0-9/-]*(?:\?[a-z0-9=&]+)?$/u.test(path) && !path.includes('//'));
  const payload = form && new Request('https://' + host + path, {
    method: 'POST',
    body: form instanceof FormData ? form : new URLSearchParams(form),
  });
  const body = payload ? Buffer.from(await payload.arrayBuffer()) : undefined;
  return new Promise((resolve, reject) => {
    const req = request(
      'https://127.0.0.1:9443',
      {
        servername: host,
        method: form ? 'POST' : 'GET',
        path,
        ca: readFileSync('/run/uf-test-credentials/ca.pem'),
        headers: {
          host,
          cookie,
          ...(payload ? { 'content-type': payload.headers.get('content-type'), origin: 'https://' + host } : {}),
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
    req.end(body);
  });
}

async function previewLogo(page, session, token) {
  const cookie = '__Host-uf-session=' + session;
  const editor = await http(portal, '/brand?id=' + page, null, cookie);
  assert.equal(editor.status, 200);
  const base = editor.html.match(/name="base" value="([^"]+)"/u)[1];
  const form = new FormData();
  const fields = { id: page, base, csrf: token, action: 'preview', mode: 'page', title: 'Controlled', color: 'forest' };
  for (const [name, value] of Object.entries(fields)) form.set(name, value);
  const keys = db.prepare('SELECT publicKey FROM service WHERE page=? ORDER BY publicKey').all(page);
  keys.forEach(({ publicKey }, i) => form.set('order_' + publicKey, String(i + 1)));
  const webp = Buffer.from(
    'UklGRlYAAABXRUJQVlA4WAoAAAAQAAAAAQAAAAAAQUxQSAMAAAAArKwAVlA4ICwAAADQAQCdASoCAAEAAUAmJaACdLoB+AADsAD+9Ykf/jduMN+C7/z8zu3F/OYAAA==',
    'base64'
  );
  form.set('logo', new Blob([webp], { type: 'image/webp' }), 'logo.webp');
  assert.equal((await http(portal, '/brand/upload', form, cookie)).status, 303);
  const variants = db.prepare(
    'SELECT a.small,a.large FROM brand_preview p JOIN brand_asset a USING(domain,owner,asset) WHERE p.page=?'
  ).get(page);
  for (const variant of [variants.small, variants.large]) {
    const bytes = Buffer.from(variant);
    assert.equal(bytes.toString('hex', 0, 8), '89504e470d0a1a0a');
    assert.equal(bytes.readUInt32BE(16), 2);
    assert.equal(bytes.readUInt32BE(20), 1);
  }
}
const csrf = (html) => html.match(/name="csrf" value="([^"]+)"/u)[1];
const db = new DatabaseSync('/var/lib/uf-writer/platform.sqlite');
db.exec('PRAGMA busy_timeout=3000');
const file = '/run/uf-subscriber/visitor';
if (process.argv.includes('--stopped')) {
  const { alias } = db.prepare("SELECT alias FROM page_identity WHERE page='public0'").get();
  const suffix = 'lang=en&page=' + alias + '&site=' + hash(site);
  const proof = readFileSync(file, 'utf8');
  assert.ok(/^[a-f0-9]{64}$/u.test(proof));
  const landing = await http(subscriber, '/unsubscribe?proof=' + encodeURIComponent(proof) + '&' + suffix);
  assert.equal(landing.status, 303);
  const target = '/unsubscribe?' + suffix;
  assert.equal(landing.headers.location, target);
  const form = await http(subscriber, target, null, landing.cookie);
  assert.equal(form.status, 200);
  const action = form.html.match(/<form method="post" action="([^"]+)"/u)[1].replaceAll('&amp;', '&');
  assert.equal(action, target);
  const removed = await http(subscriber, target, { csrf: csrf(form.html) }, landing.cookie);
  assert.equal(removed.status, 303);
  assert.equal(removed.headers.location, '/removed?' + suffix);
  const done = await http(subscriber, '/removed?' + suffix);
  assert.equal(done.status, 200);
  const link = done.html.match(/href="(\/return\/[^"]+)"/u)[1];
  const backPath = '/return/' + hash(site) + '/' + alias + '?lang=en';
  assert.equal(link, backPath);
  const back = await http(subscriber, backPath);
  assert.equal(back.status, 303);
  assert.equal(back.headers.location, 'https://' + site + '/?lang=en');
  assert.equal((await http(site, '/?lang=en')).status, 200);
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
  for (const [index, domain] of ['example.com', 'example.net', 'example.org', 'pending.net'].entries()) {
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
    // The recovery rehearsal also needs two registered owners without a live page.
    if (index >= 2) {
      db.exec('COMMIT');
      continue;
    }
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
    const clean = () => !db.prepare('SELECT dirty FROM pages WHERE id=?').get(page).dirty;
    await untilReady(clean);
    if (!index) await previewLogo(page, session, token);
    let status = await http(site, '/');
    for (let n = 0; n < 40 && !status.html.includes('subscribe.uptimefinch.com'); n++) {
      await wait(100);
      status = await http(site, '/');
    }
    assert.equal(status.status, 200);
    assert.ok(!status.cookie);
    const link = status.html.match(/href="https:\/\/subscribe\.uptimefinch\.com([^"]+)"/u)[1].replaceAll('&amp;', '&');
    const { alias, binding } = db.prepare('SELECT * FROM page_identity WHERE page=?').get(page);
    const enrollment = '/p/' + alias + '/subscribe?binding=' + binding + '&lang=en';
    assert.equal(link, enrollment);
    const form = await http(subscriber, enrollment);
    assert.equal(form.status, 200);
    assert.match(form.headers['cache-control'], /no-store/u);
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
    const confirmation = signedPath(messages.at(-1), 'confirm', alias);
    const landing = await http(subscriber, confirmation);
    assert.equal(landing.status, 303);
    assert.match(landing.headers['referrer-policy'], /no-referrer/u);
    assert.match(landing.headers['cache-control'], /no-store/u);
    const reviewPath = '/confirm?lang=en&page=' + alias;
    assert.equal(landing.headers.location, reviewPath);
    const review = await http(subscriber, reviewPath, null, landing.cookie);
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
      const remove = signedPath(messages.at(-1), 'unsubscribe', alias, hash(site));
      writeFileSync(file, new URLSearchParams(remove.split('?')[1]).get('proof'), { mode: 0o600, flag: 'wx' });
    } else {
      const notice = db.prepare('SELECT id FROM notices WHERE page=?').get(page).id;
      await publish({ action: 'correct', notice, text_en: 'Correction for ' + domain }, true);
      await untilReady(() => accepted() === 3);
      assert.equal(messages.length, 5);
      assert.ok(messages.at(-1).text.includes('Correction for ' + domain));
    }
    assert.equal(db.prepare('SELECT count(*) n FROM publication_receipt WHERE page=?').get(page).n, 2);
    assert.equal(db.prepare('SELECT count(*) n FROM destination').get().n, index + 1);
    if(index){
      const latest=db.prepare('SELECT id FROM notices WHERE page=?').get(page);
      const remove=await http(portal,'/manage',{id:page,csrf:token,claim:alias,operation:key().slice(0,24),
        action:'withdraw',notice:latest.id,version:db.prepare('SELECT version FROM pages WHERE id=?').get(page).version},'__Host-uf-session='+session);
      assert.equal(remove.status,303);
      await untilReady(clean);
      assert.equal(db.prepare('SELECT cursor FROM archive_sync').get().cursor,1);
      assert.equal(db.prepare('SELECT translations FROM notices WHERE page=? AND id=?').get(page,latest.id).translations,'{}');
      assert.ok(!(await http(site,'/')).html.includes('Correction for '+domain));
    }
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
  const fresh = signedPath(messages.at(-1), 'confirm', alias);
  writeFileSync('/run/uf-subscriber/old-confirm', fresh, { mode: 0o600, flag: 'wx' });
  const old = await http(subscriber, fresh);
  assert.equal(old.status, 303);
  const reviewPath = '/confirm?lang=en&page=' + alias;
  assert.equal(old.headers.location, reviewPath);
  assert.equal((await http(subscriber, reviewPath, null, old.cookie)).status, 200);
  gateway.close();
  console.log(
    'Packaged TLS scanner, two tenants, scoped enrollment, two notices, one correction and a pending verification (six accepted units) passed.'
  );
}
db.close();
