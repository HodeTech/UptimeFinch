import { readFileSync, readdirSync, chmodSync, rmSync } from 'node:fs';
import { once } from 'node:events';
import { createAdaptorServer } from '@hono/node-server';
import { Hono } from 'hono';
import { parseStrictJson } from '../lib/strict-json.ts';
import { canonicalizeHostname } from '../domain/domains.ts';
import { Telemetry } from './telemetry.ts';

function required(name: string) {
  const value = process.env[name];
  if (!value?.startsWith('/')) throw new Error('Missing directory');
  return value;
}
export const runDir = required('RUNTIME_DIRECTORY'),
  configDir = required('CREDENTIALS_DIRECTORY');
export const shared = required('UF_PUBLIC');
export function held() {
  try {
    return readdirSync(required('UF_CONTROL')).some((flag) => ['hold', 'deploying', 'reprove'].includes(flag));
  } catch {
    return true;
  }
}
export function recovering() {
  try {
    const flags = readdirSync(required('UF_CONTROL'));
    return flags.includes('hold') && flags.includes('reprove') && !flags.includes('deploying');
  } catch {
    return false;
  }
}
export const revision = readFileSync(new URL('./REVISION', import.meta.url), 'utf8').trim();
if (!/^[\da-f]{40}$/u.test(revision)) throw new Error('Invalid revision');
export const metrics = new Telemetry(revision);
export function config(file: string) {
  return parseStrictJson(readFileSync(configDir + '/' + file, 'utf8'), 131072, 10);
}
export const hosts = config('hosts.json') as string[];
if (
  !Array.isArray(hosts) ||
  (import.meta.sharedCX33 && (hosts.length > 0 || !!process.env.UF_DISPOSABLE)) ||
  hosts.length > 500 ||
  new Set(hosts).size !== hosts.length ||
  !hosts.every(
    (h) =>
      h === canonicalizeHostname(h) && h.length <= 238 && h !== 'uptimefinch.com' && !h.endsWith('.uptimefinch.com')
  )
)
  throw new Error('Invalid approved hosts');
const servers: ReturnType<typeof createAdaptorServer>[] = [];
export async function bind(name: string, fetch: (req: Request) => Response | Promise<Response>) {
  const socket = runDir + '/' + name + '.sock';
  rmSync(socket, { force: true });
  const server = createAdaptorServer({
    fetch: async (req) => {
      const response = await fetch(req);
      response.headers.set('X-UptimeFinch-Revision', revision);
      return response;
    },
    overrideGlobalObjects: false,
  });
  server.listen(socket);
  await once(server, 'listening');
  chmodSync(socket, name === 'monitor' || name === 'observations' || name === 'restricted' ? 0o600 : 0o660);
  servers.push(server);
}
export async function monitor(healthy: () => boolean, subscriberReady?: () => boolean) {
  const app = new Hono();
  app.get('/ready', (c) => {
    if (subscriberReady) c.header('X-Subscriber-Ready', subscriberReady() ? 'yes' : 'no');
    return c.text(revision, healthy() ? 200 : 503);
  });
  if (subscriberReady) app.get('/ready/subscribers', (c) => c.text(revision, subscriberReady() ? 200 : 503));
  app.get('/metrics', (c) => c.text(metrics.metrics()));
  await bind('monitor', (r) => app.fetch(r));
}
export function shutdown(cleanup: () => void, drain: () => Promise<unknown> = async () => undefined) {
  let stop = false;
  const close = () => {
    if (stop) return;
    stop = true;
    setTimeout(() => process.exit(1), 14000).unref();
    const ends = servers.map((server) => new Promise<void>((resolve) => server.close(() => resolve())));
    void Promise.all([...ends, drain()]).then(() => {
      cleanup();
      metrics.close();
      process.exit(0);
    });
  };
  process.once('SIGTERM', close);
  process.once('SIGINT', close);
}
process.on('uncaughtException', () => {
  console.error(JSON.stringify({ revision, level: 'error', operation: 'uncaught' }));
  process.exit(1);
});
process.on('unhandledRejection', () => {
  console.error(JSON.stringify({ revision, level: 'error', operation: 'unhandled' }));
  process.exit(1);
});
