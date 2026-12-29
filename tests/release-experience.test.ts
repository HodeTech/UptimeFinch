import test from 'node:test';
import assert from 'node:assert/strict';
import { release } from './support/release.ts';
import { locales, renderSnapshot, type Snapshot } from '../src/release/public.ts';

const at = Date.UTC(2026, 11, 21, 12);
const empty: Snapshot = {
  title: 'North & South',
  host: 'status.example.com',
  version: 1,
  services: ['API', 'Web'],
  languages: locales,
  primary: 'en',
  color: 'forest',
  expires: at + 60000,
  items: [],
};
test('The reader keeps missing information neutral, links a report and never infers uptime from announcements', () => {
  for (const l of locales) {
    const html = renderSnapshot(empty, l);
    assert.doesNotMatch(html, /<script|class="days"|<article|https?:\/\//i);
    assert.ok(html.includes('North &amp; South'));
  }
  const notice = { at, edited: at, service: 'API', translations: { en: '<a> & notice' } };
  const html = renderSnapshot(
    {
      ...empty,
      items: [
        { ...notice, id: 3, kind: 'notice' },
        { ...notice, id: 2, kind: 'resolved' },
        { ...notice, id: 1, kind: 'incident' },
      ],
    },
    'en'
  );
  // The status link and the list of past updates have different semantics.
  const reports = html.slice(html.indexOf('<ul>'), html.indexOf('<details class="calendar">'));
  assert.match(reports, /href="#n-2"/);
  assert.doesNotMatch(reports, /href="#n-3"/);
  assert.match(html, /<summary aria-label="Updates \(3\) · API">Updates \(3\)<\/summary><a href="#n-3"/);
  assert.match(html, /<i class="incident"/);
  assert.ok(html.includes('&lt;a&gt; &amp; notice'));
  assert.equal(html.match(/<i class="incident"/g)?.length, 1);
  assert.match(html, /No reported status/);
  assert.doesNotMatch(html, /100% uptime|All operational/i);
});

test('The guide keeps the chosen chapter and search within the signed-in workspace', async (t) => {
  const { signIn } = release(t);
  const owner = await signIn('management', 'customer@one.test');
  const html = await (await owner.get('/help?lang=tr&topic=services')).text();
  assert.match(html, /Hizmetleri belirleme<\/h2>/);
  assert.match(html, /aria-current="page">Hizmetleri belirleme/);
  const search = await (await owner.get('/help?lang=tr&q=odemeler')).text();
  assert.match(search, /Hizmetleri belirleme<\/h2>/);
  const missing = await (await owner.get('/help?lang=tr&q=%3Cb%3E')).text();
  assert.match(missing, /Eşleşen konu yok/);
  assert.doesNotMatch(missing, /<b>/);
  for (const body of [html, search, missing, await (await owner.get('/help?lang=en')).text()]) {
    assert.doesNotMatch(body, /href="\/applications/u);
    assert.match(body, /(?:contact|iletisim)\.html\?topic=general/u);
    assert.doesNotMatch(body, /href="\/support/u);
  }
});

test('A long announcement never pushes an incident below its text', () => {
  const report = { at, edited: at, translations: { en: 'Maintenance' } };
  const html = renderSnapshot(
    {
      ...empty,
      items: [
        { ...report, id: 2, kind: 'notice', service: 'API', translations: { en: 'x'.repeat(1500) } },
        { ...report, id: 1, kind: 'incident', service: 'Web' },
      ],
    },
    'en'
  );
  assert.ok(html.indexOf('href="#n-1"') < html.indexOf('id="n-2"'));
  assert.ok(html.indexOf('<strong>Web</strong>') < html.indexOf('<strong>API</strong>'));
});

test('Changing setup language keeps long service lists intact across native line endings', async (t) => {
  const { signIn } = release(t);
  const user = await signIn('management', 'owner@one.test');
  const names = Array.from({ length: 50 }, (_, index) => String(index).padStart(64, 'x'));
  const services = names.join('\r\n') + '\r\n'.repeat(4);
  const res = await user.post('/setup?lang=tr', {
    version: '0',
    id: '',
    action: 'translate',
    step: '2',
    plan: 'scale',
    services,
  });
  assert.equal(res.status, 200);
  const text = await res.text();
  assert.ok(text.includes(names.join('\n')));
});

test('Each service keeps its own calendar and anchors even after a later announcement on another service', () => {
  const report = { at, edited: at, translations: { en: 'Report' } };
  for (const locale of locales) {
    const html = renderSnapshot(
      {
        ...empty,
        items: [
          { ...report, service: 'API', kind: 'notice', id: 3 },
          { ...report, service: 'Web', kind: 'incident', id: 2 },
          { ...report, service: 'API', kind: 'maintenance', id: 1 },
        ].map((n) => ({ ...n, translations: { [locale]: 'Report' } }) as const) as Snapshot['items'],
      },
      locale
    );
    assert.match(html, /class="summary incident"/u);
    const sections = html.split('<li>');
    assert.ok(sections[1]!.includes('<i class="incident"'));
    assert.ok(!sections[2]!.includes('<i class="incident"'));
    assert.ok(sections[2]!.includes('<i class="maintenance"'));
    for (const link of html.matchAll(/href="#([^"]+)"/gu)) assert.ok(html.includes('id="' + link[1] + '"'));
    assert.equal(html.match(/id="n-2"/gu)?.length, 1);
  }
});

test('Setup takes one unambiguous plan, retains the session selection on fallback and hides creation for members', async (t) => {
  const { signIn } = release(t);
  const owner = await signIn('management', 'owner@one.test', 'scale');
  for (const [query, expected] of [
    ['', 'scale'],
    ['?plan=launch', 'launch'],
    ['?plan=team', 'team'],
    ['?plan=team&plan=launch', 'scale'],
    ['?plan=constructor', 'scale'],
  ]) {
    const wizard = await (await owner.get('/setup' + query)).text();
    assert.match(wizard, new RegExp('<option value="' + expected + '" selected>'));
  }
  const member = await signIn('management', 'customer@one.test');
  assert.doesNotMatch(await (await member.get('/')).text(), /href="\/setup/);
  assert.equal((await member.get('/setup?plan=scale')).status, 403);
});

test('Navigation and queue counts only cover assigned admin tools and matching inquiries', async (t) => {
  const { signIn, request } = release(t);
  const sales = await signIn('admin', 'alice@one.test');
  const ops = await signIn('admin', 'bo@two.test');
  const mail = {
    subject: 'general',
    plan: '',
    email: 'sender@one.test',
    message: 'Need help with a page.',
    website: '',
  };
  assert.equal((await request('site', '/contact', mail)).status, 201);
  const home = await (await sales.get('/')).text();
  assert.doesNotMatch(home, /href="\/(?:diagnostics|promotions|customers)/);
  assert.match(home, /teams<\/small><\/span><strong>0<\/strong>/);
  const panel = await (await ops.get('/')).text();
  assert.match(panel, /teams<\/small><\/span><strong>1<\/strong>/);
  assert.match(panel, /href="\/promotions/);
  assert.doesNotMatch(panel, /href="\/diagnostics/);
  assert.equal((await sales.get('/customers')).status, 403);
});

test('Multiple simultaneous incidents prioritize recency and keep older service history reachable', () => {
  const event = { kind: 'incident' as const, at, edited: at, translations: { en: 'Report' } };
  const older = at - 50 * 86400000;
  const html = renderSnapshot(
    {
      ...empty,
      items: [
        { ...event, id: 3, kind: 'notice', service: 'Web' },
        { ...event, id: 2, service: 'Web' },
        { ...event, id: 1, service: 'API', at: older, edited: older },
      ],
    },
    'en'
  );
  assert.ok(html.indexOf('id="n-2"') < html.indexOf('id="n-1"'));
  assert.match(html, /Other affected service \(1\)/u);
  assert.match(html, /href="#history"/u);
  assert.equal(html.match(/class="days"/gu)?.length, 1);
  assert.match(html, /aria-label="Update \(1\) · API"/u);
});

test('An expired review link is never mistaken for an inbox ticket and an ambiguous plan is dropped', async (t) => {
  const { request } = release(t);
  const id = '1'.repeat(24);
  assert.doesNotMatch(await (await request('admin', '/reviews?id=' + id)).text(), /signin\?ticket=/);
  assert.match(await (await request('admin', '/inbox?id=' + id)).text(), /signin\?ticket=/);
  assert.doesNotMatch(await (await request('management', '/setup?plan=launch&plan=scale')).text(), /signin\?plan=/);
});

test('A newer general bulletin cannot relabel an earlier incident and links within a minute stay distinct', () => {
  const incident = { service: 'Web', kind: 'incident' as const, translations: { en: 'Working on it.' } };
  const earlier = at - 2 * 86400000 + 30000;
  const html = renderSnapshot(
    {
      ...empty,
      items: [
        { ...incident, service: 'API', id: 3, kind: 'notice', at, edited: at },
        { ...incident, id: 2, at: earlier, edited: earlier },
        { ...incident, id: 1, at: earlier - 10000, edited: earlier - 10000 },
      ],
    },
    'en'
  );
  const summary = html.split('class="summary incident"')[1]!.split('<h2')[0]!;
  assert.match(summary, /Reported incident · Web/);
  assert.ok(summary.includes(new Date(earlier).toISOString()));
  assert.ok(!summary.includes(new Date(at).toISOString()));
  assert.match(html, /UTC · #2/);
  assert.match(html, /UTC · #1/);
});

for (const operations of [false, true]) test('Guide destinations work in each profile · operations ' + operations, async (t) => {
  const { signIn } = release(t, operations);
  const owner = await signIn('management', 'owner@one.test');
  for (const lang of ['tr', 'en']) {
    const root = '/help?lang=' + lang;
    const html = await (await owner.get(root)).text();
    const chapters = new Set([...html.matchAll(/href="\/help\?topic=([\w-]+)/gu)].map(m => m[1]));
    assert.ok(chapters.has('settings'));
    for (const chapter of chapters) {
      const article = await (await owner.get(root + '&topic=' + chapter)).text();
      assert.match(article, /aria-current="page"/u);
      if (!operations) assert.doesNotMatch(article, /Open Applications|Başvurular bölümünden|href="\/applications/u);
      const section = article.split('<section class="chapter">')[1]!.split('</section>')[0]!;
      if (chapter === 'settings') assert.match(section, /href="\/settings\?lang=/u);
      for (const match of section.matchAll(/href="(\/[^"]+)"/gu)) {
        const href = match[1]!.replaceAll('&amp;', '&');
        assert.equal((await owner.get(href)).status, 200, chapter + ' ' + href);
      }
    }
  }
});
