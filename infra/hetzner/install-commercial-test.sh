#!/usr/bin/env bash
# Operator installation on the private synthetic Helsinki host.
set -euo pipefail
umask 077
cd -- "$(dirname -- "$0")"
[[ $(id -u) == 0 && $(hostname -s) == catalog-prod-01 ]]
exec 9>/run/uptimefinch-commercial.lock
flock -n 9
sha256sum --strict --check SHA256SUMS
revision=$(<revision)
[[ "$revision" =~ ^[a-f0-9]{40}$ ]]
node=/opt/relavium-previews/node-v22.23.1/bin/node
[[ $("$node" --version) == v22.23.1 ]]
systemctl is-active --quiet caddy
systemctl cat previews.slice >/dev/null
systemctl is-active --quiet uptimefinch-preview.service
for file in uptimefinch-test uptimefinch-management-test uptimefinch-admin-test; do
  runuser -u caddy -- test -r "/etc/caddy/private/$file.users"
done

env_root=/etc/uptimefinch-helsinki
app_root=/opt/relavium-previews/uptimefinch-commercial
data_dir=/var/lib/uptimefinch-helsinki
workforce_dir=/var/lib/uptimefinch-helsinki-workforce
socket_dir=/run/uptimefinch-placement
tmpfile=/etc/tmpfiles.d/uptimefinch-placement.conf
caddy_file=/etc/caddy/relavium-sites/uptimefinch-test.caddy
management_host=test-management.uptimefinch.com
workforce_host=test-admin.uptimefinch.com
reader_host=test-status.uptimefinch.com
release=$app_root/releases/$revision
manager=uptimefinch-test-management
workforce=uptimefinch-test-workforce
units=("$manager.service" "$workforce.service")
paths=("$env_root" "$data_dir" "$workforce_dir" "$caddy_file" "$tmpfile" "$app_root/current"
       "/etc/systemd/system/$manager.service" "/etc/systemd/system/$workforce.service")
enrollment=platform
if [[ -L "$app_root/current" ]]; then
  enrollment=verify-platform
  for directory in "$data_dir" "$workforce_dir"; do
    registry=$directory/registry.sqlite
    [[ -d "$directory" && ! -L "$directory" && -f "$registry" && ! -L "$registry" && -s "$registry" ]] || {
      echo 'Missing private registry. Restore the existing test installation before upgrading.' >&2
      exit 1
    }
  done
  previous=$(readlink -f "$app_root/current")
  [[ "$previous" == "$app_root"/releases/* && -d "$previous" && -s "$env_root/management.env" && -s "$env_root/workforce.env" ]]
else
  [[ ! -e "$app_root/current" && ! -e "$data_dir" && ! -e "$workforce_dir" ]]
  [[ -z $(ss -H -ltn '( sport = :18790 or sport = :18791 )') ]]
fi

for group in uptimefinch-placement "$manager" "$workforce"; do
  getent group "$group" >/dev/null || groupadd --system "$group"
done
for account in "$manager" "$workforce"; do
  id "$account" >/dev/null 2>&1 || useradd --system --no-create-home --shell /usr/sbin/nologin --gid "$account" "$account"
done
install -d -m 0755 "$app_root" "$app_root/releases"
if [[ -e "$release" ]]; then
  for file in ./*.mjs ./*.json ./*.sh ./*.service ./*.caddy SHA256SUMS revision; do cmp -- "$file" "$release/$file"; done
else
  stage=$(mktemp -d "$app_root/releases/.stage-XXXXXXXX")
  install -m 0644 ./*.mjs ./*.json ./*.sh ./*.service ./*.caddy SHA256SUMS revision "$stage/"
  chmod 0755 "$stage"
  mv -T "$stage" "$release"
fi

# Keep an offline root-only recovery point until the operator accepts the release.
backup=$(mktemp -d /var/lib/uptimefinch-before-XXXXXXXX)
active=()
enabled=()
for unit in "${units[@]}"; do
  if systemctl is-active --quiet "$unit"; then active+=("$unit"); fi
  if systemctl is-enabled --quiet "$unit"; then enabled+=("$unit"); fi
done
printf '%s\n' "${active[@]}" > "$backup/active"
printf '%s\n' "${enabled[@]}" > "$backup/enabled"
check_service() {
  local port=$1 host=$2 marker=$3 response
  for _ in {1..15}; do
    if response=$(curl -qsSf --max-time 3 -H "Host: $host" "http://127.0.0.1:$port/staff/login"); then
      if [[ "$response" == *"$marker"* ]]; then return 0; fi
    fi
    sleep 1
  done
  printf 'Portal check failed for %s\n' "$host" >&2
  return 1
}
saved=0
start_attempted=0
rollback() {
  local status=$? file
  trap - EXIT
  set +e
  if (( saved )); then
    if (( start_attempted )); then
      systemctl stop "${units[@]}" || { echo "Rollback paused. Stop writers before restoring $backup." >&2; exit 1; }
      systemctl disable "${units[@]}"
    fi
    for file in "${paths[@]}"; do
      if [[ -e "$file" || -L "$file" ]]; then
        mkdir -p "$backup/failed$(dirname "$file")"
        mv -T "$file" "$backup/failed$file" || exit 1
      fi
      if [[ -e "$backup$file" || -L "$backup$file" ]]; then cp -a "$backup$file" "$file" || exit 1; fi
    done
    systemctl daemon-reload
    if (( ${#enabled[@]} )); then systemctl enable "${enabled[@]}"; fi
  fi
  if (( ${#active[@]} )); then
    systemctl start "${active[@]}" || exit 1
    for unit in "${active[@]}"; do
      if [[ "$unit" == "$manager.service" ]]; then check_service 18790 "$management_host" 'Staff sign-in' || exit 1
      else check_service 18791 "$workforce_host" 'Workforce sign-in' || exit 1; fi
    done
  fi
  if (( saved )); then
    caddy validate --config /etc/caddy/Caddyfile || { echo 'Caddy rollback validation failed. Maintenance remains active.' >&2; exit 2; }
    systemctl reload caddy || { echo 'Caddy rollback reload failed. Maintenance remains active.' >&2; exit 2; }
  fi
  rm -f "$maintenance"
  printf 'Activation failed. Check services and recovery point %s\n' "$backup" >&2
  exit "$status"
}
maintenance=/run/uptimefinch-commercial-maintenance
touch "$maintenance"
trap rollback EXIT
if (( ${#active[@]} )); then systemctl stop "${active[@]}"; fi
for file in "${paths[@]}"; do
  if [[ -e "$file" || -L "$file" ]]; then
    mkdir -p "$backup$(dirname "$file")"
    cp -aT "$file" "$backup$file"
  fi
done
saved=1
install -d -m 0700 "$env_root"
printf 'd %s 2710 %s uptimefinch-placement -\n' "$socket_dir" "$manager" > "$tmpfile"
systemd-tmpfiles --create "$tmpfile"
prepare_store() {
  local directory=$1 account=$2
  install -d -o "$account" -g "$account" -m 0700 "$directory"
  chown -R "$account:$account" "$directory"
  find "$directory" -type d -exec chmod 00700 {} +
  find "$directory" -type f -exec chmod 0600 {} +
}
prepare_store "$data_dir" "$manager"
prepare_store "$workforce_dir" "$workforce"
if runuser -u "$workforce" -- test -x "$data_dir" || runuser -u "$manager" -- test -x "$workforce_dir"; then
  echo 'Unexpected access to another service store' >&2
  exit 1
fi

# Reconstruct known settings. Never source the previous release or silently replace live key material.
secret_for() {
  local file=$1 name=$2 key
  if [[ -f "$file" ]]; then
    key=$(sed -n "s/^$name=//p" "$file")
  else
    key=$(openssl rand -hex 32)
  fi
  [[ "$key" =~ ^[0-9a-f]{64}$ ]] || return 1
  printf '%s' "$key"
}
customer_key=$(secret_for "$env_root/management.env" UPTIMEFINCH_SECRET)
platform_key=$(secret_for "$env_root/workforce.env" UPTIMEFINCH_PLATFORM_SECRET)
[[ "$customer_key" != "$platform_key" ]]
write_environment() {
  local file=$1 temp
  shift
  temp=$(mktemp "$env_root/env-XXXXXXXX")
  printf '%s\n' "UPTIMEFINCH_PLATFORM_ORIGIN=https://$workforce_host" \
    "UPTIMEFINCH_PLACEMENT_SOCKET=$socket_dir/place.sock" "UPTIMEFINCH_MAINTENANCE_FILE=$maintenance" "$@" > "$temp"
  mv -T "$temp" "$file"
}
write_environment "$env_root/management.env" "UPTIMEFINCH_DATA_DIR=$data_dir" 'UPTIMEFINCH_PORT=18790' \
  "UPTIMEFINCH_STAFF_ORIGIN=https://$management_host" "UPTIMEFINCH_SECRET=$customer_key" UPTIMEFINCH_TRUSTED_PROXY=1
write_environment "$env_root/workforce.env" UPTIMEFINCH_PLATFORM_PROXY_PORT=18791 \
  "UPTIMEFINCH_PLATFORM_DATA_DIR=$workforce_dir" "UPTIMEFINCH_PLATFORM_SECRET=$platform_key"
unset customer_key platform_key

run_enrollment() (
  local account=$1 environment=$2
  shift 2
  set -a
  # shellcheck source=/dev/null
  source "$environment"
  set +a
  exec runuser -u "$account" -g "$account" -- "$node" --disable-warning=ExperimentalWarning "$release/enrollment.mjs" "$@"
)
unset UPTIMEFINCH_SECRET UPTIMEFINCH_DATA_DIR UPTIMEFINCH_PLATFORM_SECRET
run_enrollment "$manager" "$env_root/management.env" capacity test-a test-b test-c test-d test-e test-f
run_enrollment "$workforce" "$env_root/workforce.env" "$enrollment"
for unit in "${units[@]}"; do install -m 0644 "./$unit" "/etc/systemd/system/$unit"; done
systemd-analyze verify "${units[@]/#//etc/systemd/system/}"
ln -s "$release" "$app_root/.next-$$"
mv -Tf "$app_root/.next-$$" "$app_root/current"
systemctl daemon-reload
start_attempted=1
systemctl start "${units[@]}"
check_service 18790 "$management_host" 'Staff sign-in'
check_service 18791 "$workforce_host" 'Workforce sign-in'
runuser -u "$workforce" -g "$workforce" -G uptimefinch-placement -- test -w "$socket_dir/place.sock"
install -m 0644 ./uptimefinch-test.caddy "$caddy_file"
caddy validate --config /etc/caddy/Caddyfile
systemctl reload caddy
for host in "$reader_host" "$management_host" "$workforce_host"; do
  for _ in {1..30}; do
    result=$(curl -q -s --max-time 3 --resolve "$host:443:127.0.0.1" -o /dev/null -w '%{http_code}' "https://$host/" || :)
    if [[ "$result" == 401 ]]; then break; fi
    sleep 2
  done
  [[ "$result" == 401 ]]
done
systemctl enable "${units[@]}"
trap - EXIT
rm -f "$maintenance"
printf 'Activated private commercial test revision %s. Recovery point %s\n' "$revision" "$backup"
