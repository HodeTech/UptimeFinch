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
  [[ -f $path && ! -L $path && $(stat -c '%u:%a:%h' "$path") == 0:600:1 ]]
done
cd /var/lib/uf-checkpoint
scratch=$(mktemp -d .pending.XXXXXXXX)
trap 'rm -rf "$scratch"' EXIT
(cd "$scratch" && python3 -I /usr/local/lib/uptimefinch/snapshot.py)
chmod 0640 "$scratch"/*.sqlite
exec 8<.
flock -x 8
# platform.sqlite is the commit marker for readers holding the shared lock.
# Keep a complete older set across an interrupted switch, outside EXIT cleanup.
previous=.previous
if [[ -e platform.sqlite ]]; then
  mkdir "$scratch/prior"
  for file in platform.sqlite continuity.sqlite restricted.sqlite; do
    if [[ -e $file ]]; then ln "$file" "$scratch/prior/$file"; fi
  done
  rm -rf "$previous"
  mv -T "$scratch/prior" "$previous"
  rm platform.sqlite
fi
restore_previous() {
  if [[ ! -e platform.sqlite && -f $previous/platform.sqlite ]]; then
    for file in continuity.sqlite restricted.sqlite platform.sqlite; do
      rm -f "$file"
      if [[ -e $previous/$file ]]; then ln "$previous/$file" "$file" || return 1; fi
    done
  fi
}
trap 'restore_previous; rm -rf "$scratch"' EXIT
for file in continuity.sqlite restricted.sqlite; do
  if [[ -e $scratch/$file ]]; then mv -Tf "$scratch/$file" "$file"; else rm -f "$file"; fi
done
mv -T "$scratch/platform.sqlite" platform.sqlite
rm -rf "$previous"
