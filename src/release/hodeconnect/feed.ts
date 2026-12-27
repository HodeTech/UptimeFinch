import { check, type Store } from '../core.ts';
import { AppError } from '../../lib/errors.ts';
import { MailError, type Client, type Message, type Page, type Receipt } from './client.ts';
import type { Job } from './intent.ts';

export interface Feed {
  scope: string;
  generation: number;
  version: number;
  phase: 'live' | 'status' | 'replay' | 'held';
  cursor: string | null;
  through: string;
  polled: number | null;
  retry: number;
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
  // A delayed complaint still has an effect even when the projection is newer.
  if (['bounced', 'complained', 'suppressed'].includes(m.state)) {
    db.run('INSERT OR IGNORE INTO hc_stop VALUES(?,?,?,?)', [scope, job.recipient, m.state, store.now]);
    db.run(
      `UPDATE hc_outbox SET cancel=1,due=? WHERE scope=? AND recipient=? AND (state='pending' OR state IN ${inFlight})`,
      [store.now, scope, job.recipient]
    );
  }
  // Prior generations may establish suppression, never a new revision floor.
  if (historical) return true;
  if (m.revision === job.revision) check(m.state === job.state, 409);
  if (m.revision > job.revision)
    db.run(
      `UPDATE hc_outbox SET revision=?,state=?,updated=?,payload=NULL,uncertain=0,
   due=?,authority=CASE WHEN ? IN ${inFlight} THEN authority END,lease=0,epoch=epoch+1
   WHERE id=?`,
      [m.revision, m.state, Date.parse(m.updatedAt), store.now, m.state, job.id]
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
  apply(store, job.scope, m);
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
export function consume(store: Store, prior: Feed, page: Page) {
  return store.db.transaction(() => {
    if (!owns(store, prior)) return 'stale';
    const { db, now } = store;
    const { scope, generation } = prior;
    check(!page.items.length || page.nextCursor !== prior.cursor, 409);
    let lag = 0;
    for (const event of page.items) {
      const m = event.message;
      lag = Math.max(lag, now - Date.parse(event.recordedAt));
      const added = db.run('INSERT OR IGNORE INTO hc_event VALUES(?,?,?,?,?,NULL)', [
        scope,
        generation,
        event.eventId,
        m.id,
        now,
      ]);
      if (!added.changes && prior.phase !== 'replay') continue;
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
    if (restore)
      db.run(
        `UPDATE hc_outbox SET cancel=1,payload=NULL,authority=NULL,reason='restore',
      intentKey=CASE WHEN attempts>0 THEN intentKey END,
      state=CASE WHEN message IS NOT NULL THEN state WHEN attempts=0 OR (state='stopped' AND uncertain=0 AND intentKey IS NULL) THEN 'stopped' ELSE 'review' END WHERE scope=? AND api=2`,
        [prior.scope]
      );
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
async function restoreReceipt(store: Store, client: Client, prior: Feed, job: Job) {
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
    if (!owns(store, prior)) return 'stale';
    if (!found) quarantine(store, job, 'missing');
    else if ('cancelled' in found)
      store.db.run("UPDATE hc_outbox SET state='stopped',reason='barrier',intentKey=NULL,uncertain=0 WHERE id=?", [
        job.id,
      ]);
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
export async function readFeed(store: Store, client: Client, prior: Feed) {
  const { scope, through } = prior;
  if (prior.phase !== 'status') return consume(store, prior, await client.events(prior.cursor ?? undefined));
  const missing = store.db.get<Job>(
    `SELECT * FROM hc_outbox WHERE scope=? AND api=2 AND message IS NULL AND intentKey IS NOT NULL AND attempts>0
    AND ((state='review' AND reason='restore') OR (state='pending' AND uncertain=1 AND coalesce(reason,'') NOT LIKE 'reconcile_%')) LIMIT 1`,
    [scope]
  );
  if (missing) return restoreReceipt(store, client, prior, missing);
  const job = store.db.get<Job>(
    'SELECT * FROM hc_outbox WHERE scope=? AND api=2 AND message IS NOT NULL AND message>? ORDER BY message LIMIT 1',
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
    if (!owns(store, prior)) return 'stale';
    if (job) {
      try {
        check(message, 409);
        updateStatus(store, job, message);
      } catch (error) {
        if (!(error instanceof AppError && error.status === 409)) throw error;
        quarantine(store, job, message ? 'conflict' : 'missing');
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

export function quarantine(store: Store, job: Job, reason: string) {
  store.db.run('UPDATE hc_outbox SET cancel=1,reason=?,lease=0,epoch=epoch+1 WHERE id=? AND epoch=?', [
    'reconcile_' + reason,
    job.id,
    job.epoch,
  ]);
}
