#!/usr/bin/python3
"""Prepare a separate recovery image without authorizing any side effects."""
from contextlib import closing
from pathlib import Path
import os
import sqlite3
import sys

private = os.stat(".")
if len(sys.argv) != 1 or private.st_uid != 0 or private.st_mode & 0o077:
    raise SystemExit("Expected a private root-owned working directory and no arguments")
source = Path("platform.sqlite")
if source.is_symlink() or not source.is_file():
    raise ValueError("Expected a restored regular file")
directory = Path("prepared")
os.umask(0o077)
directory.mkdir(mode=0o700, exist_ok=False)
with closing(sqlite3.connect("file:platform.sqlite?mode=ro", uri=True)) as original, \
        closing(sqlite3.connect("prepared/platform.sqlite")) as recovered:
    original.backup(recovered)
    recovered.execute("PRAGMA trusted_schema=OFF")
    recovered.execute("PRAGMA secure_delete=ON")
    recovered.execute("PRAGMA journal_mode=DELETE")
    if recovered.execute("PRAGMA integrity_check").fetchall() != [("ok",)]:
        raise ValueError("Integrity error")
    if recovered.execute("PRAGMA foreign_key_check").fetchone() is not None:
        raise ValueError("Reference error")
    with recovered:
        recovered.execute("DELETE FROM sessions")
        recovered.execute("DELETE FROM challenges")
        recovered.execute("UPDATE letters SET state='held',payload=NULL WHERE state='queued'")
        recovered.execute("UPDATE pages SET verified=0,checked=0,dirty=1 WHERE state='active'")
        recovered.execute("INSERT INTO events(actor,action,entity,at) VALUES('operator','restore','database',unixepoch()*1000)")
print("Recovery copy prepared. Keep the writer paused and reconcile external effects.")
