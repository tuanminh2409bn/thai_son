import {check,text,number,object,now} from './database.js'
import {vnDate} from './public/reports.js'

const stale='Dữ liệu đã thay đổi. Hãy đối chiếu và thử lại.'
const MONTH=/^\d{4}-(0[1-9]|1[0-2])$/
const DAY=/^\d{4}-\d\d-\d\d$/

// Vietnam month boundaries as UTC ISO strings, for comparing event times.
export function monthRange(month){
 check(typeof month==='string'&&MONTH.test(month),'Tháng không hợp lệ.')
 const [y,m]=month.split('-').map(Number)
 const at=(yy,mm)=>new Date(Date.UTC(yy,mm-1,1)-25200000).toISOString()
 return {from:at(y,m),to:m===12?at(y+1,1):at(y,m+1)}
}
const monthOf=day=>day.slice(0,7)
const thisMonth=()=>vnDate(Date.now()).slice(0,7)
const frozen=(db,month)=>!!db.one('SELECT 1 FROM payPeriods WHERE month=? AND final IS NOT NULL',month)
const closedPeriod=(db,month)=>{const last=db.one('SELECT max(month) m FROM periods')?.m;return !!last&&month<=last}
const checkOpen=(db,month)=>{check(!closedPeriod(db,month),'Tháng này đã chốt sổ.',409);check(!frozen(db,month),'Tháng này đã chốt lương.',409)}
// Half days suggested from the worked time; the director may change it.
const suggested=minutes=>minutes>=360?2:minutes>=180?1:0

function rates(value){
 check(object(value)&&object(value.groups??{}),'Kiểm tra tỷ lệ hoa hồng.')
 const groups=Object.create(null)
 for(const [k,v] of Object.entries(value.groups??{})){
   check(text(k,40)===k,'Kiểm tra nhóm hàng.')
   groups[k]=number(v,0,5000)
 }
 return {rate:number(value.rate??0,0,5000),groups}
}

// A salary belongs to a branch, not to an individual warehouse.
export function branchScope(db,scope){
 const ids=new Set(scope),any=new Set(),partial=new Set()
 for(const w of db.all('SELECT id,branch FROM warehouses WHERE active=1')){
   if(ids.has(w.id))any.add(w.branch)
   else partial.add(w.branch)
 }
 return {any,company:partial.size===0,complete:new Set([...any].filter(id=>!partial.has(id)))}
}
function requireBranch(db,warehouse,branch){
 check(db.one('SELECT 1 FROM warehouses WHERE id=? AND branch=?',warehouse,branch),
   'Hãy chọn kho thuộc chi nhánh của nhân viên.',403)
}
// Half-open intervals allow adjoining shifts. An unfinished shift has no upper bound.
function freeShift(db,staff,start,end=null,except=''){
 check(!db.one(`SELECT 1 FROM attendance WHERE staff=? AND removed IS NULL AND id<>?
   AND (? IS NULL OR start<?) AND (end IS NULL OR end>?)`,staff,except,end,end,start),
   'Thời gian trùng với một lượt chấm công khác.',409)
}

// Director-only staff profile. A login links at most one profile.
export function saveStaff(db,user,a){
 check(user.role==='admin','Chỉ Giám đốc được quản lý nhân viên.',403)
 const name=text(a.name,60),phone=text(a.phone??'',20,false)
 check(typeof a.active==='boolean'&&['month','day','hour'].includes(a.pay),'Chọn cách tính lương.')
 const branch=number(a.branch,1,1000000)
 const old=a.id?db.one('SELECT * FROM staff WHERE id=?',text(a.id,24)):null
 check(!a.id||old,'Không tìm thấy nhân viên.',404)
 check((old?.rev??0)===a.rev,stale,409)
 check(db.one('SELECT 1 FROM branches WHERE id=? AND (active=1 OR id=?)',branch,old?.branch??0),'Chi nhánh không hợp lệ hoặc đã tạm ngừng.')
 const login=a.login?text(a.login,32):null
 if(login){
   check(db.one('SELECT 1 FROM users WHERE login=?',login),'Không tìm thấy tài khoản để gắn.')
   check(!db.one('SELECT 1 FROM staff WHERE login=? AND id<>?',login,old?.id??''),'Tài khoản đã gắn với nhân viên khác.',409)
 }
 if(old&&(!a.active||old.login!==login||old.branch!==branch))check(!db.one('SELECT 1 FROM attendance WHERE staff=? AND end IS NULL AND removed IS NULL',old.id),'Nhân viên đang chấm công vào. Hãy chấm ra trước.',409)
 const row={name,phone,branch,login,pay:a.pay,rate:number(a.rate,0,1000000000),standard:number(a.standard??26,1,31),
   allowance:number(a.allowance??0,0,1000000000),commission:JSON.stringify(rates(a.commission??{})),active:+a.active}
 let id=old?.id
 if(old){
   db.run('UPDATE staff SET name=?,phone=?,branch=?,login=?,pay=?,rate=?,standard=?,allowance=?,commission=?,active=?,rev=rev+1 WHERE id=?',
     ...Object.values(row),id)
 }else{
   check(db.one('SELECT count(*) n FROM staff').n<200,'Giới hạn 200 nhân viên.')
   for(let i=db.one('SELECT count(*) n FROM staff').n+1;;i++){id='NV'+String(i).padStart(3,'0');if(!db.one('SELECT 1 FROM staff WHERE id=?',id))break}
   db.run('INSERT INTO staff(id,name,phone,branch,login,pay,rate,standard,allowance,commission,active) VALUES(?,?,?,?,?,?,?,?,?,?,?)',id,...Object.values(row))
 }
 const rev=(old?.rev??0)+1
 db.audit(user.login,'staff',id,{rev,name,branch,login,pay:a.pay,active:a.active})
 return {target:id,rev}
}

// Self clock-in and clock-out for the account's own staff profile.
export function clock(db,user,a,id){
 check(['in','out'].includes(a.op))
 const me=db.one('SELECT * FROM staff WHERE login=? AND active=1',user.login)
 check(me,'Tài khoản chưa gắn hồ sơ nhân viên. Liên hệ Giám đốc.',403)
 const open=db.one('SELECT * FROM attendance WHERE staff=? AND end IS NULL AND removed IS NULL',me.id)
 const at=now()
 if(a.op==='in'){
   check(!open,'Đang có lượt chấm vào chưa chấm ra.',409)
   requireBranch(db,a.warehouse,me.branch)
   checkOpen(db,monthOf(vnDate(at)))
   freeShift(db,me.id,at)
   db.run("INSERT INTO attendance(id,staff,warehouse,day,start,source) VALUES(?,?,?,?,?,'self')",id,me.id,a.warehouse,vnDate(at),at)
   return {staff:me.id,op:'in',ref:id}
 }
 check(open&&open.id===a.ref,'Không có lượt chấm vào phù hợp.',409)
 requireBranch(db,a.warehouse,me.branch)
 freeShift(db,me.id,open.start,at,open.id)
 const minutes=Math.min(1440,Math.max(0,Math.round((Date.parse(at)-Date.parse(open.start))/60000)))
 checkOpen(db,monthOf(open.day))
 db.run('UPDATE attendance SET end=?,minutes=?,credit=?,rev=rev+1 WHERE id=?',at,minutes,suggested(minutes),open.id)
 return {staff:me.id,op:'out',ref:open.id,minutes}
}

function iso(value){
 check(typeof value==='string'&&!Number.isNaN(Date.parse(value))&&new Date(value).toISOString()===value,'Thời gian không hợp lệ.')
 return value
}
// Timesheet maintenance. Finance may record sessions for staff; only the
// director edits, approves or removes them. Final months stay frozen.
export function attendance(db,user,a,id){
 const admin=user.role==='admin'
 const op=a.op
 check(['add','edit','approve','remove'].includes(op))
 check(admin||op==='add','Chỉ Giám đốc được sửa hoặc duyệt bảng công.',403)
 if(op==='approve'){
   const month=a.month
   monthRange(month)
   checkOpen(db,month)
   check(Array.isArray(a.ids)&&a.ids.length>0&&a.ids.length<=2000&&new Set(a.ids).size===a.ids.length)
   const find=db.db.prepare('SELECT * FROM attendance WHERE id=?')
   for(const ref of a.ids){
     const r=find.get(text(ref,24))
     check(r&&!r.removed&&r.end&&monthOf(r.day)===month,'Chỉ duyệt lượt đã chấm ra trong tháng đã chọn.',409)
     freeShift(db,r.staff,r.start,r.end,r.id)
   }
   const n=db.run('UPDATE attendance SET approved=?,rev=rev+1 WHERE id IN (SELECT value FROM json_each(?)) AND approved IS NULL',id,JSON.stringify(a.ids)).changes
   return {month,approved:n}
 }
 const note=text(a.note??'',120,op!=='add'||!!a.note)
 if(op==='remove'||op==='edit'){
   const r=db.one('SELECT * FROM attendance WHERE id=?',text(a.ref,24))
   check(r&&!r.removed,'Không tìm thấy lượt chấm công.',404)
   check(r.rev===a.rev,stale,409)
   checkOpen(db,monthOf(r.day))
   if(op==='remove'){
     db.run('UPDATE attendance SET removed=?,note=?,rev=rev+1 WHERE id=?',id,note,r.id)
     return {ref:r.id,staff:r.staff,op,note}
   }
   const start=iso(a.start),end=iso(a.end)
   const minutes=Math.round((Date.parse(end)-Date.parse(start))/60000)
   check(minutes>0&&minutes<=1440&&vnDate(start)===r.day&&vnDate(end)===r.day,'Giờ ra phải sau giờ vào, trong cùng ngày công.')
   freeShift(db,r.staff,start,end,r.id)
   const credit=number(a.credit,0,2)
   db.run('UPDATE attendance SET start=?,end=?,minutes=?,credit=?,note=?,approved=NULL,rev=rev+1 WHERE id=?',start,end,minutes,credit,note,r.id)
   return {ref:r.id,staff:r.staff,op,minutes,credit,note}
 }
 const s=db.one('SELECT * FROM staff WHERE id=?',text(a.staff,24))
 check(s&&s.active,'Không tìm thấy nhân viên đang làm việc.')
 requireBranch(db,a.warehouse,s.branch)
 const start=iso(a.start),end=iso(a.end),day=vnDate(start)
 check(day<=vnDate(Date.now()),'Không chấm công cho ngày chưa tới.')
 checkOpen(db,monthOf(day))
 const minutes=Math.round((Date.parse(end)-Date.parse(start))/60000)
 check(minutes>0&&minutes<=1440&&vnDate(end)===day,'Giờ ra phải sau giờ vào, trong cùng ngày công.')
 freeShift(db,s.id,start,end)
 const credit=number(a.credit??suggested(minutes),0,2)
 db.run("INSERT INTO attendance(id,staff,warehouse,day,start,end,minutes,credit,source,note,approved) VALUES(?,?,?,?,?,?,?,?,'manual',?,?)",
   id,s.id,a.warehouse,day,start,end,minutes,credit,note,admin?id:null)
 return {ref:id,staff:s.id,op,day,minutes,credit,note}
}

// Net commission per staff login for a month: sales by the seller, less
// returns credited in the same month against that seller's invoices.
function commissions(db,month){
 const {from,to}=monthRange(month)
 const group=new Map(db.all('SELECT sku,category FROM products').map(r=>[r.sku,r.category]))
 const out=new Map()
 const add=(login,sku,value)=>{
   if(!out.has(login))out.set(login,new Map())
   const g=group.get(sku)??''
   out.get(login).set(g,(out.get(login).get(g)??0)+value)
 }
 for(const r of db.db.prepare(`SELECT e.actor,d.lines FROM documents d JOIN events e ON e.id=d.id
   WHERE d.kind='customer' AND e.type='sell' AND e.time>=? AND e.time<?`).iterate(from,to)){
   for(const l of JSON.parse(r.lines))add(r.actor,l.sku,l.subtotal)
 }
 for(const r of db.db.prepare(`SELECT s.actor,c.items FROM credits c JOIN events e ON e.id=c.id
   JOIN documents d ON d.id=c.original AND d.kind='customer' JOIN events s ON s.id=d.id AND s.type='sell'
   WHERE e.time>=? AND e.time<?`).iterate(from,to)){
   for(const l of JSON.parse(r.items))add(r.actor,l.sku,-(l.value??0))
 }
 return out
}

function compute(db,month){
 // Recheck older records as well as writes made after the overlap guard was installed.
 const lastEnd=new Map()
 for(const r of db.all(`SELECT staff,start,end FROM attendance WHERE removed IS NULL
   AND day LIKE ? ORDER BY staff,start,id`,month+'-%')){
   check(!lastEnd.has(r.staff)||lastEnd.get(r.staff)&&lastEnd.get(r.staff)<=r.start,
     'Có lượt chấm công trùng giờ. Hãy kiểm tra bảng công trước khi tính lương.',409)
   lastEnd.set(r.staff,r.end)
 }
 const sales=commissions(db,month)
 const rows=[]
 const staff=db.all(`SELECT * FROM staff WHERE active=1 OR id IN (SELECT staff FROM attendance WHERE day LIKE ? AND removed IS NULL)
   OR id IN (SELECT staff FROM payslips WHERE month=?) ORDER BY id`,month+'-%',month)
 for(const s of staff){
   const att=db.one(`SELECT coalesce(sum(credit),0) halves,coalesce(sum(minutes),0) minutes,count(*) n FROM attendance
     WHERE staff=? AND day LIKE ? AND removed IS NULL AND approved IS NOT NULL AND end IS NOT NULL`,s.id,month+'-%')
   const pending=db.one(`SELECT count(*) n FROM attendance WHERE staff=? AND day LIKE ? AND removed IS NULL AND (approved IS NULL OR end IS NULL)`,s.id,month+'-%').n
   const base=s.pay==='month'?Math.round(s.rate*att.halves/(2*s.standard)):s.pay==='day'?Math.round(s.rate*att.halves/2):Math.round(s.rate*att.minutes/60)
   const conf=JSON.parse(s.commission)
   let commission=0
   const lines=[]
   for(const [g,value] of sales.get(s.login)??[]){
     const rate=conf.groups[g]??conf.rate
     const amount=Math.round(value*rate/10000)
     commission+=amount
     if(value)lines.push({group:g,value,rate,amount})
   }
   const allowance=s.active||att.n?s.allowance:0
   rows.push({staff:s.id,branch:s.branch,base,allowance,commission,
     details:{pay:s.pay,rate:s.rate,standard:s.standard,days:att.halves/2,minutes:att.minutes,sessions:att.n,pending,sales:lines}})
 }
 return rows
}
// Manual adjustments and advances survive a recalculation. Compare only derived fields.
function verifyDraft(db,month,staff){
 const saved=new Map(db.all('SELECT * FROM payslips WHERE month=?',month).map(p=>[p.staff,p]))
 const rows=compute(db,month)
 const message='Bảng lương đã thay đổi. Hãy tính lại trước khi tiếp tục.'
 if(!staff)check(saved.size===rows.length,message,409)
 for(const r of rows){
   if(staff&&r.staff!==staff)continue
   const p=saved.get(r.staff)
   check(p&&p.branch===r.branch&&p.base===r.base&&p.allowance===r.allowance&&p.commission===r.commission&&
     p.details===JSON.stringify(r.details),message,409)
 }
}
const gross=p=>p.base+p.allowance+p.commission+p.bonus-p.penalty

// Payroll: draft (re)computes from approved attendance and sales, adjust sets
// bonus and penalty, final freezes the month, pay records a salary payment.
export function payroll(db,user,a,id){
 const op=a.op
 check(['draft','adjust','final','pay'].includes(op))
 const month=a.month
 monthRange(month)
 const period=db.one('SELECT * FROM payPeriods WHERE month=?',month)
 if(op==='draft'){
   // Draft replaces the entire month. Scoped accounts cannot overwrite other branches.
   if(user.role!=='admin'){
     const {complete:allowed,company}=branchScope(db,user.scope)
     check(company&&db.all('SELECT branch FROM staff UNION SELECT branch FROM payslips WHERE month=?',month).every(r=>allowed.has(r.branch)),
       'Cần quyền trên toàn bộ chi nhánh có nhân viên để tính bảng lương chung.',403)
   }
   check(month<=thisMonth(),'Chưa đến tháng tính lương.')
   check(!closedPeriod(db,month),'Tháng này đã chốt sổ.',409)
   check(!period?.final,'Tháng này đã chốt lương.',409)
   check((period?.rev??0)===a.rev,stale,409)
   if(!period)db.run('INSERT INTO payPeriods(month,created) VALUES(?,?)',month,id)
   else db.run('UPDATE payPeriods SET rev=rev+1 WHERE month=?',month)
   const keep=new Map(db.all('SELECT * FROM payslips WHERE month=?',month).map(r=>[r.staff,r]))
   const rows=compute(db,month)
   for(const r of rows){
     const k=keep.get(r.staff)
     db.run(`INSERT INTO payslips(month,staff,branch,base,allowance,commission,bonus,penalty,paid,details,note) VALUES(?,?,?,?,?,?,?,?,?,?,?)
       ON CONFLICT(month,staff) DO UPDATE SET branch=excluded.branch,base=excluded.base,allowance=excluded.allowance,
       commission=excluded.commission,details=excluded.details`,
       month,r.staff,r.branch,r.base,r.allowance,r.commission,k?.bonus??0,k?.penalty??0,k?.paid??0,JSON.stringify(r.details),k?.note??'')
   }
   return {month,count:rows.length,rev:(period?.rev??0)+1}
 }
 check(period,'Chưa lập bảng lương tháng này.',404)
 if(op==='adjust'){
   check(!closedPeriod(db,month),'Tháng này đã chốt sổ.',409)
   check(!period.final,'Tháng này đã chốt lương.',409)
   check(period.rev===a.rev,stale,409)
   const p=db.one('SELECT * FROM payslips WHERE month=? AND staff=?',month,text(a.staff,24))
   check(p,'Không tìm thấy phiếu lương.',404)
   requireBranch(db,a.warehouse,p.branch)
   const bonus=number(a.bonus,0,1000000000),penalty=number(a.penalty,0,1000000000),note=text(a.note??'',120,false)
   check(gross({...p,bonus,penalty})>=0,'Khoản phạt lớn hơn tổng lương.')
   db.run('UPDATE payslips SET bonus=?,penalty=?,note=? WHERE month=? AND staff=?',bonus,penalty,note,month,p.staff)
   db.run('UPDATE payPeriods SET rev=rev+1 WHERE month=?',month)
   return {month,staff:p.staff,bonus,penalty,note,rev:period.rev+1}
 }
 if(op==='final'){
   check(user.role==='admin','Chỉ Giám đốc được chốt lương.',403)
   check(!closedPeriod(db,month),'Tháng này đã chốt sổ.',409)
   check(!period.final,'Tháng này đã chốt lương.',409)
   check(period.rev===a.rev,stale,409)
   check(month<thisMonth(),'Chỉ chốt lương sau khi hết tháng.')
   check(!db.one(`SELECT 1 FROM attendance WHERE day LIKE ? AND removed IS NULL AND (approved IS NULL OR end IS NULL)`,month+'-%'),
     'Còn lượt chấm công chưa duyệt hoặc chưa chấm ra trong tháng.',409)
   verifyDraft(db,month)
   for(const p of db.all('SELECT * FROM payslips WHERE month=?',month))check(gross(p)>=p.paid,'Đã ứng vượt thực lĩnh: '+p.staff,409)
   db.run('UPDATE payPeriods SET final=?,rev=rev+1 WHERE month=?',id,month)
   const total=db.one('SELECT coalesce(sum(base+allowance+commission+bonus-penalty),0) n FROM payslips WHERE month=?',month).n
   return {month,total,rev:period.rev+1}
 }
 // pay: advances while draft, the remainder after the month is final.
 const p=db.one('SELECT * FROM payslips WHERE month=? AND staff=?',month,text(a.staff,24))
 check(p,'Không tìm thấy phiếu lương.',404)
 requireBranch(db,a.warehouse,p.branch)
 if(!period.final)verifyDraft(db,month,p.staff)
 check(['cash','bank'].includes(a.method),'Chọn tiền mặt hoặc chuyển khoản.')
 check(a.before===p.paid,stale,409)
 const amount=number(a.paid,1,1000000000)
 check(p.paid+amount<=gross(p),'Số tiền vượt phần còn phải trả.')
 db.run('UPDATE payslips SET paid=paid+? WHERE month=? AND staff=?',amount,month,p.staff)
 return {month,staff:p.staff,category:'SALARY',reason:'Lương tháng '+month.slice(5)+'/'+month.slice(0,4)+' · '+p.staff,
   amount:-amount,cash:a.method==='cash'?-amount:0,bank:a.method==='bank'?-amount:0,advance:!period.final}
}

// Keep the cash movement for reconciliation, but never expose salary adjustments,
// company totals or an employee identifier via the warehouse event history.
export function scopedEvent(e,user,actions){
 if(user.role==='admin')return e
 if(e.type==='payroll'){
   const {id,time,warehouse,actor,role,type,amount,cash,bank,category}=e
   if(!amount)return null
   if(!actions.includes('payroll'))return {id,time,warehouse,actor,role,type,amount,cash,bank,category,reason:'Chi lương'}
 }
 if(e.type==='staff'||(e.type==='attendance'&&!actions.includes('attendance')&&!actions.includes('payroll')))return null
 if(e.type==='clock'&&e.actor!==user.login&&!actions.includes('attendance')&&!actions.includes('payroll'))return null
 return e
}

// What each role may see. Others only get their own profile, sessions and payslips.
export function staffView(db,user,actions){
 const admin=user.role==='admin',manage=admin||actions.includes('payroll')
 const {any,complete}=branchScope(db,user.scope)
 const me=db.one('SELECT id,name,branch,pay FROM staff WHERE login=?',user.login)
 const since=vnDate(Date.now()-62*86400000).slice(0,7)+'-01'
 const parse=r=>({...r,commission:JSON.parse(r.commission)})
 const timeAccess=manage||actions.includes('attendance')
 const out={myStaff:me??null}
 if(timeAccess){
   const rows=manage?db.all('SELECT * FROM staff ORDER BY id'):db.all('SELECT id,name,branch,active FROM staff ORDER BY id')
   out.staff=rows.filter(s=>admin||any.has(s.branch)).map(s=>manage?parse(s):s)
   out.attendance=db.all('SELECT * FROM attendance WHERE removed IS NULL AND (day>=? OR end IS NULL OR approved IS NULL) ORDER BY day DESC,start DESC',since)
     .filter(a=>admin||user.scope.includes(a.warehouse)||a.staff===me?.id)
 }
 if(manage){
   out.payPeriods=db.all('SELECT * FROM payPeriods ORDER BY month DESC')
   out.payslips=db.all('SELECT * FROM payslips ORDER BY month DESC,staff').filter(p=>admin||any.has(p.branch)).map(r=>({...r,details:JSON.parse(r.details)}))
   out.payrollCost=db.all(`SELECT p.month,s.branch,sum(s.base+s.allowance+s.commission+s.bonus-s.penalty) amount
     FROM payslips s JOIN payPeriods p ON p.month=s.month WHERE p.final IS NOT NULL GROUP BY p.month,s.branch`).filter(p=>complete.has(p.branch))
 }else if(me){
   if(!timeAccess)out.attendance=db.all('SELECT * FROM attendance WHERE staff=? AND removed IS NULL AND (day>=? OR end IS NULL) ORDER BY day DESC,start DESC',me.id,since)
   out.payslips=db.all(`SELECT s.* FROM payslips s JOIN payPeriods p ON p.month=s.month WHERE s.staff=? AND p.final IS NOT NULL ORDER BY s.month DESC`,me.id)
     .map(r=>({...r,details:JSON.parse(r.details)}))
 }
 return out
}
