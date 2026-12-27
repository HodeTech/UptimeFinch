import { maintenanceRead } from './web/portal-assets.ts';
import { existsSync } from 'node:fs';
import { serve } from '@hono/node-server';
import { createPlatformRuntime } from './platform-runtime.ts';
import { createPlatformApp } from './web/platform.ts';

const platform = createPlatformRuntime();
const app = createPlatformApp(platform);
const { port, bindHost, staffOrigin } = platform.access.stores.config;
const maintenance = process.env.UPTIMEFINCH_MAINTENANCE_FILE;
const server = serve({ port, hostname: bindHost, fetch: (request, env) => {
  if (maintenance && existsSync(maintenance) && !maintenanceRead(request, new URL(staffOrigin).host)) {
    return new Response(null, { status: 503, headers: { 'Retry-After': '60', 'Cache-Control': 'no-store' } });
  }
  return app.fetch(request, env);
} }, () => {
  process.stdout.write(`UptimeFinch local back office at ${staffOrigin}/staff.\n`);
});
function shutdown() { server.close(() => platform.close()); }
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
