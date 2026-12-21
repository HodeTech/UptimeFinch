#!/bin/bash
# Only run against check-edge's disposable fixtures.
set -euo pipefail
[[ $EUID == 0 && -e /.dockerenv && -r /fixture/check-recovery.sh && -w /recovery ]]
[[ $(findmnt -n -o FSTYPE --mountpoint /var/lib) == tmpfs && -s /tmp/db-copy/platform.sqlite ]]
umask 022
mkdir /tmp/host-tools /tmp/config /tmp/backup-creds
cp /fixture/* /tmp/host-tools/
cd /tmp/host-tools
printf 'test-only\n' > sudoers
sed -i 's|/etc/uptimefinch/|/tmp/config/|g; s|/usr/local/lib/uptimefinch|/tmp/host-tools|g' checkpoint.sh
sed -i 's|uf-writer:uf-gateway:700|1201:1301:700|; s|%U:%G:%a|%u:%g:%a|' checkpoint.sh
sed -i 's|/etc/uptimefinch/staff-ca.pem|/tmp/staff-ca.pem|; s|/etc/uptimefinch/uptimefinch.caddy|/edge.caddy|; s|/etc/systemd/system|/fixture|; s|/usr/local/sbin/uf-activate|/fixture/activate.sh|' host.py
sed -i 's|/opt/uptimefinch/node|/usr/local/bin/node|' recover.py host.py
cp /run/uf-test-credentials/*.json /tmp/config/
printf 'RESTIC_REPOSITORY=synthetic\n' >/tmp/config/backup.env
printf 'synthetic\n' >/tmp/config/backup.password
cp /tmp/config/*.json /tmp/config/backup.env /tmp/Caddyfile /tmp/backup-creds/
chown -R 1204:1304 /tmp/backup-creds
chmod 0700 /tmp/backup-creds
chmod 0600 /tmp/config/*
install -d -o 1201 -g 1304 -m 0750 /var/lib/uf-checkpoint
install -d -o 1204 -g 1304 -m 0700 /tmp/restore
copy_checkpoint() {
  setpriv --reuid=1201 --regid=1304 --clear-groups bash /tmp/host-tools/checkpoint.sh
}
chmod 0644 /tmp/config/backup.env
if copy_checkpoint; then exit 1; fi
chmod 0600 /tmp/config/backup.env
chmod 0750 /var/lib/uf-journal
if copy_checkpoint; then exit 1; fi
chmod 0700 /var/lib/uf-journal
# Simulate an unused coupon, a stale access challenge and a held message.
setpriv --reuid=1201 --regid=1301 --clear-groups python3 -I - <<'SQL'
import sqlite3
db = sqlite3.connect("/var/lib/uf-writer/platform.sqlite")
assert db.execute("PRAGMA journal_mode").fetchone() == ("wal",)
with db:
    db.execute("INSERT INTO principals VALUES('staff','admin','staff@example.test','unused',0)")
    db.execute("INSERT INTO pages(id,owner,domain,host,settings,state,proof,updated) VALUES('pending-page','staff','pending.net','status.pending.net','{}','submitted','unused',1)")
    db.execute("INSERT INTO challenges(digest) VALUES('pending')")
    db.execute("INSERT INTO promotions(id,operation,digest,label,kind,amount,starts,ends,maxUses,maxPeople,perPerson) VALUES('expired','op','digest','label','days',1,1,2,1,1,1)")
    db.execute("INSERT INTO trial_history VALUES('trial-id','example.org',100)")
    db.execute("INSERT INTO platforms VALUES('example.org','staff','team',1296000100,1382400100)")
    db.execute("INSERT INTO grants VALUES('example.org','expired','staff',1,NULL,1382400100)")
    db.execute('''INSERT INTO delivery_intent(id,domain,page,binding,challenge,due,created,expires,state,reason,canceled,started)
        SELECT 'adjusted',domain,page,binding,'adjusted',1,1,2,'abandoned','adjusted',3,1 FROM delivery_intent LIMIT 1''')
    db.execute("INSERT INTO letters(id,state) VALUES('previous','held')")
db.close()
SQL
[[ ! -e /var/lib/uf-writer/platform.sqlite-shm ]]
copy_checkpoint
cd /tmp/restore
export CREDENTIALS_DIRECTORY=/tmp/backup-creds
setpriv --reuid=1204 --regid=1304 --clear-groups python3 -I /tmp/host-tools/host.py capture
chown -R 1205:1305 /tmp/restore
setpriv --reuid=1205 --regid=1305 --clear-groups python3 -I - <<'PY'
import hashlib
import json
from pathlib import Path
import runpy
import sqlite3
import subprocess
from unittest.mock import patch

recover = "/tmp/host-tools/recover.py"
db = Path("platform.sqlite")
original = db.read_bytes()
manifest = Path("host/inventory.json")
inventory = json.loads(manifest.read_text())

def reject():
    result = subprocess.run(["python3", "-I", recover], stderr=subprocess.DEVNULL)
    assert result.returncode and not Path("prepared").exists() and not list(Path().glob(".restore-*"))

for suffix in ("-wal", "-shm", "-journal"):
    sidecar = Path("platform.sqlite" + suffix)
    sidecar.touch()
    reject()
    sidecar.unlink()
asset = Path("host/uf-writer.service")
unit = asset.read_bytes()
asset.unlink()
reject()
asset.write_bytes(unit)
settings = Path("host/production.json")
valid = settings.read_bytes()
data = json.loads(valid)
del data["mailKey"]
settings.write_text(json.dumps(data))
inventory["sha256"]["production.json"] = hashlib.sha256(settings.read_bytes()).hexdigest()
manifest.write_text(json.dumps(inventory))
reject()
settings.write_bytes(valid)
inventory["sha256"]["production.json"] = hashlib.sha256(valid).hexdigest()
manifest.write_text(json.dumps(inventory))
for statement in [
    "UPDATE authority SET stamp=hex(randomblob(32))",
    "UPDATE promotions SET amount=2",
    "UPDATE grants SET promotion=NULL",
    "UPDATE notices SET service='Missing'",
    "DELETE FROM sender_control",
    "UPDATE usage_entry SET period='1900-01'",
    "UPDATE usage_entry SET receipt='broken' WHERE rowid=1",
    "INSERT INTO usage_entry SELECT 'missing',domain,period,reserved,NULL,NULL FROM usage_entry LIMIT 1",
    "UPDATE delivery_intent SET eligibleKeys='{}' WHERE generation IS NOT NULL",
    "UPDATE delivery_intent SET target='broken'",
    "UPDATE delivery_intent SET sender='broken'",
    "UPDATE fanout SET cursor=-1",
    "INSERT INTO subscriber_limit VALUES('bad',-1)",
    "INSERT INTO feedback_match VALUES('bad',1)",
    "INSERT INTO unmatched VALUES('sandbox','eu','event','plaintext',1)",
    "INSERT INTO sender_vote(action) VALUES('bad')",
    "INSERT INTO removal(receipt,generation,action,at,applied) VALUES ('bad','bad','bad',0,0)",
    "UPDATE delivery_intent SET reason='permanent' WHERE id='adjusted'",
    "UPDATE destination SET sealed='broken'",
    "UPDATE contacts SET body='broken'",
    "UPDATE schema_migrations SET name='wrong' WHERE version=1",
    "INSERT INTO events(seq,at) VALUES(100,1)",
]:
    conn = sqlite3.connect(db)
    with conn:
        conn.execute(statement)
    conn.close()
    inventory["sha256"][db.name] = hashlib.sha256(db.read_bytes()).hexdigest()
    manifest.write_text(json.dumps(inventory))
    reject()
    db.write_bytes(original)
inventory["sha256"][db.name] = hashlib.sha256(original).hexdigest()
manifest.write_text(json.dumps(inventory))

# Fail inside the transaction after successful validation, then retry in place.
connect = sqlite3.connect
def fail_delete(*args):
    conn = connect(*args)
    conn.set_authorizer(lambda op, *_: sqlite3.SQLITE_DENY if op == sqlite3.SQLITE_DELETE else sqlite3.SQLITE_OK)
    return conn

with patch("sqlite3.connect", fail_delete), patch("sys.argv", [recover]):
    try:
        runpy.run_path(recover)
    except sqlite3.DatabaseError:
        assert not Path("prepared").exists() and not list(Path().glob(".restore-*"))
    else:
        raise AssertionError("Fault injection did not stop recovery")

subprocess.run(["python3", "-I", recover], check=True)
assert db.read_bytes() == original
assert subprocess.run(["python3", "-I", recover], stderr=subprocess.DEVNULL).returncode
output = sqlite3.connect("prepared/platform.sqlite")
assert output.execute("SELECT dirty FROM pages WHERE id='pending-page'").fetchone() == (0,)
assert output.execute("SELECT count(*) FROM destination").fetchone() == (0,)
assert output.execute("SELECT count(*) FROM enrollment WHERE withdrawn IS NOT NULL AND lookup IS NULL AND manage IS NULL").fetchone() == (2,)
assert output.execute("SELECT count(*) FROM sender_control WHERE paused IS NOT NULL").fetchone() == (1,)
assert output.execute("SELECT count(*) FROM challenges").fetchone() == (0,)
assert output.execute("SELECT count(*) FROM contacts").fetchone() == (1,)
assert output.execute("SELECT count(*) FROM letters WHERE state='queued' OR payload IS NOT NULL").fetchone() == (0,)
assert output.execute("SELECT count(*) FROM promotions WHERE revoked>0").fetchone() == (1,)
assert output.execute("SELECT count(*) FROM recovery_hold").fetchone() == (1,)
assert output.execute("SELECT count(*) FROM events WHERE action='restore'").fetchone() == (1,)
output.close()
reviewed = Path("prepared/platform.sqlite")
bad = ["python3", "-I", recover, "--approve", "0"*64]
assert subprocess.run(bad, stderr=subprocess.DEVNULL).returncode and not Path("approved").exists()
digest = hashlib.sha256(reviewed.read_bytes()).hexdigest()
subprocess.run(["python3", "-I", recover, "--approve", digest], check=True)
approved = sqlite3.connect("approved/platform.sqlite")
assert not approved.execute("SELECT 1 FROM sqlite_schema WHERE name='recovery_hold'").fetchone()
assert approved.execute("SELECT entity FROM events WHERE action='restore-approved'").fetchone() == (digest,)
approved.close()
PY
cp prepared/platform.sqlite /recovery/quarantined
cp approved/platform.sqlite /recovery/database
echo 'Private checkpoint, host inventory, rejection, interrupted recovery, quarantine and retry passed.'

# Run the approved copy with the same independent, live withdrawal journal.
# Simulate a later accepted handoff for which the platform checkpoint has no row.
cd /opt/uptimefinch/current
export STATE_DIRECTORY=/var/lib/uf-rehearsal CREDENTIALS_DIRECTORY=/run/uf-test-credentials RUNTIME_DIRECTORY=/run/uf-writer
install -d -o 1201 -g 1301 -m 0700 "$STATE_DIRECTORY"
install -o 1201 -g 1301 -m 0600 /recovery/database "$STATE_DIRECTORY/platform.sqlite"
setpriv --reuid=1201 --regid=1301 --clear-groups python3 -I - <<'PY'
import sqlite3
import time
db = sqlite3.connect('/var/lib/uf-journal/revocations.sqlite')
db.create_function('uptimefinch_now', 0, lambda: int(time.time()))
with db:
    db.execute("""INSERT INTO handoffs SELECT ?,token,?,'example.net','sandbox/eu/updates@alerts.uptimefinch.com',
        unixepoch()*1000,'accepted',?,unixepoch()*1000,? FROM last_handoff""", ('h'*43,'i'*43,__import__('hashlib').sha256(b'["sandbox/eu/updates@alerts.uptimefinch.com","later"]').hexdigest(),'f'*64))
    db.execute('UPDATE last_handoff SET token=?',('h'*43,))
db.close()
PY
setpriv --reuid=1201 --regid=1301 --groups=1303 node writer.mjs >/tmp/restored.log 2>&1 &
restored=$!
trap 'kill "$restored" 2>/dev/null || true' EXIT
for ((i=0;i<60;i++)); do
  if curl -qfs --unix-socket /run/uf-writer/monitor.sock http://localhost/ready >/dev/null; then break; fi
  sleep .1
done
curl -qfs --unix-socket /run/uf-withdrawal/monitor.sock http://localhost/ready >/dev/null
setpriv --reuid=1201 --regid=1301 --groups=1303 node /fixture/check-restored.mjs
kill "$restored"
wait "$restored"
trap - EXIT
if grep -Eq 'reader@example.invalid|proof=[0-9a-f]{64}' /tmp/restored.log; then exit 1; fi
