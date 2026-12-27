#!/bin/bash
# Run once as the host operator from a verified checkout, with a verified Node binary and public deploy key.
set -euo pipefail
[[ $EUID == 0 && $# == 2 ]]
[[ $("$1" --version) == v22.23.1 ]]
here=$(cd "$(dirname "$0")" && pwd)
for tool in caddy restic curl python3 sudo visudo ssh-keygen setfacl openssl; do command -v "$tool" >/dev/null; done
[[ -f "$2" && ! -L "$2" ]]
deploy_key=$(python3 -I "$here/deploy-key.py" < "$2")
ssh-keygen -lf - <<< "$deploy_key" >/dev/null
caddy adapt --config /etc/caddy/Caddyfile --validate | python3 -I "$here/check-admin.py"
home=/var/lib/uf-deploy
if id uf-deploy >/dev/null 2>&1; then
  [[ $(id -u uf-deploy) != 0 && $(id -Gn uf-deploy) == uf-deploy ]]
  [[ $(getent passwd uf-deploy | cut -d: -f6-) == "$home:/bin/bash" ]]
fi
for path in "$home" "$home/.ssh"; do
  [[ ! -L $path && ( ! -e $path || ( -d $path && $(stat -c '%u:%a' "$path") == 0:755 ) ) ]]
done
lib=/usr/local/lib/uptimefinch
etc=/etc/uptimefinch
for group in uf-public uf-proxy uf-gateway uf-backup; do
  getent group "$group" >/dev/null || groupadd --system "$group"
done
for account in uf-reader uf-writer; do
  id "$account" >/dev/null 2>&1 || useradd --system -M -g uf-proxy -s /usr/sbin/nologin "$account"
done
id uf-backup >/dev/null 2>&1 || useradd --system -M -g uf-backup -s /usr/sbin/nologin uf-backup
id uf-recovery >/dev/null 2>&1 || useradd --system -U -M -s /usr/sbin/nologin uf-recovery
id uf-metrics >/dev/null 2>&1 || useradd --system -U -M -s /usr/sbin/nologin uf-metrics
[[ $(id -u uf-metrics) != 0 && $(id -g uf-metrics) != 0 && $(id -Gn uf-metrics) == uf-metrics ]]
[[ $(getent passwd uf-metrics | cut -d: -f7) == /usr/sbin/nologin ]]
[[ ! -L /var/lib/uf-metrics && ! -L /var/lib/uf-backup-status ]]
install -d -m 0755 -o uf-metrics -g uf-metrics /var/lib/uf-metrics
install -d -m 0710 -o uf-backup -g uf-metrics /var/lib/uf-backup-status
usermod -aG uf-proxy,uf-gateway caddy
if ! id uf-deploy >/dev/null 2>&1; then
  useradd --system -M -U -d /var/lib/uf-deploy -s /bin/bash uf-deploy
fi
install -d -o root -g root -m 0755 "$home" "$home/.ssh"
install -d -m 0755 "$lib" "$etc" "$etc/sites" "$etc/control" /opt/uptimefinch /opt/uptimefinch/releases
install -d -m 0700 /var/backups/uptimefinch
[[ ! -L /var/lib/uf-journal && ! -L /var/lib/uf-customer-ledger ]]
install -d -m 0700 -o uf-writer -g uf-gateway /var/lib/uf-customer-ledger
install -d -m 0700 -o uf-writer -g uf-gateway /var/lib/uf-journal
install -d -m 2750 -o uf-writer -g uf-public /var/lib/uf-public
node_next=$(mktemp /opt/uptimefinch/.node.XXXXXXXX)
trap 'rm -f "$node_next"' EXIT
install -m 0755 "$1" "$node_next"
mv -Tf "$node_next" /opt/uptimefinch/node
trap - EXIT
for file in admit.py archive.py provision.py check-admin.py snapshot.py recover.py host.py checkpoint.sh gate.sh backup.sh metrics.sh; do install -m 0755 "$here/$file" "$lib/$file"; done
install -m 0755 "$here/activate.sh" /usr/local/sbin/uf-activate
install -m 0644 "$here/uptimefinch.caddy" "$etc/uptimefinch.caddy"
install -m 0644 "$here"/*.service "$here"/*.timer "$here"/*.slice /etc/systemd/system/
if [[ ! -f $etc/hosts.json ]]; then
  (umask 077; printf '[]\n' > "$etc/hosts.json")
fi
python3 -I "$lib/admit.py" < "$etc/hosts.json" > "$etc/sites/approved.caddy.next"
mv "$etc/sites/approved.caddy.next" "$etc/sites/approved.caddy"
if [[ ! -L /opt/uptimefinch/current ]]; then touch "$etc/control/hold"; fi
printf 'uf-deploy ALL=(root) NOPASSWD: /usr/local/sbin/uf-activate ""\n' > "$lib/sudoers"
chmod 0644 "$lib/sudoers"
visudo -c -f "$lib/sudoers"
install -m 0440 "$lib/sudoers" /etc/sudoers.d/uf-deploy
keyfile=$(mktemp "$home/.ssh/.key.XXXXXXXX")
trap 'rm -f "$keyfile"' EXIT
printf 'restrict,command="%s/gate.sh" %s\n' "$lib" "$deploy_key" > "$keyfile"
chown root:root "$keyfile"
chmod 0644 "$keyfile" "$etc/sites/approved.caddy"
mv -Tf "$keyfile" "$home/.ssh/authorized_keys"
systemctl daemon-reload
systemctl enable uf-writer uf-reader uf-withdrawal
echo 'Complete private configuration, Caddy import and backup enrollment before activation.'
