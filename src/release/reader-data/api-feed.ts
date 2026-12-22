import { createHmac, timingSafeEqual } from 'node:crypto';
import { DAY_MS, formatUtc } from '../../domain/time.ts';
import type { Language } from '../public.ts';
import type { Published, PublicChange, PublicReport } from './types.ts';

function cursors(s: Published, locale: Language, now: number) {
  const { epoch, reports, archiveDays, floor, through } = s.data;
  // A link can age out without any new publication. Force replacement at
  // the first such midnight, even if this reader has had no new writes.
  const oldest = reports.at(-1);
  const until = oldest ? (Math.floor(oldest.published / DAY_MS) + archiveDays) * DAY_MS : 0;
  const scope = ['updates-v1', s.host, s.page, s.binding, locale, archiveDays];
  function sign(payload: string) {
    return createHmac('sha256', epoch)
      .update(JSON.stringify([...scope, payload]))
      .digest('base64url');
  }
  function encode(sequence: number, offset = -1, previousExpiry = 0) {
    // An intermediate page can still be holding reports removed on the
    // next page. Never extend their validity until replay is complete.
    const expiry = previousExpiry && until ? Math.min(previousExpiry, until) : previousExpiry || until;
    const payload = Buffer.from(JSON.stringify([sequence, expiry, offset])).toString('base64url');
    return payload + '.' + sign(payload);
  }
  function decode(token: string, snapshot: boolean) {
    const match = /^([a-zA-Z0-9_-]{1,128})\.([a-zA-Z0-9_-]{43})$/u.exec(token);
    if (!match || !timingSafeEqual(Buffer.from(sign(match[1]!)), Buffer.from(match[2]!))) return;
    const [sequence, expiry, offset] = JSON.parse(Buffer.from(match[1]!, 'base64url').toString()) as [
      number,
      number,
      number,
    ];
    if (sequence < floor || sequence > through || (expiry !== 0 && now >= expiry)) return;
    if (snapshot ? offset < 0 || offset > 512 : offset !== -1) return;
    return { sequence, offset, expiry };
  }
  return { encode, decode };
}

function reference(r: PublicReport, locale: Language) {
  return {
    report: r.id,
    revision: r.revision,
    event: r.event,
    published: formatUtc(Math.floor(r.published / 1000) * 1000),
    href: '/history?lang=' + locale + '&report=' + r.id,
  };
}

function firstAfter(changes: PublicChange[], sequence: number) {
  let low = 0,
    high = changes.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (changes[middle]!.sequence <= sequence) low = middle + 1;
    else high = middle;
  }
  return low;
}

// While the client pages a snapshot, new publications may push a suffix
// out of the count window. Keep the pinned order, excluding newer entries.
// Replacements and withdrawals can alter the prefix and require a reset.
function pinned(s: Published, sequence: number) {
  const { changes, through, reports } = s.data;
  if (through === sequence) return reports;
  const later = changes.slice(firstAfter(changes, sequence));
  if (!later.length || later.some((c) => c.action !== 'publish' && !c.evicted)) return;
  const added = new Set(later.map((c) => c.report));
  return reports.filter((r) => !added.has(r.id));
}

export function updates(s: Published, locale: Language, now: number, limit: number, query: URLSearchParams) {
  const { reports, through, changes } = s.data;
  const token = cursors(s, locale, now);
  const header = { version: '1.0', locale, through };
  const snapshot = (position: number, sequence = through, expiry = 0) =>
    '/v1/updates?lang=' + locale + '&limit=' + limit + '&snapshot=' + token.encode(sequence, position, expiry);
  const after = query.get('after');
  const replacement = query.get('snapshot');
  const value = after ?? replacement;
  const cursor = value === null ? undefined : token.decode(value, replacement !== null);
  if (value !== null && !cursor) return 410 as const;
  if (reports.some((r) => !r.translations[locale]?.trim())) return 503 as const;
  if (!cursor) return { ...header, snapshot: snapshot(0), next: token.encode(through) };
  if (replacement !== null) {
    const { offset: start, sequence } = cursor;
    const rows = pinned(s, sequence);
    if (!rows) return 410 as const;
    const more = start + limit < rows.length;
    return {
      ...header,
      through: sequence,
      reports: rows.slice(start, start + limit).map((r) => reference(r, locale)),
      more,
      ...(more ? { snapshot: snapshot(start + limit, sequence, cursor.expiry) } : {}),
      ...(!more && sequence !== through ? { catchUp: true } : {}),
    };
  }
  const active = new Map(reports.map((r) => [r.id, r]));
  const start = firstAfter(changes, cursor.sequence);
  const batch = changes.slice(start, start + limit);
  const events = [];
  for (const { report, sequence, revision, action, event } of batch) {
    if (action === 'remove') {
      events.push({ sequence, report, revision, action });
      continue;
    }
    const r = active.get(report);
    if (r && r.revision === revision && r.event === event) events.push({ sequence, action, ...reference(r, locale) });
  }
  // Advance over the entire examined range, including superseded entries.
  const more = start + batch.length < changes.length;
  const end = more ? batch.at(-1)!.sequence : through;
  return { ...header, through: end, events, next: token.encode(end, -1, more ? cursor.expiry : 0), more };
}
