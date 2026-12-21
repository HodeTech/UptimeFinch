#!/bin/bash
set -euo pipefail
umask 077
: "${RESTIC_REPOSITORY:?}" "${RESTIC_PASSWORD_FILE:?}"
exec 9>/run/uf-backup.lock
flock -n 9
scratch=$(mktemp -d /var/backups/uptimefinch/backup.XXXXXXXX)
trap 'rm -rf "$scratch"' EXIT
cd "$scratch"
python3 -I /usr/local/lib/uptimefinch/snapshot.py
restic backup --quiet --tag uptimefinch platform.sqlite
touch /var/backups/uptimefinch/last-success
