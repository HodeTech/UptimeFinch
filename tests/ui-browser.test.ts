import assert from 'node:assert/strict';
import { ChildProcess, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test, { type TestContext } from 'node:test';
import { waitForBrowser } from '../scripts/ui-browser.ts';

function profile(t: TestContext) {
  const dir = mkdtempSync(path.join(tmpdir(), 'uf-ui-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('browser startup waits for a complete port line and the first page', async t => {
  const dir = profile(t);
  let requests = 0;
  const server = createServer((request, response) => {
    const page = { type: 'page', webSocketDebuggerUrl: `ws://${request.headers.host}/devtools/page/test` };
    response.end(JSON.stringify(++requests === 1 ? [] : [page]));
  });
  server.listen(0, '127.0.0.1');
  t.after(() => { server.close(); });
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const file = path.join(dir, 'DevToolsActivePort');
  writeFileSync(file, '1');
  const ready = waitForBrowser(new ChildProcess(), dir);
  writeFileSync(file, `${address.port}\n/devtools/browser/test`);
  assert.equal(await ready, `ws://127.0.0.1:${address.port}/devtools/page/test`);
  assert.equal(requests, 2);
});

test('browser startup reports a missing executable, early exit, timeout and invalid port separately', async t => {
  const dir = profile(t);
  await assert.rejects(waitForBrowser(spawn(path.join(dir, 'missing')), dir), { code: 'ENOENT' });
  await assert.rejects(waitForBrowser(spawn(process.execPath, ['-e', 'process.exitCode = 42']), dir), /exited.*42/u);
  const browser = new ChildProcess();
  await assert.rejects(waitForBrowser(browser, dir, 0), /DevToolsActivePort/u);
  writeFileSync(path.join(dir, 'DevToolsActivePort'), '65536\n');
  await assert.rejects(waitForBrowser(browser, dir), /Invalid Chromium DevTools port/u);
  assert.equal(browser.listenerCount('error'), 0);
});
