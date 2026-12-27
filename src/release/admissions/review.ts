import { cleared, monthEnd, order } from './payment.ts';
import { reminders } from '../operations/deadlines.ts';
import { trialDays, PLANS } from '../../domain/plans.ts';
import { isContractId } from '../../domain/contracts.ts';
import { randomToken } from '../../lib/crypto.ts';
import { staffDomain } from '../accounts/enterprise.ts';
import { accountActive, currentSession, freshActor } from '../accounts/sessions.ts';
import { check, clean, day, minute, type Store, type Actor } from '../core.ts';
import { poolUsage, requested, reservedUsage } from '../monitoring/capacity.ts';
import { PROBE_MAX_DURATION_MS } from '../../domain/m1/slot.ts';
import { policyFor } from '../monitoring/sources-policy.ts';
import { registerPool } from '../operations/terms.ts';
import { application, notify, type Application } from './entry.ts';
import { recheck, settings, type Candidate } from './proposal.ts';

export interface Task {
  application: string;
  version: number;
  state: 'open' | 'held' | 'preparing' | 'ready' | 'queued' | 'closed' | 'replaced';
  submitted: number;
  reviewer: string;
  reviewerSession: string;
  claimed: number;
  organization: string;
  product: string;
  lineage: string;
  evidence: string;
  checked: number;
  expires: number;
  recommended: number;
  approver: string;
  approverSession: string;
  approved: number;
  reservation: string;
}
export function task(store: Store, a: Application) {
  const row = store.db.get<Task>('SELECT * FROM admission_task WHERE application=? AND version=?', [a.id, a.version]);
  check(row, 409);
  if (row.state === 'held' && a.state === 'preparing' && row.reservation && witnessedPlacement(store, a, row))
    row.state = 'preparing';
  return row;
}
export function sync(store: Store) {
  store.db.run(`UPDATE admission_task AS t SET state=CASE WHEN EXISTS(
 SELECT 1 FROM admission_application a JOIN admission_submission s ON s.application=a.id AND s.version=a.version
 WHERE a.id=t.application AND a.version=t.version AND a.state='submitted' AND s.digest=a.digest) THEN 'open' ELSE 'replaced' END
 WHERE rowid IN (SELECT rowid FROM admission_task WHERE state='queued'
 AND EXISTS (SELECT 1 FROM admission_cleared c WHERE c.application=admission_task.application AND c.version=admission_task.version) ORDER BY submitted,application LIMIT 25)`);
}
export function mayReview(store: Store, user: Actor, row: Task) {
  if (
    user.portal !== 'admin' ||
    !user.roles.includes('review') ||
    row.state === 'queued' ||
    row.state === 'replaced'
  )
    return false;
  if (
    !store.db.get('SELECT 1 FROM admission_cleared WHERE application=? AND version=?', [
      row.application,
      row.version,
    ])
  )
    return false;
  if (row.state === 'ready' || row.state === 'closed') return user.id === row.reviewer || user.id === row.approver;
  if (row.state === 'preparing' && user.id !== row.approver && user.id !== row.reviewer)
    return row.approved + 5 * minute <= store.now;

  return (
    !row.reviewer ||
    row.reviewer === user.id ||
    row.recommended ||
    row.state === 'held' ||
    row.claimed + 15 * minute <= store.now ||
    !currentSession(store, row.reviewer, row.reviewerSession)
  );
}
function evidenceInput(store: Store, a: Application, d: Candidate) {
  const records = [];
  for (const { key, source, dependsOn } of d.manifest.components) {
    if (source.kind === 'manual') continue;
    const { map, release } = d.manifest;
    const policy = policyFor(store, {
      version: '1.0',
      pageId: a.id,
      binding: a.version,
      serviceId: key,
      expectedVersion: 0,
      effectiveFrom: '',
      map,
      release,
      source,
      dependsOn,
    });
    check(policy, 409);
    for (const region of source.kind === 'probe' ? ['a', 'b'] : [source.region]) {
      const hits = store.config.monitoring?.diagnostics?.filter(
        (x) =>
          x.page === a.id &&
          x.binding === a.version &&
          x.key === key &&
          x.region === region &&
          x.targetRevision === source.targetRevision
      );
      const result = hits?.[0];
      check(
        result &&
          hits?.length === 1 &&
          result.marker === policy.marker &&
          result.durationMs <= PROBE_MAX_DURATION_MS &&
          result.durationMs >= 0 &&
          result.bytes >= 0 &&
          result.bytes <= 65536,
        409
      );
      records.push([policy.owner, policy.expires, result]);
    }
  }
  return records;
}
function capacity(store: Store, a: Application, d: Candidate, organization: string, product: string, lineage: string) {
  const { db } = store;
  check(!db.get('SELECT 1 FROM trial_history WHERE domain=? OR lineage=?', [a.domain, lineage]), 409);
  // Preparing tasks recheck the witnessed placement once its receipt is reconstructed.
  if (a.state !== 'preparing') check(!store.continuity?.blocked(a.domain, lineage, product), 409);
  const cap = PLANS[a.plan];
  const others = db.all<{ candidate: string; owner: string; plan: string }>(
    `SELECT b.candidate,coalesce(w.owner,b.owner) AS owner,b.plan FROM admission_task t JOIN admission_application b ON b.id=t.application AND b.version=t.version
 LEFT JOIN admission_workspace w ON w.application=b.id LEFT JOIN platform_term p ON p.domain=w.domain
 WHERE t.organization=? AND t.state IN ('preparing','ready') AND t.application<>? AND p.retired IS NULL LIMIT 11`,
    [organization, a.id]
  );
  const restricted = db.get(
    `SELECT 1 FROM restricted_binding WHERE pool=? AND
    (state='active' OR (state='pending' AND expires>?))`,
    ['org/' + store.hash('organization', organization), store.now]
  );
  check(
    others.length + Number(!!restricted) < cap.pages &&
      others.every((x) => x.plan === a.plan) &&
      (!others.length || others.some((x) => x.owner === a.owner)),
    409
  );
  check(
    !db.get(
      `SELECT 1 FROM admission_task t JOIN admission_application b ON b.id=t.application
 WHERE t.application<>? AND t.state IN ('preparing','ready') AND (t.product=? OR t.lineage=? OR b.domain=?)`,
      [a.id, product, lineage, a.domain]
    ),
    409
  );
  // Explicit legacy invitations carry reviewed identifiers even if their owner has changed.
  for (const row of store.config.customers ?? []) {
    if (row.access !== 'owner') continue;
    if (row.domain === a.domain || row.platform === product) {
      check(
        row.customer === organization &&
          row.platform === product &&
          row.domain === a.domain &&
          db.get("SELECT 1 FROM principals WHERE id=? AND email=? AND portal='management'", [a.owner, row.email]),
        409
      );
    }
  }
  const pool = 'org/' + store.hash('organization', organization);
  const live = poolUsage(store, pool, store.now);
  const reserved = reservedUsage(store, organization, pool, a.id);
  const wanted = requested(d);
  check(
    live.checks + reserved.checks + wanted.checks <= cap.checks &&
      live.series + reserved.series + wanted.series <= cap.series,
    409
  );
}
function evidence(store: Store, a: Application, organization: string, product: string, checked: number) {
  check(a.state === 'submitted' || a.state === 'preparing', 409);
  check(cleared(store, a), 409);
  check(isContractId(organization) && isContractId(product));
  check(accountActive(store, a.owner) && !staffDomain(store, a.owner), 403);
  const d = recheck(store, a);
  check(
    store.db.get(
      `SELECT 1 FROM admission_submission WHERE application=? AND version=? AND digest=? AND candidate=? AND terms=? AND accepted=?`,
      [a.id, a.version, a.digest, a.candidate, a.terms, a.accepted]
    ),
    409
  );
  const lineage = store.hash('trial-lineage', JSON.stringify([organization, product]));
  capacity(store, a, d, organization, product, lineage);
  const results = evidenceInput(store, a, d);
  const expires = checked + (results.length ? 10 * minute : day);
  const digest = store.hash(
    'admission-proof',
    JSON.stringify([a.digest, a.version, a.proof, lineage, results, checked, expires])
  );
  return { digest, checked, expires, lineage, d };
}
function approvedEvidence(store: Store, a: Application, r: Task, started?: number) {
  const at = started ?? store.now;
  check(r.checked <= at && r.expires > at && r.claimed + 15 * minute > at, 409);
  const fresh = evidence(store, a, r.organization, r.product, r.checked);
  check(fresh.digest === r.evidence && fresh.lineage === r.lineage && fresh.expires === r.expires, 409);
  if (started === undefined) check(currentSession(store, r.reviewer, r.reviewerSession), 403);
  else check(accountActive(store, r.reviewer), 403);
  return fresh.d;
}
export function assign(store: Store, user: Actor, a: Application, row: Task) {
  check(
    row.state === 'held' ||
      (row.state === 'open' &&
        (!row.reviewer ||
          row.claimed + 15 * minute <= store.now ||
          !currentSession(store, row.reviewer, row.reviewerSession))),
    409
  );
  if (row.reservation) {
    check(!witnessedPlacement(store, a, row), 409);
    store.db.run('DELETE FROM admission_placement WHERE reservation=?', [row.reservation]);
  }
  store.db.run(
    `UPDATE admission_task SET state='open', reviewer=?,reviewerSession=?,claimed=?,organization=NULL,product=NULL,lineage=NULL,evidence=NULL,
 checked=NULL,expires=NULL,recommended=NULL,approver=NULL,approverSession=NULL,approved=NULL,reservation=NULL WHERE application=? AND version=?`,
    [user.id, user.sessionId!, store.now, a.id, a.version]
  );
  store.db.run("UPDATE admission_application SET state='submitted' WHERE id=?", [a.id]);
}
function person(store: Store, id: string) {
  const user = store.db.get<{ email: string }>("SELECT email FROM principals WHERE id=? AND portal='admin'", [id]);
  const p = user && store.person(user.email);
  check(p && p.roles.includes('review'), 403);
  return p.identity ?? p.email;
}
function checkClaim(store: Store, user: Actor, row: Task) {
  check(
    row.reviewer === user.id && row.reviewerSession === user.sessionId && row.claimed + 15 * minute > store.now,
    403
  );
}
export function checkOwnership(
  store: Store,
  user: Actor,
  a: Application,
  row: Task,
  organization: string,
  product: string
) {
  check(row.state === 'open' && a.state === 'submitted', 409);
  checkClaim(store, user, row);
  check(!row.checked || row.checked + minute <= store.now, 429);
  return evidence(store, a, organization, product, store.now);
}
export function checkApproval(store: Store, user: Actor, a: Application, row: Task, proof: string) {
  check(row.state === 'open' && a.state === 'submitted', 409);
  check(
    row.reviewer !== user.id &&
      person(store, row.reviewer) !== person(store, user.id) &&
      row.recommended &&
      row.recommended + 5 * minute > store.now,
    403
  );
  check(proof === row.evidence, 409);
  approvedEvidence(store, a, row);
}
// The independent receipt survives a lost writer commit. Reopening would discard its reservation.
export function witnessedPlacement(store: Store, a: Application, r: Task) {
  if (!store.continuity?.blocked(a.domain, r.lineage, r.product)) return;
  const placed = store.db.get<{ receipt: string }>('SELECT receipt FROM admission_placement WHERE reservation=?', [
    r.reservation,
  ]);
  const { receipt } = placementProof(store, a, r);
  const started = store.continuity.resume(a.domain, r.lineage, r.product, receipt, approvalAuthority(store, a, r));
  if (started === undefined) return;
  check(!placed || placed.receipt === receipt, 409);
  return { started, receipt };
}
export function reviewExpired(store: Store, row: Task) {
  return (
    row.expires <= store.now ||
    row.approved + 5 * minute <= store.now ||
    !currentSession(store, row.reviewer, row.reviewerSession) ||
    !currentSession(store, row.approver, row.approverSession)
  );
}
export function review(
  store: Store,
  user: Actor,
  a: Application,
  row: Task,
  action: string,
  proof: string,
  organization: string,
  product: string,
  reason: string
) {
  const { db } = store;
  freshActor(store, user);
  check(mayReview(store, user, row), 403);
  check(a.state === 'submitted' || a.state === 'preparing', 409);
  if (action === 'claim') return assign(store, user, a, row);
  if (action === 'reopen') {
    check(row.state === 'preparing' && reviewExpired(store, row), 409);
    check(!witnessedPlacement(store, a, row), 409);
    db.run("UPDATE admission_task SET state='held' WHERE application=? AND version=?", [a.id, a.version]);
    return;
  }
  if (action === 'approve') {
    checkApproval(store, user, a, row, proof);
    const reservation = randomToken(18);
    db.run(
      `UPDATE admission_task SET state='preparing', approver=?,approverSession=?,approved=?,reservation=? WHERE application=? AND version=?`,
      [user.id, user.sessionId!, store.now, reservation, a.id, a.version]
    );
    db.run("UPDATE admission_application SET state='preparing',updated=? WHERE id=?", [store.now, a.id]);
    // Keep the original notice when renewing an expired placement for the same revision.
    const reference = a.id + '/' + a.version + '/approved';
    if (
      !db.get("SELECT 1 FROM admission_notice WHERE reference=? AND recipient=? AND kind='approved'", [
        reference,
        a.owner,
      ])
    )
      notify(store, reference, a.owner, 'approved');
    return;
  }
  if (action === 'check') {
    const verified = checkOwnership(store, user, a, row, organization, product);
    db.run(
      'UPDATE admission_task SET organization=?,product=?,lineage=?,evidence=?,checked=?,expires=?,recommended=NULL WHERE application=? AND version=?',
      [organization, product, verified.lineage, verified.digest, verified.checked, verified.expires, a.id, a.version]
    );
    return;
  }
  check(row.state === 'open' && a.state === 'submitted', 409);
  checkClaim(store, user, row);
  if (action === 'changes' || action === 'declined') {
    db.run("UPDATE admission_task SET state='closed' WHERE application=? AND version=?", [a.id, a.version]);
    db.run('UPDATE admission_application SET state=?,reason=?,updated=? WHERE id=?', [
      action,
      clean(reason, 500, 4),
      store.now,
      a.id,
    ]);
    notify(store, a.id + '/' + a.version + '/' + action, a.owner, action);
    return;
  }
  check(action === 'recommend' && proof === row.evidence, 409);
  approvedEvidence(store, a, row);
  db.run('UPDATE admission_task SET recommended=? WHERE application=? AND version=?', [store.now, a.id, a.version]);
}
export function placement(store: Store, id: string, actor: Actor, reservation: string) {
  const a = application(store, id),
    r = task(store, a);
  freshActor(store, actor);
  check(a.state === 'preparing' && r.state === 'preparing' && r.reservation === reservation, 409);
  const witnessed = witnessedPlacement(store, a, r);
  const started = witnessed?.started;
  const at = started ?? store.now;
  check(r.approved <= at && at < r.approved + 5 * minute, 409);
  check(
    r.approver === actor.id &&
      (witnessed || r.approverSession === actor.sessionId) &&
      person(store, r.approver) !== person(store, r.reviewer),
    403
  );
  const d = approvedEvidence(store, a, r, started);
  const { payload, receipt } = placementProof(store, a, r);
  return { a, r, d, payload, receipt, started };
}
function approvalAuthority(store: Store, a: Application, r: Task) {
  const epochs = [a.owner, r.reviewer, r.approver].map((id) => {
    const state = store.db.get<{ generation: number }>(
      "SELECT generation FROM account_state WHERE principal=? AND status='active'",
      [id]
    );
    check(state, 403);
    return [id, state.generation];
  });
  return store.hash('placement-authority', JSON.stringify([r.reservation, epochs]));
}
function placementProof(store: Store, a: Application, r: Task) {
  const d = JSON.parse(a.candidate) as Candidate;
  const payload = JSON.stringify([
    r.reservation,
    a.id,
    a.owner,
    d.manifest.scope,
    a.version,
    a.digest,
    r.evidence,
    r.lineage,
    r.reviewer,
    r.approver,
    a.candidate,
  ]);
  const receipt = store.hash('private-placement', payload);
  return { payload, receipt };
}
// The local placement adapter and private readback are separate commits.
// Nothing below creates a public page, authorizes intake, or dispatches a notice.
export function activate(store: Store, id: string, actor: Actor, reservation: string) {
  const { db } = store;
  db.transaction(() => {
    const { payload, receipt, started } = placement(store, id, actor, reservation);
    db.run('INSERT OR IGNORE INTO admission_placement VALUES(?,?,?,?)', [
      reservation,
      payload,
      receipt,
      started ?? store.now,
    ]);
  });
  db.transaction(() => {
    const { a, r, d, payload, receipt, started } = placement(store, id, actor, reservation);
    const placed = db.get<{ payload: string; receipt: string; staged: number }>(
      'SELECT * FROM admission_placement WHERE reservation=?',
      [reservation]
    );
    check(placed && placed.payload === payload && placed.receipt === receipt, 409);
    const ready = started ?? store.now,
      end = ready + trialDays * day;
    check(
      r.approved <= placed.staged && placed.staged <= ready && ready < r.expires && ready < r.approved + 5 * minute,
      409
    );
    db.run('INSERT INTO trial_history VALUES(?,?,?)', [r.lineage, a.domain, ready]);
    db.run('INSERT INTO platforms VALUES(?,?,?,?,?)', [a.domain, a.owner, a.plan, end, end]);
    registerPool(store, a.domain, r.organization);
    if (order(store, a.id)) {
      const deadline = monthEnd(end);
      db.run('INSERT INTO admission_period VALUES(?,?,?,?)', [a.domain, a.id, end, deadline]);
      db.run('UPDATE platforms SET until=? WHERE domain=?', [deadline, a.domain]);
    }
    db.run('INSERT INTO admission_workspace VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)', [
      a.id,
      a.id,
      a.owner,
      a.domain,
      r.organization,
      r.lineage,
      a.host,
      JSON.stringify(d.manifest),
      settings(d),
      a.digest,
      receipt,
      ready,
      a.proof,
    ]);
    db.run("UPDATE admission_task SET state='ready' WHERE application=? AND version=?", [a.id, a.version]);
    db.run("UPDATE admission_application SET state='ready',updated=? WHERE id=?", [ready, a.id]);
    notify(store, a.id + '/' + a.version + '/ready', a.owner, 'ready');
    reminders(store, a.domain);
    store.event(actor.id, 'workspace_ready', a.id, 'application', 'application');
    // Last step before writer commit. If the witness fails no workspace becomes usable.
    store.continuity?.consume(
      { domain: a.domain, lineage: r.lineage, started: ready },
      { product: r.product, receipt, authority: approvalAuthority(store, a, r) }
    );
  });
}
