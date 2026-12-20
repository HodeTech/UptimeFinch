#!/usr/bin/env bash
# Inside the network-disabled disposable CI container only.
set -euo pipefail
[[ "$(id -u)" != 0 && "$PWD" == /state ]]
(cd /package && sha256sum --strict --check SHA256SUMS)
umask 077
node /package/staging-capacity.mjs sample /state > sample.json
test -s sample.json
for round in 1 2; do
  node --disable-warning=ExperimentalWarning --max-old-space-size=256 /package/journey.mjs &
  server=$!
  node --disable-warning=ExperimentalWarning /package/journey-bulletin.mjs &
  bulletin=$!
  node --input-type=module <<'JS'
import {request} from 'node:http';
import {setTimeout as wait} from 'node:timers/promises';
import {existsSync,statSync} from 'node:fs';
import assert from 'node:assert/strict';
async function check(name,host,path,status,expected='') {
  const socketPath='/run/uptimefinch-journey/'+name+'.sock';
  for(let i=0;i<200 && !existsSync(socketPath);i++)await wait(100);
  assert.equal(statSync(socketPath).mode & 0o077,0);
  const response=await new Promise((resolve,reject)=>{
    const req=request({socketPath,path,headers:{host},agent:false},resolve);
    req.on('error',reject);
    req.setTimeout(3000,()=>req.destroy(new Error('timeout')));
    req.end();
  });
  assert.equal(response.statusCode,status);
  let body='';
  for await(const part of response)body+=part;
  assert.ok(body.includes(expected));
}
await check('management','localhost:8897','/signup?lang=tr&plan=scale',200,'Hesabınızı oluşturun');
await check('management','localhost:8897','/ui/portal.css',200,'.journey');
await check('management','other.test','/signin',403);
await check('workforce','127.0.0.1:8898','/staff/login',200,'Workforce sign-in');
await check('reader','unassigned.invalid','/',404);
await check('bulletin','unassigned.invalid','/',404);
JS
  kill -TERM "$server" "$bulletin"
  wait "$server"
  wait "$bulletin"
  test ! -e /run/uptimefinch-journey/management.sock
  test -s data/journey/operator-1.json
  test -s data/journey/customer/registry.sqlite
  if [[ "$round" == 1 ]]; then
    sha256sum data/journey/*.key data/journey/operator-*.json > before
  else
    sha256sum --quiet --check before
  fi
done
echo 'Private journey startup, host controls, assets and restart verified.'
