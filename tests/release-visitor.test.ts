import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { gzipSync } from 'node:zlib';
import { DAY_MS as day } from '../src/domain/time.ts';
import { stageLogo } from '../src/release/branding/files.ts';
import { reader } from './support/reader.ts';
import { locales, renderSnapshot, validSnapshot } from '../src/release/public.ts';
import type { Published } from '../src/release/reader-data/types.ts';

const now = Date.UTC(2026, 11, 22, 6);
const key = 's' + '1'.repeat(32);
const report = 'r' + 'a'.repeat(32);
const logo = 'b'.repeat(64);
const labels = { en: 'Store', de: 'Laden', tr: 'Mağaza', fr: 'Boutique', es: 'Tienda' };

function sample(): Published {
  const translations = Object.fromEntries(locales.map((l) => [l, l + ' · 123']));
  return {
    title: 'Example & Company',
    host: 'status.example.test',
    page: 'p' + '4'.repeat(32),
    version: 1,
    binding: 1,
    languages: locales,
    primary: 'es',
    services: ['Original'],
    color: 'ocean',
    brand: { logo, alt: 'A & B', groups: { [key]: 'Retail & sales' }, hideBadge: true },
    labels: { [key]: { ...labels } },
    subscribe: true,
    expires: now + 120000,
    items: [
      {
        id: 3,
        report,
        kind: 'incident',
        at: now,
        edited: now,
        translations,
        service: 'Original',
        current: ['Original'],
        affected: ['Original'],
      },
    ],
    data: {
      generated: now,
      generation: 1,
      measurement: 0,
      watermark: null,
      components: [{ key, label: 'Original' }],
      live: [],
      days: [],
      archiveDays: 90,
      feed: true,
      reports: [
        {
          id: report,
          event: 'e' + 'c'.repeat(32),
          revision: 1,
          kind: 'incident',
          keys: [key],
          published: now,
          corrected: null,
          translations,
        },
      ],
      changes: [],
      floor: 0,
      through: 0,
      epoch: 'e'.repeat(32),
    },
  };
}

function fixture(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'uf-visitor-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const s = sample();
  const save = () => writeFileSync(join(dir, s.host + '.json'), JSON.stringify(s));
  save();
  let time = now;
  const app = reader(dir, () => time, [s.host, 'other.example.test']);
  const get = (path: string, host = s.host) =>
    app.request('https://' + host + path, { headers: { 'Accept-Language': 'tr-TR' } });
  return {
    s,
    get,
    save,
    dir,
    setTime: (value: number) => {
      time = value;
    },
  };
}

test('The independent reader carries the approved brand, locale and stable links across HTML views', async (t) => {
  const { s, get, save } = fixture(t);
  for (const lang of locales) {
    for (const route of ['/?lang=', '/history?report=' + report + '&lang=']) {
      const response = await get(route + lang);
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('Content-Language'), lang);
      assert.ok(response.headers.get('Content-Security-Policy')?.includes("img-src 'self'"));
      const body = await response.text();
      for (const expected of [
        '<html lang="' + lang + '">',
        'Example &amp; Company',
        labels[lang],
        'alt="A &amp; B"',
        'src="/brand/' + logo + '/small"',
        'href="#main"',
        'href="https://uptimefinch.com/' + (lang === 'tr' ? 'iletisim.html' : 'contact.html') + '" rel="help noreferrer"',
        '?binding=1&amp;lang=' + lang,
        '/history?lang=' + lang + '&amp;report=' + report,
        lang + ' · 123',
      ])
        assert.ok(body.includes(expected), expected);
      assert.doesNotMatch(body, /Original|<script|<span>UptimeFinch<\/span>/u);
      if (route.startsWith('/?')) {
        assert.ok(body.includes('href="#main" aria-current="page"'));
        assert.ok(body.includes('Retail &amp; sales'));
        assert.ok(body.includes('/history?lang=' + lang + '&amp;service=' + key + '&amp;view=reports'));
      }
    }
  }
  const tr = await get('/');
  assert.equal(tr.headers.get('Content-Language'), 'tr');
  const status = (await (await get('/v1/status?lang=tr')).json()) as {
    components: { key: string; label: string }[];
    notices: { keys: string[] }[];
  };
  assert.equal(status.components[0]!.label, labels.tr);
  assert.deepEqual(status.notices[0]!.keys, [key]);
  assert.equal((await get('/v1/status?lang=es')).status, 404);
  for (const route of [
    '/brand/' + logo + '/large',
    '/brand/' + logo + '/other',
    '/brand/' + 'f'.repeat(64) + '/small',
  ]) {
    const response = await get(route);
    assert.equal(response.status, 404);
    assert.equal(response.headers.get('cache-control'), 'no-store');
  }
  assert.equal((await get('/brand/' + logo + '/small', 'other.example.test')).status, 404);
  s.brand!.alt = s.title;
  save();
  assert.match(await (await get('/')).text(), /<img [^>]+alt=""/u);
  delete s.brand;
  delete s.labels;
  save();
  const plain = await (await get('/?lang=it')).text();
  assert.match(plain, /<html lang="es">/u);
  assert.match(plain, /<span>UptimeFinch<\/span>/u);
  assert.doesNotMatch(plain, /<img |Retail &amp; sales|Tienda/u);
  assert.match(plain, /Original/u);
});

test('Only the approved logo on the current host and binding is readable, even with an old file present', async (t) => {
  const { s, save, dir, get, setTime } = fixture(t);
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    'base64'
  );
  const hash = stageLogo(dir, s, { small: png, large: png });
  const path = '/brand/' + hash;
  const small = path + '/small';
  assert.equal((await get(small)).status, 404);
  s.brand!.logo = hash;
  save();
  for (const size of ['small', 'large']) {
    const result = await get(path + '/' + size);
    assert.equal(result.status, 200);
    assert.equal(result.headers.get('Content-Type'), 'image/png');
    assert.equal(result.headers.get('Cache-Control'), 'no-store');
    assert.deepEqual(Buffer.from(await result.arrayBuffer()), png);
  }
  const other = { ...s, title: 'Second tenant', host: 'other.example.test', brand: undefined };
  writeFileSync(join(dir, other.host + '.json'), JSON.stringify(other));
  assert.equal((await get(small, other.host)).status, 404);
  const independent = await (await get('/', other.host)).text();
  assert.match(independent, /Second tenant/u);
  assert.doesNotMatch(independent, /Example &amp; Company|<img /u);
  const previous = s.brand;
  delete s.brand;
  save();
  assert.equal((await get(small)).status, 404);
  s.brand = previous;
  save();
  assert.equal((await get(small)).status, 200);
  setTime(s.expires);
  assert.equal((await get(small)).status, 404);
  setTime(now);
  s.binding++;
  save();
  assert.equal((await get(small)).status, 404);
});

test('A locale switch preserves daily history and marks the displayed language of legacy copy in HTML', async (t) => {
  const { s, save, get } = fixture(t);
  s.items = [];
  const row = s.data.reports[0]!;
  row.translations = { tr: 'Eski <duyuru>', en: 'Old update' };
  save();
  const detail = '/history?lang=es&report=' + report;
  assert.equal((await get(detail)).status, 404);
  row.original = 'tr';
  save();
  const page = await get(detail);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /Idioma mostrado · turco<\/small><p lang="tr">Eski &lt;duyuru&gt;<\/p>/u);
  row.original = 'en';
  save();
  assert.match(await (await get(detail)).text(), /Idioma mostrado · inglés<\/small><p lang="en">Old update<\/p>/u);
  const translated = await (await get('/history?lang=tr&report=' + report)).text();
  assert.match(translated, /<p>Eski &lt;duyuru&gt;<\/p>/u);
  assert.doesNotMatch(translated, /Gösterilen dil/u);
  assert.equal((await get('/v1/updates?lang=es')).status, 503);
  assert.equal((await get('/v1/updates?lang=tr')).status, 200);
  const daily = await get('/history?view=measured&service=' + key + '&tz=Europe/Istanbul&lang=es');
  const link = (await daily.text()).match(/hreflang="de" href="([^"]+)"/u)![1]!.replaceAll('&amp;', '&');
  const params = new URL(link, 'https://' + s.host).searchParams;
  assert.equal(params.get('view'), 'measured');
  assert.equal(params.get('tz'), 'Europe/Istanbul');
  assert.equal(params.get('service'), key);
});

test('Malformed or foreign display data cannot replace a valid root', () => {
  const s = sample();
  assert.ok(validSnapshot(s, s.host));
  for (const data of [
    { brand: null },
    { brand: { ...s.brand, logo: '../' + logo } },
    { brand: { ...s.brand, alt: 'a'.repeat(121) } },
    { brand: { ...s.brand, groups: { [key]: 'a'.repeat(49) } } },
    { brand: { ...s.brand, groups: { ['s' + 'f'.repeat(32)]: 'Other tenant' } } },
    { brand: { ...s.brand, hideBadge: 1 } },
    { brand: { ...s.brand, ordered: 'false' } },
    { labels: { [key]: { en: 'a'.repeat(241) } } },
    { labels: { [key]: { it: 'Voce' } } },
    { labels: { [key]: { tr: 'a\nb' } } },
    { labels: { ['s' + 'f'.repeat(32)]: labels } },
    { labels: [] },
  ])
    assert.equal(validSnapshot(Object.assign({}, s, data), s.host), false);
  s.data.reports[0]!.translations = { tr: 'Deneme' };
  s.data.reports[0]!.original = 'es';
  assert.equal(validSnapshot(s, s.host), false);
});

test('Branded service order stays separate from the priority of current impact', () => {
  const s = sample();
  const second = 's' + '2'.repeat(32);
  s.services.unshift('Returns');
  s.data.components.unshift({ key: second, label: 'Returns' });
  for (const c of s.data.components) c.monitoringSince = now;
  s.labels![second] = { es: 'Devoluciones' };
  s.data.watermark = now;
  s.data.live.push({
    key,
    state: 'down',
    evidenceAt: now,
    inheritedEvidenceAt: null,
    inheritedFailure: false,
    lowVolume: false,
    recoveryChecks: 0,
  });
  s.brand!.groups = {};
  assert.ok(validSnapshot(s, s.host));
  const inherited = renderSnapshot(s, 'es', now);
  for (const section of ['measurements', 'services']) {
    const body = inherited.split('<section id="' + section + '">')[1]!.split('</section>')[0]!;
    assert.ok(body.includes('Tienda') && body.indexOf('Tienda') < body.indexOf('Devoluciones'));
  }
  s.brand!.ordered = true;
  s.brand!.groups[key] = 'Retail & sales';
  s.brand!.groups[second] = 'Ayuda';
  assert.ok(validSnapshot(s, s.host));
  const html = renderSnapshot(s, 'es', now);
  assert.ok(html.indexOf('Incidente notificado · Tienda') < html.indexOf('Devoluciones'));
  for (const section of ['measurements', 'services']) {
    const body = html.split('<section id="' + section + '">')[1]!.split('</section>')[0]!;
    assert.ok(body.includes('Devoluciones') && body.indexOf('Devoluciones') < body.indexOf('Tienda'));
    assert.ok(body.includes('Ayuda') && body.indexOf('Ayuda') < body.indexOf('Retail &amp; sales'));
  }
  s.labels![second]!.es = labels.es;
  assert.equal(validSnapshot(s, s.host), false);
});

test('Legacy HTML remains readable beyond the v1 status text limit without truncating the notice', async (t) => {
  const { s, save, get } = fixture(t);
  s.items[0]!.translations = { ...s.items[0]!.translations, en: 'x'.repeat(1500) };
  assert.ok(validSnapshot(s, s.host));
  save();
  assert.ok((await (await get('/?lang=en')).text()).includes('x'.repeat(1500)));
  assert.equal((await get('/v1/status?lang=tr')).status, 503);
  s.items[0]!.translations.en += 'x';
  assert.equal(validSnapshot(s, s.host), false);
});

test('A branded 50-service page stays inside the 32 KiB compressed HTML budget', (t) => {
  const s = sample();
  s.data.components = Array.from({ length: 50 }, (_, i) => ({
    key: 's' + (i + 1).toString(16).padStart(32, '0'),
    label: 'Service ' + i,
    monitoringSince: now - 90 * day,
  }));
  s.data.days = s.data.components.flatMap((c, i) =>
    Array.from({ length: 90 }, (_, j) => ({
      key: c.key,
      day: Math.floor(now / day) * day - j * day,
      state: (i + 3 * j) % 17 === 0 ? ('degraded' as const) : ('operational' as const),
      gap: (i * j + 1) % 23 === 0,
      correction: null,
      revision: 1,
    }))
  );
  s.services = s.data.components.map((c) => c.label);
  s.brand!.groups = {};
  s.labels = Object.fromEntries(s.data.components.map((c, i) => [c.key, { es: 'Servicio ' + i }]));
  s.items = [];
  s.data.reports = [];
  assert.ok(validSnapshot(s, s.host));
  const html = renderSnapshot(s, 'es', now);
  const bytes = gzipSync(html).length;
  t.diagnostic('Synthetic HTML ' + Buffer.byteLength(html) + ' bytes, gzip ' + bytes + ' bytes');
  assert.ok(bytes <= 32 * 1024);
  assert.equal(html.match(/class="trend"/gu)?.length, 50);
});

test('subscription recovery guidance appears only on pages with temporarily paused enrollment', async (t) => {
  const { s, save, dir } = fixture(t);
  const app = reader(dir, () => now, [s.host], () => false);
  const url = 'https://' + s.host + '/?lang=en';
  assert.match(await (await app.request(url)).text(), /Subscriptions are unavailable/u);
  delete s.subscribe;
  save();
  const response = await app.request(url);
  assert.equal(response.status, 200);
  assert.doesNotMatch(await response.text(), /Subscriptions are unavailable|subscribe\.uptimefinch/u);
});
