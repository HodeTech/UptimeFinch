#!/usr/bin/env bash
# Install the two synthetic portals on the existing password-protected test host.
set -euo pipefail
umask 077
cd -- "$(dirname -- "$0")"
test "$(id -u)" -eq 0
test "$(hostname -s)" = catalog-prod-01
sha256sum --strict --check SHA256SUMS
revision=$(<revision)
[[ "$revision" =~ ^[a-f0-9]{40}$ ]]
node=/opt/relavium-previews/node-v22.23.1/bin/node
test "$($node --version)" = v22.23.1
systemctl is-active --quiet caddy
systemctl cat previews.slice >/dev/null
env_root=/etc/uptimefinch-helsinki
app_root=/opt/relavium-previews/uptimefinch-commercial
data_dir=/var/lib/uptimefinch-helsinki
workforce_dir=/var/lib/uptimefinch-helsinki-workforce
caddy_file=/etc/caddy/relavium-sites/uptimefinch-test.caddy
management_host=test-management.uptimefinch.com
workforce_host=test-admin.uptimefinch.com
reader_host=test-status.uptimefinch.com
backup=$env_root/caddy-reader-only.caddy
release=$app_root/releases/$revision
units=(uptimefinch-test-management.service uptimefinch-test-workforce.service)
systemctl is-active --quiet uptimefinch-preview.service
test -r /etc/caddy/private/uptimefinch-test.users
test -r /etc/caddy/private/uptimefinch-management-test.users
test -r /etc/caddy/private/uptimefinch-admin-test.users
if test -L "$app_root/current"; then
  test "$(readlink "$app_root/current")" = "$release"
else
  test -z "$(ss -H -ltn '( sport = :18790 or sport = :18791 )')"
fi

getent group uptimefinch-test >/dev/null || groupadd --system uptimefinch-test
for account in uptimefinch-test-management uptimefinch-test-workforce; do
  id "$account" >/dev/null 2>&1 || useradd --system --no-create-home --shell /usr/sbin/nologin --gid uptimefinch-test "$account"
  test "$(id -gn "$account")" = uptimefinch-test
done
install -d -m 0700 "$env_root"
install -d -m 0755 "$app_root" "$app_root/releases" "$release"
install -d -o root -g uptimefinch-test -m 2770 "$data_dir" "$data_dir/environments" "$data_dir/public-bindings"
install -d -o uptimefinch-test-workforce -g uptimefinch-test -m 0700 "$workforce_dir"
install -m 0644 ./*.mjs ./*.json revision "$release/"
if ! test -L "$app_root/current"; then ln -s "$release" "$app_root/current"; fi

write_environment() {
  local destination=$1
  shift
  if test -e "$destination"; then return; fi
  local temporary
  temporary=$(mktemp "$env_root/environment.XXXXXXXX")
  {
    printf '%s\n' "UPTIMEFINCH_DATA_DIR=$data_dir" 'UPTIMEFINCH_PORT=18790'
    printf '%s\n' "UPTIMEFINCH_STAFF_ORIGIN=https://$management_host" "UPTIMEFINCH_PLATFORM_ORIGIN=https://$workforce_host"
    printf 'UPTIMEFINCH_SECRET=%s\n' "$(openssl rand -hex 32)"
    printf '%s\n' "$@"
  } > "$temporary"
  mv "$temporary" "$destination"
}
write_environment "$env_root/management.env"
if ! test -e "$env_root/workforce.env"; then
  write_environment "$env_root/workforce.env" 'UPTIMEFINCH_PLATFORM_PROXY_PORT=18791' \
    "UPTIMEFINCH_PLATFORM_DATA_DIR=$workforce_dir" "UPTIMEFINCH_PLATFORM_SECRET=$(openssl rand -hex 32)"
fi
run_enrollment() (
  local account=$1
  local environment=$2
  shift 2
  set -a
  # shellcheck source=/dev/null
  source "$environment"
  set +a
  exec runuser -u "$account" -- "$node" --disable-warning=ExperimentalWarning "$release/enrollment.mjs" "$@"
)
(
  umask 0007
  run_enrollment uptimefinch-test-management "$env_root/management.env" capacity test-a test-b test-c test-d test-e test-f
  run_enrollment uptimefinch-test-workforce "$env_root/workforce.env" platform
)

for unit in "${units[@]}"; do install -m 0644 "./$unit" "/etc/systemd/system/$unit"; done
systemd-analyze verify "${units[@]/#//etc/systemd/system/}"
systemctl daemon-reload
rollback_file=$(mktemp "$env_root/caddy-before-install.XXXXXXXX")
had_proxy=0
if test -f "$caddy_file"; then
  had_proxy=1
  install -m 0600 "$caddy_file" "$rollback_file"
  if ! test -e "$backup"; then install -m 0600 "$caddy_file" "$backup"; fi
fi
changed_proxy=0
started=()
for unit in "${units[@]}"; do
  if ! systemctl is-active --quiet "$unit"; then started+=("$unit"); fi
done
rollback() {
  local status=$?
  if (( status != 0 )); then
    if (( changed_proxy )); then
      if (( had_proxy )); then
        install -m 0644 "$rollback_file" "$caddy_file"
      else
        rm -f "$caddy_file"
      fi
      caddy validate --config /etc/caddy/Caddyfile && systemctl reload caddy
    fi
    if (( ${#started[@]} )); then systemctl stop "${started[@]}"; fi
  fi
  rm -f "$rollback_file"
}
trap rollback EXIT
systemctl start "${units[@]}"
check_service() {
  local port=$1 host=$2 marker=$3
  local response
  for _ in {1..15}; do
    if response=$(curl -qsSf --max-time 3 -H "Host: $host" "http://127.0.0.1:$port/staff/login"); then
      if [[ "$response" == *"$marker"* ]]; then return; fi
    fi
    sleep 1
  done
  printf 'Portal check failed for %s\n' "$host" >&2
  return 1
}
check_service 18790 "$management_host" 'Staff sign-in'
check_service 18791 "$workforce_host" 'Workforce sign-in'
changed_proxy=1
install -m 0644 ./uptimefinch-test.caddy "$caddy_file"
caddy validate --config /etc/caddy/Caddyfile
systemctl reload caddy
for host in "$reader_host" "$management_host" "$workforce_host"; do
  for _ in {1..30}; do
    result=$(curl -q -s --max-time 3 --resolve "$host:443:127.0.0.1" -o /dev/null -w '%{http_code}' "https://$host/" || :)
    if test "$result" = 401; then break; fi
    sleep 2
  done
  test "$result" = 401
done
systemctl enable "${units[@]}"
trap - EXIT
rm -f "$rollback_file"
printf 'Activated private commercial test revision %s\n' "$revision"
