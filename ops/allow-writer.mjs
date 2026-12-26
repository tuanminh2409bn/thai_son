// Run only after the bucket-specific writer has been created and accepted.
import admin from '../../production-opening/admin.cjs'
import {sign} from '../cloud/r2.js'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
const {pr,sa,api}=admin
assert.equal(sa,'thaison-prod-runtime@kiotviet-thaison.iam.gserviceaccount.com')
const root='https://secretmanager.googleapis.com/v1/'+pr+'/secrets/THAISON_R2_WRITE'
const {payload}=await api(root+'/versions/1:access')
const credentials=JSON.parse(Buffer.from(payload.data,'base64'))
const name=readFileSync('../anh-01/SHA256','utf8').split('\n').find(x=>x.slice(66).startsWith('display/')).slice(66)
const body=readFileSync('../anh-01/'+name)
const request=(method,options={})=>fetch(sign(credentials,name,method),{method,redirect:'error',signal:AbortSignal.timeout(15000),...options})
async function verify(){
 const get=await request('GET')
 assert(get.ok&&Buffer.from(await get.arrayBuffer()).equals(body))
 return get.headers.get('etag')
}
const tag=await verify()
assert(tag)
const put=await request('PUT',{body,headers:{'If-None-Match':'*','Content-MD5':createHash('md5').update(body).digest('base64'),'Content-Type':'image/webp','Cache-Control':'private, no-store'}})
assert.equal(put.status,412)
assert.equal(await verify(),tag)
const policy=await api(root+':getIamPolicy')
const bindings=[{role:'roles/secretmanager.secretAccessor',members:['serviceAccount:'+sa]}]
if(!policy.bindings?.length){
 assert(policy.etag)
 await api(root+':setIamPolicy','POST',{policy:{...policy,bindings}})
}
assert.deepEqual((await api(root+':getIamPolicy')).bindings,bindings)
console.log('PASS writer, no overwrite, identical bytes, IAM runtime')
