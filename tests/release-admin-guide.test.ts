import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { release } from './support/release.ts';
import { adminManual } from '../scripts/admin-guide.ts';
import { adminTopics } from '../src/release/admin-guide-content.ts';
import type { Actor } from '../src/release/core.ts';
import { destinations } from '../src/release/navigation.ts';

test('Staff documentation covers both menu profiles once, with matching Turkish and English instructions', () => {
  const actor: Actor = {
    portal: 'admin', email: 'staff@example.test', id: 'staff', csrf: '', issued: 0, expires: 1,
    roles: ['sales', 'support', 'integrations', 'operations', 'finance', 'admin', 'terms',
      'review', 'promotions', 'revokePromotions'],
    plan: null, monitored: true, investigations: true,
  };
  const paths = new Set([true, false].flatMap(operations =>
    destinations({ ...actor, operations }, en => en, true).map(({ path }) => path)));
  paths.delete('/help');
  for (const tr of [true, false]) {
    const topics = adminTopics((en, turkish) => tr ? turkish : en);
    assert.equal(topics.length, paths.size);
    assert.deepEqual(new Set(topics.map(({ path }) => path)), paths);
    for (const { title, intro, steps } of topics) {
      assert.ok(title && intro && steps.length);
      assert.ok(steps.every(([name, text]) => name && text));
    }
  }
  const en = adminTopics(first => first);
  const tr = adminTopics((_, second) => second);
  assert.deepEqual(en.map(t => [t.path,t.steps.length]), tr.map(t => [t.path,t.steps.length]));
  assert.ok(en.find(topic => topic.path === '/sources')?.steps.flat().join(' ').includes('View services'));
  assert.ok(tr.find(topic => topic.path === '/sources')?.steps.flat().join(' ').includes('Hizmetleri gör'));
  assert.ok(!JSON.stringify(en).includes('Ask customer for more details'));
  assert.equal(readFileSync(new URL('../docs/guides/admin-tr.md', import.meta.url), 'utf8'), adminManual());
});

test('Admin guide requires a workforce session and limits topics and search to the visible menus', async t => {
  const { request, signIn, staff, advance } = release(t, true);
  assert.equal((await request('admin', '/help')).status, 401);
  const customer = await signIn('management', 'owner@one.test');
  assert.equal((await request('admin', '/help', undefined, customer.token)).status, 401);
  const operator = await signIn('admin', staff[0]!.email);
  const marks = await (await operator.get('/help?q=%CC%81')).text();
  assert.match(marks, /No matching topics/u);
  assert.doesNotMatch(marks, /Matching steps|id="topic"/u);
  const html = await (await operator.get('/help?topic=applications&lang=tr')).text();
  assert.match(html, /Admin rehberi/u);
  assert.match(html, /href="\/applications\?lang=tr"/u);
  assert.match(html, /lang=en&amp;topic=applications/u);
  assert.doesNotMatch(html, /topic=(support|diagnostics|reviews|cases|promotions|billing)/u);
  const hidden = await (await operator.get('/help?topic=promotions&lang=en')).text();
  assert.doesNotMatch(hidden, /\/promotions|topic=promotions/u);
  const safe = await (await operator.get('/help?lang=tr&q=%3Cb%3E')).text();
  assert.match(safe, /Konu bulunamadı/u);
  assert.match(safe, /value="&lt;b&gt;"/u);
  const results = await (await operator.get('/help?lang=tr&q=ILETISIM%20kutusu')).text();
  assert.match(results, /topic=inbox/u);
  assert.doesNotMatch(results, /topic=applications/u);
  const jump = await (await operator.get('/help?topic=applications&lang=tr&q=havale')).text();
  const step = /Eşleşen adımlar<\/h3><ul><li><a href="#(step-\d+)"/u.exec(jump)?.[1];
  assert.ok(step && jump.includes(`<li id="${step}">`));
  advance(16 * 60_000);
  assert.equal((await operator.get('/help?topic=inbox')).status, 401);
});

test('Pilot guide offers invitation reviews and platform tools without customer operations menus', async t => {
  const { signIn, staff } = release(t);
  const operator = await signIn('admin', staff[1]!.email);
  const response = await operator.get('/help?topic=reviews&lang=en');
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /Admin guide/u);
  assert.match(html, /topic=reviews/u);
  assert.match(html, /topic=customers/u);
  assert.doesNotMatch(html, /topic=(team|applications|portfolio|account|retirement|billing)/u);
});
