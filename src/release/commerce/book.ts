// Synthetic exercises only. No provider ingress and no writes to service entitlements.
import type { DatabaseSync } from 'node:sqlite';
import { sha256Hex } from '../../lib/crypto.ts';
import { check, day, type Store } from '../core.ts';
import { transferVersion } from './quotes.ts';

const kinds = [
  'failed',
  'capture',
  'credit',
  'refund',
  'fee',
  'deposit',
  'dispute',
  'reversal',
  'cancel',
  'hold',
] as const;
type Kind = (typeof kinds)[number];
interface EventRow {
  id: string;
  movement: string;
  quote: string;
  version: number;
  kind: Kind;
  amount: number;
  start: number;
  end: number;
  received: number;
}
export interface Fact extends Omit<EventRow, 'received'> {
  environment: 'synthetic';
  merchant: string;
  currency: string;
  domain: string;
}
interface Agreement {
  domain: string;
  scope: string;
  total: number;
  accepted: number;
  retired: number | null;
  ownership: number;
  issuer: string;
}
function agreement(db: DatabaseSync, quote: string) {
  return db
    .prepare(
      `SELECT q.domain,q.scope,json_extract(q.terms,'$.total') total,a.at accepted,t.retired,
 json_extract(q.scope,'$[1].ownership') ownership,q.issuer FROM commercial_quote q JOIN quote_acceptance a ON a.quote=q.id
 JOIN platform_term t USING(domain) WHERE q.id=?`
    )
    .get(quote) as unknown as Agreement | undefined;
}
function available(store: Store) {
  check(store.config.operations && store.continuity && !store.continuity.paused && !store.onHold(), 503);
}
function eligible(store: Store, a: Agreement) {
  return (
    a.retired === null &&
    a.ownership === transferVersion(store, a.domain) &&
    !store.db.get('SELECT 1 FROM sponsorship WHERE domain=?', [a.domain])
  );
}
function exception(store: Store, quote: string | null, digest: string, reason: string) {
  if (
    store.db.run('INSERT OR IGNORE INTO finance_exception VALUES(?,?,?,?)', [digest, quote, reason, store.now]).changes
  )
    store.event('simulator', 'finance_review', digest);
  return 'review' as const;
}
function valid(e: EventRow, a: Agreement) {
  return (
    /^[\w-]{1,64}$/u.test(e.id) &&
    /^[\w-]{1,64}$/u.test(e.movement) &&
    Number.isInteger(e.version) &&
    e.version > 0 &&
    e.version <= 1000 &&
    Number.isSafeInteger(e.start) &&
    Number.isSafeInteger(e.end) &&
    e.start >= a.accepted &&
    e.end > e.start &&
    e.end <= e.start + 366 * day &&
    kinds.includes(e.kind) &&
    Number.isSafeInteger(e.amount) &&
    e.amount >= 0 &&
    e.amount <= 1_000_000_000 &&
    (e.kind === 'capture' || e.kind === 'failed'
      ? e.amount === a.total && a.total > 0
      : e.kind === 'cancel' || e.kind === 'hold'
        ? e.amount === 0
        : e.amount > 0)
  );
}
function same(a: EventRow, b: Fact) {
  return (
    a.quote === b.quote &&
    a.version === b.version &&
    a.movement === b.movement &&
    a.kind === b.kind &&
    a.amount === b.amount &&
    a.start === b.start &&
    a.end === b.end
  );
}
export function receive(store: Store, f: Fact) {
  const { db } = store;
  return db.transaction(() => {
    available(store);
    const digest = sha256Hex(JSON.stringify(f));
    const a = agreement(db.raw, f.quote);
    const e: EventRow = { ...f, received: store.now };
    if (
      !a ||
      f.environment !== 'synthetic' ||
      f.merchant !== 'lab' ||
      f.currency !== 'USD' ||
      f.domain !== a.domain ||
      !valid(e, a)
    )
      return exception(store, null, digest, 'unmatched');
    const conflicts = db.all<EventRow>(
      'SELECT * FROM finance_event WHERE id=? OR movement=? OR (quote=? AND version=?)',
      [f.id, f.movement, f.quote, f.version]
    );
    if (conflicts.length)
      return conflicts.length === 1 && same(conflicts[0]!, f)
        ? ('duplicate' as const)
        : exception(store, f.quote, digest, 'conflicting');
    if (!eligible(store, a)) return exception(store, f.quote, digest, 'inactive');
    const prior = db.get<EventRow>('SELECT * FROM finance_event WHERE quote=? LIMIT 1', [f.quote]);
    if (prior && (prior.start !== f.start || prior.end !== f.end)) return exception(store, f.quote, digest, 'period');
    db.run('INSERT INTO finance_event VALUES(?,?,?,?,?,?,?,?,?)', [
      f.id,
      f.movement,
      f.quote,
      f.version,
      f.kind,
      f.amount,
      f.start,
      f.end,
      e.received,
    ]);
    store.event('simulator', 'finance_received', f.id);
    return 'pending' as const;
  });
}
function blank() {
  return {
    version: 0,
    capture: 0,
    credit: 0,
    refund: 0,
    fee: 0,
    deposit: 0,
    dispute: 0,
    reversal: 0,
    difference: 0,
    grace: 0,
    held: false,
    cancelled: false,
    state: 'pending',
    settled: false,
  };
}
export type Statement = ReturnType<typeof blank>;
export function statement(store: Store, quote: string) {
  const latest = store.db.get<{ totals: string }>(
    'SELECT totals FROM finance_entry WHERE quote=? ORDER BY version DESC LIMIT 1',
    [quote]
  );
  return latest ? (JSON.parse(latest.totals) as Statement) : undefined;
}
function apply(previous: Statement, e: EventRow) {
  const s = { ...previous, version: e.version };
  if (e.kind === 'cancel') s.cancelled = true;
  else if (e.kind === 'failed') {
    if (s.capture || s.cancelled) return;
    s.grace ||= e.received + 3 * day;
  } else if (e.kind === 'hold') {
    if (!s.grace || s.capture || e.received < s.grace) return;
    s.held = true;
  } else if (e.kind === 'capture') {
    if (s.capture || s.cancelled) return;
    s.capture = e.amount;
    s.grace = 0;
    s.held = false;
  } else {
    if (!s.capture) return;
    s[e.kind] += e.amount;
    if (e.kind === 'deposit') s.settled = true;
    if (s.reversal > s.dispute || s.refund + s.credit + s.dispute - s.reversal > s.capture) return;
  }
  s.difference = s.capture - s.refund - s.credit - s.fee - s.dispute + s.reversal - s.deposit;
  if (s.dispute > s.reversal) s.state = 'disputed';
  else if (s.settled && s.difference !== 0) s.state = 'mismatch';
  else if (s.cancelled) s.state = 'ending';
  else if (s.held) s.state = 'held';
  else if (s.grace) s.state = 'unpaid';
  else if (s.refund) s.state = 'refunded';
  else if (s.credit) s.state = 'credited';
  else s.state = s.settled ? 'balanced' : 'unconfirmed';
  return s;
}
export function reconcile(store: Store, quote: string) {
  const { db } = store;
  return db.transaction(() => {
    available(store);
    const a = agreement(db.raw, quote);
    check(a, 404);
    let state = statement(store, quote) ?? blank();
    const initial = state.version;
    for (const row of db.all<EventRow>(
      'SELECT * FROM finance_event WHERE quote=? AND version>? ORDER BY version LIMIT 25',
      [quote, initial]
    )) {
      if (row.version !== state.version + 1 || row.start > store.now) break;
      const next = eligible(store, a) ? apply(state, row) : undefined;
      if (!next) {
        exception(store, quote, sha256Hex(JSON.stringify(row)), 'inconsistent');
        break;
      }
      db.run('INSERT INTO finance_entry VALUES(?,?,?,?,?)', [
        quote,
        row.version,
        store.now,
        next.state,
        JSON.stringify(next),
      ]);
      store.event('simulator', 'finance_applied', row.id);
      state = next;
    }
    return state.version - initial;
  });
}
export function validateBook(db: DatabaseSync) {
  const cursor =
    db.prepare(`SELECT f.*,e.at applied,e.state,e.totals FROM finance_event f LEFT JOIN finance_entry e USING(quote,version)
 WHERE f.quote=? ORDER BY f.version`);
  for (const { quote } of db.prepare('SELECT DISTINCT quote FROM finance_event').iterate()) {
    const a = agreement(db, String(quote));
    check(a);
    let state = blank(),
      start: number | undefined,
      end: number | undefined;
    for (const entry of cursor.iterate(quote!)) {
      const e = entry as unknown as EventRow;
      start ??= e.start;
      end ??= e.end;
      check(valid(e, a) && e.start === start && e.end === end && e.received >= a.accepted);
      if (entry.applied === null) continue;
      const next = apply(state, e);
      check(
        next &&
          e.version === state.version + 1 &&
          Number(entry.applied) >= Math.max(start, e.received) &&
          Number(entry.applied) <= (a.retired ?? Infinity) &&
          entry.state === next.state &&
          entry.totals === JSON.stringify(next)
      );
      state = next;
    }
  }
}
