import type { Context, Hono } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import { ContractError } from '../domain/contracts.ts';
import { AppError, errorResponseBody } from '../lib/errors.ts';
import { parseStrictJson } from '../lib/strict-json.ts';

export function configureHttp(app: Hono): void {
  app.use('*', async (c, next) => {
    await next();
    c.header('X-Content-Type-Options', 'nosniff');
    const html = c.res.headers.get('Content-Type')?.startsWith('text/html');
    // HTML forms need a real Origin on navigation POSTs. Omit paths and query proofs from referrers.
    c.header('Referrer-Policy', html ? 'strict-origin' : 'no-referrer');
    c.header('X-Frame-Options', 'DENY');
    c.header('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'");
    if (!c.res.headers.get('Cache-Control')) c.header('Cache-Control', 'no-store');
  });
  app.onError((error, c) => {
    const safe = error instanceof AppError ? error
      : error instanceof ContractError ? new AppError(422, error.code, error.message)
        : new AppError(503, 'unavailable', 'service temporarily unavailable');
    if (safe.retryAfterSeconds !== undefined) c.header('Retry-After', String(safe.retryAfterSeconds));
    return c.json(errorResponseBody(safe), safe.status as ContentfulStatusCode);
  });
  app.notFound((c) => c.json({ error: 'missing' }, 404));
}

async function readText(c: Context, maxBytes: number): Promise<string> {
  const declared = c.req.header('content-length');
  if (declared !== undefined && (!/^\d+$/u.test(declared) || Number(declared) > maxBytes)) {
    throw new AppError(413, 'size', 'request body exceeds limit');
  }
  const reader = c.req.raw.body?.getReader();
  if (!reader) throw new AppError(400, 'invalid', 'request body required');
  const bytes = Buffer.alloc(maxBytes);
  let size = 0;
  try {
    while (true) {
      const value = await reader.read();
      if (value.done) break;
      if (size + value.value.length > maxBytes) {
        await reader.cancel();
        throw new AppError(413, 'size', 'request body exceeds limit');
      }
      bytes.set(value.value, size);
      size += value.value.length;
    }
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, size));
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(400, 'invalid', 'request body is not valid UTF-8');
  } finally {
    reader.releaseLock();
  }
}

export async function readJson(c: Context, maxBytes: number): Promise<unknown> {
  if (c.req.header('content-type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json') {
    throw new AppError(400, 'invalid', 'application/json required');
  }
  return parseStrictJson(await readText(c, maxBytes), maxBytes);
}

export async function readForm(c: Context, maxBytes: number): Promise<URLSearchParams> {
  if (c.req.header('content-type')?.split(';')[0]?.trim().toLowerCase() !== 'application/x-www-form-urlencoded') {
    throw new AppError(400, 'invalid', 'form submission required');
  }
  return new URLSearchParams(await readText(c, maxBytes));
}
