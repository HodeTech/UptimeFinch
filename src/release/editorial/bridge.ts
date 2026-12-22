import type { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { check, type Store } from '../core.ts';
import { approvePublication, identity, services } from '../identity.ts';
import { frontPage, getPage } from '../publication.ts';
import { requireArchiveReady, withdrawReport } from '../reader-data/archive-restrictions.ts';
import type { Candidate, Entry, Estimate, Report } from './types.ts';

// Prior matches are relevant to corrections and closure. Routine progress
// and future windows must match the newly approved scope on their own.
export function followsPrior(c: Candidate) {
  return (
    c.change === 'correction' || (c.change === 'update' && ['resolved', 'completed', 'cancelled'].includes(c.stage))
  );
}
export function estimate(
  store: Store,
  page: string,
  binding: number,
  candidate: Candidate,
  notice: number | null
): Estimate {
  const category = candidate.interval || candidate.draftWindow ? 'maintenance' : 'incident';
  const digest = createHash('sha256').update(
    JSON.stringify([page, binding, category, candidate.keys, candidate.notify])
  );
  let count = 0;
  // A receipt can arrive after this decision. Include possible acceptances
  // in the upper bound, tracing each inherited key to a direct match with
  // uninterrupted consent. Dispatch still requires actual acceptance.
  const rows = store.db.raw.prepare(`SELECT m.generation,p.version,p.choices FROM enrollment m
 JOIN preference p ON p.generation=m.generation AND p.version=(SELECT max(version) FROM preference WHERE generation=m.generation)
 JOIN destination d ON d.generation=m.generation
 WHERE m.page=? AND m.binding=? AND m.withdrawn IS NULL
 AND NOT EXISTS(SELECT 1 FROM locale_hold h WHERE h.generation=m.generation AND h.version>0)
 AND json_extract(p.choices,?)=1 AND (json_extract(p.choices,'$.all')=1
 OR EXISTS(SELECT 1 FROM json_each(p.choices,'$.keys') k WHERE k.value IN (SELECT value FROM json_each(?)))
 OR EXISTS(
   WITH prior(seq,keys) AS (
     SELECT seq,keys FROM report_consent WHERE generation=m.generation AND report=?
     UNION ALL
     SELECT seq,eligibleKeys FROM delivery_intent INDEXED BY deliveries_order WHERE generation=m.generation AND report=?
       AND page=m.page AND binding=m.binding AND accepted IS NULL AND state IN ('submitting','uncertain','abandoned'))
   SELECT 1 FROM prior JOIN publication_event e ON e.page=m.page AND e.seq=prior.seq, json_each(prior.keys) k
   WHERE e.binding=m.binding AND e.category=? AND k.value IN (SELECT value FROM json_each(e.scope))
   AND k.value IN (SELECT value FROM json_each(p.choices,'$.keys'))
   AND NOT EXISTS(SELECT 1 FROM preference v WHERE v.generation=m.generation AND v.boundary>=prior.seq
     AND (json_extract(v.choices,?) IS NOT 1 OR (json_extract(v.choices,'$.all') IS NOT 1 AND
       k.value NOT IN (SELECT value FROM json_each(v.choices,'$.keys')))))))
 ORDER BY m.id`);
  const field = '$.' + category;
  const prior = followsPrior(candidate) ? notice : null;
  for (const row of rows.iterate(page, binding, field, JSON.stringify(candidate.keys), prior, prior, category, field)) {
    count++;
    digest.update(JSON.stringify([row.generation, row.version, row.choices]));
  }
  return { count, digest: digest.digest('hex') };
}

// The receipt trigger queues every opt-in. Without a subscriber worker an
// empty reviewed audience can finish here, in the readback transaction.
export function finishEmptyFanout(store: Store, page: string, seq: number) {
  if (store.config.subscribers) return;
  store.db.run(
    `UPDATE fanout SET finished=? WHERE page=? AND seq=? AND finished IS NULL AND EXISTS(
      SELECT 1 FROM editorial_event e JOIN editorial_report p USING(page,binding,notice)
      JOIN editorial_revision r USING(page,binding,report,revision)
      WHERE e.page=fanout.page AND e.seq=fanout.seq AND e.head=1
        AND r.state='published' AND json_extract(r.entry,'$.audience.count')=0)`,
    [store.now, page, seq]
  );
}

export function deliveryState(store: Store, page: string, notice: number) {
  const { db } = store;
  const event = db.get<{ visible: number | null; notify: number; seq: number; skipped: number }>(
    `SELECT r.at visible,e.notify,e.seq,k.seq skipped FROM publication_event e LEFT JOIN publication_receipt r USING(page,seq)
 LEFT JOIN publication_skip k USING(page,seq) WHERE e.page=? AND e.eventId=? ORDER BY e.revision DESC LIMIT 1`,
    [page, notice]
  );
  const { pending, uncertain } = db.get<{ pending: number; uncertain: number }>(
    `SELECT count(*) FILTER(WHERE state IN('pending','held','leased')) pending,
 count(*) FILTER(WHERE state IN('uncertain','submitting')) uncertain FROM delivery_intent WHERE page=? AND report=?`,
    [page, notice]
  )!;
  const planning =
    event?.notify &&
    !event.skipped &&
    (!event.visible || db.get('SELECT 1 FROM fanout WHERE page=? AND seq=? AND finished IS NULL', [page, event.seq]));
  let state = 'finished';
  if (uncertain) state = 'uncertain';
  else if (event?.skipped) state = 'superseded';
  else if (planning) state = 'planning';
  else if (pending) state = 'pending';
  else if (!event?.notify) state = 'off';
  return { visible: event?.visible ?? null, state, pending: pending + Number(!!planning), uncertain };
}
function supersede(store: Store, page: string, notice: number, c: Candidate) {
  const current = deliveryState(store, page, notice);
  if (!c.notify && ['correction', 'translation'].includes(c.change)) check(!current.pending && !current.uncertain, 409);
  store.db.run(
    `UPDATE fanout SET finished=? WHERE page=? AND finished IS NULL AND seq IN (
 SELECT seq FROM editorial_event WHERE page=? AND notice=?)`,
    [store.now, page, page, notice]
  );
  store.db.run(
    `UPDATE delivery_intent SET canceled=?,state='withheld',reason='superseded'
 WHERE page=? AND report=? AND state IN ('pending','held','leased')`,
    [store.now, page, notice]
  );
}
export function emit(store: Store, actorId: string, report: Report, entry: Entry) {
  requireArchiveReady(store);
  const { db, now } = store,
    { page, binding } = report,
    c = entry.candidate;
  const { contract, settings } = getPage(store, page);
  check(contract && identity(store, page).binding === binding, 409);
  if (db.get('SELECT 1 FROM awaiting_publication WHERE page=?', [page])) {
    // A failed switch must not permanently trap a revoked or damaged head.
    // Only a freshly approved replacement for that same head can supersede
    // it. Retain the admission fence until a successful reader readback.
    check(
      actorId !== 'calendar' &&
        report.notice &&
        db.get(
          `SELECT 1 FROM editorial_event e
      WHERE e.page=? AND e.binding=? AND e.notice=? AND e.head=1
      AND (EXISTS(SELECT 1 FROM projection_switch p,json_each(p.sequences) j
        WHERE p.page=e.page AND p.binding=e.binding AND j.value=e.seq)
        OR EXISTS(SELECT 1 FROM publication_fence f WHERE f.page=e.page AND f.binding=e.binding AND f.seq=e.seq))`,
          [page, binding, report.notice]
        ),
      409
    );
  }
  const catalog = services(store, page);
  const first = catalog.find((x) => x.publicKey === c.keys[0]);
  check(
    first &&
      c.keys.every((k) => catalog.some((x) => x.publicKey === k)) &&
      settings.languages.every((l) => c.text[l]?.trim()),
    422
  );
  const active = !['cancelled', 'completed', 'resolved'].includes(c.stage);
  const category = c.interval ? 'maintenance' : 'incident';
  const kind = active ? category : 'resolved';
  let notice = report.notice;
  let boundary = identity(store, page).allocated + 1;
  if (notice !== null) {
    const prior = db.get<{ revision: number; boundary: number; candidate: string }>(
      'SELECT revision,boundary,candidate FROM editorial_event WHERE page=? AND binding=? AND notice=? AND head=1',
      [page, binding, notice]
    );
    check(prior && prior.revision < entry.revision, 409);
    const previous = JSON.parse(prior.candidate) as Candidate;
    if (previous.stage === 'scheduled' && (c.stage === 'active' || entry.startNotify)) boundary = prior.boundary;
    supersede(store, page, notice, c);
    db.run('UPDATE editorial_event SET head=0 WHERE page=? AND binding=? AND notice=? AND head=1', [
      page,
      binding,
      notice,
    ]);
    db.run("UPDATE notices SET service=?,kind=?,translations=?,stale='[]',edited=? WHERE page=? AND id=?", [
      first.label,
      kind,
      JSON.stringify(c.text),
      now,
      page,
      notice,
    ]);
  } else {
    notice = Number(
      db.run('INSERT INTO notices(page,service,kind,translations,at,edited) VALUES(?,?,?,?,?,?)', [
        page,
        first.label,
        kind,
        JSON.stringify(c.text),
        now,
        now,
      ]).lastInsertRowid
    );
  }
  approvePublication(store, page, notice, actorId, c.notify, c.keys, { timeline: category, approvedAt: now });
  const { allocated } = identity(store, page);
  db.run('INSERT INTO editorial_event VALUES(?,?,?,?,?,?,?,?,1,?,?)', [
    page,
    binding,
    notice,
    entry.revision,
    allocated,
    JSON.stringify(c),
    now,
    c.stage,
    Number(active),
    boundary,
  ]);
  const anchor = db.get<{ report: string }>(
    'SELECT report FROM current_archive WHERE page=? AND binding=? AND notice=?',
    [page, binding, notice]
  )!.report;
  check(!report.anchor || report.anchor === anchor, 409);
  const visible = frontPage(store, page, contract.plan);
  check(visible.length <= 80 && visible.some((n) => n.id === notice), 409);
  db.run('UPDATE pages SET dirty=1,retry=0,version=version+1,updated=? WHERE id=?', [now, page]);
  return { notice, anchor };
}

export function mask(store: Store, actorId: string, report: Report, operation: string, digest: string) {
  const { r } = getPage(store, report.page);
  check(report.notice && identity(store, report.page).binding === report.binding, 409);
  store.db.run('INSERT INTO publication_command VALUES(?,?,?,?,?)', [
    report.page,
    actorId,
    operation,
    digest,
    store.now,
  ]);
  withdrawReport(store, report.page, r.host, actorId, operation, report.notice);
}
export function validateBridge(db: DatabaseSync) {
  check(
    !db
      .prepare(
        `SELECT 1 FROM preference v JOIN enrollment m USING(generation)
    JOIN page_identity i USING(page) LEFT JOIN editorial_preference x USING(generation,version)
    WHERE x.allocated IS NULL OR x.allocated<v.boundary OR x.allocated>i.allocated LIMIT 1`
      )
      .get(),
    503
  );
  check(
    !db
      .prepare(
        `SELECT 1 FROM editorial_event t JOIN publication_event e USING(page,seq)
 JOIN archive_report a ON a.page=t.page AND a.notice=t.notice
 WHERE e.eventId<>t.notice OR e.binding<>t.binding OR e.report<>t.notice OR a.binding<>t.binding OR t.at<>e.approvedAt
 OR (EXISTS(SELECT 1 FROM publication_receipt z WHERE z.page=t.page AND z.seq=t.seq)
   AND NOT EXISTS(SELECT 1 FROM editorial_readback r WHERE r.page=t.page AND r.seq=t.seq))
 OR (t.candidate IS NULL)<>(a.removed IS NOT NULL OR a.compacted IS NOT NULL)
 OR (t.head=1 AND (t.candidate IS NULL OR t.seq<>(SELECT max(seq) FROM editorial_event WHERE page=t.page AND notice=t.notice)))
 OR (t.candidate IS NOT NULL AND (json_extract(t.candidate,'$.keys') IS NOT e.scope OR json_extract(t.candidate,'$.stage') IS NOT t.stage OR json_extract(t.candidate,'$.notify') IS NOT e.notify))
 LIMIT 1`
      )
      .get(),
    503
  );
}
