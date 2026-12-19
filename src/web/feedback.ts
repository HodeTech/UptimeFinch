import type { Hono } from 'hono';
import { AppError } from '../lib/errors.ts';
import type { Delivery, LocalFeedback } from '../services/delivery.ts';
import { readJson } from './http.ts';

export function addFeedbackRoute(app: Hono, delivery: Delivery) {
  app.post('/v1/feedback/:env', async (c) => {
    const signature = c.req.header('x-local-feedback-signature') ?? '';
    if (!/^[\w-]{43}$/u.test(signature)) throw new AppError(403, 'auth', 'feedback signature required');
    const body = await readJson(c, 1024);
    const fields = ['id','intent','receipt','account','region','kind'];
    if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length !== fields.length ||
        fields.some((field) => !Object.hasOwn(body, field) || typeof (body as Record<string, unknown>)[field] !== 'string')) {
      throw new AppError(422, 'invalid', 'invalid synthetic feedback event');
    }
    return c.json({ state: delivery.feedback(c.req.param('env'), body as LocalFeedback, signature) }, 202);
  });
}
