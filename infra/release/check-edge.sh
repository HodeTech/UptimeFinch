#!/bin/bash
# Offline Docker rehearsal. Distinct service IDs and Unix group permissions match the units.
set -euo pipefail
cd /opt/uptimefinch/current
export UF_CONTROL=/tmp/controls UF_PUBLIC=/tmp/public STATE_DIRECTORY=/var/lib/uf-writer
mkdir /tmp/controls
touch /tmp/controls/initialize /tmp/controls/hold
install -d -o 1201 -g 1301 -m 0750 /run/uf-writer
install -d -o 1202 -g 1302 -m 0750 /run/uf-reader
install -d -o 1201 -g 1301 -m 0700 /tmp/credentials /var/lib/uf-writer
install -d -o 1201 -g 1303 -m 2750 /tmp/public
install -d -o 1203 -g 1203 -m 0700 /tmp/edge
printf '["status.example.com"]\n' >/tmp/hosts.json
cp /tmp/hosts.json /tmp/credentials/
node --input-type=module <<'JS'
import {randomBytes} from 'node:crypto';
import {writeFileSync} from 'node:fs';
const key=()=>randomBytes(32).toString('base64url');
writeFileSync('/tmp/credentials/production.json',JSON.stringify({secret:key(),mailKey:'re_'+key(),from:'mail@uptimefinch.com',staff:[{name:'Operator',email:'op@example.test',roles:['sales','support','integrations','operations','review'],factor:'A'.repeat(32)}]}));
writeFileSync('/tmp/public/status.example.com.json',JSON.stringify({host:'status.example.com',title:'Offline',color:'forest',primary:'fr',languages:['fr'],services:['API'],items:[],expires:Date.now()+60000}));
JS
chown 1201:1303 /tmp/public/status.example.com.json
chmod 0640 /tmp/public/status.example.com.json
printf '{\n local_certs\n skip_install_trust\n admin off\n https_port 9443\n http_port 9080\n}\n' >/tmp/Caddyfile
cat /edge.caddy >> /tmp/Caddyfile
umask 077
RUNTIME_DIRECTORY=/run/uf-writer CREDENTIALS_DIRECTORY=/tmp/credentials setpriv --reuid=1201 --regid=1301 --groups=1303 node writer.mjs > /tmp/writer.log 2>&1 &
writer=$!
RUNTIME_DIRECTORY=/run/uf-reader CREDENTIALS_DIRECTORY=/tmp setpriv --reuid=1202 --regid=1302 --groups=1303 node reader.mjs > /tmp/reader.log 2>&1 &
reader=$!
HOME=/tmp/edge XDG_DATA_HOME=/tmp/edge setpriv --reuid=1203 --regid=1203 --groups=1301,1302 /caddy run --config /tmp/Caddyfile > /tmp/edge.log 2>&1 &
proxy=$!
trap 'kill "$writer" "$reader" "$proxy" 2>/dev/null || true' EXIT
fetch() {
  local host=$1 path=$2
  shift 2
  curl -qfsS --max-time 3 --connect-to "$host:443:127.0.0.1:9443" --cacert /tmp/edge/caddy/pki/authorities/local/root.crt "https://$host$path" "$@" -o /tmp/result
}
for ((i=0;i<40;i++)); do
  if fetch management.uptimefinch.com /signin 2>/dev/null; then break; fi
  sleep .25
done
trap 'tail -n 8 /tmp/{writer,reader,edge}.log >&2' ERR
rm /tmp/controls/hold /tmp/controls/initialize
fetch management.uptimefinch.com /signin
grep -q 'Welcome back' /tmp/result
fetch admin.uptimefinch.com /signin
grep -q 'Staff sign-in' /tmp/result
fetch uptimefinch.com /contact.html
grep -q '/contact?lang=' /tmp/result
fetch status.example.com /
grep -q 'État des services' /tmp/result
# This recipient has no enrollment. The writer must not queue a message.
fetch admin.uptimefinch.com /access -H 'Origin: https://admin.uptimefinch.com' -d 'email=unknown%40example.test'
grep -q 'Check your email' /tmp/result
fetch uptimefinch.com /contact -H 'Origin: https://uptimefinch.com' -d 'email=visitor%40example.test&message=Local+delivery+check&website=&plan=team&subject=plans'
grep -q 'Message received' /tmp/result
mkdir -m 0700 /tmp/db-copy
(
  cd /tmp/db-copy
  if python3 -I /fixture/snapshot.py unused 2>/dev/null; then exit 1; fi
  [[ ! -e unused && ! -e platform.sqlite ]]
  python3 -I /fixture/snapshot.py
  if python3 -I /fixture/snapshot.py 2>/dev/null; then exit 1; fi
  python3 -I /fixture/recover.py
  if python3 -I /fixture/recover.py 2>/dev/null; then exit 1; fi
)
python3 - <<'CHECK_COPY'
import sqlite3
db=sqlite3.connect('/tmp/db-copy/prepared/platform.sqlite')
assert db.execute("SELECT count(*) FROM challenges").fetchone()==(0,)
assert db.execute("SELECT count(*) FROM contacts").fetchone()==(1,)
assert db.execute("SELECT count(*) FROM letters WHERE state='queued'").fetchone()==(0,)
assert db.execute("SELECT count(*) FROM events WHERE action='restore'").fetchone()==(1,)
CHECK_COPY
cp /tmp/db-copy/prepared/platform.sqlite /recovery/database
kill "$writer"
wait "$writer"
code=$(curl -qs --max-time 5 --connect-to admin.uptimefinch.com:443:127.0.0.1:9443 --cacert /tmp/edge/caddy/pki/authorities/local/root.crt 'https://admin.uptimefinch.com/signin?ticket=PRIVATE_VALUE' -o /tmp/result -w '%{http_code}')
[[ $code == 502 ]]
if grep -q PRIVATE_VALUE /tmp/edge.log; then exit 1; fi
echo 'Caddy TLS, process isolation, website, contact, admin, management and public routes passed.'
