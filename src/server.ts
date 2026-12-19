import { serve } from '@hono/node-server';
import { loadConfigFromEnv, loadReaderConfig } from './config.ts';
import { createRuntime } from './runtime.ts';
import { createPublicApp } from './web/public.ts';
import { PublishedBindings } from './services/bindings.ts';
import { createIngestApp } from './web/ingest.ts';
import { addConsentRoutes } from './web/consent.ts';
import { hostnameFromHostHeader } from './domain/domains.ts';
import { createStaffApp } from './web/staff.ts';

const publicOnly = process.argv.includes('--reader');
const writerConfig = publicOnly ? undefined : loadConfigFromEnv();
const config = writerConfig ?? loadReaderConfig();
const runtime = writerConfig && createRuntime(writerConfig);
const bindings = new PublishedBindings(config.publicBindingsDir, config.clock);
const publicApp = createPublicApp(config, bindings, runtime?.consent);
const staffApp = runtime && createStaffApp(runtime.stores, runtime.staff, runtime.editorial, runtime.controls, runtime.evaluator, runtime.numeric);
const ingestApp = runtime && writerConfig && createIngestApp(writerConfig, runtime.intake);
if (ingestApp && runtime && writerConfig) addConsentRoutes(ingestApp, writerConfig, runtime.consent);
const staffHost = writerConfig && new URL(writerConfig.staffOrigin).host;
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
  fetch: (request, environment) => {
    const host = (request.headers.get('host') ?? new URL(request.url).host).toLowerCase();
    if (staffApp && host === staffHost) return staffApp.fetch(request, environment);
    if (ingestApp && hostnameFromHostHeader(host) === writerConfig?.serviceHost) return ingestApp.fetch(request, environment);
    return publicApp.fetch(request, environment);
  },
}, (address) => {
  process.stdout.write(`StatusTide local ${publicOnly ? 'reader' : 'reference'} listening on ${address.address}:${address.port}.\n`);
});
function shutdown() {
  if (jobs) clearInterval(jobs);
  server.close(() => {
    runtime?.stores.close();
    process.exitCode = 0;
  });
}
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
