#!/usr/bin/python3
"""Consistent, read-only SQLite source. Use an empty root-controlled destination."""
import os
import pathlib
import sqlite3
import sys

# Caller creates a private directory. Neither the database nor its filename is configurable.
directory = os.stat(".")
if len(sys.argv) != 1 or directory.st_uid != 0 or directory.st_mode & 0o077:
    raise SystemExit("Expected a private root-owned working directory and no arguments")
target = pathlib.Path("platform.sqlite")
target.touch(mode=0o600, exist_ok=False)
source = sqlite3.connect("file:/var/lib/uf-writer/platform.sqlite?mode=ro", uri=True, timeout=5)
dest = sqlite3.connect("platform.sqlite")
try:
    source.backup(dest, pages=512, sleep=0.1)
    dest.execute("PRAGMA trusted_schema=OFF")
    baseline = dest.execute("SELECT name FROM schema_migrations WHERE version=1").fetchall()
    authority = dest.execute("SELECT id,length(stamp) FROM authority").fetchall()
    if baseline != [("finch-release",)] or authority != [(1,64)]:
        raise ValueError("Unrecognized production authority")
    required = {"principals", "contacts", "sessions", "events", "letters", "pages", "platforms", "grants"}
    required.update({"challenges","budget","members","notices","promotions"})
    if not required.issubset({r[0] for r in dest.execute("SELECT name FROM sqlite_master WHERE type='table'")}):
        raise ValueError("Missing production tables")
    if dest.execute("PRAGMA integrity_check").fetchall() != [("ok",)]:
        raise ValueError("Snapshot integrity check failed")
    if dest.execute("PRAGMA foreign_key_check").fetchone() is not None:
        raise ValueError("Snapshot references failed")
finally:
    dest.close()
    source.close()
