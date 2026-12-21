#!/bin/bash
set -euo pipefail
umask 077
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
[[ $EUID == 0 && $# == 0 ]]
IFS= read -r -t 15 -n 120 command
[[ $command =~ ^publish\ ([0-9a-f]{40})\ ([0-9a-f]{64})$ ]]
rev=${BASH_REMATCH[1]}
digest=${BASH_REMATCH[2]}
exec 9>/run/uf-activate.lock
flock -n 9
base=/opt/uptimefinch
root=/usr/local/lib/uptimefinch
hold=/etc/uptimefinch/control/hold
dest=$base/releases/$rev
prior=$(readlink "$base/current" || true)
[[ -z $prior || $prior =~ ^/opt/uptimefinch/releases/[0-9a-f]{40}$ ]]
cd "$base"
scratch=$(mktemp -d "$base/incoming.XXXXXXXX")
trap 'rm -rf "$scratch"' EXIT
timeout 90 head -c 16777217 > "$scratch/archive.tar"
[[ $(stat -c %s "$scratch/archive.tar") -le 16777216 ]]
mkdir "$scratch/bundle"
python3 -I "$root/archive.py" "$scratch/archive.tar" "$scratch/bundle" "$rev" "$digest"
if [[ -e $dest ]]; then
  cmp "$dest/SHA256SUMS" "$scratch/bundle/SHA256SUMS"
  (cd "$dest" && sha256sum --check --quiet SHA256SUMS)
else
  chmod 755 "$scratch/bundle"
  mv -T "$scratch/bundle" "$dest"
fi
for item in production.json hosts.json; do
  [[ -s /etc/uptimefinch/$item && $(stat -c '%u:%a' "/etc/uptimefinch/$item") == 0:600 ]]
done
python3 -I "$root/admit.py" /etc/uptimefinch/hosts.json > "$scratch/hosts"
cmp "$scratch/hosts" /etc/uptimefinch/sites/approved.caddy
caddy validate --config /etc/caddy/Caddyfile
switch_release() {
  ln -s "$1" "$scratch/link"
  mv -Tf "$scratch/link" "$base/current"
}
healthy() {
  local name
  for name in reader writer; do
    [[ $(curl -qsf --max-time 2 --unix-socket "/run/uf-$name/monitor.sock" http://localhost/ready) == "$1" ]] || return 1
  done
  curl -qsf --max-time 3 --unix-socket /run/uf-writer/portals.sock -H 'Host: admin.uptimefinch.com' http://localhost/signin -o /dev/null
}
paused=0
if [[ -e $hold || -z $prior ]]; then paused=1; fi
touch "$hold"
rollback() {
  trap - ERR
  set +e
  systemctl stop uf-writer uf-reader
  if [[ -n $prior ]]; then
    switch_release "$prior"
    systemctl start uf-reader uf-writer
  else
    rm -f "$base/current"
  fi
  echo 'Activation failed. Writes remain paused. Check schema compatibility before opening.' >&2
  exit 1
}
trap rollback ERR
systemctl stop uf-writer
if [[ -f /var/lib/uf-writer/platform.sqlite ]]; then
  python3 -I "$root/snapshot.py" "/var/backups/uptimefinch/pre-$(date -u +%Y%m%dT%H%M%SZ)-$rev.sqlite"
fi
switch_release "$dest"
systemctl restart uf-reader
systemctl start uf-writer
for ((i=0;i<30;i++)); do
  if healthy "$rev"; then break; fi
  sleep 1
done
healthy "$rev"
for address in uptimefinch.com/ management.uptimefinch.com/signin admin.uptimefinch.com/signin; do
  host=${address%%/*}
  curl -qfsS --max-time 12 --resolve "$host:443:127.0.0.1" "https://$address" -o /dev/null
done
trap - ERR
if [[ $paused == 0 ]]; then rm "$hold"; fi
printf 'Activated %s, maintenance=%s\n' "$rev" "$paused"
