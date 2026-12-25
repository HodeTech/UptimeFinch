// Opt-in bounded local rehearsal. No network, real observers, external storage or delivery.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, mkdirSync, readFileSync } from 'node:fs';
import { backup, DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { setTimeout as wait } from 'node:timers/promises';
import { execFileSync } from 'node:child_process';
import { sha256Hex } from '../src/lib/crypto.ts';
import { formatUtc } from '../src/domain/time.ts';
import { emptyTrafficCounts } from '../src/domain/m1/index.ts';
import { release } from './support/release.ts';
import { seedMonitor } from './support/monitors.ts';
import { issue, origin, probe, ready } from './release-intake-fixture.ts';
import { observations, validateIntake } from '../src/release/monitoring/intake.ts';
import { evaluateOne } from '../src/release/monitoring/evaluate.ts';
import { publishOne } from '../src/release/publication.ts';
import { identity, services } from '../src/release/identity.ts';
import { validateDutyRoster } from '../src/release/monitoring/config.ts';
import { reader } from '../src/release/public.ts';

function sample(values, attempts = values.length) {
  values.sort((a, b) => a - b);
  const at = (q) => (values.length ? Number(values[Math.ceil(values.length * q) - 1].toFixed(3)) : null);
  return {
    attempts,
    success: values.length,
    misses: attempts - values.length,
    p50: at(0.5),
    p95: at(0.95),
    p99: at(0.99),
  };
}

test('local WAL and public projections during isolated recovery', async (t) => {
  const root = mkdtempSync(tmpdir() + '/uf-pressure-');
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const dir = root + '/public';
  mkdirSync(dir);
  const { store, advance, signIn } = release(t, false, root + '/platform.sqlite');
  const user = await signIn('management', 'owner@one.test');
  const start = store.now;
  const ingest = observations(store);
  const sources = [];
  const domains = ['example.com', 'example.org'];
  for (const [i, person] of store.config.staff.entries()) {
    person.identity = 'duty-' + i;
    person.monitorDomains = domains;
    if (!person.roles.includes('operations')) person.roles.push('operations');
  }
  for (const [tenant, domain] of domains.entries()) {
    const monitor = seedMonitor(store, user.principal, {
      domain,
      page: tenant ? 'second' : 'p',
      services: Array.from({ length: 8 }, (_, i) => 'Service ' + tenant + '-' + i),
    });
    for (let i = 0; i < 8; i++) {
      const series = 'source-' + tenant + '-' + i;
      const target =
        i < 3
          ? { ...ready, series, url: 'https://s' + i + '.' + domain + '/ready' }
          : { kind: 'traffic', series, producer: 'aggregate', targetRevision: 'aggregate-one', region: 'all' };
      monitor.register(target, { key: monitor.keys[i] });
      for (const region of i < 3 ? ['a', 'b'] : ['all']) {
        const producer = i < 3 ? target.producers[region] : target.producer;
        const { grant, headers } = issue(monitor.page, monitor.binding, producer, series, start);
        store.config.monitoring.grants.push(grant);
        sources.push({ producer, series, region, headers });
      }
    }
  }
  const timings = [],
    publication = [],
    portal = [];
  let attempts = 0,
    stored = 0,
    duplicates = 0;
  const counts = {};
  // Five compressed minutes, newest slot first. Cover replay pressure without extra votes.
  advance(300000);
  for (let minute = 4; minute >= 0; minute--) {
    const slot = start + minute * 60000;
    const jobs = sources.map(({ producer, series, region, headers }) => {
      const id = series + '-' + region + '-' + minute;
      const body = {
        schema: probe.schema,
        id,
        producer,
        series,
        map: probe.map,
        release: probe.release,
        revision: 1,
        region,
        start: formatUtc(slot),
        ...(region === 'all'
          ? {
              kind: 'traffic',
              counts: { ...emptyTrafficCounts(), ok: 100 },
              complete: true,
              observed: formatUtc(slot + 60000),
            }
          : { kind: 'probe', result: 'pass', durationMs: 45, observed: formatUtc(slot + 4000) }),
      };
      return async () => {
        attempts++;
        const begin = performance.now();
        const response = await ingest.request(origin + '/v1/observations', {
          method: 'POST',
          body: JSON.stringify(body),
          headers: { ...headers, 'idempotency-key': id },
        });
        const receipt = await response.json();
        if (response.status === 202 && receipt.state === 'stored' && receipt.id === id) stored++;
        else if (response.status === 200 && receipt.state === 'duplicate' && receipt.id === id) duplicates++;
        else {
          counts[response.status] = (counts[response.status] ?? 0) + 1;
          return;
        }
        timings.push(performance.now() - begin);
      };
    });
    for (let batch = 0; batch < 10; batch++) await Promise.all(jobs.map((run) => run()));
    advance(60000);
  }
  validateIntake(store.db.raw);
  validateDutyRoster(store.db.raw, store.config);
  let cycles = 0;
  while (evaluateOne(store) !== 'idle') assert.ok(++cycles < 100);
  for (const page of ['p', 'second']) {
    for (let i = 0; i < 5; i++)
      assert.ok(store.db.get('SELECT 1 FROM m1_slot WHERE page=? AND slot=?', [page, start + i * 60000]));
    assert.ok(store.db.get('SELECT 1 FROM m1_cursor WHERE page=? AND watermark>=?', [page, start + 300000]));
  }
  const portalWrite = [];
  const key = services(store, 'p')[1].publicKey;
  const claim = identity(store, 'p').alias;
  const preview = reader(dir, store.clock, store.config.hosts);
  const rename = (i) =>
    user.post('/manage', {
      action: 'rename',
      id: 'p',
      key,
      label: 'Renamed ' + i,
      operation: sha256Hex('edit-' + i).slice(0, 24),
      claim,
      version: String(i + 1),
    });
  for (let i = 0; i < 20; i++) {
    const from = performance.now();
    assert.equal((await rename(i)).status, 303);
    portalWrite.push(performance.now() - from);
    assert.ok(publishOne(store, dir));
    if (!i) assert.ok(publishOne(store, dir));
    const visible = await preview.request('https://status.example.com/');
    assert.equal(visible.status, 200);
    assert.ok((await visible.text()).includes('Renamed ' + i));
    assert.equal(JSON.parse(readFileSync(dir + '/status.example.com.json', 'utf8')).version, i + 2);
    publication.push(performance.now() - from);
    const now = performance.now();
    assert.equal((await user.get('/')).status, 200);
    portal.push(performance.now() - now);
  }
  const hosts = store.config.hosts;
  const neighbor = () => sha256Hex(readFileSync(dir + '/' + hosts[1] + '.json', 'utf8'));
  const untouched = neighbor();
  const snapshot = performance.now();
  await backup(store.db.raw, root + '/checkpoint.sqlite');
  const checkpointMs = performance.now() - snapshot;
  const recovery = performance.now();
  const checkpoint = new DatabaseSync(root + '/checkpoint.sqlite', { readOnly: true });
  mkdirSync(root + '/isolated');
  const restoring = backup(checkpoint, root + '/isolated/platform.sqlite', { rate: 16 });
  try {
    await Promise.all([
      restoring,
      (async () => {
        assert.equal((await rename(20)).status, 303);
        assert.ok(publishOne(store, dir));
      })(),
    ]);
  } finally {
    await restoring.finally(() => checkpoint.close());
  }
  const copy = new DatabaseSync(root + '/isolated/platform.sqlite', { readOnly: true });
  try {
    assert.equal(copy.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
    assert.equal(copy.prepare('SELECT count(*) n FROM observation').get().n, 110);
    validateDutyRoster(copy, store.config);
    assert.equal(copy.prepare("SELECT version FROM pages WHERE id='p'").get().version, 21);
    assert.equal(store.db.get("SELECT version FROM pages WHERE id='p'").version, 22);
    validateIntake(copy);
    assert.equal(neighbor(), untouched);
  } finally {
    copy.close();
  }
  const restoreAndVerifyMs = performance.now() - recovery;
  // Treat request scheduling delays and rejected attempts as part of the result.
  const epoch = performance.now();
  const app = reader(dir, () => store.now + Math.floor(performance.now() - epoch), hosts);
  store.onHold = () => true;
  async function wave(rate, seconds) {
    const ms = [],
      errors = {},
      count = rate * seconds;
    const started = performance.now();
    const pending = [];
    for (let i = 0; i < count; i++) {
      const due = started + (i * 1000) / rate;
      if (due - performance.now() > 0) await wait(Math.ceil(due - performance.now()));
      pending.push(
        (async () => {
          const k = i % 2;
          const res = await app.request('https://' + hosts[k] + (i % 4 < 2 ? '/' : '/v1/status'), {
            headers: { 'x-real-ip': '192.0.2.' + ((i % 240) + 1) },
          });
          const content = await res.text();
          if (
            res.status === 200 &&
            content.includes('Service ' + k + '-0') &&
            !content.includes('Service ' + (1 - k) + '-0')
          )
            ms.push(performance.now() - due);
          else errors[res.status] = (errors[res.status] ?? 0) + 1;
        })()
      );
    }
    await Promise.all(pending);
    return { rate, seconds, ...sample(ms, count), elapsedMs: performance.now() - started, errors };
  }
  const cold = await wave(1, 1),
    steady = await wave(120, 10),
    burst = await wave(1200, 0.5);
  const usage = process.resourceUsage();
  const report = {
    revision: execFileSync('/usr/bin/git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
    dirty: !!execFileSync('/usr/bin/git', ['status', '--porcelain'], { encoding: 'utf8' }).trim(),
    fixtureSha256: sha256Hex(readFileSync(import.meta.filename, 'utf8')),
    scope:
      'local only, compressed event time, in-process through response body, two hosts, mixed HTML and JSON, milliseconds',
    intake: sample(timings, attempts),
    stored,
    duplicates,
    counts,
    publication: sample(publication),
    portal: sample(portal),
    portalWrite: sample(portalWrite),
    checkpointMs,
    restoreAndVerifyMs,
    queued: store.db.get('SELECT count(*) n FROM m1_dirty').n,
    cold,
    steady,
    burst,
    peakRssKiB: usage.maxRSS,
    readOps: usage.fsRead,
    writeOps: usage.fsWrite,
    hosted: 'unmeasured',
  };
  console.log(JSON.stringify(report));
  assert.equal(stored, 110);
  assert.equal(duplicates, 990);
  assert.equal(report.queued, 0);
  for (const result of [cold, steady, burst]) assert.equal(result.misses, 0);
});
