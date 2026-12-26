// Staff, timesheet and payroll pages for the Web office. Only renders data the
// server already scoped to the account; every write goes through /action.
import {esc,field,select,numeric} from './forms.js'

const payKinds={month:'Theo tháng',day:'Theo ngày',hour:'Theo giờ'}
const credits={'0':'0 công','1':'0,5 công','2':'1 công'}
let tab='',month=''
const hm=t=>t?new Date(+new Date(t)+25200000).toISOString().slice(11,16):'—'
const toIso=(day,time)=>new Date(Date.parse(day+'T'+time+':00+07:00')).toISOString()
const percent=bp=>(bp/100).toLocaleString('vi-VN',{maximumFractionDigits:2})+'%'
const hours=m=>(m/60).toLocaleString('vi-VN',{maximumFractionDigits:2})
const gross=p=>p.base+p.allowance+p.commission+p.bonus-p.penalty
function readPercent(text){
 const n=Number(String(text).trim().replace(',','.'))
 if(!Number.isFinite(n)||n<0||n>50)throw Error('Tỷ lệ hoa hồng từ 0 đến 50%.')
 return Math.round(n*100)
}

export function staffAllowed(state,can){
 return can('staff')||can('payroll')||can('attendance')||!!state.myStaff
}
// Header button for the account's own clock-in or clock-out.
export function clockButton(state,can,button,icon){
 if(!state.myStaff||!can('clock'))return ''
 const open=(state.attendance??[]).find(r=>r.staff===state.myStaff.id&&!r.end)
 const label=open?'<span class="long">Chấm ra · vào lúc '+hm(open.start)+'</span><span class="short">Ra ca</span>':'<span class="long">Chấm công vào</span><span class="short">Vào ca</span>'
 return button('clock',icon('clock',18)+label,'clockButton '+(open?'clockOpen':'light'),open?.id??'')
}

export function staffPage(ctx){
 const {state,can,button}=ctx
 const manage=can('staff')||can('payroll')
 month||=state.businessDate.slice(0,7)
 const tabs=[...(can('staff')?[['profile','Hồ sơ nhân viên']]:[]),...(manage||can('attendance')?[['time','Bảng công']]:[]),...(manage?[['pay','Bảng lương']]:state.myStaff?[['mine','Công và lương của tôi']]:[])]
 if(!tabs.some(([k])=>k===tab))tab=tabs[0][0]
 const head='<div class="tools tabs">'+tabs.map(([k,n])=>button('staffTab',n,k===tab?'primary':'light',k)).join('')+'</div>'
 const picker=tab==='profile'?'':'<label>Kỳ<input type="month" id="staffMonth" value="'+month+'" max="'+state.businessDate.slice(0,7)+'"></label>'
 return head+'<section class="sheet">'+({profile,time:timesheet,pay:payroll,mine})[tab](ctx,picker)+'</section>'
}

function profile({state,button,table,fmt}){
 const branch=id=>state.branchNames?.[id]??('Chi nhánh '+id)
 return '<div class="toolbar"><h2>Hồ sơ nhân viên</h2>'+button('staffEdit','Thêm nhân viên','primary')+'</div>'+
  table(['Mã','Họ tên','Chi nhánh','Tài khoản','Cách tính','Mức lương','Phụ cấp','Hoa hồng','Trạng thái',''],
   (state.staff??[]).map(s=>[s.id,esc(s.name),esc(branch(s.branch)),esc(s.login??'—'),payKinds[s.pay],
     fmt(s.rate)+(s.pay==='month'?' / '+s.standard+' công':s.pay==='day'?' / ngày':' / giờ'),fmt(s.allowance),
     percent(s.commission.rate)+(Object.keys(s.commission.groups).length?' (+'+Object.keys(s.commission.groups).length+' nhóm)':''),
     s.active?'Đang làm':'Đã nghỉ',button('staffEdit','Chỉnh sửa','light',s.id)]),true)
}

function rowsFor(state,staffId){
 return (state.attendance??[]).filter(r=>r.day.startsWith(month)&&(!staffId||r.staff===staffId))
}
function timesheet({state,can,button,table},picker){
 const name=id=>state.staff?.find(s=>s.id===id)?.name??id
 const rows=rowsFor(state)
 const pending=rows.filter(r=>!r.approved&&r.end)
 const admin=state.user.role==='admin'
 const totals=new Map()
 for(const r of rows)if(r.approved&&r.end){
   const t=totals.get(r.staff)??[0,0]
   t[0]+=r.credit;t[1]+=r.minutes;totals.set(r.staff,t)
 }
 return '<div class="toolbar"><h2>Bảng công</h2><div class="tools">'+picker+(can('attendance')?button('attAdd','Chấm hộ','light'):'')+
  (admin&&pending.length?button('attApprove','Duyệt '+pending.length+' lượt','primary'):'')+'</div></div>'+
  '<p>Chỉ lượt đã duyệt được tính lương. Dữ liệu hiển thị khoảng hai tháng gần nhất.</p>'+
  table(['Nhân viên','Công đã duyệt','Giờ đã duyệt'],[...totals].map(([id,[h,m]])=>[esc(name(id)),(h/2).toLocaleString('vi-VN'),hours(m)]))+
  table(['Ngày','Nhân viên','Vào','Ra','Số giờ','Công','Nguồn','Trạng thái','Ghi chú',''],rows.map(r=>[r.day,esc(name(r.staff)),hm(r.start),hm(r.end),
    r.end?hours(r.minutes):'Đang làm',credits[r.credit],r.source==='self'?'Tự chấm':'Chấm hộ',r.approved?'Đã duyệt':r.end?'Chờ duyệt':'Chưa chấm ra',esc(r.note||''),
    admin&&r.end?button('attEdit','Sửa','link',r.id)+button('attRemove','Xóa','link',r.id):'']),true)
}

function payroll({state,w,can,button,table,fmt},picker){
 const period=(state.payPeriods??[]).find(p=>p.month===month)
 const name=id=>state.staff?.find(s=>s.id===id)?.name??id
 const slips=(state.payslips??[]).filter(p=>p.month===month)
 const admin=state.user.role==='admin'
 const current=state.businessDate.slice(0,7)
 const company=admin||Object.keys(state.warehouses).every(id=>state.user.scope.includes(id))
 const tools=(company&&!period?.final&&can('payroll')?button('payDraft',period?'Tính lại bảng lương':'Lập bảng lương','light'):'')+
  (admin&&period&&!period.final&&month<current?button('payFinal','Chốt lương tháng','primary'):'')
 const status=!period?'Chưa lập bảng lương.':period.final?'Đã chốt lương. Chỉ còn ghi nhận trả lương.':'Bảng lương nháp. Tính lại sau khi duyệt công hoặc có bán hàng, trả hàng mới.'
 const pending=slips.reduce((n,p)=>n+(p.details.pending??0),0)
 const total=slips.reduce((n,p)=>n+gross(p),0),paid=slips.reduce((n,p)=>n+p.paid,0)
 return '<div class="toolbar"><h2>Bảng lương</h2><div class="tools">'+picker+tools+'</div></div><p>'+status+(pending?' Còn '+pending+' lượt chấm công chưa duyệt.':'')+'</p>'+
  '<div class="metrics">'+[['Tổng thực lĩnh',total],['Đã trả và tạm ứng',paid],['Còn phải trả',total-paid]].map(([l,n])=>'<div class="pair"><span>'+l+'</span><strong>'+fmt(n)+'</strong></div>').join('')+'</div>'+
  table(['Mã','Họ tên','Công','Giờ','Lương','Phụ cấp','Hoa hồng','Thưởng','Phạt','Thực lĩnh','Đã trả','Còn lại',''],slips.map(p=>{
    const left=gross(p)-p.paid,here=p.branch===state.branches[w]
    return [p.staff,esc(name(p.staff)),p.details.days.toLocaleString('vi-VN'),hours(p.details.minutes),fmt(p.base),fmt(p.allowance),fmt(p.commission),fmt(p.bonus),fmt(p.penalty),
      fmt(gross(p)),fmt(p.paid),fmt(left),(!period.final&&here&&can('payroll')?button('payAdjust','Điều chỉnh','link',p.staff):'')+(left>0&&here&&can('payroll')?button('payPay',period.final?'Trả lương':'Tạm ứng','link',p.staff):'')]
  }),true)
}

function mine({state,table,fmt},picker){
 const rows=rowsFor(state,state.myStaff?.id)
 const slips=state.payslips??[]
 return '<div class="toolbar"><h2>Công và lương của tôi</h2><div class="tools">'+picker+'</div></div>'+
  table(['Ngày','Vào','Ra','Số giờ','Công','Trạng thái'],rows.map(r=>[r.day,hm(r.start),hm(r.end),r.end?hours(r.minutes):'Đang làm',credits[r.credit],r.approved?'Đã duyệt':'Chờ duyệt']),true)+
  '<h3>Phiếu lương đã chốt</h3>'+table(['Tháng','Công','Lương','Phụ cấp','Hoa hồng','Thưởng','Phạt','Thực lĩnh','Đã nhận'],
   slips.map(p=>[p.month.slice(5)+'/'+p.month.slice(0,4),p.details.days.toLocaleString('vi-VN'),fmt(p.base),fmt(p.allowance),fmt(p.commission),fmt(p.bonus),fmt(p.penalty),fmt(gross(p)),fmt(p.paid)]),true)
}

function staffForm(state,s={}){
 const linked=new Set((state.staff??[]).filter(x=>x.login&&x.id!==s.id).map(x=>x.login))
 const logins={'':'Không gắn tài khoản',...Object.fromEntries((state.users??[]).filter(u=>!linked.has(u.login)).map(u=>[u.login,u.name+' ('+u.login+')']))}
 const branches=Object.fromEntries((state.branchList??[]).filter(b=>b.active||b.id===s.branch).map(b=>[String(b.id),b.name]))
 const groups=Object.entries(s.commission?.groups??{}).map(([g,bp])=>g+' '+(bp/100).toLocaleString('vi-VN',{maximumFractionDigits:2})).join('\n')
 return field('name','Họ tên',s.name??'')+field('phone','Điện thoại',s.phone??'','',false)+
  select('branch','Chi nhánh',branches,String(s.branch??Object.keys(branches)[0]))+select('login','Tài khoản đăng nhập',logins,s.login??'')+
  select('pay','Cách tính lương',payKinds,s.pay??'month')+numeric('rate','Mức lương (₫ theo tháng, ngày hoặc giờ)',s.rate??0,0,1000000000)+
  numeric('standard','Ngày công chuẩn mỗi tháng (lương tháng)',s.standard??26,1,31)+numeric('allowance','Phụ cấp cố định mỗi tháng (₫)',s.allowance??0,0,1000000000)+
  field('commission','Hoa hồng mặc định (% doanh thu thuần)',((s.commission?.rate??0)/100).toLocaleString('vi-VN',{maximumFractionDigits:2}),'inputmode="decimal"')+
  '<label>Hoa hồng riêng theo nhóm hàng<textarea name="groups" rows="3" placeholder="Phân NPK 1,5">'+esc(groups)+'</textarea><small>Mỗi dòng gồm tên nhóm hàng và tỷ lệ phần trăm ở cuối dòng.</small></label>'+
  select('active','Trạng thái',{'1':'Đang làm','0':'Đã nghỉ'},String(s.active??1))
}
function staffCommand(s,w){
 return f=>{
   const groups=Object.create(null)
   for(const line of f.groups.split('\n').map(v=>v.trim()).filter(Boolean)){
     const at=line.lastIndexOf(' ')
     if(at<1)throw Error('Mỗi dòng hoa hồng gồm nhóm hàng và tỷ lệ.')
     const g=line.slice(0,at).trim()
     if(Object.hasOwn(groups,g))throw Error('Nhóm hàng bị lặp: '+g)
     groups[g]=readPercent(line.slice(at+1))
   }
   return {type:'staff',warehouse:w,...(s.id?{id:s.id}:{}),rev:s.rev??0,name:f.name,phone:f.phone,branch:Number(f.branch),login:f.login||null,
     pay:f.pay,rate:Number(f.rate),standard:Number(f.standard),allowance:Number(f.allowance),commission:{rate:readPercent(f.commission),groups},active:f.active==='1'}
 }
}

// Click handling for the staff page. Returns true when the action was handled.
export function staffAction(ctx,id,key){
 const {state,w,show,setCommand,render,fmt}=ctx
 const name=sid=>state.staff?.find(s=>s.id===sid)?.name??sid
 const base={warehouse:w}
 switch(id){
 case 'staffTab':tab=key;render();return true
 case 'staffMonth':month=key;render();return true
 case 'staffEdit':{
   const s=key?state.staff.find(x=>x.id===key):{}
   setCommand(staffCommand(s,w))
   show(key?'Chỉnh sửa nhân viên':'Thêm nhân viên','<div class="editor">'+staffForm(state,s)+'</div>','Lưu nhân viên')
   return true
 }
 case 'clock':{
   if(state.myStaff?.branch!==state.branches[w]){ctx.notify('Hãy chọn kho thuộc chi nhánh của bạn.');return true}
   const out=!!key
   setCommand(()=>({...base,type:'clock',op:out?'out':'in',...(out?{ref:key}:{})}))
   show(out?'Chấm công ra':'Chấm công vào','<p>'+esc(state.myStaff.name)+' · '+(out?'Ghi giờ ra':'Ghi giờ vào')+' theo giờ hệ thống.</p>',out?'Chấm ra':'Chấm vào')
   return true
 }
 case 'attAdd':{
   const people=Object.fromEntries((state.staff??[]).filter(s=>s.active&&s.branch===state.branches[w]).map(s=>[s.id,s.name+' ('+s.id+')']))
   if(!Object.keys(people).length){ctx.notify('Chi nhánh này chưa có nhân viên đang làm việc.');return true}
   setCommand(f=>({...base,type:'attendance',op:'add',staff:f.staff,start:toIso(f.day,f.start),end:toIso(f.day,f.end),
     ...(f.credit===''?{}:{credit:Number(f.credit)}),note:f.note}))
   show('Chấm hộ','<div class="editor">'+select('staff','Nhân viên',people)+field('day','Ngày',state.businessDate,'type="date" max="'+state.businessDate+'"')+
     field('start','Giờ vào','07:30','type="time"')+field('end','Giờ ra','17:00','type="time"')+
     select('credit','Số công',{'':'Tự tính theo giờ',...credits},'')+field('note','Ghi chú','','',false)+'</div>','Lưu lượt chấm')
   return true
 }
 case 'attEdit':{
   const r=state.attendance.find(x=>x.id===key)
   setCommand(f=>({...base,type:'attendance',op:'edit',ref:r.id,rev:r.rev,start:toIso(r.day,f.start),end:toIso(r.day,f.end),credit:Number(f.credit),note:f.note}))
   show('Sửa chấm công · '+esc(name(r.staff))+' · '+r.day,'<div class="editor">'+field('start','Giờ vào',hm(r.start),'type="time"')+field('end','Giờ ra',hm(r.end),'type="time"')+
     select('credit','Số công',credits,String(r.credit))+field('note','Lý do sửa',r.note??'')+'</div><p>Sau khi sửa, lượt chấm cần duyệt lại.</p>','Lưu')
   return true
 }
 case 'attRemove':{
   const r=state.attendance.find(x=>x.id===key)
   setCommand(f=>({...base,type:'attendance',op:'remove',ref:r.id,rev:r.rev,note:f.note}))
   show('Xóa lượt chấm công','<p>'+esc(name(r.staff))+' · '+r.day+' · '+hm(r.start)+'–'+hm(r.end)+'</p>'+field('note','Lý do xóa',''),'Xóa lượt')
   return true
 }
 case 'attApprove':{
   const ids=rowsFor(state).filter(r=>!r.approved&&r.end).map(r=>r.id)
   setCommand(()=>({...base,type:'attendance',op:'approve',month,ids}))
   show('Duyệt bảng công','<p>Duyệt '+ids.length+' lượt chấm công tháng '+month.slice(5)+'/'+month.slice(0,4)+'.</p>','Duyệt')
   return true
 }
 case 'payDraft':{
   const period=(state.payPeriods??[]).find(p=>p.month===month)
   setCommand(()=>({...base,type:'payroll',op:'draft',month,rev:period?.rev??0}))
   show(period?'Tính lại bảng lương':'Lập bảng lương','<p>Tính từ công đã duyệt, mức lương hiện tại và doanh thu thuần của nhân viên trong tháng. Thưởng, phạt và khoản đã trả được giữ nguyên.</p>','Tính lương')
   return true
 }
 case 'payFinal':{
   const period=state.payPeriods.find(p=>p.month===month)
   setCommand(()=>({...base,type:'payroll',op:'final',month,rev:period.rev}))
   show('Chốt lương tháng','<p>Sau khi chốt, bảng công và bảng lương tháng '+month.slice(5)+'/'+month.slice(0,4)+' không sửa được. Lương được tính vào chi phí của tháng.</p>','Chốt lương')
   return true
 }
 case 'payAdjust':{
   const p=state.payslips.find(x=>x.month===month&&x.staff===key)
   const period=state.payPeriods.find(x=>x.month===month)
   setCommand(f=>({...base,type:'payroll',op:'adjust',month,staff:key,bonus:Number(f.bonus),penalty:Number(f.penalty),note:f.note,rev:period.rev}))
   show('Điều chỉnh lương · '+esc(name(key)),'<div class="editor">'+numeric('bonus','Thưởng (₫)',p.bonus,0,1000000000)+numeric('penalty','Phạt (₫)',p.penalty,0,1000000000)+field('note','Ghi chú',p.note??'','',false)+'</div>','Lưu')
   return true
 }
 case 'payPay':{
   const p=state.payslips.find(x=>x.month===month&&x.staff===key)
   const left=gross(p)-p.paid
   setCommand(f=>({...base,type:'payroll',op:'pay',month,staff:key,method:f.method,paid:Number(f.paid),before:p.paid}))
   show('Trả lương · '+esc(name(key)),'<p>Còn phải trả '+fmt(left)+'.</p><div class="editor">'+numeric('paid','Số tiền (₫)',left,1,left)+
     select('method','Hình thức',{cash:'Tiền mặt',bank:'Chuyển khoản'})+'</div><p>Phiếu chi được ghi vào Sổ quỹ, không tính thêm vào chi phí vì lương đã tính trong bảng lương.</p>','Ghi phiếu chi')
   return true
 }
 }
 return false
}
