// Exhaustive business verification for unlocked multi-warehouse, dynamic branches,
// transfers, branch special pricing, supplier returns, quick returns, direct counts,
// 2-step counts, keeper purchasing on opened items, Excel batch import, and full ledger recovery.
import {db,fs,doc,site,password,save,state,action,token,keeper,fin,old,sku as intakeSku,source,assert,verifyImage} from './intake-fixture.mjs'
import {serve} from '../cloud/server.js'
import {randomUUID} from 'node:crypto'

async function call(path,status,input,session=token,actor='giamdoc'){
 let code=200,value
 await serve({path,body:input,rawBody:Buffer.from(JSON.stringify(input??{})),method:input?'POST':'GET',
  headers:{origin:site,cookie:'__session='+session,'x-actor':actor,'content-type':'application/json'}},
  {set(){},status(n){code=n;return this},json(v){value=v}},db)
 assert.equal(code,status,path+' '+(value?.error??code))
 return value
}

const held=[784,785,1470]
const rows=source.rows
const ok=(r,i)=>!held.includes(i+2)&&r.A==='Hàng hóa'&&r.Z==='1'&&r.AA==='1'&&!r.AE&&!r.R&&!r.U&&r.S==='1'&&/^(?:-0|\d+)$/.test(r.O)
const convOf=b=>rows.filter(r=>r.R===b.C)
const pick=f=>rows.find((r,i)=>ok(r,i)&&r.C!==intakeSku&&!old.some(o=>o.C===r.C)&&f(r))
const lotBase=pick(r=>r.W==='1'&&r.Q?.toLowerCase()==='chai'&&convOf(r).length===1&&convOf(r)[0].Q.toLowerCase()==='thùng')
const factor=Number(convOf(lotBase)[0].S)
const plainBase=pick(r=>r.W==='0'&&r.Q&&!convOf(r).length)
assert(lotBase&&plainBase&&factor>1)

// 1. Dynamic Branches CRUD + safety guards
let s=await state()
assert.equal(s.branchList.length,2)
assert.equal(s.branchNames[1],'Chi nhánh 1')
assert.equal(s.branchNames[2],'Chi nhánh 2')

// Non-admin cannot manage branches
await save(action('branch',{name:'Hack',active:true,rev:0}),403,keeper,'keeper')
await save(action('branch',{name:'Hack',active:true,rev:0}),403,fin,'finance')

// Create Branch 3 and Branch 4
await save(action('branch',{name:'Chi nhánh Bình Dương',active:true,rev:0}))
await save(action('branch',{name:'Chi nhánh Long An',active:true,rev:0}))
s=await state()
assert.equal(s.branchList.length,4)
assert.equal(s.branchNames[3],'Chi nhánh Bình Dương')
assert.equal(s.branchNames[4],'Chi nhánh Long An')

// Rename Branch 3 + optimistic lock conflict
await save(action('branch',{id:3,name:'Chi nhánh Bình Dương 1',active:true,rev:1}))
await save(action('branch',{id:3,name:'Stale',active:true,rev:1}),409)

// Deactivate empty Branch 4, confirm warehouse cannot bind to inactive branch, then reactivate
await save(action('branch',{id:4,name:'Chi nhánh Long An',active:false,rev:1}))
await save(action('warehouse',{id:'C',name:'Kho Long An',branch:4,active:true,rev:0}),400)
await save(action('branch',{id:4,name:'Chi nhánh Long An',active:true,rev:2}))

// 2. Multi-Warehouse CRUD (Kho B on Branch 3, Kho C on Branch 4)
await save(action('warehouse',{id:'B',name:'Kho Bình Dương',branch:3,active:true,rev:0}))
await save(action('warehouse',{id:'C',name:'Kho Long An',branch:4,active:true,rev:0}))
// Cannot deactivate Branch 3 while Kho B is active
await save(action('branch',{id:3,name:'Chi nhánh Bình Dương 1',active:false,rev:2}),409)

// Create staff scoped ONLY to Kho B — verify KiotViet catalog & unlocked status + isolation from Kho A
await call('/users',200,{mode:'create',login:'keeperb',name:'Thủ kho B',password,role:'keeper',scope:['B'],active:true,rev:0})
const kbRes=await call('/login',200,{login:'keeperb',password})
let kbCookie=''
await serve({path:'/login',body:{login:'keeperb',password},rawBody:Buffer.from(JSON.stringify({login:'keeperb',password})),method:'POST',
 headers:{origin:site,'content-type':'application/json'}},
 {set(k,v){if(k==='Set-Cookie')kbCookie=v.split(';')[0].slice(10)},status(){return this},json(){}},db)
const kbState=await state(kbCookie,'keeperb')
assert.equal(kbState.stockLocked,false)
assert.equal(kbState.reference.products.length,5301)
assert.deepEqual(kbState.user.scope,['B'])
assert.equal(kbState.branchNames[3],'Chi nhánh Bình Dương 1')

// 3. Multi-warehouse stockOpening directly at Kho B (lot-tracked, 4 thùng good + 5 chai expired)
const actB=(type,data)=>({...action(type,data),warehouse:'B'})
const actC=(type,data)=>({...action(type,data),warehouse:'C'})
await save(actB('stockOpening',{lines:[
 {sku:lotBase.C,unit:'thùng',qty:4,cost:3000000,lot:'B-L1',expiry:'2099-01-01',price:131000},
 {sku:lotBase.C,unit:'chai',qty:5,cost:125000,lot:'B-EXP',expiry:'2020-01-01'},
]}))
// Opening at Kho B must NOT affect Kho A
s=await state()
assert.equal(s.stock.B[lotBase.C],4*factor+5)
assert.equal(s.stock.A[lotBase.C],0)

// Keeper at Kho B CANNOT open an unopened KiotViet SKU (403)
await save(actB('purchase',{supplier:'TEST',fee:0,paid:0,lines:[
 {sku:plainBase.C,unit:plainBase.Q.toLowerCase(),qty:2,cost:5000,price:9000}
]}),403,kbCookie,'keeperb')
// Director opens plainBase at Kho B via purchase
const buyB=await save(actB('purchase',{supplier:'TEST',fee:1000,paid:10000,lines:[
 {sku:plainBase.C,unit:plainBase.Q.toLowerCase(),qty:10,cost:5000,price:9000}
]}))
// Keeper at Kho B CAN purchase already-opened plainBase with paid=0 (and CANNOT pay > 0 or access Kho A)
await save(actB('purchase',{supplier:'TEST',fee:0,paid:1,lines:[
 {sku:plainBase.C,unit:plainBase.Q.toLowerCase(),qty:2,cost:5000}
]}),403,kbCookie,'keeperb')
await save(action('purchase',{supplier:'TEST',fee:0,paid:0,lines:[
 {sku:plainBase.C,unit:plainBase.Q.toLowerCase(),qty:2,cost:5000}
]}),403,kbCookie,'keeperb')
await save(actB('purchase',{supplier:'TEST',fee:0,paid:0,lines:[
 {sku:plainBase.C,unit:plainBase.Q.toLowerCase(),qty:2,cost:5000}
]}),200,kbCookie,'keeperb')
s=await state()
assert.equal(s.stock.B[plainBase.C],12)

// 4. Inter-warehouse Transfer: Kho B -> Kho A (3 thùng), partial receive 2 thùng, cancel remaining 1 thùng
const tr=await save(actB('transfer',{to:'A',sku:lotBase.C,unit:'thùng',qty:3,lot:'B-L1'}))
s=await state()
assert.equal(s.stock.B[lotBase.C],1*factor+5)
assert.equal(s.stock.A[lotBase.C],0)
// Receive 2 thùng at Kho A
await save(action('receive',{ref:tr.id,qty:2,before:0,reason:'Thiếu 1 thùng trên xe'}))
s=await state()
assert.equal(s.stock.A[lotBase.C],2*factor)
// Cancel remaining 1 thùng back to Kho B
await save(actB('cancelTransfer',{ref:tr.id,before:2,reason:'Trả lại 1 thùng về kho B'}))
s=await state()
assert.equal(s.stock.B[lotBase.C],2*factor+5)
assert.equal(s.stock.A[lotBase.C],2*factor)
// Also transfer expired lot (5 chai) from B -> C and verify C CANNOT sell expired stock!
const trExp=await save(actB('transfer',{to:'C',sku:lotBase.C,unit:'chai',qty:5,lot:'B-EXP'}))
await save(actC('receive',{ref:trExp.id,qty:5,before:0,reason:''}))
await save(actC('sell',{customer:'retail',lines:[{sku:lotBase.C,unit:'chai',qty:1}],total:131000,paid:131000}),409)

// 5. Branch Special Pricing on Branch 3 (Kho B) — MUST NOT affect Branch 1 (Kho A)!
const today=s.businessDate
const sp=await save(action('special',{sku:lotBase.C,branch:3,start:today,end:'2099-12-31',price:120000}))
// Overlapping special on Branch 3 rejected
await save(action('special',{sku:lotBase.C,branch:3,start:today,end:'2099-12-31',price:118000}),409)
// Selling 1 thùng at Kho B (Branch 3) uses special price 120,000 * factor
await save(actB('sell',{customer:'retail',lines:[{sku:lotBase.C,unit:'thùng',qty:1}],total:131000*factor,paid:131000*factor}),409)
const sellB=await save(actB('sell',{customer:'retail',lines:[{sku:lotBase.C,unit:'thùng',qty:1}],total:120000*factor,paid:120000*factor}))
// Selling 1 thùng at Kho A (Branch 1) STILL uses base price 131,000 * factor!
const sellA=await save(action('sell',{customer:'retail',lines:[{sku:lotBase.C,unit:'thùng',qty:1}],total:131000*factor,paid:131000*factor}))
s=await state()
assert.equal(s.orders.find(o=>o.id===sellB.id).lines[0].cost,3000000)
assert.equal(s.orders.find(o=>o.id===sellA.id).lines[0].cost,3000000)
// Cancel special price on Branch 3 -> reverts to base price
await save(action('cancelSpecial',{ref:sp.id}))
await save(actB('sell',{customer:'retail',lines:[{sku:lotBase.C,unit:'chai',qty:1}],total:131000,paid:131000}))

// 6. Supplier Return at Kho B (return 3 units from buyB; total was 51,000 with 1,000 fee, paid 10,000 -> due 41,000, credit 15,000 -> refund 0)
await save(actB('supplierReturn',{ref:buyB.id,before:0,due:41000,refund:0,items:[{sku:plainBase.C,qty:3}]}))
s=await state()
assert.equal(s.stock.B[plainBase.C],9)
assert.equal(s.purchases.find(p=>p.id===buyB.id).due,26000)

// 7. Quick Return at Kho B (no original invoice) + resell
await save(actB('quickReturn',{sku:plainBase.C,unit:plainBase.Q.toLowerCase(),qty:2,refund:18000,reason:'Khách lẻ đổi ý'}))
s=await state()
assert.equal(s.stock.B[plainBase.C],11)
await save(actB('sell',{customer:'retail',lines:[{sku:plainBase.C,unit:plainBase.Q.toLowerCase(),qty:1}],total:9000,paid:9000}))

// 8. Direct Inventory Count (`count`) at Kho B (director only, stale version rejected)
s=await state()
assert.equal(s.stock.B[plainBase.C],10)
await save(actB('count',{sku:plainBase.C,unit:plainBase.Q.toLowerCase(),qty:13,before:10,version:s.version}),403,kbCookie,'keeperb')
await save(actB('count',{sku:plainBase.C,unit:plainBase.Q.toLowerCase(),qty:13,before:10,version:s.version-1,reason:'Kiểm'}),409)
await save(actB('count',{sku:plainBase.C,unit:plainBase.Q.toLowerCase(),qty:13,before:10,version:s.version,reason:'Kiểm kê trực tiếp kho B'}))
s=await state()
assert.equal(s.stock.B[plainBase.C],13)

// 9. Two-step stockDraft / stockDecision at Kho B + guard at Kho C (no stock row for plainBase)
await save(actC('stockDraft',{kind:'inventory',reason:'Chưa mở',version:s.version,lines:[{sku:plainBase.C,unit:plainBase.Q.toLowerCase(),qty:1,before:0}]}),409)
const draftB=await save(actB('stockDraft',{kind:'inventory',reason:'Thủ kho kiểm B',version:s.version,lines:[{sku:plainBase.C,unit:plainBase.Q.toLowerCase(),qty:11,before:13}]}),200,kbCookie,'keeperb')
await save(actB('stockDecision',{ref:draftB.id,decision:'approve'}))
s=await state()
assert.equal(s.stock.B[plainBase.C],11)

// 10. Excel Batch Import (`/import/check` + `/import/save`) at Kho B
const pad=(arr)=>[...arr,...Array(17-arr.length).fill('')]
const badKvImport={type:'import',warehouse:'B',epoch:s.epoch,version:s.version,key:randomUUID(),
 rows:[pad(['HANG',intakeSku,'Collision','NPK','chai','0','10000','5000','TS','0'])]}
await call('/import/check',409,badKvImport)

const goodImport={type:'import',warehouse:'B',epoch:s.epoch,version:s.version,key:randomUUID(),rows:[
 pad(['HANG','IMP-NEW-1','Phân nhập Excel','NPK','bao','25','400000','320000','Thái Sơn','2']),
 pad(['KH','KH-IMP-1','Đại lý Bình Dương','','','','','','','','0909123456','Bình Dương','An','VIP','5']),
 pad(['NCC','NCC-IMP-1','Nhà máy Phân Bón']),
 ['TON','IMP-NEW-1',...Array(14).fill(''),'4'],
 ['NO_KH','KH-IMP-1',...Array(14).fill(''),'1500000'],
 ['NO_NCC','NCC-IMP-1',...Array(14).fill(''),'2000000'],
 ['GIA','KH-IMP-1',...Array(13).fill(''),'IMP-NEW-1','380000'],
]}
// Non-admin rejected
await call('/import/check',403,goodImport,kbCookie,'keeperb')
const preview=await call('/import/check',200,goodImport)
assert.equal(preview.counts.HANG,1)
assert.equal(preview.counts.KH,1)
assert.equal(preview.counts.TON,1)
const impRes=await call('/import/save',200,goodImport)
// Idempotent replay succeeds with same ID; new key with duplicate file rejected with 409
assert.deepEqual(await call('/import/save',200,goodImport),impRes)
await call('/import/check',409,{...goodImport,version:(await state()).version,key:randomUUID()})
// Sell imported product at Kho B using imported custom price 380,000!
await save(actB('sell',{customer:'KH-IMP-1',lines:[{sku:'IMP-NEW-1',unit:'bao',qty:2}],total:760000,paid:760000}))
s=await state()
assert.equal(s.stock.B['IMP-NEW-1'],2)
assert.equal(s.base.B['IMP-NEW-1'],50)

// 11. Partial read-only routes (`/v2/bootstrap` and `/page`) pass FK checks with `branches`!
const boot=await call('/v2/bootstrap',200)
assert.equal(boot.branchNames[3],'Chi nhánh Bình Dương 1')
const pg=await call('/page',200,{warehouse:'B',list:'orders',epoch:s.epoch,version:s.version,limit:20,page:0})
assert(pg.total>=3)

// 12. Full schema-5 book restore & integrity verification (lots, deposits, receipts, deliveries, accounts)
const root=doc('thaiSon/production'),manifest=(await root.get()).data()
assert.equal(manifest.schema,6)
assert(manifest.hashes['branches-0'])
const images=new Map(await Promise.all(Object.keys(manifest.hashes).map(async k=>[k,(await root.collection('pages').doc(k).get()).get('body')])))
await verifyImage(manifest,images)

console.log('PASS ALL UNLOCKED OPS: dynamic branches, multi-warehouse, keeper purchase, transfers, branch specials, supplierReturn, quickReturn, count, stockDraft, Excel import, partial reads, schema-5 full recovery')
await fs.terminate()
