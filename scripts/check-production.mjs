import { encryptText, generateTotpSecret } from '../src/lib/crypto.ts';
import { applicationPlans } from '../src/domain/application-intake.mjs';
import { DatabaseSync } from 'node:sqlite';
import { spawn, spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { randomBytes } from 'node:crypto';
import { request } from 'node:http';
import { setTimeout as wait } from 'node:timers/promises';
import { once } from 'node:events';
// Only exercise the verified, read-only Docker mount.
assert.equal(process.argv.length, 2);
const root = '/bundle';
const dir = mkdtempSync(tmpdir() + '/uf-');
const rev = readFileSync(root + '/REVISION', 'utf8').trim();
const key = () => randomBytes(32).toString('base64url');
const staff = {
  name: 'Alice',
  identity: 'alice',
  certificate: 'a'.repeat(64),
  email: 'alice@example.test',
  roles: ['operations', 'review', 'sales', 'support', 'integrations'],
  factor: 'A'.repeat(32),
};
const children = [];
let logs = '';
for (const name of ['control', 'state', 'public', 'writer', 'reader', 'ledger', 'private'])
  mkdirSync(dir + '/' + name, { mode: 0o700 });
writeFileSync(
  dir + '/private/production.json',
  JSON.stringify({
    from: 'mail@uptimefinch.com',
    customers: [{ access: 'owner', domain: 'example.com', customer: 'fixture', platform: 'fixture', email: 'owner@example.test' }],
    secret: key(),
    mailKey: 're_' + key(),
    staff: [
      staff,
      {
        name: 'Bob',
        email: 'bob@example.test',
        factor: 'B'.repeat(32),
        roles: ['review'],
        identity: 'bob',
        certificate: 'b'.repeat(64),
      },
    ],
  }),
  { mode: 0o600 }
);
writeFileSync(dir + '/hosts.json', '["status.example.com"]');
writeFileSync(dir + '/private/hosts.json', '["status.example.com"]');
writeFileSync(dir + '/control/hold', '');
function get(socket, host, path = '/', body = undefined) {
  return new Promise((resolve, reject) => {
    const req = request(
      {
        signal: AbortSignal.timeout(5000),
        socketPath: dir + '/' + socket + '.sock',
        path,
        method: body ? 'POST' : 'GET',
        headers: {
          host,
          origin: 'https://' + host,
          'x-real-ip': '192.0.2.2',
          'Content-Type': 'application/x-www-form-urlencoded',
        },
      },
      (res) => {
        let text = '';
        res.on('data', (c) => {
          text += c;
        });
        res.on('end', () => resolve({ text, status: res.statusCode, headers: res.headers }));
      }
    );
    req.on('error', reject);
    req.setTimeout(3000, () => req.destroy(new Error('timeout')));
    req.end(body);
  });
}
writeFileSync(
  dir + '/provider.mjs',
  `import {writeFileSync} from 'node:fs';
globalThis.fetch=async()=>{writeFileSync(process.env.STATE_DIRECTORY+'/sending','');await new Promise(r=>setTimeout(r,650));return Response.json({id:'local'})};`
);
async function start(name, disposable = false) {
  const proc = spawn(
    process.execPath,
    ['--enable-source-maps', '--import', dir + '/provider.mjs', root + '/' + name + '.mjs'],
    {
      env: {
        ...(disposable ? { UF_DISPOSABLE: '1', UF_JOURNAL: dir + '/journal', UF_CUSTOMER_LEDGER: dir + '/ledger' } : {}),
        RUNTIME_DIRECTORY: dir + '/' + name,
        CREDENTIALS_DIRECTORY: dir + (name === 'writer' ? '/private' : ''),
        UF_PUBLIC: dir + '/public',
        STATE_DIRECTORY: dir + '/state',
        UF_CONTROL: dir + '/control',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    }
  );
  proc.stdout.on('data', (chunk) => {
    logs += chunk;
  });
  proc.stderr.on('data', (chunk) => {
    logs += chunk;
  });
  children.push(proc);
  const deadline = Date.now() + 10000;
  while (proc.exitCode === null && proc.signalCode === null && Date.now() < deadline) {
    const ready = await get(name + '/monitor', 'localhost', '/ready').catch(error => {
      if (!['ENOENT', 'ECONNREFUSED'].includes(error.code)) throw error;
    });
    if (ready?.status === 200 && ready.text === rev) return;
    await wait(50);
  }
  assert.fail('Service did not report ready for the expected revision: ' + name);
}
async function stop(proc) {
  if (proc.exitCode !== null) return;
  const done = once(proc, 'exit');
  proc.kill('SIGTERM');
  const kill = setTimeout(() => proc.kill('SIGKILL'), 18000);
  try { await done; } finally { clearTimeout(kill); }
}
try {
  writeFileSync(dir + '/control/initialize', '');
  await start('reader');
  await start('writer');
  rmSync(dir + '/control/initialize');
  assert.match((await get('writer/monitor', 'localhost', '/metrics')).text, /uptimefinch_writes_paused 1/u);
  writeFileSync(dir + '/control/deploying', 'pending');
  rmSync(dir + '/control/hold');
  assert.equal((await get('writer/portals', 'uptimefinch.com', '/contact', 'bad=value')).status, 503);
  writeFileSync(dir + '/control/hold', '');
  rmSync(dir + '/control/deploying');
  const portal = 'writer/portals';
  const admin = await get(portal, 'admin.uptimefinch.com', '/signin');
  assert.match(admin.text, /Staff sign-in/);
  assert.ok(admin.headers['x-request-id']);
  assert.equal((await get(portal, 'example.net', '/signin')).status, 404);
  assert.equal((await get(portal, 'admin.uptimefinch.com', '/metrics')).status, 404);
  const site = 'uptimefinch.com',
    management = 'management.uptimefinch.com';
  assert.equal((await get(portal, site, '/contact', 'bad=value')).status, 503);
  assert.match((await get(portal, management, '/signup?lang=tr')).text, /Paketinizi seçin/);
  const css = await get(portal, management, '/ui/portal.css');
  assert.equal(css.status, 200);
  assert.match(css.headers['content-security-policy'], /default-src/);
  assert.equal(css.headers['x-content-type-options'], 'nosniff');
  assert.match(css.text, /\.journey/);
  assert.equal((await get(portal, management, '/help?email=private@example.test')).status, 401);
  assert.match((await get('writer/monitor', 'localhost', '/metrics')).text, /uptimefinch_duration_seconds_bucket/);
  // Missing control storage must keep all writes paused.
  rmSync(dir + '/control/hold');
  rmSync(dir + '/control', { recursive: true });
  assert.equal((await get(portal, site, '/contact', 'bad=value')).status, 503);
  mkdirSync(dir + '/control');
  assert.equal((await get(portal, site, '/contact', 'message=private@example.test')).status, 400);
  writeFileSync(dir + '/control/hold', '');
  assert.equal((await get('reader/public', 'status.example.com')).status, 503);
  writeFileSync(
    dir + '/public/status.example.com.json',
    JSON.stringify({
      host: 'status.example.com',
      title: 'Independent',
      version: 1,
      color: 'forest',
      primary: 'de',
      languages: ['de'],
      services: ['API'],
      items: [],
      expires: Date.now() + 60000,
    })
  );
  rmSync(dir + '/control/hold');
  assert.equal(
    (
      await get(
        portal,
        site,
        '/contact',
        'email=private%40example.test&subject=plans&plan=&website=&message=hello+from+verification'
      )
    ).status,
    201
  );
  for (let n = 0; n < 100 && !existsSync(dir + '/state/sending'); n++) await wait(30);
  assert.ok(existsSync(dir + '/state/sending'));
  await stop(children[1]);
  const db = new DatabaseSync(dir + '/state/platform.sqlite', { readOnly: true });
  assert.equal(db.prepare('SELECT state FROM letters').get().state, 'accepted');
  db.close();
  const seed = new DatabaseSync(dir + '/state/platform.sqlite');
  const now = Date.now(),
    until = now + 15 * 86400000;
  const fixtureSecret = JSON.parse(readFileSync(dir + '/private/production.json', 'utf8')).secret;
  seed.prepare("INSERT INTO principals VALUES ('fixture','management','owner@example.test',?,0)").run(
    encryptText(fixtureSecret,'factor/fixture',generateTotpSecret())
  );
  seed.prepare("INSERT INTO trial_history VALUES('packaged','example.com',?)").run(now);
  seed.prepare("INSERT INTO platforms VALUES('example.com','fixture','team',?,?)").run(until, until);
  seed
    .prepare(
      "INSERT INTO pages(id,owner,domain,host,settings,state,proof,updated,verified,checked,dirty) VALUES('page','fixture','example.com','status.example.com',?,'active','fixture',?,?,?,1)"
    )
    .run(
      JSON.stringify({
        title: 'Packaged writer',
        host: 'status.example.com',
        color: 'forest',
        primary: 'de',
        languages: ['de'],
        services: ['API'],
        plan: 'team',
        version: 1,
      }),
      now,
      now,
      now
    );
  seed.close();
  writeFileSync(dir + '/control/hold', '');
  assert.match((await get('reader/public', 'status.example.com')).text, /Dienststatus/);
  assert.equal((await get('reader/public', 'admin.uptimefinch.com')).status, 404);
  await start('writer');
  const before = logs.length;
  rmSync(dir + '/control/hold');
  for (
    let i = 0;
    i < 60 && !readFileSync(dir + '/public/status.example.com.json', 'utf8').includes('Packaged writer');
    i++
  )
    await wait(50);
  assert.match((await get('reader/public', 'status.example.com')).text, /Packaged writer/);
  await get(portal, management, '/help?email=private@example.test');
  await wait(50);
  assert.ok(logs.slice(before).includes('management_help_read'));
  assert.doesNotMatch(logs, /example\.test|private@|message=|[?]email=|Set-Cookie/i);
  await stop(children.at(-1));
  mkdirSync(dir + '/journal', { mode: 0o700 });
  const settingsPath = dir + '/private/production.json';
  const pilot = readFileSync(settingsPath, 'utf8');
  writeFileSync(settingsPath, JSON.stringify({ ...JSON.parse(pilot), operations: true }));
  rmSync(dir + '/state/sending');
  await assert.rejects(() => start('writer', true));
  assert.ok(!existsSync(dir + '/ledger/continuity.sqlite'));
  writeFileSync(dir + '/control/initialize-customer-ledger', '');
  await start('writer', true);
  rmSync(dir + '/control/initialize-customer-ledger');
  assert.equal((await get('writer/restricted', 'restricted.uptimefinch.com','/page/unknown')).status,403);
  assert.equal((await get('writer/restricted',management,'/page/unknown')).status,404);
  for (const host of [management, 'admin.uptimefinch.com']) {
    for (const path of ['/billing?domain=example.com', '/billing/statement?domain=example.com&id=sample']) {
      const denied = await get(portal, host, path);
      assert.equal(denied.status, 401);
      // Only the language switch may echo the caller's selected domain.
      assert.doesNotMatch(denied.text, /estimate|funding|Packaged writer|owner@example|USD|statement history/i);
      const unknown = await get(portal, host, path.replace('example.com', 'unknown.invalid'));
      assert.equal(unknown.status, denied.status);
      const withoutRequestId = text => text.replace(/<code>[a-f0-9-]{36}<\/code>/u, '<code></code>');
      assert.equal(withoutRequestId(denied.text.replaceAll('example.com', 'unknown.invalid')), withoutRequestId(unknown.text));
    }
  }
  assert.doesNotMatch(logs, /example\.test|private@|message=|[?](?:email|domain)=|Set-Cookie|UF-S-/i);
  const offered = applicationPlans();
  const apply = (plan, who) => get(portal, management, '/access', 'email=' + who + '%40example.test&plan=' + plan);
  const chooser = await get(portal, management, '/signup?lang=en');
  assert.equal(chooser.status, 200);
  for (const plan of ['launch', 'team', 'scale']) {
    const available = offered.includes(plan);
    assert.equal(chooser.text.includes('/signup?plan=' + plan), available);
    assert.equal((await get(portal, management, '/signup?plan=' + plan)).status, available ? 200 : 409);
    if (!available) assert.equal((await apply(plan, 'paused')).status, 409);
  }
  if (!offered.length) {
    assert.match(chooser.text, /Applications are paused/);
    assert.match(chooser.text, /href="\/signin/);
    const inquiry = await get(portal, site, '/contact', 'email=paused%40example.test&subject=pilot&plan=&website=&message=synthetic+pilot');
    assert.equal(inquiry.status, 409);
    assert.match(inquiry.text, /New applications are paused/);
    const state = new DatabaseSync(dir + '/state/platform.sqlite', { readOnly: true });
    assert.equal(state.prepare("SELECT 1 FROM contacts WHERE topic='pilot'").get(), undefined);
    assert.equal(state.prepare("SELECT 1 FROM challenges WHERE email='paused@example.test'").get(), undefined);
    state.close();
  }
  if (offered.length) assert.equal((await apply(offered[0],'applicant')).status, 200);
  const fixture = new DatabaseSync(dir + '/writer/qualification.sqlite', { readOnly: true });
  const access = fixture.prepare('SELECT code FROM inbox WHERE recipient=? AND expires>?');
  if (offered.length) {
    for (let n = 0; n < 100 && !access.get('applicant@example.test', Date.now()); n++) await wait(30);
    assert.ok(/^\d{8}$/u.test(access.get('applicant@example.test', Date.now())?.code));
  }
  assert.equal(access.get('paused@example.test', Date.now()), undefined);
  fixture.close();
  assert.ok(!existsSync(dir + '/state/sending'));
  await stop(children.at(-1));
  assert.ok(!existsSync(dir + '/writer/qualification.sqlite'));
  // Boot the packaged v2 path with no grants on the isolated network. The writer must
  // retain its protected intent, refuse trust and never fall back to the legacy sender.
  const route = (profile) => ({
    mode: 'send', origin: 'https://127.0.0.1:3100',
    scope: 'hodetech/uptimefinch/' + profile + '/development',
    address: profile + '@example.org', policyRevision: 1, perMinute: 60, perHour: 5,
  });
  const connected = { ...JSON.parse(pilot), operations: true, hodeConnect: {
    accounts: { ...route('accounts'), classify: ['verify-account'] }, operations: route('operations'),
  } };
  delete connected.mailKey;
  writeFileSync(settingsPath, JSON.stringify(connected));
  await start('writer', true);
  if (offered.length) assert.equal((await apply(offered[0], 'connected')).status, 200);
  const mail = new DatabaseSync(dir + '/state/platform.sqlite', { readOnly: true });
  const refused = mail.prepare("SELECT 1 FROM hc_feed WHERE scope=? AND fault='trust_missing'");
  for (let n = 0; n < 100 && !refused.get(connected.hodeConnect.accounts.scope); n++) await wait(30);
  assert.ok(refused.get(connected.hodeConnect.accounts.scope));
  for (const [profile, { scope }] of Object.entries(connected.hodeConnect))
    assert.ok(mail.prepare("SELECT 1 FROM hc_profile WHERE scope=? AND purpose=? AND acceptedTotal=0 AND deliveredTotal=0").get(scope, profile));
  if (offered.length) assert.ok(mail.prepare("SELECT 1 FROM hc_outbox WHERE api=2 AND purpose='accounts' AND attempts=0 AND payload IS NOT NULL").get());
  mail.close();
  assert.ok(!existsSync(dir + '/state/sending'));
  await stop(children.at(-1));
  for (const [folder, name] of [
    ['ledger', 'continuity'],
    ['state', 'restricted'],
    ['state', 'platform'],
  ]) {
    const copy = new DatabaseSync(dir + '/' + folder + '/' + name + '.sqlite');
    copy.prepare('VACUUM INTO ?').run(dir + '/private/' + name + '.sqlite');
    copy.close();
  }
  const validate = () =>
    spawnSync(process.execPath, [root + '/validate.mjs'], {
      cwd: dir + '/private',
      env: { CREDENTIALS_DIRECTORY: dir + '/private', UF_DISPOSABLE: '1' },
      encoding: 'utf8',
    });
  const commercial = new DatabaseSync(dir + '/private/platform.sqlite', { readOnly: true });
  assert.equal(commercial.prepare("SELECT name FROM schema_migrations WHERE version=17").get().name, 'commercial-followup');
  assert.equal(commercial.prepare("SELECT name FROM schema_migrations WHERE version=18").get().name, 'commercial-integrity');
  assert.equal(commercial.prepare("SELECT name FROM schema_migrations WHERE version=19").get().name, 'monitoring-requests');
  assert.equal(commercial.prepare("SELECT name FROM schema_migrations WHERE version=20").get().name, 'application-checkout');
  assert.equal(commercial.prepare("SELECT name FROM schema_migrations WHERE version=21").get().name, 'hodeconnect-outbox');
  assert.equal(commercial.prepare("SELECT name FROM schema_migrations WHERE version=22").get().name, 'hodeconnect-rest-v2');
  assert.equal(commercial.prepare("SELECT name FROM schema_migrations WHERE version=23").get().name, 'mail-delivery-controls');
  assert.equal(commercial.prepare("SELECT name FROM schema_migrations WHERE version=24").get().name, 'mail-reconciliation');
  assert.equal(commercial.prepare("SELECT name FROM schema_migrations WHERE version=25").get().name, 'mail-delivery-evidence');
  assert.equal(commercial.prepare("SELECT name FROM schema_migrations WHERE version=26").get().name, 'scoped-audit');
  commercial.close();
  const result = validate();
  assert.equal(result.status, 0, result.stderr);
  if (offered.length) {
    const db = new DatabaseSync(dir + '/private/platform.sqlite');
    const row = db.prepare('SELECT id,payload FROM hc_outbox LIMIT 1').get();
    db.prepare("UPDATE hc_outbox SET payload='invalid' WHERE id=?").run(row.id);
    assert.notEqual(validate().status, 0);
    db.prepare('UPDATE hc_outbox SET payload=? WHERE id=?').run(row.payload, row.id);
    db.close();
  }
  // Exercise a populated campaign on the isolated copy. A malformed proof must stop the packaged validator.
  const campaigns = new DatabaseSync(dir + '/private/platform.sqlite');
  campaigns.prepare("INSERT INTO promotions VALUES('op','op','digest','Pilot','days',1,'team',NULL,?,?,1,1,1,NULL,NULL)").run(now,until);
  campaigns.prepare("INSERT INTO promotion_hold VALUES('example.com','op','fixture',?,?)").run('a'.repeat(64),now+300000);
  campaigns.close();
  const populated = validate();
  assert.equal(populated.status,0,populated.stderr);
  const invalid = new DatabaseSync(dir + '/private/platform.sqlite');
  invalid.exec("UPDATE promotion_hold SET stamp='invalid'");
  invalid.close();
  assert.notEqual(validate().status,0);
  const repair = new DatabaseSync(dir + '/private/platform.sqlite');
  repair.exec('DELETE FROM promotion_hold');
  repair.close();
  assert.equal(validate().status,0);
  const wrong = new DatabaseSync(dir + '/private/continuity.sqlite');
  wrong.exec('UPDATE anchor SET revision=revision+1');
  wrong.close();
  assert.notEqual(validate().status, 0);
  rmSync(dir + '/private/continuity.sqlite');
  rmSync(dir + '/private/restricted.sqlite');
  await start('writer', true);
  await stop(children.at(-1));
  writeFileSync(settingsPath, pilot);
  const future = new DatabaseSync(dir + '/state/platform.sqlite');
  future.exec("INSERT INTO schema_migrations VALUES (999,'next-version','2030-01-01','invalid')");
  future.close();
  await assert.rejects(() => start('writer'));
  assert.ok(children.at(-1).exitCode !== null);
  rmSync(dir + '/state/platform.sqlite');
  await assert.rejects(() => start('writer'));
  assert.ok(!existsSync(dir + '/state/platform.sqlite'));
  console.log('Production archive boot, isolation, maintenance, telemetry, reader continuity and restart passed.');
} finally {
  await Promise.all(children.map(stop));
  rmSync(dir, { recursive: true, force: true });
}
