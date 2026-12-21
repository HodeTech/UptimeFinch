#!/usr/bin/python3
"""Require admin off in the fully adapted Caddyfile and no default TCP listener."""
import json
from pathlib import Path
import sys

if json.load(sys.stdin).get("admin", {}).get("disabled") is not True:
    raise SystemExit("Set admin off in the global options of the shared Caddyfile")
for path in (Path("/proc/net/tcp"), Path("/proc/net/tcp6")):
    if path.name == "tcp6" and not path.exists():
        continue
    for row in path.read_text().splitlines()[1:]:
        fields = row.split()
        if fields[3] == "0A" and int(fields[1].split(":")[1], 16) == 2019:
            raise SystemExit("Unexpected TCP listener on port 2019")
