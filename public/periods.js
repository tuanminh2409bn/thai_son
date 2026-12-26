// Closed periods page: Director closes finished months into read-only archives;
// Director and Finance inspect, reprint slips, and export closed months.
import {esc,displayQty} from './forms.js'
import {stamp as date,actions} from './list-data.js'

let archive=null,archEpoch='',archTab='orders',chosenMonth=''
function prevMonth(month){
 const [y,m]=month.split('-').map(Number)
 return m===1?(y-1)+'-12':y+'-'+String(m-1).padStart(2,'0')
}
function nextMonth(month){
 const [y,m]=month.split('-').map(Number)
 return m===12?(y+1)+'-01':y+'-'+String(m+1).padStart(2,'0')
}
const labelMonth=m=>m.slice(5)+'/'+m.slice(0,4)

export function resetArchive(){archive=null;archEpoch=''}
export function currentArchive(){return archive}

export function periodsPage({state,can,button,table,fmt}){
 if(archive&&archEpoch!==state.epoch)resetArchive()
 const current=state.businessDate.slice(0,7)
 const prev=prevMonth(current)
 const list=state.periods??[]
 const latest=list[0]?.month??null
 const next=latest?nextMonth(latest):null
 if(!chosenMonth||chosenMonth>=current)chosenMonth=prev
 const wh=id=>esc((archive?.meta?.warehouses?.[id])??state.warehouses?.[id]??id)
 const skuName=id=>esc(state.products.find(p=>p.sku===id)?.name??id)
 let closeCard=''
 if(can('closePeriod')){
   const canClose=latest?next<current:true
   const target=latest?next:chosenMonth
   closeCard='<section class="sheet"><div class="toolbar"><h2>Chốt kỳ sổ theo tháng</h2></div>'+
     '<p>Chuyển chứng từ đã thanh toán đủ của kỳ cũ sang kho lưu trữ chỉ đọc để giữ sổ nhẹ và nhanh. Hóa đơn còn nợ, phiếu đang mở và lô còn tồn luôn giữ trên sổ chính.</p>'+
     (canClose
       ?'<div class="tools">'+(latest?'<strong>Tháng tiếp theo: '+labelMonth(target)+'</strong>'
         :'<label>Chốt tới hết tháng<input type="month" id="closeMonth" value="'+target+'" max="'+prev+'"></label>')+
         button('closePeriod','Chốt tháng '+labelMonth(target),'primary',target)+'</div>'
       :'<p>Đã chốt hết các tháng đã qua (tới tháng '+labelMonth(latest)+').</p>')+
     '</section>'
 }
 const userName=login=>esc(state.users?.find(u=>u.login===login)?.name??login)
 const listCard='<section class="sheet"><div class="toolbar"><h2>Danh sách kỳ đã chốt</h2></div>'+
   table(['Tháng','Ngày chốt','Người chốt','Hóa đơn','Phiếu nhập','Tổng chứng từ',''],
     list.map(p=>[labelMonth(p.month),date(p.closedAt),userName(p.closedBy),displayQty(p.counts?.orders??0),
       displayQty(p.counts?.purchases??0),displayQty(p.counts?.events??0),
       button('openArchive','Xem lưu trữ',archive?.month===p.month?'primary':'light',p.month)]),true)+'</section>'
 let viewer=''
 if(archive){
   const a=archive
   const tabs=[['orders','Hóa đơn ('+a.orders.length+')'],['purchases','Phiếu nhập ('+a.purchases.length+')'],
     ['cash','Sổ quỹ ('+a.events.filter(e=>e.amount).length+')'],['transfers','Chuyển kho ('+a.transfers.length+')'],
     ['other','Khác']]
   const tabBar='<div class="tools tabs">'+tabs.map(([k,n])=>button('archTab',n,k===archTab?'primary':'light',k)).join('')+'</div>'
   let body=''
   if(archTab==='orders'){
     body=table(['Mã đơn','Thời gian','Kho','Khách hàng','Tổng đơn','Đã thu'],
       a.orders.map(o=>[button('archOrder',esc(o.id),'link',o.id),date(o.issued),wh(o.warehouse),esc(o.name),fmt(o.net),fmt(o.paidNet)]),true)
   }else if(archTab==='purchases'){
     body=table(['Phiếu','Thời gian','Kho','Nhà cung cấp','Giá trị','Đã chi'],
       a.purchases.map(p=>[button('archPurchase',esc(p.id),'link',p.id),date(p.issued),wh(p.warehouse),esc(p.name),fmt(p.net),fmt(p.paidNet)]),true)
   }else if(archTab==='cash'){
     const rows=a.events.filter(e=>e.amount)
     body=table(['Phiếu','Thời gian','Kho','Nghiệp vụ','Người ghi','Nội dung','Số tiền'],
       rows.map(e=>{
         const cat=e.type==='cash'?(a.meta?.cashTypes?.find(t=>t.id===e.category)?.name??''):''
         return [button('archCash',esc(e.id),'link',e.id),date(e.time),wh(e.warehouse),esc(actions[e.type]??e.type),
           esc(e.actor),esc([cat,e.reason].filter(Boolean).join(' · ')),fmt(e.amount)]
       }),true)
   }else if(archTab==='transfers'){
     body=table(['Phiếu','Từ kho','Đến kho','Hàng hóa','Số lượng','Trạng thái'],
       a.transfers.map(t=>[button('archTransfer',esc(t.id),'link',t.id),wh(t.warehouse),wh(t.to),skuName(t.sku),
         displayQty(t.qty)+' '+esc(t.unit),t.received?'Đã nhận':'Đã hủy phần còn lại']),true)
   }else{
     const staffName=id=>esc(a.meta?.staffNames?.[id]??id)
     body='<h3>Đặt hàng và báo giá ('+a.tickets.length+')</h3>'+
       table(['Phiếu','Kho','Khách hàng','Loại','Tổng','Trạng thái'],
         a.tickets.map(t=>[esc(t.id),wh(t.warehouse),esc(t.name),t.kind==='reserve'?'Đặt hàng':'Báo giá',fmt(t.total),t.cancelled?'Đã hủy':'Đã bán · '+esc(t.closed??'')]),true)+
       '<h3>Ca bán hàng ('+a.shifts.length+')</h3>'+
       table(['Phiếu','Kho','Nhân viên','Đầu ca','Theo sổ','Kiểm đếm'],
         a.shifts.map(s=>[esc(s.id),wh(s.warehouse),esc(s.actor),fmt(s.initial),fmt(s.expected??0),fmt(s.actual??0)]),true)+
       (a.payslips.length?'<h3>Bảng lương ('+a.payslips.length+')</h3>'+
         table(['Tháng','Nhân viên','Lương','Phụ cấp','Hoa hồng','Thực lĩnh','Đã trả'],
           a.payslips.map(p=>[labelMonth(p.month),staffName(p.staff),fmt(p.base),fmt(p.allowance),fmt(p.commission),
             fmt(p.base+p.allowance+p.commission+p.bonus-p.penalty),fmt(p.paid)]),true):'')
   }
   viewer='<section class="sheet"><div class="toolbar"><h2>Lưu trữ kỳ tháng '+labelMonth(a.month)+' (chỉ đọc)</h2><div class="tools">'+
     button('archExport','Xuất Excel','light')+button('archClose','Đóng','light')+'</div></div>'+tabBar+body+'</section>'
 }
 return closeCard+listCard+viewer
}

export function archiveSource(state){
 if(!archive)return state
 return {
   ...state,
   warehouses:{...state.warehouses,...(archive.meta?.warehouses??{})},
   branches:{...state.branches,...(archive.meta?.branches??{})},
   cashTypes:archive.meta?.cashTypes??state.cashTypes,
   events:archive.events,orders:archive.orders,purchases:archive.purchases,transfers:archive.transfers,tickets:archive.tickets
 }
}

export function periodsAction(ctx,id,key){
 const {state,w,post,show,setCommand,render,notify,preview,printTransfer,printCash,excel,download}=ctx
 switch(id){
 case 'closeMonth':chosenMonth=key;render();return true
 case 'closePeriod':{
   const m=key||chosenMonth
   setCommand(()=>({type:'closePeriod',warehouse:w,month:m}))
   show('Chốt kỳ sổ tháng '+labelMonth(m),
     '<p>Toàn bộ chứng từ đã thanh toán đủ tới hết tháng <b>'+labelMonth(m)+'</b> sẽ được chuyển sang kho lưu trữ chỉ đọc.</p>'+
     '<p>Hóa đơn còn nợ, phiếu đang mở và lô còn tồn được giữ nguyên trên sổ chính. Sau khi chốt không thể mở lại hay sửa chứng từ thuộc kỳ này.</p>','Xác nhận chốt kỳ')
   return true
 }
 case 'openArchive':{
   void post('/archive',{month:key}).then(data=>{
     archive=data;archEpoch=state.epoch;archTab='orders';render()
   },err=>notify(err.message||'Không tải được kho lưu trữ.'))
   return true
 }
 case 'archTab':archTab=key;render();return true
 case 'archClose':resetArchive();render();return true
 case 'archOrder':{
   const o=archive?.orders.find(x=>x.id===key)
   if(o)preview(o,'Phiếu bán '+o.id+' (Lưu trữ)',archiveSource(state))
   return true
 }
 case 'archPurchase':{
   const p=archive?.purchases.find(x=>x.id===key)
   if(p)preview(p,'Phiếu nhập '+p.id+' (Lưu trữ)',archiveSource(state))
   return true
 }
 case 'archTransfer':if(archive)printTransfer(key,archiveSource(state));return true
 case 'archCash':if(archive)printCash(key,archiveSource(state));return true
 case 'archExport':{
   if(!archive)return true
   const a=archive,wh=id=>a.meta?.warehouses?.[id]??state.warehouses?.[id]??id
   const sheets={
     'Hóa đơn':[['Mã đơn','Thời gian','Kho','Khách hàng','Tổng ban đầu','Đã trả hàng','Sau trả hàng','Đã thu'],
       ...a.orders.map(o=>[o.id,date(o.issued),wh(o.warehouse),o.name,o.total,o.credited,o.net,o.paidNet])],
     'Phiếu nhập':[['Phiếu','Thời gian','Kho','Nhà cung cấp','Giá trị','Chi phí nhập','Đã chi'],
       ...a.purchases.map(p=>[p.id,date(p.issued),wh(p.warehouse),p.name,p.net,p.fee??0,p.paidNet])],
     'Sổ quỹ':[['Phiếu','Thời gian','Kho','Nghiệp vụ','Người ghi','Nội dung','Số tiền'],
       ...a.events.filter(e=>e.amount).map(e=>[e.id,date(e.time),wh(e.warehouse),actions[e.type]??e.type,e.actor,e.reason??'',e.amount])],
     'Chuyển kho':[['Phiếu','Từ kho','Đến kho','Mã hàng','Số lượng','ĐVT','Trạng thái'],
       ...a.transfers.map(t=>[t.id,wh(t.warehouse),wh(t.to),t.sku,t.qty,t.unit,t.received?'Đã nhận':'Đã hủy phần còn lại'])]
   }
   download(excel(sheets),'Luu-tru-thang-'+a.month+'.xlsx')
   return true
 }
 }
 return false
}
