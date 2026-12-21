#!/bin/bash
# Run as root locally. The output contains aggregate measurements only.
set -euo pipefail
umask 022
exporter=${TEXTFILE_DIRECTORY:-/var/lib/prometheus/node-exporter}
[[ -d $exporter ]]
tmp=$(mktemp "$exporter/.uptimefinch.XXXXXX")
trap 'rm -f "$tmp"' EXIT
for unit in reader writer withdrawal; do
  if result=$(curl -qfsS --max-time 3 --unix-socket "/run/uf-$unit/monitor.sock" http://localhost/metrics); then
    printf 'uptimefinch_service_up{component="%s"} 1\n' "$unit" >> "$tmp"
    printf '%s\n' "$result" | sed "s/uptimefinch_/uptimefinch_${unit}_/g" >> "$tmp"
  else
    printf 'uptimefinch_service_up{component="%s"} 0\n' "$unit" >> "$tmp"
  fi
done
last=$(stat -c %Y /var/lib/uf-backup/last-success 2>/dev/null || echo 0)
printf 'uptimefinch_last_backup_seconds %s\n' "$last" >> "$tmp"
chmod 0644 "$tmp"
mv "$tmp" "$exporter/uptimefinch.prom"
