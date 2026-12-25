#!/usr/bin/env bash
# Inside the network-disabled disposable CI container only.
set -euo pipefail
[[ "$(id -u)" != 0 && "$PWD" == /state ]]
(cd /package && sha256sum --strict --check SHA256SUMS && [[ $(find . -mindepth 1 | wc -l) -eq $(($(wc -l <SHA256SUMS)+1)) ]])
umask 077
node /package/staging-capacity.mjs sample /state > sample.json
[[ -s sample.json ]]
fixture=f-00000000000000000000000000000001
mkdir -p data/journey/customer/bulletin/public
reader=(node --disable-warning=ExperimentalWarning --max-old-space-size=64 --permission
  --allow-fs-read=/state/data/journey/customer/bulletin/public
  --allow-fs-read=/package/journey-bulletin.mjs)
"${reader[@]}" /package/journey-bulletin.mjs &
bulletin=$!
for round in 1 2; do
  node --disable-warning=ExperimentalWarning --max-old-space-size=256 /package/journey.mjs &
  server=$!
  ROUND="$round" node --input-type=module <<'JS'
import {request} from 'node:http';
import {setTimeout as wait} from 'node:timers/promises';
import {existsSync,statSync} from 'node:fs';
import assert from 'node:assert/strict';
async function check(name,host,path,status,expected='',data) {
  const socketPath='/run/uptimefinch-journey'+(name==='bulletin'?'-bulletin':'')+'/'+name+'.sock';
  for(let i=0;i<200 && !existsSync(socketPath);i++)await wait(100);
  assert.equal(statSync(socketPath).mode & 0o077,0);
  const attempt=()=>new Promise((resolve,reject)=>{
    const headers={host,'x-real-ip':'192.0.2.1'};
    if(data)Object.assign(headers,{'content-type':'application/x-www-form-urlencoded',origin:'http://'+host});
    const req=request({socketPath,path,method:data?'POST':'GET',headers,agent:false},resolve);
    req.on('error',reject);
    req.setTimeout(3000,()=>req.destroy(new Error('timeout')));
    req.end(data);
  });
  let response;
  for(let i=0;i<30;i++) {
    try { response=await attempt(); break; }
    catch(error) {
      if (!['ENOENT','ECONNREFUSED'].includes(error.code) || i===29) throw error;
      await wait(100);
    }
  }
  assert.equal(response.statusCode,status);
  let body='';
  for await(const part of response)body+=part;
  assert.ok(body.includes(expected));
}
await check('management','localhost:8897','/signup?lang=tr&plan=scale',200,'Hesabınızı oluşturun');
await check('management','localhost:8897','/signin',422,'','email=preview%40example.test');
const {readFileSync}=await import('node:fs');
for(const transport of ['tcp','tcp6']){
  const table=readFileSync('/proc/net/'+transport,'utf8');
  assert.doesNotMatch(table,/\s[0-9A-F]+:22C[1-4]\s[0-9A-F]+:0000 0A /u);
}
await check('management','localhost:8897','/ui/portal.css',200,'.journey');
await check('management','other.test','/signin',403);
await check('workforce','127.0.0.1:8898','/staff/login',200,'Workforce sign-in');
await check('reader','unassigned.invalid','/',404);
await check('bulletin','unassigned.invalid','/',404);
if (process.env.ROUND==='2') await check('bulletin','env-f-00000000000000000000000000000001-bulletin.localhost:8900','/',200,'Independent status bulletin');
JS
  kill -TERM "$server"
  wait "$server"
  [[ ! -e /run/uptimefinch-journey/management.sock ]]
  [[ -s data/journey/operator-1.json ]]
  "${reader[@]}" --input-type=module -e '
    import { readFileSync } from "node:fs";
    import assert from "node:assert/strict";
    assert.throws(() => readFileSync("data/journey/operator-1.json"), {code:"ERR_ACCESS_DENIED"});
    assert.throws(() => readFileSync("data/journey/customer/registry.sqlite"), {code:"ERR_ACCESS_DENIED"});'
  [[ -s data/journey/customer/registry.sqlite ]]
  if [[ "$round" == 1 ]]; then
    node --disable-warning=ExperimentalWarning /package/journey-bulletin.mjs enroll "$fixture" >/dev/null
    sha256sum data/journey/*.key data/journey/operator-*.json > before
  else
    sha256sum --quiet --check before
  fi
done
node --disable-warning=ExperimentalWarning /package/journey-bulletin.mjs withdraw "$fixture" >/dev/null
node --input-type=module <<'JS'
import { get } from 'node:http';
import assert from 'node:assert/strict';
const socketPath='/run/uptimefinch-journey-bulletin/bulletin.sock';
const host='env-f-00000000000000000000000000000001-bulletin.localhost:8900';
const res=await new Promise((resolve,reject)=>get({socketPath,headers:{host,'x-real-ip':'192.0.2.1'},agent:false},resolve).on('error',reject));
assert.equal(res.statusCode,200);
assert.equal(res.headers['x-uptimefinch-withdrawn'],'true');
assert.equal(res.headers['x-uptimefinch-main'],undefined);
res.resume();
JS
kill -TERM "$bulletin"
wait "$bulletin"
echo 'Private journey startup, host controls, assets and restart verified.'
