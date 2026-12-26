// Isolated Firestore ledger. Each invocation uses a fresh random prefix.
import {save,state,action,fin,fs,assert,second,keeper} from './intake-fixture.mjs'
import {filterArchive} from '../cloud/core/periods.js'
import {Database} from '../cloud/core/database.js'
import {staffView} from '../cloud/core/staff.js'
import {reportData} from '../public/reports.js'
const month='2026-11',finance=[fin,'finance']
const profile=branch=>action('staff',{name:'Test',phone:'',branch,pay:'day',rate:300000,standard:26,allowance:0,commission:{rate:0,groups:{}},active:true,rev:0})
const staff='NV001'
const at=(d,h)=>month+'-'+d+'T'+String(h).padStart(2,'0')+':00:00.000Z'
const shift=(day,h=1,k=10,extra={})=>action('attendance',{op:'add',staff,start:at(day,h),end:at(day,k),...extra})
const pay=(op,rev,extra={})=>action('payroll',{op,month,rev,...extra})
const payment=(paid,before=0,who=staff)=>action('payroll',{op:'pay',month,method:'cash',paid,before,staff:who})
const cost=(s,w='',from='',to='')=>reportData(s,w,from,to).profitLoss.find(r=>r[0]==='Lương và hoa hồng')[1]
try{
 await save({...profile(1),login:'keeper'})
 const first=shift(10)
 await save(first)
 await save(first)
 await save(pay('draft',0))
 await save(payment(50000))
 await save(shift(11))
 await save(pay('final',1),409)
 await save(payment(10000,50000),409)
 let s=await state()
 assert(!s.payPeriods[0].final)
 assert.equal(s.payslips[0].paid,50000)
 await save(shift(10),409)
 await save(shift(10,9,11),409)
 await save(shift(10,2,3),409)
 await save(shift(10,0,12),409)
 await save(shift(10,9,9),400)
 await save(shift(10,10,12))
 const short=(await state()).attendance.find(a=>a.start===at(10,10))
 await save(shift(10,8,12,{op:'edit',ref:short.id,rev:short.rev,note:'Test'}),409)
 await save(action('attendance',{op:'remove',ref:short.id,rev:short.rev,note:'Test'}))
 const race=await Promise.all([save(shift(10,10,12),0),save(shift(10,11,13),0,second)])
 assert.deepEqual(race.sort(),[200,409])
 await save(pay('draft',1))
 await save(pay('final',2))
 s=await state()
 assert.equal(s.payslips[0].base,600000)
 assert.equal(s.payslips[0].paid,50000)
 assert.equal(cost(s,'A'),-600000)
 assert.equal(cost(s,'A',month+'-01',month+'-30'),-600000)
 assert.equal(cost(s,'A',month+'-01',month+'-01'),0)
 assert.equal(cost(s,'A',month+'-02',month+'-30'),0)
 await save(action('warehouse',{id:'B',name:'B',branch:2,active:true,rev:0}))
 await save(profile(2))
 const later='2026-12'
 await save(action('attendance',{op:'add',staff:'NV002',warehouse:'B',start:later+'-01T01:00:00.000Z',end:later+'-01T10:00:00.000Z'}))
 await save(action('attendance',{op:'add',staff:'NV002',start:later+'-02T01:00:00.000Z',end:later+'-02T10:00:00.000Z'}),403,...finance)
 await save(pay('draft',0,{month:later}),403,...finance)
 await save(pay('draft',0,{month:later}))
 await save(pay('adjust',1,{month:later,staff:'NV002',bonus:1,penalty:0}),403,...finance)
 await save({...payment(1,0,'NV002'),month:later},403,...finance)
 const view=await state(...finance)
 assert.deepEqual(view.staff.map(r=>r.id),[staff])
 assert(view.attendance.every(r=>r.staff===staff))
 assert(view.payslips.length&&view.payslips.every(r=>r.staff===staff))
 assert(view.events.every(e=>e.type!=='payroll'||e.amount),'No company payroll totals via events')
 await save(payment(10000,50000),200,...finance)
 const start=await save(action('clock',{op:'in'}),200,keeper,'keeper')
 const day=new Date(Date.now()+25200000).toISOString().slice(0,10)
 await save(action('attendance',{op:'add',staff,start:new Date(day+'T00:00:00+07:00').toISOString(),end:new Date(day+'T23:59:59.999+07:00').toISOString()}),409)
 await save(action('clock',{op:'out',ref:start.id}),200,keeper,'keeper')
 await save(action('warehouse',{id:'C',name:'C',branch:1,active:true,rev:0}))
 s=await state()
 assert.equal(cost(s,'A'),0)
 assert.equal(cost(s,'C'),0)
 assert.equal(cost(s),-600000)
 const frozen={...s,payrollCost:[],periods:[{summary:{payroll:[[month,1,600000]]}}]}
 assert.equal(cost(frozen,'C'),0)
 assert.equal(cost(frozen,'',month+'-01',month+'-03'),0)
 assert.equal(cost(frozen),-600000)
 assert.equal(cost(await state(...finance)),0)
 const sql=new Database(':memory:')
 try{
   sql.run("INSERT INTO warehouses(id,name,branch) VALUES('B','B',2)")
   const u={role:'finance',scope:['A'],login:'finance'}
   const records=[{t:'meta',r:{staffNames:{N1:'One',N2:'Two'},summary:{payroll:[[month,2,1]]}}},
     {t:'payslip',r:{staff:'N1',branch:1}},{t:'payslip',r:{staff:'N2',branch:2}},
     {t:'event',r:{warehouse:'A',type:'payroll',total:900000}},
     {t:'event',r:{warehouse:'A',type:'payroll',amount:-5,reason:'private',staff:'N1'}}]
   const scoped=filterArchive(records,u,['report','payroll'],sql)
   assert.deepEqual(scoped.payslips.map(p=>p.staff),['N1'])
   assert.deepEqual(Object.keys(scoped.meta.staffNames),['N1'])
   assert.equal(scoped.meta.summary,undefined)
   const denied=filterArchive(records,u,['report'],sql)
   assert.deepEqual(denied.payslips,[])
   assert.equal(denied.events.length,1)
   assert.equal(denied.events[0].amount,-5)
   assert.equal(denied.events[0].staff,undefined)
   assert.equal(staffView(sql,u,['attendance']).payrollCost,undefined)
 }finally{sql.close()}
 console.log('PASS stale draft, advance, replay, concurrent overlap, edit, removal, finalization, scoped payroll, monthly and archived P&L')
}finally{await fs.terminate()}
