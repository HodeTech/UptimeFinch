import type { Journal } from '../subscribers/journal.ts';
import { check, type Store } from '../core.ts';

interface Marker {
  cursor: number;
  token: string | null;
}
interface Restriction {
  seq: number;
  token: string;
  page: string;
  binding: number;
  notice: number;
  report: string;
  workflow: string | null;
  revision: number;
  sequence: number;
  at: number;
  actor: string;
  operation: string;
  digest: string;
}

// A cold writer must compare the checkpoint with the independent journal first.
// Only this writer can append editorial restrictions. Once caught up, ordinary
// publication stays independent of subscriber delivery or journal availability.
const observed = new WeakMap<Store, Marker>();
export function requireArchiveReady(store: Store) {
  const expected = observed.get(store);
  if (!expected) {
    check(!store.db.get('SELECT 1 FROM sender_control'), 503);
    return;
  }
  check(
    store.db.get('SELECT 1 FROM archive_sync WHERE cursor=? AND token IS ?', [expected.cursor, expected.token]),
    503
  );
}

function heads(store: Store, journal: Journal) {
  const local = store.db.get<Marker>('SELECT cursor,token FROM archive_sync WHERE id=1')!;
  const head = journal.db.get<Marker>(
    'SELECT seq cursor,token FROM editorial_withdrawal ORDER BY seq DESC LIMIT 1'
  ) ?? { cursor: 0, token: null };
  check(head.cursor >= local.cursor, 503);
  if (local.cursor)
    check(
      journal.db.get('SELECT 1 FROM editorial_withdrawal WHERE seq=? AND token=?', [local.cursor, local.token]),
      503
    );
  observed.set(store, head);
  return { local, head };
}

// An earlier checkpoint can already contain private translations and votes.
// Keep a body-free marker even before the first save to fence retried commands.
function restrictDraft(store: Store, { page, binding, workflow }: Restriction) {
  const { db } = store;
  if (!workflow || !db.get('SELECT 1 FROM host_claim WHERE page=? AND binding=?', [page, binding])) return;
  const key = [page, binding, workflow];
  check(
    db.run(
      `INSERT INTO editorial_report(page,binding,report,withdrawn) VALUES(?,?,?,1)
       ON CONFLICT(page,binding,report) DO UPDATE SET withdrawn=1,draft=NULL
       WHERE notice IS NULL AND anchor IS NULL AND live IS NULL`,
      key
    ).changes,
    503
  );
  db.run('UPDATE editorial_revision SET entry=NULL WHERE page=? AND binding=? AND report=?', key);
  db.run("UPDATE editorial_decision SET reason='' WHERE page=? AND binding=? AND report=?", key);
}

function erase(store: Store, item: Restriction) {
  const { db } = store;
  const { page, binding, notice, at } = item;
  const entry = db.get<{ report: string; removed: number | null; workflow: string | null }>(
    `SELECT a.report,a.removed,r.report workflow FROM archive_report a
     LEFT JOIN editorial_report r USING(page,binding,notice) WHERE page=? AND binding=? AND notice=?`,
    [page, binding, notice]
  );
  // The backup may predate the report. A reused identity is ambiguous.
  if (!entry) return restrictDraft(store, item);
  check(entry.report === item.report && entry.workflow === item.workflow, 503);
  if (entry.removed !== null) {
    check(entry.removed === at, 503);
    return;
  }
  const updated = db.get<{ through: number }>(
    'UPDATE archive_head SET through=max(through+1,?) WHERE page=? AND binding=? RETURNING through',
    [item.sequence, page, binding]
  )!;
  db.run(
    `UPDATE archive_report SET removed=?,compacted=NULL,sequence=?,revision=max(revision+1,?) WHERE page=? AND binding=? AND notice=?`,
    [at, updated.through, item.revision, page, binding, notice]
  );
  db.run("UPDATE notices SET translations='{}',stale='[]' WHERE page=? AND id=?", [page, notice]);
  db.run('DELETE FROM projection_switch WHERE page=? AND binding=?', [page, binding]);
  const revisions = 'SELECT seq FROM publication_event WHERE page=? AND binding=? AND eventId=?';
  db.run(`UPDATE fanout SET finished=? WHERE page=? AND finished IS NULL AND seq IN (${revisions})`, [
    at,
    page,
    page,
    binding,
    notice,
  ]);
  db.run(
    `UPDATE delivery_intent SET canceled=?,state='withheld',reason='withdrawal'
          WHERE page=? AND state IN ('pending','leased','held') AND seq IN (${revisions})`,
    [at, page, page, binding, notice]
  );
  db.run('INSERT OR IGNORE INTO publication_command VALUES(?,?,?,?,?)', [
    page,
    item.actor,
    item.operation,
    item.digest,
    at,
  ]);
  check(
    db.get('SELECT 1 FROM publication_command WHERE page=? AND actor=? AND operation=? AND digest=?', [
      page,
      item.actor,
      item.operation,
      item.digest,
    ]),
    503
  );
  store.event(item.actor, 'withdraw', page, 'publication', { page });
  db.run(
    `UPDATE pages SET dirty=1,retry=0,version=version+1,updated=max(updated,?)
    WHERE id=? AND EXISTS(SELECT 1 FROM page_identity WHERE page=? AND binding=?)`,
    [at, page, page, binding]
  );
}

// Called under the paired transactions. Each batch is restartable and bounded.
export function reconcileArchive(store: Store, journal: Journal) {
  const { local, head } = heads(store, journal);
  if (head.cursor === local.cursor) return true;
  const batch = journal.db.all<Restriction>('SELECT * FROM editorial_withdrawal WHERE seq>? ORDER BY seq LIMIT 100', [
    local.cursor,
  ]);
  for (const [offset, row] of batch.entries()) {
    check(row.seq === local.cursor + offset + 1, 503);
    erase(store, row);
    store.db.run('UPDATE archive_sync SET cursor=?,token=?', [row.seq, row.token]);
  }
  return local.cursor + batch.length === head.cursor;
}

// The surrounding editorial transaction has checked scope, authority, command
// digest and expected version. Remove the old file before acknowledging the
// independent restriction. A crash between commits is repaired by reconciliation.
export function withdrawReport(
  store: Store,
  page: string,
  host: string,
  actor: string,
  operation: string,
  notice: number
) {
  const { db, registry } = store;
  const command = db.get<{ digest: string }>(
    'SELECT digest FROM publication_command WHERE page=? AND actor=? AND operation=?',
    [page, actor, operation]
  );
  check(command, 409);
  const target = db.get<Pick<Restriction, 'report' | 'binding' | 'revision' | 'sequence' | 'workflow'>>(
    `SELECT a.report,a.binding,a.revision+1 revision,h.through+1 sequence,r.report workflow
     FROM current_archive a JOIN archive_head h USING(page,binding)
     LEFT JOIN editorial_report r USING(page,binding,notice) WHERE page=? AND notice=?`,
    [page, notice]
  );
  check(target, 409);
  check(
    registry &&
      db.get('SELECT 1 FROM sender_control WHERE anchor=?', [store.hash('subscriber-journal', registry.anchor)]),
    503
  );
  registry.db.transaction(() => {
    registry.current();
    const { local, head } = heads(store, registry);
    check(local.cursor === head.cursor, 503);
    const row = registry.db.get<Restriction>(
      `INSERT INTO editorial_withdrawal(page,binding,notice,report,revision,sequence,at,actor,operation,digest,workflow)
      VALUES(?,?,?,?,?,?,?,?,?,?,?) RETURNING *`,
      [
        page,
        target.binding,
        notice,
        target.report,
        target.revision,
        target.sequence,
        store.now,
        actor,
        operation,
        command.digest,
        target.workflow,
      ]
    )!;
    erase(store, row);
    db.run('UPDATE archive_sync SET cursor=?,token=?', [row.seq, row.token]);
    store.invalidateProjection?.(host);
    observed.set(store, { cursor: row.seq, token: row.token });
  });
}
