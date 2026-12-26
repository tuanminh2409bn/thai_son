import {guardDelivery} from './dispatch.js'
import {check,number,text} from './database.js'
import {vnDate} from './public/reports.js'
import {cut,move} from './lots.js'
import {factors} from './public/sales.js'
const stale='Phiếu đã thay đổi. Hãy tải lại.'
export const today=()=>vnDate(Date.now())
function day(v){
 check(typeof v==='string'&&/^\d{4}-\d\d-\d\d$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v,'Ngày không hợp lệ.')
 return v
}
export function specialPrice(db,sku,w){
 const date=today()
 return db.one(`SELECT s.price FROM specials s JOIN warehouses w ON w.branch=s.branch
 WHERE w.id=? AND sku=? AND closed IS NULL AND start<=? AND end>=?`,w,sku,date,date)?.price
}
export function points(db){
 const out=new Map(db.all(`SELECT r.customer,sum(CASE WHEN d.settled IS NULL OR r.step=0 THEN 0 ELSE (d.total-d.credited)/r.step END-r.spent) balance
  FROM rewards r JOIN documents d ON d.id=r.id GROUP BY r.customer`).map(r=>[r.customer,r.balance]))
 for(const r of db.all("SELECT key,json_extract(value,'$') balance FROM carry WHERE kind='points'")){
   out.set(r.key,(out.get(r.key)??0)+r.balance)
 }
 return out
}
export function payment(a,amount){
 const bank=number(a.bank??0,0,amount),card=number(a.card??0,0,amount-bank)
 return {amount,bank,card,cash:amount-bank-card}
}
// reserve, quote, sell and cod all persist the full payment split, even for zero.
// Use IS NOT so a missing field cannot pass via SQL NULL.
const invalidPayment=['amount','cash','bank','card'].map(key=>
 `json_type(e.details,'$.${key}') IS NOT 'integer' OR json_extract(e.details,'$.${key}') NOT BETWEEN 0 AND 1000000000000`
).join(' OR ')+` OR json_extract(e.details,'$.amount') IS NOT
 (json_extract(e.details,'$.cash')+json_extract(e.details,'$.bank')+json_extract(e.details,'$.card'))`

// A ticket and its original receipt must agree before the deposit can
// be applied or refunded. Use the same check on complete restored books.
export function verifyDeposits(sql,status=409,id){
 const message='Cần đối chiếu tiền cọc và phiếu gốc trước khi tiếp tục.'
 const mismatch=sql.prepare(`SELECT 1 FROM tickets t LEFT JOIN events e ON e.id=t.id
   WHERE ${id===undefined?'':'t.id=? AND '}(
     e.type IS NOT t.kind OR e.warehouse IS NOT t.warehouse
     OR json_extract(e.details,'$.partner') IS NOT t.customer
     OR json_extract(e.details,'$.total') IS NOT t.total
     OR json_extract(e.details,'$.amount') IS NOT t.deposit OR ${invalidPayment}
     OR t.cancelled NOT IN (0,1) OR (t.cancelled=1 AND t.closed IS NULL)
     OR t.deposit NOT BETWEEN 0 AND t.total OR (t.kind='quote' AND t.deposit<>0)
   ) LIMIT 1`)
 check(!mismatch.get(...(id===undefined?[]:[id])),message,status)
 if(id!==undefined)return
 // Reconcile both directions, including a missing ticket page or a lost
 // closing reference. Match each event by the indexed ticket ID.
 check(!sql.prepare(`SELECT 1 FROM events e WHERE e.type IN ('reserve','quote')
   AND NOT EXISTS (SELECT 1 FROM tickets t WHERE t.id=e.id) LIMIT 1`).get(),message,status)
 check(!sql.prepare(`SELECT 1 FROM tickets t LEFT JOIN events e ON e.id=t.closed
   WHERE t.closed IS NOT NULL AND (e.warehouse IS NOT t.warehouse OR
     CASE t.cancelled WHEN 1 THEN
       e.type IS NOT 'cancelTicket' OR json_extract(e.details,'$.ref') IS NOT t.id
       OR json_extract(e.details,'$.amount') IS NOT -t.deposit
     ELSE
       e.type IS NOT 'sell' OR json_extract(e.details,'$.ticket') IS NOT t.id
       OR json_extract(e.details,'$.deposit') IS NOT t.deposit OR ${invalidPayment}
       OR json_extract(e.details,'$.partner') IS NOT t.customer
       OR json_extract(e.details,'$.total') IS NOT t.total
     END) LIMIT 1`).get(),message,status)
 check(!sql.prepare(`SELECT 1 FROM events e LEFT JOIN tickets t ON t.id=CASE e.type
   WHEN 'sell' THEN json_extract(e.details,'$.ticket') ELSE json_extract(e.details,'$.ref') END
   WHERE (e.type='cancelTicket' OR (e.type='sell' AND (json_extract(e.details,'$.ticket') IS NOT NULL
      OR coalesce(json_extract(e.details,'$.deposit'),0)<>0)))
   AND t.closed IS NOT e.id LIMIT 1`).get(),message,status)
}
// Full snapshots only. A ticket-only page has no documents. Gross paid
// includes later receipts, while returns are accounted for in refunded.
export function verifyReceipts(sql,status=409){
 check(!sql.prepare(`SELECT 1 FROM tickets t LEFT JOIN documents d ON d.id=t.closed
   WHERE t.cancelled=0 AND t.closed IS NOT NULL AND d.id IS NULL LIMIT 1`).get(),
   'Cần đối chiếu cọc và hóa đơn gốc.',status)
 // The cash report uses the posted amount. Documents use the individual
 // allocations, so validating only their sum against d.paid misses drift.
 check(!sql.prepare(`SELECT 1 FROM events e WHERE e.type='cod' AND (${invalidPayment}) LIMIT 1`).get(),
   'Cần đối chiếu phương thức thu COD.',status)
 for(const row of sql.prepare("SELECT details FROM events WHERE type='allocate'").iterate()){
   const {kind,amount,splits}=JSON.parse(row.details)??{}
   const sign=kind==='supplier'?-1:kind==='customer'?1:0
   check(sign&&Number.isSafeInteger(amount)&&sign*amount>0&&sign*amount<=1e12&&
     Array.isArray(splits)&&splits.length>0&&splits.every(s=>Number.isSafeInteger(s?.paid)&&s.paid>0)&&
     splits.reduce((sum,s)=>sum+s.paid,0)===sign*amount,
     'Cần đối chiếu tiền phân bổ và hóa đơn, kể cả hóa đơn có cọc.',status)
 }
 check(!sql.prepare(`SELECT 1 FROM events e,json_each(e.details,'$.splits') s
   LEFT JOIN documents d ON d.id=json_extract(s.value,'$.ref')
   WHERE e.type='allocate' AND (d.warehouse IS NOT e.warehouse
   OR d.kind IS NOT json_extract(e.details,'$.kind') OR d.partner IS NOT json_extract(e.details,'$.partner'))
   LIMIT 1`).get(),'Cần đối chiếu đích phân bổ trên hóa đơn.',status)
 check(!sql.prepare(`SELECT 1 FROM events e LEFT JOIN documents d ON d.id=json_extract(e.details,'$.ref')
   WHERE e.type IN ('pay','collect','cod') AND (d.warehouse IS NOT e.warehouse
   OR d.kind IS NOT CASE WHEN e.type='pay' THEN 'supplier' ELSE 'customer' END
   OR json_type(e.details,'$.amount') IS NOT 'integer'
   OR CASE e.type WHEN 'pay' THEN json_extract(e.details,'$.amount')>=0
     WHEN 'collect' THEN json_extract(e.details,'$.amount')<=0 ELSE 0 END)
   LIMIT 1`).get(),'Cần đối chiếu phiếu thu chi với hóa đơn.',status)
 check(!sql.prepare(`WITH receipts AS (
   SELECT json_extract(details,'$.ref') ref,
     CASE type WHEN 'pay' THEN -1 ELSE 1 END * json_extract(details,'$.amount') paid
   FROM events WHERE type IN ('cod','collect','pay')
   UNION ALL
   SELECT json_extract(s.value,'$.ref'),json_extract(s.value,'$.paid')
   FROM events e,json_each(e.details,'$.splits') s WHERE e.type='allocate'
 ), collected AS (
   SELECT ref,sum(paid) paid FROM receipts GROUP BY ref
 )
 SELECT 1 FROM events e
 LEFT JOIN documents d ON d.id=e.id
 LEFT JOIN collected c ON c.ref=e.id
 WHERE e.type IN ('sell','purchase','opening') AND (
   d.warehouse IS NOT e.warehouse OR d.opening IS NOT (e.type='opening')
   OR (e.type='sell' AND d.kind IS NOT 'customer') OR (e.type='purchase' AND d.kind IS NOT 'supplier')
   OR (json_type(e.details,'$.amount') IS NOT NULL AND
     d.paid IS NOT (coalesce(json_extract(e.details,'$.deposit'),0)+
       CASE d.kind WHEN 'supplier' THEN -1 ELSE 1 END * json_extract(e.details,'$.amount')+coalesce(c.paid,0)))
   OR ((json_type(e.details,'$.deposit') IS NOT NULL OR json_type(e.details,'$.cash') IS NOT NULL
        OR json_type(e.details,'$.ticket') IS NOT NULL OR json_type(d.lines,'$[0].batches') IS NOT NULL)
       AND (d.partner IS NOT json_extract(e.details,'$.partner') OR d.total IS NOT json_extract(e.details,'$.total')
         OR (e.type='sell' AND (${invalidPayment}))
         OR (e.type<>'sell' AND (json_type(e.details,'$.amount') IS NOT 'integer'
              OR json_extract(e.details,'$.amount')>0))))
 ) LIMIT 1`).get(),'Cần đối chiếu cọc, hóa đơn và các khoản đã thu.',status)
 // v1 full returns predate credits. Modern returns include the credit amount.
 const refundError='Cần đối chiếu phiếu hoàn tiền và chứng từ gốc.'
 check(!sql.prepare(`SELECT 1 FROM events e LEFT JOIN credits c ON c.id=e.id
   LEFT JOIN documents d ON d.id=c.original
   WHERE (c.id IS NOT NULL OR (e.type IN ('return','exchange','supplierReturn')
      AND json_type(e.details,'$.credit') IS NOT NULL)) AND (
     d.warehouse IS NOT e.warehouse OR e.type NOT IN ('return','exchange','supplierReturn')
     OR (e.type='supplierReturn') IS NOT (d.kind='supplier')
     OR json_extract(e.details,'$.ref') IS NOT c.original
     OR json_extract(e.details,'$.credit') IS NOT c.credit
     OR json_extract(e.details,'$.amount') IS NOT CASE d.kind WHEN 'supplier' THEN c.refund ELSE -c.refund END)
   LIMIT 1`).get(),refundError,status)
 check(!sql.prepare(`SELECT 1 FROM documents d LEFT JOIN credits c ON c.original=d.id
   GROUP BY d.id HAVING NOT (count(c.id)=0 AND d.returned=1 AND d.credited=d.total AND d.refunded=d.paid
     AND json_type(d.lines,'$[0].batches') IS NULL)
   AND (coalesce(sum(c.credit),0)<>d.credited OR coalesce(sum(c.refund),0)<>d.refunded
     OR d.returned<>(d.credited=d.total AND d.fee=0))
   LIMIT 1`).get(),refundError,status)
}
// Older sales could record an untrimmed reference and leave the ticket open.
// Never reuse/refund that deposit or silently repair the historical ledger.
function checkUnused(db,ticket){
 verifyDeposits(db.db,409,ticket.id)
 const prior=db.all(`SELECT CASE type WHEN 'sell' THEN json_extract(details,'$.ticket')
   ELSE json_extract(details,'$.ref') END AS ref FROM events
   WHERE seq>(SELECT seq FROM events WHERE id=?) AND warehouse=? AND type IN ('sell','cancelTicket')
   AND instr(details,?)>0`,ticket.id,ticket.warehouse,ticket.id)
 check(!prior.some(r=>typeof r.ref==='string'&&r.ref.trim()===ticket.id),
   'Phiếu đã bán hoặc hủy. Cần đối chiếu cọc trước khi tiếp tục.',409)
}
export function ticketFor(db,a,lines){
 if(!a.ticket)return 0
 check(a.ticket===text(a.ticket,24),'Mã phiếu đặt không được có khoảng trắng ở hai đầu.')
 const ticket=db.one('SELECT * FROM tickets WHERE id=? AND warehouse=? AND customer=? AND closed IS NULL',a.ticket,a.warehouse,a.customer)
 check(ticket,stale,409)
 checkUnused(db,ticket)
 const old=JSON.parse(ticket.lines)
 check(ticket.total===a.total&&old.length===lines.length&&old.every(x=>lines.some(l=>l.sku===x.sku&&l.price===x.price&&l.unit===x.unit&&l.qty===x.qty)),'Giỏ hoặc giá đã đổi. Hủy báo giá/đặt hàng cũ trước khi lập lại.',409)
 return ticket.deposit
}
export function registerTicket(db,a,id,c,lines,total){
 const deposit=a.type==='reserve'?number(a.deposit??0,0,total):0
 check(!a.ticket&&!a.paid&&!a.points&&!a.voucher)
 db.run('INSERT INTO tickets(id,warehouse,customer,name,kind,total,deposit,lines) VALUES(?,?,?,?,?,?,?,?)',
 id,a.warehouse,c.id,c.name,a.type,total,deposit,JSON.stringify(lines))
 return {...payment(a,deposit),partner:c.id,total}
}
export function adjustment(db,a,c,lines,total){
 const spent=number(a.points??0,0,1000000000)
 let discount=spent*1000
 if(a.voucher){
   check(!spent,'Không dùng đồng thời điểm và voucher.')
   const coupon=db.one('SELECT amount FROM vouchers WHERE code=? AND expiry>=? AND used IS NULL',text(a.voucher,24),today())
   check(coupon,'Voucher không hợp lệ, đã dùng hoặc hết hạn.',409)
   discount=coupon.amount
 }
 if(spent)check(c.id!=='retail'&&spent<=(points(db).get(c.id)??0),'Không đủ điểm.',409)
 if(discount){
   check(!a.ticket&&lines.every(l=>l.policy==='Giá lẻ')&&lines.length===1,'Chỉ áp dụng voucher hoặc điểm cho một dòng giá lẻ, không cộng dồn.')
   check(discount<total,'Ưu đãi phải nhỏ hơn tiền hàng.')
   lines[0].subtotal-=discount
   lines[0].policy=a.voucher?'Voucher '+a.voucher:'Dùng '+spent+' điểm'
   lines[0].benefit=discount
 }
 return total-discount
}
export function afterSale(db,a,id,c){
 if(a.ticket)check(db.run('UPDATE tickets SET closed=? WHERE id=? AND closed IS NULL',id,a.ticket).changes===1,stale,409)
 if(a.voucher)db.run('UPDATE vouchers SET used=? WHERE code=?',id,text(a.voucher,24))
 if(a.address)db.run('INSERT INTO delivery(id,address) VALUES(?,?)',id,text(a.address,100))
 const earning=db.one("SELECT 1 FROM events WHERE type='enablePoints' AND json_extract(details,'$.enabled')=1 AND seq=(SELECT max(seq) FROM events WHERE type='enablePoints')")
 if(c.id!=='retail'&&(a.points||earning))
   db.run('INSERT INTO rewards VALUES(?,?,?,?)',id,c.id,a.points??0,earning?100000:0)
}
export function shiftValue(db,r){
 const cash=db.one(`SELECT coalesce(sum(coalesce(json_extract(details,'$.cash'),json_extract(details,'$.amount'),0)),0) n FROM events
 WHERE actor=? AND warehouse=? AND seq>(SELECT seq FROM events WHERE id=?)`,r.actor,r.warehouse,r.id).n
 return r.initial+cash
}
export function extras(db,user,a,id,version){
 const {warehouse:w,type}=a
 switch(type){
 case 'enablePoints':
   check(typeof a.enabled==='boolean')
   return {enabled:a.enabled}
 case 'openShift':
   check(!db.one('SELECT 1 FROM shifts WHERE warehouse=? AND actor=? AND closed IS NULL',w,user.login),'Đang có ca mở.',409)
   db.run('INSERT INTO shifts(id,warehouse,actor,initial) VALUES(?,?,?,?)',id,w,user.login,number(a.initial))
   return {initial:a.initial}
 case 'closeShift':{
   const shift=db.one('SELECT * FROM shifts WHERE warehouse=? AND actor=? AND closed IS NULL',w,user.login)
   check(shift&&shift.id===a.ref,stale,409)
   const expected=shiftValue(db,shift),actual=number(a.actual)
   check(expected===a.expected,stale,409)
   const note=text(a.reason??'',100,actual!==expected)
   db.run('UPDATE shifts SET actual=?,expected=?,closed=?,note=? WHERE id=?',actual,expected,id,note,shift.id)
   return {ref:a.ref,expected,actual,note}
 }
 case 'cancelTicket':{
   const t=db.one('SELECT * FROM tickets WHERE id=? AND warehouse=? AND closed IS NULL',text(a.ref,24),w)
   check(t&&a.refund===t.deposit,stale,409)
   checkUnused(db,t)
   db.run('UPDATE tickets SET closed=?,cancelled=1 WHERE id=?',id,t.id)
   return {ref:t.id,amount:-t.deposit,reason:text(a.reason)}
 }
 case 'special':{
   const branch=number(a.branch,1,1000000)
   check(db.one('SELECT 1 FROM branches WHERE id=? AND active=1',branch),'Chi nhánh không hợp lệ hoặc đã tạm ngừng.')
   const sku=text(a.sku,24),start=day(a.start),end=day(a.end)
   check(start<=end&&end>=today()&&db.one('SELECT 1 FROM products WHERE sku=? AND active=1',sku),'Kiểm tra ngày và mã hàng.')
   check(!db.one('SELECT 1 FROM specials WHERE branch=? AND sku=? AND closed IS NULL AND start<=? AND end>=?',branch,sku,end,start),'Bảng giá trùng kỳ.',409)
   db.run('INSERT INTO specials(id,branch,sku,start,end,price) VALUES(?,?,?,?,?,?)',id,branch,sku,start,end,number(a.price,1,100000000))
   return {sku,branch,start,end,price:a.price}
 }
 case 'cancelSpecial':
   check(db.run('UPDATE specials SET closed=? WHERE id=? AND closed IS NULL',id,text(a.ref,24)).changes===1,stale,409)
   return {ref:a.ref}
 case 'voucher':{
   const code=text(a.code,24)
   check(/^[A-Z0-9_-]+$/.test(code)&&day(a.expiry)>=today(),'Mã in hoa và ngày hết hạn còn hiệu lực.')
   check(!db.one('SELECT 1 FROM vouchers WHERE code=?',code),'Mã đã tồn tại.',409)
   db.run('INSERT INTO vouchers(code,source,amount,expiry) VALUES(?,?,?,?)',code,id,number(a.value,1),a.expiry)
   return {code,value:a.value,expiry:a.expiry}
 }
 case 'allocate':{
   check(a.version===version,stale,409)
   check(['customer','supplier'].includes(a.kind))
   const partner=text(a.partner,24)
   const docs=db.all('SELECT * FROM documents WHERE warehouse=? AND kind=? AND partner=? AND returned=0 ORDER BY rowid',w,a.kind,partner)
   let left=number(a.paid,1)
   const splits=[]
   if(a.refs)check(Array.isArray(a.refs)&&a.refs.length>0&&new Set(a.refs).size===a.refs.length&&a.refs.every(r=>docs.some(d=>d.id===r)))
   for(const d of docs){
     if(a.refs&&!a.refs.includes(d.id))continue
     const due=d.total-d.credited-d.paid+d.refunded
     const paid=Math.min(due,left)
     if(!paid)continue
     if(d.kind==='customer')guardDelivery(db,d,a)
     db.run('UPDATE documents SET paid=paid+?,settled=coalesce(settled,?) WHERE id=?',paid,paid===due&&!d.opening?new Date().toISOString():null,d.id)
     splits.push({ref:d.id,paid})
     left-=paid
   }
   check(!left,'Số tiền vượt tổng dư nợ đã chọn.',409)
   return {partner,kind:a.kind,splits,amount:a.kind==='customer'?a.paid:-a.paid}
 }
 case 'receive':case 'cancelTransfer':{
   const t=db.one('SELECT * FROM transfers WHERE id=?',text(a.ref,24))
   const cancel=type==='cancelTransfer'
   check(t&&(cancel?t.warehouse:t.destination)===w,'Không tìm thấy phiếu tại kho này.',404)
   check(t.accepted===0||cancel||a.qty!==undefined,stale,409)
   check(!t.received&&!t.cancelled&&(a.before??0)===t.accepted,stale,409)
   const left=t.qty-t.accepted,qty=cancel?left:number(a.qty??left,1,left)
   const reason=text(a.reason??'',100,cancel||qty<left)
   const factor=t.amount/t.qty,raw=JSON.parse(t.batches)
   const batches=raw.length?cut(raw,t.accepted*factor,qty*factor):[]
   move(db,w,t.sku,qty*factor,{batches})
   db.run('UPDATE transfers SET accepted=?,received=?,cancelled=? WHERE id=?',t.accepted+(cancel?0:qty),+(!cancel&&qty===left),+cancel,t.id)
   return {ref:t.id,sku:t.sku,unit:t.unit,qty,reason}
 }
 case 'quickReturn':{
   const p=db.one('SELECT * FROM products WHERE sku=? AND active=1',text(a.sku,24))
   check(p&&Object.hasOwn(factors(p),a.unit))
   const qty=number(a.qty,1,10000000),amount=qty*factors(p)[a.unit]
   const refund=number(a.refund,1,Math.min(1e12,Math.round(p.price*amount/(p.kg||1))))
   const reason=text(a.reason)
   const cost=move(db,w,p.sku,amount).reduce((s,b)=>s+b.cost,0)
   return {sku:p.sku,qty,unit:a.unit,reason,amount:-refund,credit:refund,baseAmount:amount,cost}
 }
 default:check(false,'Thao tác không hợp lệ.')
 }
}

export function shiftView(db,user,scope,finance){
 const ids=JSON.stringify(scope)
 const filter='warehouse IN (SELECT value FROM json_each(?))'
 const shifts=db.all('SELECT * FROM shifts WHERE '+filter+(finance?'':' AND actor=?')+' ORDER BY rowid DESC',ids,...(finance?[]:[user.login]))
 for(const r of shifts)if(!r.closed)r.expected=shiftValue(db,r)
 return shifts
}

export function businessView(db,user,scope,finance,sell){
 const ids=JSON.stringify(scope),admin=user.role==='admin'
 const filter='warehouse IN (SELECT value FROM json_each(?))'
 const shifts=shiftView(db,user,scope,finance)
 const tickets=sell?db.all('SELECT * FROM tickets WHERE '+filter+' ORDER BY rowid DESC',ids).map(t=>({...t,lines:JSON.parse(t.lines)})):[]
 const specials=admin?db.all('SELECT * FROM specials WHERE closed IS NULL'):DBPrices(db,ids)
 const batches=user.role==='cashier'?[]:db.all('SELECT warehouse,sku,origin,lot,expiry,sum(amount) amount FROM batches WHERE '+filter+' AND amount>0 GROUP BY warehouse,sku,origin,lot,expiry',ids)
 const enabled=!!db.one("SELECT json_extract(details,'$.enabled') enabled FROM events WHERE type='enablePoints' ORDER BY seq DESC LIMIT 1")?.enabled
 return {tickets,shifts,batches,specials,pointsEnabled:enabled,
   voucherList:admin?db.all('SELECT * FROM vouchers ORDER BY rowid DESC'):[],
   branches:Object.fromEntries(db.all('SELECT id,branch FROM warehouses WHERE id IN (SELECT value FROM json_each(?))',ids).map(r=>[r.id,r.branch]))}
}
function DBPrices(db,ids){
 return db.all('SELECT * FROM specials WHERE closed IS NULL AND start<=? AND end>=? AND branch IN (SELECT branch FROM warehouses WHERE id IN (SELECT value FROM json_each(?)))',today(),today(),ids)
}
