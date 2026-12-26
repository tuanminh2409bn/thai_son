// Read-only rehearsal of the schema 4/5 -> schema 6 upgrade, unlocked multi-warehouse/branch,
// cash categories + P&L, staff + attendance + payroll, print/VietQR settings, and monthly
// period closing on a fresh copy of the live Production book.
// Reads Production with GET requests only, then runs everything on the local Firestore emulator.
// Prints counts and pass/fail only. Never prints names, cookies or page contents.
import admin from '../../production-opening/admin.cjs'
import {temporary} from '../cloud/capacity.js'
import {serve,decode} from '../cloud/server.js'
import {verifyImage,verifyFullBook} from '../cloud/book.js'
import {vnDate} from '../public/reports.js'
import {gzipSync} from 'node:zlib'
import {randomUUID,randomBytes,createHash} from 'node:crypto'
import {createRequire} from 'node:module'
import assert from 'node:assert/strict'

assert(!process.env.FIRESTORE_EMULATOR_HOST&&!process.env.THAISON_R2_READ&&!process.env.THAISON_R2_WRITE)
const hash=b=>createHash('sha256').update(b).digest('hex')
function unpack(x){
 if(x.mapValue)return Object.fromEntries(Object.entries(x.mapValue.fields||{}).map(([k,v])=>[k,unpack(v)]))
 if(x.bytesValue)return Buffer.from(x.bytesValue,'base64')
 if(x.integerValue)return Number(x.integerValue)
 if(typeof x.stringValue==='string')return x.stringValue
 if(typeof x.booleanValue==='boolean')return x.booleanValue
 throw Error('unexpected field')
}
const rootUrl=admin.base+'/databases/'+admin.db+'/documents'
const bookUrl=rootUrl+'/thaiSon/production'
const [r,c]=await Promise.all([admin.api(bookUrl),admin.api(rootUrl+'/catalog/kv15122026')])
const liveM=unpack({mapValue:r}),liveSnap=unpack({mapValue:c}),liveCat=decode(liveSnap)
assert([3,4,5,6].includes(liveM.schema))
const livePages=new Map(await Promise.all(Object.keys(liveM.hashes).map(async k=>[k,unpack((await admin.api(bookUrl+'/pages/'+k)).fields.body)])))

const {Firestore}=createRequire(new URL('../cloud/package.json',import.meta.url))('@google-cloud/firestore')
const fs=new Firestore({projectId:'demo-thaison',host:'127.0.0.1:18528',ssl:false})
const prefix='rehearsal/'+randomUUID()+'/'
const doc=p=>fs.doc(prefix+p)
const db={doc,projectId:'kiotviet-thaison',runTransaction:f=>fs.runTransaction(f)}

const pages=new Map([...livePages].filter(([k])=>!temporary(k)))
const token=randomBytes(32).toString('hex')
pages.set('sessions-0',gzipSync(JSON.stringify([createHash('sha256').update(token).digest('hex'),'giamdoc',Date.now()+3600000])))
const manifest={...liveM,previews:{},hashes:Object.fromEntries([...pages].map(([k,v])=>[k,hash(v)]))}
await verifyImage(manifest,pages)

const batch=fs.batch()
batch.set(doc('catalog/kv15122026'),liveSnap)
batch.set(doc('thaiSon/production'),manifest)
for(const [k,body] of pages)batch.set(doc('thaiSon/production').collection('pages').doc(k),{body})
await batch.commit()
Object.assign(process.env,{GCLOUD_PROJECT:db.projectId,K_SERVICE:'thaisonproduction',FUNCTION_TARGET:'thaiSonProduction'})

async function call(path,input){
 let code=200,value
 await serve({path,body:input,rawBody:Buffer.from(JSON.stringify(input??{})),method:input?'POST':'GET',
  headers:{origin:'https://phanbonthaison.web.app',cookie:'__session='+token,'x-actor':'giamdoc','content-type':'application/json'}},
  {set(){},status(n){code=n;return this},json(v){value=v}},db)
 return {code,value}
}

const before=await call('/workspace')
assert.equal(before.code,200,before.value?.error)
assert.equal(before.value.branchList.length,2)
assert.equal(before.value.cashTypes.length,13)
assert(!Object.hasOwn(before.value.roleOptions??{},'manager'))
const opened=before.value.products.filter(p=>before.value.stock.A[p.sku]>0)
const summary={schemaBefore:liveM.schema,revisionBefore:liveM.revision,pages:pages.size,products:before.value.products.length,
 withStock:opened.length,orders:before.value.orders.length,purchases:before.value.purchases.length,stockLocked:before.value.stockLocked}
const key=()=>randomUUID(),epoch=before.value.epoch

// 1. Create Branch 3 and Warehouse B on Branch 3
assert.equal((await call('/action',{type:'branch',warehouse:'A',epoch,key:key(),name:'Chi nhánh thử nghiệm',active:true,rev:0})).code,200)
assert.equal((await call('/action',{type:'warehouse',warehouse:'A',epoch,key:key(),id:'B',name:'Kho B',branch:3,active:true,rev:0})).code,200)

// 2. Open a KiotViet conversion product directly at Kho B
const rows=liveCat.rows
const base=rows.find((r,i)=>![784,785,1470].includes(i+2)&&r.A==='Hàng hóa'&&r.Z==='1'&&r.AA==='1'&&!r.AE&&!r.R&&!r.U&&r.S==='1'&&r.W==='1'&&rows.some(c=>c.R===r.C)&&!before.value.products.some(x=>x.sku===r.C))
const unit=base.Q.toLowerCase(),conv=rows.find(c=>c.R===base.C)
assert.equal((await call('/action',{type:'stockOpening',warehouse:'B',epoch,key:key(),lines:[{sku:base.C,unit:conv.Q.toLowerCase(),qty:2,cost:1000,lot:'REHEARSAL',expiry:'2099-01-01',price:1000}]})).code,200)

// 3. Transfer 1 thùng from Kho B -> Kho A and receive at Kho A
const tr=await call('/action',{type:'transfer',warehouse:'B',epoch,key:key(),to:'A',sku:base.C,unit:conv.Q.toLowerCase(),qty:1,lot:'REHEARSAL'})
assert.equal(tr.code,200,tr.value?.error)
assert.equal((await call('/action',{type:'receive',warehouse:'A',epoch,key:key(),ref:tr.value.id,qty:1,before:0,reason:''})).code,200)

// 4. Branch 3 special price -> sell at Kho B at special price, sell at Kho A at base price
assert.equal((await call('/action',{type:'special',warehouse:'A',epoch,key:key(),sku:base.C,branch:3,start:before.value.businessDate,end:'2099-12-31',price:900})).code,200)
const sellB=await call('/action',{type:'sell',warehouse:'B',epoch,key:key(),customer:'retail',lines:[{sku:base.C,unit,qty:1}],total:900,paid:900})
assert.equal(sellB.code,200,sellB.value?.error)
const sellA=await call('/action',{type:'sell',warehouse:'A',epoch,key:key(),customer:'retail',lines:[{sku:base.C,unit,qty:1}],total:1000,paid:1000})
assert.equal(sellA.code,200,sellA.value?.error)

// 5. Old products at Kho A still sell cleanly
if(opened.length){
 const p=opened[0]
 assert.equal((await call('/action',{type:'sell',warehouse:'A',epoch,key:key(),customer:'retail',lines:[{sku:p.sku,unit:p.unit,qty:1}],total:p.price,paid:p.price})).code,200)
}

// 6. Schema-6 features: staff, past-month attendance & payroll, categorized expense, P&L, print/QR settings, period close
const nowDate=vnDate(Date.now())
const [yy,mm]=nowDate.slice(0,7).split('-').map(Number)
const prevMonth=mm===1?(yy-1)+'-12':yy+'-'+String(mm-1).padStart(2,'0')
const at=(h)=>new Date(Date.parse(prevMonth+'-10T00:00:00+07:00')+h*3600000).toISOString()
assert.equal((await call('/action',{type:'staff',warehouse:'A',epoch,key:key(),name:'Nhân viên thử',phone:'',branch:1,login:null,pay:'day',rate:300000,standard:26,allowance:0,commission:{rate:0,groups:{}},active:true,rev:0})).code,200)
assert.equal((await call('/action',{type:'attendance',warehouse:'A',epoch,key:key(),op:'add',staff:'NV001',start:at(8),end:at(17),note:'Diễn tập'})).code,200)
assert.equal((await call('/action',{type:'payroll',warehouse:'A',epoch,key:key(),op:'draft',month:prevMonth,rev:0})).code,200)
assert.equal((await call('/action',{type:'payroll',warehouse:'A',epoch,key:key(),op:'final',month:prevMonth,rev:1})).code,200)
assert.equal((await call('/action',{type:'payroll',warehouse:'A',epoch,key:key(),op:'pay',month:prevMonth,staff:'NV001',method:'cash',paid:300000,before:0})).code,200)
assert.equal((await call('/action',{type:'cash',warehouse:'A',epoch,key:key(),direction:'out',category:'RENT',paid:1000000,reason:'Thuê mặt bằng'})).code,200)
assert.equal((await call('/action',{type:'setting',warehouse:'A',epoch,key:key(),name:'bank:0',rev:0,value:{bin:'970436',account:'0123456789',holder:'THAI SON',active:true}})).code,200)
const pnl=await call('/pnl',{warehouse:'',from:'',to:''})
assert.equal(pnl.code,200)
assert(pnl.value.rows.some(r=>r[0]==='Lợi nhuận thuần'))
const closed=await call('/action',{type:'closePeriod',warehouse:'A',epoch,key:key(),month:prevMonth})
assert.equal(closed.code,200,closed.value?.error)
const arch=await call('/archive',{month:prevMonth})
assert.equal(arch.code,200,arch.value?.error)
assert.equal(arch.value.month,prevMonth)

// 7. Verify upgraded schema 6 snapshot + archives + partial read routes
assert.equal((await call('/v2/bootstrap')).code,200)
const m2=(await doc('thaiSon/production').get()).data()
assert.equal(m2.schema,6)
const images=new Map(await Promise.all(Object.keys(m2.hashes).map(async k=>[k,(await doc('thaiSon/production').collection('pages').doc(k).get()).get('body')])))
const archives=new Map()
for(const pm of Object.keys(m2.archives??{})){
 const aref=doc('thaiSon/production').collection('archives').doc(pm)
 const am=(await aref.get()).data()
 const apages=new Map(await Promise.all(Object.keys(am.hashes??{}).map(async k=>[k,(await aref.collection('pages').doc(k).get()).get('body')])))
 archives.set(pm,{manifest:am,pages:apages})
}
await verifyFullBook(m2,images,archives)
console.log('PASS live-copy schema-6 rehearsal',JSON.stringify({...summary,schemaAfter:m2.schema,revisionAfter:m2.revision,pagesAfter:images.size,archivesAfter:archives.size}))
await fs.terminate()
