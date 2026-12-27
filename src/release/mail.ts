import { current, failure, effect } from './telemetry.ts';
import { notifyStaff } from './contact.ts';
import type { Duty, Store } from './core.ts';
import { minute } from './core.ts';
interface Letter {
  id: string;
  kind: string;
  trace?: string;
  recipient: string;
  reference: string;
  payload: string;
  attempts: number;
  expires: number;
}
export type Delivery = (id: string, body: string) => Promise<'accepted' | 'retry' | 'held'>;
export function resend(key: string): Delivery {
  return async (id, body) => {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      body,
      signal: AbortSignal.timeout(10000),
      redirect: 'error',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key, 'Idempotency-Key': 'uf-' + id },
    });
    if (response.ok) {
      const receipt = (await response.json()) as { id?: string };
      return typeof receipt.id === 'string' && receipt.id.trim() ? 'accepted' : 'retry';
    }
    await response.body?.cancel();
    return response.status === 429 || response.status >= 500 ? 'retry' : 'held';
  };
}
function deliveryAllowed(store: Store, job: Letter, to: string, ticket?: { role: Duty }) {
  const { db } = store;
  if (job.kind === 'access') {
    const challenge = db.get<{ email: string; portal: string }>(
      'SELECT * FROM challenges WHERE digest=? AND expires>? AND attempts<7 AND enrollment IS NULL',
      [job.reference, store.now]
    );
    return challenge?.email === to && (challenge.portal === 'management' || !!store.person(to));
  }
  if (job.kind === 'decision') {
    return !!db.get(
      "SELECT 1 FROM pages a JOIN principals p ON a.owner=p.id WHERE p.email=? AND a.id=? AND a.state IN ('active','changes') AND a.decision=?",
      [to, job.reference.slice(0, 24), job.reference.slice(25)]
    );
  }
  return job.kind === 'contact' && !!ticket && store.person(to)?.roles.includes(ticket.role);
}
export async function deliver(store: Store, send: Delivery, preferAccess = true) {
  const { db } = store;
  const job = db.get<Letter>(
    `UPDATE letters SET attempts=attempts+1,due=? WHERE id=(SELECT id FROM letters WHERE state='queued' AND due<=? AND expires>? ORDER BY (kind='access')= ? DESC, due LIMIT 1) RETURNING *`,
    [store.now + minute, store.now, store.now, Number(preferAccess)]
  );
  if (!job) return 'idle';
  const trace = current();
  if (trace && job.trace && /^[a-f0-9-]{36}$/u.test(job.trace)) trace.parent = job.trace;
  effect(job.kind);
  let state = 'held';
  let payload = '',
    to = '';
  try {
    if (job.attempts <= 8) {
      payload = store.open('mail/' + job.id, job.payload);
      to = JSON.parse(payload).to[0];
    }
  } catch (e) {
    failure(e);
    payload = '';
  }
  if (!payload || !to || store.hash('recipient', to) !== job.recipient) {
    db.run("UPDATE letters SET state='held',payload=NULL WHERE id=? AND attempts=? AND state='queued'", [
      job.id,
      job.attempts,
    ]);
    return 'held';
  }
  const ticket = db.get<{ role: Duty }>('SELECT role FROM contacts WHERE id=? AND closed IS NULL', [job.reference]);
  if (!deliveryAllowed(store, job, to, ticket)) state = 'canceled';
  else {
    try {
      state = await send(job.id, payload);
    } catch (e) {
      failure(e);
      state = 'retry';
    }
  }
  const delay = minute * 2 ** job.attempts;
  if (state === 'retry') state = job.attempts < 8 && store.now + delay < job.expires ? 'queued' : 'held';
  return db.transaction(() => {
    const done = db.run(
      "UPDATE letters SET state=?,due=?,payload=CASE WHEN ?='queued' THEN payload ELSE NULL END WHERE id=? AND attempts=? AND state='queued' AND due>? AND expires>?",
      [state, store.now + delay, state, job.id, job.attempts, store.now, store.now]
    );
    if (!done.changes) return 'stale';
    if (state === 'canceled' && job.kind === 'contact' && ticket && !store.config.hodeConnect?.operations)
      notifyStaff(store, job.reference);
    return state;
  });
}
