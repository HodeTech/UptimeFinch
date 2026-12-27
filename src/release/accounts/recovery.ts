import { staffDomain, staffTrust } from './enterprise.ts';
import { randomToken, safeEqualText } from '../../lib/crypto.ts';
import { check, day, minute, type Actor, type Store } from '../core.ts';
import { currentSession, endSessions, freshActor, invalidate, linked, principal, type Principal } from './sessions.ts';

export function individual(store: Store, p: Principal) {
  return (
    p.portal === 'management' &&
    !store.db.get(
      `SELECT 1 FROM platforms WHERE owner=?
    UNION ALL SELECT 1 FROM members WHERE principal=?
    UNION ALL SELECT 1 FROM team_grant WHERE principal=? LIMIT 1`,
      [p.id, p.id, p.id]
    )
  );
}

export function backupCode(store: Store, actor: Actor) {
  freshActor(store, actor);
  check(individual(store, principal(store, actor.id)!) && !linked(store, actor.id), 403);
  const code = randomToken();
  store.db.run('INSERT OR REPLACE INTO account_recovery VALUES(?,?,?,?,?)', [
    actor.id,
    actor.grantVersion!,
    store.now + 30 * day,
    store.hash('recovery/' + actor.id, code),
    '',
  ]);
  store.event(actor.id, 'recovery_code', actor.id, 'account');
  return code;
}
function pending(store: Store, p: Principal) {
  return store.db.get<{ previous: string; proof: string }>(
    'SELECT * FROM account_recovery WHERE principal=? AND generation=? AND expires>?',
    [p.id, p.generation, store.now]
  );
}
export function staffFactors(store: Store, person: Pick<Principal, 'email'>) {
  const staff = store.person(person.email);
  if (!staff?.identity || !staff.certificate) return;
  return {
    identity: store.hash('staff-identity', staff.identity),
    certificate: store.hash('staff-device', staff.certificate),
    factor: store.hash('staff-authenticator', staff.factor),
  };
}
function replacedStaffFactors(store: Store, p: Principal, baseline: string) {
  const next = staffFactors(store, p);
  const previous = JSON.parse(baseline) as typeof next;
  return (
    !!next &&
    !!previous &&
    previous.identity === next.identity &&
    previous.certificate !== next.certificate &&
    previous.factor !== next.factor
  );
}
export function canRecover(store: Store, id: string, completing = false) {
  const p = principal(store, id);
  if (!p || linked(store, id)) return false;
  const r = pending(store, p);
  if (!r) return false;
  if (p.status === 'active') return !completing && individual(store, p) && !!r.proof;
  if (p.status !== 'recovery') return false;
  // The staff factor is handed over independently. The old configuration
  // cannot complete recovery or display any staff setup secret.
  if (p.portal === 'admin') return replacedStaffFactors(store, p, r.previous);
  return r.previous !== 'self' || (individual(store, p) && (completing || !!r.proof));
}
export function recoveryProof(store: Store, id: string, code: string) {
  check(canRecover(store, id), 401);
  const p = principal(store, id)!;
  const recovery = pending(store, p)!;
  if (p.status === 'active' || recovery.previous === 'self') {
    // An interrupted enrollment can repeat the mailbox and backup proofs, never extend their expiry.
    check(safeEqualText(recovery.proof, store.hash('recovery/' + id, code)), 401);
    store.db.run('DELETE FROM challenges WHERE portal=? AND email=? AND enrollment IS NOT NULL', [p.portal, p.email]);
    store.db.run('DELETE FROM sessions WHERE principal=?', [id]);
    store.db.run("UPDATE account_state SET status='recovery',generation=generation+1 WHERE principal=?", [id]);
    store.db.run("UPDATE account_recovery SET previous='self',generation=generation+1 WHERE principal=?", [id]);
    store.event(id, 'recovery_started', id, 'account');
  }
}
export function finishRecovery(store: Store, id: string) {
  check(canRecover(store, id, true), 401);
  complete(store, id);
}
function complete(store: Store, id: string) {
  invalidate(store, id, 'active');
  store.db.run('DELETE FROM account_passkey WHERE principal=?', [id]);
  store.event(id, 'recovery_completed', id, 'account');
}
function issuerProof(store: Store, p: Principal) {
  const link = linked(store, p.id);
  const trust = store.config.accounts?.admin;
  check(
    p.portal === 'admin' &&
      link?.realm === 'admin' &&
      link.expires > store.now &&
      trust?.transport &&
      trust.server.issuer === link.issuer,
    403
  );
  return store.hash('staff-recovery', JSON.stringify([link, trust.server, trust.clientId, trust.assurance]));
}
// Run inside the verified issuer callback transaction, after the device check.
// Never enable local sign-in or change the reviewed link as part of recovery.
export function finishIssuerRecovery(store: Store, p: Principal) {
  const r = pending(store, p);
  const staff = store.person(p.email);
  check(
    p.status === 'recovery' &&
      staff &&
      r &&
      r.proof === issuerProof(store, p) &&
      replacedStaffFactors(store, p, r.previous),
    401
  );
  store.db.run('UPDATE principals SET factor=? WHERE id=?', [store.credential(staff), p.id]);
  complete(store, p.id);
}
interface Vote {
  id: string;
  requestedBy: string;
  session: string;
}
export function custody(
  store: Store,
  actor: Actor,
  target: string,
  action: string,
  evidence: string,
  subject: string,
  organization = ''
) {
  freshActor(store, actor);
  check(actor.portal === 'admin' && actor.roles.includes('custody') && actor.id !== target, 403);
  const p = principal(store, target);
  check(p && ['suspend', 'recover', 'reinstate', 'migrate', 'terminate'].includes(action), 422);
  const { db } = store;
  const now = store.now;
  check(/^[a-f0-9]{64}$/u.test(evidence));
  if (action === 'suspend' || action === 'terminate') {
    check(p.status === 'active', 409);
    if (action === 'terminate') endSessions(store, target);
    else {
      check(p.portal !== 'admin' || !store.person(p.email)?.roles.includes('custody'), 403);
      invalidate(store, target, 'suspended');
    }
    store.event(actor.id, 'account_' + action, target, 'account');
    return 'applied';
  }
  const migration = action === 'migrate';
  const scope = migration && staffDomain(store, target);
  if (scope) check(scope === organization, 403);
  const enterprise =
    organization && migration && p.portal === 'management' ? staffTrust(store, organization, p.id) : undefined;
  if (organization && migration) check(enterprise, 403);
  const trust = store.config.accounts?.[p.portal];
  const oldLink = linked(store, target);
  const proof = oldLink && action === 'recover' ? issuerProof(store, p) : '';
  // An issuer link can expire during a device handoff. A separately reviewed
  // renewal retains the old device baseline and requires a new recovery vote.
  const renewal = migration && p.status === 'recovery' && p.portal === 'admin' && !!oldLink;
  let previous = '';
  if (p.portal === 'admin' && (action === 'recover' || renewal)) {
    // The old device baseline survives expiry and quarantine. It can inform a
    // new dual decision, but only pending() can authorize factor replacement.
    const baseline = db.get<{ previous: string }>(
      'SELECT previous FROM account_recovery WHERE principal=? AND generation=?',
      [p.id, p.generation]
    );
    if (p.status === 'recovery') {
      check(baseline?.previous, 409);
      previous = baseline.previous;
    } else {
      const staff = store.person(p.email);
      const factors = staffFactors(store, p);
      check(factors && staff, 409);
      if (p.factor === store.credential(staff)) previous = JSON.stringify(factors);
      else {
        const trusted = store.continuity?.staffBaseline(p.id, p.factor);
        check(trusted && JSON.parse(trusted).identity === factors.identity, 409);
        previous = trusted;
      }
    }
  }
  if (migration) {
    check(
      (p.status === 'active' || renewal) && (trust?.transport || enterprise) && /^[\x21-\x7e]{1,255}$/u.test(subject)
    );
  } else if (action === 'reinstate') check(p.status === 'suspended', 409);
  else check(p.status !== 'suspended', 403);
  const issuer = migration ? (enterprise?.issuer ?? trust!.server.issuer) : '';
  const hash = migration ? store.hash('issuer-subject', subject) : '';
  if (migration)
    check(
      !db.get('SELECT 1 FROM account_link WHERE realm=? AND issuer=? AND subject=? AND principal<>?', [
        p.portal,
        issuer,
        hash,
        target,
      ]),
      409
    );
  const digest = store.hash(
    'custody',
    JSON.stringify([
      p.id,
      p.generation,
      action,
      evidence,
      p.portal,
      issuer,
      hash,
      previous,
      proof,
      enterprise?.stamp ?? (migration ? [trust!.server, trust!.clientId, trust!.assurance] : null),
    ])
  );
  db.run('DELETE FROM account_decision WHERE confirmedBy IS NULL AND requestedAt<=?', [now - 5 * minute]);
  const first = db.get<Vote>(
    'SELECT * FROM account_decision WHERE target=? AND generation=? AND digest=? AND confirmedBy IS NULL',
    [p.id, p.generation, digest]
  );
  if (first) {
    const reviewer = principal(store, first.requestedBy);
    check(first.requestedBy !== actor.id && reviewer && store.person(reviewer.email)?.roles.includes('custody'), 403);
    const peer = store.person(reviewer.email)!;
    check((peer.identity ?? peer.email) !== (store.person(actor.email)?.identity ?? actor.email), 403);
    check(currentSession(store, first.requestedBy, first.session, true), 409);
    check(
      db.run('UPDATE account_decision SET confirmedBy=?,confirmedAt=? WHERE id=? AND confirmedBy IS NULL', [
        actor.id,
        now,
        first.id,
      ]).changes,
      409
    );
    invalidate(store, p.id, action === 'recover' || renewal ? 'recovery' : 'active');
    db.run('DELETE FROM account_passkey WHERE principal=?', [p.id]);
    if (action === 'recover' || renewal) {
      db.run('INSERT INTO account_recovery VALUES(?,?,?,?,?)', [
        p.id,
        p.generation + 1,
        renewal ? 0 : now + 15 * minute,
        proof,
        previous,
      ]);
    }
    if (migration)
      db.run('INSERT INTO account_link VALUES(?,?,?,?,?,?,?)', [
        p.id,
        p.portal,
        issuer,
        hash,
        p.generation + 1,
        now + 90 * day,
        first.id,
      ]);
    if (enterprise)
      db.run('INSERT INTO account_saml VALUES(?,?,?,?)', [p.id, p.generation + 1, enterprise.domain, enterprise.stamp]);
    store.event(actor.id, 'account_' + action, p.id, 'account');
    return 'applied';
  }
  db.run('INSERT INTO account_decision VALUES(?,?,?,?,?,?,?,?,?,NULL,NULL)', [
    randomToken(18),
    p.id,
    p.generation,
    action,
    digest,
    evidence,
    actor.id,
    actor.sessionId!,
    now,
  ]);
  store.event(actor.id, 'custody_request', p.id, 'account');
  return 'pending';
}
