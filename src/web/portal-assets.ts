import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { Hono } from 'hono';
import { mascot } from './comic.mjs';

// Only the branded portal entry points use these files. The independent public reader needs none of them.
const packaged = import.meta.packagedPortal === true;
const resources = {
  'import-history.js': ['./import-history.js', 'text/javascript; charset=utf-8'],
  'management.css': ['./management.css', 'text/css; charset=utf-8'],
  'team.css': ['./team.css', 'text/css; charset=utf-8'],
  'team.js': ['./team.js', 'text/javascript; charset=utf-8'],
  'application.css': ['./application.css', 'text/css; charset=utf-8'],
  'application.js': ['./application.js', 'text/javascript; charset=utf-8'],
  'languages.js': ['./languages.js', 'text/javascript; charset=utf-8'],
  'setup.js': ['./setup.js', 'text/javascript; charset=utf-8'],
  'editorial.js': ['./editorial.js', 'text/javascript; charset=utf-8'],
  'navigation.js': ['./navigation.js', 'text/javascript; charset=utf-8'],
  'workspace.css': ['./workspace.css', 'text/css; charset=utf-8'],
  'portal.css': ['./portal.css', 'text/css; charset=utf-8'],
  'comic.svg': [null, 'image/svg+xml'],
  'logo.svg': ['../../website/assets/brand/uptimefinch-logo-full.svg', 'image/svg+xml'],
  'symbol.svg': ['../../website/assets/brand/uptimefinch-symbol-full.svg', 'image/svg+xml'],
  'return.webp': ['../../website/assets/return.webp', 'image/webp'],
  'in-flight.webp': ['../../website/assets/in-flight.webp', 'image/webp'],
  'refuge.webp': ['../../website/assets/refuge.webp', 'image/webp'],
  'ridge.webp': ['../../website/assets/alpine-finch.webp', 'image/webp'],
  'dm-sans.woff2': ['../../website/assets/fonts/dm-sans-latin-normal.woff2', 'font/woff2'],
  'dm-sans-ext.woff2': ['../../website/assets/fonts/dm-sans-latin-ext-normal.woff2', 'font/woff2'],
  'newsreader.woff2': ['../../website/assets/fonts/newsreader-latin-normal.woff2', 'font/woff2'],
  'newsreader-ext.woff2': ['../../website/assets/fonts/newsreader-latin-ext-normal.woff2', 'font/woff2'],
  'dm-sans-license.txt': ['../../website/assets/fonts/dm-sans-license.txt', 'text/plain; charset=utf-8'],
  'newsreader-license.txt': ['../../website/assets/fonts/newsreader-license.txt', 'text/plain; charset=utf-8'],
} as const;

export function maintenanceRead(request: Request, staffHost: string | undefined) {
  if (!staffHost || request.method !== 'GET') return false;
  const url = new URL(request.url);
  if ((request.headers.get('host') ?? url.host).toLowerCase() !== staffHost) return false;
  return url.pathname === '/staff/login' || url.pathname === '/reference.css' ||
    (url.pathname.startsWith('/ui/') && Object.hasOwn(resources, url.pathname.slice(4)));
}

export function portalFiles() {
  return Object.fromEntries(
    Object.entries(resources).map(([name, [path]]) => [
      name,
      (path === null ? Buffer.from(mascot) : readFileSync(new URL(path, import.meta.url))).toString('base64'),
    ])
  );
}

let files: Record<string, string> | undefined;
export function mountPortalAssets(app: Hono) {
  files ??= packaged
    ? JSON.parse(readFileSync(new URL('./portal-assets.json', import.meta.url), 'utf8'))
    : portalFiles();
  for (const [name, [, type]] of Object.entries(resources)) {
    const bytes = Buffer.from(files![name]!, 'base64');
    const etag = '"' + createHash('sha256').update(bytes).digest('hex') + '"';
    app.get('/ui/' + name, (c) => {
      const unchanged = c.req
        .header('if-none-match')
        ?.split(',')
        .some((tag) => tag.trim().replace(/^W\//u, '') === etag || tag.trim() === '*');
      return new Response(unchanged ? null : bytes, {
        status: unchanged ? 304 : 200,
        headers: {
          ETag: etag,
          'Content-Type': type,
          'Cache-Control': 'private, no-cache',
          'Content-Security-Policy': "default-src 'none';frame-ancestors 'none';base-uri 'none'",
          'Referrer-Policy': 'no-referrer',
          'X-Content-Type-Options': 'nosniff',
          'Cross-Origin-Resource-Policy': 'same-origin',
        },
      });
    });
  }
}
