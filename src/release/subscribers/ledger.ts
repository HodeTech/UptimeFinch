import { randomInt } from 'node:crypto';
import { PLANS, type Plan } from '../../domain/plans.ts';
import { randomToken, sha256Hex } from '../../lib/crypto.ts';
import { check, compareEntries, day, minute, type Store } from '../core.ts';
import { continuity, cancel, senderIdentity, guarded, type Journal } from './journal.ts';

export interface Intent {
  id: string;
  page: string;
  domain: string;
  binding: number;
  generation: string | null;
  challenge: string | null;
  seq: number | null;
  report: number | null;
  eligibleKeys: string;
  created: number;
  state: string;
  reason: string | null;
  token: string;
  attempts: number;
  started: number | null;
  lease: number;
  expires: number;
  sender: string;
  target: string;
  providerId: string | null;
  accepted: number | null;
  delivered: number | null;
  canceled: number | null;
}
export const period = (at: number) => new Date(at).toISOString().slice(0, 7);
export function acceptedUsage(store: Store, domain: string, month: string) {
  const { accepted } = store.db.get<{ accepted: number }>(
    'SELECT count(*) accepted FROM usage_entry WHERE domain=? AND period=? AND accepted IS NOT NULL',
    [domain, month]
  )!;
  return { domain, period: month, accepted };
}
export function usage(store: Store, domain: string, plan: Plan) {
  const month = period(store.now);
  const { accepted } = acceptedUsage(store, domain, month);
  const { reserved } = store.db.get<{ reserved: number }>(
    'SELECT count(*) reserved FROM usage_entry WHERE domain=? AND accepted IS NULL',
    [domain]
  )!;
  const limit = PLANS[plan].email;
  const date = new Date(store.now);
  return {
    accepted,
    reserved,
    limit,
    remaining: Math.max(0, limit - accepted - reserved),
    reset: Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1),
  };
}
export function reserve(store: Store, job: Intent, plan: Plan) {
  if (!usage(store, job.domain, plan).remaining) return false;
  store.db.run('INSERT INTO usage_entry(intent,domain,period,reserved) VALUES(?,?,?,?)', [
    job.id,
    job.domain,
    period(store.now),
    store.now,
  ]);
  return true;
}
export function recoverLeases(store: Store) {
  const { db, now } = store;
  db.run(
    `UPDATE delivery_intent SET state=CASE WHEN started IS NULL THEN 'pending' ELSE 'uncertain' END,
 reason=CASE WHEN started IS NULL THEN 'lease-expired' ELSE 'reconcile' END
 WHERE id IN (SELECT id FROM delivery_intent WHERE state IN ('leased','submitting') AND lease<=? LIMIT 100)`,
    [now]
  );
  db.run(
    `UPDATE delivery_intent SET state='failed',reason='expired' WHERE id IN (SELECT id FROM delivery_intent
 WHERE state IN ('pending','held') AND expires<=? LIMIT 100)`,
    [now]
  );
}
export function claim(store: Store) {
  const { db, now } = store;
  recoverLeases(store);
  const job = db.get<Intent>(
    `SELECT picked.* FROM tenant_turn t INDEXED BY tenant_order
 CROSS JOIN delivery_intent picked WHERE picked.id=(SELECT j.id FROM delivery_intent j INDEXED BY claim_due
 WHERE j.domain=t.domain AND j.state IN ('pending','held') AND j.due<=? AND j.expires>?
 AND NOT EXISTS(SELECT 1 FROM delivery_intent p WHERE p.generation=j.generation AND p.report=j.report AND p.seq<j.seq
   AND p.state IN ('pending','leased','submitting','held','uncertain'))
 ORDER BY j.due,j.id LIMIT 1) ORDER BY t.turn,t.domain LIMIT 1`,
    [now, now]
  );
  if (!job) return;
  db.run('UPDATE tenant_turn SET turn=(SELECT max(turn)+1 FROM tenant_turn) WHERE domain=?', [job.domain]);
  return db.get<Intent>(
    "UPDATE delivery_intent SET state='leased',token=?,lease=?,started=NULL,reason=NULL WHERE id=? RETURNING *",
    [randomToken(), now + minute, job.id]
  )!;
}
// Acceptance binds usage and feedback to a provider-issued message ID and its acceptance time.
// HodeConnect M4f exposes proof timing but its submission/message IDs cannot supply this receipt.
export type Result =
  | { result: 'accepted'; message: string; at: number }
  | { result: 'temporary'; retryAfter?: number }
  | { result: 'refused' | 'unknown' };
function correlation(
  store: Store,
  id: string,
  token: string,
  sender: string,
  target: string,
  message: string,
  at: number
) {
  return store.hash('feedback-proof', JSON.stringify([id, token, sender, target, message, at]));
}
export function accept(store: Store, job: Intent, message: string, at: number) {
  if (
    !Number.isSafeInteger(at) ||
    !job.started ||
    at < job.started - 5 * minute ||
    at > store.now + minute ||
    !opaque(message)
  )
    return false;
  if (job.providerId) return job.providerId === message && at === job.accepted;
  if (!['submitting', 'uncertain', 'abandoned'].includes(job.state)) return false;
  const receipt = sha256Hex(JSON.stringify([job.sender, message]));
  if (store.db.get('SELECT 1 FROM usage_entry WHERE receipt=?', [receipt])) return false;
  if (job.state === 'abandoned' && job.reason === 'adjusted') {
    store.db.run('INSERT OR IGNORE INTO usage_entry(intent,domain,period,reserved) VALUES(?,?,?,?)', [
      job.id,
      job.domain,
      period(at),
      job.started,
    ]);
    store.event('sender', 'adjustment_reconciled', job.id, 'subscriber');
  }
  check(
    store.db.run('UPDATE usage_entry SET period=?,accepted=?,receipt=? WHERE intent=? AND accepted IS NULL', [
      period(at),
      at,
      receipt,
      job.id,
    ]).changes,
    503
  );
  store.registry?.current();
  store.registry?.db.run("UPDATE handoffs SET outcome='accepted',receipt=?,accepted=? WHERE token=?", [
    receipt,
    at,
    job.token,
  ]);
  if (job.generation)
    store.db.run(
      `INSERT OR IGNORE INTO report_consent SELECT generation,?,?,? FROM enrollment
    WHERE generation=? AND withdrawn IS NULL`,
      [job.report, job.seq, job.eligibleKeys, job.generation]
    );
  store.db.run('INSERT INTO feedback_match VALUES(?,?)', [
    correlation(store, job.id, job.token, job.sender, job.target, message, at),
    store.now,
  ]);
  store.db.run(
    `UPDATE delivery_intent SET accepted=?,providerId=?,state=CASE WHEN state='abandoned' THEN state ELSE 'submitted' END,
 reason=CASE WHEN state='abandoned' THEN 'late' WHEN canceled IS NULL THEN NULL ELSE 'after-handoff' END WHERE id=?`,
    [at, message, job.id]
  );
  return true;
}
function retryDelay(minutes: number | undefined, jitter?: number) {
  if (minutes === undefined) return 0;
  const base = minutes * minute;
  const maxExtra = base / 5;
  const extra = jitter === undefined ? randomInt(maxExtra + 1) : Math.ceil(maxExtra * Math.max(0, Math.min(1, jitter)));
  return base + extra;
}
export function finish(store: Store, id: string, token: string, result: Result, jitter?: number) {
  return store.db.transaction(() => {
    const { db, now } = store;
    const job = db.get<Intent>('SELECT * FROM delivery_intent WHERE id=? AND token=?', [id, token]);
    if (!job || !['submitting', 'uncertain'].includes(job.state)) return 'stale';
    if (result.result === 'accepted' && accept(store, job, result.message, result.at)) return 'submitted';
    if (result.result === 'refused' || result.result === 'temporary') {
      store.registry?.current();
      store.registry?.db.run('UPDATE handoffs SET outcome=? WHERE token=? AND outcome IS NULL', [result.result, token]);
      db.run('DELETE FROM usage_entry WHERE intent=? AND accepted IS NULL', [id]);
      const delay = [1, 5, 20, 60][job.attempts - 1];
      const minimum = result.result === 'temporary' ? (result.retryAfter ?? 0) : 0;
      const due = now + Math.max(retryDelay(delay, jitter), minimum);
      const outcome = result.result === 'temporary' && delay !== undefined && due < job.expires ? 'pending' : 'failed';
      const state = job.canceled ? 'withheld' : outcome;
      db.run('UPDATE delivery_intent SET state=?,due=?,started=NULL,reason=? WHERE id=?', [
        state,
        due,
        job.canceled ? 'withdrawal' : result.result,
        id,
      ]);
      return state;
    }
    db.run("UPDATE delivery_intent SET state='uncertain',reason='reconcile' WHERE id=?", [id]);
    return 'uncertain';
  });
}
const opaque = (s: unknown) => typeof s === 'string' && /^[a-zA-Z0-9_-]{1,128}$/u.test(s);
export interface Feedback {
  account: string;
  region: string;
  event: string;
  intent: string;
  attempt: string;
  target: string;
  message: string;
  kind: 'accepted' | 'delivered' | 'complaint' | 'hard' | 'soft';
  acceptedAt: number;
  at: number;
}
export function feedback(store: Store, journal: Journal, event: Feedback) {
  const s = store.config.subscribers!;
  const sender = store.db.get<{ sender: string }>('SELECT sender FROM sender_control')?.sender ?? senderIdentity(store);
  const [account, region] = sender.split('/');
  check(
    event &&
      Object.keys(event).length === 10 &&
      ((event.account === s.account && event.region === s.region) ||
        (event.account === account && event.region === region)) &&
      [event.event, event.intent, event.attempt, event.target, event.message].every(opaque) &&
      ['accepted', 'delivered', 'complaint', 'hard', 'soft'].includes(event.kind) &&
      Number.isSafeInteger(event.at) &&
      Number.isSafeInteger(event.acceptedAt) &&
      event.at >= event.acceptedAt &&
      event.at <= store.now + minute
  );
  const { db, now } = store;
  const key = [event.account, event.region, event.event];
  const canonical = JSON.stringify(Object.entries(event).sort(compareEntries));
  const tag = key.join('/');
  return guarded(
    store,
    journal,
    () => {
      const existing = db.get<{ matched: number; received: number }>(
        'SELECT matched,received FROM feedback WHERE account=? AND region=? AND event=?',
        key
      );
      if (existing?.matched) return 'duplicate';
      if (existing) {
        const row = db.get<{ body: string }>(
          'SELECT body FROM unmatched WHERE account=? AND region=? AND event=?',
          key
        );
        check(row && store.open('quarantine/' + tag, row.body) === canonical, 409);
        db.run('DELETE FROM feedback WHERE account=? AND region=? AND event=?', key);
      }
      const identity = event.account === account && event.region === region ? sender : senderIdentity(store);
      const job = db.get<Intent>('SELECT * FROM delivery_intent WHERE id=? AND token=? AND sender=? AND target=?', [
        event.intent,
        event.attempt,
        identity,
        event.target,
      ]);
      const match = correlation(
        store,
        event.intent,
        event.attempt,
        identity,
        event.target,
        event.message,
        event.acceptedAt
      );
      const receipt = sha256Hex(JSON.stringify([identity, event.message]));
      const restored = store.hash(
        'restored-feedback',
        JSON.stringify([event.intent, event.attempt, identity, event.target, receipt, event.acceptedAt])
      );
      const recorded = journal.db.get<{ outcome: string | null; receipt: string | null; accepted: number | null }>(
        'SELECT outcome,receipt,accepted FROM handoffs WHERE token=? AND intent=? AND sender=? AND target=? AND started>=?',
        [event.attempt, event.intent, identity, event.target, now - 90 * day]
      );
      const recordedMatch =
        recorded?.outcome === 'accepted' && recorded.receipt === receipt && recorded.accepted === event.acceptedAt;
      const matched =
        !!db.get('SELECT 1 FROM feedback_match WHERE digest IN (?,?)', [match, restored]) ||
        recordedMatch ||
        (!recorded?.outcome && !!job && accept(store, job, event.message, event.acceptedAt));
      const awaitingReview = recordedMatch && !job?.accepted;
      db.run('INSERT INTO feedback VALUES(?,?,?,?,?,?,?,?)', [
        event.account,
        event.region,
        event.event,
        event.kind,
        event.at,
        existing?.received ?? now,
        matched ? event.intent : null,
        Number(matched),
      ]);
      if (!matched) {
        db.run('INSERT OR IGNORE INTO unmatched VALUES(?,?,?,?,?)', [
          ...key,
          store.seal('quarantine/' + tag, canonical),
          now,
        ]);
        return 'quarantined';
      }
      db.run('DELETE FROM unmatched WHERE account=? AND region=? AND event=?', key);
      if (!awaitingReview && event.kind === 'delivered')
        db.run(
          `UPDATE delivery_intent SET delivered=coalesce(delivered,?),state=CASE WHEN state='submitted' THEN 'confirmed' ELSE state END WHERE id=?`,
          [event.at, event.intent]
        );
      if (['complaint', 'hard', 'soft'].includes(event.kind)) {
        journal.suppress(event.target, event.kind, event.message, event.at);
        if (!awaitingReview)
          db.run(
            `UPDATE delivery_intent SET state=CASE WHEN state='abandoned' THEN state ELSE 'failed' END,
      reason=CASE WHEN reason='complaint' THEN reason ELSE ? END WHERE id=?`,
            [event.kind, event.intent]
          );
      }
      return 'matched';
    },
    'evidence'
  );
}
const cleanupCursor = new WeakMap<Store, number>();
export function cleanSubscriptions(store: Store, journal: Journal) {
  const { db, now } = store;
  db.transaction(() => {
    recoverLeases(store);
    const retired = db.all<{ generation: string }>(
      `UPDATE enrollment SET withdrawn=?,lookup=NULL,manage=NULL WHERE id IN (
      SELECT m.id FROM enrollment m JOIN page_identity i ON m.page=i.page JOIN pages p ON p.id=m.page
      WHERE m.withdrawn IS NULL AND (m.binding<>i.binding OR p.state<>'active') LIMIT 100) RETURNING generation`,
      [now]
    );
    for (const { generation } of retired) {
      cancel(store, 'generation', generation, 'binding');
      db.run('DELETE FROM report_consent WHERE generation=?', [generation]);
      db.run('DELETE FROM destination WHERE generation=?', [generation]);
    }
    const pending = db.all<{ id: string }>(
      `DELETE FROM challenge WHERE id IN (SELECT c.id FROM challenge c JOIN page_identity i ON c.page=i.page JOIN pages p ON p.id=c.page WHERE c.binding<>i.binding OR p.state<>'active' LIMIT 100) RETURNING id`
    );
    for (const { id } of pending) cancel(store, 'challenge', id, 'binding');
    db.run('DELETE FROM challenge WHERE expires<=?', [now]);
    db.run('DELETE FROM subscriber_limit WHERE at<=?', [now - day]);
    db.run('DELETE FROM sender_vote WHERE at<=?', [now - 5 * minute]);
    if (!journal.db.get('SELECT 1 FROM registration WHERE page IS NULL AND retired IS NULL')) {
      db.run('DELETE FROM preference WHERE generation IN (SELECT generation FROM enrollment WHERE withdrawn<=?)', [
        now - 90 * day,
      ]);
      db.run('DELETE FROM enrollment WHERE withdrawn<=?', [now - 90 * day]);
    }
    db.run(
      "DELETE FROM delivery_intent WHERE expires<? AND state NOT IN ('leased','uncertain','submitting') AND (state<>'abandoned' OR accepted IS NOT NULL OR (reason='adjusted' AND started<?))",
      [now - 30 * day, now - 90 * day]
    );
    db.run('DELETE FROM feedback_match WHERE at<?', [now - 90 * day]);
    db.run('DELETE FROM unmatched WHERE at<?', [now - 30 * day]);
    db.run('DELETE FROM feedback WHERE received<?', [now - 30 * day]);
    db.run("DELETE FROM removal WHERE reviewed<? OR (action IN ('unsubscribe','one-click') AND applied<?)", [
      now - 90 * day,
      now - 90 * day,
    ]);
  });
  journal.cleanup();
  const { state } = continuity(store, journal);
  journal.db.transaction(() => {
    const registrations = journal.db.all<{ generation: string }>(
      'SELECT generation FROM registration WHERE page IS NOT NULL AND retired IS NULL AND rowid>? ORDER BY rowid LIMIT 500',
      [cleanupCursor.get(store) ?? 0]
    );
    for (const { generation } of registrations)
      if (!db.get('SELECT 1 FROM enrollment WHERE generation=? AND withdrawn IS NULL', [generation]))
        journal.db.run('UPDATE registration SET retired=? WHERE generation=?', [now, generation]);
    const last = registrations.at(-1);
    cleanupCursor.set(
      store,
      last && registrations.length === 500
        ? journal.db.get<{ rowid: number }>('SELECT rowid FROM registration WHERE generation=?', [last.generation])!
            .rowid
        : 0
    );
    journal.db.run(
      'DELETE FROM capability WHERE generation IN (SELECT generation FROM registration WHERE retired<=? LIMIT 500)',
      [now - 90 * day]
    );
    journal.db.run(
      'DELETE FROM registration WHERE generation IN (SELECT generation FROM registration WHERE retired<=? LIMIT 500) AND NOT EXISTS (SELECT 1 FROM capability c WHERE c.generation=registration.generation)',
      [now - 90 * day]
    );
    journal.db.run(
      'DELETE FROM progress WHERE token IN (SELECT token FROM progress_time WHERE at<? AND token IS NOT ? LIMIT 1000)',
      [now - 90 * day, state.witness]
    );
    journal.db.run(
      'DELETE FROM handoffs WHERE token IN (SELECT token FROM handoffs WHERE started<? AND token IS NOT ? AND outcome IS NOT NULL LIMIT 500)',
      [now - 90 * day, state.handoff]
    );
  });
  journal.db.run('DELETE FROM pace WHERE at<=?', [now - day]);
  journal.db.run('DELETE FROM bounce WHERE at<?', [now - 90 * day]);
}
