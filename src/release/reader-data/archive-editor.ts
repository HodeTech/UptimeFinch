import { check, day, type Store } from '../core.ts';
import type { Language, Notice } from '../public.ts';
import { archiveLimit } from './archive.ts';
import { requireArchiveReady } from './archive-restrictions.ts';

type Entry = Pick<Notice, 'id' | 'at' | 'edited' | 'kind' | 'service'> & {
  report: string;
  workflow: string | null;
  affected: string;
  stale: string;
  translations: string;
};

// Never use the bounded front page as an authority check. Older reports must
// remain reachable for translation, correction and withdrawal.
function entries(
  store: Store,
  page: string,
  where: string,
  params: (string | number)[],
  limit: number
): (Notice & { report: string; workflow: string | null })[] {
  requireArchiveReady(store);
  return store.db
    .all<Entry>(
      `SELECT n.id,n.at,n.edited,n.kind,n.service,n.translations,n.stale,a.report,r.report workflow,
      (SELECT json_group_array(s.label) FROM notice_scope k JOIN service s USING(page,publicKey)
       WHERE k.page=a.page AND k.notice=a.notice AND s.retiredAt IS NULL
       AND (r.notice IS NULL OR k.publicKey IN (SELECT value FROM json_each(t.candidate,'$.keys')))) affected
    FROM current_archive a CROSS JOIN notices n ON n.page=a.page AND n.id=a.notice
    LEFT JOIN editorial_report r ON r.page=a.page AND r.binding=a.binding AND r.notice=a.notice
    LEFT JOIN editorial_event t ON t.page=r.page AND t.binding=r.binding AND t.notice=r.notice AND t.head=1
    WHERE a.page=? AND ${where} ORDER BY a.published DESC,a.report DESC LIMIT ?`,
      [page, ...params, limit]
    )
    .map((row) => ({
      ...row,
      affected: JSON.parse(row.affected),
      translations: JSON.parse(row.translations),
      stale: JSON.parse(row.stale),
    }));
}
export function editorialPage(store: Store, page: string, before?: string) {
  const anchor =
    before === undefined
      ? undefined
      : store.db.get<{ published: number; report: string }>(
          'SELECT published,report FROM current_archive WHERE page=? AND report=?',
          [page, before]
        );
  check(before === undefined || anchor, 404);
  const items = anchor
    ? entries(store, page, '(a.published,a.report)<(?,?)', [anchor.published, anchor.report], 31)
    : entries(store, page, '1', [], 31);
  const more = items.length > 30;
  if (more) items.pop();
  return { items, next: more ? items.at(-1)!.report : undefined };
}
export function editorialNotice(store: Store, page: string, key: string) {
  if (!/^[1-9]\d{0,15}$/u.test(key)) return;
  return entries(store, page, 'a.notice=?', [key], 1)[0];
}

export function translatedArchive(store: Store, page: string, languages: Language[], days: 90 | 365) {
  requireArchiveReady(store);
  const from = (Math.floor(store.now / day) - days + 1) * day;
  return !store.db.get(
    `SELECT 1 FROM (
    SELECT page,notice FROM current_archive WHERE page=? AND published>=? ORDER BY published DESC,report DESC LIMIT ?
  ) a CROSS JOIN notices n ON n.page=a.page AND n.id=a.notice CROSS JOIN json_each(?) l
  WHERE trim(coalesce(json_extract(n.translations,'$.'||l.value),''))='' OR
    EXISTS(SELECT 1 FROM json_each(n.stale) WHERE value=l.value) LIMIT 1`,
    [page, from, archiveLimit, JSON.stringify(languages)]
  );
}

// A translation-only change is a public revision but never a subscriber event.
export function advanceTranslation(store: Store, page: string, notice: number) {
  const { db } = store;
  const row = db.get<{ through: number }>(
    `UPDATE archive_head SET through=through+1
   WHERE page=? AND binding=(SELECT binding FROM current_archive WHERE page=? AND notice=?) RETURNING through`,
    [page, page, notice]
  );
  check(row, 409);
  check(
    db.run(
      "UPDATE archive_report SET sequence=?,revision=revision+1,event='e'||lower(hex(randomblob(16))) WHERE page=? AND notice=? AND removed IS NULL",
      [row.through, page, notice]
    ).changes === 1,
    409
  );
}
