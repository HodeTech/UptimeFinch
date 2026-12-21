import type { Hono } from 'hono';
import { escapeHtml as esc } from '../web/html.ts';
import { account, check, page, t, type Store } from './core.ts';
import type { Telemetry } from './telemetry.ts';

export function gauges(store: Store) {
  const { db, now } = store;
  const counts = db.get<Record<string, number>>(
    `SELECT
   (SELECT count(*) FROM letters WHERE state='queued') AS mail_queued,
   (SELECT count(*) FROM letters WHERE state='queued' AND attempts>0) AS mail_retrying,
   (SELECT count(*) FROM letters WHERE state='held' OR state='expired') AS mail_unconfirmed,
   (SELECT count(*) FROM pages WHERE dirty=1) AS publication_backlog,
   (SELECT count(*) FROM pages WHERE dirty=1 AND retry>0) AS publication_retrying,
   (SELECT count(*) FROM pages p JOIN platforms a ON a.domain=p.domain WHERE state='active' AND p.host IN (SELECT value FROM json_each(?)) AND a.until>? AND verified<=?) AS dns_stale,
   (SELECT count(*) FROM contacts WHERE closed IS NULL) AS inquiries_open,
   (SELECT count(*) FROM pages WHERE state='submitted') AS applications_open,
   MAX(0,COALESCE((?- (SELECT min(due) FROM letters WHERE state='queued'))/1000,0)) AS mail_lag_seconds,
   MAX(0,COALESCE((?- (SELECT min(opened) FROM contacts WHERE closed IS NULL))/1000,0)) AS oldest_inquiry_seconds`,
    [JSON.stringify(store.config.hosts ?? []), now, now - 86400000, now, now]
  )!;
  return counts;
}
export function diagnostics(admin: Hono, store: Store, m: Telemetry) {
  admin.get('/diagnostics', (c) => {
    const user = account(c, store, 'admin'),
      tr = t(c);
    check(user.roles.includes('operations'), 403);
    const { rows, recent, gauges, revision } = m.dashboard();
    const readings = Object.entries(gauges)
      .map(
        ([name, value]) => `<section><small>${esc(name)}</small><strong>${Number(value.toFixed(4))}</strong></section>`
      )
      .join('');
    const operations = rows
      .map(
        (r) =>
          `<article><strong>${esc(r.name)}</strong><p>${r.count} · ${tr('Mean', 'Ortalama')} ${r.average} ms · ${tr('Errors', 'Hata')} ${r.errors} · ${tr('Rejected', 'Ret')} ${r.rejected}</p></article>`
      )
      .join('');
    return c.html(
      page(
        c,
        'admin',
        tr('Service health', 'Sistem sağlığı'),
        `<p>${tr('Portal process since restart', 'Son başlatmadan itibaren panel süreci')} · ${esc(revision.slice(0, 12))}</p><section><h2>${tr('Recent errors, slow requests and rejections', 'Son hatalar, yavaş işlemler ve retler')}</h2><pre>${esc(recent.join('\n') || '—')}</pre></section><div class="grid">${readings}</div><section><h2>${tr('Requests and jobs', 'İstekler ve işler')}</h2>${operations}</section>`,
        user
      )
    );
  });
}
