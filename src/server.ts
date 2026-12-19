import { serve } from '@hono/node-server';
import { loadConfigFromEnv } from './config.ts';
import { createRuntime } from './runtime.ts';
import { createPublicApp, ReadOnlyBindings } from './web/public.ts';
import { createStaffApp } from './web/staff.ts';

const config = loadConfigFromEnv();
const publicOnly = process.argv.includes('--reader');
const runtime = publicOnly ? undefined : createRuntime(config);
const bindings = new ReadOnlyBindings(config.registryDbPath, config.clock);
const publicApp = createPublicApp(config, bindings);
const staffApp = runtime && createStaffApp(runtime.stores, runtime.staff, runtime.editorial, runtime.projector);
const staffHost = new URL(config.staffOrigin).host;
const jobs = runtime && setInterval(() => {
  try {
    runtime.flushProjections();
  } catch {
    process.stderr.write('Projection scheduler unavailable.\n');
  }
}, 1_000);
jobs?.unref();

const server = serve({
  port: config.port, hostname: config.bindHost,
  fetch: (request) => {
    const host = (request.headers.get('host') ?? new URL(request.url).host).toLowerCase();
    return staffApp && host === staffHost ? staffApp.fetch(request) : publicApp.fetch(request);
  },
}, (address) => {
  process.stdout.write(`StatusTide local ${publicOnly ? 'reader' : 'reference'} listening on ${address.address}:${address.port}.\n`);
});
function shutdown() {
  if (jobs) clearInterval(jobs);
  server.close(() => {
    bindings.close();
    runtime?.stores.close();
    process.exitCode = 0;
  });
}
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
