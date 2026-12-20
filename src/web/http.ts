import { portalHead, portalHeader } from './portal.ts';
import { isIP } from 'node:net';
import { escapeHtml, documentHtml } from './html.ts';
import type { Context, Hono } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import { ContractError } from '../domain/contracts.ts';
import { AppError, errorResponseBody } from '../lib/errors.ts';
import { parseStrictJson } from '../lib/strict-json.ts';


export function clientNetwork(c: Context, config: { trustedProxy?: boolean }): string {
  const peer = c.env?.incoming?.socket?.remoteAddress as string | undefined;
  if (!config.trustedProxy) return peer ?? 'local';
  const address = c.req.header('x-real-ip');
  // A dual-stack listener may present its local IPv4 peer as an IPv6-mapped address.
  const loopback = peer === '::1' || peer?.replace(/^::ffff:/u, '') === '127.0.0.1';
  if (!loopback || !address || !isIP(address)) {
    throw new AppError(403, 'scope', 'trusted proxy client address required');
  }
  return address;
}

// Echo only explicitly allowed draft text on same-origin staff form errors.
// Never retain passwords, factors, CSRF tokens, subscriber addresses or proofs.
const draftFields = new WeakMap<Request, URLSearchParams>();

async function recoverDraft(c: Context, origin?: string): Promise<string> {
  if (!origin || c.req.header('origin') !== origin || c.req.method !== 'POST') return '';
  const path = c.req.path;
  const fields = path === '/staff/setup' || /^\/staff\/pages\/[^/]+\/[^/]+\/setup$/u.test(path)
    ? ['reference','manifest'] : /^\/staff\/pages\/[^/]+\/[^/]+\/presentation$/u.test(path) ? ['name','en','tr','keys'] : [];
  if (!fields.length) return '';
  try {
    const values = draftFields.get(c.req.raw) ?? await readForm(c, 224 * 1024);
    return fields.flatMap(name => values.getAll(name).filter(Boolean).map(value =>
      `<div class="field"><label>${name}<textarea readonly rows="4">${escapeHtml(value)}</textarea></label></div>`)).join('');
  } catch { return ''; }
}

export function configureHttp(app: Hono, staffOrigin?: string, workforce = false): void {
  app.use('*', async (c, next) => {
    await next();
    c.header('X-Content-Type-Options', 'nosniff');
    const html = c.res.headers.get('Content-Type')?.startsWith('text/html') ||
      (c.res.status === 304 && c.res.headers.has('Vary') && !c.req.path.startsWith('/v1/'));
    // HTML forms need a real Origin on navigation POSTs. Omit paths and query proofs from referrers.
    c.header('Referrer-Policy', html ? 'strict-origin' : 'no-referrer');
    c.header('X-Frame-Options', 'DENY');
    const styles = staffOrigin && html ? "style-src 'unsafe-inline' 'self'; img-src 'self'; font-src 'self'" : "style-src 'unsafe-inline'";
    c.header('Content-Security-Policy', `default-src 'none'; ${styles}; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`);
    if (!c.res.headers.get('Cache-Control')) c.header('Cache-Control', 'no-store');
  });
  app.onError(async (error, c) => {
    const safe = error instanceof AppError ? error
      : error instanceof ContractError ? new AppError(422, error.code, error.message)
        : new AppError(503, 'unavailable', 'service temporarily unavailable');
    if (safe.retryAfterSeconds !== undefined) c.header('Retry-After', String(safe.retryAfterSeconds));
    if (c.req.path === '/staff' || c.req.path.startsWith('/staff/')) {
      const tr = c.req.query('lang') === 'tr';
      const login = safe.status === 401;
      const draft = await recoverDraft(c, staffOrigin);
      const title = login ? (tr ? 'Tekrar giriş yapın' : 'Sign in again') : (tr ? 'İşlem tamamlanamadı' : 'Unable to complete this request');
      const action = login ? (tr ? 'Oturum aç' : 'Sign in') : (tr ? 'Panele dön' : 'Return to workspace');
      const advice = tr ? 'Taslağınıza dönmek için tarayıcınızın geri düğmesini kullanın. Yeniden göndermeden önce kayıt durumunu kontrol edin.'
        : 'Use your browser’s Back button to return to the form. Check the saved version before retrying.';
      return c.html(documentHtml({ title, lang: tr ? 'tr' : 'en', portalHead: staffOrigin ? portalHead : '',
        header: staffOrigin ? portalHeader(tr ? 'tr' : 'en', workforce, (login ? '/staff/login' : '/staff') + (tr ? '?lang=tr' : ''), '') : '<strong>UptimeFinch</strong>',
        main: `<h1 tabindex="-1" autofocus>${title}</h1><p>${advice}</p><p>${safe.status} · ${escapeHtml(safe.reference)}</p>${draft}
        <a href="${login ? '/staff/login' : '/staff'}${tr ? '?lang=tr' : ''}" target="_blank" rel="noopener">${action} ↗</a>` }), safe.status as ContentfulStatusCode);
    }
    return c.json(errorResponseBody(safe), safe.status as ContentfulStatusCode);
  });
  app.notFound((c) => c.json({ error: 'missing' }, 404));
}

export async function readText(c: Context, maxBytes: number): Promise<string> {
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
  const values = new URLSearchParams(await readText(c, maxBytes));
  if (/\/(?:setup|presentation)$/u.test(c.req.path)) draftFields.set(c.req.raw, values);
  return values;
}
