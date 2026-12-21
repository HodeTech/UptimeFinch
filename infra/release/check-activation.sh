#!/bin/bash
# Offline disposable container with only read-only input mounts. Exercise activation and rollback with simulated units.
set -euo pipefail
[[ -e /.dockerenv && -r /fixture/activate.sh && -r /package.tar && -w /opt ]]
mkdir -p /opt/uptimefinch/releases /etc/uptimefinch/{control,sites} /tmp/bin
printf '[]\n' >/etc/uptimefinch/hosts.json
printf '{}\n' >/etc/uptimefinch/production.json
chmod 0600 /etc/uptimefinch/*.json
touch /etc/uptimefinch/sites/approved.caddy
touch /etc/uptimefinch/control/{initialize,hold}
cat >/tmp/bin/systemctl <<'SH'
#!/bin/bash
echo "$*" >>/tmp/services
SH
cat >/tmp/bin/curl <<'SH'
#!/bin/bash
if [[ $* == *ready* ]]; then cat /opt/uptimefinch/current/REVISION; fi
if [[ $* == *https://* ]]; then
  if [[ -e /tmp/fail ]]; then exit 22; fi
  echo 200
fi
SH
ln -s /bin/true /tmp/bin/caddy
chmod 755 /tmp/bin/{curl,systemctl}
sed -e 's|^export PATH=|export PATH=/tmp/bin:|' -e 's|^root=/usr/local/lib/uptimefinch|root=/fixture|' /fixture/activate.sh >/tmp/activate
sha=$(tar -xOf /package.tar REVISION)
digest=$(sha256sum /package.tar|cut -d' ' -f1)
send() {
  { printf 'publish %s %s\n' "$sha" "$digest"; cat /package.tar; } | bash /tmp/activate
}
send
[[ -f /etc/uptimefinch/control/hold && -f /etc/uptimefinch/control/enrolled ]]
if send; then echo 'Missing database accepted' >&2; exit 1; fi
mkdir /var/lib/uf-writer /var/backups/uptimefinch
touch /var/lib/uf-writer/platform.sqlite
if python3 -I /fixture/snapshot.py /tmp/invalid 2>/dev/null; then exit 1; fi
python3 - <<'PYTHON'
import sqlite3
with sqlite3.connect('/var/lib/uf-writer/platform.sqlite') as db:
    db.execute('CREATE TABLE schema_migrations(version INTEGER,name TEXT)')
    db.execute("INSERT INTO schema_migrations VALUES(1,'finch-release')")
    db.execute('CREATE TABLE authority(id INTEGER,stamp TEXT)')
    db.execute("INSERT INTO authority VALUES (1,?)",('a'*64,))
    for table in ['principals','contacts','sessions','events','letters','pages','platforms','grants']:
        db.execute("CREATE TABLE "+table+"(id INTEGER)")
PYTHON
prior=/opt/uptimefinch/releases/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa
mkdir "$prior"
cp /opt/uptimefinch/current/SCHEMA "$prior/"
ln -sfn "$prior" /opt/uptimefinch/current
rm /etc/uptimefinch/control/hold
touch /tmp/fail
if send; then echo 'Incorrect approval after failure' >&2; exit 1; fi
[[ $(readlink /opt/uptimefinch/current) == "$prior" && -f /etc/uptimefinch/control/hold ]]
[[ ! -e /etc/uptimefinch/control/deploying ]]
grep -q 'reset-failed uf-reader' /tmp/services
rm /tmp/fail
sleep 1
send
[[ $(readlink /opt/uptimefinch/current) == "/opt/uptimefinch/releases/$sha" ]]
[[ -f /etc/uptimefinch/control/deploying ]]
printf 'confirm %s %s\n' "$sha" "$digest" | bash /tmp/activate
[[ ! -e /etc/uptimefinch/control/deploying && -f /etc/uptimefinch/control/hold ]]
echo 'First boot, missing state refusal, rollback and paused retry passed.'
