#!/usr/bin/python3
"""Capture or verify a versioned host inventory. Never execute restored files."""
import fcntl
import hashlib
import json
import os
from pathlib import Path
import shutil
import stat
import subprocess
import sys

lib = Path(__file__).resolve().parent
release = Path("/opt/uptimefinch/current")
private = ("production.json", "hosts.json", "backup.env")
approved_name = "approved.caddy"
files = {
    "staff-ca.pem": Path("/etc/uptimefinch/staff-ca.pem"),
    "uptimefinch.caddy": Path("/etc/uptimefinch/uptimefinch.caddy"),
    approved_name: Path("/etc/uptimefinch/sites/approved.caddy"),
    "uf-activate": Path("/usr/local/sbin/uf-activate"),
    **{name: release / name for name in ("REVISION", "SCHEMA", "JOURNAL", "SHA256SUMS")},
}
for name in ("admit.py", "archive.py", "check-admin.py", "provision.py", "snapshot.py",
             "recover.py", "host.py", "checkpoint.sh", "gate.sh", "backup.sh", "metrics.sh", "sudoers"):
    files[name] = lib / name
for name in ("uf-withdrawal.service", "uf-reader.service", "uf-writer.service", "uf-checkpoint.service", "uf-backup.service",
             "uf-backup.timer", "uf-metrics.service", "uf-metrics.timer"):
    files[name] = Path("/etc/systemd/system") / name

host = Path("host")
database = Path("platform.sqlite")
manifest = host / "inventory.json"
inventory_version = 6
signature = host / "inventory.sig"
verification_key = Path("/etc/uptimefinch/backup-verification.pem")
files["uptimefinch.slice"] = Path("/etc/systemd/system/uptimefinch.slice")
custody = ("continuity.sqlite", "restricted.sqlite")


def digest(path):
    if path.is_symlink() or not path.is_file() or (not path.stat().st_size and path.name != approved_name):
        raise ValueError("Expected a regular host file")
    with path.open("rb") as src:
        return hashlib.file_digest(src, "sha256").hexdigest()


def trusted(path):
    meta = path.lstat()
    if not stat.S_ISREG(meta.st_mode) or meta.st_uid or meta.st_nlink != 1 or meta.st_mode & 0o022:
        raise ValueError("Expected an independently installed root-owned trust anchor")
    return path


def authenticate():
    if signature.is_symlink() or not signature.is_file() or signature.stat().st_size != 64:
        raise ValueError("Missing inventory signature")
    subprocess.run(["/usr/bin/openssl", "pkeyutl", "-verify", "-rawin", "-pubin",
                    "-inkey", trusted(verification_key), "-in", manifest, "-sigfile", signature],
                   stdout=subprocess.DEVNULL, check=True, timeout=10)


def verify_bundle(root):
    # Compare the entire installed tree to the inventory-pinned manifest.
    # Reject links before following subdirectories or opening executable files.
    lines = []
    required = {"validate.mjs", "writer.mjs", "reader.mjs", "withdrawal.mjs", "logo-worker.mjs",
                "REVISION", "SCHEMA", "JOURNAL"}
    for base, dirs, names in os.walk(root, onerror=raise_io):
        directory = Path(base)
        for folder in dirs:
            if (directory / folder).is_symlink():
                raise ValueError("Unexpected link in release")
        for name in names:
            path = directory / name
            relative = path.relative_to(root).as_posix()
            if relative == "SHA256SUMS":
                continue
            required.discard(relative)
            lines.append(digest(path) + "  " + relative)
    if required or sorted(lines) != (root / "SHA256SUMS").read_text().splitlines():
        raise ValueError("Installed release differs from the trusted manifest")


def raise_io(error):
    raise error


if sys.argv[1:] == ["capture"]:
    os.umask(0o077)
    credentials = Path(os.environ["CREDENTIALS_DIRECTORY"])
    host.mkdir(mode=0o700)
    checkpoint = Path("/var/lib/uf-checkpoint")
    lock = os.open(checkpoint, os.O_DIRECTORY | os.O_RDONLY | os.O_NOFOLLOW)
    fcntl.flock(lock, fcntl.LOCK_SH)
    for name in custody:
        if os.path.lexists(checkpoint / name):
            with os.fdopen(os.open(checkpoint / name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), "rb") as src:
                if not stat.S_ISREG(os.fstat(src.fileno()).st_mode):
                    raise ValueError("Invalid custody checkpoint")
                with (host / name).open("xb") as dst:
                    shutil.copyfileobj(src, dst)
    with os.fdopen(os.open("/var/lib/uf-checkpoint/platform.sqlite",
                           os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), "rb") as src:
        if not stat.S_ISREG(os.fstat(src.fileno()).st_mode):
            raise ValueError("Expected a regular checkpoint")
        with database.open("xb") as dst:
            shutil.copyfileobj(src, dst)
            captured = os.fstat(src.fileno()).st_mtime_ns
    os.close(lock)
    with Path("capture-time").open("x") as marker:
        marker.write(str(captured) + "\n")
    files["staff-ca.pem"] = credentials / "staff-ca.pem"
    os.utime("capture-time", ns=(captured, captured))
    for name, path in files.items():
        shutil.copyfile(path, host / name)
    for name in private:
        shutil.copyfile(credentials / name, host / name)
elif sys.argv[1:] != ["verify"]:
    raise SystemExit("Use capture or verify")

if host.is_symlink() or not host.is_dir():
    raise ValueError("Missing private host inventory")
if sys.argv[1] == "verify":
    if manifest.is_symlink() or not manifest.is_file():
        raise ValueError("Missing host recovery inventory")
    if manifest.stat().st_size > 65536:
        raise ValueError("Oversized inventory")
    saved = json.loads(manifest.read_text())
    if saved.get("version") == 1:
        raise SystemExit("Host inventory v1 predates withdrawal. Use the trusted matching pre-upgrade recovery tools in isolation.")
    if saved.get("version") == 2:
        raise SystemExit("Host inventory v2 lacks the journal fingerprint. Verify in isolation with matching trusted tools.")
    if saved.get("version") == 6:
        authenticate()
    elif saved.get("version") in (3, 4, 5):
        # An unsigned historical capture needs a pre-existing out-of-band receipt.
        pin = trusted(Path("/etc/uptimefinch/control/legacy-inventory.sha256"))
        if pin.read_bytes() != (digest(manifest) + "\n").encode():
            raise ValueError("Unverified legacy inventory")
        inventory_version = saved["version"]
    if saved.get("version") == 3:
        # v3 may contain unrelated sites. Verify only inside isolated recovery.
        inventory_version = 3
        private = (*private, "Caddyfile")
        del files["uptimefinch.slice"]
    if saved.get("version") != inventory_version:
        raise SystemExit("Unsupported host inventory version")
if inventory_version >= 4 and os.path.lexists(host / "Caddyfile"):
    raise ValueError("Shared proxy configuration in scoped backup")
expected_names = set(files) | set(private)
if sys.argv[1] == "verify":
    expected_names.add(manifest.name)
    if inventory_version == 6:
        expected_names.add(signature.name)
if any(os.path.lexists(host / name) for name in custody):
    expected_names.update(custody)
if {entry.name for entry in host.iterdir()} != expected_names:
    raise ValueError("Unexpected host inventory entries")
contents = {name: digest(host / name) for name in (*files, *private)}
contents[database.name] = digest(database)
if any(os.path.lexists(host / name) for name in custody):
    contents.update({name: digest(host / name) for name in custody})
if inventory_version >= 5:
    marker = Path("capture-time")
    contents[marker.name] = digest(marker)
    if marker.read_bytes() != f"{marker.stat().st_mtime_ns}\n".encode():
        raise ValueError("Checkpoint capture time mismatch")
    if any(contents[name] != digest(path) for name, path in files.items()):
        raise ValueError("Install the trusted matching host tools, units and routing configuration")
inventory = {"version": inventory_version, "sha256": contents}
if sys.argv[1] == "capture":
    manifest.write_text(json.dumps(inventory, sort_keys=True))
elif saved != inventory:
    raise ValueError("Host recovery inventory mismatch")
for name in ("REVISION", "SCHEMA", "JOURNAL", "SHA256SUMS"):
    if contents[name] != digest(release / name):
        raise ValueError("Install the trusted release matching the backup before validation")
verify_bundle(release)
with (host / "hosts.json").open("rb") as approved:
    generated = subprocess.check_output([sys.executable, "-I", lib / "admit.py"], stdin=approved)
if generated != (host / approved_name).read_bytes():
    raise ValueError("Restored customer routes do not match the approved hosts")
if sys.argv[1] == "capture":
    # Catch mispaired keys or a concurrent incompatible rollout before advancing backup freshness.
    env = {"CREDENTIALS_DIRECTORY": str(host.resolve())}
    subprocess.run(["/opt/uptimefinch/node", release / "validate.mjs"], env=env, check=True, timeout=300)
    key = credentials / "backup-signing.pem"
    if key.is_symlink() or not key.is_file() or key.stat().st_mode & 0o077:
        raise ValueError("Expected a private signing credential")
    subprocess.run(["/usr/bin/openssl", "pkeyutl", "-sign", "-rawin", "-inkey", key,
                    "-in", manifest, "-out", signature], check=True, timeout=10)
    authenticate()
