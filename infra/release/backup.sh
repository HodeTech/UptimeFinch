#!/bin/bash
set -euo pipefail
umask 077
: "${RESTIC_REPOSITORY:?}" "${CREDENTIALS_DIRECTORY:?}"
export RESTIC_PASSWORD_FILE=$CREDENTIALS_DIRECTORY/backup.password
for file in "$RESTIC_PASSWORD_FILE" "$CREDENTIALS_DIRECTORY/backup.env"; do
  [[ -f $file && -s $file && ! -L $file && $(stat -c '%a:%h' "$file") =~ ^[46]00:1$ ]]
done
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
mv -Tf "$scratch/capture-time" /var/lib/uf-backup-status/last-success
