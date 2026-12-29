import assert from 'node:assert/strict';
import type { Page } from 'playwright-core';
import type { ChildProcess } from 'node:child_process';
import { readFileSync, accessSync, constants } from 'node:fs';
import path from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';

export function browserPath() {
  const override = process.env.UPTIMEFINCH_BROWSER;
  const paths = override
    ? [override]
    : [
        '/usr/bin/google-chrome',
        '/usr/bin/chromium',
        '/usr/bin/chromium-browser',
        '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
        '/Applications/Chromium.app/Contents/MacOS/Chromium',
        '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
      ];
  for (const target of paths) {
    try {
      accessSync(target, constants.X_OK);
      return target;
    } catch {
      continue;
    }
  }
  throw new Error('Set UPTIMEFINCH_BROWSER to a local executable Chromium-family browser.');
}

function readPort(profile: string): number | undefined {
  let contents: string;
  try {
    contents = readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
  // Chromium can create the file before finishing its first line.
  const end = contents.indexOf('\n');
  if (end < 0) return undefined;
  const line = contents.slice(0, end).trim();
  const port = Number(line);
  if (!/^\d{1,5}$/u.test(line) || port < 1 || port > 65_535) throw new Error('Invalid Chromium DevTools port');
  return port;
}

async function pageTarget(port: number): Promise<string | undefined> {
  const host = `127.0.0.1:${port}`;
  const res = await fetch(`http://${host}/json/list`, { signal: AbortSignal.timeout(5_000), redirect: 'error' });
  if (!res.ok) throw new Error(`Chromium target discovery failed (HTTP ${res.status})`);
  const targets = await res.json() as { type: string; webSocketDebuggerUrl: string }[];
  const url = targets.find((target) => target.type === 'page')?.webSocketDebuggerUrl;
  if (url && !url.startsWith(`ws://${host}/devtools/page/`)) throw new Error('Unexpected Chromium page endpoint');
  return url;
}

export async function waitForBrowser(browser: ChildProcess, profile: string, timeoutMs = 30_000): Promise<string> {
  const deadline = performance.now() + timeoutMs;
  let startError: Error | undefined;
  const onError = (error: Error) => { startError = error; };
  browser.once('error', onError);
  let port: number | undefined;
  try {
    while (performance.now() < deadline) {
      if (startError) throw startError;
      if (browser.exitCode !== null || browser.signalCode !== null) {
        throw new Error(`Chromium exited before DevTools was ready (${browser.signalCode ?? browser.exitCode})`);
      }
      port ??= readPort(profile);
      if (port) {
        const target = await pageTarget(port);
        if (target) return target;
      }
      await wait(100);
    }
    const pending = port ? 'a page target' : 'DevToolsActivePort';
    throw new Error(`Chromium did not publish ${pending} within ${timeoutMs} ms`);
  } finally {
    browser.off('error', onError);
  }
}

export async function textSize(page: Page, size = '200%') {
  await page.evaluate('document.documentElement.style.fontSize=' + JSON.stringify(size));
  const actual = await page.evaluate('getComputedStyle(document.documentElement).fontSize');
  assert.equal(actual, size === '200%' ? '32px' : '16px', 'Root text size ' + size);
}
