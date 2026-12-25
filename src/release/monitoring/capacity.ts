import type { Store } from '../core.ts';
import type { Candidate } from '../admissions/proposal.ts';

export function requested(candidate: Candidate) {
  const kinds = [
    ...candidate.manifest.components.map((c) => c.source.kind),
    ...(candidate.requests ?? []).map((q) => q.preference.kind),
  ];
  return { checks: kinds.filter((k) => k === 'probe').length, series: kinds.filter((k) => k === 'traffic').length };
}

// A pending replacement of the same kind already occupies a slot. Reserve a
// different kind separately until the old registration actually ends.
export function poolUsage(store: Store, pool: string, at: number, except?: { page: string; key: string }) {
  const counts = store.db.get<{ checks: number; series: number }>(
    `WITH live AS MATERIALIZED (
     SELECT p.id page,i.binding,p.owner FROM platform_term t JOIN pages p USING(domain)
     JOIN page_identity i ON i.page=p.id WHERE t.pool=? AND t.retired IS NULL AND p.state='active'),
    assigned AS MATERIALIZED (
     SELECT l.page,l.binding,r.key,json_extract(r.source,'$.kind') kind FROM live l
     JOIN source_registration r USING(page,binding) JOIN service s ON s.page=l.page AND s.publicKey=r.key
     WHERE s.retiredAt IS NULL AND r.starts<=? AND (r.ends IS NULL OR r.ends>?)),
    occupied AS (
     SELECT kind FROM assigned UNION ALL
     SELECT json_extract(q.payload,'$.kind') FROM live l JOIN monitor_request q USING(page,binding,owner)
     JOIN service s ON s.page=l.page AND s.publicKey=q.key
     WHERE q.payload IS NOT NULL AND s.retiredAt IS NULL AND (q.page<>? OR q.key<>?)
     AND NOT EXISTS(SELECT 1 FROM assigned a WHERE a.page=q.page AND a.key=q.key AND a.kind=json_extract(q.payload,'$.kind')))
     SELECT count(*) FILTER(WHERE kind='probe') checks,count(*) FILTER(WHERE kind='traffic') series FROM occupied`,
    [pool, at, at, except?.page ?? '', except?.key ?? '']
  )!;
  return counts;
}

// Reservations move to the live query exactly once, on opening.
export function reservedUsage(store: Store, organization: string, pool: string, exclude = '') {
  const rows = store.db.all<{ candidate: string }>(
    `SELECT a.candidate FROM admission_task t JOIN admission_application a ON a.id=t.application AND a.version=t.version
     LEFT JOIN admission_workspace w ON w.application=a.id LEFT JOIN platform_term p ON p.domain=w.domain
     WHERE t.organization=? AND t.state IN ('preparing','ready') AND t.application<>? AND p.retired IS NULL
     AND (p.pool=? OR (w.id IS NULL AND t.state='preparing' AND ?))
     AND NOT EXISTS (SELECT 1 FROM pages WHERE id=w.id)`,
    [organization, exclude, pool, Number(pool === 'org/' + store.hash('organization', organization))]
  );
  const total = { checks: 0, series: 0 };
  for (const row of rows) {
    const n = requested(JSON.parse(row.candidate));
    total.checks += n.checks;
    total.series += n.series;
  }
  return total;
}
