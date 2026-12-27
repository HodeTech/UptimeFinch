import type { DatabaseSync } from 'node:sqlite';
import { check, type Invitation, type Store } from '../core.ts';

export function validateOwnership(
  db: DatabaseSync,
  config: { operations?: boolean; customers?: readonly Invitation[] }
) {
  const hasTable = (name: string) =>
    Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name));
  const hasTerm = hasTable('platform_term');
  const hasTransfer = hasTable('team_transfer');
  const hasWorkspace = hasTable('admission_workspace');
  const owners = new Map<string, string>();
  for (const invitation of config.customers ?? [])
    if (invitation.access === 'owner') owners.set(invitation.domain, invitation.email);
  const principal = (email: string) =>
    db.prepare("SELECT id FROM principals WHERE portal='management' AND email=?").get(email) as
      | { id: string }
      | undefined;
  const platforms = db.prepare('SELECT domain,owner FROM platforms').all() as { domain: string; owner: string }[];
  if (config.operations) {
    // Operations ownership is also checked against admissions evidence and the
    // transfer chain. Pilot invitations still anchor the original owner.
    for (const row of platforms) {
      const email = owners.get(row.domain);
      if (email) {
        const owner = principal(email);
        const original = hasTerm
          ? db.prepare('SELECT originalOwner FROM platform_term WHERE domain=?').get(row.domain)?.originalOwner
          : row.owner;
        if (!owner || original !== owner.id) throw new Error('Invalid platform ownership');
      } else {
        // Mixed profiles must also account for every non-invited platform.
        const anchored =
          hasWorkspace && hasTerm
            ? db
                .prepare(
                  `SELECT 1 FROM admission_workspace w JOIN admission_application a ON a.id=w.application
                   JOIN platform_term t ON t.domain=w.domain
                   WHERE w.domain=? AND w.owner=? AND a.owner=t.originalOwner`
                )
                .get(row.domain, row.owner)
            : undefined;
        if (!anchored) throw new Error('Unanchored platform ownership');
      }
    }
    return;
  }
  // Invitation pilot: config.customers is the external owner register.
  for (const row of platforms) {
    const email = owners.get(row.domain);
    const owner = email ? principal(email) : undefined;
    if (!owner || row.owner !== owner.id) throw new Error('Invalid platform ownership');
    if (hasTerm) {
      const term = db.prepare('SELECT originalOwner FROM platform_term WHERE domain=?').get(row.domain) as
        | { originalOwner: string }
        | undefined;
      if (!term || term.originalOwner !== owner.id) throw new Error('Invalid platform ownership');
    }
  }
  for (const row of db.prepare('SELECT domain,owner FROM pages').all() as { domain: string; owner: string }[]) {
    const email = owners.get(row.domain);
    const owner = email ? principal(email) : undefined;
    if (!owner || row.owner !== owner.id) throw new Error('Invalid page ownership');
  }
  if (hasTransfer && db.prepare('SELECT 1 FROM team_transfer LIMIT 1').get())
    throw new Error('Invalid ownership transfer');
}

export function registerPool(store: Store, domain: string, organization: string) {
  const pool = 'org/' + store.hash('organization', organization);
  const { db } = store;
  const contract = db.get<{ plan: string; owner: string }>('SELECT plan,owner FROM platforms WHERE domain=?', [domain]);
  check(contract && organization, 409);
  // A witnessed transfer can split responsibility for the same organization's
  // products. New admissions still require an existing owner and a common plan.
  const scope = db.get<{ count: number; owns: number; mismatch: number }>(
    `
    SELECT count(*) count, count(*) FILTER(WHERE p.owner=?) owns,
      count(*) FILTER(WHERE p.plan<>?) mismatch FROM platform_term t JOIN platforms p USING(domain)
    WHERE t.pool=? AND t.retired IS NULL`,
    [contract.owner, contract.plan, pool]
  )!;
  check(!scope.mismatch && (!scope.count || scope.owns), 409);
  check(
    db.run("UPDATE platform_term SET pool=? WHERE domain=? AND pool='domain/'||domain", [pool, domain]).changes,
    409
  );
}

export function validateTerms(db: DatabaseSync) {
  const period = db.prepare("SELECT 1 FROM sqlite_master WHERE name='admission_period' AND type='table'").get();
  const base = period
    ? 'coalesce((SELECT deadline FROM admission_period WHERE domain=p.domain),g.until,t.effectiveEnd)'
    : 'coalesce(g.until,t.effectiveEnd)';
  const sponsored = db.prepare("SELECT 1 FROM sqlite_master WHERE name='sponsorship' AND type='table'").get();
  if (sponsored)
    check(
      !db
        .prepare(
          `SELECT 1 FROM sponsorship s LEFT JOIN sponsor_offer o ON o.id=s.offer
    WHERE o.id IS NULL OR o.domain<>s.domain OR EXISTS(SELECT 1 FROM grants g WHERE g.domain=s.domain)`
        )
        .get()
    );
  const deadline = (alias: string, base: string) =>
    sponsored
      ? `coalesce((SELECT deadline FROM sponsorship s WHERE s.domain=${alias}.domain ORDER BY version DESC LIMIT 1),${base})`
      : base;
  for (const sql of [
    'SELECT 1 FROM grant_attribution b LEFT JOIN grants g USING(domain) WHERE g.domain IS NULL',
    `SELECT 1 FROM platforms p LEFT JOIN platform_term t USING(domain) LEFT JOIN trial_history h USING(domain)
      LEFT JOIN grants g USING(domain) LEFT JOIN admission_workspace w USING(domain)
      WHERE t.originT IS NOT h.started OR t.hardEnd IS NOT p.trialEnd OR p.until IS NOT ${deadline('p', base)}
      OR t.pool='' OR (w.id IS NULL AND t.pool<>'domain/'||p.domain)
      OR (w.id IS NOT NULL AND (t.pool NOT LIKE 'org/%' OR w.owner<>p.owner OR w.lineage<>h.lineage))
      OR p.owner IS NOT coalesce((SELECT nextOwner FROM team_transfer x WHERE x.domain=p.domain ORDER BY seq DESC LIMIT 1),t.originalOwner)`,
    `SELECT 1 FROM team_transfer x JOIN platform_term t USING(domain)
      WHERE x.previousOwner IS NOT coalesce((SELECT nextOwner FROM team_transfer y WHERE y.domain=x.domain AND y.seq<x.seq ORDER BY seq DESC LIMIT 1),t.originalOwner)`,
    `SELECT 1 FROM grants g JOIN platforms a USING(domain) LEFT JOIN promotions p ON p.id=g.promotion
      LEFT JOIN grant_attribution b ON b.domain=g.domain JOIN platform_term t ON t.domain=g.domain
      WHERE b.beneficiary IS NOT g.principal OR b.basis<=t.originT OR b.basis>t.hardEnd OR b.basis IS NOT t.effectiveEnd
      OR b.ownership NOT BETWEEN coalesce((SELECT max(seq) FROM team_transfer x WHERE x.domain=a.domain AND x.at<g.at),0)
        AND coalesce((SELECT max(seq) FROM team_transfer x WHERE x.domain=a.domain AND x.at<=g.at),0)
      OR (b.ownership<>0 AND NOT EXISTS(SELECT 1 FROM team_transfer x WHERE x.domain=a.domain AND x.seq=b.ownership))
      OR g.principal IS NOT coalesce((SELECT nextOwner FROM team_transfer x WHERE x.domain=a.domain AND x.seq=b.ownership),t.originalOwner)
      OR a.until<>${deadline('a', 'g.until')} OR p.id IS NULL OR p.kind NOT IN ('percent','days')
      OR g.at<p.starts OR g.at>=p.ends OR (p.plan IS NOT NULL AND p.plan<>a.plan)
      OR p.amount NOT BETWEEN 1 AND CASE p.kind WHEN 'days' THEN 365 ELSE 100 END
      OR g.until<>CASE p.kind WHEN 'days' THEN MAX(b.basis,g.at)+p.amount*86400000 ELSE b.basis END`,
  ])
    check(!db.prepare(sql).get());
}
