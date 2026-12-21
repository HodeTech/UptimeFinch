#!/usr/bin/python3
"""First enrollment. Run on the writer host in an interactive operator session."""
import base64
import getpass
import json
import os
from pathlib import Path
import re
import secrets
import sys

if os.geteuid() != 0 or not sys.stdin.isatty():
    raise SystemExit("Use an interactive root terminal")
target = Path("/etc/uptimefinch/production.json")
if target.exists():
    raise SystemExit("Private configuration already exists. Preserve the existing data key.")
directory = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
roles = {"sales", "support", "integrations", "review", "promotions", "operations"}
if not isinstance(directory, list) or not 1 <= len(directory) <= 100:
    raise ValueError("Supply a staff array")
seen = set()
assigned = set()
for person in directory:
    if (set(person) != {"email", "name", "roles"} or person["email"] in seen or
            not re.fullmatch(r"[a-z0-9._+%-]+@[a-z0-9.-]+\.[a-z]{2,63}", person["email"]) or
            not 1 <= len(person["name"]) <= 80 or not isinstance(person["roles"], list)
            or not person["roles"] or not set(person["roles"]) <= roles):
        raise ValueError("Invalid staff entry")
    seen.add(person["email"])
    assigned.update(person["roles"])
    person["factor"] = base64.b32encode(secrets.token_bytes(20)).decode()
if roles - {"promotions"} - assigned:
    raise ValueError("Missing mandatory duties")
key = getpass.getpass("Resend sending key: ")
if not re.fullmatch(r"re_[A-Za-z0-9_-]{20,200}", key):
    raise ValueError("Invalid sending key")
os.umask(0o077)
with target.open("x", encoding="utf-8") as out:
    json.dump({"secret": secrets.token_urlsafe(32), "mailKey": key,
               "from": "notifications@uptimefinch.com", "staff": directory}, out, indent=2)
print("Provisioned. Escrow the configuration and distribute individual factors privately.")
