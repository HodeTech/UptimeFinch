import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import test from 'node:test';
import { DAY_MS as day, isoDateOf } from '../src/domain/time.ts';
import { history, historyLabel, measurements } from '../src/release/reader-data/history.ts';
import { reader } from './support/reader.ts';
import { validSnapshot, type Language } from '../src/release/public.ts';
import type { Presentation, Published, PublicReport } from '../src/release/reader-data/types.ts';

const today = Date.UTC(2026, 10, 1);
const now = today + day / 2;
const labels = { en: 'History', tr: 'Geçmiş', de: 'Verlauf', fr: 'Historique', es: 'Historial' };
const languages = Object.keys(labels) as Language[];

const api = 's' + 'a'.repeat(32),
  billing = 's' + 'b'.repeat(32);
function report(index: number, published = today): PublicReport {
  const name = 'Report ' + String(index).padStart(3, '0');
  return {
    id: 'r' + String(index).padStart(32, '0'),
    event: 'e' + String(index).padStart(32, '0'),
    revision: 1,
    published,
    corrected: null,
    kind: 'maintenance',
    keys: [api],
    translations: Object.fromEntries(languages.map((l) => [l, l + ' <' + name + '>'])),
  };
}
function page(): Published {
  return {
    title: 'Synthetic',
    host: 'status.example.test',
    page: 'p' + 'a'.repeat(32),
    binding: 1,
    version: 1,
    services: ['API & <edge>', 'Billing'],
    languages,
    primary: 'en',
    color: 'forest',
    expires: now + day,
    items: [],
    data: {
      generated: now,
      generation: 1,
      measurement: 1,
      watermark: now - 120000,
      components: [
        { key: api, label: 'API & <edge>', monitoringSince: today - 3 * day },
        { key: billing, label: 'Billing' },
      ],
      days: [
        { day: today - day, key: api, state: 'down', gap: true, revision: 2, correction: today + 1000 },
        { day: today, key: api, state: 'unknown', gap: true, revision: 1, correction: null },
        { day: today, key: 'page', state: 'unknown', gap: true, revision: 1, correction: null },
      ],
      live: [],
      archiveDays: 90,
      feed: false,
      reports: [report(1)],
      changes: [],
      floor: 0,
      through: 0,
      epoch: 'a'.repeat(32),
    },
  };
}
function show(s: Published, q = '', l: Language = 'en') {
  return history(s, l, now, new URLSearchParams(q));
}
function link(html: string, param: string) {
  const href = Array.from(html.matchAll(/href="(\/history\?[^"]+)"/gu), (m) => m[1]!).find((v) =>
    v.includes(param + '=')
  );
  assert.ok(href, 'Missing ' + param + ' link');
  return new URL(href.replaceAll('&amp;', '&'), 'https://status.example.test').searchParams;
}

test('The no-script archive keeps published, corrected and observed times distinct in every language', () => {
  for (const lang of languages) {
    const s = page();
    s.data.reports[0]!.corrected = now;
    s.data.reports[0]!.revision = 2;
    const { status, body } = show(s, `service=${api}`, lang);
    assert.equal(status, 200);
    assert.equal(historyLabel(lang), labels[lang]);
    assert.ok(body.includes('<h1>' + labels[lang] + '</h1>'));
    assert.ok(body.includes('API &amp; &lt;edge&gt;'));
    assert.ok(body.includes(lang + ' &lt;Report 001&gt;'));
    assert.doesNotMatch(body, /<script|<edge>|<Report|undefined|\bNaN\b|\d%/iu);
    for (const t of [today, now, today + 1000]) assert.ok(body.includes(new Date(t).toISOString()));
    assert.match(body, /<form[^>]+action="\/history"/u);
    assert.match(body, /<details[^>]*>\s*<summary>/u);
    assert.equal(link(body, 'report').get('lang'), lang);
  }
});
test('No automated coverage, days before monitoring, missed readings, partial evidence and corrected days stay distinct', () => {
  const s = page();
  const body = show(s, `service=${api}`).body;
  for (const label of [
    'Before monitoring',
    'Missing readings',
    'Incomplete readings',
    'Corrected',
    'Provisional',
    'Unavailable',
    'Unknown',
  ])
    assert.ok(body.includes(label), label);
  const empty = show(s, `service=${billing}`);
  assert.match(empty.body, /No automated coverage/u);
  assert.match(empty.body, /No updates published/u);
  assert.doesNotMatch(empty.body, /Report 001|Operational|Unavailable/u);
  const filtered = show(s, `from=2026-11-01&to=2026-11-01&service=${api}&view=measured`);
  assert.equal(filtered.status, 200);
  assert.doesNotMatch(filtered.body, /Report 001|2026-11-01T00:00:01/u);
});

test('History respects UTC boundaries, including a change of offset during the repeated local hour', () => {
  const s = page();
  s.data.reports = [
    report(3, Date.UTC(2026, 10, 1, 6, 30)),
    report(2, Date.UTC(2026, 10, 1, 5, 30)),
    report(1, today - 1),
  ];
  const { body } = show(s, 'tz=America/New_York&from=2026-11-01');
  assert.match(body, /UTC-04:00/u);
  assert.match(body, /UTC-05:00/u);
  assert.ok(body.includes('datetime="2026-11-01"'));
  assert.doesNotMatch(body, /Report 001/u);
  assert.equal(link(body, 'report').get('tz'), 'America/New_York');
  const atBoundary = show(s, 'to=2026-10-31&tz=Europe/Istanbul');
  assert.match(atBoundary.body, /UTC\+03:00/u);
  assert.match(atBoundary.body, /Report 001/u);
  assert.doesNotMatch(atBoundary.body, /Report 002|Report 003/u);
});

test('The public window clips 95 UTC days and 100 reports to 90 and a reviewed extension affects only reports', () => {
  const s = page();
  s.data.days = Array.from({ length: 95 }, (_, i) => ({
    day: today - i * day,
    key: api,
    state: 'operational',
    gap: false,
    correction: null,
    revision: 1,
  }));
  s.data.reports = Array.from({ length: 100 }, (_, i) => report(i, today - i * day));
  const dated = show(s, `service=${api}`);
  assert.equal(dated.body.match(/datetime="\d{4}-\d{2}-\d{2}"/gu)?.length, 90);
  assert.equal(show(s, 'report=' + report(89).id).status, 200);
  assert.equal(show(s, 'report=' + report(90).id).status, 404);
  let result = dated;
  let count = 0;
  for (let i = 0; i < 5; i++) {
    count += result.body.match(/<article /gu)!.length;
    if (i < 4) result = show(s, link(result.body, 'before').toString());
  }
  assert.equal(count, 90);
  assert.doesNotMatch(result.body, /rel="next"|Report 090/u);
  s.data.archiveDays = 365;
  const older = show(s, `service=${api}&to=` + isoDateOf(today - 90 * day));
  assert.match(older.body, /last 90 UTC days only/u);
  assert.match(older.body, /Report 099/u);
  assert.doesNotMatch(older.body, /Operational/u);
  const extended = show(s, `service=${api}`);
  assert.equal(extended.body.match(/datetime="\d{4}-\d{2}-\d{2}"/gu)?.length, 90);
  const cursor = link(extended.body, 'before');
  const oldLink = link(older.body, 'report');
  assert.equal(show(s, oldLink.toString()).status, 200);
  s.data.archiveDays = 90;
  assert.notEqual(show(s, cursor.toString()).status, 200);
  assert.equal(show(s, oldLink.toString()).status, 404);
  assert.equal(history(s, 'en', now + day, new URLSearchParams({ report: report(89).id })).status, 404);
});

test('Time and ID anchors survive concurrent publication but cannot revive withdrawals or cross bindings', () => {
  const s = page();
  s.data.reports = Array.from({ length: 23 }, (_, i) => report(23 - i));
  const first = show(s, `service=${api}&tz=Europe/Istanbul&view=reports`);
  assert.equal(first.body.match(/<article /gu)?.length, 20);
  assert.doesNotMatch(first.body, /Report 003|Daily history/u);
  const cursor = link(first.body, 'before');
  assert.equal(cursor.get('service'), api);
  assert.equal(cursor.get('tz'), 'Europe/Istanbul');
  s.data.reports.unshift(report(24, today + 1));
  s.data.reports = s.data.reports.filter((r) => r.id !== report(2).id);
  const second = show(s, cursor.toString());
  assert.equal(second.status, 200);
  assert.match(second.body, /Report 003/u);
  assert.match(second.body, /Report 001/u);
  assert.doesNotMatch(second.body, /Report 002|Report 004|Report 024|rel="next"/u);
  const previous = show(s, link(second.body, 'after').toString());
  assert.equal(previous.body.match(/<article /gu)?.length, 20);
  assert.match(previous.body, /Report 004/u);
  assert.equal(show({ ...s, binding: 2 }, cursor.toString()).status, 404);
  assert.equal(show(s, cursor.toString().replace(`service=${api}`, 'service=')).status, 404);
  s.data.reports = s.data.reports.filter((r) => r.id !== report(4).id);
  assert.equal(show(s, cursor.toString()).status, 404);
});

test('Detail links keep the latest copy, and never display removed services, foreign pages or stale translations', () => {
  const s = page();
  s.data.reports[0]!.keys.push(billing);
  const q = link(show(s, `service=${billing}`).body, 'report').toString();
  const corrected = s.data.reports[0]!;
  corrected.translations = { en: 'Revised copy' };
  corrected.revision = 2;
  corrected.corrected = now;
  assert.match(show(s, q).body, /Revised copy/u);
  assert.doesNotMatch(show(s, q).body, /Report 001/u);
  assert.equal(show(s, q, 'tr').status, 404);
  const other = page();
  other.data.reports = [];
  assert.equal(show(other, q).status, 404);
  s.data.components.pop();
  assert.equal(show(s, q).status, 404);
  assert.equal(show(s, `service=${billing}`).status, 404);
  assert.doesNotMatch(show(s).body, /Revised copy/u);
});

test('Invalid filters retain safe choices and cannot echo unexpected input', () => {
  const s = page();
  for (const q of [
    'from=2026-10-32',
    'to=2026-02-30',
    'from=2026-11-01&to=2026-10-01',
    'to=2026-11-02',
    'from=2025-01-01',
    'lang=en&lang=tr',
    `service=${api}&service=${billing}`,
    'unknown=1',
    'tz=<bad>',
    'view=constructor',
    'before=x&after=x',
    'before=x&view=measured',
    'report=<bad>',
    `report=abc&service=${api}`,
  ]) {
    const result = show(s, q);
    assert.equal(result.status, 400, q);
    assert.doesNotMatch(result.body, /<bad>|Report 001/u);
    assert.match(result.body, /role="alert"/u);
  }
  const selected = show(s, `service=${api}&from=2026-11-01&to=2026-10-01`);
  assert.match(selected.body, new RegExp('value="' + api + '" selected', 'u'));
  assert.match(selected.body, /value="2026-10-01"/u);
});

test('Monitored service details use current evidence and an accessible link to the full UTC record', () => {
  const s = page();
  const item: Presentation['items'][number] = {
    key: api,
    state: 'degraded',
    evidenceAt: now - 120000,
    inheritedFailure: false,
    inheritedEvidenceAt: null,
    recoveryChecks: 0,
    expired: false,
    lowVolume: false,
    regions: { a: { state: 'down', observedAt: now - 120000 }, b: { state: 'missing', observedAt: null } },
  };
  const display: Presentation = { items: [item], state: 'degraded', stale: false, expiresAt: now + 60000 };
  const html = measurements(s, 'en', display, now);
  assert.match(html, /Region A · Unavailable/u);
  assert.match(html, /Missing checks · 1\/2/u);
  assert.match(html, /No automated coverage · Billing/u);
  assert.equal(html.match(/<i class=/gu)?.length, 90);
  assert.match(html, /class="down gap"/u);
  assert.equal(link(html, 'service').get('service'), api);
  for (const l of languages) assert.doesNotMatch(measurements(s, l, display), /undefined|<script|\d%|<edge>/u);
  item.regions = undefined;
  item.inheritedFailure = true;
  item.inheritedEvidenceAt = now - 90000;
  item.evidenceAt = null;
  item.lowVolume = true;
  const inherited = measurements(s, 'en', display);
  assert.match(inherited, /Insufficient traffic/u);
  assert.match(inherited, /Required service disruption/u);
  assert.ok(inherited.includes(new Date(now - 90000).toISOString()));
  item.recoveryChecks = 2;
  assert.match(measurements(s, 'en', display), /Recovery checks · 2\/3/u);
  item.expired = true;
  item.state = 'unknown';
  display.state = 'unknown';
  const stale = measurements(s, 'en', display);
  assert.match(stale, /Readings delayed/u);
  assert.doesNotMatch(stale, /Required service disruption|Recovery checks ·|Region A/u);
  display.items = [];
  assert.match(measurements(s, 'en', display), /Missing readings/u);
  s.data.days = [];
  delete s.data.components[0]!.monitoringSince;
  assert.match(measurements(s, 'en', display), /No automated coverage/u);
});

test('A screened host serves history without scripts or writer access, rechecking older pages after withdrawal', async (t) => {
  const s = page();
  assert.ok(validSnapshot(s, s.host));
  s.data.reports = Array.from({ length: 21 }, (_, i) => ({ ...report(21 - i), keys: [api] }));
  const dir = mkdtempSync(tmpdir() + '/uf-history-');
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const write = () => writeFileSync(dir + '/' + s.host + '.json', JSON.stringify(s));
  write();
  const app = reader(dir, () => now, [s.host]);
  const get = (q: string) => app.request('https://' + s.host + '/history?' + q);
  const first = await get('lang=tr&service=' + api + '&tz=Europe/Istanbul');
  assert.equal(first.status, 200);
  assert.ok(first.headers.get('content-security-policy')?.includes("form-action 'self'"));
  const html = await first.text();
  assert.doesNotMatch(html, /<script\b|Report 001/u);
  const older = link(html, 'before').toString();
  const last = await get(older);
  assert.equal(last.status, 200);
  const text = await last.text();
  assert.match(text, /tr &lt;Report 001&gt;/u);
  const detail = link(text, 'report').toString();
  assert.equal((await get(detail)).status, 200);
  const localized = text.match(/hreflang="de" href="([^"]+)"/u)![1]!.replaceAll('&amp;', '&');
  assert.match(localized, /tz=Europe%2FIstanbul/u);
  const changed = await app.request('https://' + s.host + localized);
  assert.match(await changed.text(), /de &lt;Report 001&gt;/u);
  s.data.reports.pop();
  s.data.generation++;
  write();
  for (const query of [older, detail]) {
    const stale = await get(query);
    assert.equal(stale.status, 404);
    assert.doesNotMatch(await stale.text(), /Report 001/u);
    assert.equal(stale.headers.get('cache-control'), 'no-store');
  }
  assert.equal((await get('lang=tr&lang=en')).status, 400);
  assert.equal((await app.request('https://other.example.test/history')).status, 404);
});

test('filtered, truncated and prelaunch states remain navigable without scripts', () => {
  const s = page();
  s.data.days[0]!.gapCount = 1250;
  const daily = show(s, 'service=' + api);
  assert.match(daily.body, /<details open><summary>November 2026/u);
  assert.match(daily.body, /Unknown minutes · 1,250/u);
  s.data.truncated = true;
  const filtered = show(s, 'view=incident&tz=Asia/Kolkata');
  assert.equal(filtered.status, 200);
  assert.match(filtered.body, /512 most recent/u);
  assert.match(filtered.body, /No matching updates/u);
  assert.doesNotMatch(filtered.body, /Report 001|Daily history/u);
  for (const zone of ['Africa/Lagos', 'Asia/Kolkata', 'America/Sao_Paulo']) {
    assert.match(show(s, 'view=maintenance&tz=' + zone).body, /Report 001/u);
  }
  const invalid = show(s, 'tz=invalid&view=unknown&from=1999-01-01');
  for (const field of ['from', 'tz', 'view']) {
    assert.ok(invalid.body.includes('name="' + field + '" aria-invalid="true" aria-describedby="filter-error"'));
  }
  s.data.components[0]!.active = false;
  s.data.components[0]!.monitoringSince = now + 60000;
  const display: Presentation = { state: 'unknown', stale: true, expiresAt: now, items: [] };
  const home = measurements(s, 'en', display, now);
  assert.match(home, /Before monitoring/u);
  assert.match(home, /aria-label="Daily history · API &amp; &lt;edge&gt; · [^"]+ UTC"/u);
});

test('out-of-window active reports require a current translation and distinct detail titles', () => {
  const s = page();
  const r = s.data.reports.pop()!;
  const q = 'report=' + r.id;
  s.items = [
    {
      id: 1,
      at: today - 95 * day,
      edited: now,
      kind: r.kind,
      service: s.services[0]!,
      current: [s.services[0]!],
      affected: [s.services[0]!],
      report: r.id,
      event: r.event,
      revision: r.revision,
      translations: r.translations,
    },
  ];
  assert.match(show(s, q).title!, /Maintenance · API & <edge> · /u);
  assert.equal(show(s, q).localize!('tr').get('report'), r.id);
  s.items[0]!.stale = ['tr'];
  assert.equal(show(s, q).localize!('tr').has('report'), false);
  assert.equal(show(s, q, 'tr').status, 404);
  assert.equal(show(s, q, 'en').status, 200);
  assert.equal(validSnapshot(s, s.host), false);
});

test('a cursor is locale-bound but the language switcher builds an authorized alternate link', () => {
  const s = page();
  s.data.reports = Array.from({ length: 22 }, (_, i) => report(22 - i));
  const q = link(show(s).body, 'before');
  assert.equal(show(s, q.toString(), 'tr').status, 404);
  const next = show(s, q.toString());
  assert.equal(next.status, 200);
  const alternate = next.localize!('tr');
  assert.notEqual(alternate.get('before'), q.get('before'));
  assert.match(show(s, alternate.toString(), 'tr').body, /tr &lt;Report 001&gt;/u);
});

test('language links fall back to the localized list for missing detail or empty pages in either direction', () => {
  const s = page();
  s.data.reports = Array.from({ length: 22 }, (_, i) => report(22 - i));
  const first = show(s, 'service=' + api + '&view=reports&tz=Europe/Istanbul');
  const older = link(first.body, 'before').toString();
  const newer = link(show(s, older).body, 'after').toString();
  for (const [i, r] of s.data.reports.entries()) {
    if (i >= 20) delete r.translations.tr;
    else delete r.translations.de;
  }
  for (const [query, language, key] of [
    [older, 'tr', 'before'],
    [newer, 'de', 'after'],
  ] as const) {
    const result = show(s, query);
    const params = result.localize!(language);
    assert.equal(params.has(key), false);
    assert.equal(params.get('service'), api);
    assert.equal(params.get('tz'), 'Europe/Istanbul');
    assert.equal(show(s, params.toString(), language).status, 200);
    assert.ok(result.localize!('fr').has(key));
  }
  const reportId = s.data.reports[0]!.id;
  const detail = show(s, 'report=' + reportId + '&tz=Europe/Istanbul');
  assert.equal(detail.localize!('fr').get('report'), reportId);
  const list = detail.localize!('de');
  assert.equal(list.has('report'), false);
  assert.equal(list.get('tz'), 'Europe/Istanbul');
  assert.equal(show(s, list.toString(), 'de').status, 200);
});
