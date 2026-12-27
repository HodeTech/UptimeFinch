#!/bin/bash
set -euo pipefail
state=$(git status --porcelain --untracked-files=all)
[[ -z "$state" ]] || { echo 'Use a clean committed candidate.' >&2; exit 1; }
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/recovery"
package=${1:-production}
[[ $package == production || $package == shared ]]
python3 - "$package" <<'PY'
import pathlib
import tarfile

import sys
base = pathlib.Path("artifacts") / sys.argv[1]
def canonical(item):
    item.mtime = item.uid = item.gid = 0
    item.mode = 0o644
    item.uname = item.gname = ""
    return item


with tarfile.open(base.with_suffix(".tar"), "w", format=tarfile.USTAR_FORMAT) as tar:
    for path in sorted(base.rglob("*")):
        if path.is_file():
            tar.add(path, arcname=str(path.relative_to(base)), recursive=False, filter=canonical)
PY
digest=$(shasum -a 256 "artifacts/$package.tar" | cut -d' ' -f1)
revision=$(git rev-parse HEAD)
cp "artifacts/$package.tar" "$tmp/archive.tar"
verifier=$PWD/infra/release/archive.py
(cd "$tmp" && python3 -I "$verifier" "$revision" "$digest")
# The runner can have a different UID than the unprivileged reader.
# Keep the parent private and expose only the validated, read-only bundle.
chmod 0755 "$tmp/bundle"
# Disposable root filesystem for account creation and the complete bootstrap.
docker run --rm --network none --tmpfs /var/lib --tmpfs /opt:exec --tmpfs /var/backups \
  -v "$PWD/infra/release:/fixture:ro" \
  node:22.23.1-bookworm@sha256:5647be709086c696ff32edaaf1c70cd26d1da6ab2b39c32f3c7b4c4a31957e37 bash /fixture/check-bootstrap.sh
if [[ $package == shared ]]; then
  # The disposable non-root writer exports only its three validated synthetic databases.
  chmod 0733 "$tmp/recovery"
  docker run --rm --network none --read-only --user 1000:1000 --tmpfs /tmp:rw,nosuid,nodev,noexec \
    -v "$tmp/recovery:/recovery" -v "$tmp/bundle:/bundle:ro" -v "$PWD/scripts/check-shared.mjs:/scripts/check-shared.mjs:ro" \
    node:22.23.1-bookworm-slim@sha256:6c74791e557ce11fc957704f6d4fe134a7bc8d6f5ca4403205b2966bd488f6b3 node /scripts/check-shared.mjs
  chmod 0700 "$tmp/recovery"
else
docker run --rm --network none --read-only --user 1000:1000 --tmpfs /tmp:rw,nosuid,nodev,noexec \
  -v "$PWD/src/lib/crypto.ts:/src/lib/crypto.ts:ro" \
  -v "$PWD/src/domain/application-intake.mjs:/src/domain/application-intake.mjs:ro" \
  -v "$PWD/src/domain/application-holds.json:/src/domain/application-holds.json:ro" \
  -v "$tmp/bundle:/bundle:ro" -v "$PWD/scripts/check-production.mjs:/scripts/check-production.mjs:ro" \
  node:22.23.1-bookworm-slim@sha256:6c74791e557ce11fc957704f6d4fe134a7bc8d6f5ca4403205b2966bd488f6b3 node /scripts/check-production.mjs
docker run --rm --network none --read-only --user 1000:1000 --tmpfs /tmp:rw,nosuid,nodev,noexec \
  -v "$PWD/src/lib/crypto.ts:/src/lib/crypto.ts:ro" \
  -v "$tmp/bundle:/bundle:ro" -v "$PWD/fixtures/onboarding:/fixtures:ro" -v "$PWD/scripts/check-monitoring.mjs:/scripts/monitoring.mjs:ro" \
  node:22.23.1-bookworm-slim@sha256:6c74791e557ce11fc957704f6d4fe134a7bc8d6f5ca4403205b2966bd488f6b3 node /scripts/monitoring.mjs
printf '["status.example.com","status.example.net"]\n' > "$tmp/approved.json"
python3 -I infra/release/admit.py < "$tmp/approved.json" > "$tmp/approved.caddy"
docker run --rm --network none --entrypoint cat caddy:2.10.2@sha256:c3d7ee5d2b11f9dc54f947f68a734c84e9c9666c92c88a7f30b9cba5da182adb /usr/bin/caddy > "$tmp/caddy"
chmod 0644 "$tmp/approved.caddy"
chmod 0755 "$tmp/caddy"
docker run --rm --network none --read-only --tmpfs /tmp --tmpfs /run --tmpfs /var/lib \
  -v "$tmp/recovery:/recovery" -v "$PWD/infra/release:/fixture:ro" -v "$tmp/caddy:/caddy:ro" -v "$tmp/bundle:/opt/uptimefinch/current:ro" \
  -v "$tmp/approved.caddy:/etc/uptimefinch/sites/approved.caddy:ro" \
  -v "$PWD/infra/release/uptimefinch.caddy:/edge.caddy:ro" \
  -v "$PWD/infra/release/check-edge.sh:/check.sh:ro" node:22.23.1-bookworm@sha256:5647be709086c696ff32edaaf1c70cd26d1da6ab2b39c32f3c7b4c4a31957e37 bash /check.sh
fi
# The read-only activation fixture needs the same named receipt group as the host.
printf 'root:x:0:\nuf-metrics:x:1305:\n' > "$tmp/groups"
docker run --rm --network none --read-only --tmpfs /tmp:exec --tmpfs /opt --tmpfs /run \
  -v "$tmp/groups:/etc/group:ro" \
  --tmpfs /etc/uptimefinch --tmpfs /var/lib --tmpfs /var/backups \
  -v "$tmp/recovery:/recovery:ro" -v "$PWD/infra/release:/fixture:ro" -v "$PWD/artifacts/$package.tar:/package.tar:ro" \
  node:22.23.1-bookworm@sha256:5647be709086c696ff32edaaf1c70cd26d1da6ab2b39c32f3c7b4c4a31957e37 bash /fixture/check-activation.sh "$package"
final=$(shasum -a 256 "artifacts/$package.tar" | cut -d' ' -f1)
state=$(git status --porcelain --untracked-files=all)
[[ "$final" == "$digest" && "$revision" == "$(git rev-parse HEAD)" && -z "$state" ]]
