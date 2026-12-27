import { referenceStyles } from './web/styles.ts';
import { maintenanceRead } from './web/portal-assets.ts';
import { existsSync } from 'node:fs';
import { servePlacement } from './services/placement.ts';
import path from 'node:path';
import { serve } from '@hono/node-server';
import { loadConfigFromEnv, loadReaderConfig } from './config.ts';
import { createRuntime } from './runtime.ts';
import { createPublicApp } from './web/public.ts';
import { PublishedBindings } from './services/bindings.ts';
import { createIngestApp } from './web/ingest.ts';
import { addConsentRoutes } from './web/consent.ts';
import { hostnameFromHostHeader } from './domain/domains.ts';
import { addFeedbackRoute } from './web/feedback.ts';
import { BulletinReader } from './services/bulletin.ts';
import { createStaffApp } from './web/staff.ts';

const bulletinOnly = process.argv.includes('--bulletin');
const publicOnly = bulletinOnly || process.argv.includes('--reader');
const writerConfig = publicOnly ? undefined : loadConfigFromEnv();
const config = writerConfig ?? loadReaderConfig();
const runtime = writerConfig && createRuntime(writerConfig);
const socket = process.env.UPTIMEFINCH_PLACEMENT_SOCKET;
const maintenance = process.env.UPTIMEFINCH_MAINTENANCE_FILE;
const installing = () => !!maintenance && existsSync(maintenance);
const placement = runtime && socket ? servePlacement(socket, runtime.registry) : undefined;
const bindings = new PublishedBindings(config.publicBindingsDir, config.clock);
const publicApp = createPublicApp(config, bindings, runtime?.consent);
const staffApp = runtime && createStaffApp(runtime.stores, runtime.staff, runtime.editorial, runtime.controls, runtime.evaluator,
  runtime.numeric, runtime.delivery, runtime.domains, runtime.archives, runtime.retirement);
const ingestApp = runtime && writerConfig && createIngestApp(writerConfig, runtime.intake);
if (ingestApp && runtime && writerConfig) {
  addConsentRoutes(ingestApp, writerConfig, runtime.consent);
  addFeedbackRoute(ingestApp, runtime.delivery);
}
const bulletin = new BulletinReader(path.join(config.bulletinDir, 'public'), config.clock);
const staffHost = writerConfig && new URL(writerConfig.staffOrigin).host;
if (!installing()) runtime?.retirement.finishPending();
const jobs = runtime && setInterval(() => {
  try {
    if (!installing()) runtime.flushProjections();
  } catch {
    process.stderr.write('Projection scheduler unavailable.\n');
  }
}, 1_000);
jobs?.unref();

const server = serve({
  port: config.port, hostname: config.bindHost,
  fetch: (request, environment) => {
    if (installing() && !maintenanceRead(request, staffHost)) {
      return new Response(null, { status: 503, headers: { 'Retry-After': '60', 'Cache-Control': 'no-store' } });
    }
    const host = (request.headers.get('host') ?? new URL(request.url).host).toLowerCase();
    if (staffApp && host === staffHost) return staffApp.fetch(request, environment);
    if (ingestApp && hostnameFromHostHeader(host) === writerConfig?.serviceHost) return ingestApp.fetch(request, environment);
    const hostname = hostnameFromHostHeader(host);
    if (bulletinOnly && hostname && ['GET', 'HEAD'].includes(request.method) &&
        new URL(request.url).pathname === '/reference.css' && bulletin.copy(hostname)) return referenceStyles();
    const fallback = hostname && new URL(request.url).pathname === '/' ? bulletin.read(hostname) : undefined;
    if (bulletinOnly) return fallback ?? new Response(null, { status: 404 });
    return fallback ?? publicApp.fetch(request, environment);
  },
}, (address) => {
  process.stdout.write(`UptimeFinch local ${publicOnly ? 'reader' : 'reference'} listening on ${address.address}:${address.port}.\n`);
});
function shutdown() {
  placement?.close();
  if (jobs) clearInterval(jobs);
  server.close(() => {
    runtime?.delivery.close();
    runtime?.stores.close();
    process.exitCode = 0;
  });
}
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
