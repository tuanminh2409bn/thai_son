import {check,number} from './database.js'
import {factors} from './public/sales.js'

export function part(value,n,total){
 return Number((2n*BigInt(value)*BigInt(n)+BigInt(total))/(2n*BigInt(total)))
}
export function cut(batches,offset,qty){
 const result=[]
 for(const b of batches){
   if(!qty)break
   if(offset>=b.amount){offset-=b.amount;continue}
   const amount=Math.min(qty,b.amount-offset)
   const cost=part(b.cost,offset+amount,b.amount)-part(b.cost,offset,b.amount)
   result.push({...b,amount,cost})
   qty-=amount
   offset=0
 }
 check(!qty,'Số lượng lô không khớp.',409)
 return result
}
export const costOf=rows=>rows.reduce((sum,b)=>number(sum+b.cost,0,Number.MAX_SAFE_INTEGER),0)
// Pre-v3 stock may never have had a batch. Once a movement records batches,
// a missing group must not be reconstructed as undated stock at today's cost.
const recordedLots=`
 SELECT d.warehouse,json_extract(l.value,'$.sku') AS sku
 FROM documents d,json_each(d.lines) l
 WHERE json_array_length(l.value,'$.batches')>0
    OR coalesce(json_extract(l.value,'$.expiry'),'')<>''
    OR coalesce(json_extract(l.value,'$.lot'),'')<>''
 UNION ALL SELECT warehouse,sku FROM transfers WHERE json_array_length(batches)>0
 UNION ALL SELECT destination,sku FROM transfers WHERE accepted>0 AND json_array_length(batches)>0
 UNION ALL SELECT e.warehouse,json_extract(l.value,'$.sku')
 FROM events e,json_each(e.details,'$.items') l
 WHERE e.type='stockDecision' AND json_array_length(l.value,'$.batches')>0
 UNION ALL SELECT warehouse,sku FROM openings
 UNION ALL SELECT json_extract(key,'$[0]') AS warehouse,json_extract(key,'$[1]') AS sku FROM carry WHERE kind='recordedLot'`

// Origin follows the purchase across transfers and returns, even to another warehouse.
// Only anonymous opening or adjustment quantities can lack a purchase or a
// recorded opening lot. Losing the source must not turn a named lot into legacy undated stock.
const invalidOrigin=`b.amount>0 AND (b.origin<>'' OR b.lot<>'' OR b.expiry<>'') AND NOT EXISTS (
 SELECT 1 FROM documents d,json_each(d.lines) l
 WHERE d.id=b.origin AND d.kind='supplier' AND json_extract(l.value,'$.sku')=b.sku
   AND json_extract(l.value,'$.lot')=b.lot AND json_extract(l.value,'$.expiry')=b.expiry
) AND NOT EXISTS (
 SELECT 1 FROM openings o WHERE o.id=b.origin AND o.sku=b.sku AND o.lot=b.lot AND o.expiry=b.expiry
)`
const mismatch='Cần đối chiếu số lượng, mã lô và hạn dùng với phiếu nhập gốc.'
// Reconcile each purchase across warehouses. Anonymous pre-v3 balances and
// count reductions without batch details cannot be attributed to a purchase.
function verifyMovements(sql,status){
 const balances=new Map(),lastReduction=new Map(),counts=new Map()
 const key=(w,sku)=>JSON.stringify([w,sku])
 // Seed count checkpoints and lot deltas carried forward from closed periods.
 for(const r of sql.prepare("SELECT key,value FROM carry WHERE kind='count'").iterate()){
   const v=JSON.parse(r.value)
   check(Number.isSafeInteger(v?.seq)&&Number.isSafeInteger(v?.amount),mismatch,status)
   counts.set(r.key,{seq:v.seq,amount:v.amount})
   if(Number.isSafeInteger(v.lastReduction))lastReduction.set(r.key,v.lastReduction)
 }
 for(const r of sql.prepare("SELECT key,value FROM carry WHERE kind='lot'").iterate()){
   const [w,sku,origin]=JSON.parse(r.key)
   const v=JSON.parse(r.value)
   const group=key(w,sku),id=JSON.stringify([group,origin])
   balances.set(id,{group,origin,amount:BigInt(v.amount),cost:BigInt(v.cost)})
 }
 // A direct count records the physical balance, even when the distribution
 // by lot is unknown. Apply only movements after the latest count at this site.
 const product=sql.prepare('SELECT kg,unit,units FROM products WHERE sku=?')
 for(const e of sql.prepare("SELECT seq,warehouse,details FROM events WHERE type='count' ORDER BY seq").iterate()){
   const {sku,unit,qty,before}=JSON.parse(e.details)
   const group=key(e.warehouse,sku),p=product.get(sku)
   const amount=p&&qty*factors(p)[unit??p.unit]
   check(Number.isSafeInteger(amount)&&amount>=0,mismatch,status)
   counts.set(group,{seq:e.seq,amount})
   if(before>qty)lastReduction.set(group,e.seq)
 }
 function adjust(w,sku,seq,delta){
   const c=counts.get(key(w,sku))
   if(c&&seq>c.seq)c.amount+=delta
 }
 function add(w,sku,b,sign){
   if(!b.origin)return
   check(Number.isSafeInteger(b.amount)&&Number.isSafeInteger(b.cost),mismatch,status)
   const group=key(w,sku)
   const id=JSON.stringify([group,b.origin])
   const total=balances.get(id)??{group,origin:b.origin,amount:0n,cost:0n}
   total.amount+=BigInt(b.amount)*BigInt(sign)
   total.cost+=BigInt(b.cost)*BigInt(sign)
   balances.set(id,total)
 }
 const credits=sql.prepare('SELECT c.items,e.seq FROM credits c JOIN events e ON e.id=c.id WHERE c.original=? ORDER BY e.seq')
 for(const d of sql.prepare('SELECT d.id,d.warehouse,d.kind,d.lines,d.credited,e.seq FROM documents d JOIN events e ON e.id=d.id WHERE d.opening=0').iterate()){
   const lines=JSON.parse(d.lines),purchase=d.kind==='supplier'
   for(const l of lines){
     adjust(d.warehouse,l.sku,d.seq,purchase?l.amount:-l.amount)
     for(const b of l.batches??[])add(d.warehouse,l.sku,b,purchase?1:-1)
   }
   if(!d.credited)continue
   for(const c of credits.iterate(d.id))for(const item of JSON.parse(c.items)){
     const line=lines.find(l=>l.sku===item.sku)
     check(line,mismatch,status)
     adjust(d.warehouse,item.sku,c.seq,purchase?-item.amount:item.amount)
     if(!line.batches?.length)continue
     if(purchase){
       // Supplier returns consume the remaining lots of this purchase at
       // their actual remaining cost, including earlier rounding.
       add(d.warehouse,item.sku,{origin:d.id,amount:item.amount,cost:item.cost},-1)
     }else{
       const offset=line.offset??0
       for(const b of cut(line.batches,offset,item.amount))add(d.warehouse,item.sku,b,1)
       line.offset=offset+item.amount
     }
   }
 }
 // Each opening lot is its own source, like a purchase line.
 for(const o of sql.prepare('SELECT o.*,e.seq FROM openings o JOIN events e ON e.id=o.id ORDER BY e.seq').iterate()){
   adjust(o.warehouse,o.sku,o.seq,o.amount)
   add(o.warehouse,o.sku,{origin:o.id,amount:o.amount,cost:o.cost},1)
 }
 const units=new Map()
 for(const t of sql.prepare('SELECT t.*,e.seq FROM transfers t JOIN events e ON e.id=t.id').iterate()){
   adjust(t.warehouse,t.sku,t.seq,-t.amount)
   units.set(t.id,{sku:t.sku,factor:t.amount/t.qty})
   const batches=JSON.parse(t.batches)
   if(!batches.length)continue
   const accepted=t.accepted*(t.amount/t.qty)
   for(const b of batches)add(t.warehouse,t.sku,b,-1)
   for(const b of cut(batches,0,accepted))add(t.destination,t.sku,b,1)
   if(t.cancelled)for(const b of cut(batches,accepted,t.amount-accepted))add(t.warehouse,t.sku,b,1)
 }
 for(const e of sql.prepare("SELECT seq,warehouse,type,details FROM events WHERE type IN ('receive','cancelTransfer','quickReturn','stockDecision') ORDER BY seq").iterate()){
   const data=JSON.parse(e.details)
   if(e.type==='receive'||e.type==='cancelTransfer'){
     const t=units.get(data.ref)
     check(t,mismatch,status)
     adjust(e.warehouse,t.sku,e.seq,t.factor*data.qty)
   }else if(e.type==='quickReturn')adjust(e.warehouse,data.sku,e.seq,data.baseAmount)
   for(const item of data.items??[]){
     adjust(e.warehouse,item.sku,e.seq,item.delta)
     for(const b of item.batches??[])add(e.warehouse,item.sku,b,Math.sign(item.delta))
   }
 }
 const stock=sql.prepare('SELECT amount FROM stock WHERE warehouse=? AND sku=?')
 for(const [group,c] of counts)check(stock.get(...JSON.parse(group))?.amount===c.amount,mismatch,status)
 for(const b of sql.prepare("SELECT * FROM batches WHERE origin<>''").iterate())add(b.warehouse,b.sku,b,-1)
 const source=sql.prepare("SELECT seq FROM events WHERE id=? AND type IN ('purchase','stockOpening')")
 for(const b of balances.values()){
   if(!b.amount&&!b.cost)continue
   // Old direct counts do not record which lots they consumed. They can
   // explain a reduction only on purchases that already existed then.
   const seq=lastReduction.get(b.group)
   check(seq&&b.amount>0n&&b.cost>=0n&&source.get(b.origin)?.seq<seq,mismatch,status)
 }
}
export function verifyLots(sql,status=409){
 check(!sql.prepare(`SELECT 1 FROM batches b WHERE ${invalidOrigin} LIMIT 1`).get(),mismatch,status)
 // Check both directions without rescanning the entire ledger for each SKU.
 check(!sql.prepare(`SELECT 1 FROM batches b LEFT JOIN stock s
   ON b.warehouse=s.warehouse AND b.sku=s.sku GROUP BY b.warehouse,b.sku
   HAVING s.amount IS NULL OR sum(b.amount)<>s.amount LIMIT 1`).get(),mismatch,status)
 // move() retains a stock row even at zero. A missing row is not a zero balance.
 check(!sql.prepare(`SELECT 1 FROM (${recordedLots}) r LEFT JOIN stock s
   ON s.warehouse=r.warehouse AND s.sku=r.sku
   WHERE s.amount IS NULL OR s.amount>0 AND NOT EXISTS (
     SELECT 1 FROM batches b WHERE b.warehouse=s.warehouse AND b.sku=s.sku
   ) LIMIT 1`).get(),mismatch,status)
 verifyMovements(sql,status)
}
function initial(db,sku,amount){
 const p=db.one('SELECT kg,cost FROM products WHERE sku=?',sku)
 return {origin:'',lot:'',expiry:'',amount,cost:part(p.cost,amount,p.kg||1)}
}
export function move(db,w,sku,delta,{batches,lot,origin,saleDate,exactLot=false,purchase=false}={}){
 const before=db.one('SELECT amount FROM stock WHERE warehouse=? AND sku=?',w,sku)?.amount??0
 const next=before+delta
 check(next>=0,'Không đủ tồn trong kho đã chọn. Kiểm tra lại số lượng.',409)
 const add=b=>db.run('INSERT INTO batches(warehouse,sku,origin,lot,expiry,amount,cost) VALUES(?,?,?,?,?,?,?)',
   w,sku,b.origin,b.lot,b.expiry,b.amount,number(b.cost,0,Number.MAX_SAFE_INTEGER))
 const tracked=db.one('SELECT sum(amount) n FROM batches WHERE warehouse=? AND sku=?',w,sku).n
 if(before>0&&tracked===null){
   check(!db.one(`SELECT 1 FROM (${recordedLots}) WHERE warehouse=? AND sku=? LIMIT 1`,w,sku),mismatch,409)
   add(initial(db,sku,before))
 }else check(before===(tracked??0),mismatch,409)
 const verifyOrigins=()=>check(!db.one(`SELECT 1 FROM batches b WHERE b.warehouse=? AND b.sku=?
   AND ${invalidOrigin} LIMIT 1`,w,sku),mismatch,409)
 if(tracked>0)verifyOrigins()
 const moved=[]
 if(delta>0){
   const rows=batches?.length?batches:[initial(db,sku,delta)]
   check(rows.reduce((s,b)=>s+b.amount,0)===delta)
   for(const b of rows){add(b);moved.push(b)}
   // A new purchase writes its own source document after allocating the lots.
   // Transfers and returns must match a document that is already in the book.
   if(!purchase&&batches?.length)verifyOrigins()
 }else if(delta<0){
   let needed=-delta
   const rows=db.all(`SELECT * FROM batches WHERE warehouse=? AND sku=? AND amount>0
     ORDER BY expiry='',expiry,id`,w,sku)
   for(const b of rows){
     if((exactLot||lot)&&b.lot!==lot||origin&&origin!==b.origin||saleDate&&b.expiry&&b.expiry<saleDate)continue
     const amount=Math.min(needed,b.amount)
     const cost=part(b.cost,amount,b.amount)
     db.run('UPDATE batches SET amount=amount-?,cost=cost-? WHERE id=?',amount,cost,b.id)
     moved.push({origin:b.origin,lot:b.lot,expiry:b.expiry,amount,cost})
     needed-=amount
     if(!needed)break
   }
   check(!needed,'Lô không đủ hàng phù hợp hoặc đã hết hạn.',409)
 }
 db.run('INSERT INTO stock VALUES(?,?,?) ON CONFLICT(warehouse,sku) DO UPDATE SET amount=excluded.amount',w,sku,number(next,0,10000000000))
 return moved
}
