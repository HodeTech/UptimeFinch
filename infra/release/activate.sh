#!/bin/bash
set -Eeuo pipefail
umask 077
export PATH=/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
[[ $EUID == 0 && $# == 0 ]]
IFS= read -r -t 15 -n 120 command
[[ $command =~ ^(publish|confirm)\ ([0-9a-f]{40})\ ([0-9a-f]{64})$ ]]
mode=${BASH_REMATCH[1]}
rev=${BASH_REMATCH[2]}
digest=${BASH_REMATCH[3]}
exec 9>/run/uf-activate.lock
flock -n 9
base=/opt/uptimefinch
root=/usr/local/lib/uptimefinch
hold=/etc/uptimefinch/control/hold
dest=$base/releases/$rev
prior=$(readlink "$base/current" || true)
[[ -z $prior || $prior =~ ^/opt/uptimefinch/releases/[0-9a-f]{40}$ ]]
pending=/etc/uptimefinch/control/deploying
control=/etc/uptimefinch/control
[[ -d /var/lib/uf-journal && ! -L /var/lib/uf-journal &&
   $(stat -c '%U:%G:%a' /var/lib/uf-journal) == uf-writer:uf-gateway:700 ]] || {
  echo 'Missing or unsafe withdrawal journal directory. Check ownership and mode before activation.' >&2
  exit 1
}
if [[ $mode == confirm ]]; then
  [[ $prior == "$dest" && -f $pending && $(cat "$pending") == "$rev $digest" ]]
  [[ -f /var/lib/uf-writer/platform.sqlite && ! -L /var/lib/uf-writer/platform.sqlite && -s /var/lib/uf-writer/platform.sqlite ]]
  if [[ ! -f $control/enrolled || -f $prior/PROFILE ]]; then touch "$hold"; fi
  if [[ -f $prior/PROFILE ]]; then
    for db in /var/lib/uf-writer/restricted.sqlite /var/lib/uf-journal/revocations.sqlite /var/lib/uf-customer-ledger/continuity.sqlite; do
      [[ -f $db && -s $db && ! -L $db ]]
    done
  fi
  touch "$control/enrolled"
  rm -f "$control/initialize" "$control/initialize-customer-ledger" "$control/reconciled-init"
  rm "$pending"
  echo "External readback confirmed. Any operator hold is preserved."
  exit 0
fi
cd "$base"
scratch=$(mktemp -d "$base/incoming.XXXXXXXX")
trap 'rm -rf "$scratch"' EXIT
timeout 90 head -c 16777217 > "$scratch/archive.tar"
[[ $(stat -c %s "$scratch/archive.tar") -le 16777216 ]]
(cd "$scratch" && python3 -I "$root/archive.py" "$rev" "$digest")
for item in production.json hosts.json; do
  file=/etc/uptimefinch/$item
  [[ -s $file && -f $file && ! -L $file && $(stat -c '%u:%a:%h' "$file") == 0:600:1 ]]
done
python3 -I - "$scratch/bundle" <<'PROFILE'
import json, pathlib, sys
root = pathlib.Path("/etc/uptimefinch")
shared = (pathlib.Path(sys.argv[1]) / "PROFILE").is_file()
settings = json.loads((root/"production.json").read_text())
if shared:
    if (json.loads((root/"hosts.json").read_text()) != [] or settings.get("profile") != "shared-cx33"
            or set(settings) != {"profile", "operations", "staff", "from", "secret"} or settings["operations"] is not True):
        raise SystemExit("Expected held shared configuration without customer routes")
elif "profile" in settings:
    raise SystemExit("Unexpected profile for pilot release")
PROFILE
if [[ -z $prior || ! -f $control/enrolled ]]; then touch "$hold"; fi
# A shared installation may never import the private pilot or an old public directory.
if [[ -f $scratch/bundle/PROFILE ]]; then
  [[ -f $hold && ( -z $prior || -f $prior/PROFILE ) ]]
  [[ -d /var/lib/uf-customer-ledger && ! -L /var/lib/uf-customer-ledger &&
    $(stat -c '%U:%G:%a' /var/lib/uf-customer-ledger) == uf-writer:uf-gateway:700 ]]
  if [[ -z $prior ]]; then
    [[ -f $control/initialize && -f $control/initialize-customer-ledger && ! -e $control/enrolled ]]
    # Retry only an explicitly reconciled, interrupted first boot of the same sealed package.
    if [[ -e $control/reconciled-init || -L $control/reconciled-init ]]; then
      [[ -f $control/reconciled-init && ! -L $control/reconciled-init &&
        $(stat -c '%u:%a' "$control/reconciled-init") == 0:600 &&
        $(cat "$control/reconciled-init") == "$rev $digest" ]]
      for dir in /var/lib/uf-{writer,public,customer-ledger,journal}; do
        [[ -d $dir && ! -L $dir ]]
      done
      first=$(find /var/lib/uf-public -mindepth 1 -print -quit)
      [[ -z $first ]]
      for db in /var/lib/uf-writer/{platform,restricted}.sqlite /var/lib/uf-customer-ledger/continuity.sqlite /var/lib/uf-journal/revocations.sqlite; do
        [[ -f $db && ! -L $db && -s $db ]]
      done
    else
      for dir in /var/lib/uf-{writer,public,customer-ledger,journal}; do
        [[ ! -L $dir ]]
        if [[ -e $dir ]]; then
          [[ -d $dir ]]
          first=$(find "$dir" -mindepth 1 -print -quit)
          [[ -z $first ]] || { echo 'Shared initialization requires empty state. Preserve and reconcile existing records.' >&2; exit 1; }
        fi
      done
    fi
  fi
elif [[ -n $prior && -f $prior/PROFILE ]]; then
  echo 'A shared placement requires an explicit transition.' >&2
  exit 1
fi
# Never start an irreversible journal upgrade with an incompatible fallback.
# Initial adoption from a reader/writer-only release has no previous journal.
if [[ -n $prior && -f $prior/withdrawal.mjs ]] && ! cmp -s "$prior/JOURNAL" "$scratch/bundle/JOURNAL"; then
  echo 'Incompatible withdrawal journal. Keep the prior service running and prepare a compatible transition.' >&2
  exit 1
fi
python3 -I "$root/admit.py" < /etc/uptimefinch/hosts.json > "$scratch/hosts"
cmp "$scratch/hosts" /etc/uptimefinch/sites/approved.caddy
caddy adapt --config /etc/caddy/Caddyfile --validate | python3 -I "$root/check-admin.py"
if [[ -e $dest ]]; then
  cmp "$dest/SHA256SUMS" "$scratch/bundle/SHA256SUMS"
  (cd "$dest" && sha256sum --check --quiet SHA256SUMS)
else
  chmod 755 "$scratch/bundle"
  mv -T "$scratch/bundle" "$dest"
fi
switch_release() {
  local release=$1
  ln -sfn "$release" "$scratch/link"
  mv -Tf "$scratch/link" "$base/current"
}
healthy() {
  local name expected=$1
  for name in reader writer withdrawal; do
    [[ $(curl -qsf --max-time 2 --unix-socket "/run/uf-$name/monitor.sock" http://localhost/ready) == "$expected" ]] || return 1
  done
  curl -qsf --max-time 3 --unix-socket /run/uf-writer/portals.sock -H 'Host: management.uptimefinch.com' http://localhost/signin -o /dev/null
}
paused=0
if [[ -e $hold || -z $prior ]]; then paused=1; fi
if [[ ! -s /var/lib/uf-writer/platform.sqlite ]]; then
  [[ -z $prior && ! -e /etc/uptimefinch/control/enrolled && -f /etc/uptimefinch/control/initialize && -f $hold ]] || {
    echo "Missing production database. Restore before attempting activation." >&2
    exit 1
  }
fi
if [[ -f $pending ]]; then cp "$pending" "$scratch/previous-pending"; fi
printf 'pending\n' >"$pending"
rollback() {
  trap - ERR INT TERM HUP
  if (( BASH_SUBSHELL > 0 )); then exit 1; fi
  set +e
  touch "$hold" || exit 1
  systemctl stop uf-writer uf-reader uf-withdrawal || exit 1
  systemctl reset-failed uf-reader uf-writer uf-withdrawal
  if [[ -n $prior ]]; then
    switch_release "$prior" || exit 1
    systemctl start uf-reader
    if [[ -f "$prior/withdrawal.mjs" ]]; then systemctl start uf-withdrawal; fi
    if cmp -s "$prior/SCHEMA" "$dest/SCHEMA"; then systemctl start uf-writer; fi
  else
    rm -f "$base/current"
  fi
  if [[ -s $scratch/previous-pending && -n $prior ]] && grep -Eq "^${prior##*/} [a-f0-9]{64}$" "$scratch/previous-pending"; then
    cp "$scratch/previous-pending" "$pending"
  else
    rm -f "$pending"
  fi
  echo 'Activation failed. Writes remain paused. Check schema compatibility before opening.' >&2
  exit 1
}
trap rollback ERR INT TERM HUP
systemctl stop uf-writer
if [[ -f /var/lib/uf-writer/platform.sqlite ]]; then
  backup=$(mktemp -d "/var/backups/uptimefinch/pre-$(date -u +%Y%m%dT%H%M%SZ)-$rev.XXXXXXXX")
  (cd "$backup" && python3 -I "$root/snapshot.py")
fi
switch_release "$dest"
systemctl restart uf-reader
systemctl restart uf-withdrawal
systemctl start uf-writer
for ((i=0;i<30;i++)); do
  if healthy "$rev"; then break; fi
  sleep 1
done
healthy "$rev"
for address in subscribe.uptimefinch.com/subscriber.css uptimefinch.com/ management.uptimefinch.com/signin; do
  host=${address%%/*}
  status=$(curl -qfsS --max-time 12 --resolve "$host:443:127.0.0.1" "https://$address" -o /dev/null -w '%{http_code}')
  [[ $status == 200 ]]
done
# Deployment never receives an operator certificate. Only an explicit TLS denial succeeds.
if curl -qsS --http1.1 --tlsv1.3 --max-time 12 --resolve admin.uptimefinch.com:443:127.0.0.1 \
  https://admin.uptimefinch.com/signin -o /dev/null 2>"$scratch/denial"; then
  false
fi
grep -qi 'certificate required' "$scratch/denial"
printf '%s %s\n' "$rev" "$digest" > "$pending"
trap - ERR INT TERM HUP
printf 'Activated %s, maintenance=%s\n' "$rev" "$paused"
