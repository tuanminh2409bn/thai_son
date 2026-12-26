import admin from '../../production-opening/admin.cjs'
import {sign} from '../cloud/r2.js'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const {api,pr}=admin
const data=await api('https://secretmanager.googleapis.com/v1/'+pr+'/secrets/THAISON_R2_READ/versions/latest:access')
const key=JSON.parse(Buffer.from(data.payload.data,'base64'))
const name=readFileSync('../r2-01/logs/upload.jsonl','utf8').split('\n').find(f=>f.startsWith('display/'))
const url=sign(key,name)
const origin='https://phanbonthaison.web.app'
const get=(link,origin)=>fetch(link,{headers:{origin},redirect:'error',signal:AbortSignal.timeout(15000)})
const ok=await get(url,origin)
assert.equal(ok.status,200)
assert.equal(ok.headers.get('access-control-allow-origin'),origin)
assert(Buffer.from(await ok.arrayBuffer()).equals(readFileSync('../anh-01/'+name)))
assert.equal((await get(url,'https://other.invalid')).headers.get('access-control-allow-origin'),null)
for(const [label,path] of [['unsigned',url.split('?')[0]],['expired',sign(key,name,'GET',new Date(Date.now()-600000))],['changed',url.replace('display/','originals/')]]){
 const r=await get(path,origin)
 console.log(label,r.status)
 assert([400,401,403].includes(r.status))
}
console.log('PASS read-only signing, CORS, exact bytes, denial')
