import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { management } from '../src/journey/management.ts';
import { workforce } from '../src/journey/review.ts';
import { portfolio } from '../src/journey/portfolio.ts';
import { setup } from './support/workspaces.ts';

const customer = 'http://localhost:8787';
const staff = 'http://127.0.0.1:8788';
test('Both private portals serve the official identity at their own origin, independently of account access', async (t) => {
  const j = await setup(t);
  const desk = workforce(j.desk, portfolio(j.ops, j.desk));
  const logo = readFileSync('website/assets/brand/uptimefinch-logo-full.svg', 'utf8');
  for (const [app, origin, login, label] of [
    [j.web, customer, '/signin', 'Müşteri paneli'],
    [desk, staff, '/staff/login', 'Yönetim ekibi'],
  ] as const) {
    const result = await app.request(origin + login + '?lang=tr');
    assert.equal(result.status, 200);
    assert.equal(result.headers.get('cache-control'), 'no-store');
    assert.match(result.headers.get('content-security-policy')!, /default-src 'none'.*img-src 'self'.*font-src 'self'/u);
    const html = await result.text();
    assert.ok(html.includes(label));
    assert.match(html, /href="\/ui\/portal.css"/u);
    assert.match(html, /src="\/ui\/logo.svg" alt="UptimeFinch"/u);
    assert.match(html, /srcset="\/ui\/symbol.svg"/u);
    for (const [name, type] of [
      ['logo.svg', 'image/svg+xml'],
      ['portal.css', 'text/css'],
      ['dm-sans-ext.woff2', 'font/woff2'],
      ['ridge.webp', 'image/webp'],
    ] as const) {
      const asset = await app.request(origin + '/ui/' + name);
      assert.equal(asset.status, 200);
      assert.equal(asset.headers.get('content-type')!.split(';')[0], type);
      assert.equal(asset.headers.get('cross-origin-resource-policy'), 'same-origin');
      if (name === 'logo.svg') assert.equal(await asset.text(), logo);
    }
    assert.equal((await app.request(origin + '/ui/other.svg')).status, 404);
    assert.equal(
      (await app.request(origin + '/ui/logo.svg', { headers: { host: 'other.test' } })).status,
      origin === customer ? 403 : 404
    );
  }
});
test('Localized navigation preserves admin search and limits finance controls to the right role', async (t) => {
  const j = await setup(t);
  const { tokens } = await j.workforce();
  const desk = workforce(j.desk, portfolio(j.ops, j.desk));
  const get = async (index: number, path: string) => {
    const res = await desk.request(staff + path, { headers: { cookie: 'finch-desk-local=' + tokens[index] } });
    assert.equal(res.status, 200);
    return res.text();
  };
  const search = await get(0, '/office?lang=tr&tab=trial&filter=trial&q=Test+%26+Co');
  assert.match(search, /lang=en&amp;tab=trial&amp;q=Test\+%26\+Co&amp;filter=trial/u);
  assert.match(search, /tab=trial&amp;lang=tr" aria-current="page"/u);
  assert.doesNotMatch(search, /tab=finance/u);
  j.billing.accept(j.one.id, j.billing.quote(j.one.id, j.one.owner).invoice, j.one.owner);
  const finance = await get(1, '/office?lang=tr&tab=finance');
  assert.match(finance, /Test ödeme sonucu[^<]+<select name="kind" required><option value="" selected>Sonuç seçin/u);
});
test('Members appear once with all roles and multiline support messages remain readable', async (t) => {
  const j = await setup(t);
  const { owner, admin } = await j.team();
  const web = management(j.apps, j.pages);
  const tab = async (name: string) => {
    const res = await web.request(customer + '/workspace?lang=tr&id=' + j.one.id + '&tab=' + name, {
      headers: { cookie: 'finch-account-local=' + owner.raw },
    });
    assert.equal(res.status, 200);
    return res.text();
  };
  const team = await tab('team');
  assert.equal(team.split('second@one.test').length, 2);
  assert.ok(team.includes('value="' + admin.subject + '"'));
  assert.match(team, /Rolü kaldırma talebi · Yayıncı/u);
  assert.match(team, /Rolü kaldırma talebi · Yönetici/u);
  const open = (message: string) => j.ops.open(j.one.id, j.one.owner, 'Callback', 'service', 'urgent', 'tr', message);
  assert.throws(() => open('x'.repeat(1501)));
  assert.throws(() => open('A\n<bad>'));
  open('Birinci satır\r\nİkinci & üçüncü');
  assert.match(await tab('support'), /class="message">Birinci satır\nİkinci &amp; üçüncü/u);
});
