import {esc,field,numeric,options,roles,readInteger,setInteger,displayQty,kindNames} from './forms.js'
import {stamp,actions,stages,outstanding} from './list-data.js'

const labels={dispatch:'Phân công giao',done:'Xác nhận đã giao',fail:'Báo giao thất bại',retry:'Giao lại',back:'Chuyển hoàn',hold:'Ghi thiếu hoặc hỏng',inspect:'Kiểm nhận hàng hoàn',approved:'Đã nhập lại kho',approve:'Duyệt nhập và hoàn tiền',cod:'Đối soát COD'}
const badge=d=>'<span class="tag '+([3,4].includes(d.stage)?'debt':d.stage===2?'delivered':'')+'">'+stages[d.stage]+'</span>'
export function shipmentTable(records,rows,{can,button,table,fmt}){
 const headers=can('inspectBack')?['Hóa đơn','Hàng hoàn','Trạng thái']:['Hóa đơn','Khách hàng','Địa chỉ','Tuyến','Tài xế','Kg','COD','Đã thu hộ','Mã chuyến','Xe','Tải chuyến (kg)','Chênh lệch','Trạng thái']
 const html=table([...headers,'Xử lý'],records.map(({values:v},i)=>{
   const d=rows[i]
   const cells=v.map(value=>typeof value==='number'?displayQty(value):esc(value))
   if(d.cod==null)cells[1]=d.lines.map(l=>esc(l.sku)+' × '+displayQty(l.qty)+' '+esc(l.unit)).join(', ')
   cells[0]=button('shipment',d.id,'link',d.id)
   cells[cells.length-1]=badge(d)+(d.hold?'<small class="warn">Chờ xử lý hàng hoàn</small>':'')
   if(d.cod!=null){
     if(d.recipient&&d.recipient!==d.name)cells[1]+='<small>'+esc(d.recipient)+'</small>'
     if(d.vehicle)cells[8]+='<small>'+esc(d.vehicle)+'</small>'
     if(d.run)cells[10]=displayQty(d.loaded)+' / '+displayQty(d.capacity)
     cells[6]=fmt(d.cod)
     cells[7]=fmt(d.settled)+(outstanding(d)?'<small class="warn">Còn '+fmt(outstanding(d))+'</small>':d.closed&&d.cod>d.settled?'<small>Đã chuyển nợ</small>':'')
   }
   cells.push(button('shipment',outstanding(d)&&can('cod')?'Đối soát':'Chi tiết','light',d.id))
   return cells
 }),true)
 return {headers,html}
}
export function shipmentForm(d,op,{deliveries=[],can,show,row,button,fmt,table}){
 const base={warehouse:d.warehouse,ref:d.id,before:d.stage,rev:d.rev}
 const go=k=>button('shipStep',labels[k],['fail','back'].includes(k)?'light':'primary',d.id+':'+k)
 const back=button('shipment','Quay lại','link',d.id)
 const header='<div class="shipHead"><strong>'+esc(d.name??d.id)+'</strong>'+badge(d)+'</div>'+(d.address?'<p>'+esc(d.address)+'</p>':'')
 const detail=items=>items.map(l=>esc(l.sku)+' · Nhận '+displayQty(l.qty)+' '+esc(l.unit)+', hỏng '+displayQty(l.damaged??0)).join('<br>')
 const hold=d.hold?'<p class="warn"><b>Chờ xử lý · '+esc(d.hold.reason)+'</b><br>'+detail(d.hold.items)+'</p>':''
 const goods=table(['Mã','Hàng hóa','Số lượng'],d.lines.map(l=>[esc(l.sku),esc(l.name),displayQty(l.qty)+' '+esc(l.unit)]))
 const title=(labels[op]??'Giao hàng')+' · '+d.id
 if(!op){
   const actions=[]
   if(can('deliver'))actions.push(...([['dispatch'],['done','fail'],[],['retry','back']][d.stage]??[]))
   if(outstanding(d)&&can('cod'))actions.push('cod')
   if(d.stage===4&&can('inspectBack'))actions.push('hold','inspect')
   if(d.stage===5&&can('return'))actions.push('approve')
   const logs=(d.history??[]).map(e=>'<li><b>'+esc(labels[e.op])+'</b> · '+esc(e.actor)+' · '+stamp(e.time)+
     (e.trip?'<small>'+esc(e.trip.route+' · '+e.trip.driver)+'</small>':'')+(e.checked?'<small>'+detail(e.checked)+'</small>':'')+(e.amount!=null?' · '+fmt(e.amount):'')+(e.reason?'<small>'+esc(e.reason)+'</small>':'')+'</li>').join('')
   show(title,header+goods+hold+(d.run?row(esc(d.run+' · Xe '+d.vehicle),displayQty(d.loaded)+' / '+displayQty(d.capacity)+' kg'):'')+(d.driver?row('Người nhận',esc(d.recipient+' · '+d.phone))+row('Tuyến · tài xế',esc(d.route+' · '+d.driver))+row('Khối lượng / tải trọng',displayQty(d.weight)+' / '+displayQty(d.capacity)+' kg')+row('Cước tham khảo',fmt(d.fee??0))+row('Đã thu hộ / COD',fmt(d.settled)+' / '+fmt(d.cod)):'')+
     (d.due!=null?row('Dư nợ hóa đơn',fmt(d.due),'due'):'')+
     (logs?'<ol class="shipLog">'+logs+'</ol>':'')+'<div class="tools">'+actions.map(go).join('')+'</div>')
   return null
 }
 const submit=(body,fn)=>{show(title,header+body+back,labels[op]);return fn}
 if(op==='dispatch'||op==='retry'){
   const fields=field('recipient','Người nhận',d.recipient??d.name)+field('phone','Điện thoại',d.phone??'','type="tel"')+
     field('run','Mã chuyến',d.run??'','list="runOptions" autocomplete="off" placeholder="Bỏ trống nếu giao riêng"',false)+
     field('vehicle','Biển số xe',d.vehicle??'','',false)+
     field('route','Tuyến giao',d.route??'')+field('driver','Tài xế',d.driver??'')+
     numeric('weight','Khối lượng (kg)',d.weight??(d.minimum||''),Math.max(1,d.minimum),1000000)+numeric('capacity','Tải trọng xe (kg)',d.capacity??'',1,1000000)+
     numeric('cod','Thu hộ COD (₫)',d.driver?d.cod:d.due,0,d.due)+numeric('fee','Cước tham khảo (₫)',d.fee??0)
   const runs=new Map(deliveries.filter(t=>t.run).map(t=>[t.run,t]))
   const choices='<datalist id="runOptions">'+[...runs.values()].map(t=>'<option value="'+esc(t.run)+'">'+esc(t.vehicle+' · '+t.route)+' · Còn '+displayQty(t.capacity-t.loaded)+' kg</option>').join('')+'</datalist>'
   const command=submit(goods+choices+'<div class="editor">'+fields+'</div><p id="loadHint" role="status"></p><p>Ghi tổng khối lượng kể cả hàng chưa quy đổi ra kg. Cước chỉ để đối chiếu.</p>',
     f=>{
       if(!!f.run.trim()!==!!f.vehicle.trim())throw Error('Điền cả mã chuyến và biển số, hoặc để trống cả hai.')
       return {...base,type:'deliver',op,run:f.run,vehicle:f.vehicle,driver:f.driver,route:f.route,recipient:f.recipient,phone:f.phone,weight:+f.weight,capacity:+f.capacity,cod:+f.cod,fee:+f.fee}
     })
   const hint=document.querySelector('#loadHint'),form=hint.closest('form').elements
   function refresh(){
     const run=form.run.value.trim().toUpperCase(),t=runs.get(run)
     for(const k of ['driver','route','capacity','vehicle']){
       if(t||form[k].readOnly){
         const value=(t??d)[k]??''
         if(k==='capacity')setInteger(form[k],value)
         else form[k].value=value
       }
       form[k].readOnly=!!t
     }
     const kg=(t?.loaded??0)-(t&&d.run===run?d.weight:0)+readInteger(form.weight)
     const left=readInteger(form.capacity)-kg
     hint.className=left<0&&form.capacity.value?'warn':''
     hint.textContent=!run?'Bỏ trống mã chuyến và biển số để giao riêng.':!form.capacity.value?'Nhập tải trọng xe cho chuyến mới.':!Number.isFinite(left)?'Kiểm tra lại tải trọng và khối lượng.':'Tổng tải sau khi ghép '+displayQty(kg)+' kg · '+(left<0?'Vượt '+displayQty(-left):'Còn '+displayQty(left))+' kg'
   }
   if(d.run)form.run.readOnly=true
   form.run.oninput=form.capacity.oninput=form.weight.oninput=refresh
   refresh()
   return command
 }
 if(op==='cod'){
   const left=outstanding(d)
   const command=submit(row('Còn phải thu hộ',fmt(left),'due')+numeric('paid','Thực nhận đợt này (₫)',left,0,left)+
     numeric('bank','Trong đó chuyển khoản (₫)',0,0,left)+field('reason','Lý do nếu nhận thiếu','','',false)+
     '<label class="check"><input type="checkbox" name="close">Kết thúc thu hộ, chuyển phần thiếu sang thu nợ</label><div id="codRemaining" aria-live="polite"></div><p>Phần chưa thu vẫn nằm trong dư nợ của hóa đơn.</p>',
     f=>({type:'cod',ref:d.id,warehouse:d.warehouse,before:left,paid:+f.paid,bank:+f.bank,reason:f.reason,close:!!f.close}))
   const output=document.querySelector('#codRemaining')
   const form=output.closest('form')
   const {paid,bank,close}=form.elements
   const update=()=>{
     const valid=paid.validity.valid&&bank.validity.valid&&readInteger(bank)<=readInteger(paid)
     output.innerHTML=valid?row(close.checked?'Chuyển sang nợ':'Còn thu hộ sau đối soát',fmt(left-readInteger(paid)),'due'):'<p class="warn">Chuyển khoản không được vượt số thực nhận. Kiểm tra lại hai số tiền.</p>'
   }
   form.addEventListener('input',update)
   update()
   return command
 }
 if(op==='hold')return submit(hold+'<p>Ghi tổng thực nhận đến hiện tại, kể cả hàng hỏng. Phiếu vẫn chờ xử lý, chưa nhập kho.</p>'+d.lines.map((l,i)=>
   '<b>'+esc(l.sku+' · '+l.name)+' · Cần '+displayQty(l.qty)+' '+esc(l.unit)+'</b><div class="editor">'+numeric('count'+i,'Thực nhận','',0,l.qty)+numeric('bad'+i,'Trong đó hỏng',0,0,l.qty)+'</div>').join('')+field('reason','Lý do thiếu hoặc hỏng'),
   f=>({...base,type:'inspectBack',op,reason:f.reason,items:d.lines.map((l,i)=>({sku:l.sku,qty:+f['count'+i],damaged:+f['bad'+i]}))}))
 if(op==='inspect')return submit(hold+d.lines.map((l,i)=>numeric('count'+i,l.sku+' · '+esc(l.name)+' ('+esc(l.unit)+') · Cần '+displayQty(l.qty),'',0,l.qty)).join('')+
   field('reason','Ghi chú kiểm nhận')+'<p>Chỉ xác nhận khi đã nhận đủ hàng tốt. Chưa cập nhật tồn.</p>',f=>({...base,type:'inspectBack',reason:f.reason,items:d.lines.map((l,i)=>({sku:l.sku,qty:+f['count'+i]}))}))
 if(op==='approve')return submit(goods+row('Phiếu kiểm nhận',d.handover)+row('Cấn trừ nợ',fmt(d.due))+row('Hoàn tiền mặt',fmt(d.refund),'due')+'<p>Nhập lại toàn bộ hàng vào kho gốc và ghi hoàn tiền một lần.</p>',
   ()=>({type:'return',ref:d.id,warehouse:d.warehouse,handover:d.handover,refund:d.refund,due:d.due,before:0}))
 return submit(op==='done'?'<p>Xác nhận khách đã nhận hàng. Tiền COD sẽ được đối soát riêng.</p>':field('reason','Lý do'),f=>({...base,type:'deliver',op,reason:f.reason}))
}

const names={...actions,branch:'Quản lý chi nhánh',users:'Cấp tài khoản',viewCost:'Xem giá vốn',report:'Xem báo cáo',exportFile:'Xuất tệp',sell:'Bán hàng',catalog:'Sửa danh mục',deliver:'Điều phối giao hàng',stockDecision:'Duyệt phiếu kho',count:'Kiểm kê trực tiếp',overrideCredit:'Duyệt vượt hạn mức'}
const labelsFor=keys=>keys.map(k=>names[k]??k).join(', ')

// Both previews use the server's current options and dependencies.
function permissions(keys,requires,off){
 const unavailable=k=>off.has(k)||(requires[k]??[]).some(unavailable)
 return {
   granted:keys.filter(k=>!unavailable(k)),
   dependent:keys.filter(k=>!off.has(k)&&unavailable(k))
 }
}

export function accountAccess(state,user){
 const assigned=Object.hasOwn(roles,user.role)&&Object.hasOwn(state.roleOptions,user.role)
 const active=Object.keys(state.warehouses)
 const requested=user.role==='admin'?active:user.scope
 const scope=requested.filter(id=>active.includes(id))
 const inactive=requested.filter(id=>!active.includes(id))
 const keys=assigned&&user.active&&scope.length?state.roleOptions[user.role]:[]
 return {assigned,scope,inactive,...permissions(keys,state.requires,new Set(user.disabled))}
}

export function accessFilter(state){
 const keys=new Set(Object.keys(roles).flatMap(role=>state.roleOptions[role]??[]))
 const sorted=[...keys].map(key=>[key,names[key]??key]).sort((a,b)=>a[1].localeCompare(b[1],'vi'))
 return '<select id="accessFilter" aria-label="Lọc theo quyền đang có"><option value="">Tất cả quyền thao tác</option>'+
   options(Object.fromEntries(sorted))+'</select>'
}

export function accountRow(state,user,editButton){
 const {assigned,scope,inactive,granted,dependent}=accountAccess(state,user)
 const status=!assigned?'Chờ gán lại':!user.active?'Tạm ngừng':!scope.length?'Chưa có kho':'Hoạt động'
 const role=assigned?roles[user.role]:'Chờ gán vai trò'
 const location=user.role==='admin'?'Mọi kho đang hoạt động':scope.map(id=>id+' · '+state.warehouses[id]).join(', ')
 const info='<div class="accountScope">'+esc(role)+(location?'<small>'+esc(location)+'</small>':'')+
   (inactive.length?'<small class="warn">Kho đã ngừng · '+esc(inactive.join(', '))+'</small>':'')+'</div>'
 const review=!assigned||!user.active||!scope.length?'Không thể đăng nhập':
   '<details class="accessReview" data-access="'+esc(granted.join(' '))+'"><summary aria-label="Xem quyền của '+esc(user.login)+'">'+
   (granted.length?displayQty(granted.length)+' thao tác':'Chưa cấp thao tác')+'</summary>'+
   (granted.length?'<p>'+esc(labelsFor(granted))+'</p>':'')+
   (user.disabled.length?'<small>Đã khóa · '+esc(labelsFor(user.disabled))+'</small>':'')+
   (dependent.length?'<small>Khóa theo quyền liên quan · '+esc(labelsFor(dependent))+'</small>':'')+'</details>'
 return [esc(user.login),esc(user.name),info,review,status,editButton]
}

export function rightsPanel(form,state,user){
 const role=form.elements.role
 const panel=document.createElement('fieldset')
 panel.className='rightsPanel'
 form.querySelector('.editor').after(panel)
 const inactive=(user.scope??[]).filter(id=>!Object.hasOwn(state.warehouses,id))
 if(inactive.length){
   const warning=document.createElement('small')
   warning.className='warn'
   warning.textContent='Lưu sẽ bỏ các kho đã ngừng khỏi tài khoản · '+inactive.join(', ')
   form.querySelector('.scopePanel').append(warning)
 }
 const drafts=new Map()
 const render=()=>{
   const selected=role.value
   const keys=state.roleOptions[selected]
   const disabled=drafts.get(selected)??user.disabled??[]
   const scope=form.querySelector('.scopePanel')
   scope.disabled=selected==='admin'
   for(const label of scope.querySelectorAll('label'))label.hidden=scope.disabled
   scope.querySelector('small').textContent=scope.disabled?'Giám đốc có toàn quyền trên tất cả kho.':
     selected==='finance'?'Kế toán kiêm điều phối giao hàng tại các kho đã chọn.':
     !selected?'Chọn vai trò mới trước khi lưu.':'Quyền chỉ áp dụng tại các kho đã chọn.'
   panel.hidden=!selected||selected==='admin'
   panel.innerHTML=panel.hidden?'':'<legend>Giới hạn quyền cá nhân</legend><small>Đánh dấu thao tác cần khóa tại mọi kho đã cấp. Thay đổi sẽ đăng xuất nhân viên.</small><div class="rightsGrid">'+keys.map(k=>
     '<label class="check"><input type="checkbox" name="restricted" value="'+k+'" '+(disabled.includes(k)?'checked':'')+'>'+esc(names[k]??k)+'</label>').join('')+'</div><p role="status"></p>'
   if(panel.hidden)return
   const summary=panel.querySelector('p')
   const refresh=()=>{
     const off=new Set(new FormData(form).getAll('restricted'))
     const {granted,dependent}=permissions(keys,state.requires,off)
     drafts.set(selected,[...off])
     summary.textContent='Còn dùng được · '+(labelsFor(granted)||'Không có thao tác')+
       (dependent.length?' · Quyền phụ thuộc cũng bị khóa · '+labelsFor(dependent):'')
   }
   panel.querySelector('.rightsGrid').before(summary)
   panel.onchange=refresh;refresh()
 }
 role.onchange=render;render()
}

const importKinds={HANG:'Hàng hóa',SP:'Hàng hóa',KH:'Khách hàng',NCC:'Nhà cung cấp',TON:'Tồn đầu kỳ',NO:'Nợ đầu kỳ',NO_KH:'Phải thu đầu kỳ',NO_NCC:'Phải trả đầu kỳ',GIA:'Giá riêng'}
const money=n=>typeof n==='number'&&Number.isFinite(n)?displayQty(n)+' ₫':''
const parseAudit=raw=>{
 if(raw&&typeof raw==='object')return raw
 try{const v=JSON.parse(raw||'{}');return v&&typeof v==='object'?v:{}}catch{return {}}
}
const named=(name,code)=>name&&name!==code?`${name} (${code})`:(name||code||'—')
const roleText=role=>roles[role]??(role||'')

export function formatAudit(state,r){
 const d=parseAudit(r.details)
 const userBy=login=>state.users?.find(u=>u.login===login)
 const whName=id=>state.locations?.find(x=>x.id===id)?.name??state.warehouses?.[id]??id
 const actor=userBy(r.actor)?.name||r.actor||'—'
 const status=d.active===false?'Tạm ngừng':'Hoạt động'
 const parts=[]
 let action=actions[r.kind]??kindNames[r.kind]??r.kind
 let target=r.target||'—'
 if(r.kind==='setup'){
   action='Khởi tạo hệ thống'
   target=named(userBy(r.target)?.name,r.target)
   parts.push('Tạo tài khoản Giám đốc đầu tiên')
 }else if(r.kind==='password'){
   action='Đổi mật khẩu'
   target=named(userBy(r.target)?.name,r.target)
   parts.push('Đã cập nhật mật khẩu đăng nhập')
 }else if(r.kind==='createUser'||r.kind==='updateUser'){
   action=r.kind==='createUser'?'Tạo tài khoản':'Cập nhật tài khoản'
   target=named(userBy(r.target)?.name,r.target)
   if(d.role)parts.push(roleText(d.role))
   if(d.role==='admin')parts.push('Tất cả kho')
   else if(Array.isArray(d.scope)&&d.scope.length)parts.push('Kho: '+d.scope.map(whName).join(', '))
   if(typeof d.active==='boolean')parts.push(status)
   if(Array.isArray(d.disabled)&&d.disabled.length)parts.push('Giới hạn quyền: '+labelsFor(d.disabled))
   if(r.kind==='updateUser'&&d.passwordReset)parts.push('Đặt lại mật khẩu')
 }else if(r.kind==='product'){
   action=d.rev===1?'Thêm hàng hóa':'Cập nhật hàng hóa'
   target=named(state.products?.find(p=>p.sku===r.target)?.name,r.target)
   if(d.price)parts.push('Giá bán: '+money(d.price.before)+' → '+money(d.price.after))
   if(typeof d.active==='boolean')parts.push(status)
 }else if(r.kind==='customer'){
   action=d.rev===1?'Thêm khách hàng':'Cập nhật khách hàng'
   target=named(state.customers?.find(c=>c.id===r.target)?.name,r.target)
   if(d.discount)parts.push('Chiết khấu: '+d.discount.before+'% → '+d.discount.after+'%')
   if(Array.isArray(d.prices)&&d.prices.length){
     parts.push('Giá riêng: '+d.prices.map(p=>`${p.sku} (${p.before==null?'mới':money(p.before)} → ${p.after==null?'xóa':money(p.after)})`).join(', '))
   }
   if(typeof d.active==='boolean')parts.push(status)
 }else if(r.kind==='supplier'){
   action=d.rev===1?'Thêm nhà cung cấp':'Cập nhật nhà cung cấp'
   target=named(state.suppliers?.find(s=>s.id===r.target)?.name,r.target)
   if(typeof d.active==='boolean')parts.push(status)
 }else if(r.kind==='branch'){
   action=d.rev===1?'Thêm chi nhánh':'Cập nhật chi nhánh'
   const bn=d.name??state.branchNames?.[r.target]??state.branchList?.find(b=>String(b.id)===String(r.target))?.name
   target=bn||('Chi nhánh '+r.target)
   if(typeof d.active==='boolean')parts.push(status)
 }else if(r.kind==='warehouse'){
   action=d.rev===1?'Thêm kho':'Cập nhật kho'
   target=named(whName(r.target),r.target)
   if(typeof d.active==='boolean')parts.push(status)
 }else if(r.kind==='cashType'){
   action=d.rev===1?'Thêm nhóm thu chi':'Cập nhật nhóm thu chi'
   target=named(d.name,r.target)
   if(d.direction)parts.push(d.direction==='in'?'Phiếu thu':'Phiếu chi')
   if(d.pnl)parts.push(({operating:'Chi phí vận hành',other:'Thu nhập hoặc chi phí khác',none:'Không tính lãi lỗ',payroll:'Lương theo bảng lương'})[d.pnl])
   if(typeof d.active==='boolean')parts.push(status)
 }else if(r.kind==='staff'){
   action=d.rev===1?'Thêm nhân viên':'Cập nhật nhân viên'
   target=named(d.name,r.target)
   if(d.pay)parts.push(({month:'Lương theo tháng',day:'Lương theo ngày',hour:'Lương theo giờ'})[d.pay])
   if(d.login)parts.push('Tài khoản '+(userBy(d.login)?.name??d.login))
   if(typeof d.active==='boolean')parts.push(d.active?'Đang làm':'Đã nghỉ')
 }else if(r.kind==='setting'){
   const [group,a,b]=String(r.target).split(':')
   const docs={sale:'Hóa đơn bán hàng',quote:'Báo giá',reserve:'Phiếu đặt hàng',purchase:'Phiếu nhập hàng',return:'Phiếu trả hàng',transfer:'Phiếu chuyển kho',cash:'Phiếu thu chi'}
   action=group==='shop'?'Cập nhật thông tin cửa hàng':group==='bank'?'Cập nhật tài khoản nhận tiền':'Cập nhật mẫu in'
   target=group==='shop'?'Thông tin trên phiếu':group==='bank'?(a==='0'?'Toàn công ty':(state.branchNames?.[a]??'Chi nhánh '+a)):(docs[a]??a)+' · '+b
   if(d.reset)parts.push('Về mặc định')
   if(group==='bank'&&typeof d.active==='boolean')parts.push(d.active?'Đang dùng':'Tạm tắt')
 }else if(r.kind==='closePeriod'){
   action='Chốt kỳ sổ'
   const m=String(r.target)
   target=/^\d{4}-\d\d$/.test(m)?'Tháng '+m.slice(5)+'/'+m.slice(0,4):m
   if(d.counts){
     parts.push('Lưu trữ '+displayQty(d.counts.events??0)+' chứng từ')
     if(d.counts.orders)parts.push(displayQty(d.counts.orders)+' hóa đơn')
     if(d.counts.purchases)parts.push(displayQty(d.counts.purchases)+' phiếu nhập')
   }
 }else if(r.kind==='exportFile'){
   action='Xuất tệp'
   if(d.format)parts.push('Định dạng '+String(d.format).toUpperCase())
   if(Array.isArray(d.scope)&&d.scope.length)parts.push('Kho: '+d.scope.map(whName).join(', '))
 }else if(r.kind==='policy'){
   action='Cập nhật chính sách'
   target='Hạng và chiết khấu'
   if(typeof d.active==='boolean')parts.push(d.active?'Đang áp dụng':'Tạm tắt')
   if(d.months)parts.push('Xét '+d.months+' tháng')
   if(Array.isArray(d.tiers))parts.push(d.tiers.length+' hạng')
   if(d.limits)parts.push('Giảm tối đa: Kinh doanh '+(d.limits.cashier??0)+'%, Giám đốc '+(d.limits.admin??0)+'%')
 }else if(r.kind==='manual'){
   action='Giảm giá thủ công'
   if(d.sku)parts.push(d.sku)
   if(d.manual!=null)parts.push('Giảm '+d.manual+'%'+(d.original!=null?' (giá niêm yết '+money(d.original)+')':''))
   if(d.reason)parts.push('Lý do: '+d.reason)
 }else if(r.kind==='overrideCredit'){
   action='Duyệt bán chịu'
   const customer=d.customer?state.customers?.find(c=>c.id===d.customer)?.name:null
   if(customer)target=`${customer} · ${r.target}`
   parts.push(d.overdue?'Đang có nợ quá hạn':'Vượt hạn mức công nợ')
   if(d.before!=null&&d.limit!=null)parts.push('Nợ hiện tại '+money(d.before)+' / Hạn mức '+money(d.limit))
   if(d.remaining!=null)parts.push('Phát sinh '+money(d.remaining))
   if(d.reason)parts.push('Lý do: '+d.reason)
 }else if(r.kind==='import'){
   action='Nhập dữ liệu Excel'
   if(d.warehouse)target=`${whName(d.warehouse)} · ${r.target}`
   if(d.counts&&typeof d.counts==='object'){
     for(const [k,v] of Object.entries(d.counts))parts.push((importKinds[k]??k)+': '+displayQty(v))
   }
 }
 return {time:stamp(r.time),actor,action,target,detail:parts.join(' · ')||'—'}
}

export function auditRow(state,r){
 const item=formatAudit(state,r)
 return [item.time,esc(item.actor),esc(item.action),esc(item.target),'<div class="auditNote">'+esc(item.detail)+'</div>']
}
