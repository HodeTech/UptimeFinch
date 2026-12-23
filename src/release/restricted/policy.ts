import { X509Certificate } from 'node:crypto';
import { reviewDomains, check, type Store, minute } from '../core.ts';
import { accountActive, currentSession, principal } from '../accounts/sessions.ts';
import { available } from './storage.ts';

export interface Binding {
  id: string;
  domain: string;
  pool: string;
  owner: string;
  ownerSession: string;
  previous: string | null;
  issuer: string;
  entry: string;
  certificate: string;
  evidence: string;
  asset: string;
  proof: string;
  proposed: number;
  roster: number;
  expires: number;
  digest: string;
  state: 'pending' | 'active' | 'held';
}
export interface Member {
  id: string;
  binding: string;
  role: 'viewer' | 'custodian';
  linked: string | null;
  subject: string;
  reference: string;
  generation: number;
  expires: number;
  revoked: number | null;
}
export interface Download {
  id: string;
  member: string;
  generation: number;
  requestedBy: string;
  requesterSession: string;
  purpose: string;
  digest: string;
  expires: number;
  reviewer: string | null;
  reviewerSession: string | null;
  used: number | null;
}
export function certificate(store: Store, pem: string) {
  let cert: X509Certificate;
  try {
    cert = new X509Certificate(pem);
  } catch {
    check(false);
  }
  check(
    cert.toString().trim() === pem.replaceAll('\r', '').trim() &&
      cert.publicKey.asymmetricKeyType === 'rsa' &&
      (cert.publicKey.asymmetricKeyDetails?.modulusLength ?? 0) >= 2048 &&
      cert.validFromDate.getTime() <= store.now &&
      cert.validToDate.getTime() > store.now
  );
  return cert;
}
export function contract(store: Store, domain: string, owner: string) {
  const row = store.db.get<{ pool: string; until: number }>(
    `SELECT pool,until FROM platforms JOIN platform_term USING(domain)
 WHERE domain=? AND owner=? AND plan='scale' AND retired IS NULL AND originT<=? AND until>?`,
    [domain, owner, store.now, store.now]
  );
  check(row && store.config.operations === true && !store.onHold() && accountActive(store, owner), 403);
  return row;
}
export function separateTrust(store: Store, issuer: string, pem: string) {
  const cert = certificate(store, pem);
  check(
    !store.config.enterprise?.some(
      (row) => row.issuer === issuer || new X509Certificate(row.certificate).fingerprint256 === cert.fingerprint256
    ),
    403
  );
  return cert;
}
export function binding(store: Store, id: string, state: 'active' | 'pending' = 'active') {
  const b = store.db.get<Binding>('SELECT * FROM restricted_binding WHERE id=? AND state=?', [id, state]);
  check(b && contract(store, b.domain, b.owner).pool === b.pool, 403);
  const expected = store.hash(
    'restricted-binding',
    JSON.stringify([
      b.id,
      b.domain,
      b.pool,
      b.owner,
      b.previous,
      b.issuer,
      b.entry,
      b.certificate,
      b.evidence,
      b.asset,
      b.proof,
    ])
  );
  check(expected === b.digest, 403);
  available(store, 'binding', b.id);
  separateTrust(store, b.issuer, b.certificate);
  return b;
}
export function subjectKey(store: Store, b: Binding, value: string) {
  check(value.length > 0 && value.length <= 256 && value.trim() === value && !/[\p{C}]/u.test(value));
  return store.hash('restricted-subject', JSON.stringify([b.id, b.issuer, value]));
}
export function member(store: Store, b: Binding, id: string) {
  const g = store.db.get<Member>(
    'SELECT * FROM restricted_grant WHERE binding=? AND id=? AND expires>? AND revoked IS NULL',
    [b.id, id, store.now]
  );
  check(g && (g.role === 'viewer' || g.linked === b.owner), 403);
  available(store, 'member', id);
  return g;
}
export function hold(store: Store, id: string) {
  store.db.run("UPDATE restricted_binding SET state='held' WHERE id=? AND state<>'held'", [id]);
}
export function reviewAuthority(store: Store, e: Download, b: Binding, g: Member) {
  check(
    e.digest ===
      store.hash('restricted-export', JSON.stringify([e.id, b.digest, g.id, g.generation, e.purpose, e.expires])) &&
      g.role === 'viewer' &&
      g.generation === e.generation &&
      e.expires > store.now &&
      e.used === null &&
      e.requestedBy === b.owner &&
      currentSession(store, b.owner, e.requesterSession, true),
    403
  );
  if (e.reviewer) {
    const p = principal(store, e.reviewer);
    check(
      p?.portal === 'admin' &&
        reviewDomains(store, p.email).includes(b.domain) &&
        currentSession(store, e.reviewer, e.reviewerSession, true),
      403
    );
  }
  available(store, 'export', e.id);
}
export const approvalWindow = 5 * minute;
