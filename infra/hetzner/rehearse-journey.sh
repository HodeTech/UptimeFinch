#!/usr/bin/env bash
set -euo pipefail
bundle=${1:?Provide the packaged private journey directory}
uid=$(id -u)
gid=$(id -g)
[[ "$uid" != 0 && -f "$bundle/SHA256SUMS" ]]
endpoint=${DOCKER_HOST:-$(docker context inspect --format '{{.Endpoints.docker.Host}}')}
[[ "$endpoint" == unix:///* && "$bundle" == /* ]]
unset DOCKER_CONTEXT DOCKER_HOST
docker --host "$endpoint" run --rm --network none --read-only --memory 640m --cpus 0.6 --pids-limit 48 \
  --user "$uid:$gid" --cap-drop ALL --security-opt=no-new-privileges \
  --tmpfs "/run/uptimefinch-journey:rw,noexec,mode=0700,uid=$uid,gid=$gid" \
  --tmpfs "/run/uptimefinch-journey-bulletin:rw,noexec,mode=0700,uid=$uid,gid=$gid" \
  --tmpfs "/state:rw,noexec,mode=0700,uid=$uid,gid=$gid,size=128m" \
  --workdir /state --mount "type=bind,src=$bundle,dst=/package,readonly" \
  --mount "type=bind,src=$PWD/infra/hetzner/check-journey.sh,dst=/check.sh,readonly" \
  node:22.23.1-bookworm-slim@sha256:6c74791e557ce11fc957704f6d4fe134a7bc8d6f5ca4403205b2966bd488f6b3 bash /check.sh
