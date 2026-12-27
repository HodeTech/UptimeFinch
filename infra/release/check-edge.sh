#!/bin/bash
# Offline Docker rehearsal. Distinct service IDs and Unix group permissions match the units.
set -euo pipefail
readonly httpCodeFormat='%{http_code}'
[[ $EUID == 0 && -e /.dockerenv && -r /fixture/check-edge.sh && -x /caddy && -w /recovery ]]
[[ $(ls /sys/class/net) == lo ]]
for path in /run /tmp /var/lib; do
  [[ $(findmnt -n -o FSTYPE --mountpoint "$path") == tmpfs ]]
done
cd /opt/uptimefinch/current
export UF_DISPOSABLE=1 UF_JOURNAL=/var/lib/uf-journal UF_CONTROL=/tmp/controls UF_PUBLIC=/tmp/public STATE_DIRECTORY=/var/lib/uf-writer
mkdir /tmp/controls
touch /tmp/controls/initialize /tmp/controls/hold
install -d -o 1201 -g 1301 -m 0750 /run/uf-writer /run/uf-withdrawal
install -d -o 1202 -g 1302 -m 0750 /run/uf-reader
install -d -o 1201 -g 1301 -m 0500 /run/uf-test-credentials
install -d -o 1201 -g 1301 -m 0700 /run/uf-subscriber /var/lib/uf-writer /var/lib/uf-journal
install -d -o 1201 -g 1303 -m 2750 /tmp/public
install -d -o 1203 -g 1203 -m 0700 /tmp/edge
printf '["status.example.com","status.example.net"]\n' >/tmp/hosts.json
cp /tmp/hosts.json /run/uf-test-credentials/
# Generate the test workforce CA and one client credential in this isolated tmpfs only.
umask 077
openssl req -x509 -nodes -newkey ec -pkeyopt ec_paramgen_curve:P-256 -days 1 -subj /CN=offline-staff-ca \
  -keyout /tmp/staff-ca.key -out /tmp/staff-ca.pem
openssl req -new -nodes -newkey ec -pkeyopt ec_paramgen_curve:P-256 -subj /CN=operator \
  -keyout /tmp/client.key -out /tmp/client.csr
openssl x509 -req -days 1 -in /tmp/client.csr -CA /tmp/staff-ca.pem -CAkey /tmp/staff-ca.key -CAcreateserial \
  -extfile <(printf 'extendedKeyUsage=clientAuth\n') -out /tmp/client.pem
chmod 0644 /tmp/staff-ca.pem
umask 022
fingerprint=$(openssl x509 -in /tmp/client.pem -outform DER | sha256sum | cut -d' ' -f1)
FINGERPRINT=$fingerprint node --input-type=module <<'JS'
import {randomBytes,createHash} from 'node:crypto';
import {writeFileSync} from 'node:fs';
const key=()=>randomBytes(32).toString('base64url');
const customers=['example.com','example.net','example.org','pending.net'].map((domain,i)=>({
  domain,customer:'org'+i,platform:'product'+i,access:'owner',email:'publisher'+i+'@example.invalid'
}));
writeFileSync('/run/uf-test-credentials/production.json',JSON.stringify({customers,subscribers:{mode:'qualification',account:'sandbox',region:'eu',key:key(),callback:key(),daily:100,rate:4,from:'updates@alerts.uptimefinch.com',recipients:[createHash('sha256').update('reader@example.invalid').digest('hex')]},secret:key(),mailKey:'re_'+key(),from:'mail@uptimefinch.com',staff:[{identity:'operator',certificate:process.env.FINGERPRINT,name:'Operator',email:'op@example.test',roles:['sales','support','integrations','operations','review','privacy'],privacyDomains:['example.net','example.com'],factor:'A'.repeat(32)},{identity:'peer',certificate:'b'.repeat(64),name:'Peer',email:'peer@example.test',roles:['review','operations','privacy'],privacyDomains:['example.net','example.com'],factor:'B'.repeat(32)}]}));
writeFileSync('/tmp/public/status.example.com.json',JSON.stringify({host:'status.example.com',title:'Offline',version:1,color:'forest',primary:'fr',languages:['fr'],services:['API'],items:[],expires:Date.now()+60000}));
JS
chown 1201:1301 /run/uf-test-credentials/production.json
chmod 0400 /run/uf-test-credentials/production.json
setpriv --reuid=1203 --regid=1203 --groups=1301,1302 test ! -r /run/uf-test-credentials/production.json
chown 1201:1303 /tmp/public/status.example.com.json
chmod 0640 /tmp/public/status.example.com.json
printf '{\n local_certs\n skip_install_trust\n admin off\n https_port 9443\n http_port 9080\n}\n' >/tmp/Caddyfile
# Enable real access logging on the public site and all three private origins.
sed -e 's|/etc/uptimefinch/staff-ca.pem|/tmp/staff-ca.pem|' \
  -e '/^uptimefinch\.com {/a\  log' \
  -e '/^\(subscribe\|admin\|management\)\.uptimefinch\.com {/a\  log' /edge.caddy >> /tmp/Caddyfile
if printf '{}' | python3 -I /fixture/check-admin.py 2>/dev/null; then exit 1; fi
HOME=/tmp/edge XDG_DATA_HOME=/tmp/edge setpriv --reuid=1203 --regid=1203 --groups=1301,1302 \
  /caddy adapt --config /tmp/Caddyfile --validate 2>/tmp/adapt.log | python3 -I /fixture/check-admin.py

umask 077
# A qualification configuration without explicit disposable mode must fail
# before creating platform or journal state. Use the same UID and credentials.
if RUNTIME_DIRECTORY=/run/uf-writer CREDENTIALS_DIRECTORY=/run/uf-test-credentials env -u UF_DISPOSABLE \
  timeout 5 setpriv --reuid=1201 --regid=1301 --groups=1303 node writer.mjs >/tmp/writer-denied.log 2>&1; then
  exit 1
else
  [[ $? == 1 && ! -e $STATE_DIRECTORY/platform.sqlite && ! -e $UF_JOURNAL/revocations.sqlite ]]
fi
# Observe the real writer fork used by the authenticated multipart rehearsal.
cat >/tmp/check-logo.mjs <<'LOGO'
import assert from 'node:assert/strict';
import { channel } from 'node:diagnostics_channel';
import { realpathSync } from 'node:fs';
const worker = realpathSync('logo-worker.mjs');
channel('child_process').subscribe(({ process: child }) => {
  child.once('spawn', () => {
    if (child.spawnargs.at(-1) !== worker) return;
    assert.deepEqual(child.spawnargs, [
      process.execPath, '--permission', '--allow-fs-read=' + worker,
      '--max-old-space-size=64', '--wasm-max-mem-pages=2048', worker
    ]);
    console.log('Verified packaged logo worker limits');
  });
});
LOGO
chmod 0644 /tmp/check-logo.mjs
RUNTIME_DIRECTORY=/run/uf-writer CREDENTIALS_DIRECTORY=/run/uf-test-credentials setpriv --reuid=1201 --regid=1301 --groups=1303 node --import /tmp/check-logo.mjs writer.mjs > /tmp/writer.log 2>&1 &
writer=$!
# Check production unit directives. Simulate the filesystem restrictions with Node
# permissions in this container, where systemd mount namespaces are unavailable.
unit=/fixture/uf-withdrawal.service
grep -qxF 'ConditionPathExists=/opt/uptimefinch/current/withdrawal.mjs' "$unit"
grep -qxF 'ProtectProc=invisible' "$unit"
grep -qxF 'RestrictAddressFamilies=AF_UNIX' "$unit"
grep -qxF 'TemporaryFileSystem=/var/lib:ro /run:ro' "$unit"
grep -qxF 'BindPaths=/var/lib/uf-journal /run/uf-withdrawal' "$unit"
grep -qxF 'BindReadOnlyPaths=%d' "$unit"
[[ $(grep '^LoadCredential=' "$unit") == LoadCredential=hosts.json:/etc/uptimefinch/hosts.json ]]
grep -qxF 'InaccessiblePaths=/var/backups/uptimefinch' "$unit"
sandbox=(setpriv --reuid=1201 --regid=1301 --clear-groups --no-new-privs node --permission
  --allow-fs-read="$PWD" --allow-fs-read=/tmp/hosts.json --allow-fs-read="$UF_JOURNAL" --allow-fs-write="$UF_JOURNAL"
  --allow-fs-read=/run/uf-withdrawal --allow-fs-write=/run/uf-withdrawal)
"${sandbox[@]}" --input-type=module <<'DENIED'
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
for (const f of ['/run/uf-test-credentials/production.json','/var/lib/uf-writer/platform.sqlite',
                 '/var/lib/uf-customer-ledger/continuity.sqlite','/var/lib/uf-checkpoint/platform.sqlite','/var/lib/uf-backup-status/last-success',
                 '/etc/uptimefinch/backup-signing.pem']) {
  assert.throws(() => readFileSync(f), {code:'ERR_ACCESS_DENIED'});
}
DENIED
RUNTIME_DIRECTORY=/run/uf-withdrawal CREDENTIALS_DIRECTORY=/tmp "${sandbox[@]}" withdrawal.mjs >/tmp/removal.log 2>&1 &
removal=$!
RUNTIME_DIRECTORY=/run/uf-reader CREDENTIALS_DIRECTORY=/tmp setpriv --reuid=1202 --regid=1302 --groups=1303 node reader.mjs > /tmp/reader.log 2>&1 &
reader=$!
HOME=/tmp/edge XDG_DATA_HOME=/tmp/edge setpriv --reuid=1203 --regid=1203 --groups=1301,1302 /caddy run --config /tmp/Caddyfile > /tmp/edge.log 2>&1 &
proxy=$!
trap 'kill "$removal" "$writer" "$reader" "$proxy" 2>/dev/null || true' EXIT
fetch() {
  local host=$1 path=$2
  shift 2
  if [[ $host == admin.uptimefinch.com ]]; then set -- --cert /tmp/client.pem --key /tmp/client.key "$@"; fi
  curl -qfsS --max-time 3 --connect-to "$host:443:127.0.0.1:9443" --cacert /tmp/edge/caddy/pki/authorities/local/root.crt "https://$host$path" "$@" -o /tmp/result
}
for ((i=0;i<40;i++)); do
  if fetch management.uptimefinch.com /signin 2>/dev/null; then break; fi
  sleep .25
done
trap 'tail -n 8 /tmp/{writer,reader,removal}.log >&2' ERR
for unit in writer withdrawal reader; do
  socket="/run/uf-$unit/monitor.sock"
  for ((i=0;i<40;i++)); do
    if curl -qfs --max-time 2 --unix-socket "$socket" http://localhost/ready -o /tmp/revision; then break; fi
    sleep .1
  done
  [[ $i -lt 40 && $(stat -c %a "$socket") == 600 && $(cat /tmp/revision) == "$(cat REVISION)" ]]
done
subscriber_status() {
  curl -qsS --max-time 2 --unix-socket /run/uf-writer/monitor.sock http://localhost/ready/subscribers -o /dev/null -w "$httpCodeFormat"
}
[[ $(subscriber_status) == 503 ]]
mkdir /tmp/export
TEXTFILE_DIRECTORY=/tmp/export bash /fixture/metrics.sh
[[ $(grep -c '^uptimefinch_service_up.* 1$' /tmp/export/uptimefinch.prom) == 3 ]]
# Trust just this disposable instance's CA. Include the runtime listener check.
ca=/tmp/edge/caddy/pki/authorities/local/root.crt
openssl verify -CAfile "$ca" "$ca"
/caddy adapt --config /tmp/Caddyfile 2>/tmp/adapt.log >/tmp/edge.json
python3 -I /fixture/check-admin.py </tmp/edge.json
python3 -I - <<'LIMIT'
import json
with open("/tmp/edge.json") as config:
    edge = json.load(config)
assert json.dumps(edge).count('"max_size": 180000') == 5
assert json.dumps(edge).count('"max_size": 1081344') == 1
assert json.dumps(edge).count('"max_size": 786432') == 1
servers = edge["apps"]["http"]["servers"].values()
management, = (route for server in servers for route in server["routes"]
               if route.get("match") == [{"host": ["management.uptimefinch.com"]}])
routes = management["handle"][0]["routes"]
upload, = (r for r in routes if '"max_size": 1081344' in json.dumps(r))
assert upload["match"] == [{"method": ["POST"], "path_regexp": {"name": "logo", "pattern": "^/brand/upload$"}}]
assert any(r.get("group") == upload["group"] and "match" not in r and '"max_size": 180000' in json.dumps(r)
           for r in routes)
LIMIT
if curl -qsS --http1.1 --max-time 5 --tlsv1.3 --connect-to admin.uptimefinch.com:443:127.0.0.1:9443 \
  --cacert "$ca" -H "X-UF-Client: $fingerprint" https://admin.uptimefinch.com/signin -o /tmp/result 2>/tmp/denial; then
  echo 'Client certificate required' >&2
  exit 1
fi
grep -qi 'certificate required' /tmp/denial
# A maintenance hold still honors the versioned management error contract.
code=$(curl -qsS --max-time 5 --connect-to management.uptimefinch.com:443:127.0.0.1:9443 --cacert "$ca" \
  https://management.uptimefinch.com/v1/pages/p/updates --json '{}' -D /tmp/headers -o /tmp/result -w "$httpCodeFormat")
[[ $code == 503 ]]
grep -qi '^retry-after: 60' /tmp/headers
node -e 'const {error,reference}=JSON.parse(require("node:fs").readFileSync("/tmp/result")); if(error!=="unavailable" || !reference?.startsWith("ref-")) process.exit(1)'
rm /tmp/controls/hold /tmp/controls/initialize
[[ $(subscriber_status) == 200 ]]
fetch uptimefinch.com '/?control=ACCESS_LOG_TEST'
grep -q 'ACCESS_LOG_TEST' /tmp/edge.log
fetch management.uptimefinch.com '/signin?preview=PRIVATE_VALUE'
grep -q 'Welcome back' /tmp/result
fetch admin.uptimefinch.com /signin
grep -q 'Staff sign-in' /tmp/result
for host in management.uptimefinch.com admin.uptimefinch.com uptimefinch.com; do
  fetch "$host" /ui/portal.css -D /tmp/headers
  grep -qi '^strict-transport-security: max-age=31536000' /tmp/headers
  grep -qi '^content-type: text/css' /tmp/headers
  grep -qi '^x-content-type-options: nosniff' /tmp/headers
  [[ -s /tmp/result ]]
  fetch "$host" /ui/logo.svg
  grep -q '<svg' /tmp/result
done
head -c 200000 /dev/zero >/tmp/large
code=$(curl -qsS --max-time 5 --connect-to uptimefinch.com:443:127.0.0.1:9443 --cacert "$ca" \
  https://uptimefinch.com/contact -H 'Origin: https://uptimefinch.com' --data-binary @/tmp/large -o /tmp/result -w "$httpCodeFormat")
[[ $code == 413 ]]
fetch uptimefinch.com / -D /tmp/headers
grep -qi '^cache-control: no-store' /tmp/headers
fetch uptimefinch.com /contact.html -D /tmp/headers
grep -qi '^cache-control: no-store' /tmp/headers
grep -q '/contact?lang=' /tmp/result
if grep -qi 'unsafe-inline' /tmp/headers; then exit 1; fi
fetch status.example.com /status.css -D /tmp/headers
grep -qi '^content-type: text/css' /tmp/headers
grep -q 'body.palette-forest' /tmp/result
fetch status.example.com / -D /tmp/headers
grep -qi "style-src 'self'" /tmp/headers
grep -q 'href="/status.css"' /tmp/result
if grep -Eiq '<style| style=|unsafe-inline' /tmp/headers /tmp/result; then exit 1; fi
grep -q 'État des services' /tmp/result
# This recipient has no enrollment. The writer must not queue a message.
fetch admin.uptimefinch.com /access -H 'Origin: https://admin.uptimefinch.com' -d 'email=unknown%40example.test'
grep -q 'Check your email' /tmp/result
# Only the operator identified by the TLS client certificate can receive a challenge.
for email in op peer; do
  fetch admin.uptimefinch.com /access -H 'Origin: https://admin.uptimefinch.com' \
    -H "X-UF-Client: $(printf 'b%.0s' {1..64})" -d "email=$email%40example.test"
done
fetch uptimefinch.com /contact -H 'Origin: https://uptimefinch.com' -d 'email=visitor%40example.test&message=Local+delivery+check&website=&plan=&subject=plans'
grep -q 'Message received' /tmp/result
cp "$ca" /run/uf-test-credentials/ca.pem
chmod 0644 /run/uf-test-credentials/ca.pem
subscriber_test() {
 setpriv --reuid=1201 --regid=1301 --groups=1303 node --disable-warning=ExperimentalWarning /fixture/check-subscriptions.mjs "$@"
}
# When the independent socket is absent, the writer can still serve removal.
mv /run/uf-withdrawal/removal.sock /run/uf-withdrawal/hidden.sock
fetch subscribe.uptimefinch.com /subscriber.css
fetch subscribe.uptimefinch.com /removed
mv /run/uf-withdrawal/hidden.sock /run/uf-withdrawal/removal.sock
subscriber_test
grep -qx 'Verified packaged logo worker limits' /tmp/writer.log
# A platform hold hides only the optional CTA, without publishing any pending changes.
touch /tmp/controls/hold
for ((i=0;i<50;i++)); do
  if grep -qi 'unsafe-inline' /tmp/headers; then exit 1; fi
fetch status.example.com /status.css -D /tmp/headers
grep -qi '^content-type: text/css' /tmp/headers
grep -q 'body.palette-forest' /tmp/result
fetch status.example.com / -D /tmp/headers
grep -qi "style-src 'self'" /tmp/headers
grep -q 'href="/status.css"' /tmp/result
if grep -Eiq '<style| style=|unsafe-inline' /tmp/headers /tmp/result; then exit 1; fi
  if ! grep -q 'subscribe.uptimefinch.com' /tmp/result; then break; fi
  sleep .1
done
grep -q 'Controlled' /tmp/result
if grep -q 'subscribe.uptimefinch.com' /tmp/result; then exit 1; fi
rm /tmp/controls/hold
# Exercise the online copy with the real writer, then repeat after WAL shutdown.
mkdir -m 0700 /tmp/db-copy
(
  cd /tmp/db-copy
  if python3 -I /fixture/snapshot.py unused 2>/dev/null; then exit 1; fi
  [[ ! -e unused && ! -e platform.sqlite ]]
  python3 -I /fixture/snapshot.py
  # Model the validator's own credentials, separate from the running writer UID.
  mkdir -m 0700 /tmp/validator-credentials
  install -m 0600 /run/uf-test-credentials/*.json /tmp/validator-credentials/
  CREDENTIALS_DIRECTORY=/tmp/validator-credentials node --disable-warning=ExperimentalWarning /opt/uptimefinch/current/validate.mjs
  if CREDENTIALS_DIRECTORY=/tmp/validator-credentials env -u UF_DISPOSABLE node /opt/uptimefinch/current/validate.mjs 2>/dev/null; then
    exit 1
  fi
  python3 -I - <<'CHECK_DEVICE'
import sqlite3
db = sqlite3.connect("platform.sqlite")
assert db.execute("SELECT email FROM challenges WHERE proof!=''").fetchall() == [("op@example.test",)]
assert db.execute("SELECT count(*) FROM letters WHERE kind='access'").fetchone() == (1,)
CHECK_DEVICE
  if python3 -I /fixture/snapshot.py 2>/dev/null; then exit 1; fi
)
kill "$writer"
wait "$writer"
# Leave a listening writer socket that hangs, then returns 503. Send one
# control to the writer for each case and count all requests it received.
rm -f /run/uf-writer/subscriptions.sock
setpriv --reuid=1201 --regid=1301 --clear-groups node --input-type=module <<'STUB' &
import {createServer} from 'node:http';
import {appendFileSync,chmodSync,existsSync} from 'node:fs';
const path='/run/uf-writer/subscriptions.sock';
createServer((req,res)=>{
  appendFileSync('/run/uf-writer/calls','writer\n');
  if (existsSync('/run/uf-writer/503')) res.writeHead(503).end();
}).listen(path,()=>chmodSync(path,0o660));
STUB
stub=$!
for ((i=0;i<40;i++)); do
  [[ -S /run/uf-writer/subscriptions.sock ]] && break
  sleep .05
done
for status in 000 503; do
  if [[ $status == 503 ]]; then touch /run/uf-writer/503; fi
  code=$(curl -qs --max-time 1 --connect-to subscribe.uptimefinch.com:443:127.0.0.1:9443 --cacert "$ca" \
    https://subscribe.uptimefinch.com/p/test/subscribe -o /tmp/result -w "$httpCodeFormat" || [[ $? == 28 ]])
  [[ $code == "$status" ]]
  fetch subscribe.uptimefinch.com /subscriber.css
  fetch subscribe.uptimefinch.com /removed
  for action in unsubscribe deletion; do
    code=$(curl -qs --max-time 3 --connect-to subscribe.uptimefinch.com:443:127.0.0.1:9443 --cacert "$ca" \
      "https://subscribe.uptimefinch.com/$action?proof=PRIVATE_PROOF" -o /tmp/result -w "$httpCodeFormat")
    [[ $code == 410 ]]
  done
done
[[ $(wc -l </run/uf-writer/calls) == 2 ]]
kill "$stub"
wait "$stub" || [[ $? == 143 ]]
rm -f /run/uf-writer/subscriptions.sock
subscriber_test --stopped
mv "$UF_JOURNAL/revocations.sqlite" "$UF_JOURNAL/hidden"
TEXTFILE_DIRECTORY=/tmp/export bash /fixture/metrics.sh 2>/dev/null
grep -qxF 'uptimefinch_service_up{component="withdrawal"} 0' /tmp/export/uptimefinch.prom
grep -q '^uptimefinch_withdrawal_last_error_seconds' /tmp/export/uptimefinch.prom
mv "$UF_JOURNAL/hidden" "$UF_JOURNAL/revocations.sqlite"
if grep -Eq 'reader@example.invalid|proof=[0-9a-f]{64}' /tmp/{writer,reader,removal,edge}.log; then exit 1; fi
bash /fixture/check-recovery.sh
# Exercise the complete bundle check on a private copy. The installed bundle
# and the checkpoint under test stay read-only.
python3 -I - <<'TEST_BUNDLE'
import hashlib, json, shutil, subprocess, tempfile
from pathlib import Path
from subprocess import DEVNULL
with tempfile.TemporaryDirectory(dir="/tmp") as tmp:
    base=Path(tmp)
    release=base/'candidate'
    shutil.copytree('/opt/uptimefinch/current',release)
    tools=base/'tools'
    shutil.copytree('/tmp/host-tools',tools)
    run=tools/'host.py'
    run.write_text(run.read_text().replace('/opt/uptimefinch/current',str(release)))
    # Bind this isolated fixture to the relocated verifier. Only the helper
    # path changed. The package manifest and original recovery stay untouched.
    snapshot=base/'snapshot'
    snapshot.mkdir()
    for name in ('platform.sqlite','capture-time'):
        shutil.copy2(Path('/tmp/restore')/name,snapshot/name)
    shutil.copytree('/tmp/restore/host',snapshot/'host')
    shutil.copy2(run,snapshot/'host/host.py')
    manifest=snapshot/'host/inventory.json'
    inventory=json.loads(manifest.read_text())
    inventory['sha256']['host.py']=hashlib.sha256(run.read_bytes()).hexdigest()
    manifest.write_text(json.dumps(inventory))
    def verify():
        return subprocess.run(['python3','-I',run,'verify'],cwd=snapshot,stderr=DEVNULL).returncode
    assert verify()!=0
    subprocess.run(["openssl","pkeyutl","-sign","-rawin","-inkey","/tmp/fixture-signer",
                    "-in",manifest,"-out",snapshot/"host/inventory.sig"],check=True)
    assert verify()==0
    for name in ('JOURNAL','validate.mjs','reader.mjs','writer.mjs','withdrawal.mjs','logo-worker.mjs'):
        file=release/name
        old=file.read_bytes()
        file.write_bytes(b'mismatch')
        assert verify()!=0
        file.write_bytes(old)
    extra=release/'unexpected'
    extra.touch()
    assert verify()!=0
    extra.unlink()
    extra.symlink_to('reader.mjs')
    assert verify()!=0
    extra.unlink()
    assert verify()==0
print('Pinned release, journal fingerprint, changed executables, extra files and symlinks checked.')
TEST_BUNDLE
code=$(curl -qs --cert /tmp/client.pem --key /tmp/client.key --max-time 5 --connect-to admin.uptimefinch.com:443:127.0.0.1:9443 --cacert /tmp/edge/caddy/pki/authorities/local/root.crt 'https://admin.uptimefinch.com/signin?ticket=PRIVATE_VALUE' -o /tmp/result -w "$httpCodeFormat")
[[ $code == 502 ]]
if grep -Eq 'PRIVATE_VALUE|PRIVATE_PROOF' /tmp/edge.log; then exit 1; fi
mkdir -p /tmp/legacy/host
printf '{"version":1,"sha256":{}}\n' >/tmp/legacy/host/inventory.json
if (cd /tmp/legacy && python3 -I /fixture/host.py verify 2>/tmp/reason); then exit 1; fi
grep -q 'Host inventory v1 predates withdrawal' /tmp/reason
echo 'Caddy TLS, process isolation, website, contact, admin, management and public routes passed.'
