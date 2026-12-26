import {seed} from './sales.mjs'
import {serve,decode} from '../cloud/server.js'
import {Database} from '../cloud/core/database.js'
import {signIn,bootstrap,updateUser} from '../cloud/core/auth.js'
import {persist} from '../model.mjs'
import {gzipSync} from 'node:zlib'
import {randomUUID,createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {photos,version} from '../cloud/photos.js'
const source=JSON.parse(execFileSync('python3',['-I',process.env.READER],{env:{PATH:process.env.PATH,KV_LOCAL_PIPE:'1'},maxBuffer:32000000}))
const body=gzipSync(JSON.stringify(source))
const snap={body,hash:createHash('sha256').update(body).digest('hex')}
assert.throws(()=>decode({...snap,hash:'bad'}))
const store=new Map([['catalog/kv15122026',snap]])
function doc(path){return {path,id:path.split('/').at(-1),get:async()=>({exists:store.has(path),get:k=>store.get(path)[k],data:()=>store.get(path),id:path.split('/').at(-1)}),collection:k=>({doc:id=>doc(path+'/'+k+'/'+id)})}}
const tx={get:r=>r.get(),getAll:(...refs)=>Promise.all(refs.map(r=>r.get())),set:(r,v)=>store.set(r.path,v),delete:r=>store.delete(r.path)}
const db={doc,projectId:'kiotviet-thaison',runTransaction:f=>f(tx)}
const sql=new Database(':memory:'),password=randomUUID()
const token=await signIn(sql,{login:'giamdoc',password,code:bootstrap(sql),name:'Director'},true)
await updateUser(sql,token,{mode:'create',login:'finance',name:'Finance',password,role:'finance',scope:['A'],active:true,rev:0})
const fin=await signIn(sql,{login:'finance',password})
await updateUser(sql,token,{mode:'create',login:'limited',name:'Limited',password,role:'cashier',scope:['A'],disabled:['sell'],active:true,rev:0})
const limited=await signIn(sql,{login:'limited',password})
seed(sql,token)
persist(sql,tx,doc('thaiSon/production'),{revision:0,hashes:{}},new Map())
sql.close()
Object.assign(process.env,{GCLOUD_PROJECT:db.projectId,K_SERVICE:'thaisonproduction',FUNCTION_TARGET:'thaiSonProduction'})
let cookie='',actor='giamdoc'
async function call(path,status,input,origin='https://phanbonthaison.web.app'){
 let code=200,value
 await serve({path,body:input,rawBody:Buffer.alloc(1),method:input?'POST':'GET',headers:{origin,cookie,"x-actor":actor,'content-type':'application/json'}},{set(k,v){if(k==='Set-Cookie')cookie=v.split(';')[0]},status(n){code=n;return this},json(v){value=v}},db)
 assert.equal(code,status,path)
 return value
}
assert.equal(snap.hash,version)
const before=JSON.stringify([...store])
const key=Object.values(photos)[0][0]+'-144.webp'
const data={keys:[key],version}
process.env.THAISON_R2_READ=JSON.stringify({id:'a'.repeat(32),secret:'b'.repeat(64)})
await call('/photos',403,data)
cookie='__session='+limited
actor='limited'
assert.equal((await call('/workspace',200)).reference,null)
await call('/photos',403,data)
cookie='__session='+fin
await call('/photos',403,data)
actor='finance'
await call('/photos',403,data,'https://invalid.example')
await call('/photos',409,{...data,version:'old'})
await call('/photos',400,{version,keys:['originals/'+key.slice(0,64)]})
const ws=await call('/workspace',200)
assert.deepEqual(ws.reference.photos,photos)
assert.equal(ws.stockLocked,false)
assert(!('cost' in ws.products[0]))
assert((await call('/photos',200,data))[key].includes('X-Amz-Signature='))
assert.equal(JSON.stringify([...store]),before)
await call('/logout',200,{})
cookie='__session='+fin
await call('/photos',403,data)
console.log('PASS private URLs, exact snapshot, permission denial, no changes, revoked session')
