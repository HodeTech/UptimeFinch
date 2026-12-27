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
# Only the copied Docker harness authorizes its synthetic qualification settings.
sed -i 's/"CREDENTIALS_DIRECTORY":/"UF_DISPOSABLE": "1", "CREDENTIALS_DIRECTORY":/' recover.py host.py
sed -i 's|/etc/uptimefinch/backup-verification.pem|/tmp/verification.pem|; s|/etc/uptimefinch/control/legacy-inventory.sha256|/tmp/legacy-pin|' host.py
openssl genpkey -algorithm ED25519 -out /tmp/backup-creds/backup-signing.pem
openssl pkey -in /tmp/backup-creds/backup-signing.pem -pubout -out /tmp/verification.pem
cp /run/uf-test-credentials/*.json /tmp/config/
printf 'RESTIC_REPOSITORY=synthetic\n' >/tmp/config/backup.env
printf 'synthetic\n' >/tmp/config/backup.password
cp /tmp/config/*.json /tmp/config/backup.env /tmp/Caddyfile /tmp/staff-ca.pem /tmp/backup-creds/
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
# Populate each authority the restore must revoke, including monitoring work.
setpriv --reuid=1201 --regid=1301 --clear-groups python3 -I - <<'SQL'
import hashlib
import json
import sqlite3
import time

def compact(data):
    return json.dumps(data, separators=(',', ':'))

def utc(ms):
    return time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime(ms//1000))

db = sqlite3.connect("/var/lib/uf-writer/platform.sqlite")
assert db.execute("PRAGMA journal_mode").fetchone() == ("wal",)
db.execute("PRAGMA foreign_keys=ON")
with db:
    db.execute("INSERT INTO principals VALUES('staff','admin','staff@example.test','unused',0)")
    db.execute("INSERT INTO pages(id,owner,domain,host,settings,state,proof,updated) VALUES('pending-page','publisher3','pending.net','status.pending.net','{}','submitted','unused',1)")
    db.execute("INSERT INTO challenges(digest) VALUES('pending')")
    db.execute("""INSERT INTO hc_feed(scope,polled,lag,retry,fault,backlog,writeRetry,controlRetry,cancelRetry)
        VALUES('fixture',1,99,500,'retry',1,500,500,500)""")
    db.execute("""INSERT INTO hc_outbox(id,scope,purpose,business,recipient,series,created,expires,due,attempts,firstTry,
        message,revision,admitted,state,api,keyHash,edition,locale,policyRevision,submission,selection,recipientRole,recipientIndex,initial,everDelivered)
        VALUES('fixture','fixture','accounts','business',?,'series',1,500,99,1,2,'msg_fixture',3,3,'delivered',2,?,
        'sign-in-code/1','en-US',1,'sub_fixture',?,'to',0,'queued',1)""",
        ('b'*64,'a'*64,compact(dict(mode='direct',senderProfile='accounts',resolvedLocale='en-US',policyRevision=1))))
    db.execute("INSERT INTO hc_stop VALUES('fixture',?,'complained',1)", ('b'*64,))
    db.execute("""INSERT INTO hc_profile(scope,purpose,acceptedTotal,deliveredTotal,syntheticDrops,
        writeRetry,writeFailures,writeFault,identityEnd,lookupRetry,lookupFailures,lookupFault)
        VALUES('fixture','accounts',1,1,2,500,3,'retry',600,400,1,'retry')""")
    db.execute("INSERT INTO hc_cursor VALUES('fixture',?,100)", ('c'*64,))
    db.execute("""INSERT INTO hc_proof(job,scope,generation,due,attempts,state,cancellationRequested,deliveredAt)
        VALUES('fixture','fixture',1,500,1,'delivered',1,100)""")
    db.execute("INSERT INTO promotions(id,operation,digest,label,kind,amount,starts,ends,maxUses,maxPeople,perPerson) VALUES('expired','op','digest','label','days',1,1,2,1,1,1)")
    db.execute("INSERT INTO trial_history VALUES('trial-id','example.org',100)")
    db.execute("INSERT INTO platforms VALUES('example.org','publisher2','team',1296000100,1382400100)")
    db.execute("INSERT INTO grants VALUES('example.org','expired','publisher2',1,NULL,1382400100)")
    db.execute('''INSERT INTO delivery_intent(id,domain,page,binding,challenge,due,created,expires,state,reason,canceled,started)
        SELECT 'adjusted',domain,page,binding,'adjusted',1,1,2,'abandoned','adjusted',3,1 FROM delivery_intent LIMIT 1''')
    db.execute("INSERT INTO letters(id,state) VALUES('previous','held')")

    # A current probe, an approved replacement and a buffered sample at the checkpoint.
    page, owner, binding, key = db.execute("""SELECT p.id,p.owner,i.binding,s.publicKey
        FROM pages p JOIN page_identity i ON i.page=p.id JOIN service s ON s.page=p.id
        WHERE p.id='public1' AND s.retiredAt IS NULL ORDER BY s.publicKey LIMIT 1""").fetchone()
    db.execute("""INSERT INTO promotion_hold SELECT domain,'expired',owner,?,2 FROM pages WHERE id=?""",
               ("a" * 64, page))
    assert db.execute("SELECT count(*) FROM promotion_hold").fetchone() == (1,)
    scope = (page, binding)
    service = (*scope, key)
    slot = (int(time.time())//60 - 1)*60000
    source = dict(kind='probe',series='edge',targetRevision='rev-one',
                  url='https://gateway.example.net/health/ready',producers=dict(a='west',b='east'))
    db.execute("""INSERT INTO source_registration(page,binding,key,revision,starts,source,series,map,release,dependsOn,marker,owner)
        VALUES (?,?,?,'restore-test',?,?,'edge','map-one','build-one','[]','ready','operator')""",
        (*service, slot, compact(source)))
    db.execute("INSERT INTO m1_cursor(page,binding,nextSlot,due) VALUES (?,?,?,?)", (*scope, slot, slot+120001))
    draft = dict(version='1.0',pageId=page,binding=binding,serviceId=key,expectedVersion=0,
                 effectiveFrom=utc(slot+180000),map='manual',release='manual',source=dict(kind='manual'),dependsOn=[])
    db.execute("""INSERT INTO source_draft(id,page,binding,key,version,candidate,stamp,marker,owner,submittedBy,submitted,
        effective,state,tested,expires,result,reviewer,credential,reviewed)
        VALUES ('proposal',?,?,?,1,?,?,'manual','manual',?,?,?,'approved',?,?,'matched','staff',?,?)""",
        (*service, compact(draft), 'f'*64, owner, slot, slot+180000, slot, slot+600000, 'a'*64, slot))
    db.execute("""INSERT INTO observer_run(page,binding,series,slot,region,registration,producer,heartbeat,skew,selfTest,
        started,result,duration) VALUES (?,?,'edge',?,'a','restore-test','west',?,0,1,?,'timeout',8000)""",
        (*scope, slot, slot, slot))
    event = dict(schema='1.0',id='probe-restore',producer='west',series='edge',map='map-one',release='build-one',
                 startAt=slot,revision=1,kind='probe',region='a',observedAt=slot,durationMs=8000,result='timeout')
    digest = hashlib.sha256(compact(event).encode()).hexdigest()
    event['start'] = utc(event.pop('startAt'))
    event['observed'] = utc(event.pop('observedAt'))
    db.execute("""INSERT INTO observation_queue(page,binding,producer,event,lane,slot,revision,digest,body,expires,due)
        VALUES (?,?,'west','probe-restore','a',?,1,?,?,?,?)""", (*scope, slot, digest, compact(event), slot+900000, slot+8000))

    # Keep the case, but withdraw its pending dismissal and unsent staff signal.
    db.execute("""INSERT INTO symptom(page,binding,key,series,slot,gaps,clean,missing)
        VALUES (?,?,?,'edge',?,0,0,'[]')""", (*service, slot))
    case = db.execute("""INSERT INTO investigation(page,binding,key,series,symptom,firstEvidence,lastEvidence,opened,
        lastSlot,impact,checkpoint,reviewer,credential,reference,requested)
        VALUES (?,?,?,'edge','impact','["probe-restore"]','["probe-restore"]',?,?,'{}',?,'staff',?,'false-alert-restore',?)""",
        (*service, slot, slot, slot+1800000, 'a'*64, slot)).lastrowid
    db.execute("""INSERT INTO staff_signal(page,binding,key,investigation,generation,reason,opened,due)
        VALUES (?,?,?,?,1,'impact',?,?)""", (*service, case, slot, slot))
db.close()
SQL
[[ ! -e /var/lib/uf-writer/platform.sqlite-shm ]]
copy_checkpoint
cd /tmp/restore
export CREDENTIALS_DIRECTORY=/tmp/backup-creds
setpriv --reuid=1204 --regid=1304 --clear-groups python3 -I /tmp/host-tools/host.py capture
[[ ! -e host/Caddyfile && -f host/uptimefinch.slice && -s host/inventory.sig && ! -e host/backup-signing.pem ]]
# Disposable signer to exercise checks that must still run on authentic but invalid input.
install -o 1205 -m 0400 /tmp/backup-creds/backup-signing.pem /tmp/fixture-signer
# Exercise both permission checks without ever allowing writes to the trust anchor.
python3 -I - <<'KEY_MODE'
import os
from pathlib import Path
import runpy
import stat
import sys
from unittest.mock import patch

key = Path("/tmp/verification.pem")
lstat = Path.lstat

def writable(path):
    meta = lstat(path)
    if path != key:
        return meta
    fields = list(meta)
    fields[stat.ST_MODE] |= permission
    return os.stat_result(fields)

with patch.object(Path, "lstat", writable), patch.object(sys, "argv", ["/tmp/host-tools/host.py", "verify"]):
    for permission in (stat.S_IWGRP, stat.S_IWOTH):
        try:
            runpy.run_path(sys.argv[0], run_name="__main__")
        except ValueError as error:
            if "root-owned trust anchor" not in str(error):
                raise
        else:
            raise AssertionError("Accepted a writable trust anchor")
KEY_MODE
python3 -I /tmp/host-tools/host.py verify
# A historical inventory needs its own authentic receipt, never a v6 signature bypass.
mv host/inventory.sig /tmp/current-signature
mv host/inventory.json /tmp/current-inventory
sed 's/"version": 6/"version": 5/' /tmp/current-inventory >host/inventory.json
if python3 -I /tmp/host-tools/host.py verify 2>/dev/null; then exit 1; fi
sha256sum /tmp/current-inventory | cut -d' ' -f1 >/tmp/legacy-pin
if python3 -I /tmp/host-tools/host.py verify 2>/dev/null; then exit 1; fi
sha256sum host/inventory.json | cut -d' ' -f1 >/tmp/legacy-pin
python3 -I /tmp/host-tools/host.py verify
rm /tmp/legacy-pin
mv /tmp/current-inventory host/inventory.json
mv /tmp/current-signature host/inventory.sig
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

assert inventory["version"] == 6
def sign_fixture():
    manifest.write_text(json.dumps(inventory))
    subprocess.run(["openssl", "pkeyutl", "-sign", "-rawin", "-inkey", "/tmp/fixture-signer",
                    "-in", manifest, "-out", "host/inventory.sig"], check=True)

signature = Path("host/inventory.sig")
original_sig = signature.read_bytes()
signature.unlink()
reject()
signature.write_bytes(original_sig)
manifest.write_bytes(manifest.read_bytes() + b" ")
reject()
sign_fixture()
marker = Path("capture-time")
captured = marker.stat().st_mtime_ns
import os
os.utime(marker, ns=(captured, captured + 1000000000))
reject()
os.utime(marker, ns=(captured, captured))
unit = Path("host/uf-backup.service")
saved = unit.read_bytes()
unit.write_bytes(saved + b"# drift\n")
inventory["sha256"][unit.name] = hashlib.sha256(unit.read_bytes()).hexdigest()
sign_fixture()
reject()
unit.write_bytes(saved)
inventory["sha256"][unit.name] = hashlib.sha256(saved).hexdigest()
sign_fixture()

extra = Path("host/unexpected")
extra.touch()
reject()
extra.unlink()
extra.symlink_to("inventory.json")
reject()
extra.unlink()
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
sign_fixture()
reject()
settings.write_bytes(valid)
inventory["sha256"]["production.json"] = hashlib.sha256(valid).hexdigest()
sign_fixture()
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
    "UPDATE observer_run SET duration=-1",
    "UPDATE observation_queue SET digest='invalid'",
    "UPDATE investigation SET credential=NULL",
    "UPDATE archive_head SET epoch='bad'",
    "DELETE FROM source_version",
    "UPDATE hc_outbox SET state='broken'",
    "UPDATE hc_outbox SET edition='renewal-reminder/1'",
    "UPDATE hc_outbox SET keyHash='bad'",
    "UPDATE hc_proof SET generation=2",
    "UPDATE hc_proof SET deliveredAt='bad'",
    "UPDATE hc_profile SET purpose='unknown'",
    "UPDATE hc_cursor SET digest='bad'",
    "ALTER TABLE hc_outbox RENAME COLUMN classified TO renamed",
    "ALTER TABLE hc_event RENAME COLUMN fingerprint TO renamed",
    "INSERT INTO hc_event VALUES('fixture',1,'event','msg_fixture',100,NULL,'bad')",
    "ALTER TABLE hc_proof RENAME COLUMN cancellationRequested TO renamed",
    "UPDATE challenges SET digits=6, connected=0",
    "ALTER TABLE hc_feed RENAME COLUMN cancelFault TO renamed",
    "UPDATE schema_migrations SET name='wrong' WHERE version=1",
    "INSERT INTO events(seq,actor,action,entity,at) SELECT max(seq)+2,'system','restore','invalid',1 FROM events",
    "UPDATE events SET actor='changed' WHERE seq=(SELECT max(seq) FROM events)",
    "DELETE FROM events WHERE seq=(SELECT max(seq) FROM events)",
    "DELETE FROM event_state",
]:
    conn = sqlite3.connect(db)
    with conn:
        conn.execute(statement)
    conn.close()
    inventory["sha256"][db.name] = hashlib.sha256(db.read_bytes()).hexdigest()
    sign_fixture()
    reject()
    db.write_bytes(original)
inventory["sha256"][db.name] = hashlib.sha256(original).hexdigest()
sign_fixture()

# Fail inside the transaction after successful validation, then retry in place.
connect = sqlite3.connect
def fail_delete(*args):
    conn = connect(*args)
    conn.set_authorizer(lambda op, table, *_: sqlite3.SQLITE_DENY
                        if op == sqlite3.SQLITE_DELETE and table == "hc_proof" else sqlite3.SQLITE_OK)
    return conn

with patch("sqlite3.connect", fail_delete), patch("sys.argv", [recover]):
    try:
        runpy.run_path(recover, run_name="__main__")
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
assert output.execute("SELECT count(*) FROM promotion_hold").fetchone() == (0,)
assert output.execute("SELECT count(*) FROM recovery_hold").fetchone() == (1,)
assert output.execute("SELECT count(*) FROM events WHERE action='restore'").fetchone() == (1,)
assert output.execute("SELECT suspended FROM source_registration WHERE revision='restore-test'").fetchone() == (1,)
assert output.execute("SELECT due FROM m1_cursor WHERE page='public1'").fetchone() == (None,)
assert output.execute("""SELECT d.state,v.version FROM source_draft d JOIN source_version v USING(page,binding,key)
    WHERE d.id='proposal'""").fetchone() == ('held',1)
assert output.execute("SELECT result FROM observer_run WHERE registration='restore-test'").fetchone() == ('timeout',)
assert not output.execute("SELECT 1 FROM observation_queue").fetchone()
assert output.execute("SELECT held,delivered FROM staff_signal WHERE page='public1'").fetchone() == (1,None)
assert output.execute("""SELECT state,reviewer,credential,reference,requested FROM investigation
    WHERE page='public1'""").fetchone() == ('open',None,None,None,None)
output.execute("ATTACH DATABASE 'platform.sqlite' AS checkpoint")
assert output.execute("""SELECT h.epoch<>c.epoch FROM main.archive_head h
    JOIN checkpoint.archive_head c USING(page,binding) WHERE h.page='public1'""").fetchone() == (1,)
output.close()
reviewed = Path("prepared/platform.sqlite")
# Even the correct review digest cannot release any restored authority.
quarantined = reviewed.read_bytes()
for mutation in [
    "INSERT INTO support_link(contact,proof,expires) VALUES('check','blocked',1)",
    "INSERT INTO admission_owner SELECT 'old','check',id,'launch','en',1,NULL FROM principals LIMIT 1",
    "INSERT INTO exit_request SELECT 'check',domain,owner,'session',1,'scope',1 FROM platforms LIMIT 1",
    "UPDATE source_registration SET suspended=0",
    "UPDATE m1_cursor SET due=1",
    "UPDATE hc_feed SET cancelRetry=1",
    "UPDATE hc_feed SET controlFault='retry'",
    "UPDATE hc_outbox SET lease=2",
    "UPDATE hc_outbox SET result='{}'",
    "UPDATE hc_profile SET identityEnd=1",
    "UPDATE hc_profile SET writeFailures=1",
    "UPDATE hc_profile SET lookupRetry=1",
    "INSERT INTO hc_cursor SELECT * FROM checkpoint.hc_cursor",
    "INSERT INTO hc_proof SELECT * FROM checkpoint.hc_proof",
    "UPDATE source_draft SET state='approved'",
    "INSERT INTO observation_queue SELECT * FROM checkpoint.observation_queue",
    "UPDATE staff_signal SET held=0",
    "UPDATE investigation SET reviewer='staff',credential='a',reference='false-alert-restore',requested=1",
]:
    changed = sqlite3.connect(reviewed)
    changed.execute("ATTACH DATABASE 'platform.sqlite' AS checkpoint")
    with changed:
        assert changed.execute(mutation).rowcount == 1
    changed.close()
    digest = hashlib.sha256(reviewed.read_bytes()).hexdigest()
    result = subprocess.run(["python3", "-I", recover, "--approve", digest], stderr=subprocess.PIPE)
    assert result.returncode and b"Restored authority still active" in result.stderr
    assert not Path("approved").exists() and not list(Path().glob(".restore-*"))
    reviewed.write_bytes(quarantined)
bad = ["python3", "-I", recover, "--approve", "0"*64]
assert subprocess.run(bad, stderr=subprocess.DEVNULL).returncode and not Path("approved").exists()
digest = hashlib.sha256(reviewed.read_bytes()).hexdigest()
subprocess.run(["python3", "-I", recover, "--approve", digest], check=True)
approved = sqlite3.connect("approved/platform.sqlite")
assert not approved.execute("SELECT 1 FROM sqlite_schema WHERE name='recovery_hold'").fetchone()
assert approved.execute("SELECT entity FROM events WHERE action='restore-approved'").fetchone() == (digest,)
assert approved.execute("SELECT phase,generation,retry,polled,lag,controlRetry,writeRetry,cancelRetry FROM hc_feed").fetchone() == ('status',2,0,None,0,0,0,0)
assert approved.execute("SELECT revision,state,cancel,everDelivered FROM hc_outbox").fetchone() == (0,'delivered',1,1)
assert approved.execute("""SELECT purpose,acceptedTotal,deliveredTotal,syntheticDrops,writeRetry,writeFailures,
    writeFault,identityEnd,lookupRetry,lookupFailures,lookupFault FROM hc_profile""").fetchall() == [
    ('accounts',1,1,2,0,0,None,None,0,0,None)]
assert not approved.execute("SELECT 1 FROM hc_cursor").fetchone()
assert not approved.execute("SELECT 1 FROM hc_proof").fetchone()
assert approved.execute("SELECT reason FROM hc_stop").fetchone() == ('complained',)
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
touch "$UF_CONTROL/hold" "$UF_CONTROL/reprove"
# Before reproof the separate reader still serves the last approved projection.
curl -qfs --max-time 2 -H 'X-Real-IP: 192.0.2.1' --unix-socket /run/uf-reader/public.sock http://status.example.net/ -o /tmp/last-approved
grep -q 'Controlled' /tmp/last-approved
setpriv --reuid=1201 --regid=1301 --groups=1303 node writer.mjs >/tmp/restored.log 2>&1 &
restored=$!
trap 'kill "$restored" 2>/dev/null || true' EXIT
for ((i=0;i<60;i++)); do
  if curl -qfs --unix-socket /run/uf-writer/monitor.sock http://localhost/ready >/dev/null; then break; fi
  sleep .1
done
[[ $i -lt 60 ]]
paused_write() {
  local status
  status=$(curl -qsS --max-time 2 --unix-socket /run/uf-writer/portals.sock \
    -H 'Host: management.uptimefinch.com' http://localhost/sources --data '' -o /tmp/paused -w '%{http_code}')
  [[ $status == 503 ]]
  grep -q 'UptimeFinch maintenance' /tmp/paused
}
paused_write
# The actual writer may invalidate unproved projections under hold + reprove.
# Evaluation, observation delivery and staff actions must remain dormant.
setpriv --reuid=1201 --regid=1301 --clear-groups python3 -I - <<'PY'
import sqlite3
import time
db = sqlite3.connect('file:/var/lib/uf-rehearsal/platform.sqlite?mode=ro', uri=True)
for _ in range(60):
    if not db.execute("SELECT 1 FROM pages WHERE state='active' AND dirty<>0").fetchone():
        break
    time.sleep(.1)
else:
    raise AssertionError('Restored writer did not process the unproved pages')
assert db.execute("SELECT verified FROM pages WHERE id='public1'").fetchone() == (0,)
assert db.execute("SELECT suspended FROM source_registration WHERE revision='restore-test'").fetchone() == (1,)
assert db.execute("SELECT due,generation FROM m1_cursor WHERE page='public1'").fetchone() == (None,0)
assert db.execute("SELECT state FROM source_draft WHERE id='proposal'").fetchone() == ('held',)
assert db.execute("SELECT held,delivered FROM staff_signal WHERE page='public1'").fetchone() == (1,None)
assert db.execute("SELECT paused IS NOT NULL FROM sender_control").fetchone() == (1,)
assert not db.execute("SELECT 1 FROM observation_queue UNION ALL SELECT 1 FROM observation").fetchone()
db.close()
PY
curl -qfs --unix-socket /run/uf-reader/monitor.sock http://localhost/ready >/dev/null
curl -qfs --unix-socket /run/uf-withdrawal/monitor.sock http://localhost/ready >/dev/null
status=$(curl -qsS --max-time 2 -H 'X-Real-IP: 192.0.2.1' --unix-socket /run/uf-reader/public.sock \
  http://status.example.net/ -o /tmp/unproved -w '%{http_code}')
[[ $status == 503 ]]
grep -q 'Current status unknown' /tmp/unproved
rm "$UF_CONTROL/reprove"
paused_write
rm "$UF_CONTROL/hold"
echo 'Restored writer reproof, paused mutations and independent unknown status passed.'
setpriv --reuid=1201 --regid=1301 --groups=1303 node /fixture/check-restored.mjs
kill "$restored"
wait "$restored"
trap - EXIT
if grep -Eq 'reader@example.invalid|proof=[0-9a-f]{64}' /tmp/restored.log; then exit 1; fi
