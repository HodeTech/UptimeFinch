import type { DatabaseSync } from 'node:sqlite';
import { check, day, minute, type Store } from '../core.ts';
import { isContractId } from '../../domain/contracts.ts';
import type { Entry, Report, Decision } from './types.ts';

export interface RecordRow {
  entry: string;
  state: Entry['state'];
  deadline: number | null;
  reviewer: string | null;
  approved: number | null;
  context: string;
  plan: string;
  authorGrant: number;
  reviewGrant: number | null;
  publisher: string | null;
  publishGrant: number | null;
}
function decode(row: RecordRow): Entry {
  const e = JSON.parse(row.entry) as Entry;
  e.state = row.state;
  if (row.reviewer) e.reviewer = row.reviewer;
  if (row.approved !== null) e.approved = row.approved;
  if (row.deadline !== null) e.deadline = row.deadline;
  return e;
}
interface Head extends Omit<Report, 'draft' | 'live' | 'withdrawn' | 'held'> {
  id: number;
  held: number;
  draft: string | null;
  live: string | null;
  withdrawn: number;
}
const columns = `SELECT p.id,p.page,p.binding,p.report,p.version,p.notice,p.anchor,p.withdrawn,
 EXISTS(SELECT 1 FROM maintenance_job j WHERE j.page=p.page AND j.binding=p.binding
   AND j.report=p.report AND j.state='held') held,
 (SELECT json_object('entry',entry,'state',state,'deadline',deadline,'reviewer',reviewer,'approved',approved)
 FROM editorial_revision d WHERE d.page=p.page AND d.binding=p.binding AND d.report=p.report AND d.revision=p.draft) draft,
 (SELECT json_object('entry',entry,'state',state,'deadline',deadline,'reviewer',reviewer,'approved',approved)
 FROM editorial_revision l WHERE l.page=p.page AND l.binding=p.binding AND l.report=p.report AND l.revision=p.live) live
 FROM editorial_report p WHERE page=? AND binding=?`;
function head({ draft, live, withdrawn, held, ...h }: Head): Report & { id: number } {
  return {
    ...h,
    withdrawn: !!withdrawn,
    held: !!held,
    ...(draft && { draft: decode(JSON.parse(draft)) }),
    ...(live && { live: decode(JSON.parse(live)) }),
  };
}
export function getReport(store: Store, page: string, binding: number, report: string): Report {
  check(isContractId(report));
  const row = store.db.get<Head>(columns + ' AND report=?', [page, binding, report]);
  return row ? head(row) : { page, binding, report, notice: null, anchor: null, version: 0, withdrawn: false };
}
// A delivery worker never needs the private draft or its review comments.
export function publicationHead(
  store: Store,
  page: string,
  binding: number,
  notice: number,
  revision: number,
  historical = false
): Report | undefined {
  const row = store.db.get<RecordRow & { report: string; anchor: string; version: number }>(
    `SELECT r.*,p.anchor,p.version FROM editorial_report p JOIN editorial_revision r USING(page,binding,report)
  WHERE p.page=? AND p.binding=? AND p.notice=? AND p.withdrawn=0 AND (? OR p.live=r.revision) AND r.revision=? AND r.entry IS NOT NULL`,
    [page, binding, notice, Number(historical), revision]
  );
  if (row)
    return {
      page,
      binding,
      notice,
      report: row.report,
      version: row.version,
      anchor: row.anchor,
      withdrawn: false,
      live: decode(row),
    };
}
export function listReports(store: Store, page: string, binding: number, before = Number.MAX_SAFE_INTEGER) {
  check(Number.isSafeInteger(before) && before > 0);
  return store.db
    .all<Head>(columns + ' AND version>0 AND id<? ORDER BY id DESC LIMIT 21', [page, binding, before])
    .map(head);
}
export const key = (r: Report) => [r.page, r.binding, r.report];
export const selector = 'page=? AND binding=? AND report=?';
export function rowFor(store: Store, r: Report, e: Entry) {
  const row = store.db.get<RecordRow>('SELECT * FROM editorial_revision WHERE ' + selector + ' AND revision=?', [
    ...key(r),
    e.revision,
  ]);
  check(row?.entry, 409);
  return row;
}
export function decisions(store: Store, page: string, binding: number, report: string) {
  return store.db.all<Decision>(
    'SELECT revision,action,actor,at,reason FROM editorial_decision WHERE ' +
      selector +
      ' ORDER BY version DESC LIMIT 100',
    [page, binding, report]
  );
}
export function timeline(store: Store, page: string, binding: number, report: string) {
  return store.db
    .all<RecordRow>(
      'SELECT * FROM editorial_revision WHERE ' + selector + ' AND entry IS NOT NULL ORDER BY revision DESC LIMIT 50',
      [page, binding, report]
    )
    .map(decode);
}
export function editorialCleanup(store: Store) {
  store.db.run('DELETE FROM editorial_receipt WHERE at<?', [store.now - 90 * day]);
  store.db.run('DELETE FROM editorial_attempt WHERE at<=?', [store.now - minute]);
  const { db } = store;
  db.transaction(() => {
    const expired = db.all<Pick<Report, 'page' | 'binding' | 'report'> & { revision: number }>(
      'SELECT page,binding,report,revision FROM editorial_private WHERE at<uptimefinch_now()*1000-? ORDER BY at LIMIT 100',
      [90 * day]
    );
    for (const { page, binding, report, revision } of expired) {
      const values = [page, binding, report, revision];
      db.run('UPDATE editorial_report SET draft=NULL WHERE ' + selector + ' AND draft=?', values);
      db.run("UPDATE editorial_revision SET state='cancelled',entry=NULL WHERE " + selector + ' AND revision=?', values);
      db.run("UPDATE editorial_decision SET reason='' WHERE " + selector + ' AND revision=?', values);
    }
  });
}
export function validateEditorial(db: DatabaseSync) {
  check(!db.prepare(`SELECT 1 FROM editorial_retirement JOIN page_identity USING(page,binding)
 UNION ALL SELECT 1 FROM editorial_event e LEFT JOIN page_identity i USING(page,binding)
 WHERE e.head=1 AND i.page IS NULL
 UNION ALL SELECT 1 FROM editorial_template t LEFT JOIN page_identity i USING(page,binding)
 WHERE i.page IS NULL LIMIT 1`).get(), 503);
  check(
    !db
      .prepare(
        `SELECT 1 FROM editorial_report p LEFT JOIN archive_report a USING(page,binding,notice)
 LEFT JOIN page_identity i USING(page,binding) LEFT JOIN editorial_retirement z USING(page,binding)
 LEFT JOIN editorial_revision d ON d.page=p.page AND d.binding=p.binding AND d.report=p.report AND d.revision=p.draft
 LEFT JOIN editorial_revision l ON l.page=p.page AND l.binding=p.binding AND l.report=p.report AND l.revision=p.live
 WHERE (p.notice IS NULL)<>(p.anchor IS NULL) OR p.anchor IS NOT a.report
 OR (p.notice IS NOT NULL AND p.withdrawn<>(a.removed IS NOT NULL OR a.compacted IS NOT NULL))
 OR (p.withdrawn=1 AND (p.draft IS NOT NULL OR p.live IS NOT NULL))
 OR (p.version=0 AND (p.withdrawn<>1 OR p.notice IS NOT NULL))
 OR p.version<>(SELECT count(*) FROM editorial_decision x WHERE x.page=p.page AND x.binding=p.binding AND x.report=p.report)
 OR p.version IS NOT (SELECT coalesce(max(x.version),0) FROM editorial_decision x WHERE x.page=p.page AND x.binding=p.binding AND x.report=p.report)
 OR (p.draft IS NOT NULL AND (d.entry IS NULL OR d.state IN ('published','cancelled')))
 OR (p.live IS NOT NULL AND (l.entry IS NULL OR l.state<>'published'))
 OR (i.page IS NULL AND ((z.page IS NULL AND p.version>0) OR p.live IS NOT NULL OR p.draft IS NOT NULL))
 OR (i.page IS NOT NULL AND p.notice IS NOT NULL AND p.withdrawn=0 AND NOT EXISTS(
 SELECT 1 FROM editorial_event e WHERE e.page=p.page AND e.binding=p.binding AND e.notice=p.notice AND e.head=1 AND e.revision=p.live))
 LIMIT 1`
      )
      .get(),
    503
  );
  check(
    !db
      .prepare(
        `SELECT 1 FROM editorial_revision r JOIN editorial_report p USING(page,binding,report)
 LEFT JOIN editorial_private x USING(page,binding,report,revision)
 LEFT JOIN editorial_event e ON e.page=p.page AND e.binding=p.binding AND e.notice=p.notice AND e.revision=r.revision
 WHERE r.plan NOT IN ('launch','team','scale') OR r.state NOT IN ('draft','submitted','approved','returned','rejected','cancelled','published')
 OR (r.state IN ('approved','submitted','published') AND r.deadline IS NULL)
 OR (r.state='published' AND r.publishGrant IS NULL)
 OR (r.approved IS NOT NULL AND (r.deadline IS NULL OR r.approved>=r.deadline))
 OR (r.entry IS NULL AND p.withdrawn=0 AND r.state<>'cancelled') OR (r.entry IS NOT NULL AND p.withdrawn=1)
 OR (x.page IS NOT NULL)<>(r.entry IS NOT NULL AND r.state<>'published')
 OR (x.page IS NOT NULL AND x.at IS NOT (SELECT max(at) FROM editorial_decision d
   WHERE d.page=x.page AND d.binding=x.binding AND d.report=x.report AND d.revision=x.revision))
 OR (r.entry IS NOT NULL AND json_extract(r.entry,'$.revision') IS NOT r.revision)
 OR (r.state='published' AND (r.publisher IS NULL OR e.revision IS NULL OR
 (r.entry IS NOT NULL AND json_extract(r.entry,'$.candidate') IS NOT json(e.candidate))))
 OR (r.state IN ('approved','published') AND r.plan<>'launch' AND
 (r.reviewer IS NULL OR r.approved IS NULL OR r.reviewGrant IS NULL OR r.reviewer=json_extract(r.entry,'$.author')))
 LIMIT 1`
      )
      .get(),
    503
  );

  check(
    !db
      .prepare(
        `SELECT 1 FROM editorial_decision d JOIN editorial_revision r USING(page,binding,report,revision)
 WHERE (d.action IN ('save','submit') AND r.entry IS NOT NULL AND d.actor IS NOT json_extract(r.entry,'$.author'))
 OR (r.entry IS NULL AND d.reason<>'')
 OR (d.action IN ('approve','return','reject') AND d.actor IS NOT r.reviewer)
 OR (d.action='publish' AND d.actor IS NOT r.publisher)
 OR (d.action IN ('active','awaiting-verification') AND d.actor<>'calendar') LIMIT 1`
      )
      .get(),
    503
  );
  check(
    !db
      .prepare(
        `SELECT 1 FROM editorial_receipt h LEFT JOIN editorial_decision d
 ON h.page=d.page AND h.binding=d.binding AND d.report=json_extract(h.receipt,'$.report')
 AND d.version=json_extract(h.receipt,'$.version')
 WHERE d.actor IS NOT h.actor OR d.revision IS NOT json_extract(h.receipt,'$.revision')
 OR json_extract(h.receipt,'$.state') IS NOT CASE d.action WHEN 'publish' THEN 'pending' WHEN 'withdraw' THEN 'withdrawn' ELSE 'private' END
 LIMIT 1`
      )
      .get(),
    503
  );
  check(
    !db
      .prepare(
        `SELECT 1 FROM editorial_event e LEFT JOIN editorial_report p USING(page,binding,notice)
 LEFT JOIN editorial_revision r USING(page,binding,report,revision)
 WHERE r.state IS NOT 'published' LIMIT 1`
      )
      .get(),
    503
  );
}
