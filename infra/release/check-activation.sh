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
    "identity": "operator", "certificate": "a"*64,
    "email": "operator@example.test", "name": "Operator",
    "roles": ["admin", "review", "support", "integrations", "sales", "operations", "terms", "custody"],
    "monitorDomains": ["example.org"], "supportDomains": ["example.org"], "reviewDomains": ["example.org"]
}, {"identity": "peer", "certificate": "b"*64, "email": "reviewer@example.test", "name": "Reviewer", "roles": ["review"]}]))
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
    for invalid in [json.loads(original)[:1], json.loads(original)]:
        if len(invalid) == 2:
            invalid[1]["email"] = "operator+alias@example.test"
        staff.write_text(json.dumps(invalid))
        try:
            runpy.run_path("/fixture/provision.py")
        except ValueError:
            assert not target.exists()
        else:
            raise AssertionError("Single reviewer accepted")
    staff.write_text(original)
    with patch("sys.argv", ["/fixture/provision.py", "--shared"]), patch("getpass.getpass", side_effect=AssertionError):
        runpy.run_path("/fixture/provision.py")
        config = json.loads(target.read_text())
        assert config["profile"] == "shared-cx33" and config["operations"] and "mailKey" not in config
        target.rename(target.with_name("shared.json"))
    runpy.run_path("/fixture/provision.py")
    assert target.stat().st_mode & 0o777 == 0o600
    assert len(json.loads(target.read_text())["staff"][0]["factor"]) == 32
staff.unlink()
ENROLL
chmod 0600 /etc/uptimefinch/*.json
touch /etc/uptimefinch/sites/approved.caddy
control=/etc/uptimefinch/control
touch "$control/initialize"
ssh-keygen -qt ed25519 -N '' -f /tmp/synthetic
key=$(python3 -I /fixture/deploy-key.py < /tmp/synthetic.pub)
ssh-keygen -lf - <<< "$key" >/dev/null
printf '%s' "$key" >/tmp/one
[[ $(python3 -I /fixture/deploy-key.py < /tmp/one) == "$key" ]]
for extra in "$key" $'\r' $'\n'; do
  printf '%s\n%s' "$key" "$extra" >/tmp/bad
  if python3 -I /fixture/deploy-key.py < /tmp/bad 2>/dev/null; then exit 1; fi
done
# A previously user-owned authorized_keys inode must be replaced even when hard linked.
home=/var/lib/uf-deploy
lib=/usr/local/lib/uptimefinch
etc=/etc/uptimefinch
mkdir -p "$home/.ssh"
touch "$home/.ssh/authorized_keys"
chown 1204:1204 "$home/.ssh/authorized_keys"
ln "$home/.ssh/authorized_keys" /var/lib/old-key
sed -n '/^keyfile=/,/^mv -Tf /p' /fixture/bootstrap.sh >/tmp/install-key
home=$home lib=$lib etc=$etc deploy_key=$key bash -eu /tmp/install-key
[[ $(stat -c '%u:%g:%a' "$home/.ssh/authorized_keys") == 0:0:644 && ! -s /var/lib/old-key ]]
[[ $(cat "$home/.ssh/authorized_keys") == "restrict,command=\"$lib/gate.sh\" $key" ]]
cat >/tmp/bin/systemctl <<'SH'
#!/bin/bash
echo "$*" >>/tmp/services
SH
cat >/tmp/bin/curl <<'SH'
#!/bin/bash
if [[ $* == *ready* ]]; then
  echo "$*" >>/tmp/probes
  cat /opt/uptimefinch/current/REVISION
fi
if [[ $* == *https://* ]]; then
  if [[ -e /tmp/fail ]]; then exit 22; fi
  if [[ $* == *admin.uptimefinch.com* ]]; then
    echo 'alert certificate required' >&2
    exit 56
  fi
  echo 200
fi
SH
cat >/tmp/bin/caddy <<'SH'
#!/bin/bash
echo '{"admin":{"disabled":true}}'
SH
chmod 755 /tmp/bin/{curl,systemctl,caddy}
sed -e 's|^export PATH=|export PATH=/tmp/bin:|' -e 's|^root=/usr/local/lib/uptimefinch|root=/fixture|' \
  -e 's|uf-writer:uf-gateway:700|1201:1301:700|; s|%U:%G:%a|%u:%g:%a|' /fixture/activate.sh >/tmp/activate
sha=$(tar -xOf /package.tar REVISION)
digest=$(sha256sum /package.tar|cut -d' ' -f1)
send() {
  { printf 'publish %s %s\n' "$sha" "$digest"; cat /package.tar; } | bash /tmp/activate
}
confirm() {
  printf 'confirm %s %s\n' "$sha" "$digest" | bash /tmp/activate
}
reject_directory() {
  if send 2>/tmp/reason; then echo 'Accepted unsafe journal path' >&2; exit 1; fi
  grep -q 'Missing or unsafe withdrawal journal directory' /tmp/reason
  [[ ! -e /tmp/services && ! -e $control/deploying ]]
}
reject_directory
mkdir -m 0700 /var/lib/uf-journal
reject_directory
chown 1201:1301 /var/lib/uf-journal
chmod 0750 /var/lib/uf-journal
reject_directory
chmod 0700 /var/lib/uf-journal
if [[ ${1:-} == shared ]]; then
  # Mixed profiles must fail before pinning a package at this revision.
  if send; then exit 1; fi
  [[ ! -e /opt/uptimefinch/releases/$sha && ! -e /tmp/services ]]
  mv /etc/uptimefinch/{shared,production}.json
  install -d -m 0700 -o 1201 -g 1301 /var/lib/uf-customer-ledger
  if send; then exit 1; fi
  touch "$control/initialize-customer-ledger"
  mkdir /var/lib/uf-public
  touch /var/lib/uf-public/unrelated
  if send; then exit 1; fi
  [[ ! -e /tmp/services && -f /var/lib/uf-public/unrelated ]]
  rm /var/lib/uf-public/unrelated
  install -d -m 0700 -o 1201 -g 1301 /var/lib/uf-writer
  touch /tmp/fail
  if send; then exit 1; fi
  [[ -f $control/hold && -e /tmp/services && ! -L /opt/uptimefinch/current ]]
  rm -f /tmp/fail
  mkdir /var/backups/uptimefinch
  install -o 1201 -g 1301 -m 0600 /recovery/platform.sqlite /var/lib/uf-writer/
  if send; then exit 1; fi
  printf '%s %s\n' "$sha" "$digest" > /tmp/retry
  chmod 600 /tmp/retry
  ln -s /tmp/retry "$control/reconciled-init"
  install -o 1201 -g 1301 -m 0600 /recovery/restricted.sqlite /var/lib/uf-writer/
  install -o 1201 -g 1301 -m 0600 /recovery/continuity.sqlite /var/lib/uf-customer-ledger/
  # Use the real anchored snapshot path under the writer UID. Neither
  # companion may be omitted, even on an otherwise empty shared installation.
  install -d -m 0700 -o 1201 -g 1301 /tmp/anchored /tmp/incomplete
  (cd /tmp/anchored && setpriv --reuid=1201 --regid=1301 --clear-groups python3 -I /fixture/snapshot.py)
  for db in platform continuity restricted; do [[ -s /tmp/anchored/$db.sqlite ]]; done
  mv /var/lib/uf-writer/restricted.sqlite /tmp/isolated
  if (cd /tmp/incomplete && setpriv --reuid=1201 --regid=1301 --clear-groups python3 -I /fixture/snapshot.py) 2>/dev/null; then exit 1; fi
  [[ ! -e /tmp/incomplete/platform.sqlite ]]
  mv /tmp/isolated /var/lib/uf-writer/restricted.sqlite
  echo state >/var/lib/uf-journal/revocations.sqlite
  if send; then exit 1; fi
  mv -Tf /tmp/retry "$control/reconciled-init"
  touch /var/lib/uf-public/stale
  if send; then exit 1; fi
  rm /var/lib/uf-public/stale
  mv /var/lib/uf-writer/platform.sqlite /tmp/quarantine
  ln -s /tmp/quarantine /var/lib/uf-writer/platform.sqlite
  if send; then exit 1; fi
  mv -Tf /tmp/quarantine /var/lib/uf-writer/platform.sqlite
  grep -qxF 'import /etc/uptimefinch/sites/approved.caddy' /fixture/uptimefinch.caddy
  send
  [[ -f $control/hold && -s $control/deploying && -f /opt/uptimefinch/current/PROFILE ]]
  mv /var/lib/uf-journal/revocations.sqlite /tmp/journal
  rm "$control/hold"
  if confirm; then exit 1; fi
  [[ -f $control/hold && -s $control/deploying && ! -e $control/enrolled ]]
  mv /tmp/journal /var/lib/uf-journal/revocations.sqlite
  rm "$control/hold"
  confirm
  [[ -f $control/hold && -f $control/enrolled && ! -e $control/initialize-customer-ledger ]]
  [[ ! -e $control/reconciled-init ]]
  mkdir -p /var/lib/uf-backup-status /tmp/export
  receipt=$control/verified-checkpoint
  now=$(date +%s)
  touch -d "@$now" /var/lib/uf-backup-status/last-success
  expect_metric() {
    local expected=$1
    TEXTFILE_DIRECTORY=/tmp/export bash /fixture/metrics.sh 2>/dev/null
    grep -qxF "uptimefinch_verified_checkpoint_seconds $expected" /tmp/export/uptimefinch.prom
  }
  expect_metric 0
  printf '%s %s\n' "$sha" "$now" >/tmp/receipt
  chgrp uf-metrics /tmp/receipt
  chmod 640 /tmp/receipt
  ln -s /tmp/receipt "$receipt"
  expect_metric 0
  mv -Tf /tmp/receipt "$receipt"
  chgrp root "$receipt"
  expect_metric 0
  chgrp uf-metrics "$receipt"
  chmod 644 "$receipt"
  expect_metric 0
  chmod 640 "$receipt"
  expect_metric "$now"
  echo "$sha $((now-3700))" > "$receipt"
  expect_metric "$((now-3700))"
  echo "$sha $((now+3700))" > "$receipt"
  expect_metric 0
  echo "wrong $now" > "$receipt"
  expect_metric 0
  echo 'Held profile, reconciled startup and checkpoint metrics passed.'
  exit 0
fi
mv /etc/uptimefinch/{production,pilot}.json
mv /etc/uptimefinch/{shared,production}.json
if send; then exit 1; fi
[[ ! -e /opt/uptimefinch/releases/$sha && ! -e /tmp/services ]]
mv /etc/uptimefinch/{pilot,production}.json
touch /tmp/fail
if send; then echo 'First failure accepted' >&2; exit 1; fi
[[ -f $control/hold && -f $control/initialize && ! -e $control/enrolled && ! -L /opt/uptimefinch/current ]]
grep -qx 'stop uf-writer uf-reader uf-withdrawal' /tmp/services
grep -qx 'reset-failed uf-reader uf-writer uf-withdrawal' /tmp/services
grep -q '/run/uf-withdrawal/monitor.sock http://localhost/ready' /tmp/probes
rm /tmp/fail
send
[[ -f $control/initialize && ! -e $control/enrolled && -s $control/deploying ]]
if confirm || send; then echo 'Missing database accepted' >&2; exit 1; fi
mkdir /var/lib/uf-writer /var/backups/uptimefinch
touch /var/lib/uf-writer/platform.sqlite
mkdir -m 0700 /tmp/invalid
if (cd /tmp/invalid && python3 -I /fixture/snapshot.py) 2>/dev/null; then exit 1; fi
[[ ! -e /tmp/invalid/platform.sqlite && ! -e /tmp/invalid/.partial.sqlite ]]
install -m 0600 /recovery/quarantined /var/lib/uf-writer/platform.sqlite
if (cd /tmp/invalid && python3 -I /fixture/snapshot.py) 2>/dev/null; then exit 1; fi
install -m 0644 /recovery/database /var/lib/uf-writer/platform.sqlite
if (cd /tmp/invalid && python3 -I /fixture/snapshot.py) 2>/dev/null; then exit 1; fi
chmod 0600 /var/lib/uf-writer/platform.sqlite
rm "$control/hold"
confirm
[[ -f $control/hold ]]
[[ -e $control/enrolled && ! -e $control/initialize && ! -e $control/deploying ]]
# A pre-existing database still requires a durable hold on first activation.
rm /opt/uptimefinch/current "$control/hold"
send
[[ -f $control/hold ]]
confirm
prior=/opt/uptimefinch/releases/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa
mkdir "$prior"
cp /opt/uptimefinch/current/{SCHEMA,JOURNAL,withdrawal.mjs} "$prior/"
ln -sfn "$prior" /opt/uptimefinch/current
rm "$control/hold"
touch /tmp/fail
: >/tmp/services
if send; then echo 'Incorrect approval after failure' >&2; exit 1; fi
[[ $(readlink /opt/uptimefinch/current) == "$prior" && -f $control/hold ]]
[[ ! -e $control/deploying ]]
[[ $(grep -cx 'start uf-writer' /tmp/services) == 2 ]]
grep -qx 'start uf-withdrawal' /tmp/services
copies=(/var/backups/uptimefinch/pre-*/platform.sqlite)
[[ ${#copies[@]} == 2 && $(stat -c '%u:%a' "${copies[0]}") == 0:600 ]]
rm "$prior/JOURNAL"
: >/tmp/services
if send; then echo 'Incompatible journal accepted' >&2; exit 1; fi
[[ ! -s /tmp/services && $(readlink /opt/uptimefinch/current) == "$prior" ]]
printf 'incompatible\n' > "$prior/SCHEMA"
rm "$prior/withdrawal.mjs"
printf '%s %s\n' "${prior##*/}" "$digest" >"$control/deploying"
: >/tmp/services
if send; then echo 'Incompatible rollback accepted' >&2; exit 1; fi
[[ $(readlink /opt/uptimefinch/current) == "$prior" && -f $control/hold ]]
[[ $(cat "$control/deploying") == "${prior##*/} $digest" ]]
[[ $(grep -cx 'start uf-writer' /tmp/services) == 1 ]]
grep -qx 'start uf-reader' /tmp/services
# First upgrade rolled back to a build without the independent removal process.
grep 'uf-withdrawal' /tmp/services > /tmp/withdrawal-steps
diff -u - /tmp/withdrawal-steps <<'STEPS'
restart uf-withdrawal
stop uf-writer uf-reader uf-withdrawal
reset-failed uf-reader uf-writer uf-withdrawal
STEPS
rm /tmp/fail
send
[[ $(readlink /opt/uptimefinch/current) == "/opt/uptimefinch/releases/$sha" ]]
[[ -f $control/deploying ]]
confirm
[[ ! -e $control/deploying && -f $control/hold ]]
echo 'Key enrollment, first boot, missing state refusal, schema rollback, pending restoration and paused retry passed.'
