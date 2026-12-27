// Offline only. Run against a closed copy, retained independently from the live writer.
// No provider access or message replay. Recipient stops can only be added or strengthened.
import { DatabaseSync } from 'node:sqlite';
import {
  readSync,
  lstatSync,
  readFileSync,
  realpathSync,
  copyFileSync,
  constants,
  rmSync,
  openSync,
  closeSync,
  fsyncSync,
  linkSync,
  mkdtempSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash, createPublicKey, verify } from 'node:crypto';

class ReviewRefusal extends Error {}
function requireReview(value, reason = 'invalid_decision') {
  if (!value) throw new ReviewRefusal(reason);
}
function mergeStop(db, scope, recipient, reason) {
  requireReview(['bounced', 'suppressed', 'complained'].includes(reason));
  db.prepare(
    `INSERT INTO hc_stop VALUES(?,?,?,?) ON CONFLICT(scope,recipient)
     DO UPDATE SET reason=excluded.reason,at=excluded.at WHERE hc_stop.reason='bounced' AND excluded.reason<>'bounced'`
  ).run(scope, recipient, reason, Date.now());
  db.prepare(
    `UPDATE hc_outbox SET cancel=1,due=0 WHERE recipient=? AND (scope=? OR ?)
    AND state IN ('pending','scheduled','queued','retry_wait','dispatching','unknown')`
  ).run(recipient, scope, Number(reason !== 'bounced'));
}

function resolveJob(db, scope, { job, epoch, outcome }) {
  requireReview(
    Number.isSafeInteger(epoch) && ['never_accepted', 'confirmed_terminal', 'retention_elapsed'].includes(outcome)
  );
  const row = db
    .prepare(
      `SELECT * FROM hc_outbox WHERE scope=? AND api=2 AND id=? AND epoch=? AND lease=0
    AND (state IN ('review','unknown') OR reason LIKE 'reconcile_%' OR (cancel AND state IN ('scheduled','queued','retry_wait','dispatching')))`
    )
    .get(scope, job, epoch);
  requireReview(row && (outcome !== 'never_accepted' || !row.message), 'job_mismatch');
  requireReview(outcome !== 'retention_elapsed' || row.reason === 'reconcile_retention');
  // A reviewed closure is a local stop. Never invent a delivery, revision, or new attempt.
  db.prepare(
    `UPDATE hc_outbox SET state='stopped',reason='review_closed',uncertain=0,cancel=1,lease=0,
    authority=NULL,payload=NULL,intentKey=NULL,result=NULL,epoch=epoch+1,updated=? WHERE id=?`
  ).run(Date.now(), job);
  db.prepare('UPDATE hc_proof SET due=NULL WHERE scope=? AND job=?').run(scope, job);
}

function resolveEvent(db, scope, decision) {
  const { event, eventGeneration, recipient } = decision;
  requireReview(Number.isSafeInteger(eventGeneration) && decision.outcome === 'confirmed_unmapped');
  const row = db
    .prepare('SELECT pending FROM hc_event WHERE scope=? AND generation=? AND event=? AND pending IS NOT NULL')
    .get(scope, eventGeneration, event);
  requireReview(row, 'event_mismatch');
  const m = JSON.parse(row.pending);
  if (['bounced', 'suppressed', 'complained'].includes(m.state)) {
    requireReview(digestPattern.test(recipient));
    mergeStop(db, scope, recipient, m.state);
  }
  db.prepare('UPDATE hc_event SET pending=NULL WHERE scope=? AND generation=? AND event=?').run(
    scope,
    eventGeneration,
    event
  );
}

const digestPattern = /^[a-f0-9]{64}$/u;
function closeRetired(db, scope, generation, priorJob) {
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
      mergeStop(db, scope, retired.recipient, m.state);
    db.prepare('UPDATE hc_event SET pending=NULL WHERE scope=? AND generation=? AND event=?').run(
      scope,
      event.generation,
      event.event
    );
  }
}

export function review(db, scope, generation, version, evidence, priorJob, decision) {
  const action = decision?.action ?? (priorJob ? 'retire' : 'resume');
  requireReview(['retire', 'resolve', 'event', 'resume'].includes(action));
  requireReview(digestPattern.test(evidence) && Number.isSafeInteger(generation) && Number.isSafeInteger(version));
  db.exec('BEGIN IMMEDIATE');
  try {
    const f = db
      .prepare("SELECT * FROM hc_feed WHERE scope=? AND generation=? AND version=? AND phase IN ('held','live')")
      .get(scope, generation, version);
    requireReview(f, 'feed_mismatch');
    requireReview(!db.prepare("SELECT 1 FROM sqlite_schema WHERE name='recovery_hold'").get(), 'platform_hold');
    requireReview(f.phase === 'held' || action === 'resolve' || action === 'event', 'feed_not_held');
    if (decision) {
      requireReview(Array.isArray(decision.stops));
      for (const item of decision.stops) {
        requireReview(digestPattern.test(item.recipient));
        mergeStop(db, scope, item.recipient, item.reason);
      }
    }
    if (action === 'resolve') resolveJob(db, scope, decision);
    else if (action === 'event') resolveEvent(db, scope, decision);
    else if (action === 'retire') closeRetired(db, scope, generation, priorJob);
    else {
      requireReview(f.polled !== null && !f.backlog && !f.fault && !f.controlFault, 'poll_required');
      requireReview(
        !db.prepare('SELECT 1 FROM hc_event WHERE scope=? AND pending IS NOT NULL LIMIT 1').get(scope),
        'pending_events'
      );
      requireReview(
        !db
          .prepare(
            `SELECT 1 FROM hc_outbox WHERE scope=? AND
      (state IN ('review','unknown') OR uncertain OR reason LIKE 'reconcile_%' OR (api=2 AND message IS NOT NULL AND revision=0 AND reason IS NOT 'review_closed')
       OR (cancel AND state IN ('scheduled','queued','retry_wait','dispatching'))) LIMIT 1`
          )
          .get(scope),
        'pending_jobs'
      );
    }
    db.prepare('UPDATE hc_feed SET phase=?,version=version+1,polled=NULL WHERE scope=?').run(
      action === 'resume' ? 'live' : 'held',
      scope
    );
    const audit = createHash('sha256')
      .update(
        JSON.stringify([
          scope,
          generation,
          version,
          evidence,
          priorJob,
          decision?.action,
          decision?.job,
          decision?.epoch,
          decision?.outcome,
          decision?.event,
          decision?.eventGeneration,
          decision?.databaseSha256,
        ])
      )
      .digest('hex');
    db.prepare("INSERT INTO events(actor,action,entity,at) VALUES('operator',?,?,?)").run(
      action === 'resume' ? 'mail_reconciled' : 'mail_' + action,
      audit,
      Date.now()
    );
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}
function privateFile(path) {
  const stat = lstatSync(path);
  requireReview(
    stat.isFile() &&
      stat.nlink === 1 &&
      stat.uid === process.getuid() &&
      (stat.mode & 0o777) === 0o600 &&
      realpathSync(path) === path,
    'unsafe_file'
  );
  return path;
}
function sync(path) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}
function hashFile(file) {
  const hash = createHash('sha256');
  const buf = Buffer.alloc(65536);
  const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    let n;
    while ((n = readSync(fd, buf, 0, buf.length, null))) hash.update(buf.subarray(0, n));
    return hash.digest('hex');
  } finally {
    closeSync(fd);
  }
}
function verifyDatabase(db) {
  const latest = db.prepare('SELECT version,name FROM schema_migrations ORDER BY version DESC LIMIT 1').get();
  requireReview(
    db.prepare('PRAGMA journal_mode').get().journal_mode === 'delete' &&
      db.prepare('PRAGMA integrity_check(1)').get().integrity_check === 'ok' &&
      !db.prepare('PRAGMA foreign_key_check').get() &&
      ((latest?.version === 25 && latest.name === 'mail-delivery-evidence') ||
        (latest?.version === 26 && latest.name === 'scoped-audit')),
    'invalid_database'
  );
}
function offline(args) {
  process.umask(0o077);
  const [directory, trustedKey, flag] = args;
  requireReview(args.length === 2 || (args.length === 3 && flag === '--commit'));
  const dir = resolve(directory);
  const stat = lstatSync(dir);
  requireReview(
    realpathSync(dir) === dir &&
      stat.isDirectory() &&
      stat.uid === process.getuid() &&
      (stat.mode & 0o777) === 0o700,
    'unsafe_directory'
  );
  const key = privateFile(resolve(trustedKey));
  requireReview(!key.startsWith(dir + '/'));
  const input = privateFile(join(dir, 'platform.sqlite'));
  const bytes = readFileSync(privateFile(join(dir, 'decision.json')));
  const signature = readFileSync(privateFile(join(dir, 'decision.sig')));
  const publicKey = createPublicKey(readFileSync(key));
  requireReview(
    publicKey.asymmetricKeyType === 'ed25519' && verify(null, bytes, publicKey, signature),
    'signature_invalid'
  );
  const decision = JSON.parse(bytes.toString('utf8'));
  const { scope, generation, version, action, job, evidenceSha256, databaseSha256 } = decision;
  requireReview(
    typeof scope === 'string' &&
      digestPattern.test(databaseSha256) &&
      digestPattern.test(evidenceSha256) &&
      decision.inventoryComplete === true &&
      ['retire', 'resolve', 'resume', 'event'].includes(action)
  );
  const unchanged = () =>
    requireReview(
      !['-wal', '-shm', '-journal'].some((s) => lstatSync(input + s, { throwIfNoEntry: false })) &&
        hashFile(privateFile(input)) === databaseSha256,
      'input_changed'
    );
  unchanged();
  const stage = mkdtempSync(join(dir, '.review-'));
  try {
    const target = join(stage, 'review.sqlite');
    copyFileSync(input, target, constants.COPYFILE_EXCL);
    requireReview(hashFile(target) === databaseSha256);
    const db = new DatabaseSync(target);
    try {
      db.exec(
        'PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=1000; PRAGMA foreign_keys=ON; PRAGMA secure_delete=ON'
      );
      verifyDatabase(db);
      review(db, scope, generation, version, evidenceSha256, action === 'retire' ? job : undefined, decision);
      verifyDatabase(db);
    } finally {
      db.close();
    }
    unchanged();
    if (flag) {
      sync(target);
      try {
        linkSync(target, join(dir, 'reviewed.sqlite'));
      } catch (error) {
        if (error.code === 'EEXIST') throw new ReviewRefusal('output_exists');
        throw error;
      }
      sync(dir);
    }
    console.log(
      flag ? 'New reviewed copy prepared. Keep maintenance in place.' : 'Dry run passed. No output saved.'
    );
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    offline(process.argv.slice(2));
  } catch (error) {
    const reason = error instanceof ReviewRefusal ? error.message : 'invalid_handoff';
    console.error('Reconciliation refused (' + reason + '). Retain the hold and check the offline handoff.');
    process.exitCode = 1;
  }
}
