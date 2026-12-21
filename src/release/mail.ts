import { notifyStaff } from './contact.ts';
import type { Duty, Store } from './core.ts';
import { minute } from './core.ts';
interface Letter {
  id: string;
  kind: string;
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
export async function deliver(store: Store, send: Delivery) {
  const { db } = store;
  const job = db.get<Letter>(
    `UPDATE letters SET attempts=attempts+1,due=? WHERE id=(SELECT id FROM letters WHERE state='queued' AND due<=? AND expires>? ORDER BY due LIMIT 1) RETURNING *`,
    [store.now + minute, store.now, store.now]
  );
  if (!job) return 'idle';
  let state = 'held';
  const payload = store.open('mail/' + job.id, job.payload);
  const [to] = JSON.parse(payload).to as string[];
  const ticket = db.get<{ role: Duty }>('SELECT role FROM contacts WHERE id=? AND closed IS NULL', [job.reference]);
  const challenge = db.get<{ email: string; portal: string }>(
    'SELECT * FROM challenges WHERE digest=? AND expires>? AND attempts<7 AND enrollment IS NULL',
    [job.reference, store.now]
  );
  const allowed =
    job.kind === 'access'
      ? challenge?.email === to && !!challenge && (challenge.portal === 'management' || !!store.person(to!))
      : job.kind === 'contact' && ticket && store.person(to!)?.roles.includes(ticket.role);
  if (!allowed) state = 'canceled';
  else {
    try {
      state = await send(job.id, payload);
    } catch {
      state = 'retry';
    }
  }
  const delay = minute * 2 ** job.attempts;
  if (state === 'retry') state = job.attempts < 8 && store.now + delay < job.expires ? 'queued' : 'held';
  db.transaction(() => {
    db.run(
      "UPDATE letters SET state=?,due=?,payload=CASE WHEN ?='queued' THEN payload ELSE NULL END WHERE id=? AND attempts=?",
      [state, store.now + delay, state, job.id, job.attempts]
    );
    if (state === 'canceled' && job.kind === 'contact' && ticket) notifyStaff(store, job.reference);
  });
  return state;
}
