#!/bin/bash
set -euo pipefail
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/recovery"
python3 - <<'PY'
import pathlib
import tarfile

base = pathlib.Path("artifacts/production")
with tarfile.open("artifacts/production.tar", "w", format=tarfile.USTAR_FORMAT) as tar:
    for path in sorted(base.rglob("*")):
        if path.is_file():
            tar.add(path, arcname=str(path.relative_to(base)), recursive=False)
PY
digest=$(shasum -a 256 artifacts/production.tar | cut -d' ' -f1)
revision=$(git rev-parse HEAD)
cp artifacts/production.tar "$tmp/archive.tar"
verifier=$PWD/infra/release/archive.py
(cd "$tmp" && python3 -I "$verifier" "$revision" "$digest")
# The runner can have a different UID than the unprivileged reader.
# Keep the parent private and expose only the validated, read-only bundle.
chmod 0755 "$tmp/bundle"
docker run --rm --network none --read-only --user 1000:1000 --tmpfs /tmp:rw,nosuid,nodev,noexec \
  -v "$tmp/bundle:/bundle:ro" -v "$PWD/scripts/check-production.mjs:/verify.mjs:ro" \
  node:22.23.1-bookworm-slim node /verify.mjs /bundle
printf '["status.example.com"]\n' > "$tmp/approved.json"
python3 -I infra/release/admit.py < "$tmp/approved.json" > "$tmp/approved.caddy"
docker run --rm --network none --entrypoint cat "${CADDY_IMAGE:-caddy:2.10.2}" /usr/bin/caddy > "$tmp/caddy"
chmod 0644 "$tmp/approved.caddy"
chmod 0755 "$tmp/caddy"
docker run --rm --network none --read-only --tmpfs /tmp --tmpfs /run --tmpfs /var/lib \
  -v "$tmp/recovery:/recovery" -v "$PWD/infra/release:/fixture:ro" -v "$tmp/caddy:/caddy:ro" -v "$tmp/bundle:/opt/uptimefinch/current:ro" \
  -v "$tmp/approved.caddy:/etc/uptimefinch/sites/approved.caddy:ro" \
  -v "$PWD/infra/release/uptimefinch.caddy:/edge.caddy:ro" \
  -v "$PWD/infra/release/check-edge.sh:/check.sh:ro" node:22.23.1-bookworm bash /check.sh
docker run --rm --network none --read-only --tmpfs /tmp:exec --tmpfs /opt --tmpfs /run \
  --tmpfs /etc/uptimefinch --tmpfs /var/lib --tmpfs /var/backups \
  -v "$tmp/recovery:/recovery:ro" -v "$PWD/infra/release:/fixture:ro" -v "$PWD/artifacts/production.tar:/package.tar:ro" \
  node:22.23.1-bookworm bash /fixture/check-activation.sh
