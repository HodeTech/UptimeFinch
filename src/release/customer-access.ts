import type { Plan } from '../domain/plans.ts';
import type { Store, Actor } from './core.ts';
import { authorized, mayPublish, type Contract, type PageRecord } from './publication.ts';
import { teamRole } from './team/authority.ts';

export function editorialTools(store: Store, r: PageRecord, user: Actor, role: string) {
  const publisher = (role === 'owner' || role === 'editor') && mayPublish(store, r, user.id);
  const responder =
    role === 'responder' ||
    (role === 'owner' && !!user.operations && !publisher && teamRole(store, r.domain, user.id, 'responder', r.id));
  return { publisher, responder };
}

// Shared by the guide and settings. Destination routes always enforce their own grants.
export function customerAccess(store: Store, id: string) {
  const duties = store.db
    .all<{ role: string }>(
      `SELECT DISTINCT g.role FROM team_grant g JOIN platform_term t USING(domain)
 WHERE g.principal=? AND t.retired IS NULL AND (g.role<>'billing' OR g.page='')`,
      [id]
    )
    .map((r) => r.role);
  const owner = store.db.get<{ domain: string }>(
    `SELECT domain FROM platforms JOIN platform_term USING(domain)
 WHERE owner=? AND retired IS NULL ORDER BY domain LIMIT 1`,
    [id]
  );
  const scale = store.db.get(
    `SELECT 1 FROM platforms JOIN platform_term USING(domain)
 WHERE owner=? AND retired IS NULL AND plan='scale' AND until>? AND originT<=?`,
    [id, store.now, store.now]
  );
  const member = !!owner || duties.length > 0;
  const transfer = store.db.get(
    `SELECT 1 FROM pages p JOIN platform_term t USING(domain) WHERE p.state='active'
 AND t.retired IS NULL AND (p.owner=? OR EXISTS(SELECT 1 FROM team_grant g WHERE g.domain=p.domain
 AND g.page IN ('',p.id) AND g.principal=? AND g.role IN ('privacy','publisher','backup')))`,
    [id, id]
  );
  return { duties, owner, member, scale, transfer };
}

// The platform join binds the contract to the page owner. Recheck authority at each destination.
export function pageLive(store: Store, page: Pick<PageRecord, 'host' | 'verified'>, until: number) {
  return until > store.now && page.verified <= store.now && authorized(store, page);
}

export function canCustomize(store: Store, setup: Plan, plan: Plan) {
  return setup === plan && !store.onHold();
}

type DashboardPage = Pick<PageRecord, 'id' | 'domain' | 'host' | 'owner' | 'state' | 'updated' | 'verified' | 'dirty'> &
  Pick<Contract, 'until' | 'plan'> & { pending: number; title: string; setupPlan: Plan };

// The scope is the same for overview cards and the settings selector.
export function dashboardPages(store: Store, user: Actor, countRequests = false) {
  return store.db.all<DashboardPage>(
    `SELECT p.id,p.domain,p.host,p.owner,json_extract(p.settings,'$.title') title,json_extract(p.settings,'$.plan') setupPlan,
      p.state,p.updated,p.verified,p.dirty,t.until,t.plan,CASE WHEN ?=1 AND p.owner=? AND p.state='active' THEN (SELECT count(*) FROM monitor_request q JOIN page_identity pi ON pi.page=q.page AND pi.binding=q.binding WHERE q.page=p.id AND q.owner=p.owner AND q.payload IS NOT NULL) ELSE 0 END pending
    FROM pages p LEFT JOIN platforms t ON t.domain=p.domain AND t.owner=p.owner
    WHERE (p.owner=? OR p.id IN (SELECT page FROM members WHERE principal=?))
      AND (?=0 OR (p.state='active' AND EXISTS(SELECT 1 FROM platform_term x WHERE x.domain=p.domain AND x.retired IS NULL)
      AND (p.owner=? OR EXISTS (SELECT 1 FROM team_grant g WHERE g.domain=p.domain AND g.principal=? AND g.page IN ('',p.id) AND g.role IN ('publisher','backup','viewer','responder')))))
    ORDER BY p.updated DESC,p.id`,
    [Number(countRequests), user.id, user.id, user.id, Number(!!user.operations), user.id, user.id]
  );
}
