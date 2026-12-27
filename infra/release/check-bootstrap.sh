#!/bin/bash
# Offline disposable image only. Simulate the external tools and service manager.
set -euo pipefail
[[ $EUID == 0 && -e /.dockerenv && -r /fixture/bootstrap.sh && ! -e /etc/uptimefinch ]]
[[ $(findmnt -n -o FSTYPE --mountpoint /var/lib) == tmpfs ]]
mkdir -p /tmp/bin /etc/sudoers.d /etc/systemd/system
useradd --system -M caddy
for tool in restic sudo visudo systemctl setfacl; do ln -s /bin/true "/tmp/bin/$tool"; done
printf '%s\n' '#!/bin/bash' 'echo "{\"admin\":{\"disabled\":true}}"' >/tmp/bin/caddy
chmod +x /tmp/bin/caddy
export PATH=/tmp/bin:$PATH
ssh-keygen -qt ed25519 -N '' -f /tmp/key
ownership() {
  local path=$1
  stat -c '%U:%G:%a' "$path"
}
install_host() { bash /fixture/bootstrap.sh /usr/local/bin/node /tmp/key.pub; }
install_host
[[ $(ownership /var/lib/uf-metrics) == uf-metrics:uf-metrics:755 ]]
[[ $(ownership /var/lib/uf-backup-status) == uf-backup:uf-metrics:710 ]]
[[ $(ownership /var/lib/uf-journal) == uf-writer:uf-gateway:700 ]]
[[ -e /etc/uptimefinch/control/hold && -x /usr/local/sbin/uf-activate ]]
[[ $(stat -c '%U:%a' /var/lib/uf-deploy/.ssh/authorized_keys) == root:644 ]]
# Upgrading while the old Node inode is open must preserve the old process.
old=$(stat -c %i /opt/uptimefinch/node)
/opt/uptimefinch/node -e 'setInterval(()=>{},10000)' &
child=$!
install_host
[[ $(ownership /var/lib/uf-metrics) == uf-metrics:uf-metrics:755 ]]
[[ $(ownership /var/lib/uf-backup-status) == uf-backup:uf-metrics:710 ]]
[[ $(stat -c %i /opt/uptimefinch/node) != "$old" ]]
kill "$child"
usermod -aG uf-public uf-deploy
if install_host; then exit 1; fi
echo 'Installer, independent custody paths, atomic upgrade and account collision checks passed.'
