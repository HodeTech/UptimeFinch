import type { Context } from 'hono';
import { setCookie } from 'hono/cookie';
import { randomToken, sha256Hex } from '../../lib/crypto.ts';
import { check, cookie, minute, type Actor, type Store } from '../core.ts';
import { staffLink, staffTrust } from './enterprise.ts';
import type { Realm } from './schema.ts';

export const locked = { secure: true, httpOnly: true, sameSite: 'Strict', path: '/' } as const;
export interface Principal {
  id: string;
  portal: Realm;
  email: string;
  counter: number;
  factor: string;
  generation: number;
  status: 'active' | 'suspended' | 'recovery';
  isolated: number;
}
export function principal(store: Store, id: string) {
  return store.db.get<Principal>(
    'SELECT p.*,a.* FROM principals p JOIN account_state a ON p.id=a.principal WHERE p.id=?',
    [id]
  );
}
export function linked(store: Store, id: string) {
  return store.db.get<{ issuer: string; subject: string; revision: number; expires: number; realm: Realm }>(
    'SELECT * FROM account_link WHERE principal=? ORDER BY revision DESC LIMIT 1',
    [id]
  );
}
export function localAllowed(store: Store, id: string) {
  const p = principal(store, id);
  if (!p || p.status !== 'active' || (p.isolated && !store.config.operations) || linked(store, id)) return false;
  if (p.portal !== 'admin' || !store.config.operations) return true;
  const staff = store.person(p.email);
  return !!staff && store.credential(staff) === p.factor;
}
export function accountActive(store: Store, id: string) {
  const p = principal(store, id);
  if (!p || p.status !== 'active' || (p.isolated && !store.config.operations)) return false;
  const link = linked(store, id);
  if (link) {
    if (!store.config.operations || link.realm !== p.portal || link.expires <= store.now) return false;
    const enterprise = staffLink(store, id, link.revision);
    if (enterprise) {
      const trust = staffTrust(store, enterprise.domain, id);
      return p.portal === 'management' && trust?.issuer === link.issuer && trust.stamp === enterprise.stamp;
    }
    if (link.issuer !== store.config.accounts?.[p.portal]?.server.issuer) return false;
  }
  if (p.portal === 'management') return true;
  const person = store.person(p.email);
  return !!person && store.credential(person) === p.factor;
}
function stamp(store: Store, p: Principal, revision: number) {
  const trust = revision ? store.config.accounts?.[p.portal] : undefined;
  const staff = p.portal === 'admin' ? store.person(p.email) : undefined;
  return store.hash(
    'session-authority',
    JSON.stringify([
      p.portal,
      p.id,
      p.generation,
      revision,
      p.factor,
      staff?.roles,
      staff?.monitorDomains,
      staff?.supportDomains,
      staff?.reviewDomains,
      staff?.privacyDomains,
      ...(staff?.financeDomains ? [staff.financeDomains] : []),
      trust?.server,
      trust?.clientId,
      trust?.assurance,
    ])
  );
}
interface Session {
  generation: number;
  issued: number;
  started: number;
  expires: number;
  lastSeen: number;
  revision: number;
  stamp: string;
}
export function sessionState(store: Store, id: string, digest: string, touch = false) {
  const session = store.db.get<Session>(
    'SELECT a.*,s.issued,s.expires FROM account_session a JOIN sessions s USING(digest) WHERE a.digest=? AND s.principal=?',
    [digest, id]
  );
  const now = store.now;
  if (
    !session ||
    session.issued > now ||
    session.lastSeen > now ||
    session.expires <= now ||
    session.started + 480 * minute <= now ||
    session.lastSeen + 15 * minute <= now ||
    !accountActive(store, id)
  )
    return;
  const p = principal(store, id)!;
  if (
    p.generation !== session.generation ||
    (linked(store, id)?.revision ?? 0) !== session.revision ||
    stamp(store, p, session.revision) !== session.stamp
  )
    return;
  if (touch && session.lastSeen !== now)
    store.db.run('UPDATE account_session SET lastSeen=? WHERE digest=?', [now, digest]);
  return session;
}
export function currentSession(store: Store, id: string, digest: string | undefined | null, fresh = false) {
  if (!store.config.operations) return !digest && localAllowed(store, id);
  const session = digest && sessionState(store, id, digest);
  return !!session && (!fresh || session.issued > store.now - 5 * minute);
}
export function freshUntil(store: Store, actor: Actor) {
  const session = actor.sessionId && sessionState(store, actor.id, actor.sessionId);
  check(session && session.issued + 5 * minute > store.now, 401);
  return Math.min(session.expires, session.issued + 5 * minute);
}
export function freshActor(store: Store, actor: Actor) {
  check(store.config.operations && actor.operations && currentSession(store, actor.id, actor.sessionId, true), 401);
}
// Rotate the session generation without losing an active applicant's backup code.
export function endSessions(store: Store, id: string) {
  const p = principal(store, id);
  check(p?.status === 'active', 409);
  store.db.run('DELETE FROM sessions WHERE principal=?', [id]);
  store.db.run('DELETE FROM challenges WHERE portal=? AND email=?', [p.portal, p.email]);
  store.db.run('UPDATE account_state SET generation=generation+1 WHERE principal=?', [id]);
  store.db.run('UPDATE account_recovery SET generation=generation+1 WHERE principal=? AND generation=?', [id, p.generation]);
}
export function invalidate(store: Store, id: string, status: Principal['status']) {
  const p = principal(store, id);
  check(p, 403);
  store.db.run('DELETE FROM sessions WHERE principal=?', [id]);
  store.db.run('DELETE FROM challenges WHERE portal=? AND email=?', [p.portal, p.email]);
  store.db.run('DELETE FROM account_recovery WHERE principal=?', [id]);
  store.db.run('UPDATE account_state SET generation=generation+1,status=? WHERE principal=?', [status, id]);
}
export function issue(
  c: Context,
  store: Store,
  id: string,
  offer: Actor['plan'],
  verified = store.now,
  started = store.now,
  revision = 0,
  validUntil = Infinity
) {
  const now = store.now;
  const p = principal(store, id);
  check(p && accountActive(store, id) && verified <= now && started <= now && started + 480 * minute > now, 401);
  const link = linked(store, id);
  check((link?.revision ?? 0) === revision, 403);
  const expires = Math.min(started + 480 * minute, link?.expires ?? Infinity, validUntil);
  check(expires > now, 401);
  if (p.portal === 'admin') store.continuity?.rememberStaff(p.id, p.email, p.factor);
  const token = randomToken();
  const digest = sha256Hex(token);
  store.db.run('DELETE FROM sessions WHERE principal=?', [id]);
  store.db.run('INSERT INTO sessions VALUES(?,?,?,?,?,?)', [digest, id, randomToken(), verified, expires, offer]);
  store.db.run('INSERT INTO account_session VALUES(?,?,?,?,?,?)', [
    digest,
    p.generation,
    now,
    started,
    stamp(store, p, revision),
    revision,
  ]);
  store.db.afterCommit(() => setCookie(c, cookie, token, { ...locked, maxAge: Math.ceil((expires - now) / 1000) }));
}
