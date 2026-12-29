import { seedMonitor } from '../tests/support/monitors.ts';
import { browserPath, textSize } from './ui-browser.ts';
import { applicationSite } from '../tests/support/application-site.ts';
import { applicationPlans } from '../src/domain/application-intake.mjs';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright-core';
import axe from 'axe-core';
import test from 'node:test';
import assert from 'node:assert/strict';
import { Continuity } from '../src/release/operations/continuity.ts';
import { day, origins } from '../src/release/core.ts';
import { fixture, reviewers } from '../tests/support/admissions.ts';
import { release } from '../tests/support/release.ts';
import { createServer } from 'node:https';
import { getRequestListener } from '@hono/node-server';
import { restrictedFixture, keys } from '../tests/support/restricted.ts';
import { origin as restrictedOrigin } from '../src/release/restricted/federation.ts';

test('Customer and staff journeys at narrow widths, no-script controls and keyboard submission', async (t) => {
  const env = release(t, true);
  env.staff[0]!.roles.push('terms', 'support', 'custody', 'finance', 'operations', 'promotions');
  env.staff[0]!.monitorDomains = ['alpha.example.com'];
  env.store.config.monitoring = { targets: [], grants: [] };
  env.staff[0]!.financeDomains = ['free.example', 'alpha.example.com'];
  env.store.config.staff[0]!.reviewDomains = ['alpha.example.com'];
  env.staff[0]!.supportDomains = ['alpha.example.com'];
  const app = await fixture(env, 'person@example.test', 'scale');
  const now = env.store.now;
  env.store.db.run("INSERT INTO trial_history VALUES('internal','free.example',?)", [now]);
  env.store.db.run("INSERT INTO platforms VALUES('free.example',?,'scale',?,?)", [
    app.user.principal,
    now + 15 * day,
    now + 15 * day,
  ]);
  const ledger = new Continuity(env.store, ':memory:', true);
  t.after(() => ledger.db.close());
  const certificate = execFileSync(
    '/usr/bin/openssl',
    [
      'req',
      '-new',
      '-x509',
      '-nodes',
      '-sha256',
      '-newkey',
      'rsa:2048',
      '-keyout',
      '/dev/null',
      '-days',
      '2',
      '-subj',
      '/CN=staff.invalid',
    ],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }
  );
  env.store.config.enterprise = [
    {
      domain: 'example.com',
      issuer: 'https://staff.invalid/idp',
      entry: 'https://staff.invalid/start',
      certificate,
      revision: 1,
      evidence: 'a'.repeat(64),
    },
  ];
  const browser = await chromium.launch({
    executablePath: browserPath(),
  });
  t.after(() => browser.close());
  const errors: string[] = [];
  const { first, second, verify } = await reviewers(env, app);
  for (const [locale, scripts, width] of [
    ['tr', false, 320],
    ['tr', true, 1280],
    ['en', true, 320],
    ['en', false, 320],
  ] as const) {
    const context = await browser.newContext({
      locale,
      viewport: { width, height: 880 },
      javaScriptEnabled: scripts,
      reducedMotion: 'reduce',
    });
    let customer = app.user;
    let expectRecovery = false;
    await context.route('**/*', async (route) => {
      const req = route.request(),
        u = new URL(req.url());
      const surface = u.origin === origins.management ? 'management' : 'admin';
      if (u.origin !== origins[surface]) return route.abort();
      let res = await env.apps[surface].request(u.href, {
        method: req.method(),
        headers: {
          ...(await req.allHeaders()),
          'x-real-ip': '192.0.2.1',
          cookie: surface === 'admin' ? first.token : customer.token,
        },
        body: req.postDataBuffer() ?? undefined,
      });
      if (['/billing', '/applications'].includes(u.pathname) && res.status === 303) {
        const target = new URL(res.headers.get('location')!, u);
        assert.equal(target.origin, u.origin);
        res = await env.apps[surface].request(target.href, {
          headers: {
            cookie: surface === 'admin' ? first.token : customer.token,
            origin: u.origin,
            'x-real-ip': '192.0.2.1',
          },
        });
      }
      if (res.status !== 200 && !(expectRecovery && u.pathname === '/applications' && res.status === 422) && !(['/billing', '/promotions'].includes(u.pathname) && res.status === 201))
        errors.push(u.pathname + ' ' + res.status);
      if (res.status === 303) return route.abort();
      return route.fulfill({
        status: res.status,
        headers: Object.fromEntries(res.headers),
        body: Buffer.from(await res.arrayBuffer()),
      });
    });
    const page = await context.newPage();
    page.on('pageerror', (error) => errors.push(error.name));
    page.on('requestfailed', (r) => {
      if (
        ['image', 'font', 'stylesheet', 'script'].includes(r.resourceType()) &&
        r.failure()?.errorText !== 'net::ERR_ABORTED'
      )
        errors.push(new URL(r.url()).pathname);
    });
    page.on('console', (m) => {
      if (m.type() === 'error' && /Content Security Policy|failed to decode downloaded font/iu.test(m.text()))
        errors.push('CSP or font error');
    });
    const check = async (path: string, staff = false) => {
      if (path)
        await page.goto(
          (staff ? origins.admin : origins.management) + path + (path.includes('?') ? '&' : '?') + 'lang=' + locale
        );
      await page.evaluate('document.fonts.ready');
      assert.equal(await page.locator('html').getAttribute('lang'), locale, path);
      if (scripts) {
        await page.evaluate(axe.source);
        const violations = await page.evaluate(async () => {
          const api = (globalThis as unknown as { axe: typeof axe }).axe;
          const result = await api.run({
            runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
          });
          return result.violations.map((rule) => [rule.id, rule.nodes.map((node) => node.target)]);
        });
        if (violations.length) errors.push(path + JSON.stringify(violations));
      }
      for (const size of ['100%', '200%']) {
        await textSize(page, size);
        if (!(await page.evaluate('document.documentElement.scrollWidth<=innerWidth+1')))
          errors.push(
            path +
              ' ' +
              size +
              ' ' +
              (await page.evaluate(
                "JSON.stringify([...document.querySelectorAll('main *')].filter(e=>e.getBoundingClientRect().right>innerWidth+1).slice(0,4).map(e=>[e.tagName,e.id,e.className]))"
              ))
          );
      }
      await page.evaluate("document.documentElement.style.fontSize=''");
    };
    const checkActivePlatform = async () => {
      await check('/settings');
      assert.ok(await page.locator('#platforms a[href^="/billing?"]').count());
      assert.ok(await page.locator('#display select[name=zone]').count());
      await check('/team?domain=' + app.fields.domain);
      for (const view of ['requests', 'duties', 'advanced'])
        await check('/team?domain=' + app.fields.domain + '&view=' + view);
      await check('/team?domain=' + app.fields.domain + '&view=invite');
      const invite = page.locator('#team-invite');
      await invite.locator('[name=target]').fill('new-teammate');
      await invite.locator('[value=viewer]').check();
      await page.locator('header button[form=team-invite][value=scope]').click();
      await page.waitForSelector('html[lang=tr]');
      assert.equal(await invite.locator('[name=target]').inputValue(), 'new-teammate');
      assert.ok(await invite.locator('[value=viewer]').isChecked());
      await check('/team?view=mine');
      await check('/team?view=platforms');
      for (const path of ['/portfolio', '/portfolio?domain=' + app.fields.domain, '/support', '/restricted']) {
        await check(path);
        await check(path, true);
      }
      await check('/portfolio?filter=active&zone=Asia/Tokyo');
      await page.locator('a.work-link').filter({ hasText: app.fields.domain }).click();
      await check('');
      assert.match(await page.locator('.work-summary').innerText(), /Asia\/Tokyo/u);
      await page.locator('main a[href^="/billing?domain="]').first().click();
      assert.match(await page.locator('.plan-heading').innerText(), /Asia\/Tokyo/u);
      await check('/restricted');
      await page.locator('.private-setup summary').click();
      await page.locator('.private-setup select[name=domain]').selectOption(app.fields.domain);
      await check('');
      await check('/migration');
      await check('/retirement?domain=' + app.fields.domain);
      await check('/retirement', true);
    };
    // Reuse the platform activated in the preceding English transfer journey.
    if (locale === 'en' && !scripts) {
      await checkActivePlatform();
      await context.close();
      continue;
    }
    for (const path of ['/', '/applications', '/account', '/settings', '/team', '/help']) await check(path);
    for (const path of [
      '/',
      '/applications',
      '/account',
      '/team',
      '/team?platform=example',
      '/help',
      '/help?topic=applications',
      '/sources',
      '/sources?pending=1',
      '/support',
      '/support?state=overdue',
      '/retirement',
      '/retirement?queue=pending',
      '/inbox',
      '/inbox?mine=1',
      '/promotions',
      '/cases',
      '/cases?queue=active',
      '/portfolio',
      '/billing?queue=review',
    ])
      await check(path, true);
    const plan = '/billing?domain=free.example';
    await check('/billing', true);
    await check(plan, true);
    if (!scripts) {
      const cost = page
        .locator('details')
        .filter({ has: page.locator('input[name=hosting]') })
        .first();
      await cost.locator('summary').first().click();
      await cost.locator('input[name=hosting]').fill('4215');
      await cost.locator('form summary').click();
      await cost.locator('button[value=cost]').click();
      await check('');
      assert.match(await page.locator('main').innerText(), /42,15/);
      await page.locator('input[name=funding]').fill('Synthetic funding');
      await page.locator('button[value=issue]').press('Enter');
      await check('');
      const code = await page.locator('main code').textContent();
      assert.ok(code?.startsWith('UF-S-'));
      await check(plan + '&zone=Asia/Tokyo');
      await page.locator('input[name=code]').fill(code!);
      await page.locator('input[name=code]').press('Enter');
      await check('');
      assert.match(await page.locator('.work-facts').innerText(), /Asia\/Tokyo/u);
      await page.locator('button[value=accept]').press('Enter');
      assert.match(await page.locator('.plan-heading').innerText(), /Asia\/Tokyo/u);
    }
    await check(plan);
    assert.equal(await page.locator('button[value=stop]').count(), 1);
    await check('/account', true);
    const target = page.locator('form[action^="/account/custody"] input[name=target]');
    await page.locator('details:has(form[action^="/account/custody"]) > summary').first().click();
    await target.fill('sample');
    await target.press('Enter');
    assert.equal(await target.inputValue(), 'sample');
    await check('/applications?id=' + app.id);
    const choice = page.locator('select[name=plan]');
    const original = await choice.inputValue();
    for (const id of ['launch', 'team', 'scale']) {
      await choice.selectOption(id);
      const capacity = page.locator('.plan-limits span:visible');
      assert.equal(await capacity.count(), 1);
      assert.equal(await capacity.getAttribute('data-plan'), id);
      assert.match(await capacity.innerText(), /HTTP\/HTTPS/u);
    }
    await choice.selectOption(original);
    for (const key of ['title', 'domain', 'host', 'company'] as const)
      await page.locator('input[name="' + key + '"]').fill(app.fields[key]);
    const goToServices = page.locator('[data-next] button');
    if (scripts) await goToServices.click();
    const name = page.locator('input[name=' + locale + '0]');
    assert.equal(await name.inputValue(), '');
    await name.fill(locale === 'tr' ? 'Oturum açma' : 'Sign in');
    if (scripts) {
      assert.equal(await page.locator('[data-name] input:visible').count(), 1);
      await page.locator('button[value=add]').click();
      await page.locator('input[name=' + locale + '1]').fill('Search');
      const remove = page.locator('.remove-toggle').last();
      await remove.click();
      await remove.click();
      await page.locator('[data-prev]').click();
      await page.locator('.language-options summary').click();
      await page.check('[name=show_fr]');
      await goToServices.click();
      assert.equal(await page.locator('[data-name] input:visible').count(), 4);
      assert.equal(await page.locator('input[name=' + locale + '1]').inputValue(), 'Search');
      await page.fill('[name=fr1]', 'Recherche');
      await check('');
    }
    const method = page.locator('select[name="kind0"]');
    const endpoint = page.locator('input[name="url0"]');
    const series = page.locator('input[name="series0"]');
    assert.ok((await endpoint.isHidden()) && (await series.isHidden()));
    await method.selectOption('counter');
    assert.ok((await endpoint.isHidden()) && (await series.isVisible()));
    await method.selectOption('check');
    assert.ok((await endpoint.isVisible()) && (await series.isHidden()));
    assert.ok(await page.locator('.manual-explanation').first().isHidden());
    const address = 'https://api.' + app.fields.domain + '/ready';
    await endpoint.fill(address);
    if (scripts) {
      for (const language of [locale === 'en' ? 'tr' : 'en', locale]) {
        await page.locator('button[value=translate][form=apply]').click();
        await page.waitForSelector('html[lang=' + language + ']');
        assert.ok(await endpoint.isVisible());
        assert.equal(await endpoint.inputValue(), address);
        assert.equal(await page.locator('[name=fr1]').inputValue(), 'Recherche');
      }
    }
    await endpoint.press('Enter');
    await page.waitForLoadState('load');
    if (!(await page.locator('input[name="terms"]').count())) errors.push('Keyboard preview ' + locale);
    await check('');
    if (scripts) {
      await page.locator('button[value=translateReview]').click();
      await page.waitForSelector('html[lang=' + (locale === 'en' ? 'tr' : 'en') + ']');
      assert.ok((await page.locator('.application-summary').innerText()).includes('Recherche'));
      await page.locator('button[value=translateReview]').click();
      await page.waitForSelector('html[lang=' + locale + ']');
    }
    if (scripts) {
      expectRecovery = true;
      env.store.rehearsalHolds = ['scale'];
      await page.locator('button[value=revise]').press('Enter');
      await page.locator('#application-error:focus').waitFor();
      await check('');
      assert.equal(await choice.getAttribute('aria-invalid'), 'true');
      assert.equal(await choice.inputValue(), '');
      assert.ok(await page.locator('button[value=add]').isDisabled());
      await page.locator('#application-error a').press('Enter');
      assert.equal(await page.locator('#app-plan:focus').count(), 1);
      await choice.selectOption('team');
      assert.equal(await choice.getAttribute('aria-invalid'), null);
      assert.equal(await choice.getAttribute('aria-describedby'), 'plan-hint');
      assert.ok(await page.locator('button[value=add]').isEnabled());
      await goToServices.click();
      assert.equal(await endpoint.inputValue(), address);
      await page.locator('button[value=preview]:visible').press('Enter');
      await page.locator('button[value=revise]').waitFor();
      env.store.rehearsalHolds = [];
      expectRecovery = false;
    }
    if (scripts && locale === 'en') {
      expectRecovery = true;
      env.store.rehearsalHolds = ['launch','team','scale'];
      await page.locator('button[value=revise]').press('Enter');
      const copy = page.locator('#unsaved-copy');
      await copy.waitFor();
      await check('');
      assert.equal(await page.locator('[role=alert]:focus').count(), 1);
      await page.keyboard.press('Tab');
      assert.equal(await page.locator('#unsaved-copy:focus').count(), 1);
      await copy.press('ControlOrMeta+a');
      const selected = await copy.evaluate((element) => {
        const area = element as unknown as {
          ownerDocument: { activeElement: unknown };
          readOnly: boolean;
          value: string;
          selectionStart: number;
          selectionEnd: number;
        };
        return [area.ownerDocument.activeElement === area, area.readOnly, area.selectionStart, area.selectionEnd];
      });
      assert.deepEqual(selected, [true, true, 0, (await copy.inputValue()).length]);
      const details = await copy.inputValue();
      assert.ok(details.includes('Recherche') && details.includes(address));
      env.store.rehearsalHolds = [];
      expectRecovery = false;
    } else {
      await page.locator('button[value=revise]').press('Enter');
      await page.waitForLoadState('load');
      assert.equal(await endpoint.inputValue(), address);
    }
    if (!scripts) {
      const buyer = await fixture(env, 'coupon@example.test', 'scale', 'coupon.example.com');
      customer = buyer.user;
      await buyer.save(await (await buyer.raw({ ...buyer.data(), ...buyer.wizard, action: 'preview' })).text());
      await check('/promotions', true);
      await page.locator('details.campaign > summary').click();
      assert.equal(await page.locator('[name=kind]').inputValue(), 'percent');
      await page.locator('[name=label]').fill('Synthetic');
      await page.locator('[name=amount]').fill('100');
      await page.locator('[name=plan]').selectOption('scale');
      await page.locator('[name=starts]').fill(new Date(now).toISOString().slice(0, 16));
      await page.locator('[name=ends]').fill(new Date(now + day).toISOString().slice(0, 16));
      await page.locator('button[value=issue]').click();
      await check('');
      const coupon = await page.locator('main code').innerText();
      assert.ok(coupon.startsWith('UF-'));
      await check('/applications?id=' + buyer.id);
      await page.locator('[name=code]').fill(coupon);
      await page.locator('[name=consent]').check();
      await page.locator('button[value=submit]').click();
      await check('');
      assert.match(await page.locator('main').innerText(), /Havale gerekmiyor/u);
      assert.equal(await page.locator('[name=consent]').isChecked(), false);
      await page.locator('[value=removeCoupon]').click();
      await check('');
      assert.match(await page.locator('main').innerText(), /199,00 USD/u);
      await page.locator('[name=code]').fill(coupon);
      await page.locator('[name=code]').press('Enter');
      await check('');
      await page.locator('[name=consent]').check();
      await page.locator('button[value=submit]').click();
      await check('');
      assert.match(await page.locator('main').innerText(), /%100 indirim uygulandı/u);
      customer = app.user;
    }
    if (locale === 'en') {
      await app.save(await (await app.raw({ ...app.data(), ...app.wizard, action: 'preview' })).text());
      await check('/applications?id=' + app.id);
      assert.equal(await page.locator('[name=code]').count(), 1);
      assert.match(await page.locator('main').innerText(), /199.00 USD/u);
      await page.locator('[name=consent]').check();
      await page.locator('button[value=submit]').click();
      await check('');
      assert.match(await page.locator('main').innerText(), /Awaiting transfer approval/u);
      await check('/applications', true);
      await page.locator('a[href^="/applications?transfer="]').click();
      await check('');
      await page.locator('[name=amount]').fill('199.00');
      await page.locator('[name=movement]').fill('SYNTHETIC-0001');
      await page.locator('[name=verified]').check();
      await page.locator('button[value=confirmTransfer]').click();
      await check('');
      assert.match(await page.locator('main').innerText(), /Transfer confirmed/u);
      await check('/applications?transfers=confirmed', true);
      await check('/applications?id=' + app.id);
      await check('/applications', true);
      const vote = await verify();
      await check('/applications?id=' + app.id, true);
      assert.equal((await second.post('/applications', vote)).status, 303);
      await check('/applications/workspace?id=' + app.id);
      await check('/opening?id=' + app.id);
      await checkActivePlatform();
    }
    // Real GET form navigation must stay on-origin under form-action 'self'.
    const elapsed = Date.now() - env.store.now;
    env.advance(elapsed);
    await check('/sso/start');
    await page.locator('input[name=domain]').fill('example.com');
    await page.locator('input[name=domain]').press('Enter');
    await check('');
    const start = page.getByRole('link', { name: /staff\.invalid/u });
    assert.match((await start.getAttribute('href'))!, /^\/sso\/start\?domain=example\.com&lang=(en|tr)$/u);
    env.advance(-elapsed);
    await context.close();
  }
  assert.deepEqual(errors, []);
});

test('all eight application hold combinations use the available columns at 320px in both languages', async (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'uf-pricing-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const build = applicationSite(cwd);
  const browser = await chromium.launch({ executablePath: browserPath() });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 320, height: 800 } });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.name));
  let root = '';
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    return url.origin === origins.site ? route.fulfill({ path: join(root, url.pathname) }) : route.abort();
  });
  const ids = applicationPlans([]);
  for (let mask = 0; mask < 8; mask++) {
    const held = ids.filter((_, i) => mask & (1 << i));
    const available = applicationPlans(held);
    root = build(held);
    for (const [pricing, contact, locale] of [['pricing', 'contact', 'en'], ['fiyatlar', 'iletisim', 'tr']] as const) {
      await page.goto(origins.site + '/' + pricing + '.html');
      await page.evaluate('document.fonts.ready');
      assert.equal(await page.locator('#compare').count(), Number(available.length > 0));
      assert.equal(await page.locator('.tier').count(), available.length);
      if (available.length) {
        const row = page.locator('#compare tbody tr').first();
        const cells = row.locator('td');
        assert.equal(await cells.count(), available.length);
        const width = (await row.boundingBox())!.width / available.length;
        const widths = await cells.evaluateAll((columns) => columns.map((column) => column.getBoundingClientRect().width));
        assert.ok(widths.every((value) => Math.abs(value - width) < 1));
        const href = await page.getAttribute('#estimate a.button', 'href');
        assert.equal(href, origins.management + '/signup?plan=' + available[0] + '&lang=' + locale);
        await page.fill('#estimate [name=pages]', '100');
        assert.equal(await page.getAttribute('#estimate a.button', 'href'), contact + '.html?plan=custom');
      }
      assert.ok(await page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1'));
      await page.goto(origins.site + '/' + contact + '.html?plan=custom&topic=pilot');
      assert.equal(await page.inputValue('#plan'), available.length ? 'custom' : '');
      assert.equal(await page.inputValue('#subject'), available.length ? 'pilot' : 'general');
    }
  }
  assert.deepEqual(errors, []);
});

test('A multi-page customer can navigate, save and clear display defaults with and without JavaScript', async (t) => {
  const env = release(t, true);
  const { user } = await fixture(env, 'owner@one.test');
  seedMonitor(env.store, user.principal, { plan: 'scale' });
  seedMonitor(env.store, user.principal, { domain: 'example.org', page: 'next' });
  const origin = origins.management;
  const browser = await chromium.launch({ executablePath: browserPath() });
  t.after(() => browser.close());
  for (const scripts of [false, true]) {
    const context = await browser.newContext({ locale: 'tr', javaScriptEnabled: scripts });
    await context.addCookies([
      {
        name: '__Host-uf-session',
        value: user.token.split('=')[1]!,
        url: origin + '/',
        secure: true,
        httpOnly: true,
      },
    ]);
    const errors: string[] = [];
    await context.route('**/*', async (route) => {
      const req = route.request();
      const u = new URL(req.url());
      if (u.origin !== origin) return route.abort();
      const res = await env.apps.management.request(u.href, {
        method: req.method(),
        headers: { ...(await req.allHeaders()), 'x-real-ip': '192.0.2.1' },
        body: req.postDataBuffer() ?? undefined,
      });
      if (!res.ok && res.status !== 303) errors.push(u.pathname + ' ' + res.status);
      return route.fulfill({
        status: res.status,
        headers: Object.fromEntries(res.headers),
        body: Buffer.from(await res.arrayBuffer()),
      });
    });
    const page = await context.newPage();
    page.setDefaultTimeout(6000);
    const inspect = async (name: string) => {
      for (const width of [1360, 360, 320]) {
        await page.setViewportSize({ width, height: 900 });
        await page.evaluate('document.fonts.ready');
        for (const size of ['100%', '200%']) {
          await textSize(page, size);
          if (name === 'overview' && width === 320 && size === '200%') {
            const lines = await page.evaluate<number>(`(() => {
              const el = document.querySelector('.overview-tools h2');
              return el.offsetHeight / parseFloat(getComputedStyle(el).lineHeight);
            })()`);
            assert.ok(lines <= 4, 'Page count wrapped to ' + lines + ' lines');
          }
          assert.ok(
            await page.evaluate('document.documentElement.scrollWidth<=innerWidth+1'),
            name + ' ' + width + ' ' + size
          );
        }
        await page.evaluate("document.documentElement.style.fontSize=''");
        await page.evaluate('window.scrollTo({top:0,behavior:"instant"})');
        if (scripts && process.env.UF_UI_CAPTURE === '1' && width !== 320) {
          mkdirSync('artifacts/ux-check', { recursive: true });
          await page.screenshot({
            fullPage: true,
            path: `artifacts/ux-check/customer-${name}-${width}.jpg`,
            quality: 90,
          });
        }
      }
    };
    await page.goto(origin + '/?lang=tr');
    assert.deepEqual(errors, []);
    await inspect('overview');
    if (scripts) await page.locator('.section-menu').click();
    await page.locator('#portal-nav a[href^="/settings"]').click();
    await inspect('settings');
    const selector = page.locator('.settings-switch select');
    assert.equal(await selector.locator('option').count(), 2);
    assert.equal(await selector.locator('option[value=next]').count(), 1);
    await selector.selectOption('p');
    const before = page.url();
    await page.locator('.settings-switch button').click();
    await page.waitForURL((u) => u.href !== before && u.searchParams.get('id') === 'p');
    assert.equal(await selector.inputValue(), 'p');
    await inspect('page');
    await page.locator('#display select[name=language]').selectOption('en');
    await page.locator('#display select[name=zone]').selectOption('Asia/Tokyo');
    await page.locator('#display [value=display]').click();
    await page.waitForURL('**/settings?result=saved&id=p#display');
    assert.equal(await page.locator('html').getAttribute('lang'), 'en');
    assert.equal(await selector.inputValue(), 'p');
    assert.equal(await page.locator('#display select[name=zone]').inputValue(), 'Asia/Tokyo');
    await page.locator('#platforms a[href^="/billing"]').click();
    await page.waitForURL((u) => u.pathname === '/billing');
    assert.match(await page.locator('main').innerText(), /Asia\/Tokyo/u);
    await page.goto(origin + '/settings');
    await page.locator('#display [value=reset]').click();
    await page.waitForURL('**/settings?result=reset#display');
    assert.equal(
      (await context.cookies(origin)).some((c) => c.name === '__Host-uf-display'),
      false
    );
    assert.equal(await page.locator('html').getAttribute('lang'), 'tr');
    assert.equal(await page.locator('#display select[name=zone]').inputValue(), 'Europe/Istanbul');
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('demo history labels stay in view with enlarged text and keyboard navigation', async (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'uf-history-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const root = applicationSite(cwd)([], 'preview');
  const browser = await chromium.launch({ executablePath: browserPath() });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 320, height: 800 } });
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    return url.origin === origins.site ? route.fulfill({ path: join(root, url.pathname) }) : route.abort();
  });
  for (const file of ['index', 'tr']) {
    await page.goto(origins.site + '/' + file + '.html');
    await textSize(page);
    await page.evaluate('document.fonts.ready');
    assert.ok(await page.evaluate('document.documentElement.scrollWidth <= innerWidth'));
    const history = page.locator('.history').first();
    const control = history.locator('input');
    const tip = history.locator('.tip');
    await control.focus();
    for (const [key, times] of [['Home', 1], ['ArrowRight', 15], ['End', 1]] as const) {
      for (let i = 0; i < times; i++) await control.press(key);
      assert.ok(await tip.isVisible());
      const bounds = await tip.boundingBox();
      const track = await history.boundingBox();
      assert.ok(bounds && track && bounds.x >= track.x - 1 && bounds.x + bounds.width <= track.x + track.width + 1);
      const bars = await history.locator('.bars').boundingBox();
      assert.ok(bars && bounds.y >= bars.y + bars.height - 1);
      const expected = { Home: 60, ArrowRight: 75, End: 89 };
      assert.equal(await control.inputValue(), String(expected[key]));
      assert.equal(await control.getAttribute('aria-valuetext'), await tip.textContent());
    }
    await control.press('Escape');
    assert.ok(await tip.isHidden());
  }
});

for (const lang of ['en', 'tr']) test('restricted reader follows native downloads and redirects · ' + lang, async (t) => {
  const j = await restrictedFixture(t);
  const binding = await j.approve(await j.propose());
  const viewer = await j.grant(binding);
  await j.grant(binding, j.owner, 'guard', 'custodian');
  await j.allow(binding, viewer);
  // Use a disposable HTTPS listener so Chromium follows the actual 303 and processes Set-Cookie.
  const { key, certificate } = keys();
  const server = createServer({ key, cert: certificate }, getRequestListener(j.reader.fetch));
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const host = new URL(restrictedOrigin).hostname;
  const browser = await chromium.launch({
    executablePath: browserPath(),
    args: ['--host-resolver-rules=MAP ' + host + ' 127.0.0.1:' + address.port + ', MAP * ~NOTFOUND',
      '--disable-background-networking', '--no-proxy-server'],
  });
  t.after(() => browser.close());
  const path = restrictedOrigin + '/page/' + binding.id + '?lang=' + lang;
  async function open(custodian = false) {
    const login = await j.login(binding, custodian ? { subject: 'guard', role: 'custodian' } : {});
    const context = await browser.newContext({ javaScriptEnabled: lang === 'tr', ignoreHTTPSErrors: true, serviceWorkers: 'block' });
    const [name, value] = login.cookie.split('=');
    await context.addCookies([{ name: name!, value: value!, url: restrictedOrigin + '/', secure: true, sameSite: 'Strict' }]);
    const page = await context.newPage();
    page.setDefaultTimeout(5000);
    const response = await page.goto(path);
    assert.equal(response?.status(), 200);
    assert.equal(response.headers()['referrer-policy'], 'same-origin');
    return page;
  }
  const page = await open();
  const [attachment] = await Promise.all([
    page.waitForEvent('download'), page.locator('a[href^="/attachment/"]').click(),
  ]);
  assert.equal(attachment.suggestedFilename(), 'attachment.txt');
  assert.equal(await attachment.failure(), null);
  await attachment.delete();
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('form[action^="/export/"] button').click(),
  ]);
  assert.equal(file.suggestedFilename(), 'report.json');
  assert.equal(await file.failure(), null);
  await file.delete();
  await page.reload();
  assert.equal(await page.locator('form[action^="/export/"]').count(), 0);
  await page.locator('form[action^="/logout/"] button').click();
  await page.waitForURL(restrictedOrigin + '/signed-out?lang=' + lang);
  assert.equal(await page.textContent('h1'), lang === 'tr' ? 'Oturum kapatıldı' : 'Signed out');
  assert.ok(!(await page.context().cookies()).some(c => c.name === '__Host-uf-private'));
  assert.equal((await page.goto(path))?.status(), 403);
  const current = await open();
  const guard = await open(true);
  await guard.locator('form[action^="/hold/"] button').click();
  await guard.waitForURL(restrictedOrigin + '/withdrawn?lang=' + lang);
  assert.equal(await guard.textContent('h1'), lang === 'tr' ? 'Sayfa geri çekildi' : 'Page withdrawn');
  assert.ok(!(await guard.context().cookies()).some(c => c.name === '__Host-uf-private'));
  assert.equal((await current.goto(path))?.status(), 403);
});
