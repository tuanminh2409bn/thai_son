import {seed} from './sales.mjs'
import {serve,decode} from '../cloud/server.js'
import {Database} from '../cloud/core/database.js'
import {signIn,bootstrap,updateUser} from '../cloud/core/auth.js'
import {persist} from '../model.mjs'
import {gzipSync} from 'node:zlib'
import {randomUUID,createHash} from 'node:crypto'
import assert from 'node:assert/strict'
const body=gzipSync(JSON.stringify({headers:Object.fromEntries(Array.from({length:71},(_,i)=>[i,'field'])),rows:Array.from({length:5301},(_,i)=>({C:'P'+i,E:'Demo',K:'123.45',L:'-0.05'}))}))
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
await call('/state',403)
await call('/action',403,{type:'sell'})
await call('/import/check',403,{type:'import',warehouse:'A'})
await call('/setup',404,{})
await call('/login',403,{login:'giamdoc',password},'https://invalid.example')
cookie='__session='+fin
actor='finance'
const finData=await call('/state',200)
assert.equal(finData.products.length,5301)
const limited=await call('/detail',200,{code:'P1',version:finData.version})
assert(!('K' in limited.row))
await call('/users',403,{mode:'create'})
actor='giamdoc'
cookie=''
await call('/login',200,{login:'giamdoc',password})
const old=cookie
const state=await call('/workspace',200)
assert.equal(state.user.role,'admin')
// An empty ledger accepts opening balances, and refuses selling without valid lines or stock.
assert.equal(state.stockLocked,false)
await call('/action',400,{type:'sell',warehouse:'A',customer:'retail',key:randomUUID(),epoch:state.epoch})
console.log('PASS closed ledger')
