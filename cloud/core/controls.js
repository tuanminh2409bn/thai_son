import {check,number,object,text} from './database.js'
import {digest,rights} from './auth.js'
import {move,costOf} from './lots.js'
import {factors} from './public/sales.js'
import {vnDate} from './public/reports.js'

const conflict='Tồn hoặc lô đã thay đổi. Cần kiểm tra và lập lại phiếu.'
function snapshot(db,w,sku){
 const product=db.one('SELECT sku,unit,kg,units,active,rev FROM products WHERE sku=?',sku)
 check(product?.active,'Mã hàng không còn hoạt động.',409)
 const base=db.one('SELECT amount FROM stock WHERE warehouse=? AND sku=?',w,sku)?.amount??0
 const lots=db.all('SELECT id,origin,lot,expiry,amount FROM batches WHERE warehouse=? AND sku=? ORDER BY id',w,sku)
 return {base,product,lots,stamp:digest(JSON.stringify([base,product.rev,lots]))}
}
export function stockDraft(db,a,version){
 const {kind,lines,warehouse:w}=a
 check(a.version===version,conflict,409)
 check(['inventory','internal','waste'].includes(kind)&&Array.isArray(lines)&&lines.length>0&&lines.length<=50,'Chọn 1–50 mã hàng.')
 const reason=text(a.reason,120)
 const recipient=kind==='internal'?text(a.recipient):''
 const seen=new Set()
 const entries=lines.map(l=>{
   check(object(l)&&!seen.has(l.sku),'Mỗi mã chỉ ghi một lần trên phiếu.')
   const sku=text(l.sku,24)
   check(l.sku===sku)
   seen.add(sku)
   const {base,product,lots,stamp}=snapshot(db,w,sku)
   check(base===l.before,conflict,409)
   const unit=text(l.unit,16),units=factors(product)
   check(Object.hasOwn(units,unit),'Đơn vị không hợp lệ.')
   const count=kind==='inventory',qty=number(l.qty,count?0:1,10000000)
   const amount=number(qty*units[unit],0,10000000000)
   const delta=count?amount-base:-amount
   const lot=text(l.lot??'',50,false)
   check(!count||!lot,'Kiểm kê ghi theo tổng mã tại kho.')
   check(base+delta>=0,'Không đủ tồn tại kho.',409)
   if(!count){
     const tracked=lots.filter(b=>b.amount>0)
     if(tracked.some(b=>b.lot))check(lot||tracked.some(b=>!b.lot),'Hãy chọn lô hàng cụ thể.')
     const available=tracked.length?tracked.reduce((sum,b)=>sum+(b.lot===lot?b.amount:0),0):lot?0:base
     check(amount<=available,'Lô không đủ hàng. Hãy kiểm tra lại.',409)
   }
   return {sku,unit,qty,lot,before:base,delta,stamp,baseUnit:product.kg?'kg':product.unit}
 })
 return {kind,reason,recipient,entries}
}

const validDate=v=>/^\d{4}-\d\d-\d\d$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v
// Record a counted opening balance once per product and warehouse, before any other
// movement. Each lot becomes its own source so sales and returns can trace it.
export function stockOpening(db,a,id){
 const w=a.warehouse
 check(Array.isArray(a.lines)&&a.lines.length>0&&a.lines.length<=50,'Chọn 1–50 dòng tồn đầu kỳ.')
 const groups=new Map()
 for(const l of a.lines){
   check(object(l))
   const sku=text(l.sku,24)
   check(l.sku===sku)
   const p=db.one('SELECT sku,unit,kg,units,active FROM products WHERE sku=?',sku)
   check(p?.active,'Không tìm thấy hàng đang kinh doanh.')
   const unit=text(l.unit,16),units=factors(p)
   check(Object.hasOwn(units,unit),'Đơn vị không hợp lệ.')
   const qty=number(l.qty,1,10000000),amount=number(qty*units[unit],1,10000000000)
   const cost=number(number(l.cost,0,100000000)*qty,0,Number.MAX_SAFE_INTEGER)
   const lot=text(l.lot??'',50,false),expiry=text(l.expiry??'',10,false)
   check(!expiry||validDate(expiry),'Ngày hết hạn không hợp lệ.')
   check(!lot===!expiry,'Nhập đủ mã lô và hạn dùng, hoặc để trống cả hai.')
   const lots=groups.get(sku)??new Map(),key=JSON.stringify([lot,expiry])
   check(!lots.has(key),'Mỗi lô chỉ ghi một dòng.')
   check(!lots.size||[...lots.values()].every(b=>!b.lot===!lot),'Ghi theo lô cho mọi dòng của cùng mã.')
   lots.set(key,{sku,unit,qty,lot,expiry,amount,cost})
   groups.set(sku,lots)
 }
 const items=[]
 for(const [sku,lots] of groups){
   check(!db.one('SELECT 1 FROM stock WHERE warehouse=? AND sku=?',w,sku)&&!db.one('SELECT 1 FROM batches WHERE warehouse=? AND sku=?',w,sku),
     'Mã đã có tồn hoặc giao dịch tại kho này. Dùng kiểm kê để điều chỉnh.',409)
   for(const b of lots.values()){
     db.run('INSERT INTO openings VALUES(?,?,?,?,?,?,?)',id,w,sku,b.lot,b.expiry,b.amount,b.cost)
     move(db,w,sku,b.amount,{batches:[{origin:id,lot:b.lot,expiry:b.expiry,amount:b.amount,cost:b.cost}]})
     items.push(b)
   }
 }
 return {items}
}

export function stockDecision(db,a){
 const ref=text(a.ref,24),w=a.warehouse
 check(['approve','reject'].includes(a.decision))
 const draft=db.one("SELECT details FROM events WHERE id=? AND warehouse=? AND type='stockDraft'",ref,w)
 check(draft&&!db.one("SELECT 1 FROM events WHERE warehouse=? AND type='stockDecision' AND json_extract(details,'$.ref')=?",w,ref),'Phiếu đã xử lý hoặc không thuộc kho này.',409)
 const {entries,kind,reason,recipient}=JSON.parse(draft.details)
 if(a.decision==='reject')return {ref,kind,decision:a.decision,reason:text(a.reason,120)}
 const items=entries.map(({stamp,...l})=>{
   check(snapshot(db,w,l.sku).stamp===stamp,conflict,409)
   const moved=move(db,w,l.sku,l.delta,{lot:l.lot,exactLot:kind!=='inventory'})
   return {...l,cost:costOf(moved),batches:moved}
 })
 return {ref,kind,decision:a.decision,reason,recipient,items}
}

// Preserve the terms in force when a debt is first recorded, including opening balances.
function latestRule(db,w,customer){
 const row=db.one("SELECT details FROM events WHERE warehouse=? AND type='creditRule' AND json_extract(details,'$.customer')=? ORDER BY seq DESC LIMIT 1",w,customer)
 return row?JSON.parse(row.details):null
}
export function configureCredit(db,a){
 const customer=text(a.customer,24)
 check(customer!=='retail'&&db.one("SELECT 1 FROM partners WHERE kind='customer' AND id=? AND active=1",customer),'Chọn đại lý đang hoạt động.')
 const rev=latestRule(db,a.warehouse,customer)?.rev??0
 check(rev===a.rev,'Hạn mức đã thay đổi. Tải lại dữ liệu.',409)
 check(typeof a.active==='boolean')
 return {customer,rev:rev+1,active:a.active,limit:number(a.limit),days:number(a.days,0,3650)}
}
export function creditView(db,scope){
 const rules=new Map()
 for(const row of db.all("SELECT warehouse,details FROM events WHERE type='creditRule' AND warehouse IN (SELECT value FROM json_each(?)) ORDER BY seq",JSON.stringify(scope))){
   const rule=JSON.parse(row.details)
   rules.set(row.warehouse+':'+rule.customer,{warehouse:row.warehouse,...rule})
 }
 return [...rules.values()]
}
export function checkCredit(db,user,a,id,customer,remaining){
 if(!remaining||customer==='retail')return {}
 const rule=latestRule(db,a.warehouse,customer)
 const day=vnDate(db.one('SELECT time FROM events WHERE id=?',id).time)
 // Pausing new credit terms does not change existing due dates.
 const terms=rule?.active?{dueDate:new Date(Date.parse(day)+rule.days*86400000).toISOString().slice(0,10)}:{}
 if(a.type==='opening')return terms
 const rows=db.all(`SELECT total-credited-paid+refunded AS due,json_extract(e.details,'$.dueDate') AS dueDate
   FROM documents d JOIN events e ON d.id=e.id WHERE d.kind='customer' AND d.warehouse=? AND d.partner=? AND total-credited-paid+refunded>0`,a.warehouse,customer)
 const before=rows.reduce((s,d)=>number(s+d.due,0,Number.MAX_SAFE_INTEGER),0)
 const overdue=rows.some(r=>r.dueDate&&r.dueDate<day)
 if(!overdue&&(!rule?.active||before+remaining<=rule.limit))return terms
 check(rule,'Cần đối chiếu cấu hình công nợ của đại lý đang quá hạn.',409)
 check(object(a.exception), (overdue?'Đại lý có nợ quá hạn.':'Vượt hạn mức công nợ.')+' Thu đủ tiền hoặc nhờ Giám đốc duyệt đơn và ghi lý do.',409)
 check(rights(db,user).includes('overrideCredit'),'Chỉ Giám đốc được duyệt ngoại lệ.',403)
 check(a.exception.rev===rule.rev&&a.exception.before===before,'Số dư hoặc hạn mức đã đổi. Đối chiếu lại.',409)
 const exception={reason:text(a.exception.reason,120),before,limit:rule.limit,rev:rule.rev,overdue,remaining,customer}
 db.audit(user.login,'overrideCredit',id,exception)
 return {...terms,exception}
}
