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
import {createRequire} from 'node:module'
const {Firestore}=createRequire(new URL('../cloud/package.json',import.meta.url))('@google-cloud/firestore')
const fs=new Firestore({projectId:'demo-thaison',host:'127.0.0.1:18519',ssl:false})
const prefix='runs/'+randomUUID()+'/'
const doc=p=>fs.doc(prefix+p)
const db={doc,projectId:'kiotviet-thaison',runTransaction:f=>fs.runTransaction(f)}
const tx=fs.batch()
tx.set(doc('catalog/kv15122026'),snap)
const sql=new Database(':memory:'),password=randomUUID()
const token=await signIn(sql,{login:'giamdoc',password,code:bootstrap(sql),name:'Director'},true)
await updateUser(sql,token,{mode:'create',login:'finance',name:'Finance',password,role:'finance',scope:['A'],active:true,rev:0})
const fin=await signIn(sql,{login:'finance',password})
await updateUser(sql,token,{mode:'create',login:'limited',name:'Limited',password,role:'cashier',scope:['A'],disabled:['sell'],active:true,rev:0})
const limited=await signIn(sql,{login:'limited',password})
await updateUser(sql,token,{mode:'create',login:'keeper',name:'Keeper',password,role:'keeper',scope:['A'],active:true,rev:0})
const keeper=await signIn(sql,{login:'keeper',password})
seed(sql,token)
persist(sql,tx,doc('thaiSon/production'),{revision:0,hashes:{}},new Map())
sql.close();await tx.commit()
Object.assign(process.env,{GCLOUD_PROJECT:db.projectId,K_SERVICE:'thaisonproduction',FUNCTION_TARGET:'thaiSonProduction'})
let cookie='',actor='giamdoc'
async function call(path,status,input,origin='https://phanbonthaison.web.app'){
 let code=200,value
 await serve({path,body:input,rawBody:Buffer.alloc(1),method:input?'POST':'GET',headers:{origin,cookie,"x-actor":actor,'content-type':'application/json'}},{set(k,v){if(k==='Set-Cookie')cookie=v.split(';')[0]},status(n){code=n;return this},json(v){value=v}},db)
 if(status===0)return code;assert.equal(code,status,path+' '+(value.error||''))
 return value
}
assert.equal(snap.hash,version)
const before=(await doc('thaiSon/production').get()).data()
const objects=new Map()
let fail=true,revoke=false
global.fetch=async(url,o)=>{
 const path=new URL(url).pathname
 if(o.method==='PUT'){
  assert.equal(o.headers['If-None-Match'],'*')
  if(fail&&path.endsWith('-960.webp'))return new Response('',{status:503})
  if(objects.has(path))return new Response('',{status:412})
  objects.set(path,{body:o.body,type:o.headers['Content-Type']})
  return new Response('')
 }
 if(revoke&&path.endsWith('-960.webp')){
  revoke=false
  await call('/logout',200,{})
 }
 const {body,type}=objects.get(path)
 return new Response(body,{headers:{'Content-Type':type}})
}
process.env.THAISON_R2_WRITE=process.env.THAISON_R2_READ=JSON.stringify({id:'a'.repeat(32),secret:'b'.repeat(64)})
const sharp=createRequire(new URL('../cloud/package.json',import.meta.url))('sharp')
const make=async background=>(await sharp({create:{width:100,height:100,channels:3,background}}).png().toBuffer()).toString('base64')
const code=source.rows.find(x=>!photos[x.C]).C
const base={code,version},input={...base,rev:0,image:await make('blue')},edit='/photo-edit'
await call(edit,403,input)
actor='finance';cookie='__session='+fin
assert.equal((await call('/detail',200,base)).album.editable,false)
await call(edit,403,input)
actor='keeper'
await call(edit,403,input)
cookie='__session='+keeper
assert.equal((await call('/detail',200,base)).album.editable,true)
await call(edit,404,{...input,code:'no-such-sku-test'})
await call(edit,409,{...input,version:'old'})
await call(edit,400,{...input,image:'YWJj'})
await call(edit,503,input)
assert.equal((await call('/detail',200,base)).album.rev,0)
assert.equal(objects.size,2)
fail=false
const first=await call(edit,200,input)
assert.equal(first.rev,1)
assert.deepEqual(await call(edit,200,input),first)
assert.equal(objects.size,3)
assert.deepEqual((await call('/workspace',200)).reference.photos[code],first.ids)
await call('/photos',200,{version,keys:[first.ids[0]+'-144.webp']})
actor='giamdoc';cookie='__session='+token
await call(edit,400,{...base,rev:1,cover:'f'.repeat(64)})
await call(edit,200,{...input,rev:1,image:await make('red')})
const third=await call(edit,200,{...input,rev:2,image:await make('green')})
const statuses=await Promise.all(third.ids.slice(1).map(cover=>call(edit,0,{...base,cover,rev:3})))
assert.deepEqual(statuses.sort(),[200,409])
const final=(await call('/detail',200,base)).album
assert.equal(final.rev,4)
assert.deepEqual(new Set(final.ids),new Set(third.ids))
assert.deepEqual((await call('/workspace',200)).reference.photos[code],final.ids)
const history=await doc('photoAlbums/'+version+'/items/'+createHash('sha256').update(code).digest('hex')).collection('history').get()
assert.equal(history.size,4)
assert.deepEqual(history.docs.map(d=>d.get('actor')),['keeper','giamdoc','giamdoc','giamdoc'])
assert.deepEqual((await doc('thaiSon/production').get()).data(),before)
actor='keeper';cookie='__session='+keeper
revoke=true
await call(edit,403,{...input,rev:4,image:await make('purple')})
assert(!revoke)
actor='giamdoc';cookie='__session='+token
assert.deepEqual((await call('/detail',200,base)).album,final)
assert.equal((await doc('photoAlbums/'+version).get()).get('seq'),4)
await call('/logout',200,{})
cookie='__session='+token
await call(edit,403,input)
await fs.terminate()
console.log('PASS emulator, deny, partial write, retry, dedup, contention, history, unchanged ledger, revocation during upload, logout')
