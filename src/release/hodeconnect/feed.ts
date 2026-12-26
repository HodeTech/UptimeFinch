import { check, type Store } from '../core.ts';
import type { Client, Message, Page } from './client.ts';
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
  failures: number;
  fault: string | null;
}
export function feed(store: Store, scope: string) {
  return store.db.get<Feed>('SELECT * FROM hc_feed WHERE scope=?', [scope])!;
}
export const inFlight = "('scheduled','queued','retry_wait','dispatching','unknown')";
function apply(store: Store, scope: string, m: Message) {
  const { db } = store;
  const job = db.get<Job>('SELECT * FROM hc_outbox WHERE scope=? AND message=?', [scope, m.id]);
  if (!job) return false;
  check(m.reference === job.id && Date.parse(m.expiresAt) === job.expires, 409);
  // A delayed complaint still has an effect even when the projection is newer.
  if (['bounced', 'complained', 'suppressed'].includes(m.state)) {
    db.run('INSERT OR IGNORE INTO hc_stop VALUES(?,?,?,?)', [scope, job.recipient, m.state, store.now]);
    db.run(
      `UPDATE hc_outbox SET cancel=1,due=? WHERE scope=? AND recipient=? AND (state='pending' OR state IN ${inFlight})`,
      [store.now, scope, job.recipient]
    );
  }
  if (m.revision === job.revision) check(m.state === job.state, 409);
  if (m.revision > job.revision)
    db.run(
      `UPDATE hc_outbox SET revision=?,state=?,admitted=?,payload=NULL,uncertain=0,
   due=?,authority=CASE WHEN ? IN ${inFlight} THEN authority END,lease=0,epoch=epoch+1
   WHERE id=?`,
      [m.revision, m.state, Date.parse(m.acceptedAt), store.now, m.state, job.id]
    );
  return true;
}
export function admit(store: Store, job: Job, m: Message) {
  const { db } = store;
  check(m.reference === job.id && Date.parse(m.expiresAt) === job.expires, 409);
  check(
    db.run('UPDATE hc_outbox SET message=?,reason=NULL WHERE id=? AND epoch=? AND message IS NULL', [
      m.id,
      job.id,
      job.epoch,
    ]).changes,
    409
  );
  apply(store, job.scope, m);
  const generation = feed(store, job.scope).generation;
  for (const row of db.all<{ pending: string }>(
    `SELECT pending FROM hc_event WHERE scope=? AND generation=? AND message=? AND pending IS NOT NULL`,
    [job.scope, generation, m.id]
  ))
    apply(store, job.scope, JSON.parse(row.pending));
  db.run('UPDATE hc_event SET pending=NULL WHERE scope=? AND generation=? AND message=? AND pending IS NOT NULL', [
    job.scope,
    generation,
    m.id,
  ]);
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
    db.run(`UPDATE hc_feed SET version=version+1,cursor=?,polled=?,lag=?,phase=? WHERE scope=?`, [
      page.nextCursor,
      now,
      lag,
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
export async function readFeed(store: Store, client: Client, prior: Feed) {
  const { scope, through } = prior;
  if (prior.phase !== 'status') return consume(store, prior, await client.events(prior.cursor ?? undefined));
  const job = store.db.get<Job>(
    'SELECT * FROM hc_outbox WHERE scope=? AND message IS NOT NULL AND message>? ORDER BY message LIMIT 1',
    [scope, through]
  );
  const message = job?.message ? await client.status(job.message) : undefined;
  return store.db.transaction(() => {
    if (!owns(store, prior)) return 'stale';
    if (job && message) updateStatus(store, job, message);
    store.db.run('UPDATE hc_feed SET version=version+1,through=?,phase=? WHERE scope=?', [
      job?.message ?? '',
      job ? 'status' : 'replay',
      scope,
    ]);
    return 'reconcile';
  });
}
