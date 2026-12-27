#!/bin/bash
# Run as uf-metrics locally. The output contains aggregate measurements only.
set -euo pipefail
umask 022
exporter=${TEXTFILE_DIRECTORY:-/var/lib/uf-metrics}
[[ -d $exporter ]]
tmp=$(mktemp "$exporter/.uptimefinch.XXXXXX")
trap 'rm -f "$tmp"' EXIT
expected=$(cat /opt/uptimefinch/current/REVISION 2>/dev/null || true)
# Admit only the telemetry wire format. Never publish a partial monitor reply.
validate_metrics() {
  LC_ALL=C awk '
    NR > 4096 || length > 256 { exit 1 }
    /^# TYPE uptimefinch_duration_seconds histogram$/ { histogram++; next }
    /^# TYPE uptimefinch_one_click_total counter$/ { counter++; next }
    NF != 2 || $2 !~ /^-?[0-9]+([.][0-9]+)?([eE][+-]?[0-9]+)?$/ || seen[$1]++ { exit 1 }
    $1 == "uptimefinch_last_error_seconds" { required++; next }
    $1 ~ /^uptimefinch_[a-z][a-z_0-9]*$/ { next }
    $1 ~ /^uptimefinch_one_click_total[{]result="(applied|replayed|invalid|temporary)"[}]$/ { next }
    $1 ~ /^uptimefinch_(duration_seconds_(sum|count)|errors_total|rejections_total)[{]operation="[a-zA-Z0-9_-]+"[}]$/ { next }
    $1 ~ /^uptimefinch_duration_seconds_bucket[{]operation="[a-zA-Z0-9_-]+",le="([0-9]+([.][0-9]+)?|[+]Inf)"[}]$/ { next }
    { exit 1 }
    END { if (required != 1 || histogram != 1 || counter != 1) exit 1 }
  '
}
for unit in reader writer withdrawal; do
  up=0
  socket=/run/uf-$unit/monitor.sock
  if result=$(curl -qfsS --max-time 3 --max-filesize 524288 --unix-socket "$socket" http://localhost/metrics) &&
    validate_metrics <<< "$result"; then
    printf '%s\n' "$result" | sed "s/uptimefinch_/uptimefinch_${unit}_/g" >> "$tmp"
    if ready=$(curl -qfsS --max-time 3 --max-filesize 64 --unix-socket "$socket" http://localhost/ready) &&
      [[ $expected =~ ^[a-f0-9]{40}$ && $ready == "$expected" ]]; then up=1; fi
  fi
  printf 'uptimefinch_service_up{component="%s"} %s\n' "$unit" "$up" >> "$tmp"
done
marker=/var/lib/uf-backup-status/last-success
last=0
if [[ -f $marker && ! -L $marker ]]; then last=$(stat -c %Y "$marker"); fi
printf 'uptimefinch_last_backup_seconds %s\n' "$last" >> "$tmp"
# Only an independent restoration check may write this root-owned receipt.
verified=0
receipt=/etc/uptimefinch/control/verified-checkpoint
if [[ -f $receipt && ! -L $receipt && $(stat -c '%u:%G:%a:%h:%s' "$receipt") =~ ^0:uf-metrics:640:1:5[12]$ &&
      $expected =~ ^[a-f0-9]{40}$ ]] && read -r revision epoch extra < "$receipt" &&
   [[ $revision == "$expected" && $epoch =~ ^[1-9][0-9]{8,9}$ && -z $extra &&
      $(wc -l < "$receipt") == 1 && $(cat "$receipt") == "$revision $epoch" ]] && (( epoch <= last && epoch <= $(date +%s) )); then
  verified=$epoch
fi
printf 'uptimefinch_verified_checkpoint_seconds %s\n' "$verified" >> "$tmp"
chmod 0644 "$tmp"
mv "$tmp" "$exporter/uptimefinch.prom"
