// Offline only. Run against a closed copy, retained independently from the live writer.
// No provider access, message replay or change of recipient permissions.
import { DatabaseSync } from 'node:sqlite';
import { lstatSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';

function requireReview(value) {
  if (!value) throw new Error('Review stopped. Check the isolated copy, evidence, scope and outstanding work.');
}
export function review(db, scope, generation, version, evidence, priorJob) {
  requireReview(
    /^[a-f0-9]{64}$/u.test(evidence) && Number.isSafeInteger(generation) && Number.isSafeInteger(version)
  );
  db.exec('BEGIN IMMEDIATE');
  try {
    const f = db
      .prepare("SELECT * FROM hc_feed WHERE scope=? AND generation=? AND version=? AND phase='held'")
      .get(scope, generation, version);
    requireReview(f && !db.prepare("SELECT 1 FROM sqlite_schema WHERE name='recovery_hold'").get());
    if (priorJob) {
      // Each retired job requires its own independent disposition. Never clear a v2 unknown.
      requireReview(
        db
          .prepare(
            `UPDATE hc_outbox SET state='stopped',reason='prior_closed',uncertain=0
       WHERE id=? AND scope=? AND api=1 AND state='review' AND reason='prior_api' AND payload IS NULL AND authority IS NULL`
          )
          .run(priorJob, scope).changes === 1
      );
      const retired = db
        .prepare('SELECT recipient,expires,message FROM hc_outbox WHERE scope=? AND id=?')
        .get(scope, priorJob);
      // Only matching retired events can be closed with the retired job. Keep prior suppression effects.
      for (const event of db
        .prepare(
          'SELECT event,generation,message,pending FROM hc_event WHERE scope=? AND generation<? AND pending IS NOT NULL'
        )
        .all(scope, generation)) {
        const m = JSON.parse(event.pending);
        if (m.reference !== priorJob) continue;
        requireReview(
          m.id === event.message &&
            (!retired.message || retired.message === m.id) &&
            Date.parse(m.expiresAt) === retired.expires
        );
        if (['bounced', 'complained', 'suppressed'].includes(m.state))
          db.prepare('INSERT OR IGNORE INTO hc_stop VALUES(?,?,?,?)').run(
            scope,
            retired.recipient,
            m.state,
            Date.now()
          );
        db.prepare('UPDATE hc_event SET pending=NULL WHERE scope=? AND generation=? AND event=?').run(
          scope,
          event.generation,
          event.event
        );
      }
    } else {
      requireReview(f.polled !== null && !f.backlog && !f.fault && !f.controlFault);
      requireReview(
        !db.prepare('SELECT 1 FROM hc_event WHERE scope=? AND pending IS NOT NULL LIMIT 1').get(scope)
      );
      requireReview(
        !db
          .prepare(
            `SELECT 1 FROM hc_outbox WHERE scope=? AND
      (state IN ('review','unknown') OR uncertain OR reason LIKE 'reconcile_%' OR (api=2 AND message IS NOT NULL AND revision=0)) LIMIT 1`
          )
          .get(scope)
      );
    }
    db.prepare('UPDATE hc_feed SET phase=?,version=version+1,polled=NULL WHERE scope=?').run(
      priorJob ? 'held' : 'live',
      scope
    );
    const audit = createHash('sha256')
      .update(JSON.stringify([scope, generation, version, evidence, priorJob]))
      .digest('hex');
    db.prepare("INSERT INTO events(actor,action,entity,at) VALUES('operator',?,?,?)").run(
      priorJob ? 'mail_retired' : 'mail_reconciled',
      audit,
      Date.now()
    );
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [file, scope, generation, version, evidence, priorJob] = process.argv.slice(2);
  try {
    requireReview(
      [7, 8].includes(process.argv.length) &&
        lstatSync(file).isFile() &&
        !['-wal', '-shm', '-journal'].some((s) => lstatSync(file + s, { throwIfNoEntry: false }))
    );
    const db = new DatabaseSync(file);
    try {
      db.exec('PRAGMA trusted_schema=OFF; PRAGMA foreign_keys=ON');
      review(db, scope, Number(generation), Number(version), evidence, priorJob);
      console.log(
        priorJob ? 'Retired record reviewed. Hold retained.' : 'Reconciliation recorded. Recheck before opening.'
      );
    } finally {
      db.close();
    }
  } catch {
    console.error('Reconciliation refused. Check the offline handoff.');
    process.exitCode = 1;
  }
}
