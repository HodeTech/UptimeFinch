// Paired offline exercise. Uses only a built checkout and a fresh loopback database.
import { execFileSync } from 'node:child_process';
import { randomBytes, X509Certificate } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import assert from 'node:assert/strict';
import pg from 'pg';
import { connect, rights, utc } from '../src/release/hodeconnect/client.ts';
import { contracts, profiles, validateRoutes } from '../src/release/hodeconnect/catalog.ts';
import { Store, origins } from '../src/release/core.ts';
import { portals } from '../src/release/app.ts';
import { worker } from '../src/release/hodeconnect/worker.ts';
import { feed, readFeed } from '../src/release/hodeconnect/feed.ts';
import templates from '../src/release/hodeconnect/templates.json' with { type: 'json' };

assert.equal(process.argv.length, 3, 'Supply the built HodeConnect checkout');
const root = resolve(process.argv[2]);
const git = (...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' }).trim();
assert.equal(git('rev-parse', 'HEAD'), 'cd65a7c12da12970957f9f1398d9579675fc0d19');
assert.equal(git('status', '--porcelain', '--', 'src', 'db', 'contracts'), '');
const source = (name) => import(pathToFileURL(join(root, 'dist', name + '.js')).href);
const { server } = await source('src/api/http');
const { certificates } = await source('scripts/explorer/certificates');
const { registry, digest } = await source('src/access/registry');
const { Vault } = await source('src/access/vault');
const { Store: Service } = await source('src/storage/store');
const { dispatch } = await source('src/delivery/worker');
const { Sink } = await source('src/delivery/sink');
const { compose } = await source('src/messages/engine');
const { submission, variableSchema } = await source('src/api/openapi');
const token = () => randomBytes(32).toString('base64url');
const dbPassword = token();
const docker = (...args) =>
  execFileSync('docker', args, {
    encoding: 'utf8',
    env: { ...process.env, POSTGRES_PASSWORD: dbPassword },
  }).trim();
const container = docker(
  'run',
  '--pull=never',
  '--rm',
  '-d',
  '-p',
  '127.0.0.1::5432',
  '-e',
  'POSTGRES_PASSWORD',
  'postgres:18'
);
const brand = {
  name: 'UptimeFinch',
  domain: 'uptimefinch.example.org',
  revision: 'uf-brand-1',
  accent: '#007660',
  logo: 'pulse-1',
};
const samples = {
  accounts: { code: '012345', validMinutes: 10 },
  alerts: { monitor: 'API', state: 'degraded', incidentId: 'case_01' },
  billing: { plan: 'Team', renewalDate: utc(Date.now() + 86400000).slice(0, 10), accountPage: 'billing' },
};
async function exercise(service, profile) {
  const dir = mkdtempSync(join(tmpdir(), 'uf-pair-'));
  let api, store;
  try {
    certificates(dir);
    const file = (name) => readFileSync(join(dir, name));
    const cert = file('client.pem');
    const ids = Object.fromEntries(
      rights.map((r) => [
        r,
        {
          token: token(),
          ca: file('ca.pem'),
          cert,
          key: file('client-key.pem'),
          bindingEnd: Date.now() + 3600000,
        },
      ])
    );
    const scope = 'hodetech/uptimefinch/' + profile + '/development';
    const { key, version } = contracts[profile];
    const revision = 'uf-' + profile + '-1';
    const copy = templates[profile];
    const product = { owner: scope, revision, sender: profile, key, version, copy };
    const [app] = registry([
      {
        organization: 'hodetech',
        project: 'uptimefinch',
        app: profile,
        environment: 'development',
        enabled: true,
        from: { [profile]: profile + '@' + brand.domain },
        route: { type: 'sink' },
        limitPerMinute: 600,
        recipientLimitPerHour: 50,
        ...(profile === 'billing' ? { accountOrigin: 'https://management.example.org' } : {}),
        workload: new X509Certificate(cert).fingerprint256.replaceAll(':', '').toLowerCase(),
        credentials: rights.map((r) => ({
          sha256: digest(ids[r].token),
          scopes: [r],
          expiresAt: utc(Date.now() + 3600000),
        })),
        catalog: {
          scope,
          generation: 1,
          brands: [brand],
          products: [product],
          grants: [{ brand: brand.revision, template: revision, locales: ['tr-TR', 'en-US'], state: 'active' }],
        },
      },
    ]);
    await service.ready(app);
    api = server([app], service, undefined, dir);
    api.listen(0, '127.0.0.1');
    await once(api, 'listening');
    const route = {
      origin: 'https://127.0.0.1:' + api.address().port,
      scope,
      mode: 'send',
      content: { id: revision, version: 1 },
    };
    validateRoutes({ [profile]: route }, true);
    const client = connect(profile, route, ids);
    await client.discovery();
    assert.deepEqual(
      variableSchema(key, version),
      JSON.parse(readFileSync('src/release/hodeconnect/variables.json', 'utf8'))[profile]
    );
    const address = 'operator@example.org';
    store = new Store(':memory:', {
      secret: token(),
      from: 'app@example.org',
      hodeConnect: { [profile]: route },
      staff: [
        {
          name: 'Operator',
          email: address,
          roles: ['operations', 'sales', 'support', 'integrations'],
          factor: 'A'.repeat(32),
        },
      ],
    });
    if (profile === 'accounts') {
      const response = await portals(store).admin.request(origins.admin + '/access?lang=tr', {
        method: 'POST',
        headers: {
          origin: origins.admin,
          'x-real-ip': '192.0.2.1',
        },
        body: new URLSearchParams({ email: address }),
      });
      assert.equal(response.status, 200);
      const task = worker(store, profile, () => client);
      assert.equal(await task(), 'empty');
      await delay(150);
      assert.equal(await task(), 'admitted');
      assert.equal(await dispatch(service, app, new Sink()), true);
      await readFeed(store, client, feed(store, scope));
      assert.equal(store.db.get('select state from hc_outbox').state, 'delivered');
    }
    for (const locale of ['tr-TR', 'en-US']) {
      const template = { key, version, locale, content: route.content, variables: samples[profile] };
      const preview = compose(template, app.accountOrigin, { brand, copy: copy[locale] });
      assert.ok(
        preview.text.includes('UptimeFinch') &&
          preview.html.includes('lang="' + locale + '"') &&
          !preview.text.includes('{{')
      );
      const body = {
        channel: 'email',
        sender: {
          organization: app.organization,
          project: app.project,
          application: app.app,
          environment: app.environment,
          profile,
        },
        template,
        to: { address },
        reference: token(),
        expiresAt: utc(Date.now() + 180000),
      };
      submission(body);
      const raw = JSON.stringify(body);
      const intent = token();
      const result = await client.submit(intent, raw);
      assert.equal((await client.submit(intent, raw)).id, result.id);
      if (locale === 'tr-TR') assert.equal((await client.cancel(result.id)).state, 'cancelled');
      else assert.equal(await dispatch(service, app, new Sink()), true);
      const answer = await client.status(result.id);
      assert.equal(answer.state, locale === 'tr-TR' ? 'cancelled' : 'delivered');
      assert.ok(
        (await client.events()).items.some((e) => e.message.id === result.id && e.message.state === answer.state)
      );
    }
    console.log(profile, 'TR/EN · mTLS discovery, preview, replay, cancellation, sink delivery and events passed');
  } finally {
    store?.db.close();
    api?.close();
    api?.closeAllConnections();
    rmSync(dir, { recursive: true, force: true });
  }
}
try {
  const port = Number(docker('port', container, '5432/tcp').split(':').at(-1));
  assert.ok(port);
  const db = { host: '127.0.0.1', port, database: 'postgres', user: 'postgres', password: dbPassword, ssl: false };
  const admin = new pg.Pool(db);
  const password = token();
  try {
    for (let i = 0; i < 60; i++) {
      try {
        await admin.query('SELECT 1');
        break;
      } catch {
        await delay(250);
      }
    }
    await admin.query(
      'create role hm_migrator nosuperuser nobypassrls noinherit; grant create on database postgres to hm_migrator; grant create on schema public to hm_migrator;'
    );
    for (let n = 1; n <= 11; n++) {
      const sql = readFileSync(join(root, 'db', String(n).padStart(3, '0') + '.sql'), 'utf8');
      await admin.query('SET ROLE hm_migrator;\n' + sql + '\nRESET ROLE;');
    }
    await admin.query(`create role hodeconnect login password '${password}' nosuperuser nobypassrls noinherit;
    grant usage on schema public to hodeconnect;
    grant select,insert,update,delete on all tables in schema public to hodeconnect;
    grant execute on all functions in schema public to hodeconnect;`);
  } finally {
    await admin.end();
  }
  const pool = new pg.Pool({ ...db, user: 'hodeconnect', password });
  try {
    const service = new Service(pool, new Vault(randomBytes(32)));
    for (const p of profiles) await exercise(service, p);
  } finally {
    await pool.end();
  }
} finally {
  docker('rm', '-f', container);
}
