#!/usr/bin/python3
"""Consistent, read-only SQLite source. Use an empty root-controlled destination."""
import pathlib
import sqlite3
import sys

target = pathlib.Path(sys.argv[1])
target.touch(mode=0o600, exist_ok=False)
source = sqlite3.connect("file:/var/lib/uf-writer/platform.sqlite?mode=ro", uri=True, timeout=5)
dest = sqlite3.connect(target)
try:
    source.backup(dest, pages=512, sleep=0.1)
    if dest.execute("PRAGMA integrity_check").fetchall() != [("ok",)]:
        raise ValueError("Snapshot integrity check failed")
    if dest.execute("PRAGMA foreign_key_check").fetchone() is not None:
        raise ValueError("Snapshot references failed")
finally:
    dest.close()
    source.close()
