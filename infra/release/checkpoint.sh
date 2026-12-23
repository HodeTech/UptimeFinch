#!/bin/bash
# Only the database owner needs writable SQLite shared memory. Never upload from this account.
set -euo pipefail
umask 077
[[ -d /var/lib/uf-journal && ! -L /var/lib/uf-journal &&
   $(stat -c '%U:%G:%a' /var/lib/uf-journal) == uf-writer:uf-gateway:700 ]] || {
  echo 'Missing or unsafe withdrawal journal directory. Check ownership and mode before checkpoint.' >&2
  exit 1
}
for file in production.json hosts.json backup.env backup.password; do
  path=/etc/uptimefinch/$file
  [[ -f $path && ! -L $path && $(stat -c '%u:%a' "$path") == 0:600 ]]
done
cd /var/lib/uf-checkpoint
scratch=$(mktemp -d .pending.XXXXXXXX)
trap 'rm -rf "$scratch"' EXIT
(cd "$scratch" && python3 -I /usr/local/lib/uptimefinch/snapshot.py)
chmod 0640 "$scratch"/*.sqlite
exec 8<.
flock -x 8
# An interrupted exchange cannot be mistaken for a complete set.
if [[ -e platform.sqlite ]]; then mv -T platform.sqlite "$scratch/previous"; fi
for file in continuity.sqlite restricted.sqlite; do
  if [[ -e $file ]]; then mv -T "$file" "$scratch/previous-$file"; fi
  if [[ -e $scratch/$file ]]; then mv -T "$scratch/$file" "$file"; fi
done
mv -T "$scratch/platform.sqlite" platform.sqlite
