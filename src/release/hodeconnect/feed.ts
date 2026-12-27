import { check, day, type Store } from '../core.ts';
import { AppError } from '../../lib/errors.ts';
import { MailError, type Client, type Message, type Page, type Receipt } from './client.ts';
import { registerProfile, type Job } from './intent.ts';
import { countDelivery, seekProof } from './proof.ts';

export interface Feed {
  scope: string;
  generation: number;
  version: number;
  phase: 'live' | 'status' | 'replay' | 'held';
  cursor: string | null;
  through: string;
  polled: number | null;
  retry: number;
  cancelRetry: number;
  cancelFailures: number;
  cancelFault: string | null;
  retentionDays: number;
  controlRetry: number;
  controlFault: string | null;
  controlFailures: number;
  writeRetry: number;
  writeFault: string | null;
  writeFailures: number;
  backlog: number;
  failures: number;
  fault: string | null;
}
export function feed(store: Store, scope: string) {
  return store.db.get<Feed>('SELECT * FROM hc_feed WHERE scope=?', [scope])!;
}
export const inFlight = "('scheduled','queued','retry_wait','dispatching','unknown')";
function apply(store: Store, scope: string, m: Message, historical = false) {
  const { db } = store;
  const job = db.get<Job>('SELECT * FROM hc_outbox WHERE scope=? AND api=2 AND message=?', [scope, m.id]);
  if (!job) return false;
  check(m.reference === job.id && Date.parse(m.expiresAt) === job.expires, 409);
  check(job.admitted === Date.parse(m.acceptedAt), 409);
  if (!historical && job.reason !== 'review_closed' && m.revision === job.revision) check(m.state === job.state, 409);
  // A delayed complaint still has an effect even when the projection is newer.
  if (['bounced', 'complained', 'suppressed'].includes(m.state)) {
    db.run(
      `INSERT INTO hc_stop VALUES(?,?,?,?)
      ON CONFLICT(scope,recipient) DO UPDATE SET reason=excluded.reason,at=excluded.at
      WHERE hc_stop.reason='bounced' AND excluded.reason<>'bounced'`,
      [scope, job.recipient, m.state, store.now]
    );
    db.run(
      `UPDATE hc_outbox SET cancel=1,due=? WHERE (scope=? OR ?) AND recipient=? AND (state='pending' OR state IN ${inFlight})`,
      [store.now, scope, Number(m.state !== 'bounced'), job.recipient]
    );
  }
  if (m.state === 'delivered' && job.reason !== 'review_closed') countDelivery(store, job);
  // Prior generations may establish suppression, never a new revision floor.
  if (historical) return true;
  if (job.reason === 'review_closed') return true;
  if (m.revision >= job.revision) {
    const dispatchRace = !!job.cancel && m.state !== job.state &&
      (m.state === 'dispatching' || (job.cancelCheck === 2 && ['queued', 'retry_wait', 'scheduled'].includes(m.state)));
    seekProof(store, job, m.state, dispatchRace);
  }
  if (m.revision > job.revision)
    db.run(
      `UPDATE hc_outbox SET revision=?,state=?,updated=?,payload=NULL,uncertain=0,
   due=?,authority=CASE WHEN ? IN ${inFlight} THEN authority END,lease=0,epoch=epoch+1
   WHERE id=?`,
      [m.revision, m.state, store.now, store.now, m.state, job.id]
    );
  return true;
}
export function admit(store: Store, job: Job, r: Receipt) {
  const { db } = store;
  const first = r.recipients[0];
  const m: Message = {
    id: first.messageId,
    reference: job.id,
    state: first.state,
    revision: first.revision,
    acceptedAt: r.acceptedAt,
    expiresAt: r.expiresAt,
    updatedAt: r.acceptedAt,
  };
  check(
    r.selection.senderProfile === job.purpose &&
      r.selection.resolvedLocale === job.locale &&
      Date.parse(r.expiresAt) === job.expires,
    409
  );
  const mismatch = r.selection.policyRevision !== job.policyRevision;
  check(
    db.run(
      `UPDATE hc_outbox SET submission=?,selection=?,recipientRole=?,recipientIndex=?,message=?,initial=?,admitted=?,
    cancel=max(cancel,?),reason=?,intentKey=NULL,result=NULL WHERE id=? AND epoch=? AND message IS NULL`,
      [
        r.id,
        JSON.stringify(r.selection),
        first.role,
        first.index,
        m.id,
        m.state,
        Date.parse(m.acceptedAt),
        Number(mismatch),
        mismatch ? 'policy_drift' : null,
        job.id,
        job.epoch,
      ]
    ).changes,
    409
  );
  if (mismatch && feed(store, job.scope).phase === 'live')
    db.run("UPDATE hc_feed SET phase='held',version=version+1 WHERE scope=?", [job.scope]);
  registerProfile(store, job.scope, job.purpose);
  db.run('UPDATE hc_profile SET acceptedTotal=acceptedTotal+1 WHERE scope=? AND purpose=?', [job.scope, job.purpose]);
  db.run('UPDATE hc_feed SET acceptedTotal=acceptedTotal+1 WHERE scope=?', [job.scope]);
  apply(store, job.scope, m);
  if (job.result) {
    const prior = JSON.parse(job.result);
    check(prior.id === r.id && prior.results[0].id === m.id, 409);
    updateStatus(store, { ...job, message: m.id }, prior.results[0]);
  }
  const generation = feed(store, job.scope).generation;
  for (const row of db.all<{ pending: string; generation: number }>(
    `SELECT pending,generation FROM hc_event WHERE scope=? AND generation<=? AND message=? AND pending IS NOT NULL`,
    [job.scope, generation, m.id]
  ))
    apply(store, job.scope, JSON.parse(row.pending), row.generation < generation);
  db.run(
    'UPDATE hc_event SET pending=NULL WHERE scope=? AND generation<=? AND message=? AND pending IS NOT NULL',
    [job.scope, generation, m.id]
  );
}
function owns(store: Store, prior: Feed) {
  const current = feed(store, prior.scope);
  return (
    current.generation === prior.generation && current.version === prior.version && current.phase === prior.phase
  );
}
function messageFields(m: Message) {
  return [m.id, m.reference, m.acceptedAt, m.updatedAt, m.expiresAt, m.revision, m.state];
}
function recordEvent(store: Store, prior: Feed, event: Page['items'][number]) {
  const { db } = store;
  const { message, eventId, kind, recordedAt } = event;
  const fingerprint = store.hash('hc-event', JSON.stringify([kind, recordedAt, ...messageFields(message)]));
  const key = [prior.scope, prior.generation, eventId];
  if (db.run('INSERT OR IGNORE INTO hc_event VALUES(?,?,?,?,?,NULL,?)', [...key, message.id, store.now, fingerprint]).changes) return true;
  const old = db.get<{ message: string; pending: string | null; fingerprint: string | null }>(
    'SELECT message,pending,fingerprint FROM hc_event WHERE scope=? AND generation=? AND event=?', key)!;
  check(old.message === message.id, 409);
  if (old.fingerprint) check(old.fingerprint === fingerprint, 409);
  else {
    if (old.pending) check(JSON.stringify(messageFields(JSON.parse(old.pending))) === JSON.stringify(messageFields(message)), 409);
    db.run('UPDATE hc_event SET fingerprint=? WHERE scope=? AND generation=? AND event=?', [fingerprint, ...key]);
  }
  return false;
}
export function consume(store: Store, prior: Feed, page: Page) {
  return store.db.transaction(() => {
    if (!owns(store, prior)) return 'stale';
    const { db, now } = store;
    const { scope, generation } = prior;
    check(!page.items.length || page.nextCursor !== prior.cursor, 409);
    if (page.nextCursor !== prior.cursor) {
      if (prior.cursor) db.run('INSERT OR IGNORE INTO hc_cursor VALUES(?,?,?)',
        [scope, store.hash('hc-cursor', prior.cursor), now]);
      const digest = store.hash('hc-cursor', page.nextCursor);
      const added = db.run('INSERT OR IGNORE INTO hc_cursor(scope,digest,seen) VALUES(?,?,?)', [scope, digest, now]);
      check(added.changes || !page.items.length, 409);
    }
    let lag = 0;
    for (const event of page.items) {
      const m = event.message;
      lag = Math.max(lag, now - Date.parse(event.recordedAt));
      if (!recordEvent(store, prior, event) && prior.phase !== 'replay') continue;
      if (!apply(store, scope, m)) {
        db.run('UPDATE hc_event SET pending=? WHERE scope=? AND generation=? AND event=?', [
          JSON.stringify(m),
          scope,
          generation,
          event.eventId,
        ]);
      }
    }
    db.run(`UPDATE hc_feed SET version=version+1,cursor=?,polled=?,lag=?,backlog=?,phase=? WHERE scope=?`, [
      page.nextCursor,
      now,
      lag,
      Number(page.items.length === 50),
      prior.phase === 'replay' && !page.items.length ? 'held' : prior.phase,
      scope,
    ]);
    return page.items.length ? 'events' : 'empty';
  });
}
export function recoverFeed(store: Store, prior: Feed, restore = false) {
  store.db.transaction(() => {
    if (!owns(store, prior)) return;
    const { db } = store;
    db.run(
      `UPDATE hc_feed SET generation=generation+?,version=version+1,cursor=NULL,phase='status',through='',polled=NULL WHERE scope=?`,
      [Number(restore), prior.scope]
    );
    db.run('DELETE FROM hc_cursor WHERE scope=?', [prior.scope]);
    if (restore) {
      db.run('DELETE FROM hc_proof WHERE scope=?', [prior.scope]);
      db.run(`UPDATE hc_profile SET writeRetry=0,writeFailures=0,writeFault=NULL,identityEnd=NULL,
        lookupRetry=0,lookupFailures=0,lookupFault=NULL WHERE scope=?`, [prior.scope]);
      db.run(
        `UPDATE hc_feed SET lag=0,retry=0,failures=0,fault=NULL,identityEnd=NULL,
       backlog=0,writeRetry=0,writeFailures=0,writeFault=NULL,quotaRevision=NULL,quotaMode=NULL,
       controlRetry=0,controlFault=NULL,controlFailures=0,cancelRetry=0,cancelFault=NULL,cancelFailures=0 WHERE scope=?`,
        [prior.scope]
      );
      db.run(
        `UPDATE hc_outbox SET cancel=1,payload=NULL,authority=NULL,reason=CASE WHEN reason LIKE 'reconcile_%' OR reason='review_closed' THEN reason ELSE 'restore' END,
      cancelCheck=0,result=NULL,due=0,
      intentKey=CASE WHEN attempts>0 THEN intentKey END,
      state=CASE WHEN message IS NOT NULL THEN state WHEN attempts=0 OR (state='stopped' AND uncertain=0 AND intentKey IS NULL) THEN 'stopped' ELSE 'review' END WHERE scope=? AND api=2`,
        [prior.scope]
      );
    }
    // A late submit response cannot commit behind the recovery scan.
    db.run(
      `UPDATE hc_outbox SET epoch=epoch+1,lease=0,revision=CASE WHEN ? THEN 0 ELSE revision END WHERE scope=?`,
      [Number(restore), prior.scope]
    );
  });
}
export function updateStatus(store: Store, job: Job, message: Message) {
  check(job.message === message.id, 409);
  check(apply(store, job.scope, message), 409);
}
// Restore has erased the body. A read by the original key must match the surviving
// fixed single-recipient mapping. Never turn a lookup miss into a fresh admission.
async function restoreReceipt(store: Store, client: Client, prior: Feed, job: Job, permitted: () => boolean) {
  const key = store.open('hc-key/' + job.id, job.intentKey!);
  check(store.hash('hc-key', key) === job.keyHash);
  let receipt;
  try {
    receipt = await client.lookup(key, { purpose: job.purpose, locale: job.locale, expires: job.expires });
  } catch (e) {
    if (!(e instanceof MailError && e.status === 404 && e.code === 'missing')) throw e;
  }
  const found = receipt;
  return store.db.transaction(() => {
    if (
      !permitted() ||
      !owns(store, prior) ||
      !store.db.get('SELECT 1 FROM hc_outbox WHERE id=? AND epoch=?', [job.id, job.epoch])
    )
      return 'stale';
    if (!found) quarantine(store, job, 'missing');
    else if ('cancelled' in found)
      store.db.run(
        `UPDATE hc_outbox SET state='stopped',reason='barrier',cancel=1,lease=0,epoch=epoch+1,
        updated=?,payload=NULL,authority=NULL,intentKey=NULL,result=NULL,uncertain=0 WHERE id=? AND epoch=?`,
        [store.now, job.id, job.epoch]
      );
    else {
      try {
        store.db.transaction(() => admit(store, job, found));
      } catch (error) {
        if (!(error instanceof AppError && error.status === 409)) throw error;
        quarantine(store, job, 'conflict');
      }
    }
    store.db.run('UPDATE hc_feed SET version=version+1 WHERE scope=?', [prior.scope]);
    return 'reconcile';
  });
}
export async function readFeed(store: Store, client: Client, prior: Feed, permitted: () => boolean = () => true) {
  const { scope, through } = prior;
  if (prior.phase !== 'status') {
    const page = await client.events(prior.cursor ?? undefined);
    return permitted() ? consume(store, prior, page) : 'stale';
  }
  const missing = store.db.get<Job>(
    `SELECT * FROM hc_outbox WHERE scope=? AND api=2 AND message IS NULL AND intentKey IS NOT NULL AND attempts>0
    AND ((state='review' AND reason='restore') OR (state='pending' AND uncertain=1 AND coalesce(reason,'') NOT LIKE 'reconcile_%')) LIMIT 1`,
    [scope]
  );
  if (missing) return restoreReceipt(store, client, prior, missing, permitted);
  const job = store.db.get<Job>(
    "SELECT * FROM hc_outbox WHERE scope=? AND api=2 AND message IS NOT NULL AND reason IS NOT 'review_closed' AND message>? ORDER BY message LIMIT 1",
    [scope, through]
  );
  let message: Message | undefined;
  if (job?.message)
    try {
      message = await client.status(job.message);
    } catch (error) {
      if (!(error instanceof MailError && error.status === 404 && error.code === 'missing')) throw error;
    }
  return store.db.transaction(() => {
    if (!permitted() || !owns(store, prior)) return 'stale';
    if (job) {
      if (!store.db.get('SELECT 1 FROM hc_outbox WHERE id=? AND epoch=?', [job.id, job.epoch])) return 'stale';
      try {
        check(message, 409);
        updateStatus(store, job, message);
      } catch (error) {
        if (!(error instanceof AppError && error.status === 409)) throw error;
        quarantine(store, job, message ? 'conflict' : missingReason(store, prior, job));
      }
    }
    store.db.run('UPDATE hc_feed SET version=version+1,through=?,phase=? WHERE scope=?', [
      job?.message ?? '',
      job ? 'status' : 'replay',
      scope,
    ]);
    return 'reconcile';
  });
}

function missingReason(store: Store, prior: Feed, job: Job) {
  const terminal = ['delivered', 'bounced', 'complained', 'suppressed', 'failed', 'expired', 'cancelled'].includes(
    job.state
  );
  const through = Math.max(job.expires, job.updated ?? 0, job.admitted ?? 0) + prior.retentionDays * day;
  return terminal && through <= store.now ? 'retention' : 'missing';
}

export function quarantine(store: Store, job: Job, reason: string) {
  store.db.run(
    `UPDATE hc_outbox SET cancel=1,reason=?,lease=0,epoch=epoch+1,payload=NULL,authority=NULL,
    state=CASE WHEN message IS NULL THEN 'review' ELSE state END WHERE id=? AND epoch=?`,
    ['reconcile_' + reason, job.id, job.epoch]
  );
}
