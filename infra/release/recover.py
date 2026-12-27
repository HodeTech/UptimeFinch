#!/usr/bin/python3
"""Prepare a quarantine, or release the exact copy reconciled by the operator."""
from contextlib import closing
import hashlib
import hmac
import json
import os
from pathlib import Path
import re
import shutil
import sqlite3
import subprocess
import sys
import tempfile

ACTIVE_AUTHORITY = "Restored authority still active"


def validate(db):
    if db.execute("PRAGMA integrity_check").fetchall() != [("ok",)]:
        raise ValueError("Integrity error")
    if db.execute("PRAGMA foreign_key_check").fetchone() is not None:
        raise ValueError("Reference error")


def validate_release(stage):
    # Only the trusted release installed separately can run.
    subprocess.run(["/opt/uptimefinch/node", "/opt/uptimefinch/current/validate.mjs"],
                   env={"CREDENTIALS_DIRECTORY": str(Path("host").resolve())},
                   cwd=stage, check=True, timeout=300)


def seal_recovery(db, previous, secret):
    # Keep the same canonical UTF-8 arrays as audit.ts. Never renew old seals.

    def mac(*fields):
        payload = json.dumps(fields, ensure_ascii=False, separators=(",", ":")).encode()
        return hmac.digest(secret, b"uf-audit-v1\0" + payload, "sha256").hex()

    floor, prior, head, stamp, proof = db.execute("SELECT floor,prior,head,stamp,proof FROM event_state").fetchone()
    if previous != head or proof != mac("range", floor, prior, head, stamp):
        raise ValueError("Unexpected recovery audit boundary")
    for row in db.execute("SELECT seq,scope,actor,action,entity,at,tenant,page,binding,outcome FROM events WHERE seq>? ORDER BY seq", (head,)):
        if row[0] != head + 1:
            raise ValueError("Unexpected recovery audit sequence")
        head = row[0]
        stamp = mac("entry", stamp, *row)
    db.execute("UPDATE event_state SET head=?,stamp=?,proof=?",
               (head, stamp, mac("range", floor, prior, head, stamp)))


def quarantine(db):
    db.execute("CREATE TABLE recovery_hold (since INTEGER NOT NULL)")
    db.execute("INSERT INTO recovery_hold VALUES(unixepoch()*1000)")
    db.execute("DELETE FROM projection_switch")
    db.execute("UPDATE archive_head SET epoch=lower(hex(randomblob(16)))")
    db.execute("UPDATE source_registration SET suspended=1")
    db.execute("UPDATE m1_cursor SET due=NULL")
    db.execute("UPDATE source_draft SET state='held' WHERE state IN ('queued','passed','approved')")
    db.execute("DELETE FROM observation_queue")
    db.execute("UPDATE staff_signal SET held=1 WHERE delivered IS NULL")
    db.execute("UPDATE investigation SET reviewer=NULL,credential=NULL,reference=NULL,requested=NULL")
    # Preserve evidence and unresolved reservations. A checkpoint grants no send authority.
    db.execute("DELETE FROM challenge")
    db.execute("DELETE FROM destination")
    db.execute("DELETE FROM report_consent")
    db.execute("UPDATE enrollment SET withdrawn=coalesce(withdrawn,unixepoch()*1000),lookup=NULL,manage=NULL")
    db.execute("DELETE FROM sender_vote")
    db.execute("UPDATE sender_control SET paused='restore-'||lower(hex(randomblob(16)))")
    db.execute("UPDATE delivery_intent SET state='uncertain',reason='reconcile' WHERE state='submitting'")
    db.execute("UPDATE delivery_intent SET state='withheld',reason='restore' WHERE state IN ('leased','pending','held')")
    db.execute("UPDATE fanout SET finished=unixepoch()*1000 WHERE finished IS NULL")
    if db.execute("SELECT 1 FROM schema_migrations WHERE version=14").fetchone():
        db.execute("DELETE FROM term_reminder")
        db.execute("DELETE FROM exit_request")
        db.execute("UPDATE restricted_binding SET state='held' WHERE state IN ('active','pending')")
        db.execute("DELETE FROM restricted_session")
        db.execute("DELETE FROM restricted_export")
        db.execute("DELETE FROM restricted_request")
        db.execute("DELETE FROM support_export")
        db.execute("UPDATE support_assignment SET ended=unixepoch()*1000 WHERE ended IS NULL")
        db.execute("DELETE FROM support_link WHERE consumed IS NULL")
        db.execute("UPDATE migration_export SET revoked=1 WHERE redeemed IS NULL")
        db.execute("UPDATE migration_batch SET state='expired' WHERE state='staged'")
    if db.execute("SELECT 1 FROM schema_migrations WHERE version=13").fetchone():
        db.execute("DELETE FROM account_challenge")
        # Preserve the witnessed old staff factors, never the recovery permission.
        db.execute("DELETE FROM account_recovery WHERE principal NOT IN "
                   "(SELECT id FROM principals JOIN account_state ON id=principal "
                   "WHERE portal='admin' AND status='recovery')")
        db.execute("UPDATE account_recovery SET expires=0,proof=''")
        db.execute("DELETE FROM account_decision WHERE confirmedBy IS NULL")
        db.execute("UPDATE team_request SET state='cancelled' WHERE state IN ('review','pending')")
        db.execute("UPDATE admission_task SET state='held' WHERE state IN ('queued','open','preparing')")
        db.execute("UPDATE admission_owner SET expires=0 WHERE accepted IS NULL")
    if db.execute("SELECT 1 FROM schema_migrations WHERE version=15").fetchone():
        db.execute("INSERT OR IGNORE INTO quote_void SELECT id FROM commercial_quote "
                   "WHERE NOT EXISTS(SELECT 1 FROM quote_acceptance a WHERE a.quote=commercial_quote.id)")
        db.execute("DELETE FROM promotion_hold")
        db.execute("UPDATE sponsor_offer SET revoked=unixepoch()*1000 WHERE revoked IS NULL "
                   "AND NOT EXISTS(SELECT 1 FROM sponsorship WHERE offer=sponsor_offer.id)")
    if db.execute("SELECT 1 FROM schema_migrations WHERE version=20").fetchone():
        db.execute("DELETE FROM admission_discount")
    if db.execute("SELECT 1 FROM schema_migrations WHERE version=21").fetchone():
        db.execute("UPDATE hc_feed SET phase='status',generation=generation+1,version=version+1,"
                   "cursor=NULL,through='',polled=NULL,lag=0,retry=0,failures=0,fault=NULL,identityEnd=NULL")
        db.execute("UPDATE hc_outbox SET epoch=epoch+1,lease=0,due=0,revision=0,cancel=1,payload=NULL,authority=NULL,"
                   "state=CASE WHEN message IS NULL AND reason IS NOT 'prior_closed' "
                   "AND NOT (state='stopped' AND uncertain=0) THEN 'review' ELSE state END,reason=CASE WHEN reason IN ('prior_closed','review_closed') OR reason LIKE 'reconcile_%' THEN reason ELSE 'restore' END")
    if db.execute("SELECT 1 FROM schema_migrations WHERE version=22").fetchone():
        db.execute("UPDATE hc_feed SET backlog=0,writeRetry=0,writeFault=NULL,writeFailures=0,quotaRevision=NULL,quotaMode=NULL")
        db.execute("UPDATE hc_outbox SET cancelCheck=0,result=NULL")
        db.execute("UPDATE hc_outbox SET state='review',reason='prior_api' WHERE api=1 AND reason IS NOT 'prior_closed'")
        db.execute("UPDATE hc_outbox SET state='stopped',intentKey=NULL WHERE api=2 AND message IS NULL AND attempts=0")
    if db.execute("SELECT 1 FROM schema_migrations WHERE version=23").fetchone():
        db.execute("UPDATE hc_feed SET controlRetry=0,controlFault=NULL,controlFailures=0")
    if db.execute("SELECT 1 FROM schema_migrations WHERE version=24").fetchone():
        db.execute("UPDATE hc_feed SET cancelRetry=0,cancelFault=NULL,cancelFailures=0")
    if db.execute("SELECT 1 FROM schema_migrations WHERE version=25").fetchone():
        # A new stream generation must observe its own cursors and delivery evidence.
        # Preserve cumulative counters, business effects and recipient stops.
        db.execute("DELETE FROM hc_cursor")
        db.execute("DELETE FROM hc_proof")
        db.execute("UPDATE hc_profile SET writeRetry=0,writeFailures=0,writeFault=NULL,identityEnd=NULL,"
                   "lookupRetry=0,lookupFailures=0,lookupFault=NULL")
    db.execute("DELETE FROM sessions")
    db.execute("DELETE FROM challenges")
    # Rebuild page memberships from accepted team grants (operations), or clear
    # the invitation-pilot ACL so no injected membership survives recovery.
    db.execute("DELETE FROM members")
    if db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='team_grant'").fetchone():
        db.execute("""INSERT INTO members(page,principal,role)
          SELECT p.id,g.principal,
           CASE max(CASE g.role WHEN 'viewer' THEN 1 WHEN 'responder' THEN 2 ELSE 3 END)
           WHEN 1 THEN 'viewer' WHEN 2 THEN 'responder' ELSE 'editor' END
          FROM pages p JOIN team_grant g ON g.domain=p.domain AND g.page IN ('',p.id)
          JOIN platforms pl ON pl.domain=p.domain AND pl.owner<>g.principal
          WHERE p.state='active' AND g.role IN ('viewer','responder','publisher','backup')
          GROUP BY p.id,g.principal""")
    db.execute("DELETE FROM approvals WHERE page IN (SELECT id FROM pages WHERE state!='active')")
    db.execute("UPDATE letters SET state='held' WHERE state='queued'")
    db.execute("UPDATE letters SET payload=NULL")
    db.execute("UPDATE promotions SET revoked=unixepoch()*1000 WHERE revoked IS NULL")
    db.execute("UPDATE pages SET verified=0,checked=0,dirty=(state='active'),retry=0")
    db.execute("INSERT INTO events(actor,action,entity,at) VALUES('operator','restore','database',unixepoch()*1000)")


def approve(db, digest):
    if db.execute("SELECT count(*) FROM recovery_hold").fetchone() != (1,):
        raise ValueError("Missing recovery hold")
    if db.execute("""SELECT EXISTS(SELECT 1 FROM sessions) OR EXISTS(SELECT 1 FROM challenges)
            OR EXISTS(SELECT 1 FROM source_registration WHERE suspended=0)
            OR EXISTS(SELECT 1 FROM m1_cursor WHERE due IS NOT NULL)
            OR EXISTS(SELECT 1 FROM source_draft WHERE state IN ('queued','passed','approved'))
            OR EXISTS(SELECT 1 FROM observation_queue)
            OR EXISTS(SELECT 1 FROM staff_signal WHERE delivered IS NULL AND held=0)
            OR EXISTS(SELECT 1 FROM investigation WHERE reviewer IS NOT NULL)
            OR EXISTS(SELECT 1 FROM letters WHERE state='queued' OR payload IS NOT NULL)
            OR EXISTS(SELECT 1 FROM challenge) OR EXISTS(SELECT 1 FROM destination)
            OR EXISTS(SELECT 1 FROM enrollment WHERE withdrawn IS NULL OR lookup IS NOT NULL OR manage IS NOT NULL)
            OR NOT EXISTS(SELECT 1 FROM sender_control WHERE paused IS NOT NULL)
            OR EXISTS(SELECT 1 FROM delivery_intent WHERE state IN ('pending','leased','held','submitting'))
            OR EXISTS(SELECT 1 FROM promotions WHERE revoked IS NULL)
            OR EXISTS(SELECT 1 FROM pages WHERE verified!=0 OR checked!=0)""").fetchone() != (0,):
        raise ValueError(ACTIVE_AUTHORITY)
    # Recheck every new capability on the reviewed copy. An operator may have
    # edited it during reconciliation, so a matching file digest alone is insufficient.
    checks = {
        15: ("commercial_quote q WHERE NOT EXISTS(SELECT 1 FROM quote_acceptance a WHERE a.quote=q.id) "
             "AND NOT EXISTS(SELECT 1 FROM quote_void v WHERE v.quote=q.id)",
             "promotion_hold", "sponsor_offer WHERE revoked IS NULL AND NOT EXISTS("
             "SELECT 1 FROM sponsorship WHERE offer=sponsor_offer.id)"),
        13: ("account_challenge", "account_decision WHERE confirmedBy IS NULL",
             "account_recovery WHERE expires<>0 OR proof<>''",
             "team_request WHERE state IN ('review','pending')",
             "admission_task WHERE state IN ('queued','open','preparing')",
             "admission_owner WHERE accepted IS NULL AND expires<>0"),
        14: ("term_reminder", "exit_request", "restricted_binding WHERE state<>'held'",
             "restricted_session", "restricted_request", "restricted_export",
             "restricted_grant WHERE revoked IS NULL", "support_export",
             "support_assignment WHERE ended IS NULL", "support_link WHERE consumed IS NULL",
             "migration_export WHERE revoked=0 AND redeemed IS NULL",
             "migration_batch WHERE state='staged' OR body IS NOT NULL"),
        20: ("admission_discount",),
        21: ("hc_feed WHERE phase<>'status' OR cursor IS NOT NULL OR through<>'' OR polled IS NOT NULL "
             "OR lag<>0 OR retry<>0 OR failures<>0 OR fault IS NOT NULL OR identityEnd IS NOT NULL",
             "hc_outbox WHERE cancel<>1 OR lease<>0 OR due<>0 OR payload IS NOT NULL OR authority IS NOT NULL OR state='pending' OR revision<>0"),
        22: ("hc_feed WHERE backlog<>0 OR writeRetry<>0 OR writeFailures<>0 OR writeFault IS NOT NULL "
             "OR quotaMode IS NOT NULL OR quotaRevision IS NOT NULL", "hc_outbox WHERE cancelCheck<>0 OR result IS NOT NULL"),
        23: ("hc_feed WHERE controlRetry<>0 OR controlFault IS NOT NULL OR controlFailures<>0",),
        24: ("hc_feed WHERE cancelRetry<>0 OR cancelFault IS NOT NULL OR cancelFailures<>0",),
        25: ("hc_cursor", "hc_proof",
             "hc_profile WHERE writeRetry<>0 OR writeFailures<>0 OR writeFault IS NOT NULL OR identityEnd IS NOT NULL "
             "OR lookupRetry<>0 OR lookupFailures<>0 OR lookupFault IS NOT NULL"),
    }
    version = db.execute("SELECT max(version) FROM schema_migrations").fetchone()[0]
    for since, tables in checks.items():
        if version >= since and any(db.execute("SELECT 1 FROM " + table + " LIMIT 1").fetchone() for table in tables):
            raise ValueError(ACTIVE_AUTHORITY)
    if db.execute("""SELECT 1 FROM members m JOIN pages p ON p.id=m.page JOIN principals u ON u.id=m.principal
        WHERE m.role NOT IN ('editor','viewer','responder') OR u.portal<>'management' OR m.principal=p.owner
        LIMIT 1""").fetchone():
        raise ValueError("Invalid page membership")
    db.execute("DROP TABLE recovery_hold")
    db.execute("INSERT INTO events(actor,action,entity,at) VALUES('operator','restore-approved',?,unixepoch()*1000)",
               (digest,))
    # Recheck after the insert so a hidden trigger cannot restore live sessions.
    for table in ("sessions", "challenges", "account_session", "account_challenge"):
        if db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", (table,)).fetchone():
            if db.execute("SELECT 1 FROM " + table + " LIMIT 1").fetchone():
                raise ValueError(ACTIVE_AUTHORITY)


def main():
    private = os.stat(".")
    if os.geteuid() == 0 or private.st_uid != os.geteuid() or private.st_mode & 0o077:
        raise SystemExit("Use an unprivileged recovery user in its own private directory")
    os.umask(0o077)
    digest = None
    if len(sys.argv) == 3 and sys.argv[1] == "--approve" and re.fullmatch("[a-f0-9]{64}", sys.argv[2]):
        digest = sys.argv[2]
    elif len(sys.argv) != 1:
        raise SystemExit("Use no arguments to quarantine, or --approve with the reviewed SHA-256")
    source = Path("prepared/platform.sqlite" if digest else "platform.sqlite")
    destination = "approved" if digest else "prepared"
    if os.path.lexists(destination) or source.parent.is_symlink() or source.is_symlink() or not source.is_file():
        raise ValueError("Expected a regular source and an unused output path")
    if any(source.parent.glob("platform.sqlite-*")) or any(Path(".").glob("platform.sqlite-*")):
        raise ValueError("Refusing a checkpoint with sidecars")
    subprocess.run([sys.executable, "-I", Path(__file__).with_name("host.py"), "verify"], check=True)

    with tempfile.TemporaryDirectory(prefix=".restore-", dir=".") as temp:
        stage = Path(temp)
        target = stage / source.name
        shutil.copyfile(source, target)
        if digest:
            with target.open("rb") as staged:
                if hashlib.file_digest(staged, "sha256").hexdigest() != digest:
                    raise ValueError("Review digest mismatch")
        else:
            validate_release(stage)
        with closing(sqlite3.connect(target)) as db:
            db.execute("PRAGMA trusted_schema=OFF")
            db.execute("PRAGMA foreign_keys=ON")
            db.execute("PRAGMA secure_delete=ON")
            if db.execute("PRAGMA journal_mode=DELETE").fetchone() != ("delete",):
                raise ValueError("Expected a self-contained database")
            validate(db)
            with db:
                db.execute("BEGIN IMMEDIATE")
                audited = db.execute("SELECT 1 FROM schema_migrations WHERE version=26").fetchone()
                if audited:
                    previous = db.execute("SELECT coalesce((SELECT seq FROM sqlite_sequence WHERE name='events'),0)").fetchone()[0]
                if digest:
                    approve(db, digest)
                else:
                    quarantine(db)
                if audited:
                    secret = json.loads(Path("host/production.json").read_bytes())["secret"].encode()
                    seal_recovery(db, previous, secret)
                validate(db)
        if digest:
            validate_release(stage)
        if list(stage.iterdir()) != [target]:
            raise ValueError("Unexpected files in recovery output")
        with target.open("rb") as staged:
            os.fsync(staged.fileno())
        stage.rename(destination)
        directory = os.open(".", os.O_RDONLY | os.O_DIRECTORY)
        try:
            os.fsync(directory)
        finally:
            os.close(directory)
    print("Reconciled copy approved. Retain maintenance hold." if digest else
          "Quarantined copy prepared. Reconcile with independent records before releasing the recovery hold.")


if __name__ == "__main__":
    main()
