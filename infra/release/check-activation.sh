#!/bin/bash
# Offline disposable container with only read-only input mounts. Exercise activation and rollback with simulated units.
set -euo pipefail
[[ -e /.dockerenv && -r /fixture/activate.sh && -r /package.tar && -w /opt ]]
mkdir -p /opt/uptimefinch/releases /etc/uptimefinch/{control,sites} /tmp/bin
printf '[]\n' >/etc/uptimefinch/hosts.json
python3 -I - <<'ENROLL'
import json
import runpy
import secrets
from pathlib import Path
from unittest.mock import patch

staff = Path("/etc/uptimefinch/staff.json")
target = staff.with_name("production.json")
staff.write_text(json.dumps([{
    "email": "operator@example.test", "name": "Operator",
    "roles": ["review", "support", "integrations", "sales", "operations"]
}]))
staff.chmod(0o644)
with patch("sys.stdin.isatty", return_value=True), patch("getpass.getpass", return_value="re_" + secrets.token_urlsafe(32)):
    try:
        runpy.run_path("/fixture/provision.py")
    except ValueError:
        assert not target.exists()
    else:
        raise AssertionError("Shared staff input accepted")
    staff.chmod(0o600)
    original = staff.read_text()
    duplicate = json.loads(original)
    duplicate[0]["roles"].append("review")
    staff.write_text(json.dumps(duplicate))
    try:
        runpy.run_path("/fixture/provision.py")
    except ValueError:
        assert not target.exists()
    else:
        raise AssertionError("Duplicate role accepted")
    staff.write_text(original)
    runpy.run_path("/fixture/provision.py")
    assert target.stat().st_mode & 0o777 == 0o600
    assert len(json.loads(target.read_text())["staff"][0]["factor"]) == 32
staff.unlink()
ENROLL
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
mkdir -m 0700 /tmp/invalid
if (cd /tmp/invalid && python3 -I /fixture/snapshot.py) 2>/dev/null; then exit 1; fi
[[ ! -e /tmp/invalid/platform.sqlite && ! -e /tmp/invalid/.partial.sqlite ]]
cp /recovery/database /var/lib/uf-writer/platform.sqlite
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
copies=(/var/backups/uptimefinch/pre-*/platform.sqlite)
[[ ${#copies[@]} == 1 && $(stat -c '%u:%a' "${copies[0]}") == 0:600 ]]
rm /tmp/fail
sleep 1
send
[[ $(readlink /opt/uptimefinch/current) == "/opt/uptimefinch/releases/$sha" ]]
[[ -f /etc/uptimefinch/control/deploying ]]
printf 'confirm %s %s\n' "$sha" "$digest" | bash /tmp/activate
[[ ! -e /etc/uptimefinch/control/deploying && -f /etc/uptimefinch/control/hold ]]
echo 'First boot, missing state refusal, rollback and paused retry passed.'
