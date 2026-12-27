import { day, minute, type Store } from '../core.ts';
import { profiles, retentionDays } from './catalog.ts';
import { inFlight } from './feed.ts';

export function cleanMail(store: Store) {
  const { now, db } = store;
  db.run(
    `UPDATE hc_outbox SET state=CASE WHEN uncertain THEN 'review' ELSE 'stopped' END,
  reason='expired',authority=NULL,payload=NULL,intentKey=CASE WHEN uncertain THEN intentKey END,epoch=epoch+1 WHERE id IN
  (SELECT id FROM hc_outbox WHERE state='pending' AND coalesce(reason,'') NOT LIKE 'reconcile_%' AND lease<=? AND expires<=? AND (uncertain=0 OR expires<=?) LIMIT 200)`,
    [now, now, now - day]
  );
  db.run('DELETE FROM hc_cursor WHERE rowid IN (SELECT rowid FROM hc_cursor WHERE seen<? LIMIT 500)', [now - 8 * day]);
  db.run(
    'DELETE FROM hc_event WHERE rowid IN (SELECT rowid FROM hc_event WHERE seen<? AND pending IS NULL LIMIT 500)',
    [now - 8 * day]
  );
  // No further evidence reads are authoritative beyond the provider's
  // receipt window. Retire that work explicitly before aging out its mapping.
  db.run(`UPDATE hc_proof SET due=NULL WHERE job IN (
    SELECT p.job FROM hc_proof p JOIN hc_outbox j ON j.id=p.job
    WHERE p.due IS NOT NULL AND j.admitted<=? LIMIT 200)`, [now - retentionDays * day]);
  db.run(
    `DELETE FROM hc_outbox WHERE id IN (SELECT id FROM hc_outbox WHERE expires<? AND state NOT IN ${inFlight}
  AND coalesce(reason,'') NOT LIKE 'reconcile_%' AND coalesce(updated,expires)<? AND state NOT IN ('review','pending','submitted','delayed') AND NOT EXISTS (SELECT 1 FROM hc_proof p WHERE p.job=hc_outbox.id AND p.due IS NOT NULL)
  AND scope IN (SELECT scope FROM hc_feed WHERE phase='live' AND polled>? AND NOT backlog AND fault IS NULL) LIMIT 200)`,
    [now - 33 * day, now - 33 * day, now - minute]
  );
}
// Private operational references only. Provider errors, addresses and message data stay out of the portal.
export function mailIncidents(store: Store) {
  const rows = store.db.all<{ id: string; purpose: string; state: string; reason: string | null }>(
    `SELECT id,purpose,state,reason FROM hc_outbox WHERE state IN ('review','unknown') OR uncertain
      OR reason LIKE 'reconcile_%' OR (cancel AND state IN ${inFlight})
      OR (state IN ('delayed','submitted') AND admitted<?)
      ORDER BY created,id LIMIT 10`,
    [store.now - day]
  );
  return rows.map((row) => {
    const reason = [
      'reconcile_retention',
      'reconcile_missing',
      'reconcile_conflict',
      'policy_drift',
      'expired',
      'restore',
      'unresolved',
      'prior_api',
    ].includes(row.reason ?? '')
      ? row.reason
      : 'pending_review';
    const profile = profiles.find((p) => p === row.purpose) ?? 'mail';
    return profile + ' · ' + store.hash('mail-diagnostics', row.id).slice(0, 12) + ' · ' + reason;
  });
}
export function mailHealth(store: Store) {
  const { db, now } = store;
  const values: Record<string, number> = {};
  for (const profile of profiles) {
    const scope = store.config.hodeConnect?.[profile]?.scope;
    if (!scope) continue;
    const counts = db.get<Record<string, number>>(
      `SELECT
   count(*) FILTER(WHERE state IN ('submitted','delayed') AND admitted<?) overdue,
   count(*) FILTER(WHERE state='pending') pending,
   coalesce(max((?-created)/1000) FILTER(WHERE state='pending'),0) oldest_seconds,
   count(*) FILTER(WHERE state='review' OR reason LIKE 'reconcile_%' OR state='unknown' OR uncertain OR (cancel AND state IN ${inFlight})) unresolved,
   count(*) FILTER(WHERE state IN ('complained','suppressed','bounced')) suppressed,
   count(*) FILTER(WHERE admitted IS NOT NULL) admitted,
   count(*) FILTER(WHERE admitted IS NOT NULL AND classified) classified,
   count(*) FILTER(WHERE (state IN ('failed','bounced','complained','suppressed') OR state='stopped' AND reason NOT IN('ineligible','barrier','expired','prior_api','prior_closed','review_closed','restore')) AND updated>?) recent_failures,
   coalesce(max(max(0,(admitted-created)/1000)),0) max_admission_seconds,
   count(*) FILTER(WHERE submission IS NOT NULL) submissions,
   count(*) FILTER(WHERE state='delivered') delivered,
   count(*) FILTER(WHERE state IN ('failed','expired','stopped')) stopped,
   count(*) FILTER(WHERE cancel AND (state IN ${inFlight} OR uncertain)) cancelling,
   count(*) FILTER(WHERE state='cancelled' OR reason='barrier') cancelled,
   count(*) FILTER(WHERE state='unknown') unknown,
   count(*) FILTER(WHERE reason='classification' AND state='pending') classification_held,
   count(providerAcceptedAt) provider_evidence, count(deliveredAt) delivery_evidence,
   count(*) FILTER(WHERE proof_fault IS NOT NULL) evidence_errors
   FROM hc_outbox j LEFT JOIN
     (SELECT job,providerAcceptedAt,deliveredAt,fault proof_fault FROM hc_proof) p ON j.id=p.job
   WHERE j.scope=? AND j.purpose=?`,
      [now - day, now, now - 60 * minute, scope, profile]
    )!;
    const health = db.get<Record<string, number>>(
      `SELECT (phase<>'live' OR fault IS NOT NULL OR p.writeFault IS NOT NULL OR (p.lookupFault IS NOT NULL
         AND EXISTS(SELECT 1 FROM hc_outbox u WHERE u.scope=f.scope AND u.purpose=p.purpose AND u.uncertain AND u.state='pending'))
         OR controlFault IS NOT NULL OR cancelFault IS NOT NULL) held,
   p.acceptedTotal accepted_total,p.deliveredTotal delivered_total,p.syntheticDrops synthetic_drops_total,
   coalesce((?-polled)/1000, -1) feed_seconds,lag/1000 lag_seconds,coalesce((p.identityEnd-?)/1000,0) identity_seconds,
   coalesce(quotaRevision,0) quota_revision, coalesce(quotaMode='enforce',0) quota_enforced,
   coalesce(quotaMode='warn',0) quota_warning,
   coalesce(p.writeFault IN ('throttled','quota_exceeded'),0) rate_limited,
   (SELECT count(*) FROM hc_event e WHERE e.scope=f.scope AND e.pending IS NOT NULL AND e.seen<?) unmatched
   FROM hc_feed f JOIN hc_profile p USING(scope) WHERE f.scope=? AND p.purpose=?`,
      [now, now, now - minute, scope, profile]
    );
    for (const [k, v] of Object.entries({ ...counts, ...health })) values['hc_' + profile + '_' + k] = v;
    if (
      store.config.hodeConnect?.[profile]?.mode === 'drain' ||
      health?.unmatched ||
      counts.overdue || counts.evidence_errors ||
      (health && health.identity_seconds! < 3600)
    )
      values.hodeconnect_warning = 1;
    if (
      !health ||
      health.held ||
      health.identity_seconds! <= 0 ||
      counts.unresolved || counts.classification_held ||
      counts.recent_failures ||
      counts.oldest_seconds! >= (profile === 'accounts' ? 30 : 300) ||
      health.feed_seconds! < 0 ||
      health.feed_seconds! > 30 ||
      health.lag_seconds! > 60
    )
      values.hodeconnect_attention = 1;
  }
  const missing = db.all<{ scope: string; purpose: string | null }>(
    `SELECT DISTINCT scope,purpose FROM hc_outbox WHERE state IN ${inFlight} OR state IN ('pending','review','submitted','delayed')
   OR reason LIKE 'reconcile_%' UNION SELECT scope,NULL FROM hc_event WHERE pending IS NOT NULL`
  );
  if (missing.some((row) => !profiles.some((p) => (!row.purpose || p === row.purpose) && store.config.hodeConnect?.[p]?.scope === row.scope)))
    values.hodeconnect_attention = 1;
  if (Object.keys(values).length) {
    values.hodeconnect_attention ??= 0;
    values.hodeconnect_warning ??= 0;
  }
  return values;
}
