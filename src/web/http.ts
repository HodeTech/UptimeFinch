import { referenceStyles } from './styles.ts';
import { portalHead, portalHeader } from './portal.ts';
import { networkKey } from './network.ts';
import { escapeHtml, documentHtml } from './html.ts';
import type { Context, Hono } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import { ContractError } from '../domain/contracts.ts';
import { AppError, errorResponseBody } from '../lib/errors.ts';
import { parseStrictJson } from '../lib/strict-json.ts';


export function clientNetwork(c: Context, config: { trustedProxy?: boolean }): string {
  const peer = c.env?.incoming?.socket?.remoteAddress as string | undefined;
  if (import.meta.privateJourney === true && !peer) return networkKey(c.req.header('x-real-ip') ?? '');
  if (!config.trustedProxy) return peer ? networkKey(peer) : 'local';
  const address = c.req.header('x-real-ip');
  // A dual-stack listener may present its local IPv4 peer as an IPv6-mapped address.
  const loopback = peer === '::1' || peer?.replace(/^::ffff:/u, '') === '127.0.0.1';
  if (!loopback || !address) {
    throw new AppError(403, 'scope', 'trusted proxy client address required');
  }
  return networkKey(address);
}

// Echo only explicitly allowed draft text on same-origin staff form errors.
// Never retain passwords, factors, CSRF tokens, subscriber addresses or proofs.
const draftFields = new WeakMap<Request, URLSearchParams>();

function draftNames(path: string) {
  if (path === '/staff/setup' || /^\/staff\/pages\/[^/]+\/[^/]+\/setup$/u.test(path)) return ['reference', 'manifest'];
  if (/^\/staff\/pages\/[^/]+\/[^/]+\/presentation$/u.test(path)) return ['name', 'en', 'tr', 'keys'];
  return [];
}

async function recoverDraft(c: Context, origin?: string): Promise<string> {
  if (!origin || c.req.header('origin') !== origin || c.req.method !== 'POST') return '';
  const path = c.req.path;
  const fields = draftNames(path);
  if (!fields.length) return '';
  try {
    const values = draftFields.get(c.req.raw) ?? await readForm(c, 224 * 1024);
    return fields.flatMap(name => values.getAll(name).filter(Boolean).map(value =>
      `<div class="field"><label>${name}<textarea readonly rows="4">${escapeHtml(value)}</textarea></label></div>`)).join('');
  } catch { return ''; }
}

function safeHttpError(error: unknown) {
  if (error instanceof AppError) return error;
  if (error instanceof ContractError) return new AppError(422, error.code, error.message);
  return new AppError(503, 'unavailable', 'service temporarily unavailable');
}

async function staffError(c: Context, safe: AppError, workforce: boolean, staffOrigin?: string) {
  const tr = c.req.query('lang') === 'tr';
  const login = safe.status === 401;
  const draft = await recoverDraft(c, staffOrigin);
  const lang = tr ? 'tr' : 'en';
  const copy = (en: string, turkish: string) => tr ? turkish : en;
  const title = login ? copy('Sign in again', 'Tekrar giriş yapın') : copy('Unable to complete this request', 'İşlem tamamlanamadı');
  const action = login ? copy('Sign in', 'Oturum aç') : copy('Return to workspace', 'Panele dön');
  const home = (login ? '/staff/login' : '/staff') + (tr ? '?lang=tr' : '');
  const advice = tr ? 'Taslağınıza dönmek için tarayıcınızın geri düğmesini kullanın. Yeniden göndermeden önce kayıt durumunu kontrol edin.'
    : 'Use your browser’s Back button to return to the form. Check the saved version before retrying.';
  return c.html(documentHtml({ title, lang, portalHead: staffOrigin ? portalHead : '',
    header: staffOrigin ? portalHeader(lang, workforce, home, '') : '<strong>UptimeFinch</strong>',
    main: `<h1 tabindex="-1" autofocus>${title}</h1><p>${advice}</p><p>${safe.status} · ${escapeHtml(safe.reference)}</p>${draft}
    <a href="${home}" target="_blank" rel="noopener">${action} ↗</a>` }), safe.status as ContentfulStatusCode);
}

// The machine origin has no staff routes, HTML errors or browser sessions.
export function configureMachineHttp(app: Hono) {
  app.use('*', async (c, next) => {
    c.header('Cache-Control', 'no-store');
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('Referrer-Policy', 'no-referrer');
    await next();
  });
  app.onError((error, c) => {
    const safe = safeHttpError(error);
    if (safe.retryAfterSeconds !== undefined) c.header('Retry-After', String(safe.retryAfterSeconds));
    return c.json(errorResponseBody(safe), safe.status as ContentfulStatusCode);
  });
  app.notFound((c) => c.json(errorResponseBody(new AppError(404, 'missing', 'Unknown route')), 404));
}

export function configureHttp(app: Hono, staffOrigin?: string, workforce = false): void {
  app.use('*', async (c, next) => {
    await next();
    c.header('X-Content-Type-Options', 'nosniff');
    const html = c.res.headers.get('Content-Type')?.startsWith('text/html') ||
      (c.res.status === 304 && c.res.headers.has('Vary') && !c.req.path.startsWith('/v1/'));
    // HTML forms need a real Origin on navigation POSTs. Omit paths and query proofs from referrers.
    c.header('Referrer-Policy', html ? 'strict-origin' : 'no-referrer');
    c.header('Cross-Origin-Opener-Policy', 'same-origin');
    c.header('Cross-Origin-Resource-Policy', 'same-origin');
    c.header('X-Frame-Options', 'DENY');
    const styles = staffOrigin && html ? "style-src 'self'; img-src 'self'; font-src 'self'" : "style-src 'self'";
    if (!c.res.headers.has('Content-Security-Policy')) c.header('Content-Security-Policy', `default-src 'none'; ${styles}; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`);
    if (!c.res.headers.get('Cache-Control')) c.header('Cache-Control', 'no-store');
  });
  app.get('/reference.css', referenceStyles);
  app.onError(async (error, c) => {
    const safe = safeHttpError(error);
    if (safe.retryAfterSeconds !== undefined) c.header('Retry-After', String(safe.retryAfterSeconds));
    if (c.req.path === '/staff' || c.req.path.startsWith('/staff/')) {
      return staffError(c, safe, workforce, staffOrigin);
    }
    return c.json(errorResponseBody(safe), safe.status as ContentfulStatusCode);
  });
  app.notFound((c) => c.json({ error: 'missing' }, 404));
}

function validateBodyHeaders(c: Context, maxBytes: number) {
  if ((c.req.header('content-encoding') ?? 'identity').trim().toLowerCase() !== 'identity')
    throw new AppError(415, 'invalid', 'unsupported content encoding');
  const declared = c.req.header('content-length');
  if (declared !== undefined && (!/^\d+$/u.test(declared) || Number(declared) > maxBytes)) {
    throw new AppError(413, 'size', 'request body exceeds limit');
  }
}

export async function readText(c: Context, maxBytes: number): Promise<string> {
  validateBodyHeaders(c, maxBytes);
  const reader = c.req.raw.body?.getReader();
  if (!reader) throw new AppError(400, 'invalid', 'request body required');
  let timedOut = false;
  const deadline = setTimeout(() => {
    timedOut = true;
    void reader.cancel().catch(() => {});
  }, 10_000);
  let bytes = Buffer.alloc(0);
  let size = 0;
  try {
    while (true) {
      const value = await reader.read();
      if (timedOut) throw new AppError(408, 'invalid', 'request timed out');
      if (value.done) break;
      if (size + value.value.length > maxBytes) {
        void reader.cancel().catch(() => {});
        throw new AppError(413, 'size', 'request body exceeds limit');
      }
      const required = size + value.value.length;
      if (required > bytes.length) {
        const next = Buffer.alloc(Math.min(maxBytes, Math.max(required, 1024, bytes.length * 2)));
        bytes.copy(next);
        bytes = next;
      }
      bytes.set(value.value, size);
      size += value.value.length;
    }
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, size));
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(400, 'invalid', 'request body is not valid UTF-8');
  } finally {
    clearTimeout(deadline);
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
