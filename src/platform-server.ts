import { serve } from '@hono/node-server';
import { loadConfigFromEnv } from './config.ts';
import { createPlatformRuntime } from './platform-runtime.ts';
import { createPlatformApp } from './web/platform.ts';

const platform = createPlatformRuntime(loadConfigFromEnv());
const app = createPlatformApp(platform);
const { port, bindHost, staffOrigin } = platform.access.stores.config;
const server = serve({ port, hostname: bindHost, fetch: app.fetch }, () => {
  process.stdout.write(`UptimeFinch local back office at ${staffOrigin}/staff.\n`);
});
function shutdown() { server.close(() => platform.close()); }
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
