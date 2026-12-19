import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { serve } from '@hono/node-server';
import { createConfig } from '../src/config.ts';
import { randomToken } from '../src/lib/crypto.ts';
import { createRuntime } from '../src/runtime.ts';
import { PublishedBindings } from '../src/services/bindings.ts';
import { createPublicApp } from '../src/web/public.ts';

const binary = process.env.STATUSTIDE_BROWSER;
if (!binary) throw new Error('Set STATUSTIDE_BROWSER to a local Chromium-family binary.');
const dir = mkdtempSync(path.join(tmpdir(), 'statustide-ui-'));
const cfg = createConfig({ dataDir: path.join(dir, 'data'), secret: randomToken() });
const runtime = createRuntime(cfg);
const scope = runtime.registry.seedPage({
  orgId: 'accessibility', productId: 'review', envId: 'review-ui', productName: 'Review',
  environmentName: 'Synthetic UI', key: 'status', hostname: 'review.localhost',
  fallbackUrl: 'http://review-bulletin.localhost/', titles: { en: 'Review status', tr: 'İnceleme durumu' },
  items: [{ key: 'entry', labels: { en: 'Service entry', tr: 'Hizmet girişi' }, kind: 'measured' }],
});
runtime.projector.publish(scope);
const app = createPublicApp(cfg, new PublishedBindings(cfg.publicBindingsDir, cfg.clock), runtime.consent);
const server = serve({ fetch: app.fetch, hostname: '127.0.0.1', port: 0 });
const profile = path.join(dir, 'browser');
const processHandle = spawn(binary, [
  '--headless=new', '--no-first-run', '--disable-background-networking', '--disable-extensions', '--disable-sync',
  '--disable-component-update', '--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE review.localhost',
  '--remote-debugging-address=127.0.0.1', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank',
], { stdio: 'ignore' });
let socket: WebSocket | undefined;
try {
  let port: string | undefined;
  let startError: Error | undefined;
  processHandle.once('error', (error) => { startError = error; });
  for (let attempt = 0; attempt < 60; attempt += 1) {
    if (startError) throw startError;
    try { port = readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]; }
    catch { await wait(100); }
    if (port) break;
  }
  assert.match(port ?? '', /^\d+$/u);
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(5_000) })).json() as { type: string; webSocketDebuggerUrl: string }[];
  const target = targets.find((entry) => entry.type === 'page');
  assert.ok(target);
  socket = new WebSocket(target.webSocketDebuggerUrl);
  const connected = socket;
  await new Promise<void>((resolve, reject) => {
    const deadline = setTimeout(() => reject(new Error('local browser connection deadline')), 5_000);
    connected.addEventListener('open', () => { clearTimeout(deadline); resolve(); }, { once: true });
    connected.addEventListener('error', () => { clearTimeout(deadline); reject(new Error('local browser session failed')); }, { once: true });
  });
  let sequence = 0;
  const responses = new Map<number, (result: unknown, error?: unknown) => void>();
  connected.addEventListener('message', (event) => {
    const message = JSON.parse(String(event.data)) as { id?: number; result?: unknown; error?: unknown };
    if (message.id === undefined) return;
    responses.get(message.id)?.(message.result, message.error);
    responses.delete(message.id);
  });
  const call = <T>(method: string, params: object = {}) => new Promise<T>((resolve, reject) => {
    const id = ++sequence;
    const timer = setTimeout(() => { responses.delete(id); reject(new Error(`Browser deadline: ${method}`)); }, 5_000);
    responses.set(id, (result, error) => {
      clearTimeout(timer);
      if (error) reject(new Error(`Browser command failed: ${method}`));
      else resolve(result as T);
    });
    connected.send(JSON.stringify({ id, method, params }));
  });
  await call('Page.enable');
  await call('Emulation.setDeviceMetricsOverride', { width: 320, height: 900, deviceScaleFactor: 1, mobile: true });
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  for (const [route, lang, heading] of [
    ['/?lang=en', 'en', 'Review status'], ['/history?lang=tr', 'tr', 'Geçmiş'],
    ['/subscribe?lang=tr', 'tr', 'E-posta güncellemeleri'],
  ] as const) {
    await call('Page.navigate', { url: `http://review.localhost:${address.port}${route}` });
    let state: { heading: string; lang: string; width: number; scroll: number } | undefined;
    for (let attempt = 0; attempt < 30; attempt += 1) {
      const { result } = await call<{ result: { value: typeof state } }>('Runtime.evaluate', {
        expression: '({heading:document.querySelector("h1")?.textContent,lang:document.documentElement.lang,width:innerWidth,scroll:document.documentElement.scrollWidth})',
        returnByValue: true,
      });
      if (result.value?.heading === heading) { state = result.value; break; }
      await wait(75);
    }
    assert.ok(state);
    assert.equal(state.lang, lang);
    assert.equal(state.width, 320);
    assert.ok(state.scroll <= state.width);
    const tree = await call<{ nodes: { role?: { value?: string }; name?: { value?: string } }[] }>('Accessibility.getFullAXTree');
    assert.ok(tree.nodes.some((node) => node.role?.value === 'main'));
    assert.ok(tree.nodes.some((node) => node.role?.value === 'heading' && node.name?.value === heading));
    if (route.startsWith('/subscribe')) assert.ok(tree.nodes.some((node) => node.name?.value === 'Sentetik e-posta adresi'));
    await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    await call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    const focus = await call<{ result: { value: string } }>('Runtime.evaluate',
      { expression: 'document.activeElement?.getAttribute("href")', returnByValue: true });
    assert.equal(focus.result.value, '#main');
    await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
    await call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
    const activated = await call<{ result: { value: string } }>('Runtime.evaluate',
      { expression: 'location.hash', returnByValue: true });
    assert.equal(activated.result.value, '#main');
    process.stdout.write(`${heading}: responsive at 320 CSS pixels, labeled main landmark, keyboard skip link activated.\n`);
  }
} finally {
  socket?.close();
  if (processHandle.exitCode === null && processHandle.pid) {
    await new Promise<void>((resolve) => {
      const force = setTimeout(() => processHandle.kill('SIGKILL'), 2_000);
      const deadline = setTimeout(resolve, 4_000);
      processHandle.once('close', () => { clearTimeout(force); clearTimeout(deadline); resolve(); });
      processHandle.kill();
    });
  }
  server.close();
  runtime.stores.close();
  rmSync(dir, { recursive: true, force: true });
}
