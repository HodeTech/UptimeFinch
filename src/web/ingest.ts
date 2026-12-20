import { Hono } from 'hono';
import type { AppConfig } from '../config.ts';
import { hostnameFromHostHeader } from '../domain/domains.ts';
import type { Intake } from '../services/intake.ts';
import { clientNetwork, configureHttp, readJson } from './http.ts';

export function createIngestApp(config: AppConfig, intake: Intake): Hono {
  const app = new Hono();
  configureHttp(app);
  app.post('/v1/observations', async (c) => {
    const host = hostnameFromHostHeader(c.req.header('host') ?? new URL(c.req.url).host);
    const authority = (c.req.header('host') ?? new URL(c.req.url).host).toLowerCase();
    const expectedPort = config.trustedProxy ? 443 : config.port;
    if (host !== config.serviceHost || (authority !== host && authority !== `${host}:${expectedPort}`)) return c.notFound();
    let writer: string | undefined;
    if (config.trustedProxy) {
      clientNetwork(c, config);
      writer = c.req.header('x-uptimefinch-writer');
      if (!writer) return c.json({ error: 'scope' }, 403);
    }
    const principal = await intake.authenticate(c.req.header('authorization'));
    const receipt = await intake.submit(principal, c.req.header('idempotency-key'), () => readJson(c, config.maxBodyBytes), config.serviceHost, writer);
    return c.json(receipt, receipt.state === 'stored' ? 202 : 200);
  });
  return app;
}
