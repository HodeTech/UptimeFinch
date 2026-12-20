/** Private UI rehearsal. Only the synthetic public files from check-ui.ts are installed. */
import { readFileSync } from 'node:fs';
import { serve } from '@hono/node-server';
import { PublishedBindings } from '../src/services/bindings.ts';
import { BulletinReader } from '../src/services/bulletin.ts';
import { createPublicApp } from '../src/web/public.ts';

const previewAt = Number(readFileSync('fixture/clock', 'utf8'));
if (!Number.isSafeInteger(previewAt) || previewAt <= 0) throw new Error('Invalid preview clock');
const clock = () => previewAt;
const bindings = new PublishedBindings('fixture/public-bindings', clock);
const app = createPublicApp({ snapshotDir: 'fixture/snapshots', trustedProxy: true, clock }, bindings);
const bulletin = new BulletinReader('fixture/bulletins', clock);
const hosts = new Map([
  ['relavium-review.localhost', 'relavium-bulletin.localhost'],
  ['learnstack-review.localhost', 'learnstack-bulletin.localhost'],
]);

const server = serve({
  hostname: '127.0.0.1', port: 18792,
  async fetch(request, environment) {
    const url = new URL(request.url);
    const host = url.hostname;
    const fallback = hosts.get(host);
    if (!fallback || !bindings.find(host)) return new Response(null, { status: 404 });
    if (request.method !== 'GET' && request.method !== 'HEAD') return new Response(null, { status: 405 });
    // The synthetic reader also serves the receiver's direct loopback health check.
    // Missing proxy metadata shares one local rate bucket. No writer routes exist here.
    if (!request.headers.has('X-Real-IP')) request.headers.set('X-Real-IP', '127.0.0.1');
    const response = url.pathname === '/bulletin' ? bulletin.read(fallback) : await app.fetch(request, environment);
    if (!response) return new Response(null, { status: 404 });
    const headers = new Headers(response.headers);
    headers.set('Cache-Control', 'private, no-store');
    headers.set('X-UptimeFinch-Preview', 'synthetic');
    headers.delete('ETag');
    headers.delete('Link');
    headers.delete('X-UptimeFinch-Main');
    headers.delete('Content-Length');
    const html = headers.get('Content-Type')?.startsWith('text/html');
    let body = await response.text();
    if (html) {
      const tr = headers.get('Content-Language') === 'tr';
      const label = tr ? 'TEST · Örnek veriler · Canlı durumu göstermez' : 'TEST · Sample data · Simulated service status';
      body = body.replace('<header>', '<aside style="text-align:center;padding:10px;background:#fff0c7;color:#442f00"><strong>' +
        label + '</strong></aside><header>')
        .replaceAll(/http:\/\/[a-z]+-bulletin\.localhost:\d+\//gu, '/bulletin')
        .replaceAll(/http:\/\/[a-z]+-review\.localhost:\d+\//gu, '/');
    }
    return new Response(request.method === 'HEAD' || response.status === 304 ? null : body, { status: response.status, headers });
  },
});
process.once('SIGTERM', () => server.close());
process.once('SIGINT', () => server.close());
