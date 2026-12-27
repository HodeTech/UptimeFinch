import { day, minute, type Store } from '../core.ts';
import { profiles } from './catalog.ts';
import { inFlight } from './feed.ts';

export function cleanMail(store: Store) {
  const { now, db } = store;
  db.run(
    `UPDATE hc_outbox SET state=CASE WHEN uncertain THEN 'review' ELSE 'stopped' END,
  reason='expired',authority=NULL,payload=NULL,intentKey=CASE WHEN uncertain THEN intentKey END,epoch=epoch+1 WHERE id IN
  (SELECT id FROM hc_outbox WHERE state='pending' AND lease<=? AND expires<=? AND (uncertain=0 OR expires<=?) LIMIT 200)`,
    [now, now, now - day]
  );
  db.run(
    'DELETE FROM hc_event WHERE rowid IN (SELECT rowid FROM hc_event WHERE seen<? AND pending IS NULL LIMIT 500)',
    [now - 8 * day]
  );
  db.run(
    `DELETE FROM hc_outbox WHERE id IN (SELECT id FROM hc_outbox WHERE expires<? AND state NOT IN ${inFlight}
  AND coalesce(updated,expires)<? AND state NOT IN ('review','pending','submitted','delayed') AND scope IN (SELECT scope FROM hc_feed WHERE phase='live' AND polled>?) LIMIT 200)`,
    [now - 33 * day, now - 33 * day, now - minute]
  );
}
export function mailHealth(store: Store) {
  const { db, now } = store;
  const values: Record<string, number> = {};
  for (const profile of profiles) {
    const scope = store.config.hodeConnect?.[profile]?.scope;
    if (!scope) continue;
    const counts = db.get<Record<string, number>>(
      `SELECT
   count(*) FILTER(WHERE state='pending') pending,
   coalesce(max((?-created)/1000) FILTER(WHERE state='pending'),0) oldest_seconds,
   count(*) FILTER(WHERE state='review' OR reason LIKE 'reconcile_%' OR state='unknown' OR uncertain OR (cancel AND state IN ${inFlight})) unresolved,
   count(*) FILTER(WHERE state IN ('complained','suppressed','bounced')) suppressed,
   count(*) FILTER(WHERE admitted IS NOT NULL) admitted,
   count(*) FILTER(WHERE (state IN ('failed','bounced','complained','suppressed') OR state='stopped' AND reason NOT IN('ineligible','barrier','expired','prior_api','restore')) AND updated>?) recent_failures,
   coalesce(max(max(0,(admitted-created)/1000)),0) max_admission_seconds,
   count(*) FILTER(WHERE submission IS NOT NULL) submissions,
   count(*) FILTER(WHERE state='delivered') delivered,
   count(*) FILTER(WHERE state IN ('failed','expired','stopped')) stopped
   FROM hc_outbox WHERE scope=?`,
      [now, now - 60 * minute, scope]
    )!;
    const health = db.get<Record<string, number>>(
      `SELECT (phase<>'live' OR fault IS NOT NULL OR writeFault IS NOT NULL OR controlFault IS NOT NULL) held,
   coalesce((?-polled)/1000, -1) feed_seconds,lag/1000 lag_seconds,coalesce((identityEnd-?)/1000,0) identity_seconds,
   (SELECT count(*) FROM hc_event e WHERE e.scope=f.scope AND e.pending IS NOT NULL AND e.seen<?) unmatched
   FROM hc_feed f WHERE scope=?`,
      [now, now, now - minute, scope]
    );
    for (const [k, v] of Object.entries({ ...counts, ...health })) values['hc_' + profile + '_' + k] = v;
    if (
      !health ||
      health.held ||
      health.unmatched ||
      counts.unresolved ||
      counts.recent_failures ||
      counts.oldest_seconds! >= (profile === 'accounts' ? 30 : 300) ||
      health.feed_seconds! < 0 ||
      health.feed_seconds! > 30 ||
      health.lag_seconds! > 60 ||
      health.identity_seconds! < 3600
    )
      values.hodeconnect_attention = 1;
  }
  const missing = db.all<{ scope: string }>(
    `SELECT DISTINCT scope FROM hc_outbox WHERE state IN ${inFlight} OR state IN ('pending','review','submitted','delayed')
   OR reason LIKE 'reconcile_%' UNION SELECT scope FROM hc_event WHERE pending IS NOT NULL`
  );
  if (missing.some((row) => !profiles.some((p) => store.config.hodeConnect?.[p]?.scope === row.scope)))
    values.hodeconnect_attention = 1;
  if (Object.keys(values).length) values.hodeconnect_attention ??= 0;
  return values;
}
