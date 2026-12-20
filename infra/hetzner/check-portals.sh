#!/usr/bin/env bash
# Run only inside an isolated, offline, disposable Debian Node container.
# Real installer, users, permissions, SQLite, Unix socket and portal processes.
# The service manager and the external TLS challenge are simulated.
set -euo pipefail
[[ -f /.dockerenv && $(hostname -s) == catalog-prod-01 && ! -e /etc/uptimefinch-helsinki ]]
cp -r /package /stage
cd /stage
install -d /etc/caddy/{private,relavium-sites} /etc/systemd/system /etc/tmpfiles.d /mock /opt/relavium-previews/node-v22.23.1/bin
install -m 0755 "${TEST_NODE_BIN:-/usr/local/bin/node}" /opt/relavium-previews/node-v22.23.1/bin/node
useradd --system caddy
for file in uptimefinch-test uptimefinch-management-test uptimefinch-admin-test; do
  touch "/etc/caddy/private/$file.users"
done
export PATH=/mock:$PATH
for tool in ss systemd-analyze; do ln -s /bin/true "/mock/$tool"; done
cat > /mock/caddy <<'MOCK'
#!/bin/bash
if [[ -f /reject ]]; then unlink /reject; exit 1; fi
MOCK
cat > /mock/systemd-tmpfiles <<'MOCK'
#!/bin/bash
read -r _ dir mode account group _ < "$2"
install -d -o "$account" -g "$group" -m "$mode" "$dir"
MOCK
cat > /mock/curl <<'MOCK'
#!/bin/bash
if [[ "$*" == *https://* ]]; then printf 401; else exec /usr/bin/curl "$@"; fi
MOCK
cat > /mock/systemctl <<'MOCK'
#!/bin/bash
set -eu
op=$1
shift
case "$op" in
  is-active|is-enabled) [[ "$2" == caddy || "$2" == uptimefinch-preview.service || -f "/run/$2.pid" ]];;
  start)
    for unit in "$@"; do
      name=${unit%.service}
      role=${name##*-}
      if [[ "$role" == management ]]; then rm -f /run/uptimefinch-placement/place.sock; fi
      (
        set -a
        source "/etc/uptimefinch-helsinki/$role.env"
        set +a
        cd /opt/relavium-previews/uptimefinch-commercial/current
        exec runuser -u "$name" -g "$name" -G uptimefinch-placement -- /opt/relavium-previews/node-v22.23.1/bin/node "$role.mjs"
      ) </dev/null >/dev/null 9>&- &
      echo "$!" > "/run/$unit.pid"
    done;;
  stop)
    for unit in "$@"; do
      if [[ -f "/run/$unit.pid" ]]; then
        kill "$(<"/run/$unit.pid")" || true
        unlink "/run/$unit.pid"
      fi
    done
    sleep 1;;
esac
MOCK
chmod +x /mock/{curl,caddy,systemctl,systemd-tmpfiles}
bash install-commercial-test.sh
root=/etc/uptimefinch-helsinki
current=/opt/relavium-previews/uptimefinch-commercial/current
customer=/var/lib/uptimefinch-helsinki
workforce=/var/lib/uptimefinch-helsinki-workforce
[[ $(stat -c %a "$customer/registry.sqlite") == 600 ]]
if grep -Eq '^UPTIMEFINCH_(SECRET|DATA_DIR)=' "$root/workforce.env"; then exit 1; fi
if runuser -u uptimefinch-test-workforce -- test -r "$customer/registry.sqlite"; then exit 1; fi
if runuser -u uptimefinch-test-management -- test -r "$workforce/registry.sqlite"; then exit 1; fi
check_placement() {
  runuser -u uptimefinch-test-workforce -G uptimefinch-placement -- node - "$current/relavium.json" <<'NODE'
const manifest = require('node:fs').readFileSync(process.argv[2], 'utf8');
const request = require('node:http').request({socketPath:'/run/uptimefinch-placement/place.sock', path:'/placement', method:'POST'}, res => {
  let text = '';
  res.on('data', data => text += data);
  res.on('end', () => require('node:assert/strict').deepEqual(JSON.parse(text), {slotId:'test-a'}));
});
request.end(JSON.stringify({operation:'place',reference:'linux-fixture',manifest}));
NODE
}
check_placement
[[ $(stat -c %a "$customer/environments/relavium-review.sqlite") == 600 ]]
next_candidate() {
  printf '%040d\n' "$1" >revision
  sha256sum ./*.mjs ./*.service ./*.caddy ./*.json ./*.sh revision >SHA256SUMS
}
before=$(sha256sum "$root"/*.env)
sed -i 's/test-management.uptimefinch.com/test-management.uptimefinch.relavium.ai/' "$root/management.env"
next_candidate 1
mv "$workforce/registry.sqlite" /missing-registry
if bash install-commercial-test.sh; then exit 1; fi
[[ ! -e "$workforce/registry.sqlite" ]]
mv /missing-registry "$workforce/registry.sqlite"
bash install-commercial-test.sh
[[ $(sha256sum "$root"/*.env) == "$before" ]]
check_placement
link=$(readlink "$current")
next_candidate 2
touch /reject
if bash install-commercial-test.sh; then exit 1; fi
[[ $(readlink "$current") == "$link" && $(sha256sum "$root"/*.env) == "$before" ]]
check_placement
echo 'Verified isolated portal installation, placement, upgrade and rollback.'
