import assert from 'node:assert/strict';
import { mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { Hono } from 'hono';
import { validatePublicStatusV1 } from '../src/domain/contracts.ts';
import { DAY_MS } from '../src/domain/time.ts';
import { reader } from '../src/release/public.ts';
import { api } from '../src/release/reader-data/api.ts';
import { pollUpdates } from '../src/release/reader-data/api-client.ts';
import { pollingExample } from '../src/release/reader-data/api-example.ts';
import type { Presentation, Published, PublicReport } from '../src/release/reader-data/types.ts';

const at = Date.UTC(2026, 11, 21, 12);
function report(i: number, revision = 1): PublicReport {
  return {
    id: 'r' + i,
    event: 'e' + i + '-' + revision,
    revision,
    kind: 'incident',
    keys: ['entry'],
    published: at - i * 1000,
    corrected: revision === 1 ? null : at,
    translations: { en: 'Brief impact', tr: 'Kısa aksama', de: 'Kurze Störung' },
  };
}

function endpoint() {
  const s: Published = {
    title: 'One',
    host: 'status.example.test',
    page: 'pilot',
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
        { key: 'entry', label: 'Entry' },
        { key: 'manual', label: 'Manual' },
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
        key: 'entry',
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
  reports: { report: string }[];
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
    page: 'pilot',
    revision: 11,
    lang: 'en',
    generated: '2026-12-21T12:00:00Z',
    expires: '2026-12-21T12:00:12Z',
    stale: false,
    state: 'operational',
    components: [
      { key: 'entry', label: 'Entry', state: 'operational', last: '2026-12-21T11:59:59Z' },
      { key: 'manual', label: 'Manual', state: 'unknown', last: null },
    ],
    notices: [],
  });
  assert.equal((await get(status, tag)).status, 304);
  assert.equal((await get(status + '?lang=tr', tag)).status, 200);
  s.binding++;
  assert.equal((await get(status, tag)).status, 200);
  s.binding--;
  display.items[0]!.state = 'degraded';
  display.state = 'degraded';
  assert.equal((await get(status, tag)).status, 200);
  s.data.watermark = null;
  const stale = await get(status, tag);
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
    report: 'r1',
    at,
    edited: at,
    kind: 'incident' as const,
    service: 'Entry',
    affected: ['Entry', 'Manual'],
    translations: { ...report(1).translations },
  };
  s.items = [
    { ...incident, id: 3, report: 'r3', kind: 'notice' },
    { ...incident, id: 2, report: 'r2', kind: 'resolved', affected: ['Entry'] },
    incident,
  ];
  display.stale = true;
  const response = await get(status + '?lang=tr');
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  const manual = validatePublicStatusV1(await response.json());
  assert.deepEqual(
    manual.notices.map((n) => [n.key, n.stage, n.keys, n.text]),
    [
      ['r2', 'resolved', ['entry'], 'Kısa aksama'],
      ['r1', 'investigating', ['manual'], 'Kısa aksama'],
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
    report: 'r1',
    event: 'e1-1',
    revision: 1,
    published: '2026-12-21T11:59:59Z',
    href: '/history?lang=tr&report=r1',
  });
  s.data.generation++;
  const end = await decode(await get(page.snapshot));
  assert.equal(end.reports.length, 20);
  assert.equal(end.reports[19]!.report, 'r40');
  assert.equal(end.more, false);
  assert.equal(end.snapshot, undefined);
  publish(1, 2);
  assert.equal((await get(page.snapshot)).status, 410);
  const delta = await decode(await get(after(first.next)));
  assert.deepEqual(delta.events, [
    {
      sequence: 41,
      report: 'r1',
      event: 'e1-2',
      revision: 2,
      action: 'correct',
      published: '2026-12-21T11:59:59Z',
      href: '/history?lang=tr&report=r1',
    },
  ]);
  s.data.reports.shift();
  s.data.changes.push({ sequence: ++s.data.through, report: 'r1', revision: 3, action: 'remove' });
  for (const token of [first.next, delta.next]) {
    const update = await decode(await get(after(token)));
    assert.equal(update.through, 42);
    assert.equal(update.more, false);
    assert.deepEqual(update.events, [{ sequence: 42, report: 'r1', revision: 3, action: 'remove' }]);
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
    assert.ok([400, 422].includes(response.status));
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
  assert.equal(corrected.reports.find((r) => r.report === 'r1')?.revision, 2);
  assert.doesNotMatch(stored(), /"e1-1"/);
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
  s.data.changes.push({ sequence: ++s.data.through, report: 'r1', revision: 3, action: 'remove' });
  const removed = await poll();
  assert.equal(removed.state, 'ready');
  assert.equal(removed.through, 42);
  assert.equal(removed.reports.length, 39);
  finish();
  assert.equal((await late).state, 'retry');
  assert.doesNotMatch(stored(), /"e1-2"|"r1"/);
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
  const key = 's' + '2'.repeat(32);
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
