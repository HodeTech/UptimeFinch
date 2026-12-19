import { Hono } from 'hono';
import type { AppConfig } from '../config.ts';
import { hostnameFromHostHeader } from '../domain/domains.ts';
import { parseUtc } from '../domain/time.ts';
import { sha256Hex } from '../lib/crypto.ts';
import type { Binding } from '../services/registry.ts';
import { SnapshotFiles } from '../services/snapshots.ts';
import { configureHttp } from './http.ts';
import { documentHtml, escapeHtml, publicHtml } from './html.ts';

export interface BindingLookup {
  find(hostname: string): Binding | undefined;
}

export function createPublicApp(config: Pick<AppConfig, 'snapshotDir' | 'clock'>, bindings: BindingLookup): Hono {
  const app = new Hono();
  const files = new SnapshotFiles(config.snapshotDir, config.clock);
  configureHttp(app);
  app.get('/', (c) => respond(c, false));
  app.get('/v1/status', (c) => respond(c, true));

  function respond(c: import('hono').Context, json: boolean) {
    const hostname = hostnameFromHostHeader(c.req.header('host') ?? new URL(c.req.url).host);
    const binding = hostname ? bindings.find(hostname) : undefined;
    if (!binding) return c.notFound();
    const requested = c.req.query('lang');
    const accepted = c.req.header('accept-language')?.split(',').map((value) => {
      const [language, quality] = value.trim().toLowerCase().split(';');
      return { code: language?.split('-')[0], weight: quality?.trim().startsWith('q=') ? Number(quality.trim().slice(2)) : 1 };
    }).filter((entry) => (entry.code === 'en' || entry.code === 'tr') && entry.weight > 0).sort((a, b) => b.weight - a.weight);
    const lang = requested === 'tr' || (requested === undefined && !json && accepted?.[0]?.code === 'tr') ? 'tr' : 'en';
    const now = config.clock();
    try {
      const read = files.read(binding, lang);
      const body = json ? JSON.stringify(read.status) : publicHtml(read, now);
      const etag = `"${sha256Hex(JSON.stringify([binding.id, binding.hostname, binding.generation, read.status.revision, lang, c.req.path, body]))}"`;
      c.header('ETag', etag);
      c.header('Content-Language', lang);
      if (!json) c.header('Vary', 'Accept-Language');
      const deadline = Math.min(parseUtc(read.status.expires), binding.expiresAt ? parseUtc(binding.expiresAt) : Infinity);
      if (read.status.stale || now >= deadline) {
        c.header('Cache-Control', 'no-store');
      } else {
        const ttl = Math.min(30, Math.floor((deadline - now) / 1000));
        c.header('Cache-Control', `public, max-age=${ttl}, must-revalidate`);
        if (c.req.header('if-none-match')?.split(',').some((value) => value.trim() === etag)) return c.body(null, 304);
      }
      return json ? c.body(body, 200, { 'Content-Type': 'application/json; charset=UTF-8' }) : c.html(body);
    } catch {
      c.header('Cache-Control', 'no-store');
      c.header('Link', `<${binding.fallbackUrl}>; rel="alternate"`);
      if (json) return c.json({ error: 'unavailable', fallback: binding.fallbackUrl }, 503);
      const turkish = lang === 'tr';
      const title = turkish ? 'Güncel durum bilinmiyor' : 'Current status unknown';
      return c.html(documentHtml({
        title, lang, header: `<strong>${turkish ? 'Hizmet durumu' : 'Service status'}</strong>`,
        main: `<h1>${title}</h1><p><a href="${escapeHtml(binding.fallbackUrl)}">${turkish ? 'Bağımsız durum duyurusu' : 'Independent bulletin'}</a></p>`,
      }), 503);
    }
  }
  return app;
}
