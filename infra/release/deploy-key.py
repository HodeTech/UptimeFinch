#!/usr/bin/python3
"""Emit exactly one canonical OpenSSH public key, without options or comments."""
import base64
from pathlib import Path
import re
import sys

path = Path(sys.argv[1])
if path.is_symlink() or not path.is_file() or path.stat().st_size > 8192:
    raise SystemExit("Expected a regular Ed25519 public key file")
key = re.fullmatch(rb"ssh-ed25519 ([A-Za-z0-9+/]{68})(?: [ -~]+)?\n?", path.read_bytes())
if not key:
    raise SystemExit("Expected one Ed25519 public key")
blob = base64.b64decode(key[1], validate=True)
if blob[:19] != b"\0\0\0\x0bssh-ed25519\0\0\0\x20" or len(blob) != 51:
    raise SystemExit("Invalid Ed25519 key type or length")
print("ssh-ed25519", key[1].decode("ascii"))
