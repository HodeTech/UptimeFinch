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
  const reports = html.slice(html.indexOf('<ul>'), html.indexOf('</ul>'));
  assert.match(reports, /href="#n-2"/);
  assert.doesNotMatch(reports, /href="#n-3"/);
  assert.match(html, /<summary>Updates \(3\)<\/summary><a href="#n-3"/);
  assert.match(html, /<i class="incident"/);
  assert.ok(html.includes('&lt;a&gt; &amp; notice'));
  assert.equal(html.match(/<i class="incident"/g)?.length, 1);
  assert.match(html, /No report/);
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
