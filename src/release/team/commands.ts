import { teamInvitation } from '../hodeconnect/operations.ts';
import { AppError } from '../../lib/errors.ts';
import { compareIdentifiers } from '../../domain/identifiers.ts';
import { staffDomain } from '../accounts/enterprise.ts';
import { randomToken } from '../../lib/crypto.ts';
import { accountActive, currentSession, freshActor, linked, principal } from '../accounts/sessions.ts';
import { check, day, minute, type Actor, type Store } from '../core.ts';
import { applyPageRoles, checkCapacity, platform, roster, teamRole } from './authority.ts';
import { pageRoles, roles, type Role } from './schema.ts';

type Purpose = 'invite' | 'remove' | 'transfer' | 'custody';
export type Action = Purpose | 'approve' | 'accept' | 'decline' | 'expire' | 'cancel' | 'resend';
export interface Request {
  id: string;
  domain: string;
  issuer: string;
  session: string;
  target: string;
  subject: string;
  page: string;
  binding: number;
  purpose: Purpose;
  roles: string;
  replaces: string | null;
  state: 'review' | 'pending' | 'accepted' | 'cancelled' | 'expired' | 'declined';
  generation: number;
  version: number;
  expires: number;
  witness: number;
}
export interface Command {
  action: Action;
  operation: string;
  domain: string;
  version: number;
  request?: string;
  target?: string;
  page?: string;
  roles?: Role[];
  replaces?: string;
}

function manager(store: Store, domain: string, id: string) {
  check(teamRole(store, domain, id, 'admin'), 403);
}

function subject(store: Store, id: string, domain: string, purpose: Purpose) {
  const removing = purpose === 'remove';
  const staff = staffDomain(store, id);
  check(removing || !staff || (staff === domain && purpose !== 'transfer'), 403);
  const p = principal(store, id);
  check(p?.portal === 'management' && (removing || accountActive(store, id)), 422);
  const link = linked(store, id);
  return store.hash('team-identity', JSON.stringify([p.id, p.generation, link?.issuer, link?.subject, link?.revision]));
}

function needsWitness(store: Store, r: Pick<Request, 'purpose' | 'domain' | 'target' | 'issuer' | 'replaces'>) {
  if (r.purpose === 'transfer' || r.purpose === 'custody') return 1;
  const { admins } = roster(store, r.domain);
  return Number(![...admins].some((id) => id !== r.issuer && id !== r.target));
}

export function canCancel(r: Request, actor: string) {
  return r.issuer === actor || (r.target !== actor && r.replaces !== actor);
}

function eligible(store: Store, r: Request) {
  const p = platform(store, r.domain);
  manager(store, r.domain, r.issuer);
  check(r.purpose === 'remove' || p.until > store.now, 403);
  check(currentSession(store, r.issuer, r.session) && needsWitness(store, r) === r.witness, 403);
  check(subject(store, r.target, r.domain, r.purpose) === r.subject, 409);
  if (r.purpose === 'transfer') check(p.owner === r.issuer, 403);
  if (r.page) check(binding(store, r.domain, r.page) === r.binding, 409);
}

function binding(store: Store, domain: string, page: string) {
  if (!page) return 0;
  const current = store.db.get<{ binding: number }>(
    `SELECT i.binding FROM pages p JOIN page_identity i ON i.page=p.id
    WHERE p.id=? AND p.domain=? AND p.state='active'`,
    [page, domain]
  );
  check(current, 403);
  return current.binding;
}

function voteIdentity(store: Store, r: Request, actor: string) {
  const p = principal(store, actor);
  check(p && actor !== r.issuer && actor !== r.target && actor !== r.replaces, 403);
  if (!r.witness) {
    check(p.portal === 'management', 403);
    manager(store, r.domain, actor);
    return actor;
  }
  const person = store.person(p.email);
  check(p.portal === 'admin' && person?.roles.includes('review'), 403);
  return person!.identity ?? p.email;
}

function reviewCount(store: Store, r: Request) {
  const votes = store.db.all<{ actor: string; session: string; identity: string; at: number }>(
    'SELECT * FROM team_vote WHERE request=? AND generation=?',
    [r.id, r.generation]
  );
  for (const v of votes)
    check(
      v.at <= store.now &&
        v.at + 15 * minute > store.now &&
        currentSession(store, v.actor, v.session) &&
        voteIdentity(store, r, v.actor) === v.identity,
      403
    );
  return votes.length;
}

// Reuse the same checks at read time for a useful recovery path. A command always
// rechecks inside its own transaction, even if the form was just rendered.
export function reviewAvailable(store: Store, r: Request) {
  try {
    eligible(store, r);
    reviewCount(store, r);
    return true;
  } catch (error) {
    if (error instanceof AppError && [403,409,422].includes(error.status)) return false;
    throw error;
  }
}

function reserve(store: Store, user: Actor, c: Command, purpose: Purpose) {
  const { db, now } = store;
  const p = platform(store, c.domain);
  check(c.version === p.version, 409);
  const { target, roles: requested = [], page = '' } = c;
  check(target && target !== user.id, 403);
  const claim = subject(store, target, c.domain, purpose);
  const duties = [...new Set(requested)].sort(compareIdentifiers);
  check(duties.length === requested.length && duties.every((x) => roles.includes(x)));
  check(
    !page ||
      (purpose !== 'transfer' && purpose !== 'custody' && duties.every((x) => pageRoles.includes(x)))
  );
  check(purpose === 'remove' || p.until > now, 403);
  if (purpose === 'transfer') check(!duties.length && p.owner === user.id, 403);
  else check(duties.length);
  if (purpose === 'custody') {
    check(c.replaces && c.replaces !== target && duties.length === 1 && duties[0] === 'custodian');
    check(teamRole(store, c.domain, c.replaces, 'custodian'), 403);
  } else check(!c.replaces);
  for (const role of duties) {
    const held = db.get('SELECT 1 FROM team_grant WHERE domain=? AND page=? AND principal=? AND role=?', [
      c.domain,
      page,
      target,
      role,
    ]);
    check(!!held === (purpose === 'remove'), 409);
  }
  const key = [c.domain, page, target, purpose];
  db.run(
    `UPDATE team_request SET state='expired' WHERE domain=? AND page=? AND target=? AND purpose=?
     AND state IN('review','pending') AND expires<=?`,
    [...key, now]
  );
  check(
    !db.get(
      `SELECT 1 FROM team_request WHERE domain=? AND page=? AND target=? AND purpose=?
     AND state IN('review','pending')`,
      key
    ),
    409
  );
  const id = randomToken(18);
  const witness = needsWitness(store, {
    domain: c.domain,
    issuer: user.id,
    target,
    purpose,
    replaces: c.replaces ?? null,
  });
  db.run(
    `INSERT INTO team_request(id,domain,page,binding,issuer,session,target,subject,purpose,roles,replaces,
    generation,version,expires,witness,state,issued) VALUES(?,?,?,?,?,?,?,?,?,?,?,1,1,?,?,'review',?)`,
    [
      id,
      c.domain,
      page,
      binding(store, c.domain, page),
      user.id,
      user.sessionId!,
      target,
      claim,
      purpose,
      JSON.stringify(duties),
      c.replaces ?? null,
      now + day,
      witness,
      now,
    ]
  );
  if (purpose !== 'remove') checkCapacity(store, c.domain);
  return id;
}

function revoke(store: Store, domain: string, target: string, page: string, duties: Role[]) {
  const { db } = store;
  for (const role of duties)
    check(
      db.run('DELETE FROM team_grant WHERE domain=? AND principal=? AND page=? AND role=?', [
        domain,
        target,
        page,
        role,
      ]).changes,
      409
    );
  db.run('DELETE FROM sessions WHERE principal=?', [target]);
  db.run(
    `UPDATE team_request SET state='cancelled' WHERE domain=? AND state IN('review','pending')
    AND (target=? OR issuer=? OR replaces=? OR EXISTS(SELECT 1 FROM team_vote v WHERE v.request=team_request.id
     AND v.generation=team_request.generation AND v.actor=?))`,
    [domain, target, target, target, target]
  );
}

// Moving an owner never assigns existing private history or publication authority.
// Rebinding retires page-local editorial work, proofs, drafts and queued effects.
function transfer(store: Store, r: Request) {
  const { db, now } = store;
  const { domain, issuer, target } = r;
  const proof = 'uf-' + randomToken();
  // A staged handoff may already have reached the sink. Resolve it before
  // changing custody rather than losing its receipt or redelivering it.
  check(!db.get("SELECT 1 FROM delivery_intent WHERE domain=? AND state='submitting'", [domain]), 409);
  db.run('INSERT INTO team_transfer(domain,previousOwner,nextOwner,request,at) VALUES(?,?,?,?,?)', [
    domain,
    issuer,
    target,
    r.id,
    now,
  ]);
  db.run("UPDATE team_request SET state='cancelled' WHERE domain=? AND state IN('review','pending')", [domain]);
  db.run(
    'DELETE FROM sessions WHERE principal<>? AND principal IN (SELECT principal FROM team_grant WHERE domain=? UNION SELECT ?)',
    [target, domain, issuer]
  );
  db.run(
    `UPDATE delivery_intent SET state='withheld',canceled=?,reason='binding'
    WHERE domain=? AND state IN ('pending','leased','held')`,
    [now, domain]
  );
  const pages = 'SELECT id FROM pages WHERE domain=?';
  db.run(`UPDATE fanout SET finished=? WHERE finished IS NULL AND page IN (${pages})`, [now, domain]);
  db.run(`DELETE FROM challenge WHERE page IN (${pages})`, [domain]);
  for (const table of ['destination', 'report_consent'])
    db.run(`DELETE FROM ${table} WHERE generation IN (SELECT generation FROM enrollment WHERE page IN (${pages}))`, [
      domain,
    ]);
  db.run(`UPDATE enrollment SET withdrawn=?,lookup=NULL,manage=NULL WHERE withdrawn IS NULL AND page IN (${pages})`, [
    now,
    domain,
  ]);
  db.run(`UPDATE source_registration SET suspended=1 WHERE page IN (${pages})`, [domain]);
  db.run(`UPDATE source_draft SET state='held' WHERE page IN (${pages}) AND state IN ('queued','passed','approved')`, [
    domain,
  ]);
  db.run('DELETE FROM members WHERE page IN(SELECT id FROM pages WHERE domain=?)', [domain]);
  db.run('DELETE FROM team_grant WHERE domain=?', [domain]);
  db.run('DELETE FROM brand_revision WHERE domain=? AND binding=0', [domain]);
  check(db.run('UPDATE platforms SET owner=? WHERE domain=? AND owner=?', [target, domain, issuer]).changes, 409);
  db.run('UPDATE admission_workspace SET owner=?,proof=? WHERE domain=? AND owner=?', [target, proof, domain, issuer]);
  db.run(
    `UPDATE pages SET owner=?,verified=0,checked=0,proof=?,retry=0,updated=?
      WHERE domain=? AND owner=? AND state IN ('active','submitted','changes')`,
    [target, proof, now, domain, issuer]
  );
}

function apply(store: Store, r: Request) {
  const { db } = store;
  check(
    db.run("UPDATE team_request SET state='accepted',version=version+1 WHERE id=? AND version=?", [r.id, r.version])
      .changes,
    409
  );
  if (r.purpose === 'transfer') {
    transfer(store, r);
    return checkCapacity(store, r.domain);
  }
  const before = roster(store, r.domain);
  const duties = JSON.parse(r.roles) as Role[];
  if (r.purpose === 'remove') revoke(store, r.domain, r.target, r.page, duties);
  else {
    db.run('DELETE FROM account_recovery WHERE principal=?', [r.target]);
    for (const duty of duties)
      check(
        db.run('INSERT OR IGNORE INTO team_grant VALUES(?,?,?,?,?,?)', [
          r.domain,
          r.page,
          r.target,
          duty,
          r.generation,
          r.id,
        ]).changes,
        409
      );
    // An overlapping invitation can no longer be accepted atomically.
    db.run(
      `UPDATE team_request SET state='cancelled',version=version+1
      WHERE domain=? AND page=? AND target=? AND state IN('review','pending')
      AND purpose IN ('invite','custody') AND EXISTS(
        SELECT 1 FROM json_each(roles) WHERE value IN (SELECT value FROM json_each(?)))`,
      [r.domain, r.page, r.target, r.roles]
    );
    if (r.replaces) revoke(store, r.domain, r.replaces, '', ['custodian']);
  }
  const after = roster(store, r.domain);
  check(
    (before.admins.size < 2 || after.admins.size >= 2) &&
      after.custodians.size >= Math.min(2, before.custodians.size) &&
      (!before.publishers || after.publishers),
    409
  );
  // Rebuilding a membership revokes its queued editorial work. Custody
  // replacements and other non-editorial changes leave that authority intact.
  if (duties.some((role) => ['viewer', 'responder', 'publisher', 'backup'].includes(role))) {
    const pages = db.all<{ id: string }>("SELECT id FROM pages WHERE domain=? AND state='active' AND (?='' OR id=?)", [
      r.domain,
      r.page,
      r.page,
    ]);
    for (const { id } of pages) applyPageRoles(store, r.domain, id, r.target);
  }
  if (r.purpose !== 'remove') checkCapacity(store, r.domain);
}

function transition(store: Store, r: Request, user: Actor, c: Command) {
  const { action } = c;
  const { db, now } = store;
  check(r.version === c.version && ['review', 'pending'].includes(r.state), 409);
  if (action === 'expire') {
    check(r.expires <= now, 409);
    db.run("UPDATE team_request SET state='expired',version=version+1 WHERE id=?", [r.id]);
    return;
  }
  check(r.expires > now, 409);
  if (action === 'cancel' || action === 'decline') {
    if (action === 'decline') check(r.state === 'pending', 409);
    db.run('UPDATE team_request SET state=?,version=version+1 WHERE id=?', [
      action === 'cancel' ? 'cancelled' : 'declined',
      r.id,
    ]);
    return;
  }
  if (action === 'resend') {
    check(
      r.issuer === user.id &&
        r.subject === subject(store, r.target, r.domain, r.purpose) &&
        binding(store, r.domain, r.page) === r.binding,
      403
    );
    check(platform(store, r.domain).until > now, 403);
    db.run(
      `UPDATE team_request SET session=?,generation=generation+1,version=version+1,state='review',
      issued=?,expires=?,witness=? WHERE id=?`,
      [user.sessionId!, now, now + day, needsWitness(store, r), r.id]
    );
    checkCapacity(store, r.domain);
    return;
  }
  eligible(store, r);
  if (action === 'approve') {
    check(r.state === 'review', 409);
    const identity = voteIdentity(store, r, user.id);
    check(
      db.run('INSERT OR IGNORE INTO team_vote VALUES(?,?,?,?,?,?)', [
        r.id,
        r.generation,
        user.id,
        user.sessionId!,
        identity,
        now,
      ]).changes,
      409
    );
    const complete = reviewCount(store, r) === 1 + r.witness;
    if (complete && r.purpose === 'remove') apply(store, r);
    else
      db.run('UPDATE team_request SET version=version+1,state=? WHERE id=?', [complete ? 'pending' : 'review', r.id]);
    return;
  }
  check(action === 'accept' && r.state === 'pending' && reviewCount(store, r) === 1 + r.witness, 409);
  apply(store, r);
}

export function teamAction(store: Store, user: Actor, c: Command) {
  return store.db.transaction(() => {
    freshActor(store, user);
    const { db } = store;
    check(/^[\w-]{12,80}$/u.test(c.operation) && Number.isSafeInteger(c.version) && c.version > 0);
    const p = platform(store, c.domain);
    const r = c.request
      ? db.get<Request>('SELECT * FROM team_request WHERE id=? AND domain=?', [c.request, c.domain])
      : undefined;
    if (c.request) check(r, 403);
    if (c.action === 'approve') {
      check(r, 403);
      voteIdentity(store, r, user.id);
    } else if (c.action === 'accept' || c.action === 'decline') check(user.id === r?.target, 403);
    else {
      manager(store, c.domain, user.id);
      if (c.action === 'cancel') check(r && canCancel(r, user.id), 403);
    }
    const digest = store.hash(
      'team-command',
      JSON.stringify([
        c.action,
        c.domain,
        c.version,
        c.request,
        c.target,
        c.page,
        c.roles?.toSorted(compareIdentifiers),
        c.replaces,
      ])
    );
    const prior = db.get<{ request: string; digest: string }>(
      'SELECT * FROM team_receipt WHERE actor=? AND operation=?',
      [user.id, c.operation]
    );
    if (prior) {
      check(prior.digest === digest, 409);
      if (c.action === 'accept')
        check(
          r &&
            (r.purpose === 'transfer'
              ? p.owner === user.id
              : db.get('SELECT 1 FROM team_grant WHERE request=? AND principal=?', [r.id, user.id])),
          403
        );
      return { id: prior.request, replay: true };
    }
    let id: string;
    if (r) {
      transition(store, r, user, c);
      id = r.id;
    } else {
      check(['invite', 'custody', 'transfer', 'remove'].includes(c.action));
      id = reserve(store, user, c, c.action as Purpose);
    }
    db.run(`INSERT INTO team_scope VALUES(?,?) ON CONFLICT(domain) DO UPDATE SET version=version+1`, [
      c.domain,
      p.version + 1,
    ]);
    db.run('INSERT INTO team_receipt VALUES(?,?,?,?,?,?)', [user.id, c.operation, digest, id, c.action, store.now]);
    if (c.action === 'approve') teamInvitation(store, id);
    store.event(user.id, 'team_' + c.action, id, 'team', 'team');
    return { id, replay: false };
  });
}
