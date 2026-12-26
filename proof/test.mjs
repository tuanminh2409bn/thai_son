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
await call('/state',403)
await call('/action',403,{type:'sell'})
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
assert.equal(state.events.length,4);assert.equal(state.stockLocked,false)
for(const type of ['import','unknown'])await call('/action',403,{type})
await call('/import/save',409,{type:'import',warehouse:'A',epoch:state.epoch,version:state.version,key:randomUUID(),rows:[]})
for(const role of ['keeper','cashier']){
 await call('/users',200,{mode:'create',role,login:role,name:'Test',password,scope:['A'],active:true})
 await call('/login',200,{login:role,password})
 actor=role
 const staff=await call('/workspace',200)
 assert.equal(staff.user.role,role)
 assert(!staff.users)
 await call('/users',403,{mode:'create'})
 await call('/action',403,{type:role==='keeper'?'sell':'branch',warehouse:'A',epoch:state.epoch,key:randomUUID()})
 const userCookie=cookie
 cookie=old;actor='giamdoc'
 await call('/users',200,{role,login:role,name:'Test',scope:[],active:false,rev:1})
 cookie=userCookie
 await call('/workspace',403)
 cookie=old
}
assert.equal((await call('/workspace',200)).events.length,4)
const action={type:'openShift',initial:100,warehouse:'A',epoch:state.epoch,key:randomUUID()}
const first=await call('/action',200,action)
assert.deepEqual(await call('/action',200,action),first)
await call('/action',409,{...action,initial:200})
assert.equal((await call('/workspace',200)).events.length,5)
const sale={type:'sell',customer:'retail',lines:[{sku:'TEST1',unit:'kg',qty:4,price:25000}],paid:100000,total:100000,warehouse:'A',epoch:state.epoch,key:randomUUID()}
await call('/action',403,{...sale,warehouse:'B'})
await call('/action',400,{...sale,lines:[{sku:'UNKNOWN',qty:1}]})
const receipt=await call('/action',200,sale)
assert.deepEqual(await call('/action',200,sale),receipt)
assert.equal((await call('/workspace',200)).stock.A.TEST1,1)
cookie='__session='+fin;actor='finance'
const financial=await call('/workspace',200)
assert(!financial.products.some(p=>'cost' in p))
assert(!financial.actions.includes('viewCost')&&financial.actions.includes('report'))
assert(!('cost' in financial.orders[0].lines[0])&&!('batches' in financial.orders[0].lines[0]))
await call('/action',403,{...sale,key:randomUUID()})
const page=await call('/page',200,{warehouse:'A',list:'goods',epoch:state.epoch,version:financial.version})
assert(!JSON.stringify(page).includes('12345'))
cookie=old;actor='giamdoc'
const data=await call('/state',200)
assert.equal(data.products.length,5301)
assert(!('K' in data.products[0]))
await call('/detail',409,{code:'P1'})
const result=await call('/detail',200,{code:'P1',version:data.version})
assert.equal(result.row.K,'123.45')
assert.equal(result.row.L,'-0.05')
await call('/logout',200,{})
cookie=old
await call('/state',403)
console.log('PASS isolated auth, role, stale version, sales, scope, costs, exact values and revocation')
