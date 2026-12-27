import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { serve } from '@hono/node-server';
import { CommercialAccounts } from '../src/services/commercial.ts';
import { createConfig } from '../src/config.ts';
import { DAY_MS, formatUtc, MINUTE_MS, parseUtc } from '../src/domain/time.ts';
import { syntheticLearnStack } from '../src/integrations/learnstack.ts';
import { syntheticRelavium } from '../src/integrations/relavium.ts';
import { randomToken, totpCode } from '../src/lib/crypto.ts';
import { createRuntime } from '../src/runtime.ts';
import { PublishedBindings } from '../src/services/bindings.ts';
import { BulletinPublisher, BulletinReader } from '../src/services/bulletin.ts';
import { addConsentRoutes } from '../src/web/consent.ts';
import { createIngestApp } from '../src/web/ingest.ts';
import { createPublicApp } from '../src/web/public.ts';
import { createStaffApp } from '../src/web/staff.ts';
import { checkJourneyUi } from './check-journey-ui.ts';
import { browserPath, waitForBrowser } from './ui-browser.ts';

const preview = process.argv.includes('--serve');
const exportReader = process.argv[2] === '--export-reader';
if (exportReader && process.argv.length !== 3) throw new Error('Reader export does not accept an output path.');
const binary = preview || exportReader ? undefined : browserPath();
const dir = mkdtempSync(path.join(tmpdir(), 'uptimefinch-ui-'));
process.once('exit', () => rmSync(dir, { recursive: true, force: true }));
const snapshots = process.env.UPTIMEFINCH_UI_SCREENSHOTS;
if (snapshots) mkdirSync(snapshots, { recursive: true });
let handler: (request: Request) => Response | Promise<Response> = (_request: Request) => new Response(null, { status: 503 });
const server = serve({ fetch: (request) => handler(request), hostname: '127.0.0.1', port: 0 });
if (!server.listening) await new Promise<void>((resolve) => server.once('listening', resolve));
const address = server.address();
assert.ok(address && typeof address === 'object');
const staffOrigin = `http://localhost:${address.port}`;
const previewAt = parseUtc('2026-12-19T14:10:00Z');
let now = previewAt - 91 * DAY_MS;
const cfg = createConfig({ dataDir: path.join(dir, 'data'), port: address.port, staffOrigin, clock: () => now, secret: randomToken() });
const runtime = createRuntime(cfg);
const relavium = syntheticRelavium(runtime.registry, runtime.intake, now + MINUTE_MS, address.port).scope;
now = previewAt - 3 * MINUTE_MS;
const learnstack = syntheticLearnStack(runtime.registry, runtime.intake, now + MINUTE_MS, address.port).scope;
now = previewAt;
const measuredAt = now - MINUTE_MS;
const fixture = runtime.stores.environment(relavium.envId);
for (const component of fixture.all<{ id: string; key: string }>("SELECT id,key FROM components WHERE kind='measured'")) {
  const state = component.key === 'family-a' ? 'down' : 'operational';
  fixture.run(`INSERT INTO component_display (component_id,state,last_at,inherited_failure,watermark,clean_streak,presentation_json)
    VALUES (?,?,?,0,?,?,?)`, [component.id, state, measuredAt, measuredAt, state === 'down' ? 0 : 3,
    component.key === 'gateway' ? JSON.stringify({ recoveryChecks: 0,
      regions: { a: { state: 'operational', observedAt: measuredAt }, b: { state: 'operational', observedAt: measuredAt } } }) : null]);
  fixture.run(`INSERT INTO minute_history (slot,component_id,edition,state,detail_json) VALUES (?,?,'revised',?,'{}')`,
    [measuredAt, component.id, state]);
  // Seed only synthetic rollups, keeping a gap and a partially observed day in the preview.
  for (let age = 1; age < 90; age += 1) {
    if (age === 66 || age === 22) continue;
    const down = component.key === 'family-a' && [76, 48, 17].includes(age) ? 18 : 0;
    const degraded = component.key === 'family-a' && [62, 32, 9].includes(age) ? 36 : 0;
    const unknown = age === 25 ? 480 : 0;
    fixture.run(`INSERT INTO day_rollups (component_id,day,down,degraded,operational,unknown,corrected,attempts,completed)
      VALUES (?,?,?,?,?,?,0,0,0)`, [component.id, formatUtc(now - age * DAY_MS).slice(0, 10), down, degraded, 1_440 - down - degraded - unknown, unknown]);
  }
}
const [account, alternate] = await runtime.staff.bootstrap(relavium.orgId, [
  { email: 'preview-owner@example.test', displayName: 'Preview owner' },
  { email: 'preview-alternate@example.test', displayName: 'Preview alternate' },
]);
assert.ok(account && alternate);
new CommercialAccounts(runtime.stores, runtime.audit).sponsor(relavium.orgId, 'relavium', 'synthetic-finance', formatUtc(now + 90 * DAY_MS));
runtime.staff.insertGrant(account.id, 'communications_owner', relavium, 'local-seed', 'local-seed', 'bootstrap', now + 60 * MINUTE_MS);
const challenge = await runtime.staff.beginLogin(account.email, account.password);
const signer = runtime.staff.finishLogin(challenge.challenge, challenge.csrf, totpCode(account.totpSecret, now));
const base = { session: signer.session, envId: relavium.envId, pageId: relavium.pageId };
const incident = { schema: '1.0', action: 'publish', stage: 'investigating', report: 'family-a-fixture', keys: ['family-a'],
  lang: 'en', text: 'Synthetic scenario. Requests to Family A are failing. Family B and the gateway remain available.',
  reason: 'confirmed-impact', notify: false, next: formatUtc(now + 20 * MINUTE_MS) };
runtime.editorial.submit({ ...base, expected: 0, intent: 'preview-family-a', body: incident });
runtime.editorial.submit({ ...base, expected: 1, intent: 'preview-family-a-tr', body: {
  ...incident, action: 'translate', sourceRevision: 1, lang: 'tr',
  text: 'Sentetik senaryo. A Ailesi istekleri başarısız oluyor. B Ailesi ve ağ geçidi çalışıyor.',
} });
const maintenance = { schema: '1.0', action: 'publish', stage: 'scheduled', report: 'image-maintenance-fixture', keys: ['image-jobs'],
  lang: 'en', text: 'Synthetic scenario. Image jobs may take longer during this maintenance window.',
  reason: 'maintenance', notify: false, next: null, begins: formatUtc(now + 90 * MINUTE_MS), ends: formatUtc(now + 120 * MINUTE_MS) };
runtime.editorial.submit({ ...base, expected: 2, intent: 'preview-maintenance', body: maintenance });
runtime.editorial.submit({ ...base, expected: 3, intent: 'preview-maintenance-tr', body: {
  ...maintenance, action: 'translate', sourceRevision: 1, lang: 'tr', text: 'Sentetik senaryo. Bakım sırasında görsel işler daha uzun sürebilir.',
} });
runtime.projector.publish(relavium);
runtime.projector.publish(learnstack);
const app = createPublicApp(cfg, new PublishedBindings(cfg.publicBindingsDir, cfg.clock), runtime.consent);
const staff = createStaffApp(runtime.stores, runtime.staff, runtime.editorial, runtime.controls, runtime.evaluator,
  runtime.numeric, runtime.delivery, runtime.domains, runtime.archives, runtime.retirement);
const intake = createIngestApp(cfg, runtime.intake);
addConsentRoutes(intake, cfg, runtime.consent);
const bulletin = new BulletinReader(path.join(cfg.bulletinDir, 'public'), cfg.clock);
const statusOrigin = `http://relavium-review.localhost:${address.port}`;
const classroomOrigin = `http://learnstack-review.localhost:${address.port}`;
const workspace = `/staff/pages/${relavium.envId}/${relavium.pageId}`;
const custodian = new BulletinPublisher(cfg.bulletinDir, cfg.clock);
try {
  for (const [key, main] of [['relavium', statusOrigin], ['learnstack', classroomOrigin]] as const) {
    custodian.provision(`${key}-bulletin.localhost`, 'preview-publisher', `${key === 'relavium' ? 'Relavium' : 'LearnStack'} independent bulletin`, main);
  }
} finally { custodian.close(); }
if (exportReader) {
  // Export only disposable public artifacts. Never copy the application data root.
  // The packager runs this command in its fresh, private staging directory.
  const fixtureDir = 'fixture';
  mkdirSync(fixtureDir, { mode: 0o700 });
  cpSync(cfg.snapshotDir, path.join(fixtureDir, 'snapshots'), { recursive: true });
  cpSync(cfg.publicBindingsDir, path.join(fixtureDir, 'public-bindings'), { recursive: true });
  cpSync(path.join(cfg.bulletinDir, 'public'), path.join(fixtureDir, 'bulletins'), { recursive: true });
  writeFileSync(path.join(fixtureDir, 'clock'), String(previewAt));
  closeFixture();
  process.exit();
}
handler = (request) => {
  const url = new URL(request.url);
  if (url.origin === staffOrigin) return staff.fetch(request);
  if (url.hostname === cfg.serviceHost) return intake.fetch(request);
  const fallback = url.pathname === '/' ? bulletin.read(url.hostname) : undefined;
  return fallback ?? app.fetch(request);
};
if (preview) {
  process.stdout.write(`Synthetic snapshot preview: ${statusOrigin}/?lang=tr\nUnmeasured state: ${classroomOrigin}/?lang=tr\nStaff sign-in: ${staffOrigin}/staff/login\nSynthetic email inbox: ${cfg.mailDir}\n`);
  process.once('SIGINT', closeFixture);
  process.once('SIGTERM', closeFixture);
  await new Promise<void>((resolve) => server.once('close', resolve));
  process.exitCode = 0;
}
function closeFixture() {
  server.close();
  runtime.delivery.close();
  runtime.stores.close();
}
if (preview) process.exit();
const profile = path.join(dir, 'browser');
const processHandle = spawn(binary!, [
  '--headless=new', '--no-first-run', '--disable-background-networking', '--disable-extensions', '--disable-sync',
  '--disable-component-update', '--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE relavium-review.localhost, EXCLUDE learnstack-review.localhost, EXCLUDE status-service.localhost',
  '--remote-debugging-address=127.0.0.1', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank',
], { stdio: 'ignore' });
let socket: WebSocket | undefined;
try {
  socket = new WebSocket(await waitForBrowser(processHandle, profile));
  const connected = socket;
  await new Promise<void>((resolve, reject) => {
    const deadline = setTimeout(() => reject(new Error('local browser connection deadline')), 5_000);
    connected.addEventListener('open', () => { clearTimeout(deadline); resolve(); }, { once: true });
    connected.addEventListener('error', () => { clearTimeout(deadline); reject(new Error('local browser session failed')); }, { once: true });
  });
  class PageNavigating extends Error {}
  let sequence = 0;
  let scriptErrors = 0;
  const responses = new Map<number, (result: unknown, error?: unknown) => void>();
  connected.addEventListener('message', (event) => {
    const message = JSON.parse(String(event.data)) as {
      id?: number;
      result?: unknown;
      error?: unknown;
      method?: string;
      params?: { type?: string };
    };
    if (
      message.method === 'Runtime.exceptionThrown' ||
      (message.method === 'Runtime.consoleAPICalled' && message.params?.type === 'error')
    )
      scriptErrors++;
    if (message.id === undefined) return;
    responses.get(message.id)?.(message.result, message.error);
    responses.delete(message.id);
  });
  const call = <T>(method: string, params: object = {}) => new Promise<T>((resolve, reject) => {
    const id = ++sequence;
    const timer = setTimeout(() => { responses.delete(id); reject(new Error(`Browser deadline: ${method}`)); }, 5_000);
    responses.set(id, (result, error) => {
      clearTimeout(timer);
      if (method === 'Runtime.evaluate' && error && typeof error === 'object' && 'message' in error &&
          /execution context was destroyed|cannot find context|inspected target navigated/iu.test(String(error.message))) {
        reject(new PageNavigating('Page changed during evaluation'));
      } else if (error) reject(new Error(`Browser command failed: ${method}`));
      else resolve(result as T);
    });
    connected.send(JSON.stringify({ id, method, params }));
  });
  await call('Page.enable');
  await call('Runtime.enable');
  await call('Network.enable');
  await call('Network.setCookie', { name: 'uptimefinch-local', value: signer.token, url: staffOrigin, httpOnly: true, sameSite: 'Strict' });
  const views = [
    { key: 'status-tr', url: `${statusOrigin}/?lang=tr`, heading: 'Relavium hizmet durumu', lang: 'tr', marker: 'Kısmi aksaklık' },
    { key: 'status-en', url: `${statusOrigin}/?lang=en`, heading: 'Relavium service status', lang: 'en', marker: 'Partial disruption' },
    { key: 'unknown', url: `${classroomOrigin}/?lang=tr`, heading: 'LearnStack hizmet durumu', lang: 'tr', marker: 'Güncel durum bilinmiyor' },
    { key: 'service', url: `${statusOrigin}/components/gateway?lang=tr&zone=Europe%2FIstanbul`, heading: 'Yönetilen ağ geçidi hazırlığı', lang: 'tr', marker: 'Bu hizmeti takip et' },
    { key: 'history', url: `${statusOrigin}/history?lang=tr`, heading: 'Geçmiş', lang: 'tr', marker: 'Olay ve bakım geçmişi' },
    { key: 'subscribe', url: `${statusOrigin}/subscribe?lang=tr&component=family-a`, heading: 'E-posta güncellemeleri', lang: 'tr', marker: 'Sentetik e-posta adresi' },
    { key: 'setup-en', url: `${staffOrigin}${workspace}/setup`, heading: 'Integration setup', lang: 'en', marker: 'Integration manifest' },
    { key: 'setup-tr', url: `${staffOrigin}${workspace}/setup?lang=tr`, heading: 'Entegrasyon kurulumu', lang: 'tr', marker: 'Entegrasyon manifesti' },
    { key: 'appearance-en', url: `${staffOrigin}${workspace}/presentation`, heading: 'Page appearance', lang: 'en', marker: 'Brand' },
    { key: 'appearance-tr', url: `${staffOrigin}${workspace}/presentation?lang=tr`, heading: 'Sayfa görünümü', lang: 'tr', marker: 'Marka' },
    { key: 'transfer', url: `${staffOrigin}${workspace}/transfer`, heading: 'Public data transfer', lang: 'en', marker: 'Export visible content' },
    { key: 'transfer-tr', url: `${staffOrigin}${workspace}/transfer?lang=tr`, heading: 'Herkese açık veri aktarımı', lang: 'tr', marker: 'Yayımlanmış içeriği dışa aktar' },
    { key: 'plan-tr', url: `${staffOrigin}/staff/organizations/${relavium.orgId}/plan?lang=tr&compare=launch`, heading: 'Paket ve kullanım', lang: 'tr', marker: 'Limitleri karşılaştır' },
    { key: 'staff-login', url: `${staffOrigin}/staff/login`, heading: 'Staff sign-in', lang: 'en', marker: 'Continue to verification' },
    { key: 'staff-workspace', url: `${staffOrigin}${workspace}`, heading: 'Relavium service status', lang: 'en', marker: 'Prepare an update' },
  ];
  assert.equal(new Set(views.map((view) => view.key)).size, 15);
  for (const width of [320, 1280]) {
    await call('Emulation.setDeviceMetricsOverride', { width, height: width === 320 ? 980 : 1060, deviceScaleFactor: 1, mobile: width === 320 });
    for (const view of views) {
      const navigation = await call<{ errorText?: string }>('Page.navigate', { url: view.url });
      assert.equal(navigation.errorText, undefined, view.url);
      let state: { heading: string; lang: string; width: number; scroll: number; scripts: number; selected: string[] } | undefined;
      for (let attempt = 0; attempt < 30; attempt += 1) {
        const { result } = await call<{ result: { value: typeof state } }>('Runtime.evaluate', {
          awaitPromise: true,
          expression: 'document.readyState==="complete" && document.fonts.ready.then(()=>({heading:document.querySelector("h1")?.textContent,lang:document.documentElement.lang,width:innerWidth,scroll:document.documentElement.scrollWidth,scripts:document.scripts.length,selected:[...document.querySelectorAll("[name=keys]:checked")].map(input=>input.value)}))',
          returnByValue: true,
        });
        if (result.value?.heading === view.heading && result.value.lang === view.lang) { state = result.value; break; }
        await wait(75);
      }
      assert.ok(state, view.url);
      assert.equal(state.width, width, view.url);
      assert.ok(state.scroll <= state.width, view.url);
      assert.equal(state.scripts, 0, view.url);
      if (view.url.startsWith(staffOrigin)) {
        const { result } = await call<{ result: { value: boolean } }>('Runtime.evaluate', {
          expression: `(async () => {
            const logo = document.querySelector('.signature img');
            await logo.decode();
            await document.fonts.ready;
            return logo.naturalWidth > 0 && logo.currentSrc.endsWith(innerWidth < 624 ? '/symbol.svg' : '/logo.svg')
              && document.documentElement.scrollWidth <= innerWidth
              && getComputedStyle(document.body).fontFamily.includes('DM Sans')
              && [...document.fonts].some(f => f.family.includes('DM Sans') && f.status === 'loaded');
          })()`,
          returnByValue: true, awaitPromise: true,
        });
        assert.equal(result.value, true, view.url);
      }
      const { nodes } = await call<{ nodes: { role?: { value?: string }; name?: { value?: string } }[] }>('Accessibility.getFullAXTree');
      assert.ok(nodes.some((node) => node.role?.value === 'main'), view.url);
      assert.ok(nodes.some((node) => node.role?.value === 'heading' && node.name?.value === view.heading), view.url);
      assert.ok(nodes.some((node) => node.name?.value === view.marker), view.marker);
      if (view.key === 'subscribe') assert.deepEqual(state.selected, ['family-a']);
      if (view.key === 'status-tr' || view.key === 'unknown') {
        const { result } = await call<{ result: { value: number } }>('Runtime.evaluate', {
          expression: 'Array.from(document.querySelectorAll(".service-history[href*=\'family-a\'] .day-strip > span")).filter(cell => getComputedStyle(cell).display !== "none").length',
          returnByValue: true,
        });
        assert.equal(result.value, view.key === 'unknown' ? 0 : width === 320 ? 30 : 90, view.url);
      }
      if (snapshots) {
        const { data } = await call<{ data: string }>('Page.captureScreenshot', { format: 'png' });
        writeFileSync(path.join(snapshots, `${view.key}-${width}.png`), Buffer.from(data, 'base64'));
      }
      await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
      await call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
      const focus = await call<{ result: { value: string } }>('Runtime.evaluate',
        { expression: 'document.activeElement?.getAttribute("href")', returnByValue: true });
      assert.equal(focus.result.value, '#main', view.url);
      await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
      await call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
      const activated = await call<{ result: { value: string } }>('Runtime.evaluate',
        { expression: 'document.activeElement?.id', returnByValue: true });
      assert.equal(activated.result.value, 'main', view.url);
      process.stdout.write(`${view.key}: ${width} CSS px, no horizontal overflow, usable keyboard skip link and accessible names.\n`);
    }
  }
  const evaluate = async (expression: string) => (await call<{ result: { value: unknown } }>('Runtime.evaluate', { expression, returnByValue: true })).result.value;
  async function expectBrowserState(expression: string, expected: unknown) {
    for (let attempt = 0; attempt < 35; attempt += 1) {
      // Retry only the read while a navigation replaces the previous document.
      try {
        if (await evaluate(expression) === expected) return;
      } catch (error) {
        if (!(error instanceof PageNavigating)) throw error;
      }
      await wait(75);
    }
    assert.equal(await evaluate(expression), expected, expression);
  }
  async function expectHeading(heading: string) {
    await expectBrowserState('document.querySelector("h1")?.textContent', heading);
    await expectBrowserState('document.readyState', 'complete');
    await expectBrowserState('!!document.querySelector(\'link[href="/reference.css"]\')?.sheet', true);
    assert.equal(await evaluate('document.querySelectorAll("style,[style]").length'), 0);
  }
  async function keyStroke(key: string, code: string, windowsVirtualKeyCode: number, text?: string) {
    await call('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode, text });
    await call('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode });
  }
  await call('Page.navigate', { url: `${statusOrigin}/history?lang=tr` });
  await expectHeading('Geçmiş');
  await evaluate('document.querySelector(".segment a[href*=measurements]").focus()');
  await keyStroke('Enter', 'Enter', 13, '\r');
  await expectBrowserState('document.querySelector(".segment [aria-current=page]")?.textContent', 'Ölçümler');
  assert.equal(await evaluate('document.querySelector("#timeline") === null'), true);
  const selectedService = 'family-a';
  await evaluate(`document.querySelector("#history-service").value = ${JSON.stringify(selectedService)}`);
  assert.equal(await evaluate('document.querySelector("#history-service").value'), selectedService);
  await evaluate('document.querySelector(".filters button").focus()');
  await keyStroke('Enter', 'Enter', 13, '\r');
  await expectBrowserState('new URLSearchParams(location.search).get("component")', selectedService);
  assert.equal(await evaluate('document.querySelector(".segment [aria-current=page]")?.textContent'), 'Ölçümler');
  assert.equal(await evaluate('document.querySelector("#history-service").value'), selectedService);
  if (snapshots) {
    const { data } = await call<{ data: string }>('Page.captureScreenshot', { format: 'png' });
    writeFileSync(path.join(snapshots, 'history-filtered-1280.png'), Buffer.from(data, 'base64'));
  }
  process.stdout.write('History view navigation and service filter submission preserve scope through keyboard activation.\n');
  await call('Page.navigate', { url: `${staffOrigin}${workspace}` });
  await expectHeading('Relavium service status');
  assert.equal(await evaluate('document.querySelector(".form-extras").open'), false);
  await evaluate('document.querySelector(".form-extras summary").focus()');
  await keyStroke('Enter', 'Enter', 13, '\r');
  assert.equal(await evaluate('document.querySelector(".form-extras").open'), true);
  assert.equal(await evaluate('document.querySelector("#begins").getClientRects().length > 0'), true);
  await evaluate(`document.querySelector("#report").value = "local-preview-draft";
    document.querySelector('[name="keys"][value="image-jobs"]').checked = true;
    document.querySelector("#stage").value = "scheduled";
    document.querySelector("#reason").value = "maintenance";
    document.querySelector("#text").value = "Synthetic maintenance draft.";
    document.querySelector("#begins").value = ${JSON.stringify(maintenance.begins)};
    document.querySelector("#ends").value = ${JSON.stringify(maintenance.ends)};
    document.querySelector(".workspace-form button").focus();`);
  await keyStroke('Enter', 'Enter', 13, '\r');
  await expectHeading('Review this update');
  assert.match(String(await evaluate('document.querySelector(".notice").textContent')), /Synthetic maintenance draft/u);
  if (snapshots) {
    const { data } = await call<{ data: string }>('Page.captureScreenshot', { format: 'png' });
    writeFileSync(path.join(snapshots, 'staff-preview-1280.png'), Buffer.from(data, 'base64'));
  }
  await evaluate('document.querySelector("[value=commit]").focus()');
  await keyStroke('Enter', 'Enter', 13, '\r');
  await expectBrowserState('document.querySelector(".receipt strong")?.textContent', 'Private draft saved');
  await evaluate('document.querySelector("a[href*=local-preview-draft]").focus()');
  await keyStroke('Enter', 'Enter', 13, '\r');
  await expectBrowserState('new URLSearchParams(location.search).get("draft")', '1');
  assert.equal(await evaluate('document.querySelector(".form-extras").open'), true);
  assert.equal(await evaluate('document.querySelector("#begins").value'), maintenance.begins);
  assert.equal(await evaluate('document.querySelector("#ends").value'), maintenance.ends);
  process.stdout.write('Staff maintenance fields, preview, save confirmation and draft reload worked through browser forms.\n');
  await call('Page.navigate', { url: `${statusOrigin}/components/family-a?lang=tr` });
  await expectHeading('A Ailesi');
  await evaluate('document.querySelector("a.button[href*=\\"/subscribe\\"]").focus()');
  await keyStroke('Enter', 'Enter', 13, '\r');
  await expectHeading('E-posta güncellemeleri');
  assert.equal(await evaluate('document.querySelector("[name=keys]:checked")?.value'), 'family-a');
  await evaluate('document.querySelector("#destination").focus()');
  await call('Input.insertText', { text: 'ui-review@example.test' });
  await evaluate('document.querySelector("[name=incidents]").focus()');
  await keyStroke(' ', 'Space', 32, ' ');
  assert.equal(await evaluate('document.querySelector("[name=incidents]").checked'), true, 'The update checkbox can be selected with the keyboard');
  assert.equal(await evaluate('document.querySelector("main form").checkValidity()'), true, 'The local signup form is valid before submission');
  await evaluate('document.querySelector("form button").focus()');
  await keyStroke('Enter', 'Enter', 13, '\r');
  await expectHeading('Doğrulama bağlantısını kontrol edin');
  const verificationFile = readdirSync(cfg.mailDir).find((name) => name.endsWith('.json'));
  assert.ok(verificationFile);
  const mail = JSON.parse(readFileSync(path.join(cfg.mailDir, verificationFile), 'utf8')) as { verificationUrl: string; to: string };
  assert.equal(mail.to, 'ui-review@example.test');
  assert.equal(new URL(mail.verificationUrl).hostname, cfg.serviceHost);
  await call('Page.navigate', { url: mail.verificationUrl });
  await expectHeading('E-posta güncellemelerini onayla');
  assert.match(String(await evaluate('document.querySelector("main").innerText')), /A Ailesi/u);
  assert.doesNotMatch(String(await evaluate('document.querySelector("main").innerText')), /B Ailesi/u);
  await evaluate('document.querySelector("form button").focus()');
  await keyStroke('Enter', 'Enter', 13, '\r');
  await expectHeading('Abonelik doğrulandı');
  process.stdout.write('Service-specific signup and local verification completed using keyboard activation.\n');
  await call('Network.deleteCookies', { name: 'uptimefinch-local', url: staffOrigin });
  await call('Page.navigate', { url: `${staffOrigin}/staff/login` });
  await expectHeading('Staff sign-in');
  await evaluate('document.querySelector("#email").focus()');
  await call('Input.insertText', { text: alternate.email });
  await evaluate('document.querySelector("#password").focus()');
  await call('Input.insertText', { text: 'incorrect-fixture-password' });
  await keyStroke('Enter', 'Enter', 13, '\r');
  await expectBrowserState('document.querySelector("#auth-error")?.textContent', 'Check your staff email and password.');
  // Chromium can expose the alert text before applying native autofocus.
  await expectBrowserState('document.activeElement?.id', 'auth-error');
  assert.equal(await evaluate('document.querySelector("#password").getAttribute("aria-describedby")'), 'auth-error');
  assert.equal(await evaluate('document.querySelector("#password").getAttribute("aria-invalid")'), 'true');
  assert.equal(await evaluate('document.querySelector("#email").value'), alternate.email);
  assert.equal(await evaluate('document.querySelector("#password").value'), '');
  await evaluate('document.querySelector("#password").focus()');
  await call('Input.insertText', { text: alternate.password });
  await keyStroke('Enter', 'Enter', 13, '\r');
  await expectHeading('Verify your sign-in');
  await evaluate('document.querySelector("#code").focus()');
  await call('Input.insertText', { text: totpCode(alternate.totpSecret, now) });
  await keyStroke('Enter', 'Enter', 13, '\r');
  await expectHeading('Status pages');
  process.stdout.write('Independent staff sign-in completed with real form submissions and synthetic MFA.\n');
  await checkJourneyUi(dir, staffOrigin, now, { call, evaluate, expectBrowserState, enter: () => keyStroke('Enter', 'Enter', 13, '\r'), route: (fetch) => { handler = fetch; } });
  assert.equal(scriptErrors, 0, 'Uncaught exception or console error during browser checks');
} finally {
  socket?.close();
  if (processHandle.exitCode === null && processHandle.signalCode === null && processHandle.pid) {
    await new Promise<void>((resolve) => {
      const force = setTimeout(() => processHandle.kill('SIGKILL'), 2_000);
      const deadline = setTimeout(resolve, 4_000);
      processHandle.once('close', () => { clearTimeout(force); clearTimeout(deadline); resolve(); });
      processHandle.kill();
    });
  }
  closeFixture();
}
