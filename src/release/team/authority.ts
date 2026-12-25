import { PLANS, type Plan } from '../../domain/plans.ts';
import { accountActive } from '../accounts/sessions.ts';
import { check, type Store } from '../core.ts';
import type { Role } from './schema.ts';

interface Platform {
  domain: string;
  pool: string;
  owner: string;
  plan: Plan;
  until: number;
  version: number;
}

export function platform(store: Store, domain: string) {
  const row = store.db.get<Platform>(
    `SELECT p.domain,p.owner,p.plan,p.until,t.pool,coalesce(s.version,1) version
    FROM platforms p JOIN platform_term t USING(domain) LEFT JOIN team_scope s USING(domain)
    WHERE p.domain=? AND t.retired IS NULL`,
    [domain]
  );
  check(row, 403);
  return row;
}

export function teamRole(store: Store, domain: string, principal: string, role: Role, page = '') {
  if (!store.config.operations || !accountActive(store, principal)) return false;
  return !!store.db.get(
    `SELECT 1 FROM platforms p JOIN platform_term t USING(domain)
    WHERE p.domain=? AND t.retired IS NULL
    AND (?='' OR EXISTS(SELECT 1 FROM pages WHERE id=? AND domain=p.domain AND state='active'))
    AND ((?='admin' AND p.owner=?) OR EXISTS (
      SELECT 1 FROM team_grant WHERE domain=p.domain AND principal=? AND role=? AND page IN ('',?)))`,
    [domain, page, page, role, principal, principal, role, page]
  );
}

export function seats(store: Store, domain: string) {
  const { pool, plan } = platform(store, domain);
  const usage = store.db.get<{ used: number; reserved: number }>(
    `WITH scope AS MATERIALIZED
      (SELECT domain FROM platform_term WHERE pool=? AND retired IS NULL),
    active(id) AS MATERIALIZED (
      SELECT owner FROM platforms JOIN scope USING(domain)
      UNION SELECT principal FROM members m JOIN pages p ON p.id=m.page JOIN scope USING(domain)
      UNION SELECT principal FROM team_grant JOIN scope USING(domain)),
    -- An outgoing seat can back just one swap. Count every other active role across the pool.
    requests AS (
      SELECT r.*, CASE purpose WHEN 'transfer' THEN issuer WHEN 'custody' THEN replaces END outgoing
      FROM team_request r JOIN scope USING(domain) WHERE state IN('review','pending')
      AND purpose<>'remove' AND expires>? AND target NOT IN (SELECT id FROM active)),
    swaps AS (
      SELECT r.id, row_number() OVER(PARTITION BY outgoing ORDER BY issued,id) position
      FROM requests r WHERE outgoing IN (SELECT id FROM active)
      AND NOT EXISTS (SELECT 1 FROM platforms p JOIN scope USING(domain)
        WHERE owner=r.outgoing AND (p.domain<>r.domain OR r.purpose<>'transfer'))
      AND NOT EXISTS (SELECT 1 FROM members m JOIN pages p ON p.id=m.page JOIN scope USING(domain)
        WHERE principal=r.outgoing AND (p.domain<>r.domain OR r.purpose<>'transfer'))
      AND NOT EXISTS (SELECT 1 FROM team_grant g JOIN scope USING(domain)
        WHERE principal=r.outgoing AND (g.domain<>r.domain OR
          (r.purpose='custody' AND (g.page<>'' OR g.role<>'custodian'))))),
    pending(id) AS (
      SELECT DISTINCT target FROM requests WHERE id NOT IN (SELECT id FROM swaps WHERE position=1))
    SELECT (SELECT count(*) FROM active) used,(SELECT count(*) FROM pending) reserved`,
    [pool, store.now]
  )!;
  return { ...usage, limit: PLANS[plan].staff };
}

export function checkCapacity(store: Store, domain: string) {
  const count = seats(store, domain);
  check(count.used + count.reserved <= count.limit, 409);
}

export function roster(store: Store, domain: string) {
  const duties = new Map<string, Set<string>>();
  const rows = store.db.all<{ principal: string; role: Role }>(
    `SELECT principal,role FROM team_grant
    WHERE domain=? AND page='' UNION SELECT owner,'admin' FROM platforms WHERE domain=?`,
    [domain, domain]
  );
  const active = new Map<string, boolean>();
  for (const { principal, role } of rows) {
    if (!active.has(principal)) active.set(principal, accountActive(store, principal));
    if (!active.get(principal)) continue;
    if (!duties.has(role)) duties.set(role, new Set());
    duties.get(role)!.add(principal);
  }
  const admins = duties.get('admin') ?? new Set<string>();
  const custodians = duties.get('custodian') ?? new Set<string>();
  const primary = duties.get('publisher') ?? new Set<string>();
  const backup = duties.get('backup') ?? new Set<string>();
  const publishers = primary.size > 0 && backup.size > 0 && new Set([...primary, ...backup]).size >= 2;
  return { admins, custodians, primary, backup, publishers };
}

export function staffed(store: Store, domain: string) {
  if (
    !store.config.operations ||
    !store.db.get('SELECT 1 FROM platform_term WHERE domain=? AND retired IS NULL', [domain])
  )
    return false;
  const { admins, custodians, publishers } = roster(store, domain);
  return admins.size >= 2 && custodians.size >= 2 && publishers && admins.has(platform(store, domain).owner);
}

// The legacy page projection consumes just one editorial role. Commercial and
// custody grants never grant page access. Removal bumps the editorial generation
// even if another duty leaves the displayed role unchanged.
export function applyPageRoles(store: Store, domain: string, page: string, affected?: string) {
  const { db } = store;
  const { owner } = platform(store, domain);
  check(
    db.get("SELECT 1 FROM pages WHERE id=? AND domain=? AND owner=? AND state='active'", [page, domain, owner]),
    409
  );
  if (affected) {
    db.run('DELETE FROM members WHERE page=? AND principal=?', [page, affected]);
    if (affected === owner)
      db.run(
        `INSERT INTO editorial_grant VALUES(?,?,1)
       ON CONFLICT(page,principal) DO UPDATE SET generation=generation+1`,
        [page, owner]
      );
  }
  db.run(
    `INSERT INTO members(page,principal,role)
    SELECT ?,principal,CASE max(CASE role WHEN 'viewer' THEN 1 WHEN 'responder' THEN 2 ELSE 3 END)
       WHEN 1 THEN 'viewer' WHEN 2 THEN 'responder' ELSE 'editor' END
    FROM team_grant WHERE domain=? AND page IN('',?) AND principal<>? AND (? IS NULL OR principal=?)
      AND role IN ('viewer','responder','publisher','backup') GROUP BY principal
    ON CONFLICT(page,principal) DO UPDATE SET role=excluded.role`,
    [page, domain, page, owner, affected ?? null, affected ?? null]
  );
}
