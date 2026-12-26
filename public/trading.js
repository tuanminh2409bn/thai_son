import {esc,field,numeric,select,displayQty} from './forms.js'
import {vnDate} from './reports.js'
import {linePrice,returnPlan} from './sales.js'
import {names} from './list-data.js'
export {names}
export function ledger(state,w,kind,partner){
 const docs=(kind==='customer'?state.orders:state.purchases).filter(o=>o.warehouse===w&&o.partner===partner)
 const map=new Map(docs.map(o=>[o.id,o]))
 let balance=0
 const rows=[]
 for(const e of [...state.events].reverse()){
   if(e.warehouse!==w)continue
   const d=map.get(e.id),source=map.get(e.ref)
   let change=0,detail=''
   if(d){change=d.total-Math.abs(e.amount??0)-(e.deposit??0);detail=d.opening?'Số dư đầu kỳ':kind==='customer'?'Mua hàng':'Nhập hàng'}
   else if(e.type==='allocate'&&e.kind===kind&&e.partner===partner){
     change=-Math.abs(e.amount)
     detail=e.splits.map(s=>s.ref+' · '+s.paid.toLocaleString('vi-VN')).join(', ')
   }else if(source&&['cod','collect','pay','return','exchange','supplierReturn'].includes(e.type)){
     change=e.type==='cod'||e.type==='collect'||e.type==='pay'?-Math.abs(e.amount):Math.abs(e.amount)-(e.credit??source.total)
     detail=e.ref
   }else continue
   balance+=change
   rows.push([vnDate(e.time),e.id,detail,change,balance])
 }
 return {docs,rows,balance}
}
export function tradeForm(id,ref,{state,w,product,buyer,fmt,row,stockItem,wh,lines,total,customer,cartRows,button,table}){
 const base={type:id,warehouse:w}
 const result=(body,command,submit='Xác nhận')=>({body,command,submit})
 const here=o=>o.warehouse===w
 const active=Object.fromEntries(state.products.filter(p=>p.active).map(p=>[p.sku,p.sku+' · '+p.name]))
 const shift=state.shifts.find(s=>here(s)&&s.actor===state.user.login&&!s.closed)
 const today=vnDate(Date.now())
 const reason=field('reason','Lý do')
 const date=(key,label)=>field(key,label,today,'type="date"')
 switch(id){
 case 'openShift':
   return result(numeric('initial','Tiền mặt đầu ca (₫)',0),f=>({...base,initial:+f.initial}),'Mở ca')
 case 'closeShift':
   return result(row('Đầu ca',fmt(shift.initial))+row('Tiền mặt theo sổ',fmt(shift.expected),'due')+numeric('actual','Thực đếm (₫)','')+field('reason','Lý do nếu lệch','','',false),f=>({...base,ref:shift.id,actual:+f.actual,expected:shift.expected,reason:f.reason}),'Chốt và bàn giao')
 case 'reserve':case 'quote':
   return result(row('Khách',esc(buyer(customer).name))+row('Tổng',fmt(total()),'due')+
    (id==='reserve'?numeric('deposit','Tiền mặt đặt cọc (₫)',0,0,total()):'')+'<p>Chưa giữ hoặc trừ tồn. Khi chuyển sang đơn bán sẽ đối chiếu lại giá và hàng.</p>',
    f=>({...base,customer,customerRev:buyer(customer).rev,policyRev:state.policy.rev,tier:buyer(customer).tier,lines:cartRows(),total:total(),deposit:+f.deposit||0}),names[id])
 case 'cancelTicket':{
   const t=state.tickets.find(t=>t.id===ref)
   return result(row('Phiếu',ref)+row('Hoàn cọc bằng tiền mặt',fmt(t.deposit))+reason,f=>({...base,ref,refund:t.deposit,reason:f.reason}),'Hủy phiếu')
 }
 case 'cancelTransfer':{
   const t=state.transfers.find(t=>t.id===ref)
   return result(row('Trả về kho xuất',displayQty(t.qty-t.accepted)+' '+esc(t.unit))+reason,f=>({...base,ref,before:t.accepted,reason:f.reason}),'Hủy phần chưa nhận')
 }
 case 'deliver':{
   const d=state.delivery.find(r=>r.id===ref)
   return result(row('Đơn giao',ref)+row('Địa chỉ',esc(d.address)),()=>({...base,ref,before:d.stage}),d.stage?'Xác nhận giao xong':'Bắt đầu giao')
 }
 case 'quickReturn':
   return result('<p>Không có đơn gốc. Chỉ hoàn tiền mặt, không thay đổi nợ hay điểm. Cần đối chiếu lại giá vốn.</p>'+stockItem()+numeric('qty','Số lượng',1,1)+numeric('refund','Tiền hoàn (₫)','',1)+reason,f=>({...base,sku:f.sku,qty:+f.qty,unit:f.unit,refund:+f.refund,reason:f.reason}))
 case 'special':{
   const list=(state.branchList??[]).filter(b=>b.active)
   const branches=list.length?Object.fromEntries(list.map(b=>[String(b.id),b.name])):{'1':'Chi nhánh 1','2':'Chi nhánh 2'}
   return result(select('sku','Hàng hóa',active)+select('branch','Chi nhánh',branches,String(state.branches[w]??list[0]?.id??1))+date('start','Từ ngày')+date('end','Đến ngày')+numeric('price','Đơn giá (₫)','',1,100000000)+'<p>Giá riêng của đại lý ưu tiên trước, sau đó đến giá chi nhánh rồi ưu đãi hạng. Không cộng dồn.</p>',f=>({...base,sku:f.sku,branch:+f.branch,start:f.start,end:f.end,price:+f.price}))
 }
 case 'cancelSpecial':
   return result(row('Bảng giá',ref),()=>({...base,ref}),'Dừng áp dụng')
 case 'voucher':
   return result(field('code','Mã voucher')+numeric('value','Giá trị (₫)','',1)+date('expiry','Dùng đến hết ngày')+'<p>Dùng một lần cho một mặt hàng giá lẻ.</p>',f=>({...base,code:f.code.toUpperCase(),value:+f.value,expiry:f.expiry}))
 case 'enablePoints':
   return result('<p>Tích 1 điểm cho mỗi 100.000 ₫ trên từng đơn mới sau tất toán, 1 điểm đổi 1.000 ₫. Trả hàng trừ điểm đã tích. Không hoàn điểm đã dùng. Khi tắt, vẫn có thể dùng số dư.</p>',()=>({...base,enabled:!state.pointsEnabled}),state.pointsEnabled?'Tắt tích điểm':'Bật tích điểm')
 case 'allocate':{
   const [kind,partner]=ref.split(':')
   const {docs,rows,balance}=ledger(state,w,kind,partner)
   const name=(kind==='customer'?state.customers:state.suppliers).find(p=>p.id===partner).name
   const locked=new Set(state.delivery.filter(d=>d.stage!==2||!d.closed&&d.cod>d.settled).map(d=>d.id))
   const open=docs.filter(r=>r.due&&!locked.has(r.id)).reverse()
   const eligible=open.reduce((n,d)=>n+d.due,0)
   return result(row('Đối tác',esc(name))+row(kind==='customer'?'Phải thu':'Phải trả',fmt(balance),'due')+
    table(['Ngày','Phiếu','Nội dung','Biến động','Dư nợ'],rows.map(r=>r.map(v=>typeof v==='number'?fmt(v):esc(v))))+
    (balance!==eligible?'<p>Đơn đang giao hoặc chờ đối soát cần xử lý trong Giao hàng trước.</p>':'')+
    (eligible?'<p>Chọn phiếu cần xử lý. Phân bổ theo thứ tự cũ trước trong danh sách đã chọn.</p>'+open.map(d=>'<label class="check"><input name="docs" type="checkbox" value="'+d.id+'" checked>'+d.id+' · '+fmt(d.due)+'</label>').join('')+numeric('paid','Số tiền mặt (₫)','',1,eligible):'')+
    button('print','In sổ đối tác','light'),(f,data)=>({...base,version:state.version,partner,kind,paid:+f.paid,refs:data.getAll('docs')}),eligible?(kind==='customer'?'Thu tiền':'Chi tiền'):'')
 }
 case 'exchange':{
   const doc=state.orders.find(o=>o.id===ref),c=buyer(doc.customer)
   const choices=Object.fromEntries(doc.lines.filter(l=>l.qty>l.returnedQty).map(l=>[l.sku,l.name+' · còn '+displayQty(l.qty-l.returnedQty)+' '+l.unit]))
   return result(row('Đơn gốc',ref)+select('old','Hàng nhận lại',choices)+numeric('backQty','Số lượng trả',1,1)+select('replacement','Hàng đổi theo đơn vị chính',active)+numeric('qty','Số lượng mới',1,1)+'<div id="difference"></div>',f=>{
     const p=product(f.replacement),qty=+f.qty,l=linePrice(p,c,qty)
     const items=[{sku:f.old,qty:+f.backQty}],plan=returnPlan(doc,items)
     return {...base,back:{ref,items,due:doc.due,before:doc.credited,refund:plan.refund},replacement:{customer:c.id,customerRev:c.rev,policyRev:state.policy.rev,lines:[{sku:p.sku,unit:p.unit,price:l.price,qty,rev:p.rev}],total:l.subtotal,paid:l.subtotal}}
   },'Đổi hàng và tất toán đơn mới')
 }
 }
}
