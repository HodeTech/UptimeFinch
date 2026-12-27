import assert from 'node:assert/strict';
import { mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { Hono } from 'hono';
import { validatePublicStatusV1 } from '../src/domain/contracts.ts';
import { DAY_MS } from '../src/domain/time.ts';
import { reader } from './support/reader.ts';
import { validSnapshot } from '../src/release/public.ts';
import { api } from '../src/release/reader-data/api.ts';
import { pollUpdates } from '../src/release/reader-data/api-client.ts';
import { readBudget } from '../src/release/reader-data/budget.ts';
import { statusReadiness, pollingExample } from '../src/release/reader-data/api-example.ts';
import type { Presentation, Published, PublicReport } from '../src/release/reader-data/types.ts';
import { pointers, decodeBlock, digest } from '../src/release/reader-data/blocks.ts';
import { screened } from '../src/release/reader-data/verify.ts';
import fsPromises from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';

const at = Date.UTC(2026, 11, 21, 12);
const entry = 's' + '1'.repeat(32),
  manualKey = 's' + '2'.repeat(32),
  pilot = 'p' + '3'.repeat(32);
function report(i: number, revision = 1): PublicReport {
  return {
    id: 'r' + i.toString(16).padStart(32, '0'),
    event: 'e' + i.toString(16).padStart(16, '0') + revision.toString(16).padStart(16, '0'),
    revision,
    kind: 'incident',
    keys: [entry],
    published: at - i * 1000,
    corrected: revision === 1 ? null : at,
    translations: { en: 'Brief impact', tr: 'Kısa aksama', de: 'Kurze Störung' },
  };
}

function endpoint() {
  const s: Published = {
    title: 'One',
    host: 'status.example.test',
    page: pilot,
    binding: 2,
    version: 3,
    services: ['Entry', 'Manual'],
    languages: ['tr', 'de', 'en'],
    primary: 'tr',
    color: 'forest',
    expires: at + DAY_MS,
    items: [],
    data: {
      generated: at + 733,
      generation: 11,
      measurement: 77,
      watermark: at,
      components: [
        { key: entry, label: 'Entry' },
        { key: manualKey, label: 'Manual' },
      ],
      live: [],
      days: [],
      archiveDays: 90,
      feed: true,
      reports: [],
      changes: [],
      floor: 0,
      through: 0,
      epoch: 'ab'.repeat(16),
    },
  };
  const display: Presentation = {
    state: 'operational',
    stale: false,
    expiresAt: at + 12399,
    items: [
      {
        key: entry,
        state: 'operational',
        expired: false,
        evidenceAt: at - 1000,
        inheritedFailure: false,
        inheritedEvidenceAt: null,
        recoveryChecks: 0,
        lowVolume: false,
      },
    ],
  };
  assert.ok(validSnapshot(s, s.host));
  const app = new Hono();
  let now = at + 1000;
  app.get('*', (c) => api(c, s, now, display));
  function get(path: string, etag?: string) {
    return app.request('https://' + s.host + path, { headers: etag ? { 'If-None-Match': etag } : {} });
  }
  function publish(i: number, revision = 1) {
    const r = report(i, revision);
    s.data.reports = [...s.data.reports.filter((p) => p.id !== r.id), r].sort((a, b) => b.published - a.published);
    s.data.changes.push({
      sequence: ++s.data.through,
      report: r.id,
      revision,
      event: r.event,
      published: r.published,
      action: revision === 1 ? 'publish' : 'correct',
    });
  }
  return {
    s,
    display,
    get,
    publish,
    clock: (at: number) => {
      now = at;
    },
  };
}

type FeedResult = {
  locale: string;
  through: number;
  snapshot: string;
  next: string;
  more: boolean;
  events: { sequence: number }[];
  reports: { report: string; event: string }[];
};
async function decode(response: Response) {
  assert.equal(response.status, 200);
  return (await response.json()) as FeedResult;
}

const status = '/v1/status';
const feed = '/v1/updates?lang=tr';
const after = (cursor: string) => feed + '&after=' + cursor;

test('v1 reuses the current reader state, stays independent of the writer and revalidates before 304', async () => {
  const { s, display, get } = endpoint();
  const response = await get(status);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Content-Language'), 'en');
  assert.match(response.headers.get('Cache-Control')!, /max-age=11\b/);
  const tag = response.headers.get('ETag')!;
  assert.ok(tag);
  const v1 = validatePublicStatusV1(await response.json());
  assert.deepEqual(v1, {
    schema: '1.0',
    page: pilot,
    revision: 11,
    lang: 'en',
    generated: '2026-12-21T12:00:00Z',
    expires: '2026-12-21T12:00:12Z',
    stale: false,
    state: 'operational',
    components: [
      { key: entry, label: 'Entry', state: 'operational', last: '2026-12-21T11:59:59Z' },
      { key: manualKey, label: 'Manual', state: 'unknown', last: null },
    ],
    notices: [],
  });
  for (const validator of [tag, ' * ', 'W/' + tag, '"other", W/' + tag]) {
    assert.equal((await get(status, validator)).status, 304);
  }
  assert.equal((await get(status, '"different"')).status, 200);
  assert.equal((await get(status + '?lang=tr', tag)).status, 200);
  s.binding++;
  assert.equal((await get(status, tag)).status, 200);
  s.binding--;
  display.items[0]!.state = 'degraded';
  display.state = 'degraded';
  assert.equal((await get(status, tag)).status, 200);
  s.data.watermark = null;
  const stale = await get(status, tag);
  assert.equal((await get(status, '*')).status, 200);
  assert.equal(stale.status, 200);
  assert.equal(stale.headers.get('Cache-Control'), 'no-store');
  const staleTag = stale.headers.get('ETag');
  assert.ok(staleTag);
  assert.equal((await get(status, staleTag)).status, 200);
  const missing = validatePublicStatusV1(await stale.json());
  assert.equal(missing.stale, true);
  assert.equal(missing.state, 'unknown');
});

test('v1 requires both compatible locales and projects only the latest manual state for each affected service', async () => {
  const { s, display, get } = endpoint();
  const incident = {
    id: 1,
    report: report(1).id,
    at,
    edited: at,
    kind: 'incident' as const,
    service: 'Entry',
    affected: ['Entry', 'Manual'],
    translations: { ...report(1).translations },
  };
  s.items = [
    { ...incident, id: 3, report: report(3).id, kind: 'notice' },
    { ...incident, id: 2, report: report(2).id, kind: 'resolved', affected: ['Entry'] },
    incident,
  ];
  display.stale = true;
  const response = await get(status + '?lang=tr');
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  const manual = validatePublicStatusV1(await response.json());
  assert.deepEqual(
    manual.notices.map((n) => [n.key, n.stage, n.keys, n.text]),
    [
      [report(2).id, 'resolved', [entry], 'Kısa aksama'],
      [report(1).id, 'investigating', [manualKey], 'Kısa aksama'],
    ]
  );
  for (const text of [undefined, '<invalid>', 'x'.repeat(1001)]) {
    incident.translations.en = text;
    const held = await get(status + '?lang=tr');
    assert.equal(held.status, 503);
    assert.equal(held.headers.get('Cache-Control'), 'no-store');
    assert.ok(held.headers.has('Link'));
  }
  // Withdrawal of a resolution must never reactivate an older manual impact.
  s.items = [{ ...incident, current: [] }];
  assert.deepEqual(validatePublicStatusV1(await (await get(status)).json()).notices, []);
  s.languages = ['en'];
  assert.equal((await get(status)).status, 503);
  assert.equal((await get(status + '?lang=de')).status, 404);
});

test('Team starts with a bounded replacement snapshot at one high-water point even across metric refreshes', async () => {
  const { s, get, publish } = endpoint();
  for (let i = 1; i <= 40; i++) publish(i);
  const first = await decode(await get(feed));
  assert.equal(first.through, 40);
  assert.equal(first.locale, 'tr');
  const r = await get(first.snapshot);
  assert.equal(r.headers.get('Cache-Control'), 'no-store');
  const page = await decode(r);
  assert.equal(page.reports.length, 20);
  assert.equal(page.more, true);
  assert.deepEqual(page.reports[0], {
    report: report(1).id,
    event: report(1).event,
    revision: 1,
    published: '2026-12-21T11:59:59Z',
    href: '/history?lang=tr&report=' + report(1).id,
  });
  s.data.generation++;
  const end = await decode(await get(page.snapshot));
  assert.equal(end.reports.length, 20);
  assert.equal(end.reports[19]!.report, report(40).id);
  assert.equal(end.more, false);
  assert.equal(end.snapshot, undefined);
  publish(1, 2);
  assert.equal((await get(page.snapshot)).status, 410);
  const delta = await decode(await get(after(first.next)));
  assert.deepEqual(delta.events, [
    {
      sequence: 41,
      report: report(1).id,
      event: report(1, 2).event,
      revision: 2,
      action: 'correct',
      published: '2026-12-21T11:59:59Z',
      href: '/history?lang=tr&report=' + report(1).id,
    },
  ]);
  s.data.reports.shift();
  s.data.changes.push({ sequence: ++s.data.through, report: report(1).id, revision: 3, action: 'remove' });
  for (const token of [first.next, delta.next]) {
    const update = await decode(await get(after(token)));
    assert.equal(update.through, 42);
    assert.equal(update.more, false);
    assert.deepEqual(update.events, [{ sequence: 42, report: report(1).id, revision: 3, action: 'remove' }]);
    const idle = await decode(await get(after(update.next)));
    assert.deepEqual(idle.events, []);
    assert.equal(idle.next, update.next);
  }
});

test('delta pages are ordered by sequence even for older publication times and move past hidden entries', async () => {
  const { s, get, publish } = endpoint();
  const start = await decode(await get(feed));
  publish(4);
  publish(3);
  publish(2);
  publish(1);
  s.data.reports.pop();
  const page = await decode(await get(after(start.next) + '&limit=1'));
  assert.equal(page.more, true);
  const later = await decode(await get(after(page.next)));
  assert.deepEqual(
    [...page.events, ...later.events].map((e) => e.sequence),
    [2, 3, 4]
  );
  assert.equal(later.through, 4);
  publish(5);
  s.data.reports.pop();
  const empty = await decode(await get(after(later.next)));
  assert.deepEqual(empty.events, []);
  assert.equal(empty.through, 5);
  assert.notEqual(empty.next, later.next);
  assert.equal(empty.more, false);
});

test('cursor expiry requires replacement on a valid binding, other entitlements and locales cannot reuse a cursor', async () => {
  const { s, get, publish, clock } = endpoint();
  publish(1);
  const first = await decode(await get(feed));
  const resume = after(first.next);
  for (const path of [resume + 'x', resume.replace('=tr', '=en'), first.snapshot.replace('=tr', '=de')]) {
    const response = await get(path);
    assert.equal(response.status, 410);
    assert.equal(((await response.json()) as { action: string }).action, 'resync');
  }
  s.binding++;
  assert.equal((await get(resume)).status, 410);
  s.binding--;
  s.data.feed = false;
  assert.equal((await get(resume)).status, 404);
  s.data.feed = true;
  const epoch = s.data.epoch;
  s.data.epoch = 'cd'.repeat(16);
  assert.equal((await get(resume)).status, 410);
  s.data.epoch = epoch;
  s.languages = ['de', 'en'];
  assert.equal((await get(resume)).status, 404);
  s.languages.push('tr');
  publish(2);
  s.data.floor = 2;
  assert.equal((await get(resume)).status, 410);
  s.data.floor = 0;
  s.expires = at + 91 * DAY_MS;
  clock(at + 90 * DAY_MS);
  assert.equal((await get(resume)).status, 410);
  assert.equal((await get(first.snapshot)).status, 410);
});

test('reject duplicate, incompatible and excessive parameters without reflecting values', async () => {
  const { get } = endpoint();
  for (const path of [
    feed + '&lang=en',
    feed + '&limit=0',
    feed + '&limit=51',
    feed + '&after=one&snapshot=two',
    feed + '&limit=1.5',
    status + '?secret=example',
  ]) {
    const response = await get(path);
    assert.equal(response.status, path.includes('&limit=') ? 422 : 400);
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
    assert.doesNotMatch(await response.text(), /secret|example/);
  }
});

test('Independent polling survives restart and concurrent delivery, replaces corrections and erases withdrawals', async (t) => {
  const { s, publish, get } = endpoint();
  const dir = mkdtempSync(join(tmpdir(), 'feed-'));
  const path = join(dir, 'client.sqlite');
  let db = new DatabaseSync(path);
  t.after(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const origin = 'https://' + s.host;
  const request = async (r: Request) => {
    const url = new URL(r.url);
    assert.equal(url.origin, origin);
    assert.equal(r.redirect, 'error');
    assert.equal(r.credentials, 'omit');
    return get(url.pathname + url.search);
  };
  const poll = () => pollUpdates(db, origin, 'tr', request);
  const stored = () => String(db.prepare("SELECT checkpoint FROM polling WHERE locale='tr'").get()?.checkpoint);
  for (let i = 1; i <= 40; i++) publish(i);
  assert.equal((await poll()).state, 'loading');
  assert.equal((await poll()).state, 'loading');
  db.close();
  db = new DatabaseSync(path);
  const ready = await poll();
  assert.equal(ready.state, 'ready');
  assert.equal(ready.reports.length, 40);
  assert.equal(ready.through, 40);
  assert.doesNotMatch(stored(), /Kısa aksama|Brief impact/);
  publish(1, 2);
  const corrected = await poll();
  assert.equal(corrected.state, 'ready');
  assert.equal(corrected.through, 41);
  assert.equal(corrected.reports.find((r) => r.report === report(1).id)?.revision, 2);
  assert.ok(!stored().includes(report(1).event));
  // Hold a valid page in transit, then return the removal before it.
  let finish!: () => void;
  const pending = new Promise<void>((done) => {
    finish = done;
  });
  const late = pollUpdates(db, origin, 'tr', async (r) => {
    const old = await request(r);
    await pending;
    return old;
  });
  s.data.reports.shift();
  s.data.changes.push({ sequence: ++s.data.through, report: report(1).id, revision: 3, action: 'remove' });
  const removed = await poll();
  assert.equal(removed.state, 'ready');
  assert.equal(removed.through, 42);
  assert.equal(removed.reports.length, 39);
  finish();
  assert.equal((await late).state, 'retry');
  assert.ok(!stored().includes(report(1, 2).event) && !stored().includes(report(1).id));
  s.binding++;
  assert.equal((await poll()).state, 'resync');
  assert.equal(stored(), 'null');
  assert.equal((await poll()).state, 'loading');
  publish(2, 2);
  assert.equal((await poll()).state, 'resync');
  s.data.feed = false;
  assert.equal((await poll()).state, 'stopped');
  assert.equal(stored(), 'null');
});

test('Consumer recovers from a missed delta page, throttling and connection loss without advancing early', async (t) => {
  const { s, publish, get } = endpoint();
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const origin = 'https://' + s.host;
  const poll = (request: (r: Request) => Promise<Response> = async (r) => get(r.url.slice(origin.length))) =>
    pollUpdates(db, origin, 'tr', request);
  assert.equal((await poll()).state, 'loading');
  assert.equal((await poll()).state, 'ready');
  for (let i = 1; i <= 21; i++) publish(i);
  assert.equal((await poll()).state, 'loading');
  const checkpoint = () => db.prepare('SELECT * FROM polling').get();
  const current = checkpoint();
  assert.deepEqual(await poll(async () => new Response(null, { status: 429, headers: { 'Retry-After': '45' } })), {
    state: 'retry',
    waitSeconds: 45,
  });
  assert.deepEqual(await poll(async () => new Response(null, { status: 503 })), { state: 'retry', waitSeconds: 30 });
  assert.equal((await poll(async () => new Response('{'))).state, 'retry');
  assert.equal(
    (
      await poll(async () => {
        throw new Error('Offline');
      })
    ).state,
    'retry'
  );
  assert.deepEqual(await poll(async () => Response.json({ version: '2.0' })), { state: 'retry', waitSeconds: 30 });
  for (const code of [201, 304, 400, 401, 408, 409, 413, 422]) {
    assert.equal((await poll(async () => new Response(null, { status: code }))).state, 'retry');
    assert.deepEqual(checkpoint(), current);
  }
  assert.deepEqual(checkpoint(), current);
  const result = await poll();
  assert.equal(result.state, 'ready');
  assert.equal(result.reports.length, 21);
  assert.equal(result.through, 21);
  s.data.reports[0]!.translations.tr = undefined;
  assert.equal((await poll()).state, 'retry');
  s.languages = ['en'];
  assert.equal((await poll()).state, 'stopped');
  assert.equal(checkpoint()!.checkpoint, 'null');
});

test('Management polling example covers replacement, retries and deletion in both languages without executing scripts', () => {
  for (const lang of ['en', 'tr'] as const) {
    const html = pollingExample(lang);
    assert.ok(html.includes('/v1/status?lang=' + lang));
    assert.ok(html.includes('/v1/updates?lang=' + lang + '&amp;after={next}'));
    assert.match(html, /snapshot[\s\S]*remove[\s\S]*410[\s\S]*Retry-After/);
    assert.doesNotMatch(html, /<script|https?:/);
  }
});

test('An independent client follows approved links through the release reader and evicts local data on host reassignment', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'reader-feed-'));
  const db = new DatabaseSync(':memory:');
  t.after(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const { s, display } = endpoint();
  const key = entry;
  s.page = 'p' + '1'.repeat(32);
  s.data.components[0]!.key = key;
  s.data.components[1]!.key = 's' + '3'.repeat(32);
  const { expired: _expired, ...live } = display.items[0]!;
  s.data.live = [{ ...live, key, evidenceAt: at - 230_000 }];
  const record = { ...report(1), id: 'r' + '4'.repeat(32), event: 'e' + '5'.repeat(32), keys: [key] };
  s.data.through = 1;
  s.data.reports = [record];
  s.data.changes = [
    {
      report: record.id,
      sequence: 1,
      revision: 1,
      event: record.event,
      published: record.published,
      action: 'publish',
    },
  ];
  const other = 'status.other.test';
  const origin = 'https://' + s.host;
  let now = at + 1000;
  const app = reader(dir, () => now, [s.host, other]);
  const poll = (host: string) => pollUpdates(db, host, 'tr', async (req) => app.request(req));
  const install = (snapshot: Published) => {
    const path = join(dir, snapshot.host + '.json');
    writeFileSync(path + '.new', JSON.stringify(snapshot));
    renameSync(path + '.new', path);
  };
  const missing = await app.request(origin + status);
  assert.equal(missing.status, 503);
  assert.equal(missing.headers.get('Cache-Control'), 'no-store');
  assert.equal((await app.request('https://private.example.test' + feed)).status, 404);
  install(s);
  install({ ...s, host: other });
  const first = await app.request(origin + status);
  const tag = first.headers.get('ETag')!;
  assert.ok(tag);
  const headers = { 'If-None-Match': tag };
  assert.equal((await app.request(origin + status, { headers })).status, 304);
  assert.equal((await app.request('https://' + other + status, { headers })).status, 200);
  assert.equal((await poll(origin)).state, 'loading');
  const reading = await poll(origin);
  assert.equal(reading.state, 'ready');
  const link = reading.reports[0]!.href;
  assert.match(await (await app.request(origin + link)).text(), /Kısa aksama/);
  const initial = await decode(await app.request(origin + feed));
  assert.equal((await app.request('https://' + other + after(initial.next))).status, 410);
  now = at + 10_000;
  const expired = await app.request(origin + status, { headers });
  assert.equal(expired.status, 200);
  const refreshed = validatePublicStatusV1(await expired.json());
  assert.equal(refreshed.state, 'unknown');
  assert.equal(refreshed.stale, false);
  install({
    ...s,
    page: 'p' + '6'.repeat(32),
    binding: s.binding + 1,
    data: { ...s.data, reports: [], through: 0, changes: [] },
  });
  assert.equal((await poll(origin)).state, 'resync');
  assert.equal((await app.request(origin + link)).status, 404);
  assert.equal((await app.request('https://' + other + link)).status, 200);
  assert.equal(db.prepare('SELECT checkpoint FROM polling WHERE origin=?').get(origin)!.checkpoint, 'null');
  now = at + 181_000;
  const stale = await app.request(origin + status, { headers });
  assert.equal(stale.headers.get('Cache-Control'), 'no-store');
  assert.equal(validatePublicStatusV1(await stale.json()).stale, true);
});

test('all supported feed languages accept 50 records, and shorter cursor signatures force resync', async () => {
  const { s, get, publish } = endpoint();
  s.languages.push('fr', 'es');
  for (let i = 1; i <= 51; i++) publish(i);
  for (const r of s.data.reports) Object.assign(r.translations, { fr: 'Test', es: 'Prueba' });
  assert.ok(validSnapshot(s, s.host));
  for (const locale of s.languages) {
    const first = await decode(await get('/v1/updates?lang=' + locale + '&limit=50'));
    const page = await decode(await get(first.snapshot));
    assert.equal(page.locale, locale);
    assert.equal(page.reports.length, 50);
    assert.equal((await decode(await get(page.snapshot))).reports.length, 1);
    assert.equal((await get('/v1/updates?lang=' + locale + '&after=' + first.next.slice(0, -2))).status, 410);
  }
});

test('an invalid reference, duplicate report or impossible date cannot change local state', async (t) => {
  const { s, publish, get } = endpoint();
  publish(1);
  const origin = 'https://' + s.host;
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const issues: string[] = [];
  const poll = (payload?: unknown) =>
    pollUpdates(
      db,
      origin,
      'tr',
      async (r) => (payload ? Response.json(payload) : get(r.url.slice(origin.length))),
      (issue) => issues.push(issue)
    );
  assert.equal((await poll()).state, 'loading');
  const first = await decode(await get(feed));
  const page = await decode(await get(first.snapshot));
  const previous = db.prepare('SELECT * FROM polling').get();
  const row = page.reports[0]!;
  for (const reports of [
    [row, row],
    [{ ...row, report: 'r1', href: '/history?lang=tr&report=r1' }],
    [{ ...row, event: 'e1' }],
    [{ ...row, published: '2026-02-30T00:00:00Z' }],
  ]) {
    assert.equal((await poll({ ...page, reports })).state, 'retry');
    assert.deepEqual(db.prepare('SELECT * FROM polling').get(), previous);
  }
  assert.deepEqual(issues, ['page', 'reference', 'reference', 'timestamp']);
  assert.equal((await poll()).state, 'ready');
  const saved = db.prepare('SELECT * FROM polling').get();
  for (const update of [{ event: row.event }, { event: 'e' + 'b'.repeat(32), published: '2020-01-01T00:00:00Z' }]) {
    const events = [{ ...row, ...update, action: 'correct', revision: 2, sequence: 2 }];
    const invalid = { locale: 'tr', version: '1.0', through: 2, next: first.next, more: false, events };
    assert.equal((await poll(invalid)).state, 'retry');
    assert.equal(issues.at(-1), 'revision');
    assert.deepEqual(db.prepare('SELECT * FROM polling').get(), saved);
  }
  assert.equal((await pollUpdates(db, origin, 'tr', async () => new Response(null, { status: 403 }))).state, 'stopped');
  assert.equal(db.prepare('SELECT checkpoint FROM polling').get()!.checkpoint, 'null');
});

test('replacement catches up without a reset while ordinary publications evict the archive suffix', async (t) => {
  const { s, publish, get } = endpoint();
  const origin = 'https://' + s.host;
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const poll = () => pollUpdates(db, origin, 'tr', async (r) => get(r.url.slice(origin.length)));
  for (let i = 1; i <= 512; i++) publish(i + 30);
  assert.ok(validSnapshot(s, s.host));
  assert.equal((await poll()).state, 'loading');
  for (let i = 30; i > 0; i--) {
    publish(i);
    const evicted = s.data.reports.pop()!;
    s.data.truncated = true;
    s.data.changes = s.data.changes.filter((e) => e.report !== evicted.id);
    s.data.changes.push({
      sequence: ++s.data.through,
      action: 'remove',
      report: evicted.id,
      revision: 2,
      evicted: true,
    });
    assert.ok(validSnapshot(s, s.host));
    const result = await poll();
    if (result.state === 'ready') {
      assert.equal(result.through, s.data.through);
      assert.equal(result.reports.length, 512);
      assert.deepEqual(new Set(result.reports.map((r) => r.report)), new Set(s.data.reports.map((r) => r.id)));
      return;
    }
    assert.equal(result.state, 'loading');
  }
  assert.fail('A continuous stream of updates stalled replacement');
});

test('v1 validates exact content limits in both languages and never returns 304 with current notices', async () => {
  const { s, get } = endpoint();
  s.services = Array.from({ length: 50 }, (_, i) => 'Service ' + i);
  s.data.components = s.services.map((label, i) => ({ key: 's' + (i + 1).toString(16).padStart(32, '0'), label }));
  const notice = (id: number) => {
    const service = s.services[id]!;
    return {
      id,
      service,
      report: report(id).id,
      at,
      edited: at,
      kind: 'incident' as const,
      current: [service],
      affected: [service],
      translations: { ...report(1).translations, tr: 'a'.repeat(1000) },
    };
  };
  s.items = Array.from({ length: 20 }, (_, i) => notice(20 - i));
  assert.ok(validSnapshot(s, s.host));
  assert.equal(statusReadiness('tr', s.languages, s.items), '');
  const full = await get(status, '*');
  assert.equal(full.status, 200);
  assert.equal(full.headers.get('cache-control'), 'no-store');
  assert.equal((await get(status, full.headers.get('etag')!)).status, 200);
  s.items.unshift(notice(21));
  assert.equal((await get(status)).status, 503);
  assert.match(statusReadiness('en', s.languages, s.items), /More than 20/u);
  s.items.shift();
  s.items[0]!.translations.tr += 'a';
  assert.equal((await get(status)).status, 503);
  assert.match(statusReadiness('tr', s.languages, s.items), /TR/u);
  s.items = [];
  s.data.components.push({ label: 'Other', key: 's' + 'e'.repeat(32) });
  assert.equal((await get(status)).status, 503);
});

test('whole-second wire deadlines never extend observed time or incorrectly return 503', async () => {
  const { s, get, display, clock } = endpoint();
  clock(at + 12100);
  const fresh = await get(status, '*');
  assert.equal(fresh.headers.get('cache-control'), 'no-store');
  const result = validatePublicStatusV1(await fresh.json());
  assert.equal(result.stale, false);
  assert.equal(result.expires, '2026-12-21T12:00:12Z');
  clock(at + 12399);
  assert.equal(validatePublicStatusV1(await (await get(status)).json()).stale, true);
  display.expiresAt = s.data.generated + 50;
  clock(s.data.generated);
  const tooShort = await get(status);
  assert.equal(tooShort.status, 200);
  assert.equal(validatePublicStatusV1(await tooShort.json()).state, 'unknown');
});

test('full network admission retains rolling debt without denying all new readers', () => {
  const limit = readBudget(2, 128);
  for (let i = 0; i < 30; i++) assert.equal(limit('public', 'active', 1), 0);
  assert.equal(limit('public', 'other', 1), 0);
  for (let i = 0; i < 30; i++) assert.equal(limit('public', 'overflow', 1), 0);
  assert.equal(limit('public', 'overflow', 1), 10);
  let admitted = 0;
  for (let i = 0; i < 200; i++) if (limit('public', 'new' + i, 1) === 0) admitted++;
  assert.ok(admitted > 0);
  assert.equal(limit('public', 'active', 1), 10);
  assert.equal(limit('public', 'active', 10001), 0);
  assert.equal(limit('public', 'overflow', 10001), 0);
  assert.equal(limit('public', 'new-user', 60001), 0);
});

test('the independent reader negotiates locales, isolates JSON capacity, and returns safe errors', async (t) => {
  const { s } = endpoint();
  const dir = mkdtempSync(join(tmpdir(), 'reader-routing-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const origin = 'https://' + s.host;
  const app = reader(dir, () => at + 1000, [s.host]);
  const headers = { 'Accept-Language': 'fr;q=1.0, de-DE;q=0.1, tr-TR;q=0.9' };
  const unknown = await app.request(origin + '/v1/absent');
  assert.equal(unknown.status, 404);
  assert.equal(((await unknown.json()) as { error: string }).error, 'missing');
  const fallback = await app.request(origin + '/?lang=tr');
  assert.equal(fallback.status, 503);
  assert.match(await fallback.text(), /href="https:\/\/uptimefinch.com\/iletisim.html"/u);
  writeFileSync(join(dir, s.host + '.json'), JSON.stringify(s));
  const tr = await app.request(origin + '/', { headers });
  assert.equal(tr.headers.get('Content-Language'), 'tr');
  assert.match(await tr.text(), /İçeriğe geç/u);
  const tag = tr.headers.get('etag')!;
  assert.equal((await app.request(origin + '/', { headers: { ...headers, 'If-None-Match': 'W/' + tag } })).status, 304);
  const history = await app.request(origin + '/history?lang=fr');
  assert.equal(history.headers.get('Content-Language'), 'tr');
  for (let i = 0; i < 201; i++) await app.request(origin + '/', { headers: { 'x-real-ip': '192.0.2.' + (i + 1) } });
  const blocked = await app.request(origin + '/?lang=tr');
  assert.equal(blocked.status, 429);
  assert.match(await blocked.text(), /Çok fazla istek/u);
  assert.equal((await app.request(origin + status)).status, 200);
  assert.equal((await app.request(origin + feed)).status, 200);
});

test('corrupt nested evidence and mixed archive layouts fail screening safely', () => {
  const { s, display, publish } = endpoint();
  publish(1);
  const { expired: _expired, ...live } = display.items[0]!;
  s.data.live = [live];
  assert.ok(validSnapshot(s, s.host));
  for (const regions of [null, {}, { a: { state: 'missing', observedAt: null } }]) {
    const bad = structuredClone(s);
    Object.assign(bad.data.live[0]!, { regions });
    assert.equal(screened(bad), false);
    assert.equal(validSnapshot(bad, bad.host), false);
  }
  for (const collection of ['components', 'live', 'reports', 'changes', 'days'] as const) {
    const bad = structuredClone(s);
    Reflect.set(bad.data[collection], 0, null);
    assert.equal(validSnapshot(bad, bad.host), false);
  }
  const data = JSON.stringify({ page: s.page, binding: s.binding, reports: s.data.reports });
  const hash = digest(data);
  assert.deepEqual(decodeBlock(data, hash, s), s.data.reports);
  assert.throws(() => decodeBlock(data, hash, { ...s, binding: s.binding + 1 }), /scope/u);
  s.data.blocks = [hash];
  assert.throws(() => pointers(s), /directory/u);
  s.data.reports = [];
  s.data.blocks = Array.from({ length: 17 }, (_, i) => digest(String(i)));
  assert.throws(() => pointers(s), /directory/u);
});

test('HTML and API use the same millisecond deadline even without another publication', async (t) => {
  const { s, display } = endpoint();
  const dir = mkdtempSync(join(tmpdir(), 'reader-fraction-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const { expired: _expired, ...item } = display.items[0]!;
  const end = at + 10600;
  s.data.live = [{ ...item, evidenceAt: end - 240000 }];
  assert.ok(validSnapshot(s, s.host));
  writeFileSync(join(dir, s.host + '.json'), JSON.stringify(s));
  let now = end - 1;
  const app = reader(dir, () => now, [s.host]);
  const read = (path: string) => app.request('https://' + s.host + path, { headers: { 'If-None-Match': '"unseen"' } });
  assert.match(await (await read('/?lang=en')).text(), /<h3>Entry<\/h3><span class="kind operational">/u);
  assert.equal(validatePublicStatusV1(await (await read(status)).json()).state, 'operational');
  now = end;
  assert.match(await (await read('/?lang=en')).text(), /<h3>Entry<\/h3><span class="kind unknown">/u);
  assert.equal(validatePublicStatusV1(await (await read(status)).json()).state, 'unknown');
});

test('the reader retries a missing block once and caches one generation across the admitted hosts', async (t) => {
  const { s } = endpoint();
  const dir = mkdtempSync(join(tmpdir(), 'reader-cache-'));
  const hosts = Array.from({ length: 12 }, (_, i) => 'status-' + i + '.example.test');
  const app = reader(dir, () => at + 1000, hosts);
  const get = (host: string) => app.request('https://' + host + status);
  function write(host: string, broken = false) {
    const snapshot = structuredClone(s);
    snapshot.host = host;
    if (broken) snapshot.data.blocks = ['a'.repeat(64)];
    const path = join(dir, host + '.json');
    writeFileSync(path + '.new', JSON.stringify(snapshot));
    renameSync(path + '.new', path);
  }
  const missing = hosts[0]!,
    raced = hosts[1]!;
  for (const host of hosts) write(host, host === raced || host === missing);
  const original = fsPromises.stat;
  let blocks = 0;
  const interceptor = t.mock.method(fsPromises, 'stat', async (path: string, opts: Parameters<typeof original>[1]) => {
    if (path.startsWith(join(dir, '.history-'))) {
      blocks++;
      // The writer atomically replaced the root just before pruning
      // the block referenced by the in-flight request.
      if (blocks === 1) write(raced);
    }
    return original(path, opts);
  });
  const load = t.mock.method(fsPromises, 'readFile');
  syncBuiltinESMExports();
  try {
    assert.equal((await get(raced)).status, 200);
    assert.equal(blocks, 1);
    assert.equal((await get(missing)).status, 503);
    assert.equal(blocks, 3);
    write(missing);
    for (const host of hosts) assert.equal((await get(host)).status, 200);
    const prior = load.mock.callCount();
    for (const host of hosts) assert.equal((await get(host)).status, 200);
    assert.equal(load.mock.callCount(), prior);
    s.data.generation++;
    write(raced);
    const updated = await get(raced);
    assert.equal(validatePublicStatusV1(await updated.json()).revision, s.data.generation);
    assert.equal(load.mock.callCount(), prior + 1);
  } finally {
    interceptor.mock.restore();
    load.mock.restore();
    syncBuiltinESMExports();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('cold hosts share bounded decode slots and byte credit while cached reads and retries remain available', async (t) => {
  const { reader: publicReader } = await import('../src/release/public.ts');
  const { s } = endpoint();
  let now = at + 1000;
  const hosts = Array.from({ length: 64 }, (_, i) => 'site-' + i + '.example.test');
  const dir = mkdtempSync(join(tmpdir(), 'reader-admission-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const app = publicReader(dir, () => now, hosts);
  const get = (host: string) => app.request('https://' + host + status, { headers: { 'x-real-ip': '192.0.2.1' } });
  assert.equal((await app.request('https://' + hosts[0] + status)).status, 403);
  // Give each file its real weight but let the fixture supply bytes only for admitted reads.
  const size = 4 * 1024 * 1024;
  const { truncateSync } = await import('node:fs');
  for (const host of hosts) {
    const file = join(dir, host + '.json');
    writeFileSync(file, '');
    truncateSync(file, size);
  }
  let resume!: () => void, started!: () => void;
  const gate = new Promise<void>((resolve) => { resume = resolve; });
  const full = new Promise<void>((resolve) => { started = resolve; });
  let reads = 0;
  const read = t.mock.method(fsPromises, 'readFile', async (path: string) => {
    if (++reads === 4) started();
    if (reads <= 4) await gate;
    const host = path.slice(dir.length + 1, -5);
    const raw = JSON.stringify({ ...s, host });
    return raw + ' '.repeat(size - Buffer.byteLength(raw));
  });
  syncBuiltinESMExports();
  try {
    const first = Promise.all(hosts.slice(0, 4).map(get));
    await full;
    const busy = await Promise.all(hosts.slice(4).map(get));
    assert.equal(read.mock.callCount(), 4);
    assert.ok(busy.every((res) => res.status === 429 && res.headers.get('retry-after') === '1'));
    resume();
    assert.ok((await first).every((res) => res.ok));
    assert.equal((await get(hosts[4]!)).status, 200);
    assert.equal((await get(hosts[5]!)).status, 429);
    assert.equal((await get(hosts[0]!)).status, 200);
    assert.equal(read.mock.callCount(), 5);
    now += 1000;
    assert.equal((await get(hosts[5]!)).status, 200);
  } finally {
    resume();
    read.mock.restore();
    syncBuiltinESMExports();
  }
});
