import {field,numeric,options,select,esc,readInteger,setInteger,displayQty as qty} from './forms.js'
import {factors} from './sales.js'
import {vnDate} from './reports.js'
import {directory} from './office.js'
import {listRows,kinds} from './list-data.js'
export {kinds}
const stamp=d=>d?d.split('-').reverse().join('/'):'—'
const shortDate=t=>stamp(vnDate(t))
export function exposure(state,w,customer){
 const rule=state.creditRules.find(r=>r.warehouse===w&&r.customer===customer)
 const docs=state.orders.filter(o=>o.warehouse===w&&o.customer===customer&&o.due)
 const balance=docs.reduce((s,o)=>s+o.due,0)
 const late=docs.reduce((s,o)=>s+(o.dueDate&&o.dueDate<state.businessDate?o.due:0),0)
 const exceeds=n=>n>0&&(late>0||!!rule?.active&&balance+n>rule.limit)
 return {rule,docs,balance,late,exceeds}
}

export function workbench({state,w,pageSource,main,table,button,fmt,row,can,filters,show,output,confirmChange}){
 const here=e=>e.warehouse===w
 const events=state.events.filter(here)
 const decisions=new Map(events.filter(e=>e.type==='stockDecision').map(e=>[e.ref,e]))
 const active=state.products.filter(p=>p.active)
 const products=new Map(state.products.map(p=>[p.sku,p]))
 const name=id=>state.customers.find(c=>c.id===id)?.name??id
 const list=(key,title,headers,rows,tools,placeholder,records)=>directory(main,{remote:pageSource(key),title,actions:tools,placeholder,filters,
   html:table([...headers,'Thao tác'],rows,true),records,exportRows:can('exportFile')?output(title,headers):null})
 function inventory(){
   const drafts=events.filter(e=>e.type==='stockDraft'||e.type==='count')
   const records=listRows(state,w,'counts')
   const rows=records.map(({values,key},i)=>[...values.map(esc),button('inspectStock',drafts[i].type!=='count'&&!decisions.has(key)&&can('stockDecision')?'Xem và duyệt':'Chi tiết','link',key)])
   list('counts','Phiếu kho',['Phiếu','Ngày lập','Loại phiếu','Người lập','Số mã','Lý do','Trạng thái','Người xử lý'],rows,
     can('stockDraft')?button('stockDraft','+ Lập phiếu','primary'):'','Theo phiếu, mã hàng, lý do',records)
 }
 function newDraft(){
   if(!active.length)throw Error('Chưa có hàng đang kinh doanh.')
   const version=state.version
   show('Lập phiếu kho',row('Kho',esc(state.warehouses[w]))+
     '<div class="editor">'+select('kind','Loại phiếu',kinds,'inventory')+field('reason','Lý do')+'</div>'+
     '<div id="recipient"></div><div id="stockLines"></div>'+button('stockLine','+ Thêm mã','light')+
     '<p>Lưu nháp chưa làm đổi tồn. Giám đốc kiểm tra và duyệt từng phiếu.</p>','Lưu nháp')
   const form=document.querySelector('#dialog form')
   const lines=form.querySelector('#stockLines')
   const kind=()=>form.elements.kind.value
   const refresh=(el,change)=>{
     const get=k=>el.querySelector('[name='+k+']')
     const p=products.get(get('sku').value),units=factors(p)
     const base=state.base[w][p.sku],count=kind()==='inventory'
     if(change){
       get('unit').innerHTML=options(Object.fromEntries(Object.keys(units).map(u=>[u,u])),p.unit)
       get('qty').dataset.min=count?0:1
       setInteger(get('qty'),'')
       const lots=[...new Set(state.batches.filter(b=>here(b)&&b.sku===p.sku).map(b=>b.lot))]
       const lotOptions=lots.length?lots:['']
       get('lot').innerHTML=options(Object.fromEntries(lotOptions.map(s=>[s,s||'Chưa phân lô'])),lotOptions[0])
       get('lot').parentElement.hidden=count
     }
     const unit=get('unit').value
     const amount=readInteger(get('qty'))*units[unit]
     const delta=!get('qty').validity.valid?null:count?amount-base:-amount
     const summary=el.querySelector('output')
     summary.textContent='Tồn '+qty(base/units[unit])+' '+unit+(p.kg&&unit!=='kg'?' · '+qty(base)+' kg':'')+
       (delta===null?'':' · Chênh lệch '+(delta>0?'+':'')+qty(delta)+' '+(p.kg?'kg':p.unit))
     summary.classList.toggle('warn',delta!==null&&delta<0)
   }
   const add=()=>{
     if(lines.children.length>=50)return
     const sku=active.find(p=>![...lines.querySelectorAll('[name=sku]')].some(s=>s.value===p.sku))
     if(!sku)return
     const el=document.createElement('fieldset')
     el.className='stockLine'
     el.innerHTML=select('sku','Hàng hóa',Object.fromEntries(active.map(p=>[p.sku,p.sku+' · '+p.name])),sku.sku)+
       select('unit','Đơn vị',{},'')+numeric('qty',kind()==='inventory'?'Thực đếm':'Xuất','',0,10000000)+
       '<label>Lô<select name="lot"></select></label><output></output>'+button('dropLine','Bỏ dòng','link')
     lines.append(el);refresh(el,true)
     el.oninput=e=>refresh(el,e.target.name==='sku')
     el.querySelector('button').onclick=()=>{if(lines.children.length>1)el.remove()}
   }
   const setup=()=>{
     form.querySelector('#recipient').innerHTML=kind()==='internal'?field('recipient','Người nhận hoặc bộ phận'):''
     lines.replaceChildren();add()
   }
   let previous=kind()
   form.elements.kind.onchange=async()=>{
     const dirty=lines.children.length>1||[...form.querySelectorAll('[name=qty],[name=recipient]')].some(el=>el.value!=='')
     if(dirty&&!await confirmChange('Đổi loại phiếu?','Các dòng đang nhập và thông tin người nhận sẽ bị xóa.','Đổi loại phiếu')){
       form.elements.kind.value=previous
       return
     }
     previous=kind()
     setup()
   }
   form.querySelector('[data-do=stockLine]').onclick=add
   setup()
   return f=>({type:'stockDraft',version,warehouse:w,kind:f.kind,reason:f.reason,recipient:f.recipient,
     lines:[...lines.children].map(el=>{
       const value=k=>el.querySelector('[name='+k+']').value
       return {sku:value('sku'),unit:value('unit'),qty:readInteger(el.querySelector('[name=qty]')),before:state.base[w][value('sku')],lot:f.kind==='inventory'?'':value('lot')}
     })})
 }
 function inspect(ref,reject=false){
   const draft=events.find(e=>e.id===ref),done=decisions.get(ref)
   const rows=draft.entries??[]
   const open=!!draft.entries&&!done&&can('stockDecision')
   const content=row('Kho',esc(state.warehouses[w]))+row('Người lập',esc(draft.actor))+row('Lý do',esc(draft.reason))+
     (draft.recipient?row('Người nhận',esc(draft.recipient)):'')+
     (rows.length?table(['Hàng hóa','Lô','Tồn lúc lập','Đếm / xuất','Chênh lệch','Tồn sau duyệt'],rows.map(l=>[
       esc(l.sku+' · '+products.get(l.sku).name),esc(l.lot||'—'),qty(l.before)+' '+l.baseUnit,qty(l.qty)+' '+l.unit,
       qty(l.delta)+' '+l.baseUnit,qty(l.before+l.delta)+' '+l.baseUnit]),true):row(esc(draft.sku),qty(draft.before)+' → '+qty(draft.qty)+' '+draft.unit))+
     (done?row(done.decision==='approve'?'Đã duyệt':'Từ chối',esc(done.actor)+' · '+shortDate(done.time))+(done.decision==='reject'?row('Lý do từ chối',esc(done.reason)):''):'')
   show((kinds[draft.kind]??'Kiểm kho')+' · '+ref,content+(open?(reject?field('reason','Lý do từ chối'):'<p>Duyệt sẽ cập nhật tồn tất cả dòng trong một lần.</p>'+button('rejectStock','Từ chối phiếu','link',ref)):'')+button('print','In phiếu','light'),
     open?(reject?'Xác nhận từ chối':'Duyệt và cập nhật tồn'):null)
   return f=>({type:'stockDecision',warehouse:w,decision:reject?'reject':'approve',ref,reason:f.reason})
 }
 function debt(){
   const records=listRows(state,w,'age')
   const docs=new Map(state.orders.filter(here).map(d=>[d.id,d]))
   const rows=records.map(({values:v,key})=>{
     const d=docs.get(key)
     return [button('detail',key,'link',key),esc(d.name),v[2],v[3],fmt(d.due),qty(v[5]),v[5]>0?'<b class="warn">'+v[6]+'</b>':v[6],typeof v[7]==='number'?fmt(v[7]):'—',
       (can('allocate')?button('statement','Đối chiếu','link',d.customer):'')+(can('collect')?(state.delivery.some(t=>t.id===key&&(t.stage!==2||!t.closed&&t.cod>t.settled))?button('shipment','Giao hàng','light',key):button('collect','Thu tiền','light',key)):'')]
   })
   list('age','Tuổi nợ đại lý',['Phiếu','Khách hàng','Ngày ghi','Hạn trả','Phải thu','Ngày trễ','Nhóm tuổi nợ','Hạn mức'],rows,
     can('creditRule')?button('creditRule','Đặt hạn mức','primary'):'','Theo mã phiếu hoặc đại lý',records)
 }
 function credit(customer){
   const clients=state.customers.filter(c=>c.id!=='retail'&&c.active)
   if(!clients.length)throw Error('Chưa có hồ sơ đại lý đang hoạt động.')
   show('Hạn mức công nợ',row('Kho',esc(state.warehouses[w]))+select('customer','Đại lý',Object.fromEntries(clients.map(c=>[c.id,c.name])),customer)+
     '<div id="terms"></div><p>Kỳ hạn tính từ ngày ghi phiếu mới. Tạm tắt hạn mức sẽ dừng đặt kỳ hạn cho phiếu mới. Nếu còn nợ quá hạn, bán chịu vẫn cần duyệt từng lần.</p>','Lưu hạn mức')
   const form=document.querySelector('#dialog form')
   let rev
   const fill=()=>{
     const {rule,balance,late}=exposure(state,w,form.elements.customer.value)
     rev=rule?.rev??0
     form.querySelector('#terms').innerHTML=row('Phải thu',fmt(balance))+row('Đã quá hạn',fmt(late))+
       select('active','Hạn mức và kỳ hạn mới',{'1':'Áp dụng','0':'Tạm tắt'},rule&&!rule.active?'0':'1')+
       numeric('limit','Hạn mức (₫)',rule?.limit??'')+numeric('days','Kỳ hạn (ngày)',rule?.days??'',0,3650)
   }
   form.elements.customer.onchange=fill;fill()
   return f=>({type:'creditRule',rev,warehouse:w,customer:f.customer,limit:+f.limit,days:+f.days,active:f.active==='1'})
 }
 return {inventory,newDraft,inspect,debt,credit}
}
