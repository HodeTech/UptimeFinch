// Standalone Node 22 consumer example. Run from a background job with an
// isolated local database. It imports neither the writer nor the reader.
import type { DatabaseSync } from 'node:sqlite';

interface Link {
  report: string;
  event: string;
  revision: number;
  published: string;
  href: string;
}
interface Checkpoint {
  reports: Link[];
  through: number;
  next: string;
  snapshot?: string;
}

type PollResult =
  | { state: 'ready'; reports: Link[]; through: number; waitSeconds: number }
  | { state: 'loading' | 'retry' | 'resync'; waitSeconds: number }
  | { state: 'stopped' };

type PollIssue = 'page' | 'reference' | 'timestamp' | 'cursor' | 'revision' | 'transport' | 'http';
class InvalidPage extends Error {
  constructor(readonly issue: PollIssue) {
    super('Invalid updates ' + issue);
  }
}
function valid(value: unknown, issue: PollIssue = 'page'): asserts value {
  if (!value) throw new InvalidPage(issue);
}
function position(value: unknown) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}
function reportId(value: unknown) {
  return typeof value === 'string' && /^r[a-f0-9]{32}$/u.test(value);
}

function link({ report, revision, event, href, published }: Link, locale: string): Link {
  valid(
    reportId(report) &&
      typeof event === 'string' &&
      /^e[a-f0-9]{32}$/u.test(event) &&
      position(revision) &&
      revision > 0,
    'reference'
  );
  valid(href === '/history?lang=' + locale + '&report=' + report, 'reference');
  valid(
    typeof published === 'string' &&
      /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/u.test(published) &&
      Number.isFinite(Date.parse(published)) &&
      new Date(published).toISOString() === published.slice(0, -1) + '.000Z',
    'timestamp'
  );
  // Persist no text or other fields, including on corrections.
  return { report, revision, event, href, published };
}

function cursor(value: unknown): string {
  valid(typeof value === 'string' && /^[A-Za-z0-9_.-]{1,256}$/u.test(value), 'cursor');
  return value;
}
function snapshot(path: unknown, locale: string) {
  valid(typeof path === 'string' && path.startsWith('/v1/updates?lang=' + locale + '&'));
  const url = new URL(path, 'https://example.test');
  valid(url.searchParams.size === 3 && !url.hash);
  const limit = Number(url.searchParams.get('limit'));
  const token = cursor(url.searchParams.get('snapshot'));
  valid(Number.isInteger(limit) && limit >= 1 && limit <= 50);
  return '/v1/updates?lang=' + locale + '&limit=' + limit + '&snapshot=' + token;
}

interface WirePage {
  version: string;
  locale: string;
  through: number;
  more: boolean;
  catchUp?: true;
  next: string;
  snapshot?: string;
  reports: Link[];
  events: (Link & { sequence: number; action: string })[];
}
function applyPage(prior: Checkpoint | null, page: WirePage, locale: string) {
  const { version, through, more } = page;
  valid(version === '1.0' && page.locale === locale && position(through));
  if (!prior) return { through, next: cursor(page.next), snapshot: snapshot(page.snapshot, locale), reports: [] };
  valid(typeof more === 'boolean');
  valid(page.catchUp === undefined || (prior.snapshot && !more && page.catchUp === true));
  const links = new Map(prior.reports.map((row) => [row.report, row]));
  if (prior.snapshot) {
    valid(through === prior.through && Array.isArray(page.reports) && page.reports.length <= 50);
    for (const item of page.reports) {
      valid(!links.has(item.report));
      links.set(item.report, link(item, locale));
    }
    const nextPage = more ? snapshot(page.snapshot, locale) : undefined;
    valid(!more || (page.reports.length > 0 && nextPage !== prior.snapshot));
    return { through, next: prior.next, snapshot: nextPage, reports: [...links.values()] };
  }
  valid(through >= prior.through && Array.isArray(page.events) && page.events.length <= 50);
  const next = cursor(page.next);
  valid(!more || (through > prior.through && next !== prior.next));
  let last = prior.through;
  for (const item of page.events) {
    valid(position(item.sequence) && item.sequence > last && item.sequence <= through);
    last = item.sequence;
    valid(
      position(item.revision) && reportId(item.report) && item.revision > (links.get(item.report)?.revision ?? 0),
      'revision'
    );
    if (item.action === 'remove') links.delete(item.report);
    else {
      valid(item.action === (item.revision === 1 ? 'publish' : 'correct'), 'revision');
      const previous = links.get(item.report);
      const replacement = link(item, locale);
      valid(
        !previous || (replacement.published === previous.published && replacement.event !== previous.event),
        'revision'
      );
      links.set(item.report, replacement);
    }
  }
  return { through, next, reports: [...links.values()] };
}

function nextPath(prior: Checkpoint | null, locale: string) {
  if (prior?.snapshot) return snapshot(prior.snapshot, locale);
  return '/v1/updates?lang=' + locale + (prior ? '&after=' + cursor(prior.next) : '');
}

function responsePage(prior: Checkpoint | null, page: WirePage, locale: string) {
  const state = applyPage(prior, page, locale);
  // During replay, additions may arrive before removals on later pages.
  valid(state.reports.length <= (prior && !prior.snapshot && page.more ? 1024 : 512));
  return state;
}

function retry(response: Response): PollResult {
  const delay = Number(response.headers.get('Retry-After'));
  return { state: 'retry', waitSeconds: position(delay) && delay > 0 ? delay : 30 };
}

// One response per call. Show only a ready result. Schedule the next call
// after waitSeconds, or stop if the feed is no longer enabled.
export async function pollUpdates(
  db: DatabaseSync,
  origin: string,
  locale: string,
  request: (r: Request) => Promise<Response>,
  onIssue?: (issue: PollIssue, status?: number) => void
): Promise<PollResult> {
  valid(new URL(origin).origin === origin && origin.startsWith('https://') && /^[a-z]{2}$/u.test(locale));
  db.exec(
    'CREATE TABLE IF NOT EXISTS polling(origin TEXT,locale TEXT,serial INTEGER,checkpoint TEXT,PRIMARY KEY(origin,locale))'
  );
  db.prepare("INSERT OR IGNORE INTO polling VALUES(?,?,0,'null')").run(origin, locale);
  const row = db.prepare('SELECT serial,checkpoint FROM polling WHERE origin=? AND locale=?').get(origin, locale)!;
  const prior = JSON.parse(String(row.checkpoint)) as Checkpoint | null;
  const path = nextPath(prior, locale);
  let response: Response;
  try {
    response = await request(
      new Request(new URL(path, origin), {
        redirect: 'error',
        credentials: 'omit',
        headers: { 'Cache-Control': 'no-store' },
        signal: AbortSignal.timeout(8000),
      })
    );
  } catch {
    onIssue?.('transport');
    return { state: 'retry', waitSeconds: 30 };
  }
  // A single conditional write commits an entire page with its cursor.
  // Late responses cannot overwrite a newer page or undo a withdrawal.
  const save = (data: Checkpoint | null) =>
    db
      .prepare('UPDATE polling SET checkpoint=?,serial=serial+1 WHERE origin=? AND locale=? AND serial=?')
      .run(JSON.stringify(data), origin, locale, row.serial!).changes === 1;
  if (response.status !== 200) {
    if (![403, 404, 410].includes(response.status)) {
      onIssue?.('http', response.status);
      return retry(response);
    }
    if (!save(null)) return { state: 'retry', waitSeconds: 1 };
    return response.status === 410 ? { state: 'resync', waitSeconds: 1 } : { state: 'stopped' };
  }
  let page: WirePage, state: Checkpoint;
  try {
    page = (await response.json()) as WirePage;
    state = responsePage(prior, page, locale);
  } catch (error) {
    // Expose only bounded categories. Never log the server body or cursor.
    onIssue?.(error instanceof InvalidPage ? error.issue : 'page');
    return { state: 'retry', waitSeconds: 30 };
  }
  if (!save(state)) return { state: 'retry', waitSeconds: 1 };
  if (state.snapshot || page.more || page.catchUp) return { state: 'loading', waitSeconds: 0.4 };
  return { state: 'ready', reports: state.reports, through: state.through, waitSeconds: 30 };
}
