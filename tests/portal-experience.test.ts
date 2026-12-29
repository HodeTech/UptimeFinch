import assert from 'node:assert/strict';
import test from 'node:test';
import { Hono } from 'hono';
import { view, pageLinks } from '../src/journey/view.ts';
import { deadline } from '../src/journey/workspace.ts';
import { readFileSync } from 'node:fs';
import { management } from '../src/journey/management.ts';
import { workforce } from '../src/journey/review.ts';
import { portfolio } from '../src/journey/portfolio.ts';
import { randomToken } from '../src/lib/crypto.ts';
import { setup } from './support/workspaces.ts';

const customer = 'http://localhost:8787';
const staff = 'http://127.0.0.1:8788';
test('Both private portals serve the official identity at their own origin, independently of account access', async (t) => {
  const j = await setup(t);
  const desk = workforce(j.desk, portfolio(j.ops, j.desk));
  const logo = readFileSync('website/assets/brand/uptimefinch-logo-full.svg', 'utf8');
  for (const [app, origin, login, label] of [
    [j.web, customer, '/signin', 'Yönetim Paneli'],
    [desk, staff, '/staff/login', 'Yönetim ekibi'],
  ] as const) {
    const result = await app.request(origin + login + '?lang=tr');
    assert.equal(result.status, 200);
    assert.equal(result.headers.get('cache-control'), 'no-store');
    assert.match(
      result.headers.get('content-security-policy')!,
      /default-src 'none'.*img-src 'self'.*font-src 'self'/u
    );
    const html = await result.text();
    assert.ok(html.includes(label));
    assert.match(html, /href="\/ui\/portal.css"/u);
    assert.match(html, /src="\/ui\/logo.svg" alt="UptimeFinch"/u);
    assert.match(html, /srcset="\/ui\/symbol.svg"/u);
    for (const [name, type] of [
      ['logo.svg', 'image/svg+xml'],
      ['portal.css', 'text/css'],
      ['dm-sans-ext.woff2', 'font/woff2'],
      ['comic.svg', 'image/svg+xml'],
      ['workspace.css', 'text/css'],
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
  const { tokens, first } = await j.workforce();
  const desk = workforce(j.desk, portfolio(j.ops, j.desk));
  const get = async (index: number, path: string) => {
    const res = await desk.request(staff + path, { headers: { cookie: 'finch-desk-local=' + tokens[index] } });
    assert.equal(res.status, 200);
    return res.text();
  };
  const other = await j.register('author@other.test');
  j.ops.db.run('UPDATE applicants SET company=? WHERE id IN (?,?)', ['Çınar İstanbul', j.one.owner, other.owner]);
  j.submit(other.owner, 'other.test');
  const query = encodeURIComponent('ÇINAR istanbul');
  assert.match(await get(0, '/staff?lang=tr&q=' + query), /Çınar İstanbul · other.test/u);
  assert.match(await get(0, '/office?tab=trial&q=' + query), /Çınar İstanbul/u);
  const search = await get(0, '/office?lang=tr&tab=trial&filter=trial&q=Test+%26+Co');
  assert.match(search, /lang=en&amp;tab=trial&amp;q=Test\+%26\+Co&amp;filter=trial/u);
  assert.match(search, /tab=trial&amp;lang=tr" aria-current="page"/u);
  assert.doesNotMatch(search, /tab=finance/u);
  j.billing.accept(j.one.id, j.billing.quote(j.one.id, j.one.owner).invoice, j.one.owner);
  const finance = await get(1, '/office?lang=tr&tab=finance');
  assert.match(finance, /Test ödeme sonucu[^<]+<select name="kind" required><option value="" selected>Sonuç seçin/u);
  assert.match(finance, /Fatura geçmişi/u);
  for (let i = 1; i <= 25; i++) {
    j.ops.db.run(
      `INSERT INTO orders SELECT ?,id,catalog,plan,amount,currency,issued-?,expires,accepted,
      'cancelled',period_start,period_end,version,refunded,NULL FROM orders WHERE id=? AND status='pending'`,
      ['old-' + i, i, j.one.id]
    );
  }
  const history = '/office?tab=finance&lang=tr&id=' + j.one.id;
  assert.match(await get(1, history), /Sonraki sayfa/u);
  const last = await get(1, history + '&page=2');
  assert.match(last, /old-25/u);
  assert.doesNotMatch(last, /old-24|Sonraki sayfa/u);
  assert.match(last, /Önceki sayfa/u);
  const filtered = '/office?tab=finance&q=one.test&filter=trial&after=f-0';
  const href = filtered.replaceAll('&', '&amp;');
  assert.ok((await get(1, filtered + '&lang=tr')).includes(href + '&amp;id=' + j.one.id));
  const detail = await get(1, filtered + '&id=' + j.one.id + '&lang=tr');
  assert.ok(detail.includes(href + '&amp;lang=tr'));
  assert.ok(detail.includes(href + '&amp;id=' + j.one.id + '&amp;page=2'));
  assert.equal(
    (await desk.request(staff + history, { headers: { cookie: 'finch-desk-local=' + tokens[0] } })).status,
    403
  );
  for (let i = 0; i < 26; i++)
    j.ops.db.run('INSERT INTO discrepancies VALUES(?,?,?)', ['issue-' + i, i, 'verify-' + i]);
  const holds = await get(1, filtered + '&lang=tr&page=2');
  assert.match(holds, /verify-0 ·/u);
  assert.doesNotMatch(holds, /verify-1 ·/u);
  assert.ok(holds.includes(href + '&amp;page=1'));
  assert.doesNotMatch(await get(1, history), /verify-/u);
  const enrollment = await (await desk.request(staff + '/staff/enroll?lang=tr')).text();
  assert.doesNotMatch(enrollment, /href="\?lang=en"/u);
  j.desk.db.run("DELETE FROM capabilities WHERE subject=? AND role<>'support'", [first.userId]);
  const start = () => desk.request(staff + '/staff?lang=tr', { headers: { cookie: 'finch-desk-local=' + tokens[0] } });
  assert.equal((await start()).headers.get('location'), '/office?tab=support&lang=tr');
  assert.doesNotMatch(await get(0, '/office?tab=support'), /href="\/staff\?lang=en"><svg/u);
  j.desk.db.run('DELETE FROM capabilities WHERE subject=?', [first.userId]);
  assert.equal((await start()).headers.get('location'), '/staff/custody/claim?lang=tr');
});
test('Signup confirmation keeps the same plan and copy for new and existing accounts', async (t) => {
  const j = await setup(t);
  const next = async (email: string) => {
    const body = new URLSearchParams({ ...j.profile(email, 'scale'), terms: 'test-v1', password: randomToken() });
    const result = await j.web.request(customer + '/signup?lang=tr', {
      method: 'POST',
      headers: { origin: customer },
      body,
    });
    assert.equal(result.status, 200);
    return result.text();
  };
  const html = await next('new@sample.test');
  assert.match(html, /href="\/signin\?plan=scale&amp;lang=tr"/u);
  assert.equal(await next(j.one.email), html);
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

test('An expired session points to sign-in without a resume loop or arbitrary plan', async (t) => {
  const { web } = await setup(t);
  const expired = async (plan: string) => {
    const result = await web.request(customer + '/resume?plan=' + plan + '&lang=tr');
    assert.equal(result.status, 401);
    const body = await result.text();
    assert.doesNotMatch(body, /href="\/resume/u);
    return body;
  };
  assert.match(await expired('scale'), /href="\/signin\?plan=scale&amp;lang=tr"/u);
  assert.doesNotMatch(await expired('invalid'), /href="\/signin\?plan/u);
});
test('Expired accounts can inspect settings, reach help and request closure without being offered blocked edits', async (t) => {
  const j = await setup(t);
  const app = management(j.apps, j.pages);
  j.advance(16 * 86400000);
  const session = await j.session(j.one);
  const get = async (tab: string) => {
    const response = await app.request(customer + '/workspace?id=' + j.one.id + '&lang=tr&tab=' + tab, {
      headers: { cookie: 'finch-account-local=' + session.raw },
    });
    assert.equal(response.status, 200);
    return response.text();
  };
  const home = await get('home');
  assert.match(home, /Paket süresi doldu/u);
  assert.match(home, /Destek iste/u);
  assert.doesNotMatch(home, /tab=billing|Sayfa ayarlarını incele|value="sender"/u);
  const settings = await get('settings');
  assert.match(settings, /status\.one\.test/u);
  assert.match(settings, /value="retire"/u);
  assert.doesNotMatch(settings, /value="(?:appearance|bind|manifest|prepare|signal|import|rotate)"/u);
});

test('Queue navigation preserves view and locale and shows accurate expiry down to the last minute', async () => {
  const app = new Hono();
  app.get('/', (c) => {
    const ui = view(c);
    const path = '/workspace?id=demo&tab=incident&draft=saved';
    return c.html(
      [
        pageLinks(ui, path, 0, false),
        pageLinks(ui, path, 25, false),
        ...[86400000, 86399999, 60000, 59999, 0].map((ms) => deadline(ui, ms, 0, 'Europe/Istanbul')),
      ].join('')
    );
  });
  for (const lang of ['en', 'tr']) {
    const html = await (await app.request('/?lang=' + lang)).text();
    assert.ok(html.includes('id=demo&amp;tab=incident&amp;draft=saved&amp;page=1&amp;lang=' + lang));
    assert.match(html, /rel="prev"/u);
    assert.doesNotMatch(html, /rel="next"/u);
    assert.equal(html.match(/role="navigation"/gu)?.length, 1);
    assert.ok(html.includes('<summary>UTC</summary>'));
    for (const text of lang === 'tr'
      ? ['Önceki sayfa', '1 gün kaldı', '23 saat kaldı', '1 dakika kaldı', 'Bir dakikadan az kaldı', 'Süresi doldu']
      : ['Previous page', '1 day left', '23 hours left', '1 minute left', 'Less than a minute left', 'Expired']) {
      assert.ok(html.includes(text), text);
    }
  }
});
