import {vnDate} from './reports.js'

// A cashier without sales access may still dispatch or finish a shift.
export const limitedCashier=(role,actions)=>role==='cashier'&&!actions.includes('sell')

export const names={quote:'Lưu báo giá',reserve:'Đặt hàng',cancelTicket:'Hủy phiếu',allocate:'Phân bổ công nợ',special:'Giá chi nhánh',cancelSpecial:'Dừng bảng giá',enablePoints:'Tích điểm',voucher:'Tạo voucher',deliver:'Giao hàng',supplierReturn:'Trả hàng nhập',cancelTransfer:'Hủy chuyển',quickReturn:'Trả nhanh',exchange:'Đổi hàng',openShift:'Mở ca',closeShift:'Kết ca'}
export const actions={...names,cod:'Đối soát COD',inspectBack:'Kiểm nhận hàng hoàn',exportFile:'Yêu cầu xuất tệp',stockDraft:'Lập phiếu kho',stockDecision:'Xử lý phiếu kho',creditRule:'Hạn mức đại lý',overrideCredit:'Duyệt bán chịu',import:'Nhập dữ liệu',policy:'Chính sách',manual:'Giảm giá',purchase:'Nhập hàng',stockOpening:'Tồn đầu kỳ',transfer:'Chuyển kho',receive:'Nhận hàng',count:'Kiểm kê',sell:'Bán hàng',collect:'Thu nợ',pay:'Trả nợ',return:'Trả hàng',opening:'Nợ đầu kỳ',catalog:'Danh mục',warehouse:'Kho',cash:'Thu chi',cashType:'Nhóm thu chi',staff:'Hồ sơ nhân viên',clock:'Chấm công',attendance:'Bảng công',payroll:'Bảng lương',setting:'Mẫu in và chuyển khoản',closePeriod:'Chốt kỳ sổ'}
export const kinds={inventory:'Kiểm kho',internal:'Xuất dùng nội bộ',waste:'Xuất hủy'}
const calendar=d=>d?d.split('-').reverse().join('/'):'—'
const norm=s=>String(s).normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replaceAll('đ','d')
const cmp=new Intl.Collator('vi',{numeric:true,sensitivity:'base'})
export const stages=['Chờ giao','Đang giao','Đã giao','Giao thất bại','Đang chuyển hoàn','Đã kiểm nhận','Đã hoàn hàng']
export const outstanding=d=>!d.closed&&d.stage===2?d.cod-d.settled:0
export function filteredRows(rows,filters){
 const term=norm(filters.query.trim())
 return rows.filter(r=>norm(r.search).includes(term)&&
  (!filters.from||r.date&&r.date>=filters.from)&&(!filters.to||r.date&&r.date<=filters.to)&&
  Object.entries(filters.facets).every(([k,v])=>!v||Object.hasOwn(r.facets,k)&&r.facets[k]===v))
}
export function sortedRows(rows,filters){
 const matched=filteredRows(rows,filters)
 if(filters.sort!=null){
   const val=r=>r.sort?.[filters.sort]??r.values?.[filters.sort]??''
   matched.sort((a,b)=>{
     const x=val(a),y=val(b)
     return filters.dir*(typeof x==='number'&&typeof y==='number'?x-y:cmp.compare(x,y))
   })
 }
 return matched
}
// Match Date.toLocaleString defaults without allocating ICU state per row.
const vietnamTime=new Intl.DateTimeFormat('vi-VN',{
 timeZone:'Asia/Ho_Chi_Minh',year:'numeric',month:'numeric',day:'numeric',
 hour:'numeric',minute:'numeric',second:'numeric'
})
export function stamp(value){
 const date=new Date(value)
 return Number.isNaN(date.getTime())?date.toString():vietnamTime.format(date)
}
export function listRows(state,w,list){
 const here=r=>r.warehouse===w
 const actors=new Map(state.events.filter(here).map(e=>[e.id,e.actor]))
 function entry(key,values,facets,extra='',time=null,sort=values){
   if(time&&actors.has(key))facets['Người tạo']=actors.get(key)
   return {key,values,facets,sort,date:time?vnDate(time):'',search:[key,extra,...values,...Object.values(facets)].join(' ')}
 }
 if(list==='goods'){
   const prices=new Map(state.specials.filter(s=>s.branch===state.branches[w]&&s.start<=state.businessDate&&s.end>=state.businessDate).map(s=>[s.sku,s.price]))
   return state.products.map(p=>{
     const n=state.stock[w][p.sku]
     return entry(p.sku,[p.sku,p.name,p.group,p.unit,prices.get(p.sku)??p.price,...(state.actions.includes('viewCost')?[p.cost]:[]),n],
       {'Nhóm hàng':p.group,'Thương hiệu':p.brand,'Cảnh báo':p.active&&n<=p.low?'Dưới hoặc bằng ngưỡng':'Khác','Tồn kho':n<=0?'Hết hàng':n<=p.low?'Sắp hết':'Còn hàng','Trạng thái':p.active?'Đang kinh doanh':'Tạm ngừng'},p.brand)
   })
 }
 if(list==='delivery'){
   const dates=new Map(state.orders.filter(here).map(o=>[o.id,o.issued]))
   return state.delivery.filter(here).map(d=>{
     const status=stages[d.stage],issue=d.hold?'Thiếu hoặc hỏng':'Không có'
     if(d.cod==null)return entry(d.id,[d.id,d.lines.map(l=>l.sku+' × '+l.qty+' '+l.unit).join(', '),status],{'Trạng thái':status,'Chênh lệch':issue},d.hold?.reason)
     const cod=d.stage===6?'Đã hoàn':outstanding(d)>0?'Chờ đối soát':d.closed&&d.settled<d.cod?'Chuyển nợ':d.cod&&d.settled===d.cod?'Đã thu đủ':d.cod?'Chờ giao':'Không thu hộ'
     return entry(d.id,[d.id,d.name,d.address,d.route??'',d.driver??'',d.weight??d.minimum,d.cod,d.settled,d.run??'',d.vehicle??'',d.loaded??'',issue,status],
       {'Trạng thái':status,'Thu hộ':cod,'Tuyến':d.route,'Tài xế':d.driver,'Mã chuyến':d.run,'Chênh lệch':issue},[d.hold?.reason,d.phone,d.recipient,...d.lines.map(l=>l.sku)].join(' '),dates.get(d.id))
   })
 }
 if(list==='orders')return state.orders.filter(here).map(o=>{
   const status=o.returned?'Đã trả hàng':o.opening?'Đầu kỳ':o.due?'Còn nợ':'Đã thanh toán'
   return entry(o.id,[o.id,stamp(o.issued),o.name,o.net,o.due,status],{'Trạng thái':status,'Phải thu':o.due?'Còn nợ':'Không nợ'},[o.customer,...o.lines.map(l=>l.sku)].join(' '),o.issued,{1:o.issued})
 })
 if(list==='buying')return state.purchases.filter(here).map(o=>entry(o.id,[o.id,o.name,o.net,o.paidNet,o.due],{'Nhà cung cấp':o.name,'Thanh toán':o.due?'Còn nợ':'Đã trả'},o.supplier,o.issued))
 const events=state.events.filter(here)
 const times=new Map(events.map(e=>[e.id,e.time]))
 if(list==='tickets')return state.tickets.filter(here).map(t=>{
   const kind=t.kind==='quote'?'Báo giá':'Đặt hàng',status=t.cancelled?'Đã hủy':t.closed?'Đã bán':'Đang mở'
   return entry(t.id,[t.id,kind,t.name,t.total,t.deposit,status],{'Loại':kind,'Tình trạng':status},[t.closed,t.customer,...t.lines.map(l=>l.sku)].join(' '),times.get(t.id))
 })
 if(list==='shifts')return state.shifts.filter(here).map(s=>entry(s.id,
   [s.id,s.actor,s.initial,s.expected,s.closed?s.actual:'Đang mở',s.note],{'Trạng thái':s.closed?'Đã đóng':'Đang mở'},'',times.get(s.id)))
 if(list==='transit'){
   const products=new Map(state.products.map(p=>[p.sku,p.name]))
   return state.transfers.filter(t=>here(t)||t.to===w).map(t=>{
     const status=t.received?'Đã nhận':t.cancelled?'Đã hủy phần còn lại':'Đang chuyển'
     return entry(t.id,[t.id,products.get(t.sku),state.warehouses[t.warehouse]??t.warehouse,state.warehouses[t.to]??t.to,t.qty,status],
       {'Hướng':here(t)?'Xuất':'Nhận','Trạng thái':status},[t.sku,t.unit,t.accepted,t.qty-t.accepted].join(' '),times.get(t.id))
   })
 }
 if(list==='counts'){
   const decisions=new Map(events.filter(e=>e.type==='stockDecision').map(e=>[e.ref,e]))
   return events.filter(e=>e.type==='stockDraft'||e.type==='count').map(d=>{
     const old=d.type==='count',decision=decisions.get(d.id)
     const status=old||decision?.decision==='approve'?'Đã duyệt':decision?'Đã từ chối':'Chờ duyệt'
     const kind=kinds[d.kind]??kinds.inventory
     const v=[d.id,calendar(vnDate(d.time)),kind,d.actor,d.entries?.length??1,d.reason,status,decision?.actor??(old?d.actor:'—')]
     return entry(d.id,v,{'Loại phiếu':kind,'Trạng thái':status},d.entries?.map(l=>l.sku).join(' ')??d.sku,d.time,{1:d.time})
   })
 }
 if(list==='age'){
   const orders=state.orders.filter(o=>here(o)&&o.due)
   const rules=new Map(state.creditRules.filter(here).map(r=>[r.customer,r]))
   const totals=new Map()
   for(const o of orders)totals.set(o.customer,(totals.get(o.customer)??0)+o.due)
   return orders.map(d=>{
     const due=d.dueDate,rule=rules.get(d.customer)
     const age=due?Math.round((Date.parse(state.businessDate)-Date.parse(due))/86400000):null
     const band=age===null?'Chưa có kỳ hạn':age<0?'Chưa đến hạn':age===0?'Đến hạn hôm nay':age<=30?'Quá hạn 1–30 ngày':age<=60?'Quá hạn 31–60 ngày':age<=90?'Quá hạn 61–90 ngày':'Quá hạn trên 90 ngày'
     const values=[d.id,d.name,calendar(vnDate(d.issued)),calendar(due),d.due,Math.max(age??0,0),band,rule?.active?rule.limit:'—']
     return entry(d.id,values,{'Nhóm tuổi nợ':band,'Khách hàng':d.name,'Hạn mức':rule?.active&&totals.get(d.customer)>rule.limit?'Vượt hạn mức':'Trong hạn mức hoặc chưa đặt'},d.customer,d.issued,{2:d.issued,3:due})
   })
 }
 const types={returns:['return','quickReturn','exchange'],buybacks:['supplierReturn'],receipts:['purchase']}
 const cash=list==='cashbook'
 if(cash||Object.hasOwn(types,list))return events.filter(e=>cash?e.amount:types[list].includes(e.type)).map(e=>{
   const group=e.type==='cash'?state.cashTypes?.find(t=>t.id===e.category)?.name??'Chưa phân loại':''
   const detail=[group,e.ref,e.sku,e.items?.map(l=>l.sku+' × '+l.qty+' '+l.unit).join(', '),e.qty!=null?(e.before!=null?e.before+' → ':'')+e.qty+' '+e.unit:'',e.reason].filter(Boolean).join(' ')
   const kind=actions[e.type]??e.type
   const v=[e.id,stamp(e.time),kind,e.actor,detail,...(cash?[e.amount,e.cash??e.amount,e.bank??0,e.card??0]:[])]
   return entry(e.id,v,{'Nghiệp vụ':kind,...(cash?{'Loại phiếu':e.amount>0?'Thu':'Chi',...(group?{'Nhóm thu chi':group}:{})}:{})},'',e.time,{1:e.time})
 })
 if(!['supplier','people'].includes(list))throw Error('Danh sách không hợp lệ.')
 const supplier=list==='supplier',totals=new Map()
 for(const o of (supplier?state.purchases:state.orders).filter(here)){
   const id=o.partner,t=totals.get(id)??[0,0]
   if(!o.opening)t[0]+=o.net
   t[1]+=o.due;totals.set(id,t)
 }
 return (supplier?state.suppliers:state.customers).map(c=>{
   const [sales,due]=totals.get(c.id)??[0,0],status=c.active?'Hoạt động':'Tạm ngừng'
   const facets={'Khu vực':c.area,[supplier?'Phải trả':'Phải thu']:due?'Còn nợ':'Không nợ','Trạng thái':status}
   if(supplier)return entry(c.id,[c.id,c.name,c.phone,c.area,sales,due,status],facets)
   return entry(c.id,[c.id,c.name,c.phone,c.tier,sales,due],{'Hạng':c.tier,...facets},Object.keys(c.prices).join(' '),null,[c.name,c.phone,c.tier,Object.keys(c.prices).join(' '),sales,due])
 })
}
