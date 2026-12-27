import { Hono } from 'hono';
import { reader as publicReader } from '../../src/release/public.ts';

// Emulate the Unix-socket edge for in-memory requests without a network fixture.
export function reader(...args: Parameters<typeof publicReader>) {
  const app = new Hono();
  app.use('*', async (c, next) => {
    if (!c.req.raw.headers.has('x-real-ip')) c.req.raw.headers.set('x-real-ip', '192.0.2.1');
    await next();
  });
  return app.route('/', publicReader(...args));
}
