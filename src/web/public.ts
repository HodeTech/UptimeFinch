import { Hono } from 'hono';
import type { AppConfig } from '../config.ts';
import { hostnameFromHostHeader } from '../domain/domains.ts';
import { isValidTimeZone, parseUtc } from '../domain/time.ts';
import { sha256Hex } from '../lib/crypto.ts';
import type { Consent } from '../services/consent.ts';
import { bindingIdentity } from '../services/bindings.ts';
import type { Binding } from '../services/registry.ts';
import { SnapshotFiles } from '../services/snapshots.ts';
import { clientNetwork, configureHttp } from './http.ts';
import { documentHtml, escapeHtml, historyHtml, publicHeader, publicHtml, type HistoryView } from './html.ts';
import { submitEnrollment, subscriptionHtml } from './consent.ts';

export interface BindingLookup {
  find(hostname: string): Binding | undefined;
}

export function createPublicApp(config: Pick<AppConfig, 'snapshotDir' | 'clock'> & { trustedProxy?: boolean }, bindings: BindingLookup, consent?: Consent, pageLocale?: (binding: Binding) => 'en'|'tr'|undefined): Hono {
  const app = new Hono();
  const files = new SnapshotFiles(config.snapshotDir, config.clock);
  configureHttp(app);
  const clients = new Map<string, number[]>();
  app.use('*', async (c, next) => {
    const host = hostnameFromHostHeader(c.req.header('host') ?? new URL(c.req.url).host);
    if (!host || !['GET', 'HEAD'].includes(c.req.method))return next();
    const binding=bindings.find(host);
    if (binding?.hostname !== host) return next();
    const key = `${host}/${clientNetwork(c, config)}`;
    // Use elapsed wall time even when a synthetic snapshot has a frozen evidence clock.
    const now = Date.now();
    const times = (clients.get(key) ?? []).filter(at => now - at < 60_000);
    const wait = Math.max((times.at(-30) ?? 0) + 10_000, (times.at(-120) ?? 0) + 60_000) - now;
    if (wait > 0) {
      c.header('Retry-After', String(Math.ceil(wait / 1000)));
      return c.req.path.startsWith('/v1/') ? c.json({ error: 'throttled' }, 429)
        : c.text(c.req.query('lang') === 'tr' ? 'Lütfen biraz sonra tekrar deneyin.' : 'Please try again shortly.', 429);
    }
    clients.delete(key);
    if (clients.size >= 10_000) clients.delete(clients.keys().next().value!);
    clients.set(key, [...times, now]);
    await next();
  });
  app.get('/', (c) => respond(c, false));
  app.get('/v1/status', (c) => respond(c, true));
  app.get('/history', (c) => respond(c, false));
  app.get('/components/:key', (c) => respond(c, false));
  app.get('/incidents/:report', (c) => respond(c, false));
  if (consent) {
    app.get('/subscribe', (c) => respond(c, false));
    app.post('/subscribe', (c) => {
      const binding = bind(c);
      return binding ? submitEnrollment(c, binding, consent, (lang) => {
        try {
          const view = files.read(binding, lang);
          return { title: view.title, brand: view.brand, choices: view.status.components };
        } catch { return undefined; }
      }) : c.notFound();
    });
  }

  function bind(c: import('hono').Context) {
    const hostname = hostnameFromHostHeader(c.req.header('host') ?? new URL(c.req.url).host);
    return hostname ? bindings.find(hostname) : undefined;
  }

  function respond(c: import('hono').Context, json: boolean) {
    const binding = bind(c);
    if (!binding) return c.notFound();
    c.header('X-UptimeFinch-Binding', bindingIdentity(binding));
    const requested = c.req.query('lang') ?? pageLocale?.(binding);
    const accepted = c.req.header('accept-language')?.split(',').map((value) => {
      const [language, quality] = value.trim().toLowerCase().split(';');
      return { code: language?.split('-')[0], weight: quality?.trim().startsWith('q=') ? Number(quality.trim().slice(2)) : 1 };
    }).filter((entry) => (entry.code === 'en' || entry.code === 'tr') && entry.weight > 0).sort((a, b) => b.weight - a.weight);
    const lang = requested === 'tr' || (requested === undefined && !json && accepted?.[0]?.code === 'tr') ? 'tr' : 'en';
    const now = config.clock();
    try {
      const read = files.read(binding, lang);
      if (c.req.path === '/subscribe') {
        const requested = c.req.query('component');
        const selected = read.status.components.find((item) => item.key === requested)?.key;
        return c.html(subscriptionHtml(read.title, lang, read.status.components, {
          selection: new URL(c.req.url).searchParams, selected, unavailableSelection: !!requested && selected === undefined, fallback: binding.fallbackUrl, brand: read.brand,
        }));
      }
      const missing = (title = lang === 'tr' ? 'Geçmiş kaydı bulunamadı' : 'History unavailable') => {
        c.header('Cache-Control', 'no-store');
        c.header('Content-Language', lang);
        return c.html(
          documentHtml({
            title,
            lang,
            header: publicHeader(lang, 'history', {
              enrollment: !!consent,
              brand: read.brand,
              fallback: read.fallbackUrl,
            }),
            main: `<section class="card"><h1>${title}</h1>
          <p><a href="/history?lang=${lang}">${lang === 'tr' ? 'Durum geçmişini gör' : 'Browse status history'}</a></p></section>`,
          }),
          404
        );
      };
      const component = c.req.param('key');
      if (component && !read.status.components.some((item) => item.key === component)) return missing();
      const reportKey = c.req.param('report');
      if (reportKey && !read.status.notices.some((item) => item.key === reportKey) &&
          !read.history.updates.some((item) => item.key === reportKey)) {
        return missing(lang === 'tr' ? 'Duyuru bulunamadı' : 'Update unavailable');
      }
      const historical = c.req.path === '/history' || component !== undefined || reportKey !== undefined;
      const filter = c.req.path === '/history' ? c.req.query('component') || undefined : undefined;
      if (filter && !read.status.components.some((item) => item.key === filter)) return missing();
      const requestedView = reportKey ? 'updates' : historical ? c.req.query('view') ?? 'all' : 'all';
      if (requestedView !== 'all' && requestedView !== 'updates' && requestedView !== 'measurements')
        return missing();
      const view: HistoryView = requestedView;
      const zone = c.req.query('zone') ?? 'UTC';
      const page = Number(c.req.query('page') ?? 1);
      if (historical && (!Number.isInteger(page) || page < 1 || page > 300)) return missing();
      const historyInput = { zone, page, now, componentKey: component, filter, view, reportKey, enrollment: !!consent };
      if (historical && !isValidTimeZone(zone)) {
        return c.html(historyHtml(read, { ...historyInput, zone: 'UTC', zoneError: true }), 422);
      }
      const body = json ? JSON.stringify(read.status) : historical ? historyHtml(read, historyInput) : publicHtml(read, now, !!consent);
      const etag = `"${sha256Hex(JSON.stringify([binding.id, binding.hostname, binding.generation, read.status.revision, lang, c.req.path, body]))}"`;
      c.header('ETag', etag);
      c.header('Content-Language', lang);
      if (!json) c.header('Vary', 'Accept-Language');
      const deadline = Math.min(parseUtc(read.status.expires), binding.expiresAt ? parseUtc(binding.expiresAt) : Infinity);
      const numeric = historical && read.history.windows.some((item) => item.expected !== undefined || item.availability || item.coverage || item.success);
      if (read.status.stale || now >= deadline || numeric || read.status.notices.length > 0 || (historical && read.history.updates.length > 0)) {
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
        title, lang, header: publicHeader(lang, 'current', { enrollment: false, fallback: binding.fallbackUrl }),
        main: `<section class="card"><h1>${title}</h1>
          <p>${turkish ? 'Durum sayfası şu anda yüklenemiyor. Bağımsız duyuruya bakabilir veya tekrar deneyebilirsiniz.' : 'The status page cannot load right now. Check the independent bulletin or try again.'}</p>
          <p class="actions note-actions"><a class="button" href="${escapeHtml(binding.fallbackUrl)}" rel="alternate">${turkish ? 'Bağımsız durum duyurusu' : 'Independent bulletin'}</a>
          <a href="/?lang=${lang}">${turkish ? 'Tekrar dene' : 'Try again'}</a></p></section>`,
      }), 503);
    }
  }
  return app;
}
