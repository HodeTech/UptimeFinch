// Driven only by verify.sh inside a network-disabled, disposable container.
// The clock and product fixtures live outside the shipped application.
import { encryptText, generateTotpSecret } from '../src/lib/crypto.ts';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { spawn, spawnSync } from 'node:child_process';
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { request } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, writeFileSync, rmSync } from 'node:fs';
import assert from 'node:assert/strict';

const root = mkdtempSync(tmpdir() + '/m1-');
const path = (name) => root + '/' + name;
const secret = () => randomBytes(32).toString('base64url');
const digest = (x) => createHash('sha256').update(x).digest('hex');
const start = Date.UTC(2026, 10, 30, 23, 59);
const domains = ['example.org', 'example.net', 'example.com'];
const hosts = domains.map((x) => 'status.' + x);
const children = new Set();
const config = {
  from: 'account@uptimefinch.com',
  secret: secret(),
  mailKey: 're_' + secret(),
  staff: domains.map((domain, i) => ({
    identity: 'duty' + i,
    email: 'duty' + i + '@example.test',
    name: 'Operator ' + i,
    monitorDomains: [domain, domains[(i + 1) % domains.length]],
    roles: ['operations', 'review', 'sales', 'support', 'integrations'],
    certificate: digest('duty' + i),
    factor: 'ABC'[i].repeat(32),
  })),
  customers: domains.map((domain, i) => ({
    domain,
    customer: 'org' + i,
    platform: 'platform' + i,
    access: 'owner',
    email: 'owner' + i + '@example.test',
  })),
};
const save = () => writeFileSync(path('production.json'), JSON.stringify(config), { mode: 0o600 });
function clock(ms) {
  writeFileSync(path('next'), String(start + ms));
  renameSync(path('next'), path('clock'));
}
async function until(test, message) {
  for (let n = 0; n < 180; n++) {
    if (test()) return;
    await delay(60);
  }
  assert.fail(message);
}
async function boot(name) {
  const child = spawn(process.execPath, ['--import', path('clock.mjs'), '/bundle/' + name + '.mjs'], {
    env: {
      RUNTIME_DIRECTORY: path(name),
      CREDENTIALS_DIRECTORY: root,
      UF_PUBLIC: path('public'),
      STATE_DIRECTORY: root,
      UF_CONTROL: path('control'),
      UF_JOURNAL: path('journal'),
      UF_DISPOSABLE: '1',
    },
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  children.add(child);
  await until(() => child.exitCode !== null || existsSync(path(name + '/monitor.sock')), 'missing socket');
  assert.equal(child.exitCode, null);
  return child;
}
async function stop(child) {
  if (child.exitCode === null) {
    const done = once(child, 'exit');
    child.kill('SIGTERM');
    await done;
  }
  children.delete(child);
}
function call(socket, host, route, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = request(
      {
        socketPath: path(socket + '.sock'),
        path: route,
        method: body ? 'POST' : 'GET',
        headers: { host, 'x-real-ip': '192.0.2.1', ...headers },
      },
      (res) => {
        let data = '';
        res.on('data', (b) => (data += b));
        res.on('end', () => resolve({ status: res.statusCode, data }));
      }
    );
    req.on('error', reject);
    req.setTimeout(3000, () => req.destroy(new Error('socket timeout')));
    req.end(body);
  });
}
const region = () => ({ selfTest: true, offset: 0, bearers: [], durationMs: 212, status: 200, body: '{"ready":true}' });
const monitoring = { targets: [], grants: [], regions: { a: region(), b: region() } };
const audience = 'ingest.uptimefinch.com';
const submissions = [];
function install(db, i) {
  const { domain, customer, platform, email } = config.customers[i];
  const sponsor = ['relavium', 'learnstack'][i];
  const manifest = sponsor ? JSON.parse(readFileSync('/fixtures/' + sponsor + '.json', 'utf8')) : null;
  const { map, release } = manifest ?? { map: 'map-seven', release: 'build-nine' };
  const page = 'page' + i,
    host = hosts[i];
  const plan = sponsor ? 'scale' : 'team';
  const selected = i ? { probe: 'sign-in', traffic: 'join-a' } : { probe: 'gateway', traffic: 'family-a' };
  const source = (kind) => manifest?.components.find((x) => x.key === selected[kind])?.source;
  const probe = source('probe') ?? {
    kind: 'probe',
    series: 'gateway-entry',
    targetRevision: 'v-one',
    producers: { a: 'west', b: 'east' },
  };
  probe.url = 'https://api.' + domain + '/health/ready';
  const traffic = source('traffic') ?? {
    kind: 'traffic',
    series: 'checkout',
    targetRevision: 'v-one',
    producer: 'exporter',
    region: 'all',
  };
  const settings = {
    host,
    title: 'Example ' + i,
    color: 'forest',
    version: 1,
    plan,
    languages: ['en', 'tr'],
    primary: 'en',
    services: ['Entry', 'Completion'],
  };
  const lineage = createHmac('sha256', config.secret)
    .update('trial-lineage\0' + JSON.stringify([customer, platform]))
    .digest('hex');
  db.prepare("INSERT INTO principals VALUES(?,'management',?,?,0)").run(
    customer,
    email,
    encryptText(config.secret, 'factor/' + customer, generateTotpSecret())
  );
  db.prepare('INSERT INTO platforms VALUES(?,?,?,?,?)').run(
    domain,
    customer,
    plan,
    start + 1296000000,
    start + 1296000000
  );
  db.prepare('INSERT INTO trial_history VALUES(?,?,?)').run(lineage, domain, start);
  db.prepare(
    "INSERT INTO pages(id,owner,domain,host,settings,state,proof,updated,verified,checked,dirty) VALUES(?,?,?,?,?,'active','fixture',?,?,?,1)"
  ).run(page, customer, domain, host, JSON.stringify(settings), start, start, start);
  const { binding } = db.prepare('SELECT binding FROM page_identity WHERE page=?').get(page);
  const keys = db.prepare('SELECT publicKey FROM service WHERE page=? ORDER BY serviceId').all(page);
  db.prepare('INSERT INTO m1_cursor(page,binding,nextSlot,due) VALUES(?,?,?,?)').run(
    page,
    binding,
    start,
    start + 120001
  );
  for (const [idx, src] of [probe, traffic].entries()) {
    const key = keys[idx].publicKey;
    const { kind, series, targetRevision } = src;
    const normalized =
      kind === 'probe'
        ? { kind, series, targetRevision, url: src.url, producers: src.producers }
        : { kind, series, targetRevision, producer: src.producer, region: src.region };
    db.prepare(
      "INSERT INTO source_registration(page,binding,key,revision,starts,source,series,map,release,dependsOn,marker,owner) VALUES(?,?,?,?,?,?,?,?,?,?,'ready','operator')"
    ).run(
      page,
      binding,
      key,
      secret(),
      start,
      JSON.stringify(normalized),
      series,
      map,
      release,
      JSON.stringify(idx && i === 0 ? [keys[0].publicKey] : [])
    );
    monitoring.targets.push({
      page,
      binding,
      key,
      source: normalized,
      map,
      release,
      owner: 'operator',
      marker: 'ready',
      expires: start + 86400000,
    });
    for (const [region, producer] of Object.entries(src.producers ?? { all: src.producer })) {
      const token = secret(),
        certificate = digest('peer' + producer);
      monitoring.grants.push({
        page,
        binding,
        producer,
        digest: digest(token),
        certificate,
        series: [series],
        from: start,
        expires: start + 900000,
        audience,
      });
      if (region !== 'all') {
        monitoring.regions[region].bearers.push(token);
        continue;
      }
      const time = (ms) => new Date(start + ms).toISOString().replace('.000Z', 'Z');
      const event = {
        id: 'evt-traffic',
        schema: '1.0',
        kind,
        region,
        producer,
        series,
        map,
        release,
        start: time(0),
        observed: time(60000),
        revision: 1,
        complete: true,
        counts: {
          ok: 4,
          supplier: 0,
          service: 16,
          throttle: 0,
          timeout: 0,
          interrupted: 0,
          uncertain: 0,
          limit: 0,
          balance: 0,
          invalid: 0,
          cancel: 0,
        },
      };
      submissions.push((data = event) =>
        call('writer/observations', audience, '/v1/observations', JSON.stringify(data), {
          'content-type': 'application/json',
          'idempotency-key': data.id,
          'x-uptimefinch-writer': producer,
          'x-uf-client': certificate,
          authorization: 'Bearer ' + token,
        })
      );
    }
  }
}
// Use the packaged portal, worker and isolated reader for both sides of a
// restart. The synthetic editor has rights to the generic fixture alone.
async function reviewedWindow(db, writer) {
  const id = 'page2',
    host = hosts[2],
    report = 'maintenance';
  const { binding } = db.prepare('SELECT binding FROM page_identity WHERE page=?').get(id);
  const keys = db.prepare('SELECT publicKey FROM service WHERE page=? ORDER BY serviceId').all(id);
  const owner = config.customers[2].customer,
    editor = 'editor';
  db.prepare("INSERT INTO principals VALUES(?,'management',?,?,0)").run(
    editor,
    'editor@example.test',
    encryptText(config.secret, 'factor/' + editor, generateTotpSecret())
  );
  db.prepare("INSERT INTO members VALUES(?,?,'editor')").run(id, editor);
  const management = 'management.uptimefinch.com';
  function actor(principal) {
    const cookie = secret(),
      csrf = secret();
    db.prepare('INSERT INTO sessions VALUES(?,?,?,?,?,?)').run(
      digest(cookie),
      principal,
      csrf,
      start + 120001,
      start + 3600000,
      'team'
    );
    return async (action, version, values = {}) => {
      const form = new URLSearchParams({
        id,
        binding,
        csrf,
        report,
        operation: randomBytes(18).toString('base64url'),
        action,
        version,
        ...values,
      });
      if (action === 'save') for (const { publicKey } of keys) form.append('keys', publicKey);
      const res = await call('writer/portals', management, '/updates', form.toString(), {
        'content-type': 'application/x-www-form-urlencoded',
        origin: 'https://' + management,
        cookie: '__Host-uf-session=' + cookie,
      });
      assert.equal(res.status, 303, 'maintenance ' + action + ' returned ' + res.status);
    };
  }
  const author = actor(owner),
    reviewer = actor(editor);
  const vote = { confirm: 'on', review_en: 'on', review_tr: 'on' };
  await author('save', 0, {
    stage: 'scheduled',
    reason: 'maintenance',
    change: 'update',
    notify: 'no',
    en: 'Window review',
    tr: 'Planlı bakım',
    zone: 'Europe/Istanbul',
    startOffset: '+03:00',
    endOffset: '+03:00',
    start: '2026-12-01T03:02',
    end: '2026-12-01T03:03',
  });
  await author('submit', 1, vote);
  await reviewer('approve', 2, vote);
  await reviewer('publish', 3, vote);
  const ready = (stage) =>
    db
      .prepare(
        'SELECT 1 FROM editorial_event t JOIN pages p ON p.id=t.page WHERE t.page=? AND head=1 AND t.stage=? AND p.dirty=0'
      )
      .get(id, stage);
  await until(() => ready('scheduled'), 'schedule projection');
  const { anchor } = db.prepare('SELECT anchor FROM editorial_report WHERE page=? AND report=?').get(id, report);
  const route = '/history?lang=en&report=' + anchor;
  assert.match((await call('reader/public', host, route)).data, /Window review/u);
  assert.equal((await call('reader/public', hosts[0], route)).status, 404);
  await stop(writer);
  clock(300001);
  assert.match((await call('reader/public', host, route)).data, /Window review/u);
  await boot('writer');
  await until(() => ready('awaiting-verification'), 'late restart must skip activation');
  assert.match((await call('reader/public', host, route)).data, /Awaiting verification/u);
  assert.equal(db.prepare("SELECT count(*) n FROM editorial_event WHERE stage='active'").get().n, 0);
  assert.equal(db.prepare('SELECT count(*) n FROM maintenance_job').get().n, 0);
  console.log(
    'Packaged two-publisher review, tenant isolation, independent timeline and late maintenance restart passed.'
  );
}
let db;
try {
  for (const name of ['reader', 'writer', 'control', 'public', 'journal', 'checkpoint']) mkdirSync(path(name));
  save();
  clock(4000);
  writeFileSync(
    path('clock.mjs'),
    "import {readFileSync} from 'node:fs';Date.now=()=>Number(readFileSync(new URL('./clock',import.meta.url),'utf8'));"
  );
  writeFileSync(path('hosts.json'), JSON.stringify(hosts));
  for (const flag of ['hold', 'initialize']) writeFileSync(path('control/' + flag), '');
  await stop(await boot('writer'));
  db = new DatabaseSync(path('platform.sqlite'));
  db.function('uptimefinch_now', () => Math.floor(Date.now() / 1000));
  db.exec('PRAGMA busy_timeout=1500;');
  for (let i = 0; i < domains.length; i++) install(db, i);
  config.monitoring = monitoring;
  save();
  const writer = await boot('writer');
  await boot('reader');
  const held = await call('writer/observations', 'ingest.uptimefinch.com', '/v1/observations', '{}');
  assert.equal(held.status, 503);
  assert.equal(JSON.parse(held.data).error, 'unavailable');
  rmSync(path('control/initialize'));
  rmSync(path('control/hold'));
  const count = (table) => db.prepare('SELECT count(*) n FROM ' + table).get().n;
  await until(() => count('observation') === 6, 'both regions must commit all six votes');
  clock(120000);
  for (const submit of submissions) {
    assert.equal((await submit()).status, 202);
    assert.equal((await submit()).status, 200);
  }
  assert.equal(count('observation'), 9);
  assert.equal(count('m1_day'), 0);
  clock(120001);
  await until(() => count('staff_signal WHERE delivered IS NOT NULL') === 3, 'delivery lag');
  assert.equal(count('investigation'), 3);
  assert.equal(count("m1_day WHERE D=1 AND edition='observed'"), 3);
  assert.equal(count("m1_day WHERE H=1 AND edition='revised'"), 3);
  await until(() => count('pages WHERE dirty=1') === 0, 'measurement generation');
  const cursors = [];
  for (const [i, host] of hosts.entries()) {
    const r = db.prepare('SELECT recipients FROM staff_signal WHERE page=?').get('page' + i);
    const expected = config.staff
      .filter((p) => p.monitorDomains.includes(domains[i]))
      .map(({ identity, certificate, factor }) =>
        createHmac('sha256', config.secret)
          .update('staff\0' + JSON.stringify([identity, certificate, factor]))
          .digest('hex')
      );
    assert.equal(expected.length, 2);
    assert.deepEqual(JSON.parse(r.recipients), expected);
    await until(() => existsSync(path('public/' + host + '.json')), 'publication');
    const html = await call('reader/public', host, '/');
    assert.equal(html.status, 200);
    assert.ok(html.data.includes('Example ' + i));
    assert.ok(!html.data.includes('evt-traffic'));
    assert.ok(html.data.includes('id="measurements"'));
    const status = await call('reader/public', host, '/v1/status?lang=tr');
    assert.equal(status.status, 200);
    const body = JSON.parse(status.data);
    assert.equal(body.state, 'degraded');
    assert.deepEqual(
      body.components.map((c) => c.state),
      ['operational', 'degraded']
    );
    assert.equal(body.stale, false);
    const history = await call('reader/public', host, '/history?lang=en&view=measured');
    assert.equal(history.status, 200);
    assert.match(history.data, /2026-11-30/u);
    const feed = JSON.parse((await call('reader/public', host, '/v1/updates?lang=en')).data);
    assert.equal(feed.through, 0);
    cursors.push(feed.next);
  }
  assert.equal(count('notices'), 0);
  assert.equal(count('letters'), 0);
  await stop(writer);
  // Seed independent, approved editorial events. The measured impairment above
  // must not have published a visitor notice or consumed a feed sequence.
  for (const i of hosts.keys()) {
    const page = 'page' + i;
    const { binding } = db.prepare('SELECT binding FROM page_identity WHERE page=?').get(page);
    const { publicKey } = db.prepare('SELECT publicKey FROM service WHERE page=? ORDER BY serviceId LIMIT 1').get(page);
    const at = start + 120001;
    db.exec('BEGIN IMMEDIATE');
    const id = db
      .prepare("INSERT INTO notices(page,service,kind,translations,at,edited) VALUES(?,'Entry','notice',?,?,?)")
      .run(page, JSON.stringify({ en: 'Approved ' + i, tr: 'Yayın ' + i }), at, at).lastInsertRowid;
    db.prepare('INSERT INTO notice_scope VALUES(?,?,?,0)').run(page, id, publicKey);
    db.prepare("INSERT INTO publication_event VALUES(?,?,1,?,1,?,'fixture',?,'notice',?,'incident',0,1)").run(
      page,
      id,
      binding,
      at,
      JSON.stringify([publicKey]),
      id
    );
    db.prepare('UPDATE page_identity SET allocated=1 WHERE page=?').run(page);
    db.prepare('UPDATE pages SET dirty=1,version=version+1 WHERE id=?').run(page);
    db.exec('COMMIT');
  }
  const publisher = await boot('writer');
  for (const [i, host] of hosts.entries()) {
    const page = 'page' + i;
    await until(() => db.prepare('SELECT 1 FROM pages WHERE id=? AND dirty=0').get(page), 'archive projection');
    const delta = JSON.parse((await call('reader/public', host, '/v1/updates?lang=en&after=' + cursors[i])).data);
    assert.equal(delta.through, 1);
    assert.deepEqual(
      delta.events.map((e) => [e.action, e.revision]),
      [['publish', 1]]
    );
    assert.ok((await call('reader/public', host, delta.events[0].href)).data.includes('Approved ' + i));
    assert.equal((await call('reader/public', host, '/v1/updates?lang=en&after=' + cursors[(i + 1) % 3])).status, 410);
  }
  assert.equal(count('publication_receipt'), 3);
  await reviewedWindow(db, publisher);
  db.prepare('VACUUM INTO ?').run(path('checkpoint/platform.sqlite'));
  function validate() {
    return spawnSync(process.execPath, ['/bundle/validate.mjs'], {
      cwd: path('checkpoint'),
      env: { CREDENTIALS_DIRECTORY: root, UF_DISPOSABLE: '1' },
      encoding: 'utf8',
      timeout: 30000,
    });
  }
  const checked = validate();
  assert.equal(checked.status, 0, checked.stderr.slice(-550));
  const original = monitoring.grants[0].audience;
  monitoring.grants[0].audience = 'invalid';
  save();
  assert.equal(validate().status, 1);
  monitoring.grants[0].audience = original;
  save();
  assert.equal(count('letters'), 0);
  console.log(
    'Packaged Relavium, LearnStack and generic tenant passed with two isolated regions, nine receipts and three private duty alerts, three current readbacks and isolated feed revisions.'
  );
} finally {
  db?.close();
  await Promise.all([...children].map(stop));
  rmSync(root, { recursive: true, force: true });
}
