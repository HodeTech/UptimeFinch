import { controls, decisions } from './subscribers/operations.ts';
import type { Hono } from 'hono';
import { escapeHtml as esc } from '../web/html.ts';
import { account, check, page, t, type Store } from './core.ts';
import type { Telemetry } from './telemetry.ts';

export function gauges(store: Store) {
  const { db, now } = store;
  const counts = db.get<Record<string, number>>(
    `SELECT
   (SELECT count(*) FROM maintenance_job WHERE state='held') maintenance_held,
   (SELECT count(*) FROM delivery_intent WHERE state='failed') subscriber_failed,
   (SELECT count(*) FROM delivery_intent WHERE state='uncertain') subscriber_uncertain,
   (SELECT count(*) FROM feedback WHERE matched=0) subscriber_quarantined,
   (SELECT count(*) FROM usage_entry WHERE accepted IS NOT NULL) subscriber_accepted,
   (SELECT count(*) FROM removal) subscriber_withdrawals,
   (SELECT count(*) FROM feedback WHERE kind='complaint' AND matched=1) subscriber_complaints,
   (SELECT count(*) FROM delivery_intent WHERE delivered IS NOT NULL) subscriber_delivered,
   MAX(0,coalesce((?-(SELECT min(created) FROM delivery_intent WHERE state IN ('held','pending','leased')))/1000,0)) subscriber_queue_seconds,
   MAX(0,coalesce((?-(SELECT min(started) FROM delivery_intent WHERE state='uncertain'))/1000,0)) subscriber_reconcile_seconds,
   MAX(0,coalesce((?-(SELECT min(received) FROM observation))/1000,0)) observation_retention_lag_seconds,
   MAX(0,coalesce((?-(SELECT min(slot) FROM m1_slot))/1000,0)) slot_retention_lag_seconds,
   (SELECT count(*) FROM letters WHERE state='queued') AS mail_queued,
   (SELECT count(*) FROM letters WHERE state='queued' AND attempts>0) AS mail_retrying,
   (SELECT count(*) FROM letters WHERE state='held' OR state='expired') AS mail_unconfirmed,
   (SELECT count(*) FROM pages WHERE state='active' AND dirty=1) AS publication_backlog,
   (SELECT count(*) FROM pages WHERE state='active' AND dirty=1 AND retry>0) AS publication_retrying,
   (SELECT count(*) FROM pages p JOIN platforms a ON a.domain=p.domain WHERE state='active' AND p.host IN (SELECT value FROM json_each(?)) AND a.until>? AND verified<=?) AS dns_stale,
   (SELECT count(*) FROM contacts WHERE closed IS NULL) AS inquiries_open,
   (SELECT count(*) FROM pages WHERE state='submitted') AS applications_open,
   MAX(0,COALESCE((?- (SELECT min(due) FROM letters WHERE state='queued'))/1000,0)) AS mail_lag_seconds,
   MAX(0,COALESCE((?- (SELECT min(opened) FROM contacts WHERE closed IS NULL))/1000,0)) AS oldest_inquiry_seconds`,
    [
      now,
      now,
      now - 7 * 86400000,
      now - 7 * 86400000,
      JSON.stringify(store.config.hosts ?? []),
      now,
      now - 86400000,
      now,
      now,
    ]
  )!;
  return counts;
}
export function diagnostics(admin: Hono, store: Store, m: Telemetry) {
  decisions(admin, store);
  admin.get('/diagnostics', (c) => {
    const user = account(c, store, 'admin'),
      tr = t(c);
    check(user.roles.includes('operations'), 403);
    const { rows, recent, gauges, revision } = m.dashboard();
    const labels: Record<string, string> = {
      subscriber_registry_hold: tr('Subscriber journal or sender on hold', 'Abonelik günlüğü veya gönderici beklemede'),
      maintenance_held: tr('Maintenance awaiting intervention', 'Müdahale bekleyen bakımlar'),
      subscriber_failed: tr('Failed submissions', 'Başarısız gönderimler'),
      subscriber_uncertain: tr('Uncertain submissions', 'Belirsiz gönderimler'),
      subscriber_quarantined: tr('Unmatched receipts', 'Eşleşmeyen makbuzlar'),
      subscriber_accepted: tr('Subscriber emails accepted', 'Kabul edilen abone iletileri'),
      subscriber_withdrawals: tr('Removal receipts', 'Çıkış makbuzları'),
      subscriber_complaints: tr('Subscriber complaints', 'Abone şikâyetleri'),
      subscriber_delivered: tr('Confirmed deliveries', 'Doğrulanmış teslimatlar'),
      subscriber_queue_seconds: tr('Oldest subscriber job (s)', 'En eski abone işi (sn)'),
      subscriber_reconcile_seconds: tr('Oldest unresolved submission (s)', 'En eski belirsiz gönderim (sn)'),
      slot_retention_lag_seconds: tr('Minute retention delay (s)', 'Dakika kaydı temizleme gecikmesi (sn)'),
      observation_retention_lag_seconds: tr('Observation retention delay (s)', 'Ölçüm temizleme gecikmesi (sn)'),
      mail_queued: tr('Queued messages', 'Sıradaki e-postalar'),
      mail_retrying: tr('Retrying messages', 'Yeniden denenen e-postalar'),
      mail_unconfirmed: tr('Unconfirmed messages', 'Teslimi belirsiz e-postalar'),
      publication_backlog: tr('Pending publications', 'Yayın bekleyenler'),
      publication_retrying: tr('Retrying publications', 'Yeniden denenen yayınlar'),
      dns_stale: tr('Overdue DNS checks', 'Geciken DNS kontrolleri'),
      inquiries_open: tr('Open inquiries', 'Açık iletiler'),
      applications_open: tr('Open applications', 'Açık başvurular'),
      mail_lag_seconds: tr('Mail delay (s)', 'Posta gecikmesi (sn)'),
      oldest_inquiry_seconds: tr('Oldest open inquiry (s)', 'En eski açık ileti (sn)'),
      rss_bytes: tr('Resident memory (bytes)', 'Yerleşik bellek (bayt)'),
      heap_bytes: tr('Heap in use (bytes)', 'Kullanılan öbek (bayt)'),
      cpu_seconds_total: tr('CPU time (s)', 'İşlemci süresi (sn)'),
      event_loop_p99_seconds: tr('Event loop p99 (s)', 'Olay döngüsü p99 (sn)'),
      event_loop_fraction: tr('Event loop utilization', 'Olay döngüsü kullanım oranı'),
    };
    const readings = Object.entries(gauges)
      .map(
        ([name, value]) =>
          `<section><small title="${esc(name)}">${esc(labels[name] ?? name)}</small><strong>${Number(value.toFixed(4))}</strong></section>`
      )
      .join('');
    const operations = rows
      .map(
        (r) =>
          `<article><strong>${esc(r.name)}</strong><p>${r.count} · ${tr('Mean', 'Ortalama')} ${r.average} ms · ${tr('Errors', 'Hata')} ${r.errors} · ${tr('Rejected', 'Ret')} ${r.rejected}</p></article>`
      )
      .join('');
    const noOperations = `<p>${tr('No requests recorded yet.', 'Henüz istek kaydı yok.')}</p>`;
    return c.html(
      page(
        c,
        'admin',
        tr('Service health', 'Sistem sağlığı'),
        controls(c, store, user) +
          (gauges.maintenance_held ? `<p role="alert">${tr('Review held maintenance in the affected page workspace.', 'Bekleyen bakımları ilgili sayfanın çalışma alanında inceleyin.')}</p>` : '') +
          `<p>${tr('Portal process since restart', 'Son başlatmadan itibaren panel süreci')} · ${esc(revision.slice(0, 12))}</p><section><h2>${tr('Recent errors, slow requests and rejections', 'Son hatalar, yavaş işlemler ve retler')}</h2><pre>${esc(recent.join('\n') || tr('No recent events', 'Yakın zamanda kaydedilen olay yok'))}</pre></section><div class="grid gauges">${readings}</div><section><h2>${tr('Requests and jobs', 'İstekler ve işler')}</h2>${operations || noOperations}</section>`,
        user
      )
    );
  });
}
