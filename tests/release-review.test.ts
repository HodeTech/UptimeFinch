import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import test, { type TestContext } from 'node:test';
import { createConfig, envDatabasePath, loadConfigFromEnv, loadReaderConfig } from '../src/config.ts';
import { StoreManager } from '../src/db/stores.ts';
import { randomToken } from '../src/lib/crypto.ts';
import { createPlatformRuntime } from '../src/platform-runtime.ts';
import { createRuntime } from '../src/runtime.ts';
import { PublishedBindings } from '../src/services/bindings.ts';
import { BulletinPublisher } from '../src/services/bulletin.ts';
import { parsePublicTransfer } from '../src/services/public-transfer.ts';
import { createPublicApp } from '../src/web/public.ts';

function configFor(t: TestContext) {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'uf-'));
  t.after(() => rmSync(dataDir, { recursive: true, force: true }));
  return createConfig({ dataDir, secret: randomToken(), clock: () => Date.UTC(2026,11,1) });
}

test('configuration rejects ambiguous paths, insecure sibling cookies and mixed credentials', t => {
  const { dataDir, secret } = configFor(t);
  assert.throws(() => loadConfigFromEnv({ UPTIMEFINCH_DATA_DIR: ' ', UPTIMEFINCH_SECRET: secret }));
  assert.throws(() => loadReaderConfig({ UPTIMEFINCH_BULLETIN_DIR: '' }));
  assert.throws(() => createConfig({ dataDir, secret, staffOrigin: 'http://management.localhost:8787' }));
  assert.equal(createConfig({ dataDir, secret, serviceHost: 'SERVICE.Localhost.' }).serviceHost, 'service.localhost');
  assert.throws(() => createPlatformRuntime({ UPTIMEFINCH_PLATFORM_DATA_DIR: dataDir, UPTIMEFINCH_SECRET: secret,
    UPTIMEFINCH_PLATFORM_SECRET: randomToken() }), /customer credentials/u);
});

test('SQLite private file modes, synchronous transaction rollback and closed store behavior', t => {
  const config = configFor(t);
  const stores = new StoreManager(config);
  const db = stores.registry;
  t.after(() => stores.close());
  assert.equal(statSync(config.registryDbPath).mode & 0o777, 0o600);
  assert.throws(() => db.transaction(async () => { assert.fail('async callback executed'); }), /synchronous/u);
  assert.throws(() => db.transaction(() => {
    db.run('INSERT INTO organizations VALUES (?,?,?)', ['demo','Sample','2026-12-01T00:00:00Z']);
    return Promise.resolve(1);
  }), /synchronous/u);
  assert.equal(db.get('SELECT 1 FROM organizations'), undefined);
  db.exec('CREATE TABLE unexpected(value TEXT)');
  stores.close();
  assert.throws(() => new StoreManager(config), /unexpected SQLite schema/u);
  stores.close();
  writeFileSync(config.registryDbPath, '');
  assert.throws(() => new StoreManager(config), /invalid existing SQLite/u);
});

test('reader enforces per-client burst, 304 policy, restore fence and bounded version storage', async t => {
  const config = configFor(t);
  const runtime = createRuntime(config);
  t.after(() => { runtime.delivery.close(); runtime.stores.close(); });
  const hostname = `${'a'.repeat(63)}.${'b'.repeat(63)}.${'c'.repeat(63)}.${'d'.repeat(51)}.localhost`;
  assert.equal(hostname.length, 253);
  const scope = runtime.registry.seedPage({ orgId: 'demo', productId: 'probe', envId: 'demo-test',
    productName: 'Demo', environmentName: 'Review', titles: { en: 'Demo', tr: 'Örnek' }, key: 'main', hostname,
    fallbackUrl: 'http://demo-bulletin.localhost/', items: [{key:'api', kind:'manual',labels:{en:'API',tr:'API'}}] });
  assert.equal(statSync(envDatabasePath(config, scope.envId)).mode & 0o777, 0o600);
  const directory = path.join(config.snapshotDir, scope.envId, scope.pageId);
  const bindings = new PublishedBindings(config.publicBindingsDir, config.clock);
  for (let n=0; n<6; n++) runtime.projector.publish(scope);
  assert.equal(readdirSync(directory).filter(name => name.startsWith('revision-')).length, 2);
  const app = createPublicApp(config, bindings);
  const url = `http://${hostname}/`;
  const first = await app.request(url);
  assert.equal(first.status, 200);
  const cached = await app.request(url, { headers: { 'if-none-match': first.headers.get('etag')! } });
  assert.equal(cached.status, 304);
  assert.equal(cached.headers.get('referrer-policy'), 'strict-origin');
  for (let i=2; i<30; i++) assert.equal((await app.request(url)).status, 200);
  const throttled = await app.request(url, { headers: { 'x-real-ip': '192.0.2.23' } });
  assert.equal(throttled.status, 429);
  assert.ok(Number(throttled.headers.get('retry-after')) > 0);
  const proxied = createPublicApp({ ...config, trustedProxy: true }, bindings);
  const fromProxy = (ip: string, path = '') =>
    proxied.request(
      url + path,
      { headers: { 'x-real-ip': ip } },
      { incoming: { socket: { remoteAddress: '127.0.0.1' } } }
    );
  for (let i = 0; i < 30; i++) assert.equal((await fromProxy('192.0.2.5')).status, 200);
  assert.equal((await fromProxy('192.0.2.5')).status, 429);
  const invalid = await fromProxy('198.51.100.4', 'history?lang=tr&page=0');
  assert.equal(invalid.status, 404);
  assert.match(await invalid.text(), /Durum geçmişini gör/u);
  const get = () => app.request(url, {}, { incoming: { socket: { remoteAddress: '192.0.2.24' } } });
  assert.equal((await get()).status, 200);
  writeFileSync(path.join(directory, 'restore-hold'), 'hold');
  assert.equal((await get()).status, 503);
});

test('independent bulletin bounds, valid deadlines and transfer labels', t => {
  const config = configFor(t);
  const publisher = new BulletinPublisher(config.bulletinDir, config.clock);
  t.after(() => publisher.close());
  const hostname = 'demo-bulletin.localhost';
  const main = 'http://demo.localhost/';
  assert.throws(() => publisher.provision(hostname, 'reviewer', 'Demo', main + 'x'.repeat(1024)));
  assert.throws(() => publisher.provision(hostname, 'reviewer', 'Demo\u202e', main));
  const token = publisher.provision(hostname, 'reviewer', 'Demo', main);
  const valid = { hostname, token, nextCheck: config.clock() + 60_000, publisher: 'reviewer',
    lang: 'tr' as const, text: 'Sürüm kontrol ediliyor.', expected: 1 };
  for (const patch of [{ withdraw: false }, { nextCheck: Infinity }, { nextCheck: NaN }, { text: 'x\u0000y' }]) {
    assert.throws(() => publisher.publish({ ...valid, ...patch } as typeof valid));
  }
  assert.equal(publisher.publish(valid).version, 2);
  const transfer = { format: 'uptimefinch-public-v1', hostname: 'demo.localhost', page: 'demo', language: 'en',
    availableRevisions: 0, updates: [], components: [{key:'entry',label:'Demo'}] };
  assert.equal(parsePublicTransfer(JSON.stringify(transfer)).components.length, 1);
  transfer.components[0]!.label = 'Entry\u202e';
  assert.throws(() => parsePublicTransfer(JSON.stringify(transfer)));
});

test('commercial worksheet rounds excess R2 operations up to whole million blocks', () => {
  for (const [pages, messages, cost, base, fees, margin] of [
    [78, 90_500, 13.53, 458.30816, 390.50, 1213.30],
    [113, 398_000, 24.35, 833.1593, 552.50, 588.48],
  ] as const) {
    const writes = 1.1 * 43_200 * pages;
    const blocks = Math.max(0, Math.ceil(writes / 1e6) - 1);
    const queues = Math.max(0, (3.15 * messages + 10_000 * pages) / 1e6 - 1);
    const subtotal = blocks * 4.5 + queues * 0.40 + Math.max(0, pages - 100) * 0.1;
    assert.equal(subtotal.toFixed(2), cost.toFixed(2));
    assert.equal((2170 - fees - (base + subtotal) * 1.20).toFixed(2), margin.toFixed(2));
  }
});
