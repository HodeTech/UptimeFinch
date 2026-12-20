#!/usr/bin/env bash
# Use only a locally built synthetic archive on an isolated runner.
set -euo pipefail
dir=$(mktemp -d)
pid=
cleanup() {
  if [[ -n $pid ]]; then kill "$pid" 2>/dev/null || true; wait "$pid" || true; fi
  rm -rf "$dir"
}
trap cleanup EXIT
tar -xf "${1:?reader package required}" -C "$dir"
cd "$dir"
node reader.mjs &
pid=$!
read_page() {
  curl -q -fsS --max-time 5 -H 'Host: relavium-review.localhost' "$@"
}
read_page --retry 5 --retry-connrefused --retry-delay 1 http://127.0.0.1:18792/ >home
kill -0 "$pid"
grep -q 'TEST ·' home
read_page -H 'X-Real-IP: 192.0.2.2' -D response http://127.0.0.1:18792/v1/status >status
grep -qi '^X-UptimeFinch-Preview: synthetic' response
grep -q '"components":' status
echo 'Verified synthetic reader package on loopback with and without the proxy.'
