// Paired offline exercise. Nothing is installed or written in the HodeConnect checkout.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes, X509Certificate } from 'node:crypto';
import { once } from 'node:events';
import { accessSync, constants, realpathSync, readdirSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, isAbsolute, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import pg from 'pg';
import { generateTotpSecret, totpCode } from '../src/lib/crypto.ts';
import { portals } from '../src/release/app.ts';
import { Store, origins } from '../src/release/core.ts';
import { profiles, validateRoutes } from '../src/release/hodeconnect/catalog.ts';
import { connect, loadIdentities, rights, utc } from '../src/release/hodeconnect/client.ts';
import { render } from '../src/release/hodeconnect/content.ts';
import { feed, readFeed } from '../src/release/hodeconnect/feed.ts';
import { worker } from '../src/release/hodeconnect/worker.ts';
import templates from '../src/release/hodeconnect/templates.json' with { type: 'json' };
import { exerciseFleet, mailbox } from './m4f-pair.mjs';

assert.equal(process.argv.length, 3, 'Supply the pinned HodeConnect checkout');
const root = realpathSync(resolve(import.meta.dirname, '../../HodeConnect'));
assert.equal(realpathSync(process.argv[2]), root, 'Expected the paired sibling checkout');
const dockerPath = existsSync('/usr/local/bin/docker') ? '/usr/local/bin/docker' : '/usr/bin/docker';
const revision = '5380b20ad756aad5bf9e99445b99a0d989e9ae8f';
assert.equal(
  execFileSync('/usr/bin/git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim(),
  revision
);

function pnpmPath() {
  for (const bin of (process.env.PATH ?? '').split(delimiter)) {
    if (!isAbsolute(bin)) continue;
    try {
      const file = realpathSync(join(bin, 'pnpm'));
      const stat = statSync(file);
      if (!stat.isFile() || ![0, process.getuid()].includes(stat.uid) || (stat.mode & 0o022)) continue;
      accessSync(file, constants.X_OK);
      return file;
    } catch {
      // Absent, broken or inaccessible candidate. Continue to the next absolute directory.
    }
  }
  throw new Error('Put a private, executable pnpm installation on PATH for the offline check.');
}

const pnpm = pnpmPath();
async function build(dir) {
  // Neither an ignored dist/ nor uncommitted changes can alter this exercise.
  const run = (command, ...args) =>
    execFileSync(command, args, {
      cwd: dir,
      env: {
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        CI: '1',
        COREPACK_ENABLE_NETWORK: '0',
        PNPM_CONFIG_MANAGE_PACKAGE_MANAGER_VERSIONS: 'false',
      },
    });
  const inputs = [
    'src',
    'test',
    'scripts',
    'contracts',
    'db',
    'package.json',
    'tsconfig.json',
    'pnpm-lock.yaml',
    'pnpm-workspace.yaml',
  ];
  run('/usr/bin/git', '-C', root, 'archive', '-o', join(dir, 'source.tar'), revision, '--', ...inputs);
  run('/usr/bin/tar', '-xf', 'source.tar');
  assert.equal(
    createHash('sha256').update(readFileSync(join(dir, 'contracts/v2.openapi.json'))).digest('hex'),
    '910e986c465db221a78cb42680043b0cac8d5ab6aaabe4d472336a6b06013488',
    'M4f contract drift'
  );
  run(pnpm, 'install', '--offline', '--frozen-lockfile', '--ignore-scripts');
  run(join(dir, 'node_modules/.bin/tsc'));
  const source = (name) => import(pathToFileURL(join(dir, 'dist', name + '.js')).href);
  const { server } = await source('src/api/http');
  const { certificates } = await source('scripts/explorer/certificates');
  const { registry, digest } = await source('src/access/registry');
  const { Vault } = await source('src/access/vault');
  const { Store: Service } = await source('src/storage/store');
  const { dispatch } = await source('src/delivery/worker');
  const { Sink } = await source('src/delivery/sink');
  const { control } = await source('src/access/control');
  const { verifyPrivileges } = await source('src/access/database');
  const { applyRules, usage } = await source('src/staff/usage');
  const { rawAlert } = await source('src/delivery/ses/copies');
  return {
    server, certificates, registry, digest, Vault, Service, dispatch, Sink,
    control, verifyPrivileges, applyRules, usage, rawAlert,
  };
}

const token = () => randomBytes(32).toString('base64url');
const recipient = 'operator@example.org';
const samples = {
  accounts: [
    { kind: 'sign-in-code', code: '012345' },
    { kind: 'verify-account', code: '01234567' },
    { kind: 'recover-access', code: '01234567' },
  ],
  alerts: ['degraded', 'down', 'recovered'].map((state) => ({
    kind: 'monitor-change',
    monitor: 'Service 1234567890',
    state,
    incidentId: '42-1',
  })),
  billing: [{ kind: 'renewal-reminder', plan: 'Team', renewalDate: '2027-01-01' }],
  operations: [
    { kind: 'application-decision' },
    { kind: 'application-received' },
    { kind: 'workspace-ready' },
    { kind: 'owner-invite', plan: 'scale' },
    { kind: 'team-invite' },
    { kind: 'support-reply' },
    { kind: 'term-correction' },
    { kind: 'staff-inquiry' },
  ],
};
assert.deepEqual(new Set(profiles.flatMap((p) => samples[p].map((v) => v.kind))), new Set(Object.keys(templates)));
const classes = {
  accounts: 'identity',
  alerts: 'notification',
  billing: 'transactional',
  operations: 'transactional',
};

function fixture(hc, profile, dir, { name = profile, members = [profile], classifications, oneClickOrigins } = {}) {
  hc.certificates(dir);
  const expiresAt = utc(Date.now() + 3600000);
  for (const right of rights) {
    const put = (name, contents) =>
      writeFileSync(join(dir, 'hc-' + profile + '-' + right + '-' + name), contents, { mode: 0o400, flag: 'wx' });
    put('token', token());
    put('expires', expiresAt);
    for (const name of ['client-key.pem', 'client.pem', 'ca.pem']) put(name, readFileSync(join(dir, name)));
  }
  const ids = loadIdentities(profile, dir);
  const restricted = members.length > 1 ? { ...ids['messages.write'], token: token() } : undefined;
  const certificate = new X509Certificate(ids['messages.write'].cert);
  const address = profile + '@uptimefinch.example.org';
  // HodeConnect's sink has three internal transport slots. The product sender is the v2 profile.
  const transport = profile === 'operations' ? 'billing' : profile;
  const [app] = hc.registry([
    {
      organization: 'hodetech',
      project: 'uptimefinch',
      app: name,
      environment: 'development',
      enabled: true,
      from: { [transport]: address },
      route: { type: 'sink', ...(oneClickOrigins && { oneClickOrigins }) },
      messaging: {
        revision: 1,
        copies: false,
        managed: false,
        schedule: false,
        senders: members.map((p) => ({ profile: p, address, transport, class: classes[p] })),
        ...(classifications && { classifications }),
      },
      workload: certificate.fingerprint256.replaceAll(':', '').toLowerCase(),
      credentials: [...rights.map((right) => ({
        apiVersion: 2,
        sha256: hc.digest(ids[right].token),
        scopes: [right],
        expiresAt: new Date(expiresAt).toISOString(),
      })), ...(restricted ? [{
        apiVersion: 2, sha256: hc.digest(restricted.token), scopes: ['messages.write'],
        profiles: ['operations'], expiresAt,
      }] : [])],
    },
  ]);
  return { ids, app, address, restricted };
}

async function login(route, client, deliver) {
  const factor = generateTotpSecret();
  const store = new Store(':memory:', {
    secret: token(),
    from: 'app@example.org',
    hodeConnect: { accounts: route },
    staff: [
      { name: 'Operator', email: recipient, roles: ['operations', 'sales', 'support', 'integrations'], factor },
    ],
  });
  try {
    const { admin } = portals(store);
    const post = (path, fields, cookie = '') =>
      admin.request(origins.admin + path, {
        method: 'POST',
        headers: { origin: origins.admin, 'x-real-ip': '192.0.2.1', cookie },
        body: new URLSearchParams(fields),
      });
    const response = await post('/access?lang=tr', { email: recipient });
    assert.equal(response.status, 200);
    const cookie = response.headers.get('set-cookie').split(';')[0];
    assert.equal(store.db.get('SELECT 1 FROM letters'), undefined);
    const tick = worker(store, 'accounts', () => client);
    assert.equal(await tick.events(), 'empty');
    assert.equal(await tick.work(), 'admitted');
    const mail = await deliver();
    assert.ok(mail.to.address === recipient && mail.from.address === route.address);
    const code = mail.text.match(/\b\d{6}\b/u)?.[0];
    assert.ok(code && mail.html.includes(code));
    const expected = render('tr-TR', { kind: 'sign-in-code', code });
    assert.ok(mail.subject === expected.subject && mail.text === expected.text);
    assert.equal(await readFeed(store, client, feed(store, route.scope)), 'events');
    const row = store.db.get('SELECT * FROM hc_outbox');
    assert.equal(row.state, 'delivered');
    assert.equal(await tick.proof(), 'evidence');
    assert.ok(store.db.get("SELECT 1 FROM hc_proof WHERE job=? AND state='delivered'", [row.id]));
    assert.ok(store.db.get("SELECT 1 FROM hc_profile WHERE purpose='accounts' AND acceptedTotal=1 AND deliveredTotal=1"));
    assert.equal(row.payload, null);
    assert.equal(row.intentKey, null);
    assert.equal(row.api, 2);
    assert.equal(row.recipientRole, 'to');
    assert.equal(row.recipientIndex, 0);
    assert.equal(row.initial, 'queued');
    assert.deepEqual(JSON.parse(row.selection), {
      mode: 'direct',
      resolvedLocale: 'tr-TR',
      senderProfile: 'accounts',
      policyRevision: route.policyRevision,
    });
    assert.match(row.message, /^msg_/u);
    assert.match(row.submission, /^sub_/u);
    assert.equal((await post('/verify', { code }, cookie)).status, 200);
    assert.equal(store.db.get('SELECT 1 FROM sessions'), undefined);
    assert.equal((await post('/verify', { code: totpCode(factor, store.now) }, cookie)).status, 303);
    assert.equal(store.db.all('SELECT 1 FROM sessions').length, 1);
    console.log('accounts · Turkish workforce login through outbox, sink, event feed and authenticator passed');
  } finally {
    store.db.close();
  }
}

async function denials(profile, route, ids) {
  const refused = { status: 200, code: 'trust', detail: 'capabilities' };
  const discovery = (overrides, identities = ids) =>
    connect(profile, { ...route, ...overrides }, identities).discovery();
  await assert.rejects(discovery({ scope: 'hodetech/uptimefinch/other/development' }), {
    status: 403,
    code: 'forbidden',
  });
  await assert.rejects(discovery({ policyRevision: 2 }), refused);
  await assert.rejects(discovery({ address: route.address.toUpperCase() }), refused);
  const writer = ids['messages.write'];
  await assert.rejects(
    discovery({}, { ...ids, 'messages.write': ids['messages.read'], 'messages.read': writer }),
    refused
  );
  await assert.rejects(discovery({}, { ...ids, 'messages.write': { ...writer, ca: writer.cert } }), {
    status: 0,
    code: 'trust',
  });
  const reader = connect(profile, route, { ...ids, 'messages.write': undefined });
  await reader.discovery('read');
  assert.equal((await reader.events()).items.length, 0);
  await assert.rejects(reader.discovery('write'), { status: 0, code: 'trust' });
}

async function directFields(client, body) {
  const validate = (fields) => client.validate(JSON.stringify({ ...body, ...fields }));
  // The sender grammar is narrower. A percent sign remains legal in a recipient local part.
  await validate({ to: [{ address: 'team%ops@example.org' }] });
  for (const fields of [
    { sender: { ...body.sender, address: 'team%ops@example.org' } },
    { to: [{ address: 'operator@example.123' }] },
    { content: { ...body.content, subject: 'A\u2028B' } },
    { content: { ...body.content, locale: 'tr_TR' } },
  ]) await assert.rejects(validate(fields), { status: 422, code: 'invalid_message' });
  // Copies are disabled, so the grant check precedes recipient deduplication.
  await assert.rejects(validate({ to: [...body.to, { address: recipient.toUpperCase() }] }),
    { status: 403, code: 'forbidden' });
}

async function cancellations(client, body) {
  const cursor = (await client.events()).nextCursor;
  const invalid = JSON.stringify({ ...body, sender: { ...body.sender, address: recipient } });
  await assert.rejects(client.validate(invalid), { status: 422, code: 'sender_unavailable' });
  const copies = JSON.stringify({ ...body, to: [...body.to, { address: 'copy@example.org' }] });
  await assert.rejects(client.validate(copies), { status: 403, code: 'forbidden' });
  await assert.rejects(client.validate(JSON.stringify({ ...body, expiresAt: undefined })), {
    status: 422,
    code: 'invalid_message',
  });

  const raw = JSON.stringify(body);
  const blocked = token();
  await assert.rejects(client.lookup(blocked, raw), { status: 404, code: 'missing' });
  assert.deepEqual(await client.cancelSubmission(blocked), { cancelled: true });
  assert.deepEqual(await client.lookup(blocked, raw), { cancelled: true });
  await assert.rejects(client.submit(blocked, raw), { status: 409, code: 'cancelled' });
  assert.equal((await client.events(cursor)).items.length, 0);

  // Exercise both cancellation APIs while queued, then verify the original receipt is immutable.
  for (const byId of [true, false]) {
    const key = token();
    const payload = JSON.stringify({ ...body, reference: token() });
    const receipt = await client.submit(key, payload);
    const id = receipt.recipients[0].messageId;
    if (byId) assert.equal((await client.cancel(id)).state, 'cancelled');
    const cancelled = await client.cancelSubmission(key);
    const status = await client.status(id);
    assert.equal(status.state, 'cancelled');
    assert.deepEqual(cancelled, { id: receipt.id, recipientCount: 1, results: [status] });
    assert.deepEqual(await client.lookup(key, payload), receipt);
    assert.deepEqual(await client.submit(key, payload), receipt);
  }
  const page = await client.events(cursor);
  assert.equal(page.items.filter((e) => e.kind === 'cancellation').length, 2);
  return page.nextCursor;
}

async function messages(profile, route, client, deliver) {
  const sender = { profile, address: route.address };
  let cursor;
  let lastId;
  for (const locale of ['tr-TR', 'en-US']) {
    for (const sample of samples[profile]) {
      const content = render(locale, sample);
      assert.equal(content.locale, locale);
      if (sample.code) assert.ok(content.text.includes(sample.code) && content.html.includes(sample.code));
      const body = {
        sender,
        to: [{ address: recipient }],
        content,
        reference: token(),
        expiresAt: utc(Date.now() + 180000),
      };
      const raw = JSON.stringify(body);
      const selection = { mode: 'direct', resolvedLocale: locale, senderProfile: profile, policyRevision: 1 };
      assert.deepEqual(await client.validate(raw), { valid: true, recipientCount: 1, selection });
      if (profile === 'accounts' && cursor === undefined) await directFields(client, body);
      cursor ??= await cancellations(client, body);

      const key = token();
      const [accepted, replay] = await Promise.all([client.submit(key, raw), client.submit(key, raw)]);
      assert.deepEqual(replay, accepted);
      assert.deepEqual(accepted.selection, selection);
      assert.equal(accepted.expiresAt, body.expiresAt);
      const id = accepted.recipients[0].messageId;
      assert.match(accepted.id, /^sub_/u);
      assert.match(id, /^msg_/u);
      assert.deepEqual(accepted.recipients, [
        { role: 'to', index: 0, messageId: id, state: 'queued', revision: 1 },
      ]);
      await assert.rejects(client.submit(key, JSON.stringify({ ...body, reference: token() })), {
        status: 409,
        code: 'conflict',
      });
      assert.equal((await client.status(id)).state, 'queued');
      const mail = await deliver();
      assert.ok(mail.from.address === route.address && mail.to.address === recipient);
      assert.equal(mail.tracking, 'disabled');
      assert.ok(!mail.replyTo && !mail.visible && !mail.version2.files.length && !mail.version2.extraTo.length);
      assert.ok(mail.text === content.text && mail.subject === content.subject && mail.html === content.html);
      await assert.rejects(client.cancel(id), { status: 409, code: 'too_late' });
      const cancellation = await client.cancelSubmission(key);
      const status = await client.status(id);
      assert.equal(status.state, 'delivered');
      assert.equal(status.reference, body.reference);
      assert.deepEqual(cancellation, { id: accepted.id, recipientCount: 1, results: [status] });
      assert.deepEqual(await client.lookup(key, raw), accepted);
      assert.deepEqual(await client.submit(key, raw), accepted);
      const page = await client.events(cursor);
      assert.equal(page.items.filter((e) => e.kind === 'admission').length, 1);
      assert.ok(page.items.every((e) => e.message.id === id));
      assert.deepEqual(page.items.at(-1).message, status);
      const empty = await client.events(page.nextCursor);
      assert.equal(empty.items.length, 0);
      cursor = empty.nextCursor;
      lastId = id;
    }
  }
  return lastId;
}

async function lab(hc, service, scratch, profile, options, run) {
  const dir = mkdtempSync(join(scratch, 'tls-'));
  const { app, ids, address, restricted } = fixture(hc, profile, dir, options);
  await service.ready(app);
  const api = hc.server([app], service, undefined, dir);
  try {
    api.listen(0, '127.0.0.1');
    await once(api, 'listening');
    const route = {
      origin: 'https://127.0.0.1:' + api.address().port,
      scope: 'hodetech/uptimefinch/' + app.app + '/development',
      mode: 'send',
      address,
      policyRevision: 1,
      perMinute: 600,
      perHour: 50,
      ...(options && { eventOwner: profile }),
    };
    return await run({ app, ids, route, api, restricted });
  } finally {
    api.close();
    api.closeAllConnections();
    rmSync(dir, { recursive: true, force: true });
  }
}

async function exercise(hc, service, profile, priorId, run) {
  return run(profile, undefined, async ({ app, ids, route }) => {
    validateRoutes({ [profile]: route }, true);
    const client = connect(profile, route, ids);
    const limits = await client.discovery();
    assert.deepEqual(limits.quota, { revision: 0, mode: 'off' });
    assert.equal(limits.retentionDays, 32);
    assert.equal(limits.perMinute, route.perMinute);
    assert.equal(limits.perHour, route.perHour);
    if (priorId) await assert.rejects(client.status(priorId), { status: 404, code: 'missing' });
    await denials(profile, route, ids);
    const sink = mailbox(hc, service, app);
    if (profile === 'accounts') await login(route, client, sink.deliver);
    const id = await messages(profile, route, client, sink.deliver);
    await sink.empty(samples[profile].length * 2 + Number(profile === 'accounts'));
    console.log(profile, '·', samples[profile].length * 2, 'EN/TR sink deliveries and REST v2 checks passed');
    return id;
  });
}

async function database(scratch, port, password) {
  const db = { host: '127.0.0.1', port, database: 'postgres', ssl: false, connectionTimeoutMillis: 2000 };
  const admin = new pg.Pool({ ...db, user: 'postgres', password });
  const runtime = token();
  const api = token();
  const operator = token();
  const reports = token();
  try {
    for (let i = 0; i < 60; i++) {
      try {
        await admin.query('SELECT 1');
        break;
      } catch {
        if (i === 59) throw new Error('PostgreSQL startup failed');
        await delay(250);
      }
    }
    await admin.query(
      'create role hm_migrator nosuperuser nobypassrls noinherit; grant create on database postgres to hm_migrator; grant create on schema public to hm_migrator;'
    );
    const migrations = Array.from({ length: 13 }, (_, i) => String(i + 1).padStart(3, '0') + '.sql');
    const files = readdirSync(join(scratch, 'db')).filter((file) => /^\d+\.sql$/u.test(file));
    assert.deepEqual(files.sort((a, b) => a.localeCompare(b)), migrations, 'Review M4f database migrations');
    for (const name of migrations) {
      const sql = readFileSync(join(scratch, 'db', name), 'utf8');
      await admin.query('SET ROLE hm_migrator;\n' + sql + '\nRESET ROLE;');
    }
    // The HTTP service only gets the producer's API rights, not worker, control or reporting privileges.
    await admin.query(`create role hm_operator login password '${operator}' nosuperuser nobypassrls noinherit;
      create role hm_api login password '${api}' nosuperuser nobypassrls noinherit;
      create role hm_platform nologin; create role hm_inbox nologin; create role hm_worker nologin;
      create role hm_reports login password '${reports}' nosuperuser nobypassrls noinherit;`);
    for (const name of ['roles.sql', 'operator.sql', 'reports.sql']) {
      await admin.query(readFileSync(join(scratch, 'db', name), 'utf8'));
    }
    // Synthetic sink settlement also records feedback. Non-deployment transactions lazily initialize
    // the stream and publish capacity limits. Keep all other rights pinned to the producer's role file.
    await admin.query(`create role hodeconnect login password '${runtime}' nosuperuser nobypassrls noinherit;
      grant hm_worker,hm_inbox to hodeconnect with inherit true, set false;
      grant execute on function hm_publish to hodeconnect;
      grant insert(scope,key_check,safety) on hm_stream to hodeconnect;`);
  } finally {
    await admin.end();
  }
  const apiPool = new pg.Pool({ ...db, user: 'hm_api', password: api });
  try {
    const { rows } = await apiPool.query(`SELECT current_user='hm_api'
      AND NOT pg_has_role('hm_migrator','MEMBER')
      AND has_column_privilege('hm_delivery','cancel_requested','SELECT')
      AND has_column_privilege('hm_delivery','accepted','SELECT')
      AND has_column_privilege('hm_delivery','delivered','SELECT')
      AND has_column_privilege('hm_message','cancel_requested','SELECT')
      AND has_column_privilege('hm_message','cancel_requested','UPDATE')
      AND has_column_privilege('hm_stream','last_api_at','UPDATE')
      AND has_column_privilege('hm_stream','last_feed_at','UPDATE') AS ready`);
    assert.equal(rows[0].ready, true);
    return {
      pool: new pg.Pool({ ...db, user: 'hodeconnect', password: runtime }),
      api: apiPool,
      operator: new pg.Pool({ ...db, user: 'hm_operator', password: operator }),
      reports: new pg.Pool({ ...db, user: 'hm_reports', password: reports }),
    };
  } catch (error) {
    await apiPool.end();
    throw error;
  }
}

const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'uf-hodeconnect-')));
let stage = 'offline build';
try {
  const hc = await build(scratch);
  stage = 'local Docker';
  const env = { HOME: process.env.HOME, PATH: process.env.PATH, POSTGRES_PASSWORD: token() };
  const docker = (...args) => execFileSync(dockerPath, args, { encoding: 'utf8', env }).trim();
  const host = docker('context', 'inspect', '--format', '{{.Endpoints.docker.Host}}');
  assert.ok(host.startsWith('unix:///'), 'Use a local Docker socket');
  const local = (...args) => docker('--host', host, ...args);
  const container = local(
    'run',
    '--pull=never',
    '--rm',
    '-d',
    '-p',
    '127.0.0.1::5432',
    '-e',
    'POSTGRES_PASSWORD',
    '--cap-drop=ALL',
    '--cap-add=CHOWN',
    '--cap-add=DAC_OVERRIDE',
    '--cap-add=FOWNER',
    '--cap-add=SETGID',
    '--cap-add=SETUID',
    'postgres@sha256:4ef4dbc939d61acea57712655ddb4b4ab27419c913f94cca0cd57cb3ea3c2280'
  );
  try {
    stage = 'PostgreSQL 18';
    const endpoint = local('port', container, '5432/tcp');
    assert.match(endpoint, /^127\.0\.0\.1:\d+$/u);
    const db = await database(scratch, Number(endpoint.split(':')[1]), env.POSTGRES_PASSWORD);
    try {
      const vault = new hc.Vault(randomBytes(32));
      const service = new hc.Service(db.pool, vault);
      assert.equal(await hc.verifyPrivileges(db.api, 'api'), true);
      const run = lab.bind(null, hc, new hc.Service(db.api, vault), scratch);
      let previous;
      for (const profile of profiles) {
        stage = profile;
        previous = await exercise(hc, service, profile, previous, run);
      }
      stage = 'M4f fleet';
      await exerciseFleet(hc, db, service, vault, run);
    } finally {
      await Promise.all(Object.values(db).map((pool) => pool.end()));
    }
  } finally {
    local('rm', '-f', container);
  }
} catch (error) {
  // Never print envelopes, credentials or database diagnostics on a failed assertion.
  const location = error.stack?.match(/(?:check-hodeconnect|m4f-pair|m4f-subscriber)\.mjs:\d+:\d+/u)?.[0];
  console.error('Paired HodeConnect check failed at', stage, location ?? '');
  process.exitCode = 1;
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
