// Synthetic exercises only. No provider ingress and no writes to service entitlements.
import type { DatabaseSync } from 'node:sqlite';
import { sha256Hex } from '../../lib/crypto.ts';
import { check, day, type Store } from '../core.ts';
import { historical, validateIdentifiers } from './integrity.ts';
import { transferVersion } from './quotes.ts';

const kinds = [
  'failed',
  'capture',
  'waive',
  'debit',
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
  discount: number;
  accepted: number;
  retired: number | null;
  ownership: number;
  issuer: string;
}
function agreement(db: DatabaseSync, quote: string) {
  return db
    .prepare(
      `SELECT q.domain,q.scope,json_extract(q.terms,'$.total') total,json_extract(q.terms,'$.discount') discount,a.at accepted,t.retired,
 coalesce(json_extract(q.scope,'$[1].ownership'),0) ownership,q.issuer FROM commercial_quote q JOIN quote_acceptance a ON a.quote=q.id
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
function periodMatches(store: Store, e: EventRow) {
  const first = store.db.get<EventRow>('SELECT * FROM finance_event WHERE quote=? AND version=1', [e.quote]);
  return !first || (first.start === e.start && first.end === e.end);
}
function changedBefore(db: DatabaseSync, a: Agreement, at: number) {
  return (
    (a.retired !== null && a.retired < at) ||
    !!db
      .prepare(
        `SELECT 1 FROM sponsorship WHERE domain=? AND accepted<?
 UNION ALL SELECT 1 FROM team_transfer WHERE domain=? AND seq>? AND at<?`
      )
      .get(a.domain, at, a.domain, a.ownership, at)
  );
}
function permitted(store: Store, a: Agreement, e: EventRow, prior: Statement, recorded = false) {
  if ((prior.capture || prior.waived) && !['failed', 'hold', 'capture', 'waive'].includes(e.kind)) return true;
  const earned =
    recorded &&
    (e.kind === 'capture' || e.kind === 'waive') &&
    e.start <= e.received &&
    !changedBefore(store.db.raw, a, e.received);
  if (!eligible(store, a) && !earned) return false;
  if (e.kind !== 'capture' && e.kind !== 'waive') return true;
  return !store.db.get(
    `SELECT 1 FROM commercial_quote q JOIN finance_entry t ON t.quote=q.id
  JOIN finance_event f ON f.quote=t.quote AND f.version=1 WHERE q.domain=? AND q.id<>?
  AND (json_extract(t.totals,'$.capture')>0 OR json_extract(t.totals,'$.waived')=1) AND (? > 0 OR (f.start<? AND f.end>?)) LIMIT 1`,
    [a.domain, e.quote, a.discount, e.end, e.start]
  );
}
function exception(store: Store, quote: string | null, digest: string, reason: string) {
  if (
    store.db.run('INSERT OR IGNORE INTO finance_exception VALUES(?,?,?,?)', [digest, quote, reason, store.now]).changes
  )
    store.event('simulator', 'finance_review', digest, 'commerce');
  return 'review' as const;
}
function validAmount(e: EventRow, a: Agreement) {
  if (e.kind === 'capture' || e.kind === 'failed') return e.amount === a.total && a.total > 0;
  if (e.kind === 'waive') return a.total === 0 && a.discount > 0 && e.amount === 0;
  if (e.kind === 'cancel' || e.kind === 'hold') return e.amount === 0;
  return e.amount > 0;
}
function valid(e: EventRow, a: Agreement) {
  return (
    typeof e.id === 'string' &&
    typeof e.movement === 'string' &&
    /^[\w-]{1,64}$/u.test(e.id) &&
    /^[\w-]{1,64}$/u.test(e.movement) &&
    Number.isInteger(e.version) &&
    e.version > 0 &&
    e.version <= 1000 &&
    Number.isSafeInteger(e.start) &&
    Number.isSafeInteger(e.end) &&
    e.start >= a.accepted &&
    e.end > e.start &&
    e.end <= 8640000000000000 - 3 * day &&
    e.end <= e.start + 366 * day &&
    kinds.includes(e.kind) &&
    Number.isSafeInteger(e.amount) &&
    e.amount >= 0 &&
    e.amount <= 1_000_000_000 &&
    validAmount(e, a)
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
    const fields = [
      'amount',
      'currency',
      'domain',
      'end',
      'environment',
      'id',
      'kind',
      'merchant',
      'movement',
      'quote',
      'start',
      'version',
    ];
    if (
      !f ||
      typeof f !== 'object' ||
      Object.keys(f).length !== fields.length ||
      !fields.every((key) => Object.hasOwn(f, key)) ||
      Object.values(f).some((value) => typeof value !== 'number' && typeof value !== 'string')
    )
      return exception(store, null, sha256Hex('invalid finance envelope'), 'unmatched');
    const digest = sha256Hex(JSON.stringify(f, fields));
    if (typeof f.quote !== 'string') return exception(store, null, digest, 'unmatched');
    const a = agreement(db.raw, f.quote);
    const e: EventRow = { ...f, received: store.now };
    if (
      !a ||
      f.environment !== 'synthetic' ||
      f.merchant !== 'lab' ||
      f.currency !== 'USD' ||
      f.domain !== a.domain ||
      typeof f.id !== 'string' ||
      typeof f.movement !== 'string' ||
      !Number.isInteger(f.version)
    )
      return exception(store, null, digest, 'unmatched');
    check(e.received >= a.accepted, 409);
    const conflicts = db.all<EventRow>(
      'SELECT * FROM finance_event WHERE id=? OR id=(SELECT event FROM finance_alias WHERE id=?) OR movement=? OR (quote=? AND version=?)',
      [f.id, f.id, f.movement, f.quote, f.version]
    );
    if (conflicts.length) {
      if (!/^[\w-]{1,64}$/u.test(e.id)) return exception(store, f.quote, digest, 'invalid');
      const original = conflicts[0]!;
      check(e.received >= original.received, 409);
      if (conflicts.length !== 1 || !same(original, f)) return exception(store, f.quote, digest, 'conflicting');
      if (
        original.id !== e.id &&
        db.run('INSERT OR IGNORE INTO finance_alias VALUES(?,?,?)', [e.id, original.id, e.received]).changes
      )
        store.event('simulator', 'finance_duplicate', original.id, 'commerce');
      return 'duplicate' as const;
    }
    if (!valid(e, a)) return exception(store, f.quote, digest, 'invalid');
    const state = statement(store, f.quote) ?? blank();
    if (!permitted(store, a, e, state)) return exception(store, f.quote, digest, 'inactive');
    const inconsistent = f.version === state.version + 1 && (!periodMatches(store, e) || !apply(state, e));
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
    store.event('simulator', 'finance_received', f.id, 'commerce');
    if (inconsistent) {
      const stored = db.get('SELECT * FROM finance_event WHERE id=?', [e.id]);
      return exception(store, f.quote, sha256Hex(JSON.stringify(stored)), 'inconsistent');
    }
    return 'pending' as const;
  });
}
function blank() {
  return {
    waived: undefined as boolean | undefined,
    debit: undefined as number | undefined,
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
  return latest ? ({ ...blank(), ...JSON.parse(latest.totals) } as Statement) : undefined;
}
function apply(previous: Statement, e: EventRow, pilot = false) {
  const s = { ...previous, version: e.version };
  if (e.kind === 'cancel') {
    s.cancelled = true;
    if (!pilot) {
      s.grace = 0;
      s.held = false;
    }
  } else if (e.kind === 'failed') {
    if (s.capture || s.cancelled) return;
    s.grace ||= (pilot ? e.received : Math.max(e.received, e.start)) + 3 * day;
  } else if (e.kind === 'hold') {
    if (!s.grace || s.capture || e.received < s.grace) return;
    s.held = true;
  } else if (e.kind === 'capture' || e.kind === 'waive') {
    if (s.capture || s.cancelled || s.waived) return;
    if (e.kind === 'waive') {
      s.waived = true;
      s.settled = true;
    }
    s.capture = e.amount;
    s.grace = 0;
    s.held = false;
  } else {
    if (!s.capture) return;
    if (e.kind === 'debit') {
      s.debit = (s.debit ?? 0) + e.amount;
      if (s.debit > s.deposit) return;
    } else s[e.kind] += e.amount;
    if (e.kind === 'deposit') s.settled = true;
    if (s.reversal > s.dispute || s.refund + s.credit + s.dispute - s.reversal > s.capture) return;
  }
  s.difference = s.capture - s.refund - s.credit - s.fee - s.dispute + s.reversal - s.deposit + (s.debit ?? 0);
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
    check(
      !db.get('SELECT 1 FROM finance_entry WHERE quote=? AND version=? AND at>?', [quote, initial, store.now]),
      409
    );
    for (const row of db.all<EventRow>(
      'SELECT * FROM finance_event WHERE quote=? AND version>? ORDER BY version LIMIT 25',
      [quote, initial]
    )) {
      if (row.version !== state.version + 1 || row.received > store.now) break;
      const matches = periodMatches(store, row);
      if (matches && row.start > store.now) break;
      const next = matches && permitted(store, a, row, state, true) ? apply(state, row) : undefined;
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
      store.event('simulator', 'finance_applied', row.id, 'commerce');
      state = next;
    }
    return state.version - initial;
  });
}
// A reviewed, inconsistent movement consumes its ordinal with a zero-effect entry.
// The rejected evidence, reviewer and reference survive a restore.
export function dispose(store: Store, quote: string, digest: string, assignment: number, note: string) {
  return store.db.transaction(() => {
    available(store);
    const { db, now } = store;
    check(
      /^[a-zA-Z0-9._-]{3,64}$/u.test(note) &&
        db.get(
          `SELECT 1 FROM finance_assignment a JOIN finance_exception x ON x.quote=a.quote
   WHERE a.quote=? AND a.seq=? AND x.digest=? AND x.at<=? AND a.at<=? AND a.followup>?
   AND a.version=coalesce((SELECT max(version) FROM finance_entry WHERE quote=a.quote),0)`,
          [quote, assignment, digest, now, now, now]
        ),
      409
    );
    const issue = db.get<{ reason: string }>('SELECT reason FROM finance_exception WHERE digest=? AND quote=?', [
      digest,
      quote,
    ]);
    check(issue, 409);
    let event: string | null = null;
    if (issue.reason === 'inconsistent') {
      const state = statement(store, quote) ?? blank();
      const row = db.get<EventRow>('SELECT * FROM finance_event WHERE quote=? AND version=?', [
        quote,
        state.version + 1,
      ]);
      check(
        row &&
          row.received <= now &&
          (row.start <= now || !periodMatches(store, row)) &&
          sha256Hex(JSON.stringify(row)) === digest,
        409
      );
      const a = agreement(db.raw, quote);
      check(a && !(periodMatches(store, row) && permitted(store, a, row, state, true) && apply(state, row)), 409);
      event = row.id;
      db.run('INSERT INTO finance_entry VALUES(?,?,?,?,?)', [
        quote,
        row.version,
        now,
        state.state,
        JSON.stringify({ ...state, version: row.version }),
      ]);
    }
    db.run('INSERT INTO finance_disposition VALUES(?,?,?,?,?)', [digest, assignment, event, now, note]);
  });
}
export function validateBook(db: DatabaseSync, legacy = false) {
  validateIdentifiers(db, legacy ? 16 : 17);
  const prior = historical(db);
  if (!legacy) validateFollowup(db);
  for (const sql of [
    `SELECT 1 WHERE NOT EXISTS(SELECT 1 FROM continuity_anchor WHERE id=1) AND
    (EXISTS(SELECT 1 FROM cost_record) OR EXISTS(SELECT 1 FROM finance_exception) OR EXISTS(SELECT 1 FROM term_request))`,
    `SELECT 1 FROM finance_exception x LEFT JOIN quote_acceptance a ON a.quote=x.quote
      WHERE length(x.digest)<>64 OR x.digest GLOB '*[^0-9a-f]*' OR x.at<0 OR x.at<a.at
      OR (x.reason='unmatched')<>(x.quote IS NULL) OR x.reason NOT IN ('unmatched','conflicting','inactive','period','inconsistent','invalid')`,
    `SELECT 1 FROM term_request r JOIN principals p ON r.actor=p.id JOIN platform_term t ON t.domain=r.domain
    WHERE typeof(r.at)<>'integer' OR typeof(r.deadline)<>'integer' OR r.at<t.originT OR p.portal<>'management' OR r.at>=r.deadline OR r.at>t.retired OR r.requested NOT IN('end','launch','team','scale')
      OR r.version<=0 OR (r.version>1 AND NOT EXISTS(SELECT 1 FROM term_request x WHERE x.domain=r.domain AND x.version=r.version-1 AND x.at<=r.at))
      OR (r.ownership<>0 AND NOT EXISTS(SELECT 1 FROM team_transfer x WHERE x.domain=r.domain AND x.seq=r.ownership AND x.at<=r.at)) OR EXISTS(SELECT 1 FROM team_transfer x WHERE x.domain=r.domain AND x.seq>r.ownership AND x.at<r.at)`,
    `SELECT 1 FROM finance_review r JOIN principals p ON p.id=r.actor JOIN quote_acceptance a USING(quote) WHERE r.at<a.at OR length(r.note) NOT BETWEEN 3 AND 64 OR r.note GLOB '*[^a-zA-Z0-9._-]*' OR p.portal<>'admin' OR r.followup<>r.at+86400000
    OR (r.version<>0 AND NOT EXISTS(SELECT 1 FROM finance_entry e WHERE e.quote=r.quote AND e.version=r.version AND e.at<=r.at))`,
    "SELECT 1 FROM cost_record c JOIN principals p ON c.actor=p.id WHERE p.portal<>'admin' OR c.at<0",
  ])
    check(!db.prepare(sql).get());
  const cursor =
    db.prepare(`SELECT f.*,e.at applied,e.state,e.totals FROM finance_event f LEFT JOIN finance_entry e USING(quote,version)
 WHERE f.quote=? ORDER BY f.version`);
  for (const { quote } of db.prepare('SELECT DISTINCT quote FROM finance_event').iterate()) {
    const a = agreement(db, String(quote));
    check(a);
    let state = blank(),
      start: number | undefined,
      end: number | undefined,
      applied = a.accepted;
    for (const entry of cursor.iterate(quote!)) {
      const e = entry as unknown as EventRow;
      start ??= e.start;
      end ??= e.end;
      check(valid(e, a) && Number.isSafeInteger(e.received) && e.received >= a.accepted);
      if (entry.applied === null) continue;

      state = replayEntry(
        db,
        a,
        state,
        entry as unknown as AppliedEvent,
        { start, end, applied },
        legacy,
        prior('event', e.id)
      );
      applied = Number(entry.applied);
    }
  }
}
type AppliedEvent = EventRow & { applied: number; totals: string; state: string };
function canApplyAt(db: DatabaseSync, a: Agreement, state: Statement, e: EventRow, at: number, skipped: boolean) {
  const recognized = e.kind === 'capture' || e.kind === 'waive';
  const earned = recognized && e.start <= e.received;

  const inactive =
    !(state.capture || state.waived) && changedBefore(db, a, (earned ? e.received : at) + (skipped && !earned ? 1 : 0));
  // A discount is available only on the first recognized period. A
  // subsequent full-price, disjoint period cannot invalidate that history.
  const conflict =
    recognized &&
    db
      .prepare(
        `SELECT 1 FROM commercial_quote q JOIN finance_entry t ON t.quote=q.id
        JOIN finance_event f ON f.quote=t.quote AND f.version=1 WHERE q.domain=? AND q.id<>?
        AND (json_extract(t.totals,'$.capture')>0 OR json_extract(t.totals,'$.waived')=1)
        AND ((?>0 AND (json_extract(q.terms,'$.discount')>0 OR t.at<?)) OR (f.start<? AND f.end>?))
        AND t.at<=?`
      )
      .get(
        a.domain,
        e.quote,
        a.discount,
        at + (skipped ? 1 : 0),
        e.end,
        e.start,
        skipped ? at : Number.MAX_SAFE_INTEGER
      );

  return !inactive && !conflict;
}
function replayEntry(
  db: DatabaseSync,
  a: Agreement,
  state: Statement,
  entry: AppliedEvent,
  period: { start: number; end: number; applied: number },
  legacy: boolean,
  historicalEvent: boolean
) {
  const { start, end, applied } = period;
  const e = entry,
    at = entry.applied;
  const skipped = !legacy && db.prepare('SELECT digest FROM finance_disposition WHERE event=?').get(e.id);
  if (skipped)
    check(skipped.digest === sha256Hex(JSON.stringify(db.prepare('SELECT * FROM finance_event WHERE id=?').get(e.id))));
  else check(e.start === start && e.end === end);
  let next =
    e.start === start && e.end === end && canApplyAt(db, a, state, e, at, !!skipped) ? apply(state, e) : undefined;
  if (skipped) {
    check(!next);
    next = { ...state, version: e.version };
  } else if (historicalEvent && next && entry.totals !== JSON.stringify(next)) {
    next = apply(state, e, true);
  }
  check(
    next &&
      Number.isSafeInteger(at) &&
      e.version === state.version + 1 &&
      at >= Math.max(skipped && (e.start !== start || e.end !== end) ? 0 : start, e.received, applied) &&
      entry.state === next.state &&
      entry.totals === JSON.stringify(next)
  );

  return next;
}
function validateFollowup(db: DatabaseSync) {
  const period = db.prepare("SELECT 1 FROM sqlite_master WHERE name='admission_period' AND type='table'").get()
    ? 'coalesce((SELECT deadline FROM admission_period WHERE domain=r.domain),t.effectiveEnd)'
    : 't.effectiveEnd';
  const current = db.prepare("SELECT 1 FROM sqlite_master WHERE name='finance_authority' AND type='table'").get();
  if (current) {
    check(
      !db
        .prepare(
          `SELECT 1 FROM term_request r LEFT JOIN request_basis b ON b.request=r.id
      WHERE b.request IS NULL AND NOT EXISTS(SELECT 1 FROM commercial_baseline WHERE kind='request' AND ref=r.id)`
        )
        .get()
    );
    check(
      !db
        .prepare(
          `SELECT 1 FROM finance_assignment a LEFT JOIN finance_authority g ON g.assignment=a.seq
      WHERE g.generation<1 OR (g.generation IS NULL AND NOT EXISTS(SELECT 1 FROM commercial_baseline WHERE kind='assignment' AND ref=CAST(a.seq AS TEXT)))`
        )
        .get()
    );
  }
  for (const sql of [
    `SELECT 1 FROM finance_alias a JOIN finance_event f ON f.id=a.event
    WHERE a.at<f.received OR length(a.id) NOT BETWEEN 1 AND 64 OR a.id GLOB '*[^a-zA-Z0-9_-]*'
    OR EXISTS(SELECT 1 FROM finance_event x WHERE x.id=a.id)`,
    `SELECT 1 FROM finance_assignment r JOIN principals p ON p.id=r.actor JOIN quote_acceptance a USING(quote)
   WHERE p.portal<>'admin' OR r.at<a.at OR r.followup<>r.at+86400000
   OR length(r.note) NOT BETWEEN 3 AND 64 OR r.note GLOB '*[^a-zA-Z0-9._-]*'
   OR (r.version<>0 AND NOT EXISTS(SELECT 1 FROM finance_entry e WHERE e.quote=r.quote AND e.version=r.version AND e.at<=r.at))
   OR EXISTS(SELECT 1 FROM finance_assignment prior WHERE prior.quote=r.quote AND prior.version=r.version AND prior.seq=(SELECT max(seq) FROM finance_assignment old WHERE old.quote=r.quote AND old.version=r.version AND old.seq<r.seq)
    AND (prior.at>r.at OR (prior.actor=r.actor AND prior.followup>r.at ${
      current
        ? `AND prior.seq>coalesce((SELECT max(throughAssignment) FROM commercial_restore),0)
    AND (SELECT generation FROM finance_authority WHERE assignment=prior.seq) IS (SELECT generation FROM finance_authority WHERE assignment=r.seq)`
        : ''
    })))`,
    `SELECT 1 FROM finance_disposition d JOIN finance_exception x USING(digest) JOIN finance_assignment a ON a.seq=d.assignment
   LEFT JOIN finance_event f ON f.id=d.event LEFT JOIN finance_entry e ON e.quote=f.quote AND e.version=f.version
   WHERE x.quote IS NOT a.quote OR d.at<x.at OR d.at<a.at OR d.at>=a.followup
   OR EXISTS(SELECT 1 FROM finance_assignment newer WHERE newer.quote=a.quote AND newer.version=a.version AND newer.seq>a.seq AND newer.at<d.at)
   OR EXISTS(SELECT 1 FROM finance_entry newer WHERE newer.quote=a.quote AND newer.version>a.version AND newer.at<d.at)
   OR length(d.note) NOT BETWEEN 3 AND 64 OR d.note GLOB '*[^a-zA-Z0-9._-]*'
   OR (x.reason='inconsistent')<>(d.event IS NOT NULL)
   OR (d.event IS NOT NULL AND (f.quote<>x.quote OR f.version<>a.version+1 OR d.at IS NOT e.at))`,
    `SELECT 1 FROM request_basis b JOIN term_request r ON r.id=b.request JOIN platform_term t USING(domain)
   WHERE (b.term>1 AND NOT EXISTS(SELECT 1 FROM term_decision d WHERE d.domain=r.domain AND d.version=b.term AND d.at<=r.at))
   OR EXISTS(SELECT 1 FROM term_decision d WHERE d.domain=r.domain AND d.version>b.term AND d.at<r.at)
   OR b.term>t.version OR b.term<1 OR b.plan=r.requested OR (b.term=t.version AND r.deadline IS NOT CASE WHEN b.benefit='days' THEN (SELECT g.until FROM grants g WHERE g.domain=r.domain) ELSE ${period} END)
   OR (b.benefit IS NOT NULL AND NOT EXISTS(SELECT 1 FROM grants g JOIN promotions p ON p.id=g.promotion WHERE g.domain=r.domain AND g.at<=r.at AND p.kind=b.benefit)) OR b.plan NOT IN('launch','team','scale') OR b.benefit NOT IN('percent','days')`,
    `SELECT 1 FROM cost_record c LEFT JOIN cost_revision r USING(id) WHERE r.domain IS NOT c.domain`,
  ])
    check(!db.prepare(sql).get());
}
