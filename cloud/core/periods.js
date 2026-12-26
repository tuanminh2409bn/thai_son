import {gzipSync,gunzipSync} from 'node:zlib'
import {createHash} from 'node:crypto'
import {check,Rejection} from './database.js'
import {verifyDeposits,verifyReceipts,points} from './commerce.js'
import {verifyLots,cut} from './lots.js'
import {verifyDeliveries} from './dispatch.js'
import {verifyAccounts} from './auth.js'
import {config,ranked} from './policy.js'
import {branchScope,monthRange,scopedEvent} from './staff.js'
import {factors} from './public/sales.js'
import {reportData,vnDate} from './public/reports.js'

const checksum=b=>createHash('sha256').update(b).digest('hex')
const pageLimit=700000
const reportTypes=new Set(['stockOpening','cod','stockDecision','quickReturn','exchange','supplierReturn','reserve','cancelTicket','allocate','cancelTransfer','sell','return','purchase','count','transfer','receive','opening','cash','collect','pay','import','payroll'])
const configTypes=new Set(['creditRule','enablePoints','policy','warehouse','branch','catalog','cashType','staff','setting','closePeriod'])
const keptAuditKinds=new Set(['setup','createUser','updateUser','password'])

const thisMonth=()=>vnDate(Date.now()).slice(0,7)
function nextMonth(month){
 const [y,m]=month.split('-').map(Number)
 return m===12?(y+1)+'-01':y+'-'+String(m+1).padStart(2,'0')
}
export function archiveHashOf(hashes){
 return checksum(JSON.stringify(Object.entries(hashes).sort(([a],[b])=>a.localeCompare(b,'en',{numeric:true}))))
}

// Pack archive records ({t, r}) into gzipped JSONL pages under the Firestore limit.
export function packArchive(records){
 const pages=new Map(),hashes={}
 let page=0,lines=[],bytes=0
 function flush(){
   if(!lines.length)return
   const body=gzipSync(lines.join('\n'))
   check(body.length<=pageLimit,'Bản lưu trữ vượt giới hạn một trang.',413)
   const key='archive-'+page++
   const hash=checksum(body)
   pages.set(key,{body,hash})
   hashes[key]=hash
   lines=[];bytes=0
 }
 for(const rec of records){
   const line=JSON.stringify(rec)
   const n=Buffer.byteLength(line)+1
   check(n<4000000,'Bản ghi lưu trữ quá lớn.',413)
   if(bytes+n>pageLimit||lines.length===256)flush()
   lines.push(line);bytes+=n
 }
 flush()
 return {pages,hashes,archiveHash:archiveHashOf(hashes)}
}

// Verify every archive page hash and unpack records for read-only viewing or recovery.
export function unpackArchive(manifest,pageMap,expectedHash){
 check(manifest&&manifest.hashes&&typeof manifest.hashes==='object','Kho lưu trữ không hợp lệ.',503)
 const actualHash=archiveHashOf(manifest.hashes)
 check(!expectedHash||actualHash===expectedHash,'Kho lưu trữ không khớp mã kiểm toàn vẹn.',503)
 const keys=Object.keys(manifest.hashes).sort((a,b)=>a.localeCompare(b,'en',{numeric:true}))
 const records=[]
 for(const key of keys){
   const body=pageMap.get(key)
   check(body&&checksum(body)===manifest.hashes[key],'Trang lưu trữ '+key+' bị hỏng hoặc thiếu.',503)
   const text=gunzipSync(body,{maxOutputLength:4000000}).toString()
   if(!text)continue
   for(const line of text.split('\n'))if(line)records.push(JSON.parse(line))
 }
 return {records,archiveHash:actualHash}
}

// Filter unpacked archive records to the account's warehouse scope and cost visibility.
export function filterArchive(records,user,actions,db){
 const scope=new Set(user.scope)
 const seeCost=actions.includes('viewCost')
 const admin=user.role==='admin'
 const branches=branchScope(db,user.scope).any
 const payroll=admin||actions.includes('payroll')
 const stripDoc=doc=>{
   if(seeCost)return doc
   const lines=(doc.lines??[]).map(({batches,cost,...l})=>l)
   const credits=(doc.credits??[]).map(c=>({...c,items:(c.items??[]).map(({cost,...l})=>l)}))
   return {...doc,lines,credits}
 }
 const stripEvent=e=>{
   if(seeCost)return e
   const out={...e}
   if(out.items)out.items=out.items.map(({cost,batches,...it})=>it)
   if(out.type==='count')delete out.value
   if(out.type==='quickReturn')delete out.cost
   return out
 }
 let meta={}
 const events=[],orders=[],purchases=[],transfers=[],tickets=[],shifts=[],attendance=[],payslips=[],audit=[]
 for(const {t,r} of records){
   if(t==='meta'){meta=r;continue}
   if(t==='audit'){if(admin)audit.push(r);continue}
   if(t==='payslip'){if(admin||(payroll&&branches.has(r.branch)))payslips.push(r);continue}
   if(t==='attendance'){if(scope.has(r.warehouse)&&(admin||actions.includes('payroll')))attendance.push(r);continue}
   if(t==='transfer'){if(scope.has(r.warehouse)||scope.has(r.to))transfers.push(r);continue}
   if(!scope.has(r.warehouse))continue
   if(t==='event'){
     const event=scopedEvent(stripEvent(r),user,actions)
     if(event)events.push(event)
   }
   else if(t==='order')orders.push(stripDoc(r))
   else if(t==='purchase')purchases.push(stripDoc(r))
   else if(t==='ticket')tickets.push(r)
   else if(t==='shift')shifts.push(r)
 }
 if(!admin){
   // The raw summary also contains other warehouses, unredacted costs and payroll.
   const visible=new Set([...attendance,...payslips].map(r=>r.staff))
   const pick=(obj,ok)=>Object.fromEntries(Object.entries(obj??{}).filter(([k])=>ok(k)))
   meta={...meta,warehouses:pick(meta.warehouses,k=>scope.has(k)),branches:pick(meta.branches,k=>scope.has(k)),
     branchNames:pick(meta.branchNames,k=>branches.has(Number(k))),staffNames:pick(meta.staffNames,k=>visible.has(k))}
   delete meta.summary
 }
 return {meta,events,orders,purchases,transfers,tickets,shifts,attendance,payslips,audit}
}

function docView(row,credits=[]){
 const lines=JSON.parse(row.lines)
 const taken=new Map()
 for(const c of credits)for(const l of c.items)taken.set(l.sku,(taken.get(l.sku)||0)+l.qty)
 for(const l of lines)l.returnedQty=row.returned?l.qty:taken.get(l.sku)||0
 const net=row.total-row.credited,paidNet=row.paid-row.refunded
 return {...row,lines,credits,net,paidNet,due:net-paidNet,[row.kind]:row.partner}
}

// Scoped period summaries for reports. Strips cost fields when viewCost is not allowed.
export function periodsView(db,scope,actions){
 const seeCost=actions.includes('viewCost')
 const allowed=new Set(scope)
 const branchSet=actions.includes('payroll')?branchScope(db,scope).complete:new Set()
 return db.all(`SELECT p.month,p.closed,p.summary,p.archiveHash,e.time closedAt,e.actor closedBy
   FROM periods p JOIN events e ON e.id=p.closed ORDER BY p.month DESC`).map(r=>{
   const raw=JSON.parse(r.summary)
   const daily=(raw.daily??[]).filter(d=>allowed.has(d.warehouse)).map(d=>seeCost?d:{
     ...d,cogs:null,waste:null,internal:null,counted:null,
     missingCost:(d.missingCost??0)+((d.sales||d.returns||d.waste||d.internal||d.counted)?1:0)
   })
   return {
     month:r.month,closed:r.closed,closedAt:r.closedAt,closedBy:r.closedBy,archiveHash:r.archiveHash,
     counts:raw.counts,
     summary:{
       daily,
       items:(raw.items??[]).filter(x=>allowed.has(x[1])),
       clients:(raw.clients??[]).filter(x=>allowed.has(x[1])),
       payroll:(raw.payroll??[]).filter(x=>branchSet.has(x[1]))
     }
   }
 })
}

// Build a director-level view of the database for pre/post-close exact comparison.
function directorSnapshot(db){
 const warehouses=db.all('SELECT id,name,branch FROM warehouses ORDER BY id')
 const scope=warehouses.map(w=>w.id)
 const products=db.all('SELECT * FROM products ORDER BY sku').map(p=>({...p,group:p.category,units:JSON.parse(p.units||'{}')}))
 const base={},stock={}
 for(const w of scope){
   const rows=new Map(db.all('SELECT sku,amount FROM stock WHERE warehouse=?',w).map(r=>[r.sku,r.amount]))
   base[w]=Object.fromEntries(products.map(p=>[p.sku,rows.get(p.sku)??0]))
   stock[w]=Object.fromEntries(products.map(p=>[p.sku,base[w][p.sku]/(p.kg||1)]))
 }
 const credits=new Map()
 for(const r of db.all('SELECT c.*,e.time FROM credits c JOIN events e ON e.id=c.id ORDER BY e.seq')){
   if(!credits.has(r.original))credits.set(r.original,[])
   credits.get(r.original).push({...r,items:JSON.parse(r.items)})
 }
 const docs=kind=>db.all(`SELECT d.*,e.time issued,json_extract(e.details,'$.dueDate') dueDate
   FROM documents d JOIN events e ON e.id=d.id WHERE kind=? ORDER BY d.rowid DESC`,kind).map(r=>docView(r,credits.get(r.id)))
 const events=db.all('SELECT id,actor,role,time,type,warehouse,details FROM events ORDER BY seq DESC').map(({details,...e})=>({...e,...JSON.parse(details)}))
 const orders=docs('customer'),purchases=docs('supplier')
 const branchList=db.all('SELECT * FROM branches ORDER BY id')
 const state={
   warehouses:Object.fromEntries(warehouses.map(w=>[w.id,w.name])),
   branches:Object.fromEntries(warehouses.map(w=>[w.id,w.branch])),
   branchNames:Object.fromEntries(branchList.map(b=>[b.id,b.name])),
   products,base,stock,orders,purchases,events,
   cashTypes:db.all('SELECT * FROM cashTypes ORDER BY rowid'),
   payrollCost:db.all(`SELECT p.month,s.branch,sum(s.base+s.allowance+s.commission+s.bonus-s.penalty) amount
     FROM payslips s JOIN payPeriods p ON p.month=s.month WHERE p.final IS NOT NULL GROUP BY p.month,s.branch`),
   periods:periodsView(db,scope,['viewCost','payroll'])
 }
 const rep=reportData(state,'')
 const partners=db.all("SELECT * FROM partners WHERE kind='customer' ORDER BY id").map(p=>({...p,prices:JSON.parse(p.prices)}))
 const policy=config(db)
 const tiers=ranked(db,partners,policy,true).map(c=>[c.id,c.tier,c.discount,c.qualified??0])
 const pts=[...points(db).entries()].filter(([,v])=>v!==0).sort(([a],[b])=>a.localeCompare(b))
 const debts=[...orders,...purchases].filter(d=>d.due).map(d=>[d.kind,d.warehouse,d.partner,d.id,d.due]).sort((a,b)=>a[3].localeCompare(b[3]))
 const stockRows=db.all('SELECT warehouse,sku,amount FROM stock ORDER BY warehouse,sku').map(r=>[r.warehouse,r.sku,r.amount])
 const lotRows=db.all('SELECT warehouse,sku,origin,lot,expiry,amount,cost FROM batches WHERE amount>0 ORDER BY warehouse,sku,origin,lot,expiry,id')
   .map(r=>[r.warehouse,r.sku,r.origin,r.lot,r.expiry,r.amount,r.cost])
 const goods=[...rep.goods].sort((a,b)=>a[0].localeCompare(b[0]))
 const clients=[...rep.clients].sort((a,b)=>String(a[0]).localeCompare(String(b[0])))
 return {
   revenue:rep.revenue,cash:rep.cash,debtor:rep.debtor,creditor:rep.creditor,
   profitLoss:rep.profitLoss,byDay:rep.sheets['Doanh thu'],goods,clients,
   stockRows,lotRows,debts,pts,tiers
 }
}

// Compute delivery remaining COD and vehicle run per delivery document.
function deliveryState(events,deliveries){
 const delSet=new Set(deliveries.map(d=>d.id))
 const info=new Map(deliveries.map(d=>[d.id,{stage:d.stage,warehouse:d.warehouse,left:0,run:null}]))
 for(const e of events){
   if(!['deliver','inspectBack','cod','return'].includes(e.type))continue
   const ref=e.data.ref
   if(!ref||!delSet.has(ref)||(e.type==='return'&&!e.data.handover))continue
   const r=info.get(ref)
   if(e.type==='cod'){
     r.left=e.data.closed?0:r.left-e.data.amount
   }else if(e.type==='deliver'&&e.data.stage===1){
     r.left=e.data.trip===undefined?0:(e.data.trip.cod??0)
     if(e.data.trip?.run)r.run=e.data.trip.run
   }
 }
 return info
}

// Build archived-only summary (daily, items, clients, tierSales, payroll, counts)
// using the exact same formulas as public/reports.js.
function buildSummary(db,archEvents,archDocs,archCreditsByDoc,archPayMonths,counts){
 const whBranch=new Map(db.all('SELECT id,branch FROM warehouses').map(w=>[w.id,w.branch]))
 const types=new Map(db.all('SELECT * FROM cashTypes').map(t=>[t.id,t]))
 const products=new Map(db.all('SELECT sku,kg,unit FROM products').map(p=>[p.sku,p]))
 const docMap=new Map(archDocs.map(d=>[d.id,docView(d,archCreditsByDoc.get(d.id)??[])]))
 const dailyMap=new Map(),itemMap=new Map(),clientMap=new Map(),tierMap=new Map()
 const known=n=>Number.isSafeInteger(n)
 const getDay=(day,w)=>{
   const k=day+'|'+w
   let d=dailyMap.get(k)
   if(!d){
     d={day,warehouse:w,branch:whBranch.get(w)??0,sales:0,returns:0,cogs:0,waste:0,internal:0,counted:0,otherIn:0,otherOut:0,cash:0,opex:{},missingCost:0,missingCount:0}
     dailyMap.set(k,d)
   }
   return d
 }
 const addItem=(m,w,sku,amt,val)=>{
   const k=JSON.stringify([m,w,sku])
   const r=itemMap.get(k)??[m,w,sku,0,0]
   r[3]+=amt;r[4]+=val;itemMap.set(k,r)
 }
 const addClient=(m,w,partner,name,orders,val)=>{
   const k=JSON.stringify([m,w,partner])
   const r=clientMap.get(k)??[m,w,partner,name,0,0]
   r[4]+=orders;r[5]+=val;clientMap.set(k,r)
 }
 for(const e of archEvents){
   if(!reportTypes.has(e.type))continue
   const day=vnDate(e.time),m=day.slice(0,7),w=e.warehouse,d=getDay(day,w),data=e.data
   if(e.type==='stockDecision'&&data.decision==='approve'){
     for(const l of data.items??[]){
       if(!known(l.cost)){d.missingCost++;continue}
       const value=l.delta<0?-l.cost:l.cost
       if(data.kind==='inventory')d.counted+=value
       else if(data.kind==='waste')d.waste+=-value
       else d.internal+=-value
     }
   }
   if(e.type==='count'&&data.qty!==data.before){
     if(known(data.value))d.counted+=data.value
     else d.missingCount++
   }
   if(e.type==='cash'&&data.amount){
     const t=types.get(data.category),kind=t?.pnl??(data.amount<0?'operating':'other')
     if(kind==='operating'){
       const key=t?.id??''
       d.opex[key]=(d.opex[key]??0)-data.amount
     }else if(kind==='other'){
       if(data.amount>0)d.otherIn+=data.amount
       else d.otherOut+=-data.amount
     }
   }
   if(data.amount)d.cash+=data.amount
   if(e.type==='quickReturn'){
     d.returns+=data.credit
     if(known(data.cost))d.cogs-=data.cost
     else d.missingCost++
     addItem(m,w,data.sku,-data.baseAmount,-data.credit)
     addClient(m,w,'','Trả không có đơn gốc',0,-data.credit)
   }
   const sale=e.type==='sell',returned=e.type==='return'||e.type==='exchange'
   if(sale||returned){
     const order=docMap.get(sale?e.id:data.ref)
     check(order,'Thiếu chứng từ gốc khi tổng hợp chốt kỳ.',500)
     const value=sale?order.total:-(data.credit??order.total)
     const items=returned&&data.items?data.items:order.lines
     const allKnown=items.every(l=>known(l.cost))
     const cost=allKnown?items.reduce((s,l)=>s+l.cost,0)*(sale?1:-1):null
     if(sale)d.sales+=value
     else d.returns+=-value
     if(allKnown)d.cogs+=cost
     else d.missingCost++
     addClient(m,w,order.customer,order.name,sale?1:0,value)
     for(const it of items)addItem(m,w,it.sku,it.amount*(sale?1:-1),(it.value??it.subtotal)*(sale?1:-1))
   }
 }
 for(const doc of archDocs){
   if(doc.kind==='customer'&&doc.returned===0&&doc.opening===0&&doc.settled&&doc.partner!=='retail'){
     const day=vnDate(doc.settled),k=JSON.stringify([doc.partner,day])
     tierMap.set(k,(tierMap.get(k)??0)+(doc.total-doc.credited))
   }
 }
 const payroll=[]
 for(const pm of archPayMonths){
   for(const r of db.all('SELECT branch,sum(base+allowance+commission+bonus-penalty) amount FROM payslips WHERE month=? GROUP BY branch',pm)){
     payroll.push([pm,r.branch,r.amount])
   }
 }
 const daily=[...dailyMap.values()].sort((a,b)=>a.day.localeCompare(b.day)||a.warehouse.localeCompare(b.warehouse))
 const items=[...itemMap.values()].sort((a,b)=>a[0].localeCompare(b[0])||a[1].localeCompare(b[1])||a[2].localeCompare(b[2]))
 const clients=[...clientMap.values()].sort((a,b)=>a[0].localeCompare(b[0])||a[1].localeCompare(b[1])||a[2].localeCompare(b[2]))
 const tierSales=[...tierMap.entries()].map(([k,amt])=>[...JSON.parse(k),amt]).sort((a,b)=>a[1].localeCompare(b[1])||a[0].localeCompare(b[0]))
 // unused products map check avoided
 void products
 return {daily,items,clients,tierSales,payroll,counts}
}

// Compute updated carry rows (lot, count, recordedLot, points, partner) for archived rows.
function updateCarry(db,archEvents,archDocs,archCreditsByDoc,archOpenings,archTransfers,keepEvents){
 const key=(w,sku)=>JSON.stringify([w,sku])
 const products=new Map(db.all('SELECT sku,kg,unit,units FROM products').map(p=>[p.sku,p]))
 // 1. Count checkpoints & lastReduction
 const counts=new Map(),lastReduction=new Map()
 for(const r of db.all("SELECT key,value FROM carry WHERE kind='count'")){
   const v=JSON.parse(r.value)
   counts.set(r.key,{seq:v.seq,amount:v.amount})
   if(Number.isSafeInteger(v.lastReduction))lastReduction.set(r.key,v.lastReduction)
 }
 for(const e of archEvents){
   if(e.type!=='count')continue
   const {sku,unit,qty,before}=e.data
   const group=key(e.warehouse,sku),p=products.get(sku)
   const amount=qty*factors(p)[unit??p.unit]
   counts.set(group,{seq:e.seq,amount})
   if(before>qty)lastReduction.set(group,e.seq)
 }
 const adjust=(w,sku,seq,delta)=>{
   const c=counts.get(key(w,sku))
   if(c&&seq>c.seq)c.amount+=delta
 }
 // 2. Lot balances carried forward
 const balances=new Map()
 for(const r of db.all("SELECT key,value FROM carry WHERE kind='lot'")){
   const [w,sku,origin]=JSON.parse(r.key),v=JSON.parse(r.value)
   balances.set(r.key,{w,sku,origin,amount:BigInt(v.amount),cost:BigInt(v.cost)})
 }
 const addLot=(w,sku,b,sign)=>{
   if(!b.origin)return
   const k=JSON.stringify([w,sku,b.origin])
   const t=balances.get(k)??{w,sku,origin:b.origin,amount:0n,cost:0n}
   t.amount+=BigInt(b.amount)*BigInt(sign)
   t.cost+=BigInt(b.cost)*BigInt(sign)
   balances.set(k,t)
 }
 const recorded=new Set()
 const markRecorded=(w,sku)=>recorded.add(JSON.stringify([w,sku]))
 const evSeq=new Map(archEvents.map(e=>[e.id,e.seq]))
 for(const d of archDocs){
   if(d.opening)continue
   const seq=evSeq.get(d.id),purchase=d.kind==='supplier'
   const lines=JSON.parse(d.lines)
   for(const l of lines){
     adjust(d.warehouse,l.sku,seq,purchase?l.amount:-l.amount)
     if(l.batches?.length||l.expiry||l.lot)markRecorded(d.warehouse,l.sku)
     for(const b of l.batches??[])addLot(d.warehouse,l.sku,b,purchase?1:-1)
   }
   for(const c of archCreditsByDoc.get(d.id)??[]){
     const cseq=evSeq.get(c.id)
     for(const item of c.items){
       const line=lines.find(l=>l.sku===item.sku)
       adjust(d.warehouse,item.sku,cseq,purchase?-item.amount:item.amount)
       if(!line?.batches?.length)continue
       if(purchase){
         addLot(d.warehouse,item.sku,{origin:d.id,amount:item.amount,cost:item.cost},-1)
       }else{
         const offset=line.offset??0
         for(const b of cut(line.batches,offset,item.amount))addLot(d.warehouse,item.sku,b,1)
         line.offset=offset+item.amount
       }
     }
   }
 }
 for(const o of archOpenings){
   adjust(o.warehouse,o.sku,evSeq.get(o.id),o.amount)
   markRecorded(o.warehouse,o.sku)
   addLot(o.warehouse,o.sku,{origin:o.id,amount:o.amount,cost:o.cost},1)
 }
 const units=new Map()
 for(const t of archTransfers){
   adjust(t.warehouse,t.sku,evSeq.get(t.id),-t.amount)
   units.set(t.id,{sku:t.sku,factor:t.amount/t.qty})
   const batches=JSON.parse(t.batches)
   if(!batches.length)continue
   markRecorded(t.warehouse,t.sku)
   if(t.accepted>0)markRecorded(t.destination,t.sku)
   const accepted=t.accepted*(t.amount/t.qty)
   for(const b of batches)addLot(t.warehouse,t.sku,b,-1)
   for(const b of cut(batches,0,accepted))addLot(t.destination,t.sku,b,1)
   if(t.cancelled)for(const b of cut(batches,accepted,t.amount-accepted))addLot(t.warehouse,t.sku,b,1)
 }
 for(const e of archEvents){
   const data=e.data
   if(e.type==='receive'||e.type==='cancelTransfer'){
     const t=units.get(data.ref)
     if(t)adjust(e.warehouse,t.sku,e.seq,t.factor*data.qty)
   }else if(e.type==='quickReturn'){
     adjust(e.warehouse,data.sku,e.seq,data.baseAmount)
   }else if(e.type==='stockDecision'&&data.decision==='approve'){
     for(const item of data.items??[]){
       adjust(e.warehouse,item.sku,e.seq,item.delta)
       if(item.batches?.length)markRecorded(e.warehouse,item.sku)
       for(const b of item.batches??[])addLot(e.warehouse,item.sku,b,Math.sign(item.delta))
     }
   }
 }
 // 3. Points carried forward
 const ptsDelta=new Map()
 const rewardStmt=db.db.prepare('SELECT customer,spent,step FROM rewards WHERE id=?')
 for(const d of archDocs){
   const r=rewardStmt.get(d.id)
   if(!r)continue
   const earned=(d.settled===null||r.step===0)?0:Math.trunc((d.total-d.credited)/r.step)
   const delta=earned-r.spent
   if(delta)ptsDelta.set(r.customer,(ptsDelta.get(r.customer)??0)+delta)
 }
 // Write updated carry rows
 db.run("DELETE FROM carry WHERE kind IN ('count','lot')")
 const upsert=db.db.prepare('INSERT OR REPLACE INTO carry(kind,key,value) VALUES(?,?,?)')
 for(const [group,c] of counts){
   const lr=lastReduction.get(group)
   upsert.run('count',group,JSON.stringify({seq:c.seq,amount:c.amount,...(lr!==undefined?{lastReduction:lr}:{})}))
 }
 for(const [k,b] of balances){
   if(!keepEvents.has(b.origin))continue
   if(b.amount!==0n||b.cost!==0n)upsert.run('lot',k,JSON.stringify({amount:String(b.amount),cost:String(b.cost)}))
 }
 const ignore=db.db.prepare('INSERT OR IGNORE INTO carry(kind,key,value) VALUES(?,?,?)')
 for(const k of recorded)ignore.run('recordedLot',k,'1')
 for(const d of archDocs)ignore.run('partner',JSON.stringify([d.kind,d.warehouse,d.partner]),'1')
 for(const [customer,delta] of ptsDelta){
   const prev=db.one("SELECT json_extract(value,'$') v FROM carry WHERE kind='points' AND key=?",customer)?.v??0
   const next=prev+delta
   if(next===0)db.run("DELETE FROM carry WHERE kind='points' AND key=?",customer)
   else upsert.run('points',customer,JSON.stringify(next))
 }
}

// Close month M: archive settled transactions through the end of M into a
// read-only archive bundle, retain open/unpaid/in-stock chains, carry balances
// forward, and self-verify every invariant inside the same SQLite transaction.
export function closePeriod(db,user,a,id){
 check(user.role==='admin','Chỉ Giám đốc được chốt kỳ sổ.',403)
 const month=a.month
 const {to:cutoff}=monthRange(month)
 const endDay=month+'-31'
 check(month<thisMonth(),'Chỉ chốt kỳ cho tháng đã kết thúc.')
 check(!db.one('SELECT 1 FROM periods WHERE month=?',month),'Tháng này đã chốt sổ.',409)
 const last=db.one('SELECT max(month) m FROM periods')?.m
 if(last){
   check(month>last,'Tháng này nằm trong kỳ đã chốt.',409)
   check(month===nextMonth(last),'Cần chốt lần lượt từng tháng, tiếp theo là '+nextMonth(last)+'.',409)
 }
 // Operational pre-conditions for month <= M
 check(!db.one('SELECT 1 FROM shifts s JOIN events e ON e.id=s.id WHERE s.closed IS NULL AND e.time<?',cutoff),
   'Còn ca bán hàng chưa kết trong kỳ.',409)
 check(!db.one(`SELECT 1 FROM events d WHERE d.type='stockDraft' AND d.time<?
   AND NOT EXISTS (SELECT 1 FROM events x WHERE x.type='stockDecision' AND json_extract(x.details,'$.ref')=d.id)`,cutoff),
   'Còn phiếu kho chờ duyệt trong kỳ.',409)
 check(!db.one('SELECT 1 FROM transfers t JOIN events e ON e.id=t.id WHERE t.received=0 AND t.cancelled=0 AND e.time<?',cutoff),
   'Còn phiếu chuyển kho chưa nhận xong trong kỳ.',409)
 check(!db.one('SELECT 1 FROM attendance WHERE removed IS NULL AND day<=? AND (end IS NULL OR approved IS NULL)',endDay),
   'Còn lượt chấm công chưa chấm ra hoặc chưa duyệt trong kỳ.',409)
 check(!db.one('SELECT 1 FROM payPeriods WHERE month<=? AND final IS NULL',month),
   'Còn bảng lương chưa chốt trong kỳ.',409)
 check(!db.one(`SELECT 1 FROM attendance WHERE removed IS NULL AND day<=?
   AND substr(day,1,7) NOT IN (SELECT month FROM payPeriods WHERE final IS NOT NULL)`,endDay),
   'Cần lập và chốt bảng lương cho các tháng có chấm công trong kỳ.',409)
 if(db.one('SELECT 1 FROM staff LIMIT 1')){
   check(db.one('SELECT 1 FROM payPeriods WHERE month=? AND final IS NOT NULL',month),
     'Cần lập và chốt bảng lương tháng '+month.slice(5)+'/'+month.slice(0,4)+' trước khi chốt kỳ.',409)
 }

 // Snapshot exact metrics before any deletion for post-close verification.
 const before=directorSnapshot(db)

 // Load active rows to compute the closed-set dependency graph.
 const allEvents=db.all('SELECT * FROM events ORDER BY seq').map(e=>({...e,data:JSON.parse(e.details)}))
 const evById=new Map(allEvents.map(e=>[e.id,e]))
 const allDocs=db.all('SELECT * FROM documents')
 const docById=new Map(allDocs.map(d=>[d.id,{...d,lineArr:JSON.parse(d.lines)}]))
 const allCredits=db.all('SELECT c.*,e.time FROM credits c JOIN events e ON e.id=c.id ORDER BY e.seq')
   .map(c=>({...c,items:JSON.parse(c.items)}))
 const creditsByDoc=new Map()
 for(const c of allCredits){
   if(!creditsByDoc.has(c.original))creditsByDoc.set(c.original,[])
   creditsByDoc.get(c.original).push(c)
 }
 const allTickets=db.all('SELECT * FROM tickets')
 const allTransfers=db.all('SELECT * FROM transfers')
 const allShifts=db.all('SELECT * FROM shifts')
 const allOpenings=db.all('SELECT * FROM openings')
 const allSpecials=db.all('SELECT * FROM specials')
 const allVouchers=db.all('SELECT * FROM vouchers')
 const allDeliveries=db.all('SELECT s.*,d.warehouse FROM delivery s JOIN documents d ON d.id=s.id')
 const delInfo=deliveryState(allEvents,allDeliveries)
 const runGroups=new Map()
 for(const [did,info] of delInfo){
   if(!info.run)continue
   const k=info.warehouse+':'+info.run
   if(!runGroups.has(k))runGroups.set(k,[])
   runGroups.get(k).push(did)
 }
 const allAttendance=db.all('SELECT * FROM attendance')
 const allPayPeriods=db.all('SELECT * FROM payPeriods')
 const allPayslips=db.all('SELECT * FROM payslips')

 // Index reverse lookups for closure.
 const eventsByDocRef=new Map(),allocByDoc=new Map(),decisionByDraft=new Map(),transferEvents=new Map()
 for(const e of allEvents){
   const ref=e.data.ref
   if(['collect','pay','cod','deliver','inspectBack','return','supplierReturn','exchange'].includes(e.type)&&ref){
     if(!eventsByDocRef.has(ref))eventsByDocRef.set(ref,[])
     eventsByDocRef.get(ref).push(e.id)
   }
   if(e.type==='allocate'){
     for(const sp of e.data.splits??[]){
       if(!allocByDoc.has(sp.ref))allocByDoc.set(sp.ref,[])
       allocByDoc.get(sp.ref).push(e.id)
     }
   }
   if(e.type==='stockDecision'&&ref)decisionByDraft.set(ref,e.id)
   if((e.type==='receive'||e.type==='cancelTransfer')&&ref){
     if(!transferEvents.has(ref))transferEvents.set(ref,[])
     transferEvents.get(ref).push(e.id)
   }
 }

 const keepEvents=new Set(),keepDocs=new Set(),keepMonths=new Set()
 const addEv=eid=>{if(eid&&evById.has(eid)&&!keepEvents.has(eid)){keepEvents.add(eid);return true}return false}
 const addDoc=did=>{if(did&&docById.has(did)&&!keepDocs.has(did)){keepDocs.add(did);addEv(did);return true}return false}

 // Seed everything that must stay active.
 for(const e of allEvents)if(e.time>=cutoff||configTypes.has(e.type))addEv(e.id)
 for(const r of db.all('SELECT event FROM policies'))addEv(r.event)
 for(const r of db.all('SELECT id FROM imports'))addEv(r.id)
 for(const r of db.all('SELECT closed FROM periods'))addEv(r.closed)
 for(const v of allVouchers){addEv(v.source);if(v.used)addDoc(v.used)}
 for(const s of allSpecials){
   if(!s.closed||s.end>=endDay||evById.get(s.closed)?.time>=cutoff){addEv(s.id);if(s.closed)addEv(s.closed)}
 }
 for(const b of db.all("SELECT DISTINCT origin FROM batches WHERE amount>0 AND origin<>''")){
   addEv(b.origin);if(docById.has(b.origin))addDoc(b.origin)
 }
 for(const d of allDocs){
   const due=d.total-d.credited-d.paid+d.refunded
   const del=delInfo.get(d.id)
   const delDone=!del||del.stage===6||(del.stage===2&&del.left===0)
   if(due!==0||evById.get(d.id).time>=cutoff||!delDone)addDoc(d.id)
 }
 for(const t of allTickets)if(!t.closed)addEv(t.id)
 for(const s of allShifts)if(!s.closed)addEv(s.id)
 for(const t of allTransfers)if(!t.received&&!t.cancelled)addEv(t.id)
 for(const p of allPayPeriods){
   const slips=allPayslips.filter(s=>s.month===p.month)
   const unpaid=slips.some(s=>s.base+s.allowance+s.commission+s.bonus-s.penalty>s.paid)
   if(p.month>month||!p.final||unpaid)keepMonths.add(p.month)
 }
 for(const att of allAttendance){
   if(att.day>endDay||(!att.removed&&(!att.end||!att.approved)))addEv(att.id)
 }

 // Fixed-point closure over all FK and business dependencies.
 let grew=true
 while(grew){
   grew=false
   const ev=eid=>{if(addEv(eid))grew=true}
   const doc=did=>{if(addDoc(did))grew=true}
   for(const m of keepMonths){
     const p=allPayPeriods.find(x=>x.month===m)
     if(p){ev(p.created);if(p.final)ev(p.final)}
     for(const e of allEvents)if(e.type==='payroll'&&e.data.month===m)ev(e.id)
   }
   for(const eid of [...keepEvents]){
     const e=evById.get(eid)
     if(docById.has(eid))doc(eid)
     if(e.type==='payroll'&&e.data.month&&!keepMonths.has(e.data.month)){keepMonths.add(e.data.month);grew=true}
     if(['collect','pay','cod','deliver','inspectBack','return','supplierReturn'].includes(e.type)&&e.data.ref)doc(e.data.ref)
     if(e.type==='exchange'){doc(e.data.ref);doc(e.data.replacement)}
     if(e.data.exchange)ev(e.data.exchange)
     if(e.type==='allocate')for(const sp of e.data.splits??[])doc(sp.ref)
     if(e.type==='stockDecision'){
       if(e.data.ref)ev(e.data.ref)
       for(const it of e.data.items??[])for(const b of it.batches??[])if(b.origin){ev(b.origin);if(docById.has(b.origin))doc(b.origin)}
     }
     if(e.type==='stockDraft'&&decisionByDraft.has(eid))ev(decisionByDraft.get(eid))
     if((e.type==='receive'||e.type==='cancelTransfer')&&e.data.ref)ev(e.data.ref)
     if((e.type==='cancelTicket'||e.type==='cancelSpecial')&&e.data.ref)ev(e.data.ref)
     if(e.type==='clock'&&e.data.op==='out'&&e.data.ref)ev(e.data.ref)
     if(e.type==='attendance'&&e.data.ref)ev(e.data.ref)
   }
   for(const did of [...keepDocs]){
     ev(did)
     for(const c of creditsByDoc.get(did)??[])ev(c.id)
     for(const l of docById.get(did).lineArr)for(const b of l.batches??[])if(b.origin){ev(b.origin);if(docById.has(b.origin))doc(b.origin)}
     for(const refEv of eventsByDocRef.get(did)??[])ev(refEv)
     for(const alEv of allocByDoc.get(did)??[])ev(alEv)
     const del=delInfo.get(did)
     if(del?.run)for(const sib of runGroups.get(del.warehouse+':'+del.run)??[])doc(sib)
   }
   for(const t of allTickets){
     if(keepEvents.has(t.id)||(t.closed&&keepEvents.has(t.closed))){
       ev(t.id);if(t.closed){ev(t.closed);if(!t.cancelled)doc(t.closed)}
     }
   }
   for(const t of allTransfers){
     if(keepEvents.has(t.id)){
       for(const te of transferEvents.get(t.id)??[])ev(te)
       for(const b of JSON.parse(t.batches))if(b.origin){ev(b.origin);if(docById.has(b.origin))doc(b.origin)}
     }
   }
   for(const s of allShifts)if(keepEvents.has(s.id)||(s.closed&&keepEvents.has(s.closed))){ev(s.id);if(s.closed)ev(s.closed)}
   for(const s of allSpecials)if(keepEvents.has(s.id)||(s.closed&&keepEvents.has(s.closed))){ev(s.id);if(s.closed)ev(s.closed)}
   for(const att of allAttendance)if(keepEvents.has(att.id)){if(att.approved)ev(att.approved);if(att.removed)ev(att.removed)}
 }

 // Partition rows into archived vs kept.
 const archEvents=allEvents.filter(e=>!keepEvents.has(e.id))
 const archEventIds=new Set(archEvents.map(e=>e.id))
 const archDocs=allDocs.filter(d=>!keepDocs.has(d.id))
 const archDocIds=new Set(archDocs.map(d=>d.id))
 const archCredits=allCredits.filter(c=>archDocIds.has(c.original))
 const archCreditsByDoc=new Map()
 for(const c of archCredits){
   if(!archCreditsByDoc.has(c.original))archCreditsByDoc.set(c.original,[])
   archCreditsByDoc.get(c.original).push(c)
 }
 const archTickets=allTickets.filter(t=>archEventIds.has(t.id))
 const archTransfers=allTransfers.filter(t=>archEventIds.has(t.id))
 const archShifts=allShifts.filter(s=>archEventIds.has(s.id))
 const archOpenings=allOpenings.filter(o=>archEventIds.has(o.id))
 const archSpecials=allSpecials.filter(s=>archEventIds.has(s.id))
 const archAttendance=allAttendance.filter(a=>archEventIds.has(a.id))
 const archPayMonths=allPayPeriods.filter(p=>!keepMonths.has(p.month)).map(p=>p.month)
 const archPayMonthSet=new Set(archPayMonths)
 const archPayslips=allPayslips.filter(s=>archPayMonthSet.has(s.month))
 const archAudit=db.all('SELECT * FROM audit WHERE time<? ORDER BY seq',cutoff).filter(r=>!keptAuditKinds.has(r.kind))

 const counts={
   events:archEvents.length,
   orders:archDocs.filter(d=>d.kind==='customer').length,
   purchases:archDocs.filter(d=>d.kind==='supplier').length,
   credits:archCredits.length,
   transfers:archTransfers.length,
   tickets:archTickets.length,
   shifts:archShifts.length,
   attendance:archAttendance.length,
   payslips:archPayslips.length,
   audit:archAudit.length
 }
 const summary=buildSummary(db,archEvents,archDocs,archCreditsByDoc,archPayMonths,counts)

 // Build immutable read-only archive records.
 const closedAt=evById.get(id).time
 const meta={
   month,closedAt,closedBy:user.login,closeEvent:id,
   warehouses:Object.fromEntries(db.all('SELECT id,name FROM warehouses').map(w=>[w.id,w.name])),
   branches:Object.fromEntries(db.all('SELECT id,branch FROM warehouses').map(w=>[w.id,w.branch])),
   branchNames:Object.fromEntries(db.all('SELECT id,name FROM branches').map(b=>[b.id,b.name])),
   cashTypes:db.all('SELECT id,name,direction,pnl FROM cashTypes'),
   staffNames:Object.fromEntries(db.all('SELECT id,name FROM staff').map(s=>[s.id,s.name])),
   counts,summary
 }
 const archiveRecords=[{t:'meta',r:meta}]
 for(const e of archEvents){const {details,data,request,fingerprint,...head}=e;archiveRecords.push({t:'event',r:{...head,...data}})}
 for(const d of archDocs){
   const v=docView(d,archCreditsByDoc.get(d.id)??[])
   v.issued=evById.get(d.id).time
   v.dueDate=evById.get(d.id).data.dueDate??null
   archiveRecords.push({t:d.kind==='customer'?'order':'purchase',r:v})
 }
 for(const t of archTransfers)archiveRecords.push({t:'transfer',r:{id:t.id,warehouse:t.warehouse,to:t.destination,sku:t.sku,qty:t.qty,unit:t.unit,received:!!t.received,accepted:t.accepted,cancelled:t.cancelled}})
 for(const t of archTickets)archiveRecords.push({t:'ticket',r:{...t,lines:JSON.parse(t.lines)}})
 for(const s of archShifts)archiveRecords.push({t:'shift',r:s})
 for(const att of archAttendance)archiveRecords.push({t:'attendance',r:att})
 for(const ps of archPayslips)archiveRecords.push({t:'payslip',r:{...ps,details:JSON.parse(ps.details)}})
 for(const au of archAudit)archiveRecords.push({t:'audit',r:au})
 const packed=packArchive(archiveRecords)

 // Apply carry-forward, record period, and delete archived rows in FK-safe order.
 updateCarry(db,archEvents,archDocs,archCreditsByDoc,archOpenings,archTransfers,keepEvents)
 db.run('INSERT INTO periods(month,closed,summary,archiveHash) VALUES(?,?,?,?)',month,id,JSON.stringify(summary),packed.archiveHash)
 const delByList=(sql,list)=>{
   if(!list.length)return
   db.run(sql,JSON.stringify(list))
 }
 const docList=[...archDocIds],evList=[...archEventIds]
 delByList('DELETE FROM rewards WHERE id IN (SELECT value FROM json_each(?))',docList)
 delByList('DELETE FROM delivery WHERE id IN (SELECT value FROM json_each(?))',docList)
 delByList('DELETE FROM credits WHERE original IN (SELECT value FROM json_each(?))',docList)
 delByList('DELETE FROM tickets WHERE id IN (SELECT value FROM json_each(?))',archTickets.map(t=>t.id))
 delByList('DELETE FROM transfers WHERE id IN (SELECT value FROM json_each(?))',archTransfers.map(t=>t.id))
 delByList('DELETE FROM shifts WHERE id IN (SELECT value FROM json_each(?))',archShifts.map(s=>s.id))
 delByList('DELETE FROM openings WHERE id IN (SELECT value FROM json_each(?))',archOpenings.map(o=>o.id))
 delByList('DELETE FROM specials WHERE id IN (SELECT value FROM json_each(?))',archSpecials.map(s=>s.id))
 delByList('DELETE FROM attendance WHERE id IN (SELECT value FROM json_each(?))',archAttendance.map(a=>a.id))
 delByList('DELETE FROM payslips WHERE month IN (SELECT value FROM json_each(?))',archPayMonths)
 delByList('DELETE FROM payPeriods WHERE month IN (SELECT value FROM json_each(?))',archPayMonths)
 delByList('DELETE FROM batches WHERE amount=0 AND cost=0 AND origin IN (SELECT value FROM json_each(?))',evList)
 delByList('DELETE FROM documents WHERE id IN (SELECT value FROM json_each(?))',docList)
 delByList('DELETE FROM events WHERE id IN (SELECT value FROM json_each(?))',evList)
 delByList('DELETE FROM audit WHERE seq IN (SELECT value FROM json_each(?))',archAudit.map(a=>a.seq))
 db.audit(user.login,'closePeriod',month,{closed:id,counts,archiveHash:packed.archiveHash})

 // Self-verify EVERY invariant and exact pre/post-close metric equivalence!
 check(!db.one('PRAGMA foreign_key_check'),'Sai liên kết sau khi chốt kỳ.',500)
 verifyDeposits(db.db,500)
 verifyReceipts(db.db,500)
 verifyLots(db.db,500)
 verifyDeliveries(db.db,500)
 verifyAccounts(db.db,500)
 const after=directorSnapshot(db)
 for(const field of ['revenue','cash','debtor','creditor','profitLoss','byDay','goods','clients','stockRows','lotRows','debts','pts','tiers']){
   if(JSON.stringify(before[field])!==JSON.stringify(after[field])){
     throw new Rejection(500,'Đối chiếu chốt kỳ không khớp ('+field+'). Đã hủy chốt kỳ để bảo vệ dữ liệu.')
   }
 }

 // Attach archive bundle so book.js / model.mjs commits it atomically with the book.
 db.pendingArchive={
   month,epoch:db.one('SELECT epoch FROM meta').epoch,
   closeEvent:id,closedBy:user.login,closedAt,
   counts,hashes:packed.hashes,archiveHash:packed.archiveHash,pages:packed.pages
 }
 return {month,archiveHash:packed.archiveHash,counts}
}
