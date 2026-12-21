#!/bin/bash
# Run once as the host operator from a verified checkout, with a verified Node binary and public deploy key.
set -euo pipefail
[[ $EUID == 0 && $# == 2 ]]
[[ $("$1" --version) == v22.23.1 ]]
[[ $(wc -l < "$2") == 1 ]]
grep -Eq '^ssh-ed25519 [A-Za-z0-9+/=]+( [^[:cntrl:]]+)?$' "$2"
ssh-keygen -lf "$2" >/dev/null
for tool in caddy restic curl python3 sudo visudo; do command -v "$tool" >/dev/null; done
here=$(cd "$(dirname "$0")" && pwd)
lib=/usr/local/lib/uptimefinch
etc=/etc/uptimefinch
for group in uf-public uf-proxy uf-gateway; do
  getent group "$group" >/dev/null || groupadd --system "$group"
done
for account in uf-reader uf-writer; do
  id "$account" >/dev/null 2>&1 || useradd --system -M -g uf-proxy -s /usr/sbin/nologin "$account"
done
usermod -aG uf-proxy,uf-gateway caddy
if ! id uf-deploy >/dev/null 2>&1; then
  useradd --system -M -d /var/lib/uf-deploy -s /bin/bash uf-deploy
fi
install -d -m 0755 /var/lib/uf-deploy /var/lib/uf-deploy/.ssh "$lib" "$etc" "$etc/sites" "$etc/control" /opt/uptimefinch /opt/uptimefinch/releases
install -d -m 0700 /var/backups/uptimefinch
install -d -m 2750 -o uf-writer -g uf-public /var/lib/uf-public
install -m 0755 "$1" /opt/uptimefinch/node
for file in admit.py archive.py snapshot.py recover.py gate.sh backup.sh metrics.sh; do install -m 0755 "$here/$file" "$lib/$file"; done
install -m 0755 "$here/activate.sh" /usr/local/sbin/uf-activate
install -m 0644 "$here/uptimefinch.caddy" "$etc/uptimefinch.caddy"
install -m 0644 "$here"/*.service "$here"/*.timer /etc/systemd/system/
if [[ ! -f $etc/hosts.json ]]; then
  (umask 077; printf '[]\n' > "$etc/hosts.json")
fi
python3 -I "$lib/admit.py" < "$etc/hosts.json" > "$etc/sites/approved.caddy.next"
mv "$etc/sites/approved.caddy.next" "$etc/sites/approved.caddy"
if [[ ! -L /opt/uptimefinch/current ]]; then touch "$etc/control/hold"; fi
printf 'uf-deploy ALL=(root) NOPASSWD: /usr/local/sbin/uf-activate ""\n' > "$lib/sudoers"
visudo -c -f "$lib/sudoers"
install -m 0440 "$lib/sudoers" /etc/sudoers.d/uf-deploy
printf 'restrict,command="%s/gate.sh" %s\n' "$lib" "$(cat "$2")" > /var/lib/uf-deploy/.ssh/authorized_keys
chmod 0644 /var/lib/uf-deploy/.ssh/authorized_keys "$etc/sites/approved.caddy"
systemctl daemon-reload
systemctl enable uf-writer uf-reader
echo 'Complete private configuration, Caddy import and backup enrollment before activation.'
