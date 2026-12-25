#!/bin/bash
set -euo pipefail
umask 077
: "${RESTIC_REPOSITORY:?}" "${CREDENTIALS_DIRECTORY:?}"
export RESTIC_PASSWORD_FILE=$CREDENTIALS_DIRECTORY/backup.password
cd /var/lib/uf-backup
exec 9>backup.lock
flock -n 9
scratch=$(mktemp -d backup.XXXXXXXX)
trap 'rm -rf "$scratch"' EXIT
(
  cd "$scratch"
  python3 -I /usr/local/lib/uptimefinch/host.py capture
  restic backup --quiet --tag uptimefinch platform.sqlite host capture-time
)
mv -Tf "$scratch/capture-time" last-success
