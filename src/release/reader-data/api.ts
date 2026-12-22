import { createHash, randomUUID } from 'node:crypto';
import type { Context } from 'hono';
import { validatePublicStatusV1 } from '../../domain/contracts.ts';
import { READ_CACHE_MAX_SECONDS } from '../../domain/m1/expiry.ts';
import { failure } from '../telemetry.ts';
import { formatUtc } from '../../domain/time.ts';
import { updates } from './api-feed.ts';
import { serviceLabel } from './display.ts';
import type { Published, Presentation } from './types.ts';

const errors = {
  400: 'syntax',
  403: 'scope',
  404: 'missing',
  410: 'expired',
  422: 'invalid',
  429: 'throttled',
  503: 'unavailable',
};

export function apiError(c: Context, status: keyof typeof errors) {
  c.header('Cache-Control', 'no-store');
  const error = { error: errors[status], reference: 'ref-' + randomUUID() };
  if (status === 503) {
    const fallback = 'https://uptimefinch.com/' + (c.req.query('lang') === 'tr' ? 'tr.html' : '');
    c.header('Link', '<' + fallback + '>; rel="help"');
    c.header('Retry-After', '30');
    c.header('X-Status-State', 'unknown');
    return c.json({ ...error, fallback }, 503);
  }
  if (status === 410) return c.json({ ...error, action: 'resync' }, 410);
  return c.json(error, status);
}

function utc(at: number) {
  return formatUtc(Math.floor(at / 1000) * 1000);
}

// The packaged page records the latest manual state per service. An
// announcement has no v1 stage. Never turn one into an incident.
function current(
  s: Published,
  display: Presentation,
  lang: 'en' | 'tr',
  stale: boolean,
  deadline: number,
  now: number
) {
  const labels = new Map(s.data.components.map((x) => [x.label, x.key]));
  const states = new Map(display.items.map((x) => [x.key, x]));
  const components = s.data.components.map((component) => {
    const { key } = component;
    const item = states.get(key);
    return {
      key,
      label: serviceLabel(s, component, lang),
      state: stale ? 'unknown' : (item?.state ?? 'unknown'),
      last: item?.evidenceAt == null ? null : utc(item.evidenceAt),
    };
  });
  const seen = new Set<string>();
  const notices = s.items.flatMap((n) => {
    if (n.kind === 'notice') return [];
    const keys = (n.current ?? n.affected ?? [n.service])
      .filter((label) => n.story || !seen.has(label))
      .map((label) => {
        if (!n.story) seen.add(label);
        return labels.get(label);
      });
    if (!keys.length) return [];
    return [
      {
        key: n.report,
        stage: n.story?.stage ?? { incident: 'investigating', maintenance: 'active', resolved: 'resolved' }[n.kind],
        keys,
        lang,
        text: n.stale?.includes(lang) ? undefined : n.translations[lang],
        published: utc(n.story?.at ?? n.at),
        ...(n.story?.next ? { next: utc(n.story.next) } : {}),
        ...(n.story?.begins !== undefined ? { begins: utc(n.story.begins), ends: utc(n.story.ends!) } : {}),
        ...(n.story?.impact && n.story.until && now < n.story.until
          ? { impact: n.story.impact, until: utc(n.story.until) }
          : {}),
      },
    ];
  });
  return validatePublicStatusV1({
    schema: '1.0',
    page: s.page,
    revision: s.data.generation,
    lang,
    generated: utc(s.data.generated),
    expires: utc(deadline),
    stale,
    state: stale ? 'unknown' : display.state,
    components,
    notices,
  });
}

// GET uses weak comparison. A wildcard matches only after the current
// representation has passed the same scope and freshness checks as a 200.
export function matchesValidator(header: string | undefined, tag: string) {
  return header?.trim() === '*' || header?.split(',').some((part) => part.trim().replace(/^W\//u, '') === tag);
}

function status(c: Context, s: Published, now: number, display: Presentation, lang: string) {
  if (lang !== 'en' && lang !== 'tr') return apiError(c, 404);
  if (!s.languages.includes('en') || !s.languages.includes('tr')) return apiError(c, 503);
  const impactExpiry = s.items.flatMap(({ story }) => (story?.until && story.until > now ? [story.until] : []));
  const effective = Math.min(display.expiresAt, s.expires, ...impactExpiry);
  // v1 exposes whole seconds. Never round validity beyond the actual
  // evidence deadline. In the last fraction, return a no-store response.
  const deadline = Math.floor(effective / 1000) * 1000;
  const stale = display.stale || now >= effective || s.data.watermark === null || deadline <= s.data.generated;
  // Both translations must qualify, even on an otherwise cacheable request.
  current(s, display, lang === 'en' ? 'tr' : 'en', stale, deadline, now);
  const result = current(s, display, lang, stale, deadline, now);
  c.header('Content-Language', lang);
  const body = JSON.stringify(result);
  const hash = createHash('sha256')
    .update(JSON.stringify([s.host, s.binding, s.page, s.version, s.data.epoch, body]))
    .digest('base64url');
  const etag = '"' + hash + '"';
  c.header('ETag', etag);
  if (stale || result.notices.length || now >= deadline) return c.json(result);
  const ttl = Math.min(READ_CACHE_MAX_SECONDS, Math.floor((deadline - now) / 1000));
  // A binding can be revoked before its nominal deadline. Require revalidation.
  c.header('Cache-Control', 'private, no-cache, max-age=' + ttl + ', must-revalidate');
  if (matchesValidator(c.req.header('if-none-match'), etag)) return c.body(null, 304);
  return c.body(body, 200, { 'Content-Type': 'application/json' });
}

export function api(c: Context, s: Published, now: number, display: Presentation): Response {
  c.header('Cache-Control', 'no-store');
  const feed = c.req.path === '/v1/updates';
  if (feed && !s.data.feed) return apiError(c, 404);
  if (s.expires <= now) return apiError(c, 503);
  const params = new URL(c.req.url).searchParams;
  const keys = feed ? ['lang', 'limit', 'after', 'snapshot'] : ['lang'];
  if (params.size > keys.length || [...params.keys()].some((k) => !keys.includes(k) || params.getAll(k).length !== 1))
    return apiError(c, 400);
  const lang = params.get('lang') ?? 'en';
  try {
    if (!feed) return status(c, s, now, display, lang);
    const locale = s.languages.find((l) => l === lang);
    if (!locale) return apiError(c, 404);
    if (params.has('after') && params.has('snapshot')) return apiError(c, 400);
    const limit = params.get('limit') ?? '20';
    if (!/^(?:[1-9]|[1-4][0-9]|50)$/u.test(limit)) return apiError(c, 422);
    const page = updates(s, locale, now, Number(limit), params);
    if (typeof page === 'number') return apiError(c, page);
    c.header('Content-Language', locale);
    return c.json(page);
  } catch (error) {
    failure(error);
    // Never reflect an invalid translation or partially formed projection.
    return apiError(c, 503);
  }
}
