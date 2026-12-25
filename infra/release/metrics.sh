#!/bin/bash
# Run as root locally. The output contains aggregate measurements only.
set -euo pipefail
umask 022
exporter=${TEXTFILE_DIRECTORY:-/var/lib/prometheus/node-exporter}
[[ -d $exporter ]]
tmp=$(mktemp "$exporter/.uptimefinch.XXXXXX")
trap 'rm -f "$tmp"' EXIT
expected=$(cat /opt/uptimefinch/current/REVISION 2>/dev/null || true)
for unit in reader writer withdrawal; do
  up=0
  socket=/run/uf-$unit/monitor.sock
  if result=$(curl -qfsS --max-time 3 --unix-socket "$socket" http://localhost/metrics); then
    printf '%s\n' "$result" | sed "s/uptimefinch_/uptimefinch_${unit}_/g" >> "$tmp"
    if ready=$(curl -qfsS --max-time 3 --unix-socket "$socket" http://localhost/ready) &&
      [[ $expected =~ ^[a-f0-9]{40}$ && $ready == "$expected" ]]; then up=1; fi
  fi
  printf 'uptimefinch_service_up{component="%s"} %s\n' "$unit" "$up" >> "$tmp"
done
last=$(stat -c %Y /var/lib/uf-backup/last-success 2>/dev/null || echo 0)
printf 'uptimefinch_last_backup_seconds %s\n' "$last" >> "$tmp"
# Only an independent restoration check may write this root-owned receipt.
verified=0
receipt=/etc/uptimefinch/control/verified-checkpoint
if [[ -f $receipt && ! -L $receipt && $(stat -c '%u:%a:%h:%s' "$receipt") =~ ^0:600:1:5[12]$ &&
      $expected =~ ^[a-f0-9]{40}$ ]] && read -r revision epoch extra < "$receipt" &&
   [[ $revision == "$expected" && $epoch =~ ^[1-9][0-9]{8,9}$ && -z $extra &&
      $(wc -l < "$receipt") == 1 && $(cat "$receipt") == "$revision $epoch" ]] && (( epoch <= last && epoch <= $(date +%s) )); then
  verified=$epoch
fi
printf 'uptimefinch_verified_checkpoint_seconds %s\n' "$verified" >> "$tmp"
chmod 0644 "$tmp"
mv "$tmp" "$exporter/uptimefinch.prom"
