import type { DatabaseSync } from 'node:sqlite';
import { isValidTimeZone, parseUtc, timeZoneOffsetMinutes, zonedParts } from '../../domain/time.ts';
import { AppError } from '../../lib/errors.ts';
import { check, minute, type Store } from '../core.ts';
import { advanceWindow } from './engine.ts';
import type { Candidate, Entry, Interval, Report } from './types.ts';

function invalid(key: string): never {
  throw new AppError(422, 'invalid', 'Invalid maintenance interval', { detail: { key } });
}

function resolveTime(zone: string, local: string, offset: string, field: 'start' | 'end') {
  if (typeof local !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d$/u.test(local)) invalid(field);
  let wall: number;
  try {
    wall = parseUtc(local + ':00Z');
  } catch {
    return invalid(field);
  }
  if (typeof offset !== 'string' || !/^[+-]\d\d:[0-5]\d$/u.test(offset) || offset === '-00:00')
    invalid(field + 'Offset');
  const minutes = (Number(offset.slice(1, 3)) * 60 + Number(offset.slice(4))) * (offset.startsWith('-') ? -1 : 1);
  // An explicit offset selects an instant in a fold. Neither side of a gap
  // can reproduce the submitted wall clock when resolved in the actual zone.
  const instant = wall - minutes * minute;
  if (timeZoneOffsetMinutes(instant, zone) !== minutes || zonedParts(instant, zone).second !== 0)
    invalid(field + 'Offset');
  return instant;
}

export function interval(zone: string, start: string, end: string, startOffset: string, endOffset: string): Interval {
  if (!isValidTimeZone(zone)) invalid('zone');
  const begins = resolveTime(zone, start, startOffset, 'start');
  const ends = resolveTime(zone, end, endOffset, 'end');
  if (begins >= ends) invalid('end');
  return { zone, start, end, startOffset, endOffset, begins, ends };
}

export function overlaps(store: Store, page: string, binding: number, report: string, candidate: Candidate): string[] {
  if (!candidate.interval) return [];
  const { begins, ends } = candidate.interval;
  return store.db
    .all<{ report: string }>(
      `SELECT j.report FROM maintenance_job j JOIN page_identity USING(page,binding)
    JOIN editorial_revision r USING(page,binding,report,revision)
    WHERE page=? AND binding=? AND report<>? AND begins<? AND ends>?
    AND EXISTS(SELECT 1 FROM json_each(r.entry,'$.candidate.keys') s JOIN json_each(?) k ON k.value=s.value)
    ORDER BY begins,j.report LIMIT 20`,
      [page, binding, report, ends, begins, JSON.stringify(candidate.keys)]
    )
    .map((r) => r.report);
}

// Caller owns the same transaction as the editorial head change.
export function replaceJobs(store: Store, report: Report, entry: Entry) {
  const { page, binding, notice } = report;
  store.db.run('DELETE FROM maintenance_job WHERE page=? AND binding=? AND report=?', [page, binding, report.report]);
  const { stage, interval } = entry.candidate;
  if (stage !== 'scheduled' && stage !== 'active') return;
  check(interval && notice !== null, 503);
  const { begins, ends } = interval;
  const start = stage === 'scheduled';
  store.db.run(`INSERT INTO maintenance_job VALUES(?,?,?,?,?,?,'ready',?,?,?)`, [
    page,
    binding,
    report.report,
    notice,
    entry.revision,
    start ? 'active' : 'awaiting-verification',
    start ? begins : ends,
    begins,
    ends,
  ]);
}

interface Job {
  page: string;
  binding: number;
  report: string;
  revision: number;
  ends: number;
  due: number;
}

// Keep one malformed or rejected publication from blocking other pages.
// The savepoint rolls back partial event and supersession writes before a hold.
function transition(store: Store, job: Job) {
  const { page, binding, report, revision, ends } = job;
  const start = store.now < ends;
  const apply = (stage: 'active' | 'awaiting-verification') =>
    advanceWindow(store, page, binding, report, revision, stage);
  try {
    return store.db.transaction(() => {
      if (apply(start ? 'active' : 'awaiting-verification')) return true;
      // The clock may have crossed the end during the authority check.
      return start && store.now >= ends && apply('awaiting-verification');
    });
  } catch (error) {
    if (error instanceof AppError && [403, 404, 409, 422].includes(error.status)) return false;
    throw error;
  }
}

// BEGIN IMMEDIATE serializes duplicate workers. No transport or subscriber
// calls occur here. Faults roll back the claim together with the transition.
export function runCalendar(store: Store): boolean {
  if (store.onHold()) return false;
  return store.db.transaction(() => {
    const job = store.db.get<Job>(
      `SELECT page,binding,report,revision,ends,due FROM maintenance_job
     WHERE state='ready' AND due<=?
     AND NOT EXISTS(SELECT 1 FROM awaiting_publication p WHERE p.page=maintenance_job.page)
     ORDER BY due,page,binding,report LIMIT 1`,
      [store.now]
    );
    if (!job || store.now < job.due) return false;
    if (!transition(store, job)) {
      // The clock may have stepped backwards during the authority check.
      // Keep a future transition eligible at its original deadline.
      if (store.now < job.due) return false;
      const { page, binding, report, revision } = job;
      store.db.run(`UPDATE maintenance_job SET state='held' WHERE page=? AND binding=? AND report=? AND revision=?`, [
        page,
        binding,
        report,
        revision,
      ]);
      store.event('calendar', 'maintenance_held', page, 'editorial');
    }
    return true;
  });
}

export function validateJobs(db: DatabaseSync) {
  check(
    !db
      .prepare(
        `SELECT 1 FROM maintenance_job j
  LEFT JOIN page_identity i USING(page,binding)
  LEFT JOIN current_archive a USING(page,binding,notice)
  LEFT JOIN editorial_report p ON p.page=j.page AND p.binding=j.binding AND p.report=j.report
  LEFT JOIN editorial_revision r ON r.page=j.page AND r.binding=j.binding AND r.report=j.report AND r.revision=j.revision
  WHERE i.page IS NULL OR a.notice IS NULL OR p.live IS NOT j.revision OR p.notice IS NOT j.notice
  OR j.begins IS NOT json_extract(r.entry,'$.candidate.interval.begins')
  OR j.ends IS NOT json_extract(r.entry,'$.candidate.interval.ends')
  OR json_extract(r.entry,'$.candidate.stage') IS NOT CASE j.action WHEN 'active' THEN 'scheduled' ELSE 'active' END LIMIT 1`
      )
      .get()
  );
  check(
    !db
      .prepare(
        `SELECT 1 FROM editorial_report p JOIN page_identity USING(page,binding)
  JOIN editorial_revision r ON r.page=p.page AND r.binding=p.binding AND r.report=p.report AND r.revision=p.live
  WHERE p.withdrawn=0 AND json_extract(r.entry,'$.candidate.stage') IN ('scheduled','active')
  AND NOT EXISTS(SELECT 1 FROM maintenance_job j WHERE j.page=p.page AND j.binding=p.binding AND j.report=p.report)
  LIMIT 1`
      )
      .get()
  );
}

export function held(store: Store, page: string, binding: number, report: string): boolean {
  return !!store.db.get("SELECT 1 FROM maintenance_job WHERE page=? AND binding=? AND report=? AND state='held'", [
    page,
    binding,
    report,
  ]);
}
