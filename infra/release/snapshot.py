#!/usr/bin/python3
"""Consistent, read-only SQLite source. Use an empty private destination."""
from contextlib import closing
import os
import pathlib
import sqlite3
import sys

# Caller creates a private directory. Neither the database nor its filename is configurable.
directory = os.stat(".")
mapping = sys.argv[1:] == ['--legacy-mapping']
if (len(sys.argv) != 1 and not mapping) or directory.st_uid != os.geteuid() or directory.st_mode & 0o077:
    raise SystemExit("Expected a private owner-only working directory")
if os.path.lexists("platform.sqlite"):
    raise FileExistsError("Destination already exists")


def copy_and_verify(source, dest):
    source.backup(dest, pages=512, sleep=0.1)
    dest.execute("PRAGMA trusted_schema=OFF")
    if dest.execute("PRAGMA journal_mode=DELETE").fetchone() != ("delete",):
        raise ValueError("Snapshot must be self-contained")
    baseline = dest.execute("SELECT name FROM schema_migrations WHERE version=1").fetchall()
    authority = dest.execute("SELECT id,length(stamp) FROM authority").fetchall()
    if baseline != [("finch-release",)] or authority != [(1,64)]:
        raise ValueError("Unrecognized production authority")
    verify_schema(dest)
    if dest.execute("PRAGMA integrity_check").fetchall() != [("ok",)]:
        raise ValueError("Snapshot integrity check failed")
    if dest.execute("PRAGMA foreign_key_check").fetchone() is not None:
        raise ValueError("Snapshot references failed")


def verify_schema(dest):
    required = {"principals", "contacts", "sessions", "events", "letters", "pages", "platforms", "grants"}
    required.update({"challenges","budget","members","notices","promotions","approvals","trial_history"})
    migrations = dest.execute("SELECT version,name FROM schema_migrations ORDER BY version").fetchall()
    expected = [(1, "finch-release"), (2, "managed-platforms"), (3, "correlated-delivery"),
                (4, "publication-identity"), (5, "subscriber-consent"), (6, "subscriber-continuity"),
                (7, "scoped-monitoring"), (8, "public-history"), (9, "monitoring-continuity"), (10, "page-appearance"), (11, "reviewed-publications"),
                (12, "publication-recovery"), (13, "customer-operations"), (14, "customer-lifecycle"), (15, "commercial-agreements"), (16, "commercial-statements"), (17, "commercial-followup"), (18, "commercial-integrity"), (19, "monitoring-requests"), (20, "application-checkout"), (21, "hodeconnect-outbox"), (22, "hodeconnect-rest-v2"), (23, "mail-delivery-controls"), (24, "mail-reconciliation"),
                (25, "mail-delivery-evidence"), (26, "scoped-audit")]
    if mapping and len(migrations) >= 12:
        raise ValueError("Mapping is for legacy versions 3 through 11 only")
    if len(migrations) < (3 if mapping else 12) or migrations != expected[:len(migrations)]:
        raise ValueError("Unsupported checkpoint version")
    if len(migrations) >= 4:
        required.update({"host_claim", "page_identity", "service", "legacy_service", "notice_scope",
                     "publication_event", "publication_receipt", "projection_switch", "publication_command"})
    if len(migrations) >= 5:
        required.update({"sender_control", "subscriber_limit", "challenge", "enrollment", "destination", "preference",
                         "removal", "fanout", "delivery_intent", "tenant_turn", "usage_entry", "feedback", "feedback_match", "report_consent", "unmatched", "sender_vote"})
    if len(migrations) >= 6:
        required.update({"publication_skip", "restricted_review", "restored_usage","usage_archive"})
    if len(migrations) >= 7:
        required.update({"source_registration", "source_draft", "source_command", "observation", "observer_run",
                         "observation_attempt", "observation_queue", "m1_cursor", "m1_dirty", "m1_slot", "m1_minute",
                         "m1_day", "case_archive", "symptom", "investigation", "staff_signal", "case_command"})
    if len(migrations) >= 8:
        required.update({"archive_report", "archive_state", "archive_head", "archive_sync", "publication_fence", "reader_generation"})
    if len(migrations) >= 9:
        required.update({"monitoring_attempt", "case_link", "source_version"})
    if len(migrations) >= 10:
        required.update({"brand_asset", "brand_revision", "brand_preview", "brand_receipt", "brand_visible", "page_locale", "locale_receipt", "locale_hold"})
    if len(migrations) >= 11:
        required.update({"editorial_event", "editorial_preference", "editorial_readback", "editorial_report", "editorial_revision", "editorial_decision",
                         "editorial_receipt", "editorial_attempt", "editorial_grant", "editorial_template",
                         "template_receipt", "maintenance_job"})
    if len(migrations) >= 12:
        required.update({"editorial_retirement", "editorial_private"})
        if not any(column[1] == "prior" for column in dest.execute("PRAGMA table_info(page_locale)")):
            raise ValueError("Missing locale recovery state")
    if len(migrations) >= 21:
        required.update({"hc_feed", "hc_outbox", "hc_event", "hc_stop"})
    if len(migrations) >= 25:
        required.update({"hc_profile", "hc_cursor", "hc_proof"})
    for revision, table, columns in (
        (21, "challenges", "digits"),
        (22, "hc_outbox", "api keyHash intentKey edition locale policyRevision submission selection recipientRole recipientIndex initial updated cancelCheck checks result related"),
        (22, "hc_feed", "backlog writeRetry writeFault writeFailures quotaRevision quotaMode"),
        (23, "challenges", "connected"),
        (23, "hc_feed", "controlRetry controlFault controlFailures"),
        (24, "hc_feed", "cancelRetry cancelFailures cancelFault retentionDays syntheticDrops acceptedTotal deliveredTotal"),
        (24, "hc_outbox", "everDelivered"),
        (25, "hc_profile", "scope purpose acceptedTotal deliveredTotal syntheticDrops writeRetry writeFailures writeFault "
                           "lookupRetry lookupFailures lookupFault identityEnd"),
        (25, "hc_outbox", "classified"),
        (25, "hc_event", "fingerprint"),
        (25, "hc_cursor", "scope digest seen"),
        (25, "hc_proof", "job scope generation due attempts state cancellationRequested providerAcceptedAt deliveredAt fault"),
    ):
        if len(migrations) >= revision and not set(columns.split()).issubset(
            row[1] for row in dest.execute(f"PRAGMA table_info({table})")
        ):
            raise ValueError("Missing mail recovery state")
    if len(migrations) >= 26:
        required.add("event_state")
        if not {"scope", "tenant", "page", "binding", "outcome"}.issubset(
            row[1] for row in dest.execute("PRAGMA table_info(events)")
        ):
            raise ValueError("Missing event scope")
    if len(migrations) >= 20:
        required.update({"admission_legacy", "admission_order", "admission_settlement", "admission_period", "admission_discount"})
    if len(migrations) >= 19:
        required.add("monitor_request")
    if len(migrations) >= 18:
        required.update({"finance_authority", "commercial_restore", "commercial_baseline"})
    if len(migrations) >= 17:
        required.update({"finance_alias", "finance_assignment", "finance_disposition", "request_basis", "cost_revision"})
    if len(migrations) >= 16:
        required.update({"finance_event", "finance_entry", "finance_exception", "finance_review", "term_request", "cost_record"})
    if len(migrations) >= 15:
        required.update({"commercial_quote", "quote_acceptance", "quote_void", "sponsor_offer", "sponsorship", "sponsor_stop", "promotion_hold", "promotion_receipt"})
    if len(migrations) >= 14:
        required.update({"account_saml", "term_proposal", "term_decision", "term_notice", "term_reminder", "exit_request",
                         "exit_receipt", "continuity_anchor", "restricted_binding", "restricted_grant",
                         "restricted_session", "restricted_export", "restricted_request", "restricted_receipt",
                         "migration_batch", "migration_item", "migration_export", "migration_consent",
                         "support_case", "support_message", "support_note", "support_assignment",
                         "support_link", "support_command", "support_export", "support_notice"})
    if len(migrations) >= 13:
        required.update({"platform_term", "grant_attribution", "opening_service",
                         "admission_application", "admission_workspace", "admission_placement", "admission_task",
                         "admission_submission", "admission_owner", "admission_command", "admission_notice",
                         "account_state", "account_session", "account_link", "account_passkey", "account_decision",
                         "account_challenge", "account_recovery", "team_request", "team_transfer", "team_grant",
                         "team_receipt", "team_vote", "team_scope"})
    tables = {r[0] for r in dest.execute("SELECT name FROM sqlite_master WHERE type='table'")}
    if "recovery_hold" in tables:
        raise ValueError("Database is under recovery hold")
    if not required.issubset(tables):
        raise ValueError("Missing production tables")
    # Older distribution SQLite builds prohibit JSON functions inside schema
    # expressions with trusted_schema off. Validate the closed copy directly.
    if len(migrations) >= 19 and dest.execute(
        "SELECT 1 FROM monitor_request WHERE payload IS NOT NULL AND NOT json_valid(payload) LIMIT 1"
    ).fetchone():
        raise ValueError("Invalid monitoring request")


def snapshot_custody(file):
    if (file.is_symlink() or not file.is_file() or file.stat().st_mode & 0o077
            or file.stat().st_uid != source.stat().st_uid or file.stat().st_nlink != 1):
        raise ValueError("Missing or unsafe independent store")
    pathlib.Path(file.name).touch(mode=0o600, exist_ok=False)
    with closing(sqlite3.connect(file.as_uri() + "?mode=rw", uri=True)) as db, \
            closing(sqlite3.connect(file.name)) as dest:
        db.execute('PRAGMA query_only=ON')
        db.backup(dest, pages=512, sleep=0.1)
        dest.execute("PRAGMA trusted_schema=OFF")
        if dest.execute("PRAGMA journal_mode=DELETE").fetchone() != ("delete",):
            raise ValueError("Independent snapshot requires a journal")
        if dest.execute("PRAGMA integrity_check").fetchall() != [("ok",)] or dest.execute("PRAGMA foreign_key_check").fetchone():
            raise ValueError("Corrupt independent store")


# Publish only after closing the validated copy. A failed or interrupted attempt
# must never appear under the name used by restic and recovery.
source = pathlib.Path("/var/lib/uf-writer/platform.sqlite")
if (source.is_symlink() or not source.is_file() or source.stat().st_mode & 0o077
        or source.stat().st_nlink != 1 or os.geteuid() not in (0, source.stat().st_uid)
        or source.stat().st_uid != source.parent.stat().st_uid):
    raise ValueError("Expected a private database owned by its directory owner")
partial = pathlib.Path(".partial.sqlite")
partial.touch(mode=0o600, exist_ok=False)
try:
    with closing(sqlite3.connect("file:/var/lib/uf-writer/platform.sqlite?mode=ro", uri=True, timeout=5)) as original, \
            closing(sqlite3.connect(partial)) as output:
        anchored = original.execute("SELECT 1 FROM schema_migrations WHERE version=14").fetchone() and \
            original.execute("SELECT 1 FROM continuity_anchor").fetchone()
        if anchored:
            ledger = pathlib.Path("/var/lib/uf-customer-ledger")
            if ledger.is_symlink() or ledger.stat().st_mode & 0o077 or ledger.stat().st_uid != source.stat().st_uid or (os.geteuid() not in (0, ledger.stat().st_uid)):
                raise ValueError("Unsafe customer ledger directory")
            # The sole writer always takes the platform lock first. Copy committed data via separate readers.
            with closing(sqlite3.connect(source.as_uri() + "?mode=rw", uri=True, timeout=5)) as lock:
                lock.execute("BEGIN IMMEDIATE")
                copy_and_verify(original, output)
                snapshot_custody(ledger / "continuity.sqlite")
                snapshot_custody(source.with_name("restricted.sqlite"))
        else:
            copy_and_verify(original, output)
    os.link(partial, "platform.sqlite")
finally:
    partial.unlink()
