#!/usr/bin/env bash
set -euo pipefail
bundle=${1:?Provide the packaged private journey directory}
uid=$(id -u)
gid=$(id -g)
[[ "$uid" != 0 && -f "$bundle/SHA256SUMS" ]]
docker run --rm --network none --read-only --memory 512m --cpus 0.5 --pids-limit 48 \
  --user "$uid:$gid" --cap-drop ALL --security-opt=no-new-privileges \
  --tmpfs "/run/uptimefinch-journey:rw,noexec,mode=0700,uid=$uid,gid=$gid" \
  --tmpfs "/state:rw,noexec,mode=0700,uid=$uid,gid=$gid,size=128m" \
  --workdir /state -v "$bundle:/package:ro" \
  -v "$PWD/infra/hetzner/check-journey.sh:/check.sh:ro" \
  node:22.23.1-bookworm-slim bash /check.sh
