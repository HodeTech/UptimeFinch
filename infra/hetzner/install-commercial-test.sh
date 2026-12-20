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
env_root=/etc/statustide-helsinki
app_root=/opt/relavium-previews/statustide-commercial
data_dir=/var/lib/statustide-helsinki
workforce_dir=/var/lib/statustide-helsinki-workforce
caddy_file=/etc/caddy/relavium-sites/statustide-test.caddy
management_host=test-management.statustide.relavium.ai
workforce_host=test-admin.statustide.relavium.ai
backup=$env_root/caddy-reader-only.caddy
release=$app_root/releases/$revision
units=(statustide-test-management.service statustide-test-workforce.service)
test -f "$caddy_file"
test -r /etc/caddy/private/statustide-management-test.users
test -r /etc/caddy/private/statustide-admin-test.users
if test -L "$app_root/current"; then
  test "$(readlink "$app_root/current")" = "$release"
else
  test -z "$(ss -H -ltn '( sport = :18790 or sport = :18791 )')"
fi

getent group statustide-test >/dev/null || groupadd --system statustide-test
for account in statustide-test-management statustide-test-workforce; do
  id "$account" >/dev/null 2>&1 || useradd --system --no-create-home --shell /usr/sbin/nologin --gid statustide-test "$account"
  test "$(id -gn "$account")" = statustide-test
done
install -d -m 0700 "$env_root"
install -d -m 0755 "$app_root" "$app_root/releases" "$release"
install -d -o root -g statustide-test -m 2770 "$data_dir" "$data_dir/environments" "$data_dir/public-bindings"
install -d -o statustide-test-workforce -g statustide-test -m 0700 "$workforce_dir"
install -m 0644 ./*.mjs ./*.json revision "$release/"
if ! test -L "$app_root/current"; then ln -s "$release" "$app_root/current"; fi

write_environment() {
  local destination=$1
  shift
  if test -e "$destination"; then return; fi
  local temporary
  temporary=$(mktemp "$env_root/environment.XXXXXXXX")
  {
    printf '%s\n' "STATUSTIDE_DATA_DIR=$data_dir" 'STATUSTIDE_PORT=18790'
    printf '%s\n' "STATUSTIDE_STAFF_ORIGIN=https://$management_host" "STATUSTIDE_PLATFORM_ORIGIN=https://$workforce_host"
    printf 'STATUSTIDE_SECRET=%s\n' "$(openssl rand -hex 32)"
    printf '%s\n' "$@"
  } > "$temporary"
  mv "$temporary" "$destination"
}
write_environment "$env_root/management.env"
if ! test -e "$env_root/workforce.env"; then
  write_environment "$env_root/workforce.env" 'STATUSTIDE_PLATFORM_PROXY_PORT=18791' \
    "STATUSTIDE_PLATFORM_DATA_DIR=$workforce_dir" "STATUSTIDE_PLATFORM_SECRET=$(openssl rand -hex 32)"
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
  run_enrollment statustide-test-management "$env_root/management.env" capacity test-a test-b test-c test-d test-e test-f
  run_enrollment statustide-test-workforce "$env_root/workforce.env" platform
)

for unit in "${units[@]}"; do install -m 0644 "./$unit" "/etc/systemd/system/$unit"; done
systemd-analyze verify "${units[@]/#//etc/systemd/system/}"
systemctl daemon-reload
if ! test -e "$backup"; then install -m 0600 "$caddy_file" "$backup"; fi
changed_proxy=0
rollback() {
  local status=$?
  if (( status != 0 )); then
    if (( changed_proxy )); then
      install -m 0644 "$backup" "$caddy_file"
      caddy validate --config /etc/caddy/Caddyfile && systemctl reload caddy
    fi
    systemctl stop "${units[@]}"
  fi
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
install -m 0644 ./statustide-test.caddy "$caddy_file"
caddy validate --config /etc/caddy/Caddyfile
systemctl reload caddy
for host in "$management_host" "$workforce_host"; do
  result=$(curl -q -sS --max-time 8 --resolve "$host:443:127.0.0.1" -o /dev/null -w '%{http_code}' "https://$host/staff/login")
  test "$result" = 401
done
systemctl enable "${units[@]}"
trap - EXIT
printf 'Activated private commercial test revision %s\n' "$revision"
