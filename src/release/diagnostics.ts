import { mailHealth, mailIncidents } from './hodeconnect/monitor.ts';
import { observedCutoff } from '../domain/m1/slot.ts';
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
   MAX(0,coalesce((?-(SELECT min(min(due,nextSlot+?)) FROM m1_cursor WHERE due IS NOT NULL))/1000,0)) evaluation_delay_seconds,
   count(*) FILTER (WHERE json_extract(r.source,'$.kind')='probe'
    AND json_extract(m.raw,'$.validVotes')<2) missing_probe_series,
   count(*) FILTER (WHERE json_extract(r.source,'$.kind')='traffic'
    AND json_extract(m.raw,'$.traffic.complete') IS NOT 1) missing_traffic_series,
   (SELECT count(*) FROM investigation WHERE closed IS NULL AND symptom='coverage') open_coverage_cases,
   (SELECT count(*) FROM letters WHERE state='queued') AS mail_queued,
   (SELECT count(*) FROM letters WHERE state='queued' AND attempts>0) AS mail_retrying,
   (SELECT count(*) FROM letters WHERE state='held' OR state='expired') AS mail_unconfirmed,
   (SELECT count(*) FROM pages WHERE state='active' AND dirty=1) AS publication_backlog,
   (SELECT count(*) FROM pages WHERE state='active' AND dirty=1 AND retry>0) AS publication_retrying,
   (SELECT count(*) FROM pages p JOIN platforms a ON a.domain=p.domain WHERE state='active' AND p.host IN (SELECT value FROM json_each(?)) AND a.until>? AND verified<=?) AS dns_stale,
   (SELECT count(*) FROM contacts WHERE closed IS NULL) AS inquiries_open,
   (SELECT count(*) FROM pages WHERE state='submitted') AS applications_open,
   MAX(0,COALESCE((?- (SELECT min(due) FROM letters WHERE state='queued'))/1000,0)) AS mail_lag_seconds,
   MAX(0,COALESCE((?- (SELECT min(opened) FROM contacts WHERE closed IS NULL))/1000,0)) AS oldest_inquiry_seconds
   FROM m1_cursor c INDEXED BY m1_schedule
   CROSS JOIN m1_minute m ON m.page=c.page AND m.binding=c.binding AND m.slot=c.nextSlot-60000
    AND m.method='M1' AND m.edition='observed' AND m.key<>'page'
   CROSS JOIN source_registration r ON r.page=c.page AND r.binding=c.binding AND r.key=m.key
    AND r.starts<=m.slot AND (r.ends IS NULL OR r.ends>m.slot) AND r.suspended=0
   WHERE c.due IS NOT NULL AND c.nextSlot-60000>=?`,
    [
      now,
      now,
      now - 7 * 86400000,
      now - 7 * 86400000,
      now,
      observedCutoff(0) + 1,
      JSON.stringify(store.config.hosts ?? []),
      now,
      now - 86400000,
      now,
      now,
      now - 4 * 60000,
    ]
  )!;
  return { ...counts, ...mailHealth(store) };
}
function priorities(values: Record<string, number>, tr: ReturnType<typeof t>) {
  const items: string[] = [];
  if (values.continuity_paused)
    items.push(
      tr(
        'Continuity is paused. Reconcile independent records before resuming writes.',
        'Süreklilik kilidi etkin. Yazma işlemlerini açmadan önce bağımsız kayıtları karşılaştırın.'
      )
    );
  else if (values.shared_hold)
    items.push(
      tr(
        'Planned maintenance is active. Customer access remains closed.',
        'Planlı bakım sürüyor. Müşteri erişimi kapalı.'
      )
    );
  else if (values.writes_paused)
    items.push(
      tr(
        'Writes are paused. Check the active release and the recovery log.',
        'Yazma işlemleri duraklatıldı. Etkin sürümü ve kurtarma kaydını kontrol edin.'
      )
    );
  if ((values.evaluation_delay_seconds ?? 0) >= 60)
    items.push(
      tr(
        'Monitoring is behind schedule. Check the evaluation worker and the latest completed minute.',
        'İzleme gecikti. Değerlendirme sürecini ve son tamamlanan dakikayı kontrol edin.'
      )
    );
  if (values.hodeconnect_attention)
    items.push(tr(
      'Email needs attention. Check HodeConnect credentials, the event reader and unresolved messages before resuming.',
      'E-posta gönderimini yeniden açmadan önce HodeConnect kimliklerini, olay takibini ve sonucu belirsiz iletileri kontrol edin.'
    ));
  if (values.missing_probe_series)
    items.push(
      tr(
        'A regional check is missing. Inspect both observers and their delivery queues.',
        'Bölgesel kontrol eksik. İki gözlemcinin durumunu ve iletim kuyruklarını kontrol edin.'
      )
    );
  if (values.hodeconnect_warning && !values.hodeconnect_attention)
    items.push(tr('Review paused sending, expiring credentials, unmatched events and late delivery receipts.',
      'Duraklatılan gönderimleri, süresi dolacak kimlikleri, eşleşmeyen olayları ve geciken teslim kayıtlarını kontrol edin.'));
  if (values.missing_traffic_series)
    items.push(
      tr(
        'A traffic minute is missing or incomplete. Check the exporter and delivery receipts.',
        'Trafik ölçümü eksik veya tamamlanmamış. Veri aktarımını ve teslim kayıtlarını kontrol edin.'
      )
    );
  if (values.open_coverage_cases)
    items.push(
      tr(
        'Coverage reviews are open across the platform. Ask monitoring duty to check low traffic and recovery before reporting an outage.',
        'Platform genelinde açık ölçüm incelemeleri var. Kesinti bildirmeden önce izleme sorumlusundan düşük trafik ve iyileşme durumunu kontrol etmesini isteyin.'
      )
    );
  if (values.publication_retrying || values.dns_stale)
    items.push(
      tr(
        'Check domain verification and compare the last publication from both networks.',
        'Alan adı doğrulamasını kontrol edin ve iki ağdan görünen son yayını karşılaştırın.'
      )
    );
  if (values.maintenance_held)
    items.push(
      tr(
        'Review held maintenance in the affected page workspace.',
        'Bekleyen bakımları ilgili sayfanın çalışma alanında inceleyin.'
      )
    );
  if (!items.length) return '';
  const list = items.map((item) => `<li>${esc(item)}</li>`).join('');
  return `<section class="notice"><h2>${tr('Review first', 'Önce kontrol edin')}</h2><ul>${list}</ul></section>`;
}

export function diagnostics(admin: Hono, store: Store, m: Telemetry) {
  decisions(admin, store);
  admin.get('/diagnostics', (c) => {
    const user = account(c, store, 'admin'),
      tr = t(c);
    check(user.roles.includes('operations'), 403);
    const { rows, recent, gauges, revision } = m.dashboard();
    const labels: Record<string, string> = {
      evaluation_delay_seconds: tr('Overdue evaluation (s)', 'Geciken değerlendirme (sn)'),
      missing_traffic_series: tr(
        'Incomplete traffic series in the latest observed minute',
        'Son ölçüm dakikasında verisi eksik trafik serileri'
      ),
      missing_probe_series: tr(
        'Checks missing a region in the latest observed minute',
        'Son ölçüm dakikasında bölge verisi eksik kontroller'
      ),
      open_coverage_cases: tr('Open coverage reviews', 'Açık ölçüm incelemeleri'),
      worker_failures_total: tr('Worker failures since restart', 'Son başlatmadan beri görev hataları'),
      writes_paused: tr('Writes paused', 'Yazma duraklatıldı'),
      continuity_paused: tr('Continuity hold', 'Süreklilik kilidi'),
      shared_hold: tr('Planned shared maintenance', 'Paylaşımlı ortamda planlı bakım'),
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
      hodeconnect_attention: tr('HodeConnect needs attention', 'HodeConnect kontrolü gerekli'),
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
    const switches = new Set(['writes_paused', 'shared_hold', 'continuity_paused', 'subscriber_registry_hold']);
    const channels = {
      accounts: tr('Access', 'Erişim'),
      operations: tr('Operations', 'İşlemler'),
      alerts: tr('Alerts', 'Uyarılar'),
      billing: tr('Billing', 'Faturalama'),
    };
    const incidents = mailIncidents(store);
    const stats = {
      overdue: tr('Receipt overdue by a day', 'Bir gündür teslim bilgisi yok'),
      accepted_total: tr('Accepted since migration', 'Geçişten beri kabul edilen'),
      delivered_total: tr('Delivered since migration', 'Geçişten beri teslim edilen'),
      synthetic_drops_total: tr('Non-test recipients blocked', 'Test dışı engellenen alıcılar'),
      pending: tr('Queued', 'Kuyrukta'),
      oldest_seconds: tr('Oldest job (s)', 'En eski iş (sn)'),
      unresolved: tr('Needs review', 'İnceleme bekleyen'),
      suppressed: tr('Suppressed', 'Engellenen'),
      classified: tr('Classified admissions', 'Türü kayıtlı kabuller'),
      admitted: tr('Recipient receipts', 'Alıcı kayıtları'),
      delivered: tr('Delivered', 'Ulaşan'),
      stopped: tr('Stopped', 'Durdurulan'),
      recent_failures: tr('Failures in last hour', 'Son saatte başarısız'),
      max_admission_seconds: tr('Longest acceptance (s)', 'En uzun kabul (sn)'),
      submissions: tr('Accepted submissions', 'Kabul edilen işler'),
      held: tr('On hold', 'Beklemede'),
      feed_seconds: tr('Last poll (s ago)', 'Son sorgu (sn önce)'),
      lag_seconds: tr('Event delay (s)', 'Olay gecikmesi (sn)'),
      identity_seconds: tr('Credential lifetime (s)', 'Kimliğin kalan süresi (sn)'),
      provider_evidence: tr('Provider acceptance times', 'Sağlayıcı kabul zamanı bulunan'),
      delivery_evidence: tr('Delivery times', 'Teslim zamanı bulunan'),
      evidence_errors: tr('Evidence unavailable', 'Kanıt alınamadı'),
      cancelling: tr('Cancellation requested', 'İptal istendi'),
      cancelled: tr('Cancelled', 'İptal edildi'),
      unknown: tr('Outcome unknown', 'Sonucu belirsiz'),
      classification_held: tr('Awaiting content permission', 'İçerik izni bekleyen'),
      quota_revision: tr('Quota revision', 'Kota sürümü'),
      quota_warning: tr('Quota in warning mode', 'Kota uyarı modunda'),
      quota_enforced: tr('Quota enforced', 'Kota uygulanıyor'),
      rate_limited: tr('Rate limited', 'Hız sınırı uygulandı'),
      unmatched: tr('Unmatched events', 'Eşleşmeyen olaylar'),
    };
    labels.hodeconnect_attention = tr('Email needs attention', 'E-posta kontrolü gerekli');
    labels.hodeconnect_warning = tr('Review email delivery', 'E-posta gönderimini inceleyin');
    switches.add('hodeconnect_warning');
    switches.add('hodeconnect_attention');
    for (const [profile, channel] of Object.entries(channels)) {
      for (const flag of ['held', 'quota_warning', 'quota_enforced', 'rate_limited'])
        switches.add('hc_' + profile + '_' + flag);
      for (const [key, label] of Object.entries(stats))
        labels['hc_' + profile + '_' + key] = channel + ' · ' + label;
    }
    const reading = (name: string, value: number) => {
      if (!switches.has(name)) return String(Number(value.toFixed(4)));
      return value ? tr('Yes', 'Evet') : tr('No', 'Hayır');
    };
    const readings = Object.entries(gauges)
      .map(
        ([name, value]) =>
          `<section><small title="${esc(name)}">${esc(labels[name] ?? name)}</small><strong>${reading(name, value)}</strong></section>`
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
        priorities(gauges, tr) +
          (incidents.length ? `<section><h2>${tr('Email review · oldest 10 jobs','E-posta incelemesi · en eski 10 iş')}</h2><pre>${esc(incidents.join('\n'))}</pre></section>` : '') +
          controls(c, store, user) +
          `<p>${tr('Portal process since restart', 'Son başlatmadan itibaren panel süreci')} · ${esc(revision.slice(0, 12))}</p><section><h2>${tr('Recent errors, slow requests and rejections', 'Son hatalar, yavaş işlemler ve retler')}</h2><pre>${esc(recent.join('\n') || tr('No recent events', 'Yakın zamanda kaydedilen olay yok'))}</pre></section><div class="grid gauges">${readings}</div><section><h2>${tr('Requests and jobs', 'İstekler ve işler')}</h2>${operations || noOperations}</section>`,
        user
      )
    );
  });
}
