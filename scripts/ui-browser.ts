import type { ChildProcess } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';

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
