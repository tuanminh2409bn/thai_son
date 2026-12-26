// Schema 6 business checks. Grows with each schema-6 feature.
// Runs against the fixed local emulator only (see intake-fixture.mjs).
import {db,doc,save,state,action,token,keeper,fin,old,assert,verifyImage,fs} from './intake-fixture.mjs'
import {reportData} from '../public/reports.js'
import {Database} from '../cloud/core/database.js'
import {serve} from '../cloud/server.js'
import {DatabaseSync} from 'node:sqlite'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'

const site='https://phanbonthaison.web.app'
async function call(path,status,input,session=token,actor='giamdoc'){
 let code=200,value
 await serve({path,body:input,rawBody:Buffer.from(JSON.stringify(input??{})),method:input?'POST':'GET',
  headers:{origin:site,cookie:'__session='+session,'x-actor':actor,'content-type':'application/json'}},
  {set(){},status(n){code=n;return this},json(v){value=v}},db)
 assert.equal(code,status,path+' '+(value?.error??code))
 return value
}
const users=input=>call('/users',input.status??200,{password:'mat-khau-thu-nghiem-12',scope:['A'],active:true,rev:0,mode:'create',...input,status:undefined})

// 1. The manager role is gone: it cannot be created, assigned or used for limits.
let s=await state()
assert(!Object.hasOwn(s.roleOptions??{},'manager'),'manager must not be offered')
await users({login:'quanly1',name:'Quan ly',role:'manager',status:400})
await users({login:'thungan1',name:'Thu ngan',role:'cashier'})
s=await state()
const cashier=s.users.find(u=>u.login==='thungan1')
await users({mode:'update',login:'thungan1',name:'Thu ngan',role:'manager',rev:cashier.rev,status:400})
assert.equal(s.users.find(u=>u.login==='thungan1').role,'cashier')
// Older clients may still send a manager limit. It is ignored and never stored.
await save(action('policy',{rev:s.policy.rev,active:false,months:12,tiers:[],limits:{admin:20,manager:15,cashier:10}}))
s=await state()
assert.deepEqual(s.policy.limits,{admin:20,cashier:10})
await save(action('policy',{rev:s.policy.rev,active:false,months:12,tiers:[],limits:{admin:5,cashier:10}}),400)
// Non-selling roles have no manual discount allowance.
assert.equal((await state(keeper,'keeper')).manualLimit??0,0)
assert.equal((await state(fin,'finance')).manualLimit??0,0)

// A local schema-5 file with a retired manager account must not upgrade silently.
const dir=mkdtempSync(join(tmpdir(),'ts6-'))
try{
 // Build a real schema-5 book: apply migrations up to 5, then add a manager row.
 const file=join(dir,'v5.sqlite')
 const five=new DatabaseSync(file)
 const {readFileSync}=await import('node:fs')
 const sql=n=>readFileSync(new URL('../cloud/core/'+n,import.meta.url),'utf8')
 five.exec('PRAGMA foreign_keys=OFF')
 for(const n of ['schema.sql','migration-2.sql','migration-3.sql','migration-4.sql','migration-5.sql'])five.exec(sql(n))
 five.prepare('INSERT INTO meta VALUES(?)').run('00000000-0000-4000-8000-000000000005')
 five.prepare("INSERT INTO users VALUES('giamdoc','GD','admin','x',1,1)").run()
 five.prepare("INSERT INTO users VALUES('cu','Cu','manager','x',1,1)").run()
 five.close()
 assert.throws(()=>new Database(file,{upgrade:true}),/CHECK constraint/)
 // Without the retired row the same book upgrades and keeps the founding admin first.
 const again=new DatabaseSync(file)
 again.prepare("DELETE FROM users WHERE role='manager'").run()
 again.close()
 const up=new Database(file,{upgrade:true})
 assert.equal(up.one('PRAGMA user_version').user_version,6)
 assert.equal(up.one('SELECT login FROM users ORDER BY rowid LIMIT 1').login,'giamdoc')
 up.close()
}finally{rmSync(dir,{recursive:true,force:true})}

// 2. Cash categories and the profit and loss sheet.
s=await state()
assert.equal(s.cashTypes.length,13)
assert(s.cashTypes.some(t=>t.id==='SALARY'&&t.system===1&&t.pnl==='payroll'))
assert.equal((await state(keeper,'keeper')).cashTypes,undefined)
await save(action('cashType',{name:'Phí ngân hàng',direction:'out',pnl:'operating',active:true,rev:0}),403,fin,'finance')
await save(action('cashType',{name:'Phí ngân hàng',direction:'in',pnl:'operating',active:true,rev:0}),400)
await save(action('cashType',{name:'Phí ngân hàng',direction:'out',pnl:'operating',active:true,rev:0}))
await save(action('cashType',{name:'Phí ngân hàng',direction:'out',pnl:'operating',active:true,rev:0}),409)
s=await state()
const fee=s.cashTypes.find(t=>t.name==='Phí ngân hàng')
assert.equal(fee.id,'CT14')
await save(action('cashType',{id:fee.id,name:'Phí ngân hàng',direction:'in',pnl:'operating',active:true,rev:1}),400)
await save(action('cashType',{id:'SALARY',name:'Trả lương',pnl:'operating',active:true,rev:1}),400)
await save(action('cashType',{id:'SALARY',name:'Trả lương theo bảng lương',active:true,rev:1}))
await save(action('cashType',{id:fee.id,name:'Phí ngân hàng',pnl:'operating',active:false,rev:1}))
const cash=(category,direction,paid,reason='Thử')=>action('cash',{direction,category,paid,reason})
await save(cash(fee.id,'out',1000),400)
await save(cash('SALARY','out',1000),403)
await save(cash('RENT','in',1000),400)
await save(cash('RENT','out',3000000,'Thuê kho tháng 12'))
await save(cash('OWNER_OUT','out',1000000))
await save(cash('IN_OTHER','in',200000))
await save(cash('OTHER_COST','out',50000))
await save(cash('UTILITY','out',400000),200,fin,'finance')
await save(action('cash',{direction:'out',paid:70000,reason:'Ứng dụng cũ'}))
s=await state()
assert.equal(s.events.find(e=>e.type==='cash'&&e.reason==='Ứng dụng cũ').category,'OUT_OTHER')
// Sales, a return, and a direct stock count with lot costs.
const [one,two]=old.map(r=>({sku:r.C,unit:r.Q.toLowerCase()}))
const price=s.products.find(p=>p.sku===one.sku).price
await save(action('sell',{customer:'retail',lines:[{...one,qty:2}],total:2*price,paid:2*price}))
await save(action('sell',{customer:'retail',lines:[{...one,qty:1}],total:price,paid:price}))
s=await state()
const [last,first]=s.orders.filter(o=>o.lines.some(l=>l.sku===one.sku))
await save(action('return',{ref:last.id,refund:price}))
s=await state()
const before=s.stock.A[two.sku]
await save(action('count',{...two,qty:before-1,before,version:s.version,reason:'Hao hụt'}))
s=await state()
const countEvent=s.events.find(e=>e.type==='count'&&e.reason==='Hao hụt')
assert(countEvent.value<0)
const cogs=[first,last].flatMap(o=>o.lines).reduce((n,l)=>n+l.cost,0)
const returnedCost=last.lines.reduce((n,l)=>n+l.cost,0)
const pl=Object.fromEntries(reportData(s,'A').profitLoss.slice(1).map(r=>[r[0],r[1]]))
assert.equal(pl['Doanh thu bán hàng'],3*price)
assert.equal(pl['Hàng bán bị trả lại'],-price)
assert.equal(pl['Doanh thu thuần'],2*price)
assert.equal(pl['Giá vốn hàng bán'],-(cogs-returnedCost))
// The fixture opened its two synthetic items by direct count (0 → 5); those gains count too.
const counted=s.events.filter(e=>e.type==='count'&&e.warehouse==='A'&&e.qty!==e.before).reduce((n,e)=>n+e.value,0)
assert.equal(pl['Chênh lệch kiểm kho'],counted)
assert.equal(pl['Chi phí: Tiền thuê mặt bằng'],-3000000)
assert.equal(pl['Chi phí: Điện, nước, internet'],-400000)
assert.equal(pl['Chi phí: Chi phí khác'],-70000)
assert.equal(pl['Thu nhập khác'],200000)
assert.equal(pl['Chi phí khác'],-50000)
assert.equal(pl['Tổng chi phí vận hành'],-3470000)
assert.equal(pl['Lợi nhuận thuần'],2*price-(cogs-returnedCost)+counted-3470000+200000-50000)
assert(!('Chi phí: Rút vốn chủ sở hữu' in pl))
assert(!('Phiếu thiếu giá vốn (chưa tính)' in pl),'all costs known for the director')
// Without unit costs (finance on Production) the sheet flags what it cannot value.
const finState=await state(fin,'finance')
const finRows=reportData(finState,'A').profitLoss
if(!finState.actions.includes('viewCost'))assert(finRows.some(r=>r[0]==='Phiếu thiếu giá vốn (chưa tính)'))
// The cash book page names the category, also through the partial server read.
const page=await call('/page',200,{warehouse:'A',list:'cashbook',epoch:s.epoch,version:s.version,limit:50,page:0})
assert(page.rows.some(r=>r.values[4].startsWith('Tiền thuê mặt bằng')))

// 3. Staff, attendance, payroll and commission.
const login=async(name)=>{
 let code=200,value,cookie
 await serve({path:'/login',body:{login:name,password:'mat-khau-thu-nghiem-12'},rawBody:Buffer.from('{}'),method:'POST',
  headers:{origin:site,'content-type':'application/json'}},
  {set(k,v){if(k==='Set-Cookie')cookie=v},status(n){code=n;return this},json(v){value=v},cookie(n,v){cookie=v}},db)
 return {code,value,cookie}
}
s=await state()
const vn=t=>new Date(+new Date(t)+25200000).toISOString().slice(0,10)
const today=vn(Date.now()),month=today.slice(0,7)
const prev=(()=>{const [y,m]=month.split('-').map(Number);return m===1?(y-1)+'-12':y+'-'+String(m-1).padStart(2,'0')})()
const at=(day,h,m=0)=>new Date(Date.parse(day+'T00:00:00+07:00')+(h*60+m)*60000).toISOString()
const groupOne=s.products.find(p=>p.sku===one.sku).group
const profile=(extra)=>action('staff',{name:'Nhân viên',phone:'',branch:1,pay:'month',rate:6500000,standard:26,allowance:500000,
  commission:{rate:100,groups:{[groupOne]:200}},active:true,rev:0,...extra})
await save(profile({name:'Hack'}),403,fin,'finance')
await save(profile({name:'Thu ngân Một',login:'thungan1'}))
await save(profile({name:'Bốc xếp',pay:'day',rate:300000,allowance:0,commission:{rate:0,groups:{}}}))
await save(profile({name:'Thủ kho',login:'keeper',pay:'hour',rate:40000,allowance:0,commission:{rate:0,groups:{}}}))
await save(profile({name:'Trùng',login:'thungan1'}),409)
s=await state()
assert.deepEqual(s.staff.map(x=>x.id),['NV001','NV002','NV003'])
// Self clock in and out. Finance has no profile and cannot clock.
await save(action('clock',{op:'in'}),403,fin,'finance')
await save(action('clock',{op:'in'}),200,keeper,'keeper')
await save(action('clock',{op:'in'}),409,keeper,'keeper')
let ks=await state(keeper,'keeper')
assert.equal(ks.myStaff.id,'NV003')
assert.equal(ks.staff,undefined,'staff list is for payroll roles only')
const open=ks.attendance.find(r=>!r.end)
await save(action('clock',{op:'out',ref:'TS000001'}),409,keeper,'keeper')
await save(action('clock',{op:'out',ref:open.id}),200,keeper,'keeper')
ks=await state(keeper,'keeper')
assert.equal(ks.attendance.find(r=>r.id===open.id).credit,0)
// Timesheet: finance records unapproved sessions; only the director edits and approves.
const y1=prev+'-10',y2=prev+'-11'
await save(action('attendance',{op:'add',staff:'NV002',start:at(y1,7),end:at(y1,17),note:'Chấm hộ'}),200,fin,'finance')
await save(action('attendance',{op:'add',staff:'NV002',start:at(y2,7),end:at(y2,10)}),200,fin,'finance')
await save(action('attendance',{op:'add',staff:'NV001',start:at(y1,8),end:at(y1,17)}))
await save(action('attendance',{op:'add',staff:'NV001',start:at(y2,8),end:at(y2,12)}))
await save(action('attendance',{op:'add',staff:'NV003',start:at(y1,8),end:at(y1,13,30)}))
await save(action('attendance',{op:'add',staff:'NV001',start:at(today,8),end:at(today,7)}),400)
s=await state()
const pendingIds=s.attendance.filter(r=>r.day.startsWith(prev)&&!r.approved).map(r=>r.id)
assert.equal(pendingIds.length,2)
await save(action('attendance',{op:'approve',month:prev,ids:pendingIds}),403,fin,'finance')
const short=s.attendance.find(r=>r.staff==='NV002'&&r.day===y2)
assert.equal(short.credit,1,'3 hours suggests half a day')
await save(action('attendance',{op:'edit',ref:short.id,rev:short.rev,start:at(y2,7),end:at(y2,15),credit:2,note:'Bổ sung giờ'}))
await save(action('attendance',{op:'edit',ref:short.id,rev:short.rev,start:at(y2,7),end:at(y2,15),credit:2,note:'Lặp'}),409)
s=await state()
await save(action('attendance',{op:'approve',month:prev,ids:s.attendance.filter(r=>r.day.startsWith(prev)&&!r.approved).map(r=>r.id)}))
// Sales by the linked cashier earn commission in the current month.
s=await state()
// Payroll for the previous month (no sales, attendance only) and finalize.
await save(action('payroll',{op:'final',month:prev,rev:0}),404)
await save(action('payroll',{op:'draft',month:prev,rev:0}),200,fin,'finance')
await save(action('payroll',{op:'draft',month:prev,rev:0}),409,fin,'finance')
s=await state()
const slip=id=>s.payslips.find(p=>p.month===prev&&p.staff===id)
assert.equal(slip('NV001').base,Math.round(6500000*3/52),'1.5 days of a 26-day month')
assert.equal(slip('NV001').allowance,500000)
assert.equal(slip('NV002').base,2*300000)
assert.equal(slip('NV003').base,Math.round(40000*330/60))
assert.equal(slip('NV001').commission,0)
await save(action('payroll',{op:'adjust',month:prev,staff:'NV002',bonus:100000,penalty:50000,note:'Thưởng chuyên cần',rev:1}),200,fin,'finance')
await save(action('payroll',{op:'pay',month:prev,staff:'NV002',method:'cash',paid:200000,before:0}),200,fin,'finance')
await save(action('payroll',{op:'pay',month:prev,staff:'NV002',method:'cash',paid:200000,before:0}),409,fin,'finance')
await save(action('payroll',{op:'final',month:prev,rev:2}),403,fin,'finance')
await save(action('payroll',{op:'final',month:month,rev:0}),404)
await save(action('payroll',{op:'final',month:prev,rev:2}))
s=await state()
const n2=slip('NV002')
assert.equal(n2.base+n2.allowance+n2.commission+n2.bonus-n2.penalty,650000)
await save(action('payroll',{op:'pay',month:prev,staff:'NV002',method:'bank',paid:450001,before:200000}),400,fin,'finance')
await save(action('payroll',{op:'pay',month:prev,staff:'NV002',method:'bank',paid:450000,before:200000}),200,fin,'finance')
await save(action('attendance',{op:'add',staff:'NV002',start:at(prev+'-12',7),end:at(prev+'-12',17)}),409)
await save(action('payroll',{op:'draft',month:prev,rev:3}),409)
// Salary payments appear in the cash book once, and payroll is accrued once in profit and loss.
s=await state()
const pays=s.events.filter(e=>e.type==='payroll'&&e.amount)
assert.equal(pays.reduce((n,e)=>n+e.amount,0),-650000)
assert.equal(pays.find(e=>e.bank).bank,-450000)
const payrollTotal=s.payrollCost.filter(p=>p.month===prev).reduce((n,p)=>n+p.amount,0)
const all=s.payslips.filter(p=>p.month===prev).reduce((n,p)=>n+p.base+p.allowance+p.commission+p.bonus-p.penalty,0)
assert.equal(payrollTotal,all)
const plAll=Object.fromEntries(reportData(s,'A').profitLoss.slice(1).map(r=>[r[0],r[1]]))
assert.equal(plAll['Lương và hoa hồng'],-all)
assert.equal(plAll['Tổng chi phí vận hành'],-3470000-all)
const plNow=Object.fromEntries(reportData(s,'A',month+'-01',today).profitLoss.slice(1).map(r=>[r[0],r[1]]))
assert.equal(plNow['Lương và hoa hồng'],0,'previous month payroll is outside the current month')
const cashPage=await call('/page',200,{warehouse:'A',list:'cashbook',epoch:s.epoch,version:s.version,limit:50,page:0})
assert(cashPage.rows.some(r=>r.values[2]==='Bảng lương'||r.values[2]==='Trả lương'||r.values[4].includes('Lương tháng')))
// The keeper sees only own sessions and final payslips.
ks=await state(keeper,'keeper')
assert(ks.attendance.every(r=>r.staff==='NV003'))
assert.deepEqual(ks.payslips.map(p=>p.month),[prev])
// Current-month commission from the linked cashier's sales.
const cashierLogin=await login('thungan1')
assert.equal(cashierLogin.code,200)
const cashierToken=cashierLogin.cookie.match(/__session=([0-9a-f]{64})/)[1]
await save(action('clock',{op:'in'}),200,cashierToken,'thungan1')
await save(action('sell',{customer:'retail',lines:[{...one,qty:1}],total:price,paid:price}),200,cashierToken,'thungan1')
s=await state()
const sold=s.orders.find(o=>s.events.find(e=>e.id===o.id)?.actor==='thungan1')
const subtotal=sold.lines[0].subtotal
await save(action('payroll',{op:'draft',month,rev:0}))
s=await state()
assert.equal(s.payslips.find(p=>p.month===month&&p.staff==='NV001').commission,Math.round(subtotal*200/10000))
assert.equal(s.payslips.find(p=>p.month===month&&p.staff==='NV001').details.pending,1,'open session is listed as pending')
await save(action('payroll',{op:'pay',month,staff:'NV001',method:'cash',paid:100000,before:0}),200,fin,'finance')
await save(action('return',{ref:sold.id,refund:price}))
// No further advance on commission that was cancelled by a return.
await save(action('payroll',{op:'pay',month,staff:'NV001',method:'cash',paid:1,before:100000}),409,fin,'finance')
await save(action('payroll',{op:'draft',month,rev:1}))
s=await state()
const cur=s.payslips.find(p=>p.month===month&&p.staff==='NV001')
assert.equal(cur.commission,0,'a return in the same month cancels the commission')
assert.equal(cur.paid,100000,'advances survive a redraft')
await save(action('payroll',{op:'final',month,rev:2}),400)
// The App reads profit and loss from /pnl, computed with the Web rules, without writing.
const revBefore=(await doc('thaiSon/production').get()).data().revision
const pnl=await call('/pnl',200,{warehouse:'',from:'',to:''})
s=await state()
assert.deepEqual(pnl.rows,reportData(s,'').profitLoss)
await call('/pnl',403,{warehouse:'',from:'',to:''},keeper,'keeper')
await call('/pnl',400,{warehouse:'',from:'2026-13-99x',to:''})
assert.equal((await doc('thaiSon/production').get()).data().revision,revBefore)

// 4. Shop details, transfer accounts and print layouts.
const layoutValue={title:'HÓA ĐƠN',header:'',footer:'Cảm ơn',blocks:['logo','shop','meta','party','lines','totals','debt','qr','signatures','footer'].map(id=>({id,on:id!=='logo'}))}
await save(action('setting',{name:'shop',rev:0,value:{name:'Thái Sơn',address:'Ấp 1',phone:'0900',note:''}}),403,fin,'finance')
await save(action('setting',{name:'shop',rev:0,value:{name:'Thái Sơn',address:'Ấp 1',phone:'0900',note:''}}))
await save(action('setting',{name:'shop',rev:0,value:{name:'Lặp',address:'',phone:'',note:''}}),409)
await save(action('setting',{name:'bank:0',rev:0,value:{bin:'970436',account:'0123 456',holder:'THAI SON',active:true}}),400)
await save(action('setting',{name:'bank:0',rev:0,value:{bin:'970436',account:'0123456789',holder:'Thái Sơn',active:true}}),400)
await save(action('setting',{name:'bank:0',rev:0,value:{bin:'970436',account:'0123456789',holder:'cong ty thai son',active:true}}))
await save(action('setting',{name:'bank:99',rev:0,value:{bin:'970436',account:'0123456789',holder:'THAI SON',active:true}}),400)
await save(action('setting',{name:'print:sale:K80',rev:0,value:layoutValue}))
await save(action('setting',{name:'print:sale:K80',rev:1,value:{...layoutValue,blocks:layoutValue.blocks.slice(1)}}),400)
await save(action('setting',{name:'print:sale:A6',rev:0,value:layoutValue}),400)
await save(action('setting',{name:'print:other:A4',rev:0,value:layoutValue}),400)
await save(action('setting',{name:'print:sale:A4',rev:0,value:{...layoutValue,blocks:[...layoutValue.blocks.slice(1),{id:'lines',on:true}]}}),400)
await save(action('setting',{name:'print:sale:A4',rev:0,value:{...layoutValue,footer:'<script>'}}),400)
let cs=await state(cashierToken,'thungan1')
assert.equal(cs.settings['bank:0'].holder,'CONG TY THAI SON')
assert.equal(cs.settings['print:sale:K80'].title,'HÓA ĐƠN')
await save(action('setting',{name:'print:sale:K80',rev:1,value:null}))
await save(action('setting',{name:'print:sale:K80',rev:0,value:null}),409)
s=await state()
assert(!s.settings['print:sale:K80'])
assert(s.audit.some(a=>a.kind==='setting'&&a.target==='bank:0'))

// Full restore of the schema-6 book.
const root=doc('thaiSon/production'),manifest=(await root.get()).data()
assert.equal(manifest.schema,6)
const images=new Map(await Promise.all(Object.keys(manifest.hashes).map(async k=>[k,(await root.collection('pages').doc(k).get()).get('body')])))
await verifyImage(manifest,images)
console.log('PASS schema 6: manager role retired, cash categories, profit and loss, staff, attendance, payroll, print settings, full recovery')
await fs.terminate()
