import { termChange } from '../hodeconnect/operations.ts';
import { renewal } from '../hodeconnect/intent.ts';
import { randomToken } from '../../lib/crypto.ts';
import { currentSession, freshActor } from '../accounts/sessions.ts';
import { check, day, minute, type Actor, type Store } from '../core.ts';
import { oneLine } from '../publication.ts';
import type { Plan } from '../../domain/plans.ts';
import type { DatabaseSync } from 'node:sqlite';

export interface Term {
  domain: string;
  plan: Plan;
  owner: string;
  originT: number;
  hardEnd: number;
  effectiveEnd: number;
  until: number;
  version: number;
  retired: number | null;
  pool: string;
  benefit: 'sponsor' | 'days' | 'percent' | null;
}
export const selection = `SELECT t.*,p.owner,p.plan,p.until,CASE WHEN EXISTS(SELECT 1 FROM sponsorship sp WHERE sp.domain=p.domain) THEN 'sponsor' ELSE b.kind END benefit FROM platforms p JOIN platform_term t USING(domain)
  LEFT JOIN grants g USING(domain) LEFT JOIN promotions b ON b.id=g.promotion`;
export function term(store: Store, domain: string) {
  const item = store.db.get<Term>(selection + ' WHERE p.domain=?', [domain]);
  check(item, 403);
  return item;
}
export interface Proposal {
  id: string;
  domain: string;
  owner: string;
  actor: string;
  session: string;
  previous: number;
  version: number;
  deadline: number;
  reason: string;
  at: number;
}
function active(store: Store, actor: Actor, current: Term, version: number, deadline: number) {
  freshActor(store, actor);
  check(actor.portal === 'admin' && actor.roles.includes('terms'), 403);
  check(
    !store.onHold() &&
      current.retired === null &&
      current.version === version &&
      !current.benefit &&
      current.originT <= store.now &&
      store.now < current.effectiveEnd &&
      current.until === current.effectiveEnd,
    409
  );
  check(
    Number.isSafeInteger(deadline) &&
      deadline > store.now &&
      deadline <= current.hardEnd &&
      deadline !== current.effectiveEnd
  );
}
export function propose(store: Store, actor: Actor, domain: string, version: number, deadline: number, reason: string) {
  return store.db.transaction(() => {
    const row = term(store, domain);
    active(store, actor, row, version, deadline);
    const note = oneLine(reason, 240);
    check(note.length >= 5);
    const existing = store.db.get<{ id: string }>(
      `SELECT id FROM term_proposal WHERE domain=? AND version=? AND session=? AND deadline=? AND reason=? AND at>?`,
      [domain, version, actor.sessionId!, deadline, note, store.now - 5 * minute]
    );
    if (existing) return existing.id;
    const id = randomToken(18);
    store.db.run('INSERT INTO term_proposal VALUES(?,?,?,?,?,?,?,?,?,?)', [
      id,
      domain,
      version,
      row.owner,
      actor.id,
      actor.sessionId!,
      row.effectiveEnd,
      deadline,
      note,
      store.now,
    ]);
    store.event(actor.id, 'term_proposed', id, 'operations', { domain });
    return id;
  });
}

export function confirmTerm(store: Store, actor: Actor, domain: string, id: string) {
  const { db } = store;
  db.transaction(() => {
    const row = term(store, domain);
    const p = db.get<Proposal>('SELECT * FROM term_proposal WHERE domain=? AND id=?', [domain, id]);
    check(
      p &&
        p.previous === row.effectiveEnd &&
        p.owner === row.owner &&
        p.at <= store.now &&
        p.at + 5 * minute > store.now,
      409
    );
    active(store, actor, row, p.version, p.deadline);
    check(p.actor !== actor.id && currentSession(store, p.actor, p.session, true), 403);
    const email = db.get<{ email: string }>("SELECT email FROM principals WHERE id=? AND portal='admin'", [p.actor]);
    const peer = email && store.person(email.email);
    check(
      peer?.roles.includes('terms') &&
        (peer.identity ?? peer.email) !== (store.person(actor.email)?.identity ?? actor.email),
      403
    );
    const version = p.version + 1;
    db.run('INSERT INTO term_decision VALUES(?,?,?,?,?)', [id, domain, version, actor.id, store.now]);
    check(
      db.run('UPDATE platform_term SET version=?,effectiveEnd=? WHERE domain=? AND version=? AND retired IS NULL', [
        version,
        p.deadline,
        domain,
        p.version,
      ]).changes,
      409
    );
    check(
      db.run('UPDATE platforms SET until=? WHERE domain=? AND until=? AND owner=?', [
        p.deadline,
        domain,
        p.previous,
        p.owner,
      ]).changes,
      409
    );
    db.run("UPDATE pages SET version=version+1,dirty=1,retry=0,updated=? WHERE domain=? AND state='active'", [
      store.now,
      domain,
    ]);
    db.run('INSERT INTO term_notice VALUES(?,?,?,?,?)', [domain, id, row.owner, version, store.now]);
    termChange(store, domain, id, row.owner, version);
    reminders(store, domain);
    store.event(actor.id, 'term_corrected', id, 'operations', { domain });
  });
}

// A confirmed checkout extends service beyond the trial. Never ask its owner
// to renew at the earlier trial boundary or treat a promotion as paid service.
function reminderDeadline(store: Store, row: Term) {
  if (row.until === row.effectiveEnd) return row.effectiveEnd;
  if (store.db.get(
    'SELECT 1 FROM admission_period WHERE domain=? AND deadline=?', [row.domain, row.until]
  )) return row.until;
  return 0;
}

function milestoneKey(row: Term, end: number, days: number) {
  return end === row.effectiveEnd ? 'days/' + days : 'days/' + end + '/' + days;
}
// Only an opted-in billing route receives eligible milestones. A later revision
// supersedes a pending milestone but never repeats one already recorded.
export function reminders(store: Store, domain: string) {
  const { db } = store;
  const row = term(store, domain);
  db.run('DELETE FROM term_reminder WHERE domain=?', [domain]);
  const end = reminderDeadline(store, row);
  if (
    !end ||
    row.benefit === 'days' ||
    row.benefit === 'sponsor' ||
    row.retired !== null ||
    end <= store.now
  )
    return;
  for (const days of [7, 3, 1]) {
    const due = end - days * day;
    db.run(
      `INSERT INTO term_reminder SELECT ?,?,?,? WHERE NOT EXISTS(
     SELECT 1 FROM term_notice WHERE domain=? AND reference=?)`,
      [domain, row.version, days, due, domain, milestoneKey(row, end, days)]
    );
  }
}
export function reminderWork(store: Store) {
  if (!store.config.operations || store.onHold()) return 'idle';
  const { db } = store;
  return db.transaction(() => {
    const job = db.get<{ domain: string; version: number; milestone: number; due: number }>(
      `SELECT r.* FROM term_reminder r JOIN platforms p USING(domain) JOIN account_state s ON s.principal=p.owner WHERE r.due<=? AND s.status='active' ORDER BY r.due,r.domain LIMIT 1`,
      [store.now]
    );
    if (!job) return 'idle';
    db.run('DELETE FROM term_reminder WHERE domain=? AND version=? AND milestone=?', [
      job.domain,
      job.version,
      job.milestone,
    ]);
    const row = term(store, job.domain);
    const end = reminderDeadline(store, row);
    const left = end - store.now;
    const previous = job.milestone === 7 ? 3 : job.milestone === 3 ? 1 : 0;
    if (
      row.retired !== null ||
      row.benefit === 'days' ||
      row.benefit === 'sponsor' ||
      row.version !== job.version ||
      left <= previous * day ||
      left > job.milestone * day ||
      job.due !== end - job.milestone * day
    )
      return 'obsolete';
    const reference = milestoneKey(row, end, job.milestone);
    if (
      !db.run('INSERT OR IGNORE INTO term_notice VALUES(?,?,?,?,?)', [
        job.domain,
        reference,
        row.owner,
        row.version,
        store.now,
      ]).changes
    )
      return 'obsolete';
    if (end !== row.effectiveEnd) renewal(store, row, job.milestone);
    store.event('writer', 'term_reminder', job.domain, 'operations', { domain: job.domain });
    return 'recorded';
  });
}

export function validateDecisions(db: DatabaseSync) {
  for (const query of [
    `SELECT 1 FROM term_decision d JOIN term_proposal p ON p.id=d.proposal JOIN platform_term t ON t.domain=d.domain
   JOIN principals a ON a.id=p.actor JOIN principals b ON b.id=d.actor
   LEFT JOIN term_notice n ON n.domain=d.domain AND n.reference=d.proposal
   WHERE p.domain<>d.domain OR d.version<>p.version+1 OR p.actor=d.actor OR a.portal<>'admin' OR b.portal<>'admin'
   OR d.at<p.at OR d.at>=p.at+300000 OR p.at<t.originT OR d.at>=p.previous OR d.at>=p.deadline OR p.deadline>t.hardEnd
   OR n.owner IS NOT p.owner OR n.version<>d.version OR n.at<>d.at
   OR p.previous IS NOT coalesce((SELECT prior.deadline FROM term_decision x JOIN term_proposal prior ON prior.id=x.proposal
    WHERE x.domain=p.domain AND x.version=p.version),t.hardEnd)`,
    `SELECT 1 FROM platform_term t WHERE t.effectiveEnd IS NOT coalesce((SELECT p.deadline FROM term_decision d
   JOIN term_proposal p ON p.id=d.proposal WHERE d.domain=t.domain ORDER BY d.version DESC LIMIT 1),t.hardEnd)
   OR t.version<>(1+(SELECT count(*) FROM term_decision d WHERE d.domain=t.domain))`,
    `SELECT 1 FROM platform_term t LEFT JOIN exit_receipt r USING(domain)
    WHERE r.reviewAt<>r.at+2592000000 OR t.retired IS NOT r.at OR (t.retired IS NOT NULL AND EXISTS(SELECT 1 FROM pages p WHERE p.domain=t.domain AND p.verified<>0))`,
  ])
    check(!db.prepare(query).get());
}
