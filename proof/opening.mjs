// Opening balances, conversion units and the all-product gate on an isolated emulator book.
// Synthetic quantities, prices and costs only. Workbook stock is never used.
import {fs,doc,save,state,action,token,keeper,fin,old,sku as intakeSku,source,assert,verifyImage} from './intake-fixture.mjs'
const held=[784,785,1470]
const rows=source.rows
const ok=(r,i)=>!held.includes(i+2)&&r.A==='Hàng hóa'&&r.Z==='1'&&r.AA==='1'&&!r.AE&&!r.R&&!r.U&&r.S==='1'&&/^(?:-0|\d+)$/.test(r.O)
const convOf=b=>rows.filter(r=>r.R===b.C)
const pick=f=>rows.find((r,i)=>ok(r,i)&&r.C!==intakeSku&&!old.some(o=>o.C===r.C)&&f(r))
const lotBase=pick(r=>r.W==='1'&&r.Q?.toLowerCase()==='chai'&&convOf(r).length===1&&convOf(r)[0].Q.toLowerCase()==='thùng')
const conv=convOf(lotBase)[0],factor=Number(conv.S)
const plainBase=pick(r=>r.W==='0'&&r.Q&&!convOf(r).length)
const bagBase=pick(r=>r.Q?.toLowerCase()==='bao')
const noUnit=pick(r=>!r.Q&&r.W==='0')
assert(lotBase&&plainBase&&bagBase&&noUnit&&factor>1)
const opening=(lines)=>action('stockOpening',{lines})
const L1={sku:lotBase.C,unit:'thùng',qty:2,cost:3000000,lot:'L1',expiry:'2099-01-01',price:131000}
const L2={sku:lotBase.C,unit:'chai',qty:5,cost:125000,lot:'L2',expiry:'2020-01-01'}
const start=await state()
assert.equal(start.stockLocked,false)

// Access and validation. Nothing may change.
const first=opening([L1,L2])
await save(first,403,keeper,'keeper')
await save(first,403,fin,'finance')
await save({...first,warehouse:'B'},403)
for(const lines of [
 [{...L1,lot:''}],[{...L1,expiry:''}],[{...L1,expiry:'2099-02-30'}],[L1,{...L1}],[{...L1,unit:'kg'}],
 [{...L1,qty:0}],[{...L1,cost:-1}],[{...L1,price:undefined}],[{...L1,sku:conv.C}],[{...L1,sku:'UNKNOWN'}],
 ...held.map(n=>[{...L1,sku:rows[n-2].C}]),[{sku:plainBase.C,unit:plainBase.Q.toLowerCase(),qty:1,cost:1,price:1,lot:'X',expiry:'2099-01-01'}],
 [{sku:noUnit.C,unit:'cái',baseUnit:'cái',qty:1,cost:1,price:1}],[{sku:bagBase.C,unit:'bao',qty:1,cost:1,price:1}],
 Array(51).fill(L1)
])await save(opening(lines),400)
assert.deepEqual(await state(),start)

// Old pair keeps its balance and cannot take a second opening.
for(const o of old)await save(opening([{sku:o.C,unit:o.Q.toLowerCase(),qty:1,cost:1}]),409)

// A lot product opened in two units. Expired lots are recorded but never sold.
const receipt=await save(first)
assert.deepEqual(await save(first),receipt)
await save({...first,key:crypto.randomUUID()},409)
let now=await state()
const p=now.products.find(x=>x.sku===lotBase.C)
assert.deepEqual(p.units,{'thùng':factor})
assert.equal(p.unit,'chai')
assert.equal(p.price,131000)
assert.equal(p.cost,Math.round(3000000/factor))
assert.equal(now.stock.A[lotBase.C],2*factor+5)
const event=now.events.find(e=>e.id===receipt.id)
assert.equal(event.type,'stockOpening')
assert.equal(event.items.reduce((s,i)=>s+i.cost,0),2*3000000+5*125000)
const keeperView=await state(keeper,'keeper')
assert(keeperView.events.filter(e=>e.type==='stockOpening').every(e=>e.items.every(i=>!('cost' in i))))

// Plain, bag and unit-confirmed products.
await save(opening([{sku:plainBase.C,unit:plainBase.Q.toLowerCase(),qty:7,cost:1000,price:2000}]))
await save(opening([{sku:bagBase.C,unit:'bao',kg:25,qty:2,cost:500000,price:600000,...(bagBase.W==='1'?{lot:'B1',expiry:'2099-01-01'}:{})}]))
await save(opening([{sku:noUnit.C,unit:'gói',baseUnit:'gói',qty:3,cost:0,price:5000}]))
now=await state()
assert.equal(now.stock.A[plainBase.C],7)
assert.equal(now.base.A[bagBase.C],50)
assert.equal(now.stock.A[noUnit.C],3)

// Sales by conversion unit take only unexpired lots, then returns restore them.
const sale=(sku,unit,qty,price)=>action('sell',{customer:'retail',lines:[{sku,unit,qty}],total:price,paid:price})
await save(sale(lotBase.C,'chai',2*factor+1,131000*(2*factor+1)),409)
const box=await save(sale(lotBase.C,'thùng',1,131000*factor))
await save(sale(lotBase.C,'thùng',1,131000*factor-1),409)
await save(sale(lotBase.C,'chai',factor,131000*factor))
now=await state()
assert.equal(now.stock.A[lotBase.C],5)
const order=now.orders.find(o=>o.id===box.id)
assert.equal(order.lines[0].amount,factor)
assert.equal(order.lines[0].cost,3000000)
await save(action('return',{ref:box.id,refund:131000*factor}))
now=await state()
assert.equal(now.stock.A[lotBase.C],5+factor)
await save(sale(plainBase.C,plainBase.Q.toLowerCase(),7,14000))
for(const o of old)await save(sale(o.C,o.Q.toLowerCase(),1,25000))

// Purchases may use a conversion unit. Cost is per entered unit.
await save(action('purchase',{supplier:'TEST',fee:0,paid:0,lines:[{sku:lotBase.C,unit:'thùng',qty:1,cost:2900000,lot:'L3',expiry:'2099-06-01'}]}))
now=await state()
assert.equal(now.stock.A[lotBase.C],5+2*factor)

// Counts need an opened product. Unopened KiotViet codes cannot be created directly.
const fresh=pick(r=>r.C!==lotBase.C&&r.C!==plainBase.C&&r.C!==bagBase.C&&r.C!==noUnit.C&&r.W==='0'&&r.Q)
await save(action('stockDraft',{kind:'inventory',reason:'Kiểm kê',version:now.version,lines:[{sku:fresh.C,unit:fresh.Q.toLowerCase(),qty:1,before:0}]}),409)
const draft=await save(action('stockDraft',{kind:'inventory',reason:'Kiểm kê',version:now.version,lines:[{sku:plainBase.C,unit:plainBase.Q.toLowerCase(),qty:2,before:0}]}))
await save(action('stockDecision',{ref:draft.id,decision:'approve'}))
await save(sale(plainBase.C,plainBase.Q.toLowerCase(),2,4000))
await save(action('catalog',{kind:'product',id:fresh.C,name:'X',unit:'chai',group:'X',brand:'',low:0,price:1,cost:1,active:true,rev:0}),409)
await save(action('catalog',{kind:'product',id:'TS-NEW-01',name:'Hàng mới',unit:'chai',group:'Mới',brand:'',low:0,price:1000,cost:500,active:true,rev:0}))
// A product created after the export opens, buys and sells without a workbook row.
await save(opening([{sku:'TS-NEW-01',unit:'chai',qty:4,cost:500}]))
await save(action('purchase',{supplier:'TEST',fee:0,paid:0,lines:[{sku:'TS-NEW-01',unit:'chai',qty:2,cost:450}]}))
await save(sale('TS-NEW-01','chai',6,6000))
await save(opening([{sku:'NOT-IN-BOOK',unit:'chai',qty:1,cost:1}]),400)
now=await state()
assert.equal(now.stock.A['TS-NEW-01'],0)
const edited=now.products.find(x=>x.sku===noUnit.C)
await save(action('catalog',{kind:'product',id:noUnit.C,name:edited.name,unit:'gói',group:edited.group,brand:edited.brand,low:edited.low,price:5500,cost:edited.cost,active:true,rev:edited.rev}))
now=await state()
assert.equal(now.products.find(x=>x.sku===noUnit.C).price,5500)
assert.deepEqual(now.products.find(x=>x.sku===lotBase.C).units,{'thùng':factor})

// The whole book restores and verifies lots, sources and balances.
const root=doc('thaiSon/production'),manifest=(await root.get()).data()
assert.equal(manifest.schema,6)
const images=new Map(await Promise.all(Object.keys(manifest.hashes).map(async k=>[k,(await root.collection('pages').doc(k).get()).get('body')])))
await verifyImage(manifest,images)
console.log('PASS opening lots, units, expired lots, returns, purchases, counts, catalog guard, recovery',JSON.stringify({sku:lotBase.C,factor,plain:plainBase.C,bag:bagBase.C,noUnit:noUnit.C}))
await fs.terminate()
