import { Hono } from 'hono';
import type { AppConfig } from '../config.ts';
import { hostnameFromHostHeader } from '../domain/domains.ts';
import type { Intake } from '../services/intake.ts';
import { configureHttp, readJson } from './http.ts';

export function createIngestApp(config: AppConfig, intake: Intake): Hono {
  const app = new Hono();
  configureHttp(app);
  app.post('/v1/observations', async (c) => {
    const host = hostnameFromHostHeader(c.req.header('host') ?? new URL(c.req.url).host);
    if (host !== config.serviceHost) return c.notFound();
    const principal = await intake.authenticate(c.req.header('authorization'));
    const body = await readJson(c, config.maxBodyBytes);
    const receipt = intake.submit(principal, c.req.header('idempotency-key'), body, host);
    return c.json(receipt, receipt.state === 'stored' ? 202 : 200);
  });
  return app;
}
