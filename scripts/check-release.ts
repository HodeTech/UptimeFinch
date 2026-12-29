import {insertRegistration} from '../src/release/monitoring/sources.ts';
import {evaluateOne} from '../src/release/monitoring/evaluate.ts';
import {bucket,load} from '../tests/release-evaluate-fixture.ts';
import {issue} from '../tests/release-intake-fixture.ts';
import { observeCase, alertWork } from '../src/release/monitoring/cases.ts';
import { identity, services } from '../src/release/identity.ts';
import { subscribe, origin as subscriberOrigin } from '../src/release/subscribers/routes.ts';
import { Journal, reconcile } from '../src/release/subscribers/journal.ts';
import { runDelivery } from '../src/release/subscribers/worker.ts';
import { Telemetry } from '../src/release/telemetry.ts';
import { gauges } from '../src/release/diagnostics.ts';
import axe from 'axe-core';
import { browserPath } from './ui-browser.ts';
import { mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { publishOne } from '../src/release/publication.ts';
import { reader, renderSnapshot, type Kind } from '../src/release/public.ts';
import { chromium, type Browser } from 'playwright-core';
import assert from 'node:assert/strict';
import { portals } from '../src/release/app.ts';
import { Store, origins, type Surface } from '../src/release/core.ts';
import { randomToken, generateTotpSecret, sha256Hex, totpCode } from '../src/lib/crypto.ts';
import { deliver } from '../src/release/mail.ts';
import { applicationSite } from '../tests/support/application-site.ts';
import { applicationPlans } from '../src/domain/application-intake.mjs';
import { checkAutosave } from './check-autosave.ts';

const executablePath = browserPath();
const staff = {
  email: 'alice@example.test',
  monitorDomains: ['example.com'],
  name: 'Alice',
  factor: generateTotpSecret(),
  roles: ['review', 'sales', 'support', 'integrations', 'operations', 'promotions', 'revokePromotions'] as const,
};
const second = { ...staff, email: 'bob@example.test', factor: generateTotpSecret(), name: 'Bob' };
let fixtureTime:number|undefined;
const store = new Store(':memory:', {
  monitoring:{targets:[],grants:[]},
  hosts: ['status.example.com'],
  prove: async () => true,
  secret: randomToken(),
  from: 'sender@example.test',
  staff: [staff, second].map((p) => ({ ...p, roles: [...p.roles] })),
  customers: [
    { access: 'owner', email: 'customer@example.test', customer: 'company', platform: 'acme', domain: 'example.com' },
  ],
},()=>fixtureTime??Date.now());
const monitor = new Telemetry('synthetic');
const apps = portals(store, monitor);
const journal = new Journal(':memory:', store.clock, true);
store.config.subscribers = {
  mode: 'qualification',
  key: randomToken(),
  callback: randomToken(),
  from: 'mail@alerts.uptimefinch.com',
  recipients: [sha256Hex('follower@example.invalid')],
  account: 'controlled',
  region: 'eu',
  daily: 100,
  rate: 5,
};
assert.ok(reconcile(store, journal));
const visitor = subscribe(store, journal);
let releaseSite = 'artifacts/release-site';
const pages = () => readdirSync(releaseSite).filter((name) => name.endsWith('.html'));
let files = pages();
const dir = mkdtempSync(tmpdir() + '/uf-ui-');
let browser: Browser | undefined;
try {
  const status = reader(dir, store.clock, store.config.hosts);
  browser = await chromium.launch({
    executablePath,
    headless: true,
    args: ['--host-resolver-rules=MAP * ~NOTFOUND', '--disable-background-networking', '--disable-component-update'],
  });
  const context = await browser.newContext({ viewport: { width: 375, height: 820 }, serviceWorkers: 'block' });
  const page=await context.newPage();
  page.setDefaultTimeout(4500);
  const bad: (number | string)[] = [];
  page.on('pageerror', (e) => bad.push(e.name));
  page.on('console', (m) => {
    if (m.type() === 'error' && /Content Security Policy|failed to decode downloaded font/iu.test(m.text()))
      bad.push('CSP or font error');
  });
  page.on('requestfailed', (r) => {
    if (
      ['image', 'font', 'stylesheet', 'script'].includes(r.resourceType()) &&
      r.failure()?.errorText !== 'net::ERR_ABORTED'
    )
      bad.push(new URL(r.url()).pathname);
  });
  let destination = '';
  function readerClient(current: typeof page) {
    const width = current.viewportSize()?.width;
    if (current !== page) return width === 320 ? '198.51.100.2' : '203.0.113.3';
    if (width === 320) return '192.0.2.2';
    return width === 1280 ? '192.0.2.3' : '192.0.2.1';
  }
  const held = new Store(':memory:', {
    profile: 'shared-cx33', operations: true, staff: store.config.staff,
    secret: randomToken(), from: 'notifications@uptimefinch.com',
  });
  const closed = portals(held);
  const heldGuide = await closed.admin.request(origins.admin + '/help?lang=tr');
  assert.equal(heldGuide.status, 503);
  assert.equal(heldGuide.headers.get('retry-after'), '3600');
  for (const method of ['GET','POST']) {
    const blocked = await closed.management.request(origins.management + '/settings', {
      method, headers: {origin:origins.management}
    });
    assert.equal(blocked.status,503);
    assert.equal(blocked.headers.get('set-cookie'),null);
  }
  let shared = true;
  await page.context().route('**/*', async (route) => {
    const req = route.request(),
      u = new URL(req.url());
    const surface = (Object.keys(origins) as Surface[]).find((k) => origins[k] === u.origin);
    if (u.origin === 'https://status.example.com') {
      // Each device has its own synthetic client budget. Exercise the real reader limits.
      const client = readerClient(req.frame().page());
      const response = await status.request(u.href,{headers:{'x-real-ip':client}});
      if (!response.ok) bad.push(response.status);
      return route.fulfill({
        status: response.status,
        headers: Object.fromEntries(response.headers),
        body: Buffer.from(await response.arrayBuffer()),
      });
    }
    if (!surface && u.origin !== subscriberOrigin) {
      bad.push(u.origin);
      return route.abort();
    }
    if (
      surface === 'site' &&
      (files.includes(u.pathname.slice(1)) || /^\/((?:pages|site)\.(?:css|js)|assets\/[a-zA-Z0-9_./-]+)$/u.test(u.pathname))
    ) {
      return route.fulfill({ path: (shared ? 'artifacts/shared-site' : releaseSite) + u.pathname });
    }
    const res = await (surface ? (shared ? closed : apps)[surface] : visitor).request(u.href, {
      method: req.method(),
      headers: { ...(await req.allHeaders()), 'x-real-ip': '192.0.2.1' },
      body: req.postDataBuffer() ?? undefined,
    });
    if (res.status >= 400) bad.push(res.status);
    const headers = Object.fromEntries(res.headers);
    const cookies = res.headers.getSetCookie();
    if (cookies.length) headers['set-cookie'] = cookies.join('\n');
    // Browser request interception applies only to the initial URL in a redirect chain.
    if (res.status === 303) {
      const location = new URL(headers.location!, u);
      assert.equal(location.origin, u.origin);
      destination = location.href;
      delete headers.location;
      return route.fulfill({ status: 200, headers, contentType: 'text/html', body: '<html></html>' });
    }
    return route.fulfill({ status: res.status, headers, body: Buffer.from(await res.arrayBuffer()) });
  });
  const layout = async () => {
    await page.evaluate('document.fonts.ready');
    await page.evaluate('document.querySelector(".signature img")?.decode()');
    assert.ok(
      await page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1'),
      new URL(page.url()).pathname +
        ' ' +
        new URL(page.url()).searchParams.get('tab') +
        ' ' +
        (await page.evaluate(
          "JSON.stringify([...document.querySelectorAll('body *')].filter(x=>x.getBoundingClientRect().right>innerWidth+1).slice(0,6).map(x=>[x.tagName,x.className,x.getBoundingClientRect().right]))"
        ))
    );
  };
  const capture = async (name: string) => {
    if (process.env.UF_UI_CAPTURE !== '1') return;
    mkdirSync('artifacts/ux-check', { recursive: true });
    const previous = page.viewportSize()!;
    for (const width of [1360, 360]) {
      await page.setViewportSize({ width, height: 900 });
      await layout();
      const height = await page.evaluate<number>('Math.max(900, document.documentElement.scrollHeight)');
      await page.setViewportSize({ width, height });
      await page.evaluate(`document.fonts.ready.then(() => {
        window.scrollTo({top:0,behavior:"instant"});
        return new Promise(resolve => requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      })`);
      await page.screenshot({
        path: 'artifacts/ux-check/' + name + '-' + width + '.jpg',
        quality: 88,
        mask: [page.locator('.dns-line:first-of-type code:last-child').last()],
        maskColor: '#dde6de',
      });
    }
    await page.setViewportSize(previous);
  };
  let scans = 0;
  const accessibility = async () => {
    // Text resizing can trigger font reflow and short CSS transitions.
    // Let the browser paint the final frame before sampling contrast.
    await page.evaluate(`(async () => {
      await document.fonts.ready;
      await Promise.all(document.getAnimations()
        .filter(a => a.playState === 'running' && a.effect?.getComputedTiming().endTime <= 1000)
        .map(a => a.finished.catch(() => undefined)));
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    })()`);
    await page.evaluate(axe.source);
    const violations = await page.evaluate(async () => {
      const api = (globalThis as unknown as { axe: typeof axe }).axe;
      const result = await api.run({
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
      });
      return result.violations.map((rule) => [rule.id, rule.nodes.map((node) => [node.target, node.failureSummary])]);
    });
    assert.deepEqual(violations, [], new URL(page.url()).pathname + ' ' + JSON.stringify(violations));
    scans++;
  };
  const enlarged=async()=>{
    const previous=page.viewportSize()!;
    await page.setViewportSize({width:320,height:900});
    await page.evaluate("document.documentElement.style.fontSize='200%'");
    await layout();
    await accessibility();
    await page.evaluate("document.documentElement.style.fontSize=''");
    await page.setViewportSize(previous);
  };
  const submitted = async () => {
    if (destination) {
      const next = destination;
      destination = '';
      await page.goto(next);
    }
    assert.deepEqual(bad, []);
    await layout();
  };
  const submit = async (path: string, action = '') => {
    await Promise.all([
      page.waitForNavigation(),
      page
        .locator('form[action^="' + path + '"] button' + (action ? '[value="' + action + '"]' : ''))
        .first()
        .click(),
    ]);
    await submitted();
  };
  const originalViewport = page.viewportSize()!;
  const navigatePortal = async (path: string) => {
    const menu = page.locator('.section-menu');
    const nav = page.locator('.primary-nav');
    if (await menu.isVisible()) {
      assert.ok(await nav.isHidden());
      await menu.press('Enter');
      assert.ok(await nav.isVisible());
      await nav.locator('a').first().press('Escape');
      assert.equal(await menu.getAttribute('aria-expanded'), 'false');
      assert.equal(await page.locator('.section-menu:focus').count(), 1);
      await menu.click();
      await layout();
    }
    await nav.locator('a[href^="' + path + '"]').click();
  };
  for (const width of [320, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    for (const file of files.filter((f) => !f.includes('-'))) {
      await page.goto(origins.site + '/' + file);
      await layout();
      if (width === 320) {
        await page.locator('.menu-toggle').click();
        await page.locator('.menu-toggle').click();
      }
      if (['faq.html','sss.html'].includes(file)) {
        await page.locator('input[type=search]').fill('UptimeFinch');
        await page.locator('input[type=search]').clear();
      }
      if (['contact.html', 'iletisim.html'].includes(file)) {
        const topics = page.locator('.support-topics details');
        assert.equal(await topics.count(), 4);
        assert.equal(await page.locator('form').count(), 0);
        for (const topic of await topics.all()) {
          await topic.locator('summary').press('Enter');
          assert.ok(await topic.locator('p').isVisible());
        }
        await layout();
      }
      if (width === 320) await accessibility();
      await page.evaluate("document.documentElement.style.fontSize = '200%'");
      await layout();
      if (width === 320) await accessibility();
    }
    for (const origin of [origins.admin,origins.management]) {
      for (const lang of ['tr','en']) {
        if (origin === origins.management) {
          await page.goto(origin + '/signup?lang=' + lang);
          assert.equal(await page.locator('form').count(), 0);
          await accessibility();
        }
        await page.goto(origin + '/signin?lang=' + lang);
        for (const href of await page
          .locator('main a')
          .evaluateAll((nodes) => nodes.map((n) => n.getAttribute('href')))) {
          if (href?.startsWith(origins.site)) assert.ok(files.includes(new URL(href).pathname.slice(1)));
        }
        assert.equal(await page.locator('[data-access=held]').count(), 1);
        await enlarged();
        await accessibility();
      }
    }
  }
  assert.deepEqual(bad, []);
  held.db.close();
  shared = false;
  console.log('Shared site, FAQ and held portals passed narrow, wide, enlarged text and accessibility checks.');
  const offered = applicationPlans();
  assert.equal(files.length, 2 * (6 + offered.length));
  for (const width of [320, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ colorScheme: width === 320 ? 'dark' : 'light' });
    for (const file of files) {
      await page.goto(origins.site + '/' + file);
      if (width === 320) {
        await page.locator('.menu-toggle').click();
        assert.equal(await page.locator('.menu-toggle').getAttribute('aria-expanded'), 'true');
        await page.locator('.menu-toggle').click();
      }
      if (file === 'index.html' || file === 'tr.html') {
        assert.equal(await page.locator('.hero .comic:visible').count(), 1);
        assert.equal(await page.locator('.themes li').count(), 4);
        const downloads = await page.evaluate<string[]>(
          String.raw`performance.getEntriesByType('resource').map(r => r.name).filter(name => /(?:alpine-finch|in-flight)\.webp$/.test(name))`
        );
        assert.deepEqual(downloads, [], 'Do not download the retired landscape backgrounds');
      }
      await layout();
      await page.evaluate("document.documentElement.style.fontSize = '200%'");
      assert.equal(await page.evaluate('getComputedStyle(document.documentElement).fontSize'), '32px');
      await layout();
      if (width === 320) await accessibility();
      await page.locator('.language summary').click();
      await layout();
      for (const locale of ['en', 'tr']) {
        const bounds = await page.locator('.language a[lang=' + locale + ']').boundingBox();
        assert.ok(bounds && bounds.x >= 0 && bounds.x + bounds.width <= width, file + ' language menu');
      }
    }
  }
  console.log(files.length + ' static pages passed at 100% and 200% text, 320px and 1280px.');
  await page.setViewportSize(originalViewport);
  for (const locale of ['en', 'tr']) {
    await page.goto(origins.management + '/signup?lang=' + locale);
    await accessibility();
    assert.equal(await page.locator('.offer').count(), offered.length);
    for (const plan of applicationPlans([])) {
      const expected = offered.includes(plan);
      assert.equal(files.includes((locale === 'en' ? 'contact-' : 'iletisim-') + plan + '.html'), expected);
      assert.equal(await page.locator('a[href^="/signup?plan=' + plan + '"]').count(), Number(expected));
    }
  }
  if (offered.length !== 3) {
    // The remaining end-to-end fixture uses a Scale enrollment, all three tiers
    // and a Team invitation. Keep it separate from the reviewed build above.
    releaseSite = applicationSite(dir + '/intake')([], 'release');
    files = pages();
    assert.equal(files.length, 18);
    store.rehearsalHolds = [];
    console.log('Continuing with a separate synthetic site and all three offers.');
  }
  const client = await page.context().newCDPSession(page);
  await client.send('Emulation.setScriptExecutionDisabled', { value: true });
  await page.goto(origins.site + '/pricing.html');
  await page.click('a[href="contact-team.html"]');
  await page.waitForURL('**/contact-team.html');
  assert.equal(await page.inputValue('[name=plan]'), 'team');
  assert.equal(await page.inputValue('[name=subject]'), 'plans');
  await client.send('Emulation.setScriptExecutionDisabled', { value: false });
  await client.detach();
  for (const file of ['tr', 'neden', 'pricing', 'fiyatlar', 'sss', 'iletisim', 'marka']) {
    await page.goto(origins.site + '/' + file + '.html');
    await layout();
    await capture('site-' + file);
    if (file === 'tr') {
      await page.emulateMedia({ forcedColors: 'active' });
      await page.locator('a[href="#publishing"]').click();
      assert.equal(await page.locator('#publishing article').count(), 3);
      assert.equal(await page.locator('.demo, .scenarios').count(), 0);
      await layout();
      await page.emulateMedia({ forcedColors: 'none' });
      await page.locator('#monitoring a[href$="#q-checks"]').click();
      await page.locator('#q-checks[open] p').waitFor();
      assert.match(await page.innerText('#q-checks p'), /TLS/u);
      const alternate = await page.locator('.language a[href*="faq.html"]').first().getAttribute('href');
      assert.ok(alternate?.endsWith('faq.html#q-checks'));
      await page.goto(new URL(alternate!, page.url()).href);
      await page.locator('#q-checks[open] p').waitFor();
      await page.fill('.lookup input', 'TLS');
      assert.ok(await page.locator('#q-traffic').isHidden());
      await page.goto(origins.site + '/faq.html#q-traffic');
      await page.locator('#q-traffic[open] p').waitFor();
    }
    if (file === 'fiyatlar') {
      await accessibility();
      assert.equal(await page.locator('#compare table thead th').count(), 4);
      for (const [value, expected] of [
        ['1', 'launch'],
        ['2', 'team'],
        ['4', 'scale'],
        ['11', 'custom'],
      ] as const) {
        await page.fill('#estimate [name=pages]', value);
        const href = await page.getAttribute('.suggestion a.button', 'href');
        assert.ok(href?.includes(expected));
        assert.equal(await page.isVisible('.suggestion .invited'), expected !== 'custom');
        if (expected !== 'custom')
          assert.ok((await page.getAttribute('.suggestion .invited', 'href'))?.includes('plan=' + expected));
      }
      await page.fill('#estimate [name=pages]', '1');
      for (const [targets, series, plan] of [
        ['0', '0', 'launch'], ['4', '0', 'team'], ['0', '16', 'scale'], ['26', '0', 'custom']
      ] as const) {
        await page.fill('#estimate [name=targets]', targets);
        await page.fill('#estimate [name=series]', series);
        assert.ok((await page.getAttribute('.suggestion a.button', 'href'))?.includes(plan));
      }
      await page.fill('#estimate [name=targets]', '3');
      await page.fill('#estimate [name=pages]', '4');
      const english = await page.locator('.language a[href*="pricing.html"]').first().getAttribute('href');
      await page.goto(new URL(english!, page.url()).href);
      assert.equal(await page.inputValue('#estimate [name=pages]'), '4');
      assert.equal(await page.inputValue('#estimate [name=targets]'), '3');
      assert.match((await page.getAttribute('.suggestion .invited', 'href')) ?? '', /plan=scale/u);
      await page.click('#estimate .reset');
      await page.locator('.suggestion a.button[href*="launch"]').waitFor();
      await page.reload();
      assert.equal(await page.inputValue('#estimate [name=pages]'), '1');
      assert.equal(await page.locator('#estimate [name=hosts]').count(), 0);
      await page.goto(origins.site + '/fiyatlar.html');
      await page.fill('#estimate [name=components]', '0');
      assert.equal(await page.getAttribute('#estimate [name=components]', 'aria-describedby'), 'estimate-error');
      assert.match(await page.innerText('#estimate-error'), /en az 1/u);
      await page.fill('#estimate [name=pages]', '0');
      assert.equal(await page.locator('.suggestion a:visible').count(), 0);
      await page.click('#estimate .reset');
      await page.locator('.suggestion a.button[href*="launch"]').waitFor();
    }
    if (file === 'sss') {
      await page.fill('.lookup input', 'CNAME');
      assert.equal(await page.locator('.answers details:visible').count(), 1);
    }
  }
  await page.goto(origins.site + '/contact.html');
  await page.fill('[name=email]', 'customer@example.test');
  await page.fill('[name=message]', 'A question about prices');
  await page.selectOption('[name=subject]', 'plans');
  await submit('/contact');
  assert.equal(await page.innerText('h1'), 'Message received');
  await page.goto(origins.management + '/signin?lang=tr');
  await capture('signin');
  await accessibility();
  for (const person of [undefined, staff, second]) {
    const admin = !!person,
      portal = admin ? 'admin' : 'management';
    await page.goto(origins[portal] + (admin ? '/signin' : '/signup'));
    if (!admin) {
      await layout();
      await page.goto(origins.management + '/signup?lang=tr');
      await capture('plans');
      await page.goto(origins.management + '/signup');
      for (const index of [0, 2, 1]) {
        await page.locator('.offer summary').nth(index).click();
        assert.equal(await page.locator('.offer[open]').count(), 1);
        assert.notEqual(await page.locator('.offer').nth(index).getAttribute('open'), null);
      }
      await page.goto(origins.site + '/fiyatlar.html');
      await page.click('#scale .invited');
      assert.equal(await page.inputValue('[name=intent]'), 'scale');
      await page.click('a[href^="/signup?plan=scale"]');
      assert.equal(await page.inputValue('[name=plan]'), 'scale');
      await page.click('a[href^="/signup?compare="]');
      assert.match(await page.innerText('.offer[open] summary'), /Scale/u);
      await page.click('.offer[open] a[href^="/signin?plan=scale"]');
      assert.equal(await page.inputValue('[name=intent]'), 'scale');
      await page.click('a[href^="/signup?plan=scale"]');
      await page.click('[hreflang=en]');
    }
    if (person === staff) {
      await page.goto(origins.admin + '/signin?lang=tr');
      await capture('admin');
      await page.goto(origins.admin + '/signin');
    }
    await page.fill('[name=email]', admin ? person.email : 'customer@example.test');
    await submit('/access');
    await page.click('[hreflang=tr]');
    await page.waitForURL('**/verify?lang=tr');
    let code = '';
    while (!code) {
      const result = await deliver(store, async (_, payload) => {
        const mail = JSON.parse(payload);
        if (/^\d{8}\n/u.test(mail.text)) code = mail.text.slice(0, 8);
        return 'accepted';
      });
      assert.notEqual(result, 'idle');
    }
    await page.fill('[name=code]', code);
    await submit('/verify');
    assert.equal(await page.locator('[role=img] svg').count(), admin ? 0 : 1);
    if (admin) {
      assert.ok(!(await page.content()).includes(person.factor));
      if (person === staff) await capture('staff-code');
    }
    const key = admin ? person.factor : await page.locator('code').textContent();
    assert.match(key ?? '', /^[A-Z2-7]{32}$/u);
    await page.fill('[name=code]', totpCode(key!, store.now));
    await submit('/verify');
    await capture(admin ? 'operations' : 'overview');
    await layout();
    await accessibility();
    if (admin) {
      await navigatePortal('/help');
      await layout();
      await accessibility();
      await capture('admin-guide');
      await page.fill('[type=search]', 'iletişim kutusu');
      await page.click('form[action="/help"] button');
      await page.waitForURL('**/help?lang=tr&q=*');
      assert.equal(await page.locator('.chapter a[href^="/inbox"]').count(), 1);
      await page.click('a[hreflang=en]');
      await page.waitForURL('**/help?lang=en&topic=inbox');
      assert.equal(await page.inputValue('[type=search]'), '');
      await page.click('a[hreflang=tr]');
      await page.waitForURL('**/help?lang=tr&topic=inbox');
    }
    await navigatePortal(admin ? '/inbox' : '/help');
    await layout();
    await accessibility();
    if (!admin) {
      await capture('guide');
      await page.fill('[type=search]', 'hizmetleri');
      await page.click('form[action="/help"] button');
      await page.waitForURL('**/help?lang=tr&q=*');
      assert.match(await page.innerText('.chapter'), /Hizmetleri belirleme/u);
      await page.click('a[hreflang=en]');
      await page.waitForURL('**/help?lang=en&topic=services&q=hizmetleri');
      assert.equal(await page.inputValue('[type=search]'), 'hizmetleri');
      await page.getByRole('link', { name: 'Clear search' }).click();
      assert.equal(new URL(page.url()).searchParams.get('topic'), 'services');
      assert.equal(await page.inputValue('[type=search]'), '');
      assert.match(await page.innerText('.chapter'), /Choosing services/u);
      await navigatePortal('/?');
      await page.click('main a[href^="/setup"]');
      assert.equal(await page.inputValue('main select[name=plan]'), 'scale');
      await page.goto(origins.management + '/setup?lang=tr');
      assert.equal(await page.inputValue('main select[name=plan]'), 'scale');
      const fallback = await page.context().newCDPSession(page);
      await fallback.send('Emulation.setScriptExecutionDisabled', { value: true });
      await page.reload();
      assert.ok(await page.locator('main [name=services]').isVisible());
      assert.ok(await page.locator('[value=preview]').isVisible());
      await page.fill('main [name=title]', 'Native draft');
      await Promise.all([page.waitForNavigation(), page.locator('form:has(.editor) .native-language button').click()]);
      assert.equal(await page.inputValue('main [name=title]'), 'Native draft');
      assert.equal(await page.getAttribute('html', 'lang'), 'en');
      await fallback.send('Emulation.setScriptExecutionDisabled', { value: false });
      await fallback.detach();
      await page.goto(origins.management + '/setup?lang=tr');
      await submit('/setup?lang=en', 'translate');
      await submit('/setup?lang=tr', 'translate');
      assert.equal(await page.inputValue('main select[name=plan]'), 'scale');
      await capture('wizard');
      await accessibility();
      await layout();
      await page.locator('details summary').first().click();
      const json = await page.locator('details pre').first().innerText();
      await page.setInputFiles('#upload', {
        name: 'setup.json',
        mimeType: 'application/json',
        buffer: Buffer.from(json),
      });
      await page.locator('#contents:valid').waitFor();
      assert.deepEqual(JSON.parse(await page.inputValue('#contents')), JSON.parse(json));
      await submit('/setup', 'import');
      await page.locator('#setup-review details summary').click();
      await page.selectOption('#setup-review [name=kind0]', 'check');
      const endpoint = 'https://api.example.com/health';
      await page.fill('#setup-review [name=url0]', endpoint);
      for (const target of ['en', 'tr']) {
        await Promise.all([
          page.waitForNavigation(),
          page.locator('button[form="setup-review"][formaction="/setup?lang=' + target + '"]').click(),
        ]);
        await submitted();
        assert.equal(await page.inputValue('main [name=url0]'), endpoint);
        assert.equal(await page.getAttribute('html', 'lang'), target);
        assert.deepEqual(JSON.parse(await page.locator('main [name=document]').inputValue()), JSON.parse(json));
      }
      await submit('/setup', 'edit');
      await page.fill('main [name=title]', 'Acme');
      await page.fill('main [name=host]', 'status.example.com');
      await page.click('[data-next]');
      const languageOptions = () => page.locator('select[name=primary] option').allTextContents();
      assert.deepEqual(await languageOptions(), ['Türkçe']);
      await page.check('main [name=show_de]');
      assert.deepEqual(await languageOptions(), ['Türkçe', 'Deutsch']);
      await page.selectOption('main [name=primary]', 'de');
      await page.uncheck('main [name=show_de]');
      assert.equal(await page.inputValue('main [name=primary]'), 'tr');
      await page.uncheck('main [name=show_tr]');
      await page.click('[data-next]');
      assert.ok(await page.isDisabled('main [name=primary]'));
      assert.ok(await page.isVisible('#field-error'));
      assert.equal(await page.innerText('#field-error'), 'En az bir dil seçin.');
      await page.check('main [name=show_tr]');
      assert.ok(await page.isHidden('#field-error'));
      await page.check('main [name=show_de]');
      await capture('languages');
      await accessibility();
      await page.click('[data-next]');
      await page.fill('main [name=services]', 'Web\tApp');
      assert.equal(await page.locator('main [name=services]:invalid').count(), 1);
      await page.fill('main [name=services]', 'Web');
      await page.click('[data-example="API"]');
      assert.ok(await page.isDisabled('[data-example="API"]'));
      await page.click('[data-back]');
      assert.deepEqual(await languageOptions(), ['Türkçe', 'Deutsch']);
      await page.click('[data-next]');
      for (const locale of ['en', 'tr']) {
        await submit('/setup?lang=' + locale, 'translate');
        assert.ok(await page.isVisible('main [name=services]'));
        assert.equal(await page.inputValue('main [name=services]'), 'Web\nAPI');
        assert.equal(await page.inputValue('main [name=title]'), 'Acme');
        assert.deepEqual(await languageOptions(), ['Türkçe', 'Deutsch']);
      }
      await capture('services');
      await accessibility();
      await submit('/setup', 'preview');
      await capture('preview');
      await submit('/setup', 'submit');
      assert.match(await page.innerText('h1'), /İncelemede/u);
      await accessibility();
    } else {
      await capture('inbox');
      await page.click('.request a[href^="/inbox?id="]');
      await capture('ticket');
      await accessibility();
      if (person === staff) {
        await submit('/inbox', 'claim');
        await capture('assigned');
        await submit('/inbox', 'waiting');
        await submit('/inbox', 'closed');
        await navigatePortal('/inbox');
        await page.click('main a[href^="/inbox?closed=1"]');
        await capture('closed');
        await page.click('.request a');
        await submit('/inbox', 'working');
      }
      await navigatePortal('/reviews');
      await accessibility();
      if (person === staff) await capture('reviews');
      await page.click('a[href^="/reviews?id="]');
      await accessibility();
      await capture(person === staff ? 'review' : 'approval');
      if (person === staff) {
        await submit('/reviews', 'check');
        assert.match(await page.innerText('h1'), /Sahiplik doğrulandı/u);
        await page.click('main a[href^="/reviews?id="]');
      }
      await submit('/reviews', 'approve');
      if (person === staff) {
        assert.equal(await page.locator('button[value=approve]').count(), 0);
        await submit('/logout');
        continue;
      }
      const activePage=store.db.get<{id:string}>("SELECT id FROM pages WHERE state='active'")!.id;
      const scope={page:activePage,binding:identity(store,activePage).binding,key:services(store,activePage)[0]!.publicKey};
      const source={kind:'traffic' as const,series:'checkout',targetRevision:'marker-one',producer:'gateway',region:'all' as const};
      const target={...scope,source,map:'map-one',release:'build-one',marker:'ready',owner:'team'};
      fixtureTime=store.now;
      store.config.monitoring!.targets.push({...target,expires:store.now+86400000});
      const slot=Math.floor((store.now-1)/60000)*60000-120000;
      const registration={...target,from:slot,to:null,dependsOn:[],revision:'first'};
      store.config.monitoring!.grants.push(issue(activePage,scope.binding,source.producer,source.series,slot).grant);
      store.db.transaction(()=>insertRegistration(store,registration));
      const result={display:'degraded' as const,recoveryChecks:0 as const,latched:true,lastEvidenceAt:slot+60000,inheritedEvidenceAt:null,configurationChanged:false,
        raw:{state:'degraded' as const,ownState:'degraded' as const,manual:false,inherited:false,inheritedFailure:false,
          inheritedFrom:[],missingRegions:[],failedRegions:[],validVotes:0,evidenceAt:slot+60000}};
      store.db.transaction(()=>observeCase(store,{...target,from:slot,to:null,dependsOn:[],revision:'first'},slot,result));
      assert.equal(alertWork(store),'delivered');
      for(const locale of ['en','tr']){
        for(const route of ['/sources?id='+activePage,'/cases?id=1']){
          await page.goto(origins.admin+route+'&lang='+locale);
          assert.equal(await page.locator('[role=alert]').count(),0);
          if(route.startsWith('/cases'))await page.locator('main details').evaluateAll(nodes=>nodes.forEach(node=>node.setAttribute('open','')));
          await layout();await accessibility();await enlarged();
        }
        await page.goto(origins.management+'/sources?id='+activePage+'&lang='+locale);
        await page.locator('main select[name=option]').waitFor({state:'attached'});
        await layout();await accessibility();await enlarged();
      }
      monitor.sample({ ...gauges(store), evaluation_delay_seconds: 61, missing_probe_series: 1, open_coverage_cases: 1 });
      for (const locale of ['en', 'tr']) {
        await page.goto(origins.admin + '/diagnostics?lang=' + locale);
        assert.match(await page.innerText('main'), locale === 'en' ? /A regional check is missing/ : /Bölgesel kontrol eksik/);
        await layout();
        await accessibility();
        await enlarged();
      }
      monitor.sample(gauges(store));
      for (const route of ['/customers', '/promotions', '/diagnostics']) {
        await page.goto(origins.admin + route + '?lang=tr');
        if (route === '/promotions') await page.locator('summary').first().click();
        await capture(route.slice(1));
        await layout();
        await accessibility();
      }
      await submit('/logout');
      await page.goto(origins.management + '/?lang=tr');
      await capture('returning');
      await page.click('main a[href^="/settings?id="]');
      for (const locale of ['tr', 'en']) {
        if (locale === 'en') await page.goto(page.url().replace('lang=tr', 'lang=en'));
        assert.equal(await page.locator('html').getAttribute('lang'), locale);
        assert.ok(await page.locator('#pages a[href^="/brand?id="]').count());
        await layout();
        await accessibility();
        await enlarged();
        if (locale === 'tr') await capture('settings-page');
      }
      await page.goto(origins.management + '/settings?lang=tr');
      await capture('settings');
      await page.goto(origins.management + '/?lang=tr');
      await page.click('a[href^="/page?id="]');
      await capture('workspace');
      await accessibility();
      await page.fill(
        '[name=text_tr]',
        'Dosya yükleme normalden uzun sürüyor. Mevcut dosyalarınızı açabilir ve paylaşabilirsiniz.'
      );
      await page.fill(
        '[name=text_de]',
        'Datei-Uploads dauern länger als üblich. Bestehende Dateien können geöffnet und geteilt werden.'
      );
      await submit('/manage', 'publish');
      await capture('published');
      const removal=page.locator('details:has(button[value=withdraw])').last();
      await removal.locator('summary').first().click();
      await enlarged();
      await removal.locator('summary').first().click();
      await page.locator('section:has(button[value=correct]) summary').first().click();
      const correction = page.locator('form:has(button[value=correct])');
      await correction.locator('summary').click();
      await correction
        .locator('[name=text_es]')
        .fill('La carga de archivos tarda más de lo habitual. Puede abrir y compartir archivos existentes.');
      await correction
        .locator('[name=text_en]')
        .fill('Uploads are slower than usual. You can still open and share existing files.');
      await correction
        .locator('[name=text_fr]')
        .fill('Le transfert prend plus de temps que prévu. Vous pouvez ouvrir et partager les fichiers existants.');
      for(const checkbox of await correction.locator('input[name^=confirm_]').all()) await checkbox.check();
      await submit('/manage', 'correct');
      for (const tab of ['design', 'team', 'term']) {
        await page.click('a[href*="tab=' + tab + '"]');
        await page.waitForURL((u) => u.searchParams.get('tab') === tab);
        await page.waitForLoadState('load');
        await capture(tab);
        await accessibility();
        if (tab === 'design') {
          const design=page.url();
          await page.click('a[href^="/languages?id="]');
          for (const language of ['en', 'fr', 'es']) await page.check('[name=show_' + language + ']');
          assert.equal(await page.locator('[data-service-language]:visible').count(), 5);
          await page.uncheck('[name=show_fr]');
          assert.ok(await page.locator('[data-service-language=fr]').isHidden());
          await page.check('[name=show_fr]');
          assert.equal(await page.locator('select[name=primary] option').count(), 5);
          for (const language of ['en', 'fr', 'es']) await page.check('[name=share_' + language + ']');
          // Exercise implicit submission independently of the explicit language refresh control.
          await Promise.all([
            page.waitForNavigation(),
            page.locator('#language-editor input[lang="en"]').first().press('Enter'),
          ]);
          await submitted();
          for (const language of ['en','tr','de','fr','es']) await page.check('[name=review_' + language + ']');
          await submit('/languages','apply');
          await page.goto(design);
        }
        await layout();
        await accessibility();
      }
      for(const locale of ['en','tr']){
        for(const route of ['/languages','/brand']){
          await page.goto(origins.management+route+'?id='+activePage+'&lang='+locale);
          await layout();await accessibility();await enlarged();
        }
      }
      await capture('themes');
      const brandForm = page.url();
      assert.equal(await page.locator('[name=design]').count(), 4);
      assert.equal(await page.locator('[name=design]:checked').getAttribute('value'), 'layers');
      for (const design of ['comic', 'desktop', 'xray', 'layers']) {
        if (design === 'comic') await page.locator('[name=design]:checked').press('ArrowRight');
        else await page.locator('.design-choice:has([value=' + design + '])').click();
        assert.equal(await page.locator('[name=design]:checked').getAttribute('value'), design);
        await submit('/brand/upload','preview');
        await accessibility();
        if (design === 'comic') await capture('compare');
        const link = await page.locator('a[href*="locale=tr"][href*="width=320"]').first().getAttribute('href');
        await page.goto(new URL(link + '&frame=1', origins.management).href);
        assert.equal(await page.locator('body').getAttribute('data-design'), design);
        await capture('theme-' + design);
        await layout();
        await accessibility();
        await enlarged();
        await page.goto(brandForm);
      }
      await page.locator('[name=logo]').setInputFiles({
        name:'example.png',mimeType:'image/png',
        buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64')
      });
      await page.fill('[name=alt]','Example emblem');
      await page.locator('[name^=group_]').first().fill('Cloud');
      await submit('/brand/upload','preview');
      await accessibility();
      const view=page.url();
      await page.emulateMedia({reducedMotion:'reduce'});
      for(const width of [320,1360]){
        await page.goto(view);
        await page.locator('a[href*="width='+width+'"]').first().click();
        const frame=page.frameLocator('iframe');
        await frame.locator('main').waitFor();
        await layout();
        const viewport = await frame.locator('html').evaluate(
          (e: { ownerDocument: { defaultView: { innerWidth: number } } }) => e.ownerDocument.defaultView.innerWidth
        );
        assert.equal(viewport, width);
        if (width === 320) await capture('preview-mobile');
        assert.equal(await frame.locator('img').first().evaluate(async (image:{decode():Promise<void>;naturalWidth:number})=>{await image.decode();return image.naturalWidth>0;}),true);
        assert.equal(await frame.locator('html').evaluate((e:{scrollWidth:number;clientWidth:number})=>e.scrollWidth<=e.clientWidth+1),true);
      }
      await page.locator('.preview-window nav a.button').click();
      await page.frameLocator('iframe').locator('main').waitFor();
      assert.equal(await page.locator('iframe').getAttribute('width'), '320');
      await page.locator('.preview-window nav a:not(.button)').click();
      assert.equal(page.url(),view);
      await page.check('[name=confirm]');
      await submit('/brand','apply');
      for (const locale of ['en','tr']) {
        for (const route of ['/templates','/updates']) {
          await page.goto(origins.management+route+'?id='+activePage+'&lang='+locale);
          await layout();
          await accessibility();
          await enlarged();
          if (route === '/templates') {
            await page.fill('#template-editor [name=name]', 'Example ' + locale);
            for (const field of await page.locator('#template-editor textarea').all()) await field.fill('Example message');
            await page.check('#template-editor [name=review]');
            await Promise.all([page.waitForNavigation(), page.press('#template-editor [name=name]', 'Enter')]);
            await submitted();
            assert.equal(new URL(page.url()).searchParams.get('receipt'), '1');
            assert.equal(await page.locator('html').getAttribute('lang'), locale);
          }
        }
        await page.click('#new-maintenance');
        await page.locator('#draft input[name=zone]').fill('Europe/Istanbul');
        await layout();
        await accessibility();
        await enlarged();
      }
      await checkAutosave(page, origins.management+'/updates?id='+activePage+'&lang=en&new=incident');
      await page.goto(origins.management+'/updates?id='+activePage+'&lang=tr&new=incident');
      for (const checkbox of await page.locator('#draft [name=keys]').all()) await checkbox.check();
      await page.fill('#draft [name=next]', new Date(store.now+3600000).toISOString().slice(0,16));
      for (const l of ['tr','en','de','fr','es']) await page.fill('#draft textarea[name='+l+']','Example '+l);
      await submit('/updates','save');
      await accessibility();
      await enlarged();
      const review = page.locator('form:has(button[value=submit])');
      assert.equal(await review.locator('[name^=review_]').count(),5);
      for (const checkbox of await review.locator('input[type=checkbox]').all()) await checkbox.check();
      await submit('/updates','submit');
      await accessibility();
      await submit('/logout');
      load(store,[bucket(registration,slot,19,1)]);
      assert.equal(evaluateOne(store),'observed');
      assert.ok(publishOne(store, dir));
      fixtureTime=undefined;
      const plain=await page.context().newPage();
      const client=await page.context().newCDPSession(plain);
      await client.send('Emulation.setScriptExecutionDisabled',{value:true});
      for(const width of [320,1360]){
        await plain.setViewportSize({width,height:900});
        for(const code of ['en','tr','de','fr','es']){
          await plain.goto('https://status.example.com/?lang='+code);
          assert.equal(await plain.locator('img[alt="Example emblem"]').count(),1);
          await plain.locator('header a[href^="/history"]').click({timeout:3000});
          await plain.waitForURL(u=>u.pathname==='/history',{timeout:3000});
          assert.deepEqual(bad,[]);
          assert.equal(await plain.locator('html').getAttribute('lang'),code);
          assert.equal(await plain.locator('img[alt="Example emblem"]').count(),1);
        }
      }
      await plain.close();
      assert.deepEqual(bad,[]);
      await page.goto('https://status.example.com/?lang=es');
      await layout();
      await capture('public');
      assert.match(await page.innerText('article'), /La carga de archivos/u);
      await accessibility();
      for (const [locale, label] of Object.entries({
        de: 'Datei-Uploads dauern länger als üblich. Bestehende Dateien können geöffnet und geteilt werden.',
        en: 'Uploads are slower than usual. You can still open and share existing files.',
        fr: 'Le transfert prend plus de temps que prévu. Vous pouvez ouvrir et partager les fichiers existants.',
        tr: 'Dosya yükleme',
      })) {
        await page.click('a[lang=' + locale + ']');
        assert.equal(await page.getAttribute('html', 'lang'), locale);
        if (locale === 'tr') await capture('status');
        assert.ok((await page.innerText('article')).includes(label));
        await accessibility();
        await layout();
      }
    }
  }
  for (const width of [320, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    for (const code of ['en', 'tr', 'de', 'fr', 'es']) {
      await page.goto('https://status.example.com/?lang=' + code);
      assert.equal(await page.locator('#measurements').count(),1);
      await page.locator('header a[href^="/history"]').click();
      await page.locator('main form').waitFor({state:'visible'});
      await layout();
      await accessibility();
      if(code==='tr'||code==='en'){
        if(width===320)await enlarged();
        await capture('history-'+code);
        const link=page.locator('article a[href*="report="]').first();
        await link.focus();
        await page.keyboard.press('Enter');
        await page.waitForURL(u=>u.searchParams.has('report'));
        await layout();
        await accessibility();
        await page.goto('https://status.example.com/?lang='+code);
      }
      const subscribeLink = page.locator('a[href^="' + subscriberOrigin + '"]');
      await subscribeLink.focus();
      await page.keyboard.press('Enter');
      await page.waitForURL(subscriberOrigin + '/**');
      assert.equal(await page.getAttribute('html', 'lang'), code);
      if (width === 320 && code === 'de') {
        await page.evaluate("document.documentElement.style.fontSize = '200%'");
        await layout();
      }
      await page.check('[name=mode][value=selected]');
      await page.check('[name=incident]');
      await page.locator('[name=key]').first().check();
      await layout();
      await accessibility();
    }
  }
  const visitorClient = await page.context().newCDPSession(page);
  await visitorClient.send('Emulation.setScriptExecutionDisabled', { value: true });
  await page.fill('[name=email]', 'follower@example.invalid');
  await submit('/p/');
  let proofUrl = '';
  assert.equal(
    await runDelivery(store, journal, async (mail) => {
      proofUrl = mail.text.split('\n').find((x) => x.startsWith(subscriberOrigin + '/confirm'))!;
      return { result: 'accepted', at: store.now, message: randomToken() };
    }),
    'submitted'
  );
  const visitMailLink = async (link: string) => {
    await page.goto(link);
    const clean = destination;
    destination = '';
    assert.ok(clean && !clean.includes('proof'));
    await page.goto(clean);
    await layout();
  };
  await visitMailLink(proofUrl);
  await submit('/confirm');
  assert.equal(new URL(page.url()).pathname, '/preferences');
  await visitorClient.send('Emulation.setScriptExecutionDisabled', { value: false });
  await accessibility();
  await visitMailLink(
    new URL((await page.locator('a[href^="/unsubscribe"]').getAttribute('href'))!, subscriberOrigin).href
  );
  await accessibility();
  await submit('/unsubscribe');
  assert.equal(store.db.all('SELECT * FROM destination').length, 0);
  await visitorClient.detach();
  await page.goto('https://status.example.com/?lang=tr');
  // Exercise concurrent reports and expanded disclosures without adding data to a real site.
  const reports: [number, string, Kind, string][] = [
    [0, 'Web', 'notice', 'Yeni yardım merkezi kullanıma açıldı.'],
    [
      1,
      'Dosya paylaşımı',
      'incident',
      'Bazı dosyaların önizlemesi gecikiyor. Dosyalarınızı indirmeye devam edebilirsiniz.',
    ],
    [1, 'Dosya paylaşımı', 'incident', 'Önizleme isteklerinde gecikme bildirildi.'],
    [2, 'API', 'maintenance', 'Arama dizinini yeniliyoruz. Sonuçlar geç güncellenebilir.'],
    [5, 'Web', 'resolved', 'Giriş ekranındaki gecikme giderildi.'],
    [6, 'Web', 'incident', 'Bazı kullanıcılar oturum açarken bekliyor.'],
    [13, 'Dosya paylaşımı', 'resolved', 'Bağlantıyla paylaşım tekrar kullanılabilir.'],
    [14, 'Dosya paylaşımı', 'maintenance', 'Paylaşım altyapısı güncelleniyor.'],
  ];
  await page.setContent(
    renderSnapshot(
      {
        title: 'Örnek Platform',
        host: 'status.example.com',
        color: 'forest',
        languages: ['tr'],
        primary: 'tr',
        version: 1,
        expires: Date.UTC(2027, 0, 1),
        services: ['Web', 'API', 'Dosya paylaşımı', 'Mobil uygulama'],
        items: reports.map(([days, service, kind, tr], index) => {
          const at = Date.UTC(2026, 11, 21 - days, 11, 30);
          return { id: reports.length - index, service, kind, at, edited: at, translations: { tr } };
        }),
      },
      'tr'
    )
  );
  await page.click('.additional summary');
  await page.click('.calendar summary');
  assert.match(await page.innerText('.summary'), /Dosya paylaşımı/u);
  assert.equal(await page.locator('.days').count(), 3);
  assert.match(await page.innerText('.additional a'), /API/u);
  const links = page.locator('.calendar').first().locator('a');
  assert.notEqual(await links.nth(0).innerText(), await links.nth(1).innerText());
  await layout();
  await accessibility();
  await capture('history');
  await links.nth(1).click();
  assert.equal(new URL(page.url()).hash, '#n-6');
  assert.match(await page.innerText('article:target'), /Önizleme isteklerinde/u);
  for (const width of [320, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    for (const path of [
      origins.site + '/contact.html',
      origins.management + '/signup',
      origins.admin + '/signin',
      'https://status.example.com/',
    ]) {
      const res=await page.goto(path);
      assert.equal(res?.status(),200,path);
      await layout();
      await accessibility();
      await page.keyboard.press('Tab');
      assert.ok(await page.evaluate('document.activeElement.matches(\'a[href="#main"]\')'));
    }
  }
  assert.deepEqual(bad, []);
  assert.ok(scans >= 169, 'Accessibility scan regression');
  console.log(scans + ' accessibility scans passed.');
  console.log('Native contact, email + authenticator, locale, guide, inbox and sign-out passed.');
} finally {
  try {
    await browser?.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
    journal.db.close();
    monitor.close();
    store.db.close();
  }
}
