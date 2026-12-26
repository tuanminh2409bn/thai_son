// Exhaustive 3-month period-closing proof:
// - 3 closed past months + active current month across 2 warehouses & 2 branches
// - All business flows: lots, expiry, transfers, counts, 2-step stock slips,
//   unpaid credit sales, allocations, returns (including return of M1 invoice in M2),
//   reservations, deliveries + COD + shared vehicle runs, points, tiers,
//   opening debt guard, cash categories, staff + attendance + payroll + cross-month pay
// - Pre-condition guards, sequential enforcement, idempotency replay, post-close lock
// - Exact pre/post equivalence on stock, lots, debts, points, tiers, P&L, reports
// - Read-only /archive scoping + cost stripping + tamper detection
// - Simulated failed transaction rollback + verifyFullBook recovery
// - Capacity benchmark at 150 invoices/day (30 days)
import {db,fs,doc,site,password,save,state,action,token,keeper,fin,old,assert} from './intake-fixture.mjs'
import {serve} from '../cloud/server.js'
import {verifyFullBook,restore,pages,persist} from '../model.mjs'
import {measure} from '../cloud/capacity.js'
import {Database} from '../cloud/core/database.js'
import {Store} from '../cloud/core/store.js'
import {signIn,bootstrap} from '../cloud/core/auth.js'
import {monthRange} from '../cloud/core/staff.js'
import {reportData,vnDate} from '../public/reports.js'
import {randomUUID} from 'node:crypto'

async function call(path,status,input,session=token,actor='giamdoc'){
 let code=200,value
 await serve({path,body:input,rawBody:Buffer.from(JSON.stringify(input??{})),method:input?'POST':'GET',
  headers:{origin:site,cookie:'__session='+session,'x-actor':actor,'content-type':'application/json'}},
  {set(){},status(n){code=n;return this},json(v){value=v}},db)
 assert.equal(code,status,path+' '+(value?.error??code))
 return value
}

// Helper to shift months back from current Vietnam month (e.g., 3 -> 3 months ago).
function pastMonth(back){
 const now=vnDate(Date.now())
 const [y,m]=now.slice(0,7).split('-').map(Number)
 const d=new Date(Date.UTC(y,m-1-back,1))
 return d.toISOString().slice(0,7)
}
const M1=pastMonth(3),M2=pastMonth(2),M3=pastMonth(1),M4=pastMonth(0)
const vnIso=(month,day,hour=9,min=0)=>new Date(Date.parse(`${month}-${String(day).padStart(2,'0')}T00:00:00+07:00`)+(hour*60+min)*60000).toISOString()

// Backdate specific events/documents in the emulator book to simulate 3 past months cleanly.
// Rewrites timestamps and re-persists cleanly via model.mjs (local test harness only).
async function retime(eventIds,isoTime){
 const root=doc('thaiSon/production'),m=(await root.get()).data()
 const imgs=new Map(await Promise.all(Object.keys(m.hashes).map(async k=>[k,(await root.collection('pages').doc(k).get()).get('body')])))
 const sql=new Database(':memory:')
 try{
   await restore(sql,{getAll:async(...ks)=>ks.map(id=>({id,get:()=>imgs.get(id)}))},{collection:()=>({doc:id=>id})},m,null)
   sql.tx(()=>{
     for(const id of eventIds){
       sql.run('UPDATE events SET time=? WHERE id=?',isoTime,id)
       sql.run('UPDATE documents SET settled=? WHERE id=? AND settled IS NOT NULL',isoTime,id)
     }
   })
   const tx=fs.batch()
   persist(sql,tx,root,m,new Map(Object.entries(m.previews??{})))
   await tx.commit()
 }finally{sql.close()}
}

async function readBookAndArchives(){
 const root=doc('thaiSon/production'),manifest=(await root.get()).data()
 const images=new Map(await Promise.all(Object.keys(manifest.hashes).map(async k=>[k,(await root.collection('pages').doc(k).get()).get('body')])))
 const archives=new Map()
 for(const month of Object.keys(manifest.archives??{})){
   const aref=root.collection('archives').doc(month)
   const am=(await aref.get()).data()
   const apages=new Map(await Promise.all(Object.keys(am.hashes).map(async k=>[k,(await aref.collection('pages').doc(k).get()).get('body')])))
   archives.set(month,{manifest:am,pages:apages})
 }
 return {manifest,images,archives}
}

function captureMetrics(s){
 const repAll=reportData(s,'')
 const repA=reportData(s,'A')
 const repM1=reportData(s,'',M1+'-01',M1+'-31')
 const repM1M3=reportData(s,'',M1+'-01',M3+'-31')
 const stock=Object.fromEntries(Object.keys(s.base).sort().map(w=>[w,s.base[w]]))
 const lots=[...s.batches].sort((a,b)=>(a.warehouse+a.sku+a.origin+a.lot+a.expiry).localeCompare(b.warehouse+b.sku+b.origin+b.lot+b.expiry))
 const debts=[...s.orders,...s.purchases].filter(d=>d.due).map(d=>[d.id,d.due]).sort((a,b)=>a[0].localeCompare(b[0]))
 const pts=s.customers.filter(c=>c.points).map(c=>[c.id,c.points]).sort((a,b)=>a[0].localeCompare(b[0]))
 const tiers=s.customers.filter(c=>c.id!=='retail').map(c=>[c.id,c.tier,c.discount,c.qualified??0]).sort((a,b)=>a[0].localeCompare(b[0]))
 const sortBy0=arr=>[...arr].sort((a,b)=>String(a[0]).localeCompare(String(b[0])))
 return {
   stock,lots,debts,pts,tiers,
   all:{rev:repAll.revenue,cash:repAll.cash,debtor:repAll.debtor,creditor:repAll.creditor,pnl:repAll.profitLoss,byDay:repAll.sheets['Doanh thu'],goods:sortBy0(repAll.goods),clients:sortBy0(repAll.clients)},
   whA:{rev:repA.revenue,cash:repA.cash,pnl:repA.profitLoss},
   m1:{rev:repM1.revenue,cash:repM1.cash,pnl:repM1.profitLoss},
   m1m3:{rev:repM1M3.revenue,cash:repM1M3.cash,pnl:repM1M3.profitLoss}
 }
}

// --- SETUP: Warehouse B (Branch 2), Products, Customers, Supplier, Policy, Points, Staff ---
let s=await state()
const act=(type,data,w='A')=>action(type,{warehouse:w,...data})
await save(act('warehouse',{id:'B',name:'Kho Nhánh 2',branch:2,active:true,rev:0}))
await save(act('catalog',{kind:'product',id:'NPK16',name:'Phân NPK 16-16-8',group:'Phân bón',brand:'Thái Sơn',unit:'bao',kg:50,price:500000,cost:400000,low:5,active:true,rev:0}))
await save(act('catalog',{kind:'product',id:'BVTV1',name:'Thuốc sinh học',group:'Thuốc BVTV',brand:'Thái Sơn',unit:'chai',kg:0,price:100000,cost:70000,low:2,active:true,rev:0}))
await save(act('catalog',{kind:'customer',id:'DL01',name:'Đại lý Minh Phát',phone:'0901',area:'Long An',owner:'',tier:'Thường',discount:0,prices:{},active:true,rev:0}))
await save(act('catalog',{kind:'customer',id:'DL02',name:'Đại lý Tân Phú',phone:'0902',area:'Tiền Giang',owner:'',tier:'Thường',discount:0,prices:{},active:true,rev:0}))
await save(act('catalog',{kind:'supplier',id:'NCC1',name:'Nhà máy Phân Bón',phone:'0281',area:'HCM',owner:'',active:true,rev:0}))
s=await state()
await save(act('policy',{rev:s.policy.rev,active:true,months:12,limits:{admin:10,cashier:5},
  tiers:[{name:'Thường',min:0,rate:0,groups:{}},{name:'Bạc',min:500000,rate:2,groups:{}},{name:'Vàng',min:2000000,rate:5,groups:{}}]}))
await save(act('enablePoints',{enabled:true}))
await save(act('staff',{name:'Nhân viên Kho',phone:'',branch:1,login:'keeper',pay:'day',rate:300000,standard:26,allowance:200000,commission:{rate:0,groups:{}},active:true,rev:0}))
// Backdate setup events to M1 day 1 so everything is clean chronologically.
s=await state()
await retime(s.events.map(e=>e.id),vnIso(M1,1,8,0))

// --- MONTH 1 (M1): Rich mix of settled & unsettled transactions ---
const m1Ids=[]
const rec=async(type,data,w='A',day=5,sess=token,actor='giamdoc')=>{
 const r=await save(act(type,data,w),200,sess,actor)
 m1Ids.push([r.id,vnIso(M1,day,10,0)])
 return r.id
}
// Opening customer debt for DL02 (paid in full in M1 -> tests opening-debt carry guard!)
const openDebtId=await rec('opening',{kind:'customer',partner:'DL02',total:300000},'A',2)
await rec('collect',{ref:openDebtId,paid:300000,before:300000},'A',4)
// Purchase 1 (NPK16, 10 bao, lot L1, with freight fee 50k, PAID in full -> will be fully depleted in M1)
const p1=await rec('purchase',{supplier:'NCC1',fee:50000,paid:4050000,lines:[{sku:'NPK16',unit:'bao',qty:10,cost:400000,lot:'L1',expiry:'2028-01-01'}]},'A',2)
// Purchase 2 (BVTV1, 20 chai, lot B1, PAID in full -> stays partially in stock across M1, M2, M3!)
const p2=await rec('purchase',{supplier:'NCC1',fee:0,paid:1400000,lines:[{sku:'BVTV1',unit:'chai',qty:20,cost:70000,lot:'B1',expiry:'2028-06-01'}]},'A',2)
// Purchase 3 (NPK16, 6 bao, lot L2, UNPAID -> stays in M1, paid in M2!)
const p3=await rec('purchase',{supplier:'NCC1',fee:0,paid:0,lines:[{sku:'NPK16',unit:'bao',qty:6,cost:400000,lot:'L2',expiry:'2028-12-01'}]},'A',3)
// Expired lot via stockOpening (EXPP1, 2 chai, expired 2025-01-01 -> cannot sell, stays in batches & pins opening across all closes!)
await save(act('catalog',{kind:'product',id:'EXPP1',name:'Thuốc tồn cũ',group:'Thuốc BVTV',brand:'Thái Sơn',unit:'chai',kg:0,price:50000,cost:30000,low:0,active:true,rev:0}))
const pExp=await rec('stockOpening',{lines:[{sku:'EXPP1',unit:'chai',qty:2,cost:30000,lot:'EXP1',expiry:'2025-01-01'}]},'A',3)
// Two credit sales to DL01 paid partially via ONE split allocate (a1 becomes paid, a2 remains unpaid -> BOTH stay in M1 together with allocate!)
const a1=await rec('sell',{customer:'DL01',lines:[{sku:'BVTV1',unit:'chai',qty:1}],total:100000,paid:0,bank:0,card:0},'A',4)
const a2=await rec('sell',{customer:'DL01',lines:[{sku:'BVTV1',unit:'chai',qty:2}],total:200000,paid:0,bank:0,card:0},'A',4)
s=await state()
await rec('allocate',{kind:'customer',partner:'DL01',paid:150000,refs:[a1,a2],version:s.version},'A',4)
// Transfer 4 chai BVTV1 A -> B and receive in full in M1
const tr1=await rec('transfer',{sku:'BVTV1',unit:'chai',qty:4,to:'B',lot:'B1'},'A',3)
await rec('receive',{ref:tr1,qty:4,before:0},'B',4)
// Sale 1 (DL01 buys 6 bao NPK16 from L1, paid full -> earns points & tier revenue -> ARCHIVED in M1)
const s1=await rec('sell',{customer:'DL01',lines:[{sku:'NPK16',unit:'bao',qty:6}],total:3000000,paid:3000000,bank:1000000,card:0},'A',5)
// Partial return of 1 bao on Sale 1 in M1 (still settled -> ARCHIVED in M1)
await rec('return',{ref:s1,items:[{sku:'NPK16',qty:1}],refund:500000,due:0},'A',6)
// Sale 2 (DL01 now qualifies for Vàng 5% discount = 475,000/bao -> 2,375,000 for 5 bao, ON CREDIT -> KEPT in M1!)
// Note: Sale 2 depletes L1 completely, YET Sale 2 is unpaid -> verifies P1 is pinned for verifyOrigins until M2!
const s2=await rec('sell',{customer:'DL01',lines:[{sku:'NPK16',unit:'bao',qty:5}],total:2375000,paid:0,bank:0,card:0},'A',7)
// Sale 3 at Kho B (DL02 buys 2 chai BVTV1, paid full -> ARCHIVED in M1)
await rec('sell',{customer:'DL02',lines:[{sku:'BVTV1',unit:'chai',qty:2}],total:200000,paid:200000,bank:0,card:0},'B',8)
// Quick return of 1 chai BVTV1 at Kho B in M1
await rec('quickReturn',{sku:'BVTV1',unit:'chai',qty:1,refund:90000,reason:'Khách lẻ đổi'},'B',9)
// Reservation cancelled in M1
const rsv1=await rec('reserve',{customer:'DL02',lines:[{sku:'BVTV1',unit:'chai',qty:1}],total:100000,deposit:50000,bank:0,card:0},'A',10)
await rec('cancelTicket',{ref:rsv1,refund:50000,reason:'Khách đổi ý'},'A',11)
// Reservation kept open in M1 -> converted in M2
const rsv2=await rec('reserve',{customer:'DL02',lines:[{sku:'BVTV1',unit:'chai',qty:2}],total:200000,deposit:80000,bank:0,card:0},'A',12)
// Delivery 1 & 2 sharing truck run RUN1: Delivery 1 paid & delivered in M1, Delivery 2 unpaid -> BOTH stay in M1!
const d1=await rec('sell',{customer:'DL02',lines:[{sku:'BVTV1',unit:'chai',qty:2}],total:200000,paid:0,bank:0,card:0,address:'Ấp 1'},'A',13)
const d2=await rec('sell',{customer:'DL02',lines:[{sku:'BVTV1',unit:'chai',qty:2}],total:200000,paid:0,bank:0,card:0,address:'Ấp 2'},'A',13)
await rec('deliver',{ref:d1,op:'dispatch',before:0,rev:0,route:'Tuyến 1',driver:'Tài',recipient:'Anh Ba',phone:'0901234567',weight:10,capacity:500,run:'RUN1',vehicle:'51A-111',cod:200000,fee:0},'A',14)
await rec('deliver',{ref:d2,op:'dispatch',before:0,rev:0,route:'Tuyến 1',driver:'Tài',recipient:'Chị Tư',phone:'0902345678',weight:10,capacity:500,run:'RUN1',vehicle:'51A-111',cod:200000,fee:0},'A',14)
await rec('deliver',{ref:d1,op:'done',before:1,rev:1},'A',15)
await rec('cod',{ref:d1,paid:200000,before:200000,bank:0,close:true},'A',15)
// d2 stays delivered with unpaid COD until M2!
await rec('deliver',{ref:d2,op:'done',before:1,rev:1},'A',15)
// 2-step stock slip (waste 1 chai BVTV1 at A) + direct count on old[0]
s=await state()
const old0={sku:old[0].C,unit:old[0].Q.toLowerCase()}
const beforeOld0=s.stock.A[old0.sku]
await rec('count',{...old0,qty:beforeOld0-1,before:beforeOld0,version:s.version,reason:'Hao hụt kiểm kê M1'},'A',16)
s=await state()
const draft1=await rec('stockDraft',{kind:'waste',version:s.version,reason:'Vỡ chai',lines:[{sku:'BVTV1',unit:'chai',qty:1,lot:'B1',before:s.base.A.BVTV1}]},'A',17)
await rec('stockDecision',{ref:draft1,decision:'approve',reason:'Đã kiểm tra'},'A',17)
// Cash expenses & other income & owner withdrawal in M1
await rec('cash',{direction:'out',category:'RENT',paid:2000000,reason:'Thuê mặt bằng M1'},'A',18)
await rec('cash',{direction:'in',category:'IN_OTHER',paid:150000,reason:'Bán bao bì cũ'},'A',18)
await rec('cash',{direction:'out',category:'OWNER_OUT',paid:500000,reason:'Rút vốn'},'A',18)
// Open & close a shift in M1
const sh1=await rec('openShift',{initial:100000},'A',19)
s=await state()
const shRow=s.shifts.find(x=>x.id===sh1)
await rec('closeShift',{ref:sh1,expected:shRow.expected,actual:shRow.expected,reason:''},'A',19)
// Attendance in M1 (2 days) + payroll in M1 (pay part in M1, rest in M2!)
await rec('attendance',{op:'add',staff:'NV001',start:vnIso(M1,10,7,30),end:vnIso(M1,10,17,0),note:'Ngày 10'},'A',10)
await rec('attendance',{op:'add',staff:'NV001',start:vnIso(M1,11,7,30),end:vnIso(M1,11,17,0),note:'Ngày 11'},'A',11)
// Add an UNAPPROVED attendance by finance first -> test pre-condition block!
await rec('attendance',{op:'add',staff:'NV001',start:vnIso(M1,12,7,30),end:vnIso(M1,12,17,0),note:'Chờ duyệt'},'A',12,fin,'finance')
// Retime all M1 events cleanly!
for(const [eid,t] of m1Ids)await retime([eid],t)

// --- TEST PRE-CONDITION BLOCKS BEFORE CLOSING M1 ---
await save(act('closePeriod',{month:M1}),403,fin,'finance')
await save(act('closePeriod',{month:M1}),403,keeper,'keeper')
await save(act('closePeriod',{month:M4}),400) // current month forbidden
await save(act('closePeriod',{month:M1}),409) // blocked: unapproved attendance in M1!
// Approve M1 attendance, now blocked by unfinalized M1 payroll!
s=await state()
const unapp=s.attendance.filter(a=>a.day.startsWith(M1)&&!a.approved).map(a=>a.id)
assert.equal(unapp.length,1)
const appId=await save(act('attendance',{op:'approve',month:M1,ids:unapp}))
await retime([appId.id],vnIso(M1,28,17,0))
await save(act('closePeriod',{month:M1}),409) // blocked: M1 payroll not drafted/finalized!
// Draft + partial pay in M1 + finalize M1 payroll (remaining salary will be paid in M2!)
const dM1=await save(act('payroll',{op:'draft',month:M1,rev:0}))
await retime([dM1.id],vnIso(M1,28,18,0))
const pM1=await save(act('payroll',{op:'pay',month:M1,staff:'NV001',method:'cash',paid:300000,before:0}))
await retime([pM1.id],vnIso(M1,28,19,0))
await save(act('closePeriod',{month:M1}),409) // still draft, not finalized!
const fM1=await save(act('payroll',{op:'final',month:M1,rev:1}))
await retime([fM1.id],vnIso(M1,29,18,0))

// Also test open shift in M1 blocks close, then close shift:
const shBlock=await save(act('openShift',{initial:0}))
await retime([shBlock.id],vnIso(M1,29,19,0))
await save(act('closePeriod',{month:M1}),409) // blocked: open shift in M1!
s=await state()
const shB=s.shifts.find(x=>x.id===shBlock.id)
const shClose=await save(act('closeShift',{ref:shBlock.id,expected:shB.expected,actual:shB.expected,reason:''}))
await retime([shClose.id],vnIso(M1,29,20,0))

// --- SIMULATED MID-TRANSACTION FAILURE ROLLBACK ---
const beforeFail=(await doc('thaiSon/production').get()).data()
const failDb={
 doc:db.doc,projectId:db.projectId,
 runTransaction:async fn=>{
   await fn({
     get:r=>r.get(),getAll:(...rs)=>Promise.all(rs.map(r=>r.get())),
     set(){throw new Error('Simulated network drop during commit')},
     delete(){throw new Error('Simulated network drop during commit')}
   })
 }
}
let failCode=0
await serve({path:'/action',body:act('closePeriod',{month:M1}),rawBody:Buffer.from('{}'),method:'POST',
 headers:{origin:site,cookie:'__session='+token,'x-actor':'giamdoc','content-type':'application/json'}},
 {set(){},status(n){failCode=n;return this},json(){}},failDb)
assert.equal(failCode,503)
const afterFail=(await doc('thaiSon/production').get()).data()
assert.equal(afterFail.revision,beforeFail.revision,'failed close must not touch revision')
assert.equal(afterFail.archives,undefined,'failed close must not write archive')
assert.equal((await doc('thaiSon/production/archives/'+M1).get()).exists,false)

// --- CLOSE MONTH 1 & VERIFY EXACT EQUIVALENCE ---
const beforeM1=captureMetrics(await state())
const pnlBeforeM1=await call('/pnl',200,{warehouse:'',from:'',to:''})
const closeM1Key=randomUUID()
const closeM1=await save(act('closePeriod',{month:M1,key:closeM1Key}))
// Idempotent replay with the same key succeeds with the same event ID!
const replayM1=await save(act('closePeriod',{month:M1,key:closeM1Key}))
assert.equal(replayM1.id,closeM1.id)
// Duplicate close with a new key is rejected 409!
await save(act('closePeriod',{month:M1}),409)
// Skipping M2 to close M3 directly is rejected 409!
await save(act('closePeriod',{month:M3}),409)

const sAfterM1=await state()
const afterM1=captureMetrics(sAfterM1)
assert.deepEqual(afterM1,beforeM1,'ALL metrics must match exactly before vs after closing M1')
assert.deepEqual((await call('/pnl',200,{warehouse:'',from:'',to:''})).rows,pnlBeforeM1.rows)
// Verify M1 archived settled items (s1, p1? no p1 pinned by unpaid s2!, openDebtId, rsv1, tr1, sh1...)
assert(!sAfterM1.orders.some(o=>o.id===s1),'settled s1 must be archived')
assert(!sAfterM1.orders.some(o=>o.id===openDebtId),'settled opening debt must be archived')
assert(sAfterM1.orders.some(o=>o.id===s2),'unpaid s2 must remain active')
assert(sAfterM1.purchases.some(p=>p.id===p1),'p1 must stay pinned while unpaid s2 uses its lot')
assert(sAfterM1.orders.some(o=>o.id===d1)&&sAfterM1.orders.some(o=>o.id===d2),'shared run RUN1 stays together while d2 COD is open')
assert(sAfterM1.orders.some(o=>o.id===a1)&&sAfterM1.orders.some(o=>o.id===a2),'split allocate keeps paid sibling a1 together with unpaid a2')
assert(sAfterM1.batches.some(b=>b.origin===pExp&&b.expiry==='2025-01-01'&&b.amount===2),'expired lot stays in stock across close')
assert(sAfterM1.tickets.some(t=>t.id===rsv2),'open reservation stays')
assert(!sAfterM1.tickets.some(t=>t.id===rsv1),'cancelled reservation archived')
assert.equal(sAfterM1.periods.length,1)
assert.equal(sAfterM1.periods[0].month,M1)

// Post-close guards: cannot re-record opening debt for DL02 (carry partner guard!), cannot add attendance in M1, cannot return archived s1!
await save(act('opening',{kind:'customer',partner:'DL02',total:100000}),409)
await save(act('attendance',{op:'add',staff:'NV001',start:vnIso(M1,20,8,0),end:vnIso(M1,20,17,0),note:'Bổ sung sau chốt'}),409)
await save(act('return',{ref:s1,refund:500000}),404)

// --- ARCHIVE READ-ONLY VERIFICATION & ACCESS CONTROL ---
const archM1Dir=await call('/archive',200,{month:M1})
assert.equal(archM1Dir.month,M1)
assert(archM1Dir.orders.some(o=>o.id===s1&&o.lines[0].cost>0),'director sees archived s1 with cost')
assert(archM1Dir.orders.some(o=>o.id===openDebtId),'director sees archived opening debt')
assert(archM1Dir.transfers.some(t=>t.id===tr1),'director sees archived transfer')
assert(archM1Dir.events.some(e=>e.type==='cash'&&e.category==='RENT'),'director sees archived cash')
// Finance (scoped to A only, no viewCost on Production) gets ONLY A records, NO costs, NO audit!
const archM1Fin=await call('/archive',200,{month:M1},fin,'finance')
assert(archM1Fin.orders.every(o=>o.warehouse==='A'),'finance only sees warehouse A')
assert(archM1Fin.events.every(e=>e.warehouse==='A'),'finance only sees warehouse A events')
assert(archM1Fin.orders.every(o=>o.lines.every(l=>l.cost===undefined&&l.batches===undefined)),'finance must not see archived costs')
assert.equal(archM1Fin.meta.summary,undefined,'raw archive must not expose unscoped payroll, sales or costs')
assert.deepEqual(Object.keys(archM1Fin.meta.warehouses),['A'])
assert.equal(archM1Fin.audit.length,0,'finance must not see archived audit')
// Keeper cannot read archive!
await call('/archive',403,{month:M1},keeper,'keeper')
await call('/archive',404,{month:M2})

// --- MONTH 2 (M2): Settle M1 carryovers + return M1 unpaid invoice s2! ---
const m2Ids=[]
const rec2=async(type,data,w='A',day=5)=>{
 const r=await save(act(type,data,w))
 m2Ids.push([r.id,vnIso(M2,day,11,0)])
 return r.id
}
// Finish paying a2 in M2 so the allocate + a1 + a2 trio archives in M2!
await rec2('collect',{ref:a2,paid:150000,before:150000},'A',5)
// Partial return of 1 bao on s2 (sold in M1 from p1 at 475,000/bao!) -> PROVES verifyOrigins works across closed M1!
await rec2('return',{ref:s2,items:[{sku:'NPK16',qty:1}],refund:0,due:2375000},'A',3)
// Pay remaining 1,900,000 of s2 via collect!
await rec2('collect',{ref:s2,paid:1900000,before:1900000},'A',4)
// Sell the 1 returned bao from L1 in M2 (Vàng 5% = 475,000) so L1 is completely depleted again!
await rec2('sell',{customer:'DL01',lines:[{sku:'NPK16',unit:'bao',qty:1}],total:475000,paid:475000,bank:0,card:0},'A',5)
// Convert rsv2 (reserved in M1 while DL02 was Thường, 400k settled so far) to a sale in M2!
await rec2('sell',{customer:'DL02',ticket:rsv2,lines:[{sku:'BVTV1',unit:'chai',qty:2}],total:200000,paid:200000,bank:0,card:0},'A',6)
// Settle COD on d2 -> RUN1 is now completely finished, and DL02 climbs to Bạc (2% off, 800k settled across archived M1 + M2)!
await rec2('cod',{ref:d2,paid:200000,before:200000,bank:0,close:true},'A',7)
// Pay supplier purchase p3 in full! (p3 still has 6 bao in stock so p3 stays pinned for its lot!)
await rec2('pay',{ref:p3,paid:2400000,before:2400000},'A',8)
// Pay remaining M1 salary in M2 -> M1 payslip is now fully paid and will archive when M2 closes!
s=await state()
const m1Slip=s.payslips.find(p=>p.month===M1&&p.staff==='NV001')
const m1Left=m1Slip.base+m1Slip.allowance+m1Slip.commission+m1Slip.bonus-m1Slip.penalty-m1Slip.paid
assert(m1Left>0)
await rec2('payroll',{op:'pay',month:M1,staff:'NV001',method:'bank',paid:m1Left,before:m1Slip.paid},'A',9)
// M2 attendance & finalized paid payroll
await rec2('attendance',{op:'add',staff:'NV001',start:vnIso(M2,10,7,30),end:vnIso(M2,10,17,0),note:'M2'},'A',10)
await rec2('payroll',{op:'draft',month:M2,rev:0},'A',25)
await rec2('payroll',{op:'final',month:M2,rev:1},'A',26)
s=await state()
const m2Slip=s.payslips.find(p=>p.month===M2&&p.staff==='NV001')
const m2Gross=m2Slip.base+m2Slip.allowance+m2Slip.commission+m2Slip.bonus-m2Slip.penalty
await rec2('payroll',{op:'pay',month:M2,staff:'NV001',method:'cash',paid:m2Gross,before:0},'A',27)
await rec2('cash',{direction:'out',category:'UTILITY',paid:600000,reason:'Điện nước M2'},'A',20)
for(const [eid,t] of m2Ids)await retime([eid],t)

// --- CLOSE MONTH 2 & VERIFY ---
const beforeM2=captureMetrics(await state())
await save(act('closePeriod',{month:M2}))
const sAfterM2=await state()
assert.deepEqual(captureMetrics(sAfterM2),beforeM2,'ALL metrics must match before vs after closing M2')
assert(!sAfterM2.orders.some(o=>o.id===s2),'settled s2 archived in M2')
assert(!sAfterM2.purchases.some(p=>p.id===p1),'depleted p1 finally archived in M2!')
assert(!sAfterM2.orders.some(o=>o.id===d1||o.id===d2),'completed RUN1 archived in M2!')
assert(!sAfterM2.orders.some(o=>o.id===a1||o.id===a2),'settled allocate sibling pair a1+a2 archived in M2!')
assert(!sAfterM2.tickets.some(t=>t.id===rsv2),'converted reservation archived in M2!')
assert(!sAfterM2.payPeriods.some(p=>p.month===M1||p.month===M2),'paid M1 & M2 payroll archived in M2!')

// --- MONTH 3 (M3): Quiet sales + finalize M3 payroll + current month M4 activity ---
const m3Ids=[]
const rec3=async(type,data,w='A',day=5)=>{
 const r=await save(act(type,data,w))
 m3Ids.push([r.id,vnIso(M3,day,10,0)])
 return r.id
}
// Sell all 6 bao from p3 (lot L2) to DL01 (Vàng 5% = 2,850,000) -> depletes p3 completely!
await rec3('sell',{customer:'DL01',lines:[{sku:'NPK16',unit:'bao',qty:6}],total:2850000,paid:2850000,bank:2850000,card:0},'A',6)
await rec3('payroll',{op:'draft',month:M3,rev:0},'A',26)
await rec3('payroll',{op:'final',month:M3,rev:1},'A',27)
s=await state()
const m3Slip=s.payslips.find(p=>p.month===M3&&p.staff==='NV001')
const m3Gross=m3Slip.base+m3Slip.allowance+m3Slip.commission+m3Slip.bonus-m3Slip.penalty
if(m3Gross>0)await rec3('payroll',{op:'pay',month:M3,staff:'NV001',method:'cash',paid:m3Gross,before:0},'A',28)
for(const [eid,t] of m3Ids)await retime([eid],t)

// Add current-month (M4) activity BEFORE closing M3 to verify open-month activity survives untouched!
// DL02 is Bạc (2% off, qualified from archived M1 + M2 sales) -> 98,000 for 1 chai BVTV1.
await save(act('sell',{customer:'DL02',lines:[{sku:'BVTV1',unit:'chai',qty:1}],total:98000,paid:98000,bank:0,card:0},'A'))

const beforeM3=captureMetrics(await state())
// Concurrent write race: fire a cash write and closePeriod(M3) simultaneously; Firestore serializes both without corruption!
const [rClose3,rConc]=await Promise.all([
 save(act('closePeriod',{month:M3})),
 save(act('cash',{direction:'out',category:'OUT_OTHER',paid:10000,reason:'Chi đồng thời lúc chốt M3'}))
])
assert(rClose3.id&&rConc.id&&rClose3.id!==rConc.id)
const sAfterM3=await state()
const afterM3=captureMetrics(sAfterM3)
assert.equal(afterM3.all.rev,beforeM3.all.rev,'revenue matches after concurrent M3 close')
assert.equal(afterM3.all.cash,beforeM3.all.cash-10000,'concurrent cash write persisted cleanly')
assert.deepEqual(afterM3.stock,beforeM3.stock)
assert.deepEqual(afterM3.lots,beforeM3.lots)
assert.deepEqual(afterM3.debts,beforeM3.debts)
assert.deepEqual(afterM3.pts,beforeM3.pts)
assert.deepEqual(afterM3.tiers,beforeM3.tiers)
assert(!sAfterM3.purchases.some(p=>p.id===p3),'depleted p3 archived in M3!')
assert(sAfterM3.purchases.some(p=>p.id===p2),'p2 still in stock so p2 stays active!')
assert(sAfterM3.batches.some(b=>b.origin===pExp&&b.expiry==='2025-01-01'&&b.amount===2),'expired lot still preserved across 3 consecutive closes!')
assert.deepEqual(sAfterM3.periods.map(p=>p.month),[M3,M2,M1])

// --- FULL BOOK + ARCHIVES RECOVERY & TAMPER DETECTION ---
const bundle=await readBookAndArchives()
await verifyFullBook(bundle.manifest,bundle.images,bundle.archives)
// Tamper 1 byte in an archive page -> verifyFullBook MUST reject 503!
const badArchives=new Map(bundle.archives)
const badPages=new Map(bundle.archives.get(M1).pages)
const firstKey=[...badPages.keys()][0]
const tampered=Buffer.from(badPages.get(firstKey))
tampered[tampered.length-1]^=1
badPages.set(firstKey,tampered)
badArchives.set(M1,{manifest:bundle.archives.get(M1).manifest,pages:badPages})
await assert.rejects(()=>verifyFullBook(bundle.manifest,bundle.images,badArchives),e=>e.status===503)

// --- CAPACITY BENCHMARK: 150 invoices/day × 30 days (4,500 invoices) ---
// Measure active book size BEFORE closing a full 30-day month vs AFTER closing!
const bench=new Database(':memory:')
try{
 const bTok=await signIn(bench,{login:'giamdoc',password:randomUUID(),code:bootstrap(bench),name:'GD'},true)
 const st=new Store(bench),ep=bench.one('SELECT epoch FROM meta').epoch
 const run=(type,data)=>st.commit(bTok,{type,warehouse:'A',epoch:ep,key:randomUUID(),...data})
 run('catalog',{kind:'product',id:'P1',name:'Phân NPK',group:'Phân bón',brand:'',unit:'bao',kg:50,price:500000,cost:400000,low:0,active:true,rev:0})
 run('catalog',{kind:'supplier',id:'S1',name:'NCC',phone:'',area:'',owner:'',active:true,rev:0})
 run('catalog',{kind:'customer',id:'C1',name:'Đại lý 1',phone:'',area:'',owner:'',tier:'Thường',discount:0,prices:{},active:true,rev:0})
 run('purchase',{supplier:'S1',fee:0,paid:2000000000,lines:[{sku:'P1',unit:'bao',qty:5000,cost:400000,lot:'L1',expiry:'2029-01-01'}]})
 for(let i=0;i<4500;i++){
   run('sell',{customer:i%5===0?'C1':'retail',lines:[{sku:'P1',unit:'bao',qty:1}],total:500000,paid:500000,bank:0,card:0})
 }
 // Backdate all 4,500+ events into M1!
 bench.run('UPDATE events SET time=?',vnIso(M1,15,12,0))
 bench.run('UPDATE documents SET settled=? WHERE settled IS NOT NULL',vnIso(M1,15,12,0))
 const mBefore=measure(pages(bench))
 run('closePeriod',{month:M1})
 const mAfter=measure(pages(bench))
 assert(mAfter.pages<mBefore.pages&&mAfter.bytes<mBefore.bytes,'closing 4,500 invoices must shrink active book dramatically')
 assert(mAfter.pages<30,'active book after closing 4,500 settled invoices stays tiny')
 console.log('PASS 3-month period closing + recovery + tamper + benchmark',JSON.stringify({
   months:[M1,M2,M3],before4500:mBefore,after4500:mAfter,archivePages:bench.pendingArchive.pages.size
 }))
}finally{bench.close()}

await fs.terminate()
