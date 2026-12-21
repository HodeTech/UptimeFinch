#!/bin/bash
# Offline Docker rehearsal. Distinct service IDs and Unix group permissions match the units.
set -euo pipefail
[[ $EUID == 0 && -e /.dockerenv && -r /fixture/check-edge.sh && -x /caddy && -w /recovery ]]
[[ $(ls /sys/class/net) == lo ]]
for path in /run /tmp /var/lib; do
  [[ $(findmnt -n -o FSTYPE --mountpoint "$path") == tmpfs ]]
done
cd /opt/uptimefinch/current
export UF_JOURNAL=/var/lib/uf-journal UF_CONTROL=/tmp/controls UF_PUBLIC=/tmp/public STATE_DIRECTORY=/var/lib/uf-writer
mkdir /tmp/controls
touch /tmp/controls/initialize /tmp/controls/hold
install -d -o 1201 -g 1301 -m 0750 /run/uf-writer /run/uf-withdrawal
install -d -o 1202 -g 1302 -m 0750 /run/uf-reader
install -d -o 1201 -g 1301 -m 0700 /run/uf-subscriber /tmp/credentials /var/lib/uf-writer /var/lib/uf-journal
install -d -o 1201 -g 1303 -m 2750 /tmp/public
install -d -o 1203 -g 1203 -m 0700 /tmp/edge
printf '["status.example.com","status.example.net"]\n' >/tmp/hosts.json
cp /tmp/hosts.json /tmp/credentials/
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
writeFileSync('/tmp/credentials/production.json',JSON.stringify({subscribers:{mode:'qualification',account:'sandbox',region:'eu',key:key(),callback:key(),daily:100,rate:4,from:'updates@alerts.uptimefinch.com',recipients:[createHash('sha256').update('reader@example.invalid').digest('hex')]},secret:key(),mailKey:'re_'+key(),from:'mail@uptimefinch.com',staff:[{identity:'operator',certificate:process.env.FINGERPRINT,name:'Operator',email:'op@example.test',roles:['sales','support','integrations','operations','review'],factor:'A'.repeat(32)},{identity:'peer',certificate:'b'.repeat(64),name:'Peer',email:'peer@example.test',roles:['review','operations'],factor:'B'.repeat(32)}]}));
writeFileSync('/tmp/public/status.example.com.json',JSON.stringify({host:'status.example.com',title:'Offline',version:1,color:'forest',primary:'fr',languages:['fr'],services:['API'],items:[],expires:Date.now()+60000}));
JS
chown 1201:1303 /tmp/public/status.example.com.json
chmod 0640 /tmp/public/status.example.com.json
printf '{\n local_certs\n skip_install_trust\n admin off\n https_port 9443\n http_port 9080\n}\n' >/tmp/Caddyfile
sed 's|/etc/uptimefinch/staff-ca.pem|/tmp/staff-ca.pem|' /edge.caddy >> /tmp/Caddyfile
if printf '{}' | python3 -I /fixture/check-admin.py 2>/dev/null; then exit 1; fi
HOME=/tmp/edge XDG_DATA_HOME=/tmp/edge setpriv --reuid=1203 --regid=1203 --groups=1301,1302 \
  /caddy adapt --config /tmp/Caddyfile --validate 2>/tmp/adapt.log | python3 -I /fixture/check-admin.py

umask 077
RUNTIME_DIRECTORY=/run/uf-writer CREDENTIALS_DIRECTORY=/tmp/credentials setpriv --reuid=1201 --regid=1301 --groups=1303 node writer.mjs > /tmp/writer.log 2>&1 &
writer=$!
RUNTIME_DIRECTORY=/run/uf-withdrawal CREDENTIALS_DIRECTORY=/tmp setpriv --reuid=1201 --regid=1301 --clear-groups node withdrawal.mjs >/tmp/removal.log 2>&1 &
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
trap 'tail -n 8 /tmp/{writer,reader,edge}.log >&2' ERR
# Trust just this disposable instance's CA. Include the runtime listener check.
ca=/tmp/edge/caddy/pki/authorities/local/root.crt
openssl verify -CAfile "$ca" "$ca"
/caddy adapt --config /tmp/Caddyfile 2>/tmp/adapt.log >/tmp/edge.json
python3 -I /fixture/check-admin.py </tmp/edge.json
python3 -I - <<'LIMIT'
import json
with open("/tmp/edge.json") as config:
    assert json.dumps(json.load(config)).count('"max_size": 180000') == 5
LIMIT
if curl -qsS --http1.1 --max-time 5 --tlsv1.3 --connect-to admin.uptimefinch.com:443:127.0.0.1:9443 \
  --cacert "$ca" -H "X-UF-Client: $fingerprint" https://admin.uptimefinch.com/signin -o /tmp/result 2>/tmp/denial; then
  echo 'Client certificate required' >&2
  exit 1
fi
grep -qi 'certificate required' /tmp/denial
rm /tmp/controls/hold /tmp/controls/initialize
fetch management.uptimefinch.com /signin
grep -q 'Welcome back' /tmp/result
fetch admin.uptimefinch.com /signin
grep -q 'Staff sign-in' /tmp/result
for host in management.uptimefinch.com admin.uptimefinch.com uptimefinch.com; do
  fetch "$host" /ui/portal.css -D /tmp/headers
  grep -qi '^content-type: text/css' /tmp/headers
  grep -qi '^x-content-type-options: nosniff' /tmp/headers
  [[ -s /tmp/result ]]
  fetch "$host" /ui/logo.svg
  grep -q '<svg' /tmp/result
done
head -c 200000 /dev/zero >/tmp/large
code=$(curl -qsS --max-time 5 --connect-to uptimefinch.com:443:127.0.0.1:9443 --cacert "$ca" \
  https://uptimefinch.com/contact -H 'Origin: https://uptimefinch.com' --data-binary @/tmp/large -o /tmp/result -w '%{http_code}')
[[ $code == 413 ]]
fetch uptimefinch.com /contact.html
grep -q '/contact?lang=' /tmp/result
fetch status.example.com /
grep -q 'État des services' /tmp/result
# This recipient has no enrollment. The writer must not queue a message.
fetch admin.uptimefinch.com /access -H 'Origin: https://admin.uptimefinch.com' -d 'email=unknown%40example.test'
grep -q 'Check your email' /tmp/result
# Only the operator identified by the TLS client certificate can receive a challenge.
for email in op peer; do
  fetch admin.uptimefinch.com /access -H 'Origin: https://admin.uptimefinch.com' \
    -H "X-UF-Client: $(printf 'b%.0s' {1..64})" -d "email=$email%40example.test"
done
fetch uptimefinch.com /contact -H 'Origin: https://uptimefinch.com' -d 'email=visitor%40example.test&message=Local+delivery+check&website=&plan=team&subject=plans'
grep -q 'Message received' /tmp/result
cp "$ca" /tmp/uf-ca
chmod 0644 /tmp/uf-ca
subscriber_test() {
 setpriv --reuid=1201 --regid=1301 --groups=1303 node --disable-warning=ExperimentalWarning /fixture/check-subscriptions.mjs "$@"
}
subscriber_test
# Exercise the online copy with the real writer, then repeat after WAL shutdown.
mkdir -m 0700 /tmp/db-copy
(
  cd /tmp/db-copy
  if python3 -I /fixture/snapshot.py unused 2>/dev/null; then exit 1; fi
  [[ ! -e unused && ! -e platform.sqlite ]]
  python3 -I /fixture/snapshot.py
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
subscriber_test --stopped
if grep -Eq 'reader@example.invalid|proof=[0-9a-f]{64}' /tmp/{writer,reader,removal,edge}.log; then exit 1; fi
bash /fixture/check-recovery.sh
code=$(curl -qs --cert /tmp/client.pem --key /tmp/client.key --max-time 5 --connect-to admin.uptimefinch.com:443:127.0.0.1:9443 --cacert /tmp/edge/caddy/pki/authorities/local/root.crt 'https://admin.uptimefinch.com/signin?ticket=PRIVATE_VALUE' -o /tmp/result -w '%{http_code}')
[[ $code == 502 ]]
if grep -q PRIVATE_VALUE /tmp/edge.log; then exit 1; fi
echo 'Caddy TLS, process isolation, website, contact, admin, management and public routes passed.'
