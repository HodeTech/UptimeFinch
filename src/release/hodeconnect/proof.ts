import { day, minute, type Store } from '../core.ts';
import { MailError, sessionFailure, type Client, type Delivery } from './client.ts';
import { retentionDays } from './catalog.ts';
import type { Job } from './intent.ts';

// A delivery fact can arrive through either endpoint, even after a complaint.
// Count the business effect once, independently of the revision and generation.
export function countDelivery(store: Store, job: Job) {
  const { db } = store;
  if (!db.run('UPDATE hc_outbox SET everDelivered=1 WHERE id=? AND everDelivered=0', [job.id]).changes) return;
  db.run('UPDATE hc_feed SET deliveredTotal=deliveredTotal+1 WHERE scope=?', [job.scope]);
  db.run('UPDATE hc_profile SET deliveredTotal=deliveredTotal+1 WHERE scope=? AND purpose=?', [job.scope, job.purpose]);
}

const tracked = new Set(['submitted', 'delayed', 'delivered', 'unknown', 'bounced', 'complained']);
export function seekProof(store: Store, job: Job, state: string, immediate = false) {
  if (!immediate && !tracked.has(state) && !(job.cancel && state === 'cancelled')) return;
  store.db.run(
    `INSERT INTO hc_proof(job,scope,generation,due)
     SELECT ?,scope,generation,? FROM hc_feed WHERE scope=?
     ON CONFLICT(job) DO UPDATE SET due=excluded.due
       WHERE hc_proof.fault IS NULL AND ? AND hc_proof.attempts < 12`,
    [job.id, store.now, job.scope, Number(immediate || state !== job.state)]
  );
}

interface Pending extends Job {
  generation: number;
  proofAttempts: number;
  providerAcceptedAt: number | null;
  deliveredAt: number | null;
  cancellationRequested: number;
}

const readable = "(f.phase='live' OR (f.phase='held' AND j.reason='policy_drift' AND j.cancel=1))";
function pending(store: Store, scope: string) {
  return store.db.get<Pending>(
    `SELECT j.*,p.generation,p.attempts proofAttempts,p.providerAcceptedAt,p.deliveredAt,p.cancellationRequested
     FROM hc_proof p INDEXED BY hc_proof_due JOIN hc_outbox j ON j.id=p.job AND j.scope=p.scope
     JOIN hc_feed f ON f.scope=p.scope AND f.generation=p.generation
     WHERE p.scope=? AND p.due<=? AND j.admitted>? AND ${readable} AND j.message IS NOT NULL
     AND j.reason IS NOT 'review_closed' AND coalesce(j.reason,'') NOT LIKE 'reconcile_%'
     ORDER BY p.due LIMIT 1`,
    [scope, store.now, store.now - retentionDays * day]
  );
}

function nextRead(store: Store, job: Pending, minimum = 0) {
  // Leave room for an independent fact after an extended feedback outage.
  const later = [day, 7 * day, 20 * day];
  const delay = Math.max(minimum, later[job.proofAttempts - 8] ?? 2 ** job.proofAttempts * minute);
  const due = store.now + delay;
  return job.proofAttempts < 11 && due < job.admitted! + retentionDays * day ? due : null;
}

// No status revision on this endpoint. Never advance the status projection here.
function record(store: Store, job: Pending, proof: Delivery) {
  const provider = proof.providerAcceptedAt ? Date.parse(proof.providerAcceptedAt) : job.providerAcceptedAt;
  const delivered = proof.deliveredAt ? Date.parse(proof.deliveredAt) : job.deliveredAt;
  const requested = proof.cancellationRequested || !!job.cancellationRequested;
  const complete = (provider !== null && delivered !== null) || proof.state === 'cancelled';
  store.db.run(
    `UPDATE hc_proof SET state=?,cancellationRequested=?,providerAcceptedAt=?,deliveredAt=?,
      fault=NULL,attempts=attempts+1,due=? WHERE job=?`,
    [proof.state, Number(requested), provider, delivered, complete ? null : nextRead(store, job), job.id]
  );
  if (delivered !== null) countDelivery(store, job);
  if (requested)
    store.db.run('UPDATE hc_outbox SET cancel=1,cancelCheck=2 WHERE id=?', [job.id]);
  else if (job.cancel && job.cancelCheck === 2 && ['queued', 'scheduled', 'retry_wait'].includes(proof.state))
    store.db.run('UPDATE hc_outbox SET cancelCheck=0,due=max(due,?) WHERE id=?', [store.now + 15000, job.id]);
}

export async function readProof(store: Store, scope: string, connect: () => Promise<Client>, permitted: () => boolean) {
  if (!permitted()) return 'idle';
  const job = pending(store, scope);
  if (!job) return 'idle';
  const current = () => permitted() && store.db.get(
    `SELECT 1 FROM hc_proof p JOIN hc_feed f USING(scope,generation) JOIN hc_outbox j ON j.id=p.job
     WHERE p.job=? AND p.generation=? AND j.epoch=? AND p.attempts=? AND ${readable}`,
    [job.id, job.generation, job.epoch, job.proofAttempts]
  );
  try {
    const client = await connect();
    if (!current()) return 'stale';
    const value = await client.delivery(job.message!);
    if (!current()) return 'stale';
    store.db.transaction(() => record(store, job, value));
    return 'evidence';
  } catch (err) {
    return proofFailure(store, job, err, !!current());
  }
}

function proofFailure(store: Store, job: Pending, err: unknown, fresh: boolean) {
  if (!fresh && sessionFailure(err)) throw err;
  if (!fresh) return 'stale';
  const error = err instanceof MailError ? err : new MailError();
  const due = error.status === 404 ? null : nextRead(store, job, error.retry);
  store.db.run('UPDATE hc_proof SET fault=?,attempts=attempts+1,due=? WHERE job=?', [error.code, due, job.id]);
  if (sessionFailure(error)) throw error;
  return 'failed';
}
