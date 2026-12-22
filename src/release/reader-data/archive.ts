import type { DatabaseSync } from 'node:sqlite';
import type { Language } from '../public.ts';
import type { Archive, PublicReport } from './types.ts';
import { check, day, type Store } from '../core.ts';
import { requireArchiveReady } from './archive-restrictions.ts';
export { requireArchiveReady };

export { archiveSchema } from './archive-schema.ts';
export function validateArchive(db: DatabaseSync) {
  for (const invalid of [
    `SELECT 1 FROM publication_fence f LEFT JOIN publication_event e ON e.page=f.page AND e.seq=f.seq
     WHERE e.binding IS NOT f.binding OR f.started<e.approvedAt OR typeof(f.started)<>'integer' OR f.started>8640000000000000
     OR EXISTS(SELECT 1 FROM publication_receipt r WHERE r.page=f.page AND r.seq=f.seq)`,
    `SELECT 1 FROM projection_switch s WHERE s.started < -1 OR typeof(s.started)<>'integer' OR
     json_type(s.sequences)<>'array' OR json_type(s.payload)<>'object' OR json_extract(s.payload,'$.binding') IS NOT s.binding
     OR EXISTS(SELECT 1 FROM json_each(s.sequences) j LEFT JOIN publication_event e ON e.page=s.page AND e.seq=j.value
       WHERE j.type<>'integer' OR e.binding IS NOT s.binding OR (s.started>=0 AND s.started<e.approvedAt))
     OR (SELECT count(distinct value) FROM json_each(s.sequences))<>json_array_length(s.sequences)`,
    `SELECT 1 FROM notice_scope n LEFT JOIN archive_report a ON a.page=n.page AND a.notice=n.notice
      WHERE a.notice IS NULL`,
    `SELECT 1 FROM archive_state s LEFT JOIN archive_report a ON a.page=s.page AND a.notice=s.notice
      JOIN notice_scope n ON n.page=s.page AND n.notice=s.notice AND n.publicKey=s.publicKey
      WHERE a.binding IS NOT s.binding OR n.isState<>1`,
    `SELECT 1 FROM notice_scope n JOIN archive_report a ON a.page=n.page AND a.notice=n.notice
      LEFT JOIN archive_state s ON s.page=a.page AND s.binding=a.binding AND s.publicKey=n.publicKey
      WHERE n.isState=1 AND (s.notice IS NULL OR s.notice<n.notice)`,
    `SELECT 1 FROM host_claim c LEFT JOIN archive_head h USING(page,binding) WHERE h.page IS NULL OR
    h.projectedThrough>h.through OR length(h.epoch)<>32 OR h.epoch GLOB '*[^a-f0-9]*' OR h.through<>coalesce((SELECT max(sequence) FROM archive_report a WHERE a.page=h.page AND a.binding=h.binding),0)`,
    `SELECT 1 FROM publication_event e LEFT JOIN archive_report a ON a.page=e.page AND a.notice=e.eventId
    WHERE (e.revision=1 AND a.binding IS NOT e.binding) OR (a.binding=e.binding AND a.revision<e.revision)`,
    `SELECT 1 FROM archive_report a JOIN notices n ON n.page=a.page AND n.id=a.notice
    WHERE a.published<>n.at OR a.revision<=a.membershipChanges OR a.published<0 OR a.revision<1 OR a.sequence<1 OR
    a.reviewAt<(a.published/86400000+400)*86400000 OR (a.compacted IS NOT NULL AND a.compacted<a.reviewAt) OR
    (a.removed IS NOT NULL AND (a.compacted IS NOT NULL OR a.removed<1 OR a.revision<2)) OR
    length(a.report)<>33 OR substr(a.report,1,1)<>'r' OR substr(a.report,2) GLOB '*[^a-f0-9]*' OR
    length(a.event)<>33 OR substr(a.event,1,1)<>'e' OR substr(a.event,2) GLOB '*[^a-f0-9]*' OR
    ((a.removed IS NOT NULL OR a.compacted IS NOT NULL) AND (n.translations<>'{}' OR n.stale<>'[]')) OR
    (a.removed IS NULL AND a.compacted IS NULL AND (n.translations='{}' OR json_type(n.translations)<>'object')) OR
    NOT EXISTS(SELECT 1 FROM publication_event e WHERE a.page=e.page AND a.binding=e.binding AND a.notice=e.eventId AND e.revision=1)`,
  ])
    check(!db.prepare(invalid).get(), 503);
  check(
    db
      .prepare(
        `SELECT 1 FROM archive_sync WHERE id=1 AND cursor>=(SELECT count(*) FROM archive_report WHERE removed IS NOT NULL)
        AND ((cursor=0 AND token IS NULL) OR (cursor>0 AND length(token)=64 AND token NOT GLOB '*[^a-f0-9]*'))`
      )
      .get(),
    503
  );
}

interface Head {
  projectedThrough: number;
  through: number;
  epoch: string;
  policy: string | null;
  edge: string | null;
}

export const archiveLimit = 512;
type Item = Omit<PublicReport, 'keys' | 'translations'> & {
  keys: string;
  translations: string;
  stale: string;
  sequence: number;
  notice: number;
  inWindow: number | null;
};
// Keep the visible set bounded and sequence its changes. Count eviction is a
// feed removal only. The original report and its editorial history remain intact.
function membership(
  store: Store,
  page: string,
  binding: number,
  head: Head,
  rows: Item[],
  from: number,
  reset: boolean
) {
  const { db } = store;
  const members = new Set(rows.map((r) => r.notice));
  const prior = db.all<{ notice: number; published: number }>(
    'SELECT notice,published FROM archive_report INDEXED BY archive_window WHERE page=? AND binding=? AND inWindow=1 AND removed IS NULL',
    [page, binding]
  );
  for (const { notice, published } of prior) {
    if (members.has(notice)) continue;
    if (reset || published < from) {
      db.run('UPDATE archive_report SET inWindow=NULL WHERE page=? AND notice=?', [page, notice]);
      continue;
    }
    db.run(
      'UPDATE archive_report SET inWindow=0,sequence=?,revision=revision+1,membershipChanges=membershipChanges+1 WHERE page=? AND notice=?',
      [++head.through, page, notice]
    );
  }
  const additions: number[] = [];
  for (const row of rows) {
    if (row.inWindow === 1) continue;
    // A burst can overflow the first published window. A previously unseen
    // row below its checkpoint needs a fresh sequence when a slot opens.
    if (reset || (row.inWindow === null && row.sequence > head.projectedThrough)) additions.push(row.notice);
    else {
      const next = db.get<{ event: string; revision: number }>(
        `UPDATE archive_report SET inWindow=1,sequence=?,revision=revision+1,membershipChanges=membershipChanges+1,
      event='e'||lower(hex(randomblob(16))) WHERE page=? AND notice=? RETURNING event,revision`,
        [++head.through, page, row.notice]
      )!;
      Object.assign(row, next);
    }
  }
  if (additions.length)
    db.run('UPDATE archive_report SET inWindow=1 WHERE page=? AND notice IN (SELECT value FROM json_each(?))', [
      page,
      JSON.stringify(additions),
    ]);
}
export function archive(store: Store, page: string, binding: number, languages: Language[], days: 90 | 365): Archive {
  const { db } = store;
  requireArchiveReady(store);
  const head = db.get<Head>(
    'SELECT h.* FROM archive_head h JOIN page_identity i USING(page,binding) WHERE page=? AND binding=?',
    [page, binding]
  );
  check(head, 503);
  const from = (Math.floor(store.now / day) - days + 1) * day;
  const rows = db.all<Item>(
    `SELECT a.report id,a.event,a.published,a.revision,a.sequence,a.notice,a.inWindow,n.kind,n.stale,n.translations,
    CASE WHEN a.revision>a.membershipChanges+1 THEN n.edited END corrected,e.scope keys
    FROM archive_report a INDEXED BY archive_timeline
    CROSS JOIN notices n ON n.page=a.page AND n.id=a.notice
    CROSS JOIN publication_event e ON e.page=a.page AND e.binding=a.binding AND e.eventId=a.notice AND e.revision=1
    WHERE a.page=? AND a.binding=? AND a.removed IS NULL AND a.compacted IS NULL AND a.published>=?
    ORDER BY a.published DESC,a.report DESC LIMIT ?`,
    [page, binding, from, archiveLimit + 1]
  );
  const edge = rows.length > archiveLimit ? rows.pop()!.id : null;
  const revision =
    days === 365 ? store.config.retention?.find((p) => p.page === page && p.binding === binding)?.revision : undefined;
  const policy = JSON.stringify([languages, days, revision]);
  const reset = head.policy !== policy;

  membership(store, page, binding, head, rows, from, reset);
  if (reset || head.edge !== edge || head.through !== head.projectedThrough) {
    head.epoch = db.get<Head>(
      `UPDATE archive_head SET policy=?,edge=?,through=?,projectedThrough=?,
      epoch=CASE WHEN ? THEN lower(hex(randomblob(16))) ELSE epoch END WHERE page=? AND binding=? RETURNING epoch`,
      [policy, edge, head.through, head.through, Number(reset), page, binding]
    )!.epoch;
  }
  const reports = rows.map(
    ({ keys, translations, stale, sequence: _sequence, notice: _notice, inWindow: _window, ...item }) => {
      const values = JSON.parse(translations);
      const withheld = JSON.parse(stale) as Language[];
      const copy: PublicReport['translations'] = {};
      for (const l of languages) if (values[l] && !withheld.includes(l)) copy[l] = values[l];
      const original = !withheld.length && languages.some((l) => !copy[l]) ? languages.find((l) => copy[l]) : undefined;
      return { ...item, keys: JSON.parse(keys), translations: copy, ...(original ? { original } : {}) };
    }
  );
  const { through, epoch } = head;
  const floor = Math.max(0, through - 1024);
  const visible = new Set(reports.map((r) => r.id));
  const changes: Archive['changes'] = [];
  for (const { sequence, report, revision, event, published, removed, inWindow } of db.all<{
    sequence: number;
    report: string;
    revision: number;
    event: string;
    published: number;
    inWindow: number | null;
    removed: number | null;
  }>(
    'SELECT sequence,report,revision,event,published,removed,inWindow FROM archive_report WHERE page=? AND binding=? AND sequence>? ORDER BY sequence LIMIT 1024',
    [page, binding, floor]
  )) {
    if (removed !== null) changes.push({ sequence, report, revision, action: 'remove' });
    else if (inWindow === 0 && edge && published >= from)
      changes.push({ sequence, report, revision, action: 'remove', evicted: true });
    else if (visible.has(report))
      changes.push({ sequence, report, revision, event, published, action: revision === 1 ? 'publish' : 'correct' });
  }
  return { reports, changes, through, floor, epoch, ...(edge ? { truncated: true } : {}) };
}

// Preserve unresolved impact through the retention boundary. Revisit it on
// the following UTC day so one long-running incident cannot starve cleanup.
export function cleanArchive(store: Store) {
  const { db, now } = store;
  return db.transaction(() => {
    const batch = db.all<{ page: string; notice: number; open: number }>(
      `
      SELECT a.page,a.notice,n.kind IN ('incident','maintenance') AND EXISTS(
        SELECT 1 FROM notice_scope s JOIN page_identity i USING(page)
        JOIN service v USING(page,publicKey)
        WHERE s.page=a.page AND s.notice=a.notice AND s.isState=1 AND i.binding=a.binding AND v.retiredAt IS NULL
        AND NOT EXISTS(SELECT 1 FROM notice_scope newer WHERE newer.page=s.page AND newer.publicKey=s.publicKey
          AND newer.isState=1 AND newer.notice>s.notice)
      ) OR EXISTS(SELECT 1 FROM editorial_event t JOIN page_identity USING(page,binding)
        WHERE t.page=a.page AND t.notice=a.notice AND t.head=1 AND t.active=1) AS open
      FROM archive_report a INDEXED BY archive_retention CROSS JOIN notices n ON n.page=a.page AND n.id=a.notice
      WHERE a.reviewAt<=? AND a.removed IS NULL AND a.compacted IS NULL
      ORDER BY a.reviewAt LIMIT 100`,
      [now]
    );
    let count = 0;
    for (const { page, notice, open } of batch) {
      if (open) {
        db.run('UPDATE archive_report SET reviewAt=? WHERE page=? AND notice=?', [
          (Math.floor(now / day) + 1) * day,
          page,
          notice,
        ]);
        continue;
      }
      db.run('UPDATE archive_report SET compacted=? WHERE page=? AND notice=?', [now, page, notice]);
      db.run("UPDATE notices SET translations='{}',stale='[]' WHERE page=? AND id=?", [page, notice]);
      count++;
    }
    return count;
  });
}
