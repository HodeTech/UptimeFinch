#!/usr/bin/python3
"""Verify and unpack regular files into a new private directory. Never execute the archive."""
import hashlib
import pathlib
import re
import sys
import tarfile

revision, expected = sys.argv[1:]
source = pathlib.Path("archive.tar")
root = pathlib.Path("bundle")
if source.is_symlink() or not source.is_file() or source.stat().st_size > 16777216:
    raise ValueError("Expected a bounded regular archive")
root.mkdir(mode=0o700, exist_ok=False)
if (not re.fullmatch("[a-f0-9]{40}", revision) or
        hashlib.sha256(source.read_bytes()).hexdigest() != expected):
    raise ValueError("Release digest mismatch")
fixed = {"withdrawal.mjs", "withdrawal.mjs.map", "reader.mjs", "writer.mjs", "writer.mjs.map", "reader.mjs.map", "portal-assets.json",
         "validate.mjs", "validate.mjs.map", "logo-worker.mjs", "logo-worker.mjs.map",
         "REVISION", "SCHEMA", "JOURNAL", "SHA256SUMS"}
written = set()
size = 0
with tarfile.open(source, mode="r:") as archive:
    for entry in archive:
        name = entry.name
        if (not entry.isfile() or entry.issparse() or name in written or len(written) >= 256 or
                not re.fullmatch(r"[a-zA-Z0-9_.-]+(/[a-zA-Z0-9_.-]+)*", name)
                or any(s.startswith(".") for s in name.split("/")) or
                not (name == "PROFILE" or name in fixed or name.startswith("site/") or re.fullmatch("LICENSE-[a-z-]+", name))):
            raise ValueError("Unexpected release entry")
        size += entry.size
        if entry.size < 0 or size > 16777216:
            raise ValueError("Invalid release size")
        written.add(name)
        target = root / name
        target.parent.mkdir(mode=0o755, parents=True, exist_ok=True)
        with target.open("xb") as out:
            out.write(archive.extractfile(entry).read())
        target.chmod(0o644)
if "PROFILE" in written and (root / "PROFILE").read_bytes() != b"shared-cx33\n":
    raise ValueError("Unsupported release profile")
if not (fixed | {"site/index.html", "site/tr.html", "site/contact.html"}) <= written:
    raise ValueError("Incomplete release")
if (root / "REVISION").read_text().strip() != revision:
    raise ValueError("Wrong commit")
manifest = sorted(hashlib.sha256((root / name).read_bytes()).hexdigest() + "  " + name
                  for name in written - {"SHA256SUMS"})
if manifest != (root / "SHA256SUMS").read_text().splitlines():
    raise ValueError("Manifest mismatch")
for folder in (root / "site").rglob("*"):
    if folder.is_dir():
        folder.chmod(0o755)
(root / "site").chmod(0o755)
