import {serve,decode} from '../cloud/server.js'
import {Database} from '../cloud/core/database.js'
import {signIn,bootstrap,updateUser} from '../cloud/core/auth.js'
import {persist} from '../model.mjs'
import {gzipSync} from 'node:zlib'
import {randomUUID,createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {version} from '../cloud/photos.js'
const source=JSON.parse(execFileSync('python3',['-I',process.env.READER],{env:{PATH:process.env.PATH,KV_LOCAL_PIPE:'1'},maxBuffer:32000000}))
const body=gzipSync(JSON.stringify(source))
const snap={body,hash:createHash('sha256').update(body).digest('hex')}
assert.throws(()=>decode({...snap,hash:'bad'}))
import {createRequire} from 'node:module'
const {Firestore}=createRequire(new URL('../cloud/package.json',import.meta.url))('@google-cloud/firestore')
assert(!process.env.FIRESTORE_EMULATOR_HOST,'Use the fixed local emulator only')
assert(!process.env.THAISON_R2_READ&&!process.env.THAISON_R2_WRITE,'Run without R2 credentials')
const fs=new Firestore({projectId:'demo-thaison',host:'127.0.0.1:18528',ssl:false})
const prefix='runs/'+randomUUID()+'/'
const doc=p=>fs.doc(prefix+p)
const db={doc,projectId:'kiotviet-thaison',runTransaction:f=>fs.runTransaction(f)}
assert.equal(snap.hash,version)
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
import {Store} from '../cloud/core/store.js'
import {verifyImage} from '../cloud/book.js'
await updateUser(sql,token,{mode:'create',login:'blocked',name:'Blocked',password,role:'keeper',scope:['A'],disabled:['purchase'],active:true,rev:0})
const blocked=await signIn(sql,{login:'blocked',password})
const second=await signIn(sql,{login:'giamdoc',password})
const epoch=sql.one('select epoch from meta').epoch
const action=(type,data)=>({type,warehouse:'A',epoch,key:randomUUID(),...data})
const commit=a=>new Store(sql).commit(token,a)
const old=[1337,1382].map(n=>source.rows[n-2])
// Synthetic balances, prices and partner. Never seed stock from the workbook.
for(const r of old){
 const unit=r.Q.toLowerCase()
 commit(action('catalog',{kind:'product',id:r.C,name:'Test',unit,group:'Test',brand:'',low:0,price:25000,cost:10000,active:true,rev:0}))
 commit(action('count',{sku:r.C,unit,qty:5,before:0,version:sql.one('select max(seq) n from events').n,reason:'Tồn đầu kỳ kho A · KiotViet 15/12/2026'}))
}
commit(action('catalog',{kind:'supplier',id:'TEST',name:'Test',phone:'',area:'',owner:'',active:true,rev:0}))
if(!process.argv.includes('--preview'))commit(action('catalog',{kind:'product',id:'NO_SOURCE',name:'Test',unit:'kg',group:'Test',brand:'',low:0,price:1,cost:1,active:true,rev:0}))
persist(sql,tx,doc('thaiSon/production'),{revision:0,hashes:{}},new Map())
sql.close();await tx.commit()
Object.assign(process.env,{GCLOUD_PROJECT:db.projectId,K_SERVICE:'thaisonproduction',FUNCTION_TARGET:'thaiSonProduction'})
const site='https://phanbonthaison.web.app'
async function call(path,status,input,session=token,actor='giamdoc',local=true){
 let code=200,value
 await serve({path,body:input,rawBody:Buffer.from(JSON.stringify(input??{})),method:input?'POST':'GET',
 headers:{origin:site,cookie:'__session='+session,'x-actor':actor,'content-type':'application/json'}},
 {set(){},status(n){code=n;return this},json(v){value=v}},db,local)
 if(!status)return code
 assert.equal(code,status,path+' '+(value?.error??code))
 return value
}
const state=(session,actor)=>call('/workspace',200,undefined,session,actor)
const save=(a,status=200,...args)=>call('/action',status,a,...args)
const row=source.rows.find((r,i)=>r.W==='1'&&!r.R&&r.Q?.toLowerCase()==='chai'&&+r.L>0&&![784,785,1470].includes(i+2))
const sku=row.C,unit='chai'

export {db,fs,doc,site,password,blocked,save,state,action,token,second,keeper,limited,fin,old,sku,unit,source,assert,verifyImage}
