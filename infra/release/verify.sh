#!/bin/bash
set -euo pipefail
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/bundle"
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
python3 -I infra/release/archive.py artifacts/production.tar "$tmp/bundle" "$(git rev-parse HEAD)" "$digest"
docker run --rm --network none --read-only --user 1000:1000 --tmpfs /tmp:rw,nosuid,nodev,noexec \
  -v "$tmp/bundle:/bundle:ro" -v "$PWD/scripts/check-production.mjs:/verify.mjs:ro" \
  node:22.23.1-bookworm-slim node /verify.mjs /bundle
printf '["status.example.com"]\n' > "$tmp/approved.json"
python3 -I infra/release/admit.py "$tmp/approved.json" > "$tmp/approved.caddy"
docker run --rm --network none --entrypoint sh \
  -v "$tmp/approved.caddy:/etc/uptimefinch/sites/approved.caddy:ro" \
  -v "$PWD/infra/release/uptimefinch.caddy:/etc/caddy/Caddyfile:ro" \
  "${CADDY_IMAGE:-caddy:2.10.2}" -ec 'caddy validate --config /etc/caddy/Caddyfile'
