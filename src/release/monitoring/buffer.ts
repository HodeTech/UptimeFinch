import { randomInt } from 'node:crypto';
import { validateObservationV1 } from '../../domain/contracts.ts';
import type { Region } from '../../domain/m1/types.ts';
import type { ObservationDelivery, ObservationReceiver } from '../../integrations/export-buffer.ts';
import { sha256Hex, randomToken } from '../../lib/crypto.ts';
import { parseStrictJson } from '../../lib/strict-json.ts';
import type { Store } from '../core.ts';

const lifetime = 15 * 60000;
const retries = [2000, 5000, 15000, 30000, 60000];

interface Pending {
  producer: string;
  event: string;
  predecessor: string | null;
  body: string;
  attempts: number;
  expires: number;
}

function expire(store: Store, page: string, binding: number) {
  const count = store.db.run('DELETE FROM observation_queue WHERE page=? AND binding=? AND expires<=?', [
    page,
    binding,
    store.now,
  ]).changes;
  if (count) store.event('system', 'observation_expired', JSON.stringify([page, binding, count]), 'monitoring', { page, binding });
}

// The sender owns this buffer. No request handler polls the receiver or waits
// for a delivery. Only the bounded v1 payload is saved, never the grant.
export function enqueueObservation(store: Store, page: string, binding: number, body: unknown) {
  const { db, now } = store;
  const raw = JSON.stringify(body);
  const event = validateObservationV1(parseStrictJson(raw, 8192), { nowMs: now });
  if (event.id === event.replaces) return false;
  const digest = sha256Hex(JSON.stringify(event));
  const scope = [page, binding];
  const key = [...scope, event.producer, event.id];
  return db.transaction(() => {
    expire(store, page, binding);
    const prior = db.get<{ digest: string }>(
      'SELECT digest FROM observation_queue WHERE page=? AND binding=? AND producer=? AND event=?',
      key
    );
    if (prior) return prior.digest === digest;
    const expires = Math.min(now, event.observedAt) + lifetime;
    if (expires <= now) {
      store.event('system', 'observation_expired', JSON.stringify(scope), 'monitoring', { page, binding });
      return false;
    }
    const { n } = db.get<{ n: number }>(
      'SELECT count(*) AS n FROM observation_queue WHERE page=? AND binding=?',
      scope
    )!;
    if (n >= 1800) {
      store.event('system', 'observation_overflow', JSON.stringify(scope), 'monitoring', { page, binding }, 'failed');
      // Do not evict an in-flight handoff or split a replacement chain.
      const evicted = db.run(
        `DELETE FROM observation_queue WHERE rowid=(
        SELECT q.rowid FROM observation_queue q WHERE q.page=? AND q.binding=? AND q.expires<=?
        AND (q.lease IS NULL OR q.due<=?) AND NOT(q.producer=? AND q.event=?)
        AND NOT EXISTS(SELECT 1 FROM observation_queue p WHERE q.page=p.page AND q.binding=p.binding
          AND p.producer=q.producer AND p.predecessor=q.event)
        ORDER BY q.expires,q.rowid LIMIT 1)`,
        [...scope, expires, now, event.producer, event.replaces ?? '']
      ).changes;
      if (!evicted) return false;
    }
    db.run(
      `INSERT INTO observation_queue(page,binding,producer,event,lane,slot,revision,predecessor,digest,body,expires,due)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        ...key,
        event.kind === 'traffic' ? 'traffic' : event.region,
        event.startAt,
        event.revision,
        event.replaces ?? null,
        digest,
        raw,
        expires,
        now,
      ]
    );
    return true;
  });
}

async function deliver(
  receiver: ObservationReceiver,
  pending: Pending,
  remaining: number
): Promise<ObservationDelivery> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<ObservationDelivery>((resolve) => {
      timer = setTimeout(
        () => {
          controller.abort();
          resolve({ status: 503 });
        },
        Math.min(2000, remaining)
      );
    });
    return await Promise.race([
      timeout,
      receiver({ idempotencyKey: pending.event, body: JSON.parse(pending.body), signal: controller.signal }),
    ]);
  } catch {
    return { status: 503 };
  } finally {
    clearTimeout(timer);
  }
}

// Apply identical predecessor eligibility to the cross-tenant scheduler
// and per-scope claim. Waiting on an older lease must consume no work seat.
export const dispatchable = `(q.predecessor IS NULL OR NOT EXISTS(SELECT 1 FROM observation_queue p WHERE q.page=p.page
          AND q.binding=p.binding AND q.producer=p.producer AND p.event=q.predecessor))`;

function classify(result: ObservationDelivery, id: string, predecessorQueued: boolean) {
  const { status, receipt } = result;
  const message = receipt as { id?: string; state?: string; error?: string } | undefined;
  if (status === 202 || status === 200) {
    const expected = status === 202 ? 'stored' : 'duplicate';
    return message?.id === id && message.state === expected ? 'ack' : 'retry';
  }
  // A predecessor may arrive while delivery is in flight. Otherwise the
  // sender has no earlier revision to submit and retries cannot repair it.
  if (status === 409 && message?.error === 'predecessor') return predecessorQueued ? 'retry' : 'reject';
  return status === 429 || status >= 500 ? 'retry' : 'reject';
}

function nextDelay(attempts: number, retryAfterMs?: number, random?: () => number) {
  const delay = retries[Math.min(attempts, retries.length - 1)]!;
  const maximum = delay / 5;
  const jitter = random ? Math.floor(maximum * Math.max(0, Math.min(1, random()))) : randomInt(maximum + 1);
  return Math.max(delay + jitter, Number.isFinite(retryAfterMs) ? retryAfterMs! : 0);
}

// Claim a bounded batch one request at a time. The lease prevents an expired
// attempt from overwriting a receipt obtained by a replacement dispatcher.
export async function flushObservations(
  store: Store,
  page: string,
  binding: number,
  lane: Region | 'traffic',
  receiver: ObservationReceiver,
  limit = 8,
  random?: () => number
) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new RangeError('Invalid observation batch');
  const { db } = store;
  const scope = [page, binding];
  let attempted = 0;
  while (attempted < limit && !store.onHold()) {
    const lease = randomToken();
    const pending = db.transaction(() => {
      expire(store, page, binding);
      return db.get<Pending>(
        `UPDATE observation_queue SET lease=?,due=? WHERE rowid=(
        SELECT q.rowid FROM observation_queue q WHERE q.page=? AND q.binding=? AND q.lane=? AND q.due<=?
        AND ${dispatchable}
        ORDER BY q.slot DESC,q.revision,q.rowid LIMIT 1)
        RETURNING producer,event,predecessor,body,expires,attempts`,
        [lease, store.now + 5000, ...scope, lane, store.now]
      );
    });
    if (!pending) break;
    attempted++;
    const result = await deliver(receiver, pending, pending.expires - store.now);
    const key = [...scope, pending.producer, pending.event, lease];
    db.transaction(() => {
      const predecessorQueued =
        result.status === 409 &&
        !!pending.predecessor &&
        !!db.get(
          'SELECT 1 FROM observation_queue WHERE page=? AND binding=? AND producer=? AND event=? AND expires>?',
          [...scope, pending.producer, pending.predecessor, store.now]
        );
      const action = classify(result, pending.event, predecessorQueued);
      if (action === 'retry' && store.now < pending.expires) {
        const wait = nextDelay(pending.attempts, result.retryAfterMs, random);
        db.run(
          `UPDATE observation_queue SET lease=NULL,attempts=attempts+1,due=?
          WHERE page=? AND binding=? AND producer=? AND event=? AND lease=?`,
          [Math.min(pending.expires, store.now + wait), ...key]
        );
      } else if (
        db.run('DELETE FROM observation_queue WHERE page=? AND binding=? AND producer=? AND event=? AND lease=?', key)
          .changes &&
        action !== 'ack'
      ) {
        store.event(
          pending.producer,
          action === 'reject' ? 'observation_rejected' : 'observation_expired',
          JSON.stringify(scope),
          'monitoring', { page, binding }, action === 'reject' ? 'rejected' : 'recorded'
        );
      }
    });
  }
  return attempted;
}
