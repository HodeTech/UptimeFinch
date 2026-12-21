#!/usr/bin/python3
"""Emit exactly one canonical OpenSSH public key, without options or comments."""
import base64
import re
import sys

data = sys.stdin.buffer.read(8193)
if len(sys.argv) != 1 or len(data) > 8192:
    raise SystemExit("Expected a regular Ed25519 public key file")
key = re.fullmatch(rb"ssh-ed25519 ([A-Za-z0-9+/]{68})(?: [ -~]+)?\n?", data)
if not key:
    raise SystemExit("Expected one Ed25519 public key")
blob = base64.b64decode(key[1], validate=True)
if blob[:19] != b"\0\0\0\x0bssh-ed25519\0\0\0\x20" or len(blob) != 51:
    raise SystemExit("Invalid Ed25519 key type or length")
print("ssh-ed25519", key[1].decode("ascii"))
