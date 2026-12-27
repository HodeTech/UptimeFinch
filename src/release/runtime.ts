import { execFileSync } from 'node:child_process';
import { privateFile } from '../lib/private-file.ts';
import { connect, createServer } from 'node:net';
import { readFileSync, readdirSync, chmodSync, rmSync, lstatSync, realpathSync } from 'node:fs';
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
export const publicDirectory = () => required('UF_PUBLIC');
export function held() {
  try {
    return readdirSync(required('UF_CONTROL')).some((flag) => ['hold', 'deploying', 'reprove', 'mail-reconcile'].includes(flag));
  } catch {
    return true;
  }
}
export function recovering(mail = false) {
  try {
    const flags = readdirSync(required('UF_CONTROL'));
    return (!mail || flags.includes('mail-reconcile')) && flags.includes('hold') && flags.includes('reprove') && !flags.includes('deploying');
  } catch {
    return false;
  }
}
export const revision = readFileSync(new URL('./REVISION', import.meta.url), 'utf8').trim();
if (!/^[\da-f]{40}$/u.test(revision)) throw new Error('Invalid revision');
export const metrics = new Telemetry(revision);
export function config(file: string) {
  const path = configDir + '/' + file;
  const data = file === 'production.json' ? privateFile(path, 131072) : readFileSync(path);
  return parseStrictJson(new TextDecoder('utf-8', { fatal: true }).decode(data), 131072, 10);
}
export const hosts = config('hosts.json') as string[];
if (
  !Array.isArray(hosts) ||
  (import.meta.sharedCX33 && (hosts.length > 0 || !!process.env.UF_DISPOSABLE)) ||
  hosts.length > 500 ||
  new Set(hosts).size !== hosts.length ||
  !hosts.every(
    (h) =>
      h === canonicalizeHostname(h) &&
      h.length <= 238 &&
      h !== 'uptimefinch.com' &&
      !h.endsWith('.uptimefinch.com')
  )
)
  throw new Error('Invalid approved hosts');
// Linux abstract sockets disappear with the process. Claim the service directory
// before opening any database, including after an unclean exit.
if (process.platform === 'linux') {
  const lease = createServer((socket) => socket.destroy());
  lease.listen('\0uptimefinch:' + realpathSync(runDir));
  await once(lease, 'listening');
  lease.unref();
}

async function clearStaleSocket(path: string) {
  const before = lstatSync(path, { throwIfNoEntry: false });
  if (!before) return;
  if (!before.isSocket() || before.uid !== process.getuid?.()) throw new Error('Unexpected socket owner or type');
  const peer = connect(path);
  try {
    await once(peer, 'connect');
    throw new Error('Service already listening');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ECONNREFUSED') throw error;
  } finally {
    peer.destroy();
  }
  const current = lstatSync(path);
  if (before.ino !== current.ino || before.dev !== current.dev) throw new Error('Service socket changed');
  rmSync(path);
}
const servers: ReturnType<typeof createAdaptorServer>[] = [];
export async function bind(name: string, fetch: (req: Request) => Response | Promise<Response>) {
  const socket = runDir + '/' + name + '.sock';
  await clearStaleSocket(socket);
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
  if (name === 'monitor' && process.env.UF_MONITOR_ACL === '1') {
    // Give the collector traversal and monitor access only, outside both proxy groups.
    for (const [path, rights] of [[runDir, '--x'], [socket, 'rw-']] as const) {
      execFileSync('/usr/bin/setfacl', ['-m', 'u:uf-metrics:' + rights, '--', path], { timeout: 3000 });
    }
  }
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