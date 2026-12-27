import { PLANS } from '../../domain/plans.ts';
import { randomToken } from '../../lib/crypto.ts';
import { currentSession, freshActor, freshUntil } from '../accounts/sessions.ts';
import { reviewDomains, check, clean, day, field, minute, type Store, type Actor } from '../core.ts';
import {
  binding,
  hold,
  member,
  reviewAuthority,
  contract,
  subjectKey,
  separateTrust,
  approvalWindow,
  type Download,
  type Binding,
} from './policy.ts';
import { saveContent, readContent, withdraw } from './storage.ts';

function endpoint(value: string) {
  // Only non-routable qualification IdPs are eligible.
  check(
    /^https:\/\/[a-z0-9][a-z0-9-]{0,61}[a-z0-9]\.invalid\/[a-zA-Z0-9/_-]{1,200}$/u.test(value) &&
      new URL(value).href === value
  );
  return value;
}
function active(store: Store, pool: string) {
  return (
    store.db.get<{ id: string }>("SELECT id FROM restricted_binding WHERE pool=? AND state='active'", [pool])?.id ??
    null
  );
}
function checkCapacity(store: Store, pool: string, domain: string) {
  // A placement keeps its application ID through readiness and public opening.
  // Count it once, alongside legacy pages, before reserving the one private slot.
  const full = store.db.get(
    `SELECT 1 FROM (
      SELECT p.id FROM pages p JOIN platform_term t USING(domain)
       WHERE t.pool=? AND t.retired IS NULL AND p.state='active'
      UNION
      SELECT w.id FROM admission_workspace w JOIN platform_term t USING(domain)
       WHERE t.pool=? AND t.retired IS NULL
      UNION
      SELECT r.application FROM admission_task r JOIN admission_application a ON a.id=r.application AND a.version=r.version
       WHERE r.state='preparing' AND r.organization=(SELECT organization FROM admission_workspace WHERE domain=?)
    ) LIMIT 1 OFFSET ?`,
    [pool, pool, domain, PLANS.scale.pages - 1]
  );
  check(!full, 409);
}
function proposal(store: Store, a: Actor, f: URLSearchParams) {
  const domain = field(f, 'domain');
  const { pool } = contract(store, domain, a.id);
  checkCapacity(store, pool, domain);
  const previous = active(store, pool);
  if (previous)
    check(
      store.db.get('SELECT 1 FROM restricted_binding WHERE id=? AND owner=? AND domain=?', [previous, a.id, domain]),
      403
    );
  const pending = store.db.get<Binding>("SELECT * FROM restricted_binding WHERE pool=? AND state='pending'", [pool]);
  if (pending) {
    check(pending.expires <= store.now, 409);
    hold(store, pending.id);
  }
  const issuer = endpoint(field(f, 'issuer')),
    entry = endpoint(field(f, 'entry'));
  const cert = separateTrust(store, issuer, field(f, 'certificate')).toString();
  const evidence = field(f, 'evidence');
  check(/^[a-f0-9]{64}$/u.test(evidence));
  const id = randomToken(18);
  const asset = saveContent(store, id, {
    title: clean(field(f, 'title'), 140),
    report: clean(field(f, 'report'), 16000),
    attachment: clean(field(f, 'attachment'), 16000),
  });
  const proof = randomToken();
  const digest = store.hash(
    'restricted-binding',
    JSON.stringify([id, domain, pool, a.id, previous, issuer, entry, cert, evidence, asset, proof])
  );
  store.db.run(
    `INSERT INTO restricted_binding(id,domain,pool,owner,ownerSession,previous,issuer,entry,certificate,evidence,asset,proof,digest,proposed,expires,state)
 VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'pending')`,
    [
      id,
      domain,
      pool,
      a.id,
      a.sessionId!,
      previous,
      issuer,
      entry,
      cert,
      evidence,
      asset,
      proof,
      digest,
      store.now,
      store.now + approvalWindow,
    ]
  );
  store.event(a.id, 'restricted-proposal', id, 'restricted', 'restricted');
}
function reviewable(store: Store, id: string, digest: string) {
  const b = binding(store, id, 'pending');
  check(b.expires > store.now && b.digest === digest && currentSession(store, b.owner, b.ownerSession, true), 409);
  check(active(store, b.pool) === b.previous, 409);
  checkCapacity(store, b.pool, b.domain);
  return b;
}
function grant(store: Store, b: Binding, f: URLSearchParams) {
  const key = subjectKey(store, b, field(f, 'subject'));
  const role = field(f, 'role');
  const days = Number(field(f, 'days'));
  check((role === 'viewer' || role === 'custodian') && Number.isInteger(days) && days > 0 && days <= 90);
  const expires = Math.min(store.now + days * day, contract(store, b.domain, b.owner).until);
  const prior = store.db.get<{ id: string; expires: number }>(
    'SELECT * FROM restricted_grant WHERE binding=? AND subject=? AND revoked IS NULL',
    [b.id, key]
  );
  if (prior) {
    check(prior.expires <= store.now, 409);
    revoke(store, prior.id);
  }
  check(
    store.db.get<{ n: number }>(
      'SELECT count(*) n FROM restricted_grant WHERE binding=? AND revoked IS NULL AND expires>?',
      [b.id, store.now]
    )!.n < 100,
    409
  );
  const id = randomToken(18);
  store.db.run('INSERT INTO restricted_grant(id,binding,subject,reference,role,linked,expires) VALUES(?,?,?,?,?,?,?)', [
    id,
    b.id,
    key,
    store.seal('restricted-member/' + id, field(f, 'subject')),
    role,
    role === 'custodian' ? b.owner : null,
    expires,
  ]);
  store.event(b.owner, 'restricted-grant', id, 'restricted', 'grant');
}
function revoke(store: Store, id: string) {
  withdraw(store, 'member', id);
  store.db.run('UPDATE restricted_grant SET revoked=?,generation=generation+1 WHERE id=? AND revoked IS NULL', [
    store.now,
    id,
  ]);
  store.db.run('DELETE FROM restricted_session WHERE member=?', [id]);
  store.db.run('DELETE FROM restricted_export WHERE member=?', [id]);
}
function checkReview(store: Store, a: Actor, f: URLSearchParams) {
  if (a.portal !== 'admin') return;
  const id = field(f, 'id');
  const row = store.db.get<{ domain: string }>(
    field(f, 'action') === 'allow'
      ? 'SELECT b.domain FROM restricted_export e JOIN restricted_grant g ON e.member=g.id JOIN restricted_binding b ON b.id=g.binding WHERE e.id=?'
      : 'SELECT domain FROM restricted_binding WHERE id=?',
    [id]
  );
  check(row && reviewDomains(store, a.email).includes(row.domain), 403);
}
function change(store: Store, a: Actor, f: URLSearchParams) {
  const id = field(f, 'id'),
    action = field(f, 'action'),
    digest = field(f, 'digest');
  if (action === 'hold') {
    const b = store.db.get<Binding>("SELECT * FROM restricted_binding WHERE id=? AND state<>'held'", [id]);
    check(b && (a.portal === 'admin' || a.id === b.owner) && digest === b.digest, 403);
    hold(store, b.id);
    store.event(a.id, 'restricted-hold', id, 'restricted', 'restricted', 'held');
    return;
  }
  if (a.portal === 'admin') {
    if (action === 'approve') {
      const b = reviewable(store, id, digest);
      readContent(store, b);
      if (b.previous) hold(store, b.previous);
      store.db.run("UPDATE restricted_binding SET state='active',reviewer=?,approved=? WHERE id=?", [
        a.id,
        store.now,
        id,
      ]);
      store.event(a.id, 'restricted-approve', id, 'restricted', 'restricted');
      return;
    }
    check(action === 'allow');
    const e = store.db.get<Download>('SELECT * FROM restricted_export WHERE id=?', [id]);
    check(e && !e.reviewer && e.digest === digest, 409);
    const row = store.db.get<{ binding: string }>('SELECT binding FROM restricted_grant WHERE id=?', [e.member]);
    check(row, 403);
    const b = binding(store, row.binding),
      g = member(store, b, e.member);
    reviewAuthority(store, e, b, g);
    store.db.run('UPDATE restricted_export SET reviewer=?,reviewerSession=? WHERE id=?', [a.id, a.sessionId!, id]);
    store.event(a.id, 'restricted-allow', id, 'restricted', 'download');
    return;
  }
  if (action === 'propose') return proposal(store, a, f);
  const b = binding(store, id);
  check(b.owner === a.id && b.digest === digest, 403);
  if (action === 'grant') return grant(store, b, f);
  const g = member(store, b, field(f, 'member'));
  if (action === 'revoke') {
    revoke(store, g.id);
    store.event(a.id, 'restricted-revoke', g.id, 'restricted', 'grant');
    return;
  }
  check(action === 'request' && g.role === 'viewer');
  const purpose = clean(field(f, 'purpose'), 160);
  const ref = randomToken(18),
    expires = Math.min(freshUntil(store, a), g.expires);
  const scope = store.hash('restricted-export', JSON.stringify([ref, b.digest, g.id, g.generation, purpose, expires]));
  store.db.run(
    `INSERT INTO restricted_export(id,member,generation,requestedBy,requesterSession,purpose,digest,expires)
 VALUES(?,?,?,?,?,?,?,?)`,
    [ref, g.id, g.generation, a.id, a.sessionId!, purpose, scope, expires]
  );
  store.event(a.id, 'restricted-request', ref, 'restricted', 'download');
}
export async function command(store: Store, a: Actor, f: URLSearchParams) {
  freshActor(store, a);
  check(!store.onHold(), 503);
  store.limit('restricted-change', a.id, 60, minute);
  const operation = field(f, 'operation');
  check(/^[a-zA-Z0-9_-]{20,64}$/u.test(operation));
  const digest = store.hash('restricted-command', JSON.stringify([...f]));
  function repeated() {
    const row = store.db.get<{ digest: string }>(
      'SELECT digest FROM restricted_receipt WHERE actor=? AND operation=?',
      [a.id, operation]
    );
    if (row) check(digest === row.digest, 409);
    return !!row;
  }
  checkReview(store, a, f);
  if (repeated()) return;
  if (a.portal === 'admin' && field(f, 'action') === 'approve') {
    const b = reviewable(store, field(f, 'id'), field(f, 'digest'));
    check(store.config.prove && (await store.config.prove(b.domain, 'status.' + b.domain, b.proof)), 409);
  }
  store.db.transaction(() => {
    freshActor(store, a);
    check(!store.onHold(), 503);
    if (repeated()) return;
    checkReview(store, a, f);
    change(store, a, f);
    store.db.run('INSERT INTO restricted_receipt VALUES(?,?,?,?)', [a.id, operation, digest, store.now]);
  });
}
