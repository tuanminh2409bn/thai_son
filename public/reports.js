export const vnDate=time=>new Date(+new Date(time)+25200000).toISOString().slice(0,10)
const labels={stockOpening:'Tồn đầu kỳ',cod:'Đối soát COD',stockDecision:'Duyệt phiếu kho',quickReturn:'Trả nhanh',exchange:'Đổi hàng',supplierReturn:'Trả hàng nhập',reserve:'Đặt cọc',cancelTicket:'Hủy đặt hàng',allocate:'Thanh toán công nợ',cancelTransfer:'Hủy chuyển kho',sell:'Bán hàng',return:'Trả hàng',purchase:'Nhập hàng',count:'Kiểm kê',transfer:'Xuất chuyển',receive:'Nhận chuyển',opening:'Đầu kỳ',cash:'Thu chi',collect:'Thu nợ',pay:'Trả nợ',import:'Nhập dữ liệu',payroll:'Trả lương'}
const sum=(a,b)=>{
 const result=a+b
 if(!Number.isSafeInteger(result))throw Error('Số tổng vượt giới hạn. Vui lòng chọn kỳ ngắn hơn.')
 return result
}
export function reportData(state,warehouse,from='',to=''){
 const ids=Object.keys(state.base)
 if(warehouse&&!ids.includes(warehouse))throw Error('Kho không thuộc phạm vi báo cáo.')
 if(from&&to&&from>to)throw Error('Ngày bắt đầu phải trước hoặc bằng ngày kết thúc.')
 const scope=warehouse?[warehouse]:ids
 const here=r=>scope.includes(r.warehouse)
 const name=w=>state.warehouses[w]||w
 const orders=new Map(state.orders.filter(here).map(o=>[o.id,o]))
 const sku=new Map(state.products.map(p=>[p.sku,p]))
 const byItem=new Map(),byClient=new Map(),byDay=new Map()
 const ledger=[],flows=[],profit=[],adjustments=[],aging=[]
 const daily=new Map()
 // Profit and loss per branch. Values are kept signed as they affect profit.
 const branchOf=w=>state.branches?.[w]??0
 const branchIds=[...new Set(scope.map(branchOf))].sort((a,b)=>a-b)
 const types=new Map((state.cashTypes??[]).map(t=>[t.id,t]))
 const pnl=new Map(branchIds.map(b=>[b,{sales:0,returns:0,cogs:0,waste:0,internal:0,counted:0,payroll:0,otherIn:0,otherOut:0,opex:new Map()}]))
 let missingCost=0,missingCount=0
 const known=n=>Number.isSafeInteger(n)
 function tally(e,day,sales){
   if(!e.amount&&!sales)return
   const key=JSON.stringify([day,e.warehouse,e.actor])
   const row=daily.get(key)??[day,e.warehouse,name(e.warehouse),e.actor,0,0,0,0,0,0,0,0,0]
   const amount=e.amount??0,cash=e.cash??amount,bank=e.bank??0,card=e.card??0
   if(sum(sum(cash,bank),card)!==amount)throw Error('Lệch phương thức thanh toán trên phiếu '+e.id)
   const values=[e.type==='sell'?1:0,sales,Math.max(0,amount),Math.max(0,-amount),cash,bank,card,amount,
     ['reserve','cancelTicket'].includes(e.type)?amount:0]
   values.forEach((n,i)=>row[4+i]=sum(row[4+i],n))
   daily.set(key,row)
 }
 let cash=0,revenue=0,debtor=0,creditor=0
 for(const e of state.events.filter(here)){
   const day=vnDate(e.time)
   if((from&&day<from)||(to&&day>to)||!(e.type in labels))continue
   const info=[day,e.id,name(e.warehouse),labels[e.type],e.ref||'',e.actor]
   const bucket=pnl.get(branchOf(e.warehouse))
   if(e.type==='stockDecision'&&e.decision==='approve'){
     for(const l of e.items){
       adjustments.push([...info,({inventory:'Kiểm kho',waste:'Xuất hủy',internal:'Xuất nội bộ'})[e.kind],l.sku,l.lot,l.before,l.delta,l.baseUnit,l.delta<0?-l.cost:l.cost,e.recipient,e.reason])
       if(!known(l.cost)){missingCost++;continue}
       const value=l.delta<0?-l.cost:l.cost
       const key=e.kind==='inventory'?'counted':e.kind==='waste'?'waste':'internal'
       bucket[key]=sum(bucket[key],key==='counted'?value:-value)
     }
   }
   if(e.type==='count'&&e.qty!==e.before){
     if(known(e.value))bucket.counted=sum(bucket.counted,e.value)
     else missingCount++
   }
   if(e.type==='cash'&&e.amount){
     const t=types.get(e.category),kind=t?.pnl??(e.amount<0?'operating':'other')
     if(kind==='operating'){
       const key=t?.id??''
       bucket.opex.set(key,sum(bucket.opex.get(key)??0,-e.amount))
     }else if(kind==='other'){
       if(e.amount>0)bucket.otherIn=sum(bucket.otherIn,e.amount)
       else bucket.otherOut=sum(bucket.otherOut,-e.amount)
     }
   }
   if(e.amount){
     cash=sum(cash,e.amount)
     flows.push([...info,[e.type==='cash'?types.get(e.category)?.name??'Chưa phân loại':'',e.reason].filter(Boolean).join(' · '),e.amount,e.cash??e.amount,e.bank??0,e.card??0])
   }
   const sale=e.type==='sell',returned=e.type==='return'||e.type==='exchange'
   const order=orders.get(sale?e.id:e.ref)
   let net=0
   if(e.type==='quickReturn'){
     net=-e.credit
     const unknown=byClient.get(null)||['','Trả không có đơn gốc',0,0]
     unknown[3]=sum(unknown[3],-e.credit)
     byClient.set(null,unknown)
     revenue=sum(revenue,-e.credit)
     byDay.set(day,sum(byDay.get(day)||0,-e.credit))
     const p=sku.get(e.sku)
     const row=byItem.get(e.sku)||[p.sku,p.name,p.kg?'kg':p.unit,0,0]
     row[3]-=e.baseAmount;row[4]-=e.credit;byItem.set(e.sku,row)
     bucket.returns=sum(bucket.returns,e.credit)
     if(known(e.cost)){
       bucket.cogs=sum(bucket.cogs,-e.cost)
       profit.push([day,e.id,-e.credit,-e.cost,e.cost-e.credit])
     }else{
       missingCost++
       profit.push([day,e.id,-e.credit,'Thiếu giá vốn','Chưa xác định'])
     }
   }
   if(sale||returned){
     if(!order)throw Error('Không tìm thấy đơn gốc để đối chiếu.')
     const value=sale?order.total:-(e.credit??order.total)
     net=value
     revenue=sum(revenue,value)
     byDay.set(day,sum(byDay.get(day)||0,value))
     const partner=byClient.get(order.customer)||[order.customer,order.name,0,0]
     if(sale)partner[2]++
     partner[3]=sum(partner[3],value)
     byClient.set(order.customer,partner)
     const items=returned&&e.items?e.items:order.lines
     const known=items.every(l=>Number.isSafeInteger(l.cost))
     const cost=known?items.reduce((s,l)=>sum(s,l.cost),0)*(sale?1:-1):null
     profit.push([day,e.id,value,cost??'Thiếu giá vốn',known?value-cost:'Chưa xác định'])
     if(sale)bucket.sales=sum(bucket.sales,value)
     else bucket.returns=sum(bucket.returns,-value)
     if(known)bucket.cogs=sum(bucket.cogs,cost)
     else missingCost++
     for(const item of items){
       const p=sku.get(item.sku)
       const row=byItem.get(item.sku)||[p.sku,p.name,p.kg?'kg':p.unit,0,0]
       row[3]=sum(row[3],item.amount*(sale?1:-1))
       row[4]=sum(row[4],(item.value??item.subtotal)*(sale?1:-1))
       byItem.set(item.sku,row)
     }
   }
   tally(e,day,net)
   const items=e.type==='stockDecision'?(e.items??[]).map(l=>({...l,qty:l.delta,unit:l.baseUnit})):e.items??(returned?order.lines:e.sku?[e]:[])
   for(const l of items)ledger.push([...info,l.sku,l.qty,l.unit,e.to?name(e.to):e.reason||''])
 }
 const debts=[]
 for(const d of [...state.orders,...state.purchases].filter(here)){
   if(!d.due)continue
   if(d.customer)debtor=sum(debtor,d.due)
   else creditor=sum(creditor,d.due)
   if(d.customer){
     const day=state.businessDate??vnDate(Date.now())
     const late=d.dueDate?Math.max(0,(Date.parse(day)-Date.parse(d.dueDate))/86400000):null
     aging.push([name(d.warehouse),d.customer,d.name,d.id,d.issued?vnDate(d.issued):'',d.dueDate??'',d.due,late??'Chưa có kỳ hạn'])
   }
   debts.push([name(d.warehouse),d.id,d.customer?'Phải thu':'Phải trả',d.customer||d.supplier,d.name,d.due])
 }
 const stock=state.products.map(p=>{
   const amounts=scope.map(w=>state.base[w][p.sku])
   return [p.sku,p.name,p.kg?'kg':p.unit,...amounts,amounts.reduce(sum,0)]
 })
 // Payroll is accrued once per finalized month; salary payments stay outside.
 const month=d=>d?d.slice(0,7):''
 // Never allocate branch payroll to individual warehouses or fractions of a month.
 function accrue(pm,pb,amount){
   if(!pnl.has(pb)||ids.some(w=>branchOf(w)===pb&&!scope.includes(w)))return
   const [year,m]=pm.split('-').map(Number)
   const last=new Date(Date.UTC(year,m,0)).toISOString().slice(0,10)
   if((from&&from>pm+'-01')||(to&&to<last))return
   const bucket=pnl.get(pb)
   bucket.payroll=sum(bucket.payroll,amount)
 }
 // Fold summaries from closed periods (holding archived rows only, never rows still active).
 for(const period of state.periods??[]){
   const s=period.summary
   if(!s)continue
   for(const d of s.daily??[]){
     if(!scope.includes(d.warehouse)||(from&&d.day<from)||(to&&d.day>to))continue
     const net=sum(d.sales,-d.returns)
     revenue=sum(revenue,net)
     cash=sum(cash,d.cash)
     if(d.sales||d.returns)byDay.set(d.day,sum(byDay.get(d.day)||0,net))
     const bucket=pnl.get(branchOf(d.warehouse))
     if(bucket){
       bucket.sales=sum(bucket.sales,d.sales)
       bucket.returns=sum(bucket.returns,d.returns)
       if(known(d.cogs))bucket.cogs=sum(bucket.cogs,d.cogs)
       if(known(d.waste))bucket.waste=sum(bucket.waste,d.waste)
       if(known(d.internal))bucket.internal=sum(bucket.internal,d.internal)
       if(known(d.counted))bucket.counted=sum(bucket.counted,d.counted)
       bucket.otherIn=sum(bucket.otherIn,d.otherIn)
       bucket.otherOut=sum(bucket.otherOut,d.otherOut)
       for(const [k,v] of Object.entries(d.opex??{}))bucket.opex.set(k,sum(bucket.opex.get(k)??0,v))
     }
     missingCost+=d.missingCost??0
     missingCount+=d.missingCount??0
   }
   for(const [pm,pb,amount] of s.payroll??[])accrue(pm,pb,amount)
   for(const [pm,pw,code,amount,value] of s.items??[]){
     if(!scope.includes(pw)||(from&&pm<month(from))||(to&&pm>month(to)))continue
     const p=sku.get(code)
     const row=byItem.get(code)||[code,p?.name??code,p?(p.kg?'kg':p.unit):'',0,0]
     row[3]=sum(row[3],amount);row[4]=sum(row[4],value)
     byItem.set(code,row)
   }
   for(const [pm,pw,partner,cname,count,value] of s.clients??[]){
     if(!scope.includes(pw)||(from&&pm<month(from))||(to&&pm>month(to)))continue
     const key=partner===''?null:partner
     const row=byClient.get(key)||[partner,cname||(key===null?'Trả không có đơn gốc':partner),0,0]
     row[2]=sum(row[2],count);row[3]=sum(row[3],value)
     byClient.set(key,row)
   }
 }
 for(const p of state.payrollCost??[])accrue(p.month,p.branch,p.amount)
 const profitLoss=profitRows(pnl,branchIds,state,{missingCost,missingCount})
 const goods=[...byItem.values()].sort((a,b)=>b[4]-a[4])
 const clients=[...byClient.values()].sort((a,b)=>b[3]-a[3])
 const header=['Ngày','Phiếu','Kho','Nghiệp vụ','Tham chiếu','Người ghi']
 const sheets={
   'Tổng quan':[['Chỉ tiêu','Giá trị'],['Kho',warehouse?name(warehouse):'Tất cả kho được cấp'],['Từ ngày',from||'Đầu sổ'],['Đến ngày',to||'Hiện tại'],['Doanh thu thuần',revenue],['Thu trừ chi',cash],['Phải thu hiện tại',debtor],['Phải trả hiện tại',creditor]],
   'Lãi lỗ':profitLoss,
   'Doanh thu':[['Ngày','Doanh thu thuần'],...[...byDay].sort(([a],[b])=>a.localeCompare(b))],
   'Cuối ngày':[['Ngày','Mã kho','Kho','Nhân viên','Đơn bán','Doanh thu thuần','Thu','Chi','Tiền mặt','Chuyển khoản','Thẻ','Thu trừ chi','Trong đó nhận / hoàn cọc'],...[...daily.values()].sort((a,b)=>b[0].localeCompare(a[0])||a[1].localeCompare(b[1])||String(a[3]).localeCompare(String(b[3])))],
   'Bán chạy':[['Mã','Hàng hóa','ĐVT','Lượng bán ròng','Doanh thu thuần'],...goods],
   'Theo khách':[['Mã','Khách hàng','Số đơn bán','Doanh thu thuần'],...clients],
   'Tồn hiện tại':[['Mã','Hàng hóa','ĐVT',...scope.map(w=>w+' · '+name(w)),'Tổng'],...stock],
   'Nợ hiện tại':[['Kho','Phiếu','Loại','Mã','Đối tác','Còn nợ'],...debts],
   'Tuổi nợ đại lý':[['Kho','Mã khách','Đại lý','Phiếu','Ngày ghi','Hạn trả','Còn nợ','Ngày trễ'],...aging],
   'Điều chỉnh kho':[[...header,'Loại','Mã hàng','Lô','Tồn trước','Thay đổi','ĐVT','Giá trị thay đổi','Người nhận','Lý do'],...adjustments],
   'Phiếu kho':[[...header,'Mã hàng','Số lượng','ĐVT','Đích hoặc lý do'],...ledger],
   'Giao hàng và COD':[['Kho','Hóa đơn','Khách hàng','Tuyến','Tài xế','Lần giao','Khối lượng kg','Tải trọng kg','Mã chuyến','Xe','Tải đang chở theo chuyến (kg)','Chờ xử lý hàng hoàn','Cước tham khảo','COD dự kiến','Thực nhận','Còn đối soát','Thiếu đã chuyển nợ','Dư nợ hiện tại','Trạng thái'],
     ...(state.delivery??[]).filter(here).map(d=>[name(d.warehouse),d.id,d.name,d.route??'',d.driver??'',d.attempt,d.weight??d.minimum,d.capacity??'',d.run??'',d.vehicle??'',d.loaded??'',d.hold?.reason??'',d.fee??0,d.cod,d.settled,d.stage===2&&!d.closed?d.cod-d.settled:0,d.closed?d.cod-d.settled:0,d.due,['Chờ giao','Đang giao','Đã giao','Giao thất bại','Đang chuyển hoàn','Đã kiểm nhận','Đã hoàn hàng'][d.stage]])],
   'Dòng tiền':[[...header,'Nội dung','Số tiền','Tiền mặt','Chuyển khoản','Thẻ'],...flows],
   'Lãi gộp':[['Ngày','Phiếu','Doanh thu thuần','Giá vốn','Lãi gộp'],...profit,...(profit.length?[['','Tổng',profit.reduce((n,r)=>sum(n,r[2]),0),...(profit.every(r=>typeof r[3]==='number')?[profit.reduce((n,r)=>sum(n,r[3]),0),profit.reduce((n,r)=>sum(n,r[4]),0)]:['Thiếu giá vốn','Chưa xác định'])]]:[])],
   'Đang chuyển':[['Phiếu','Từ','Đến','Mã','Chưa nhận','ĐVT'],...(state.transfers??[]).filter(t=>!t.received&&!t.cancelled&&(here(t)||scope.includes(t.to))).map(t=>[t.id,name(t.warehouse),name(t.to),t.sku,t.qty-t.accepted,t.unit])],
   'Ca bán hàng':[['Kho','Tên đăng nhập','Phiếu mở','Đầu ca','Theo sổ','Kiểm đếm','Chênh lệch','Ghi chú'],...(state.shifts??[]).filter(here).map(r=>[name(r.warehouse),r.actor,r.id,r.initial,r.expected,r.actual??'Đang mở',r.closed?r.actual-r.expected:'',r.note??''])]
 }
 return {sheets,revenue,cash,debtor,creditor,stock,goods,clients,profitLoss}
}
// Rows of the profit and loss sheet. Branch columns appear when more than one branch is in scope.
function profitRows(pnl,branchIds,state,{missingCost,missingCount}){
 const buckets=branchIds.map(b=>pnl.get(b))
 const many=branchIds.length>1
 const line=(label,pick)=>{
   const values=buckets.map(pick)
   return [label,values.reduce(sum,0),...(many?values:[])]
 }
 const order=(state.cashTypes??[]).map(t=>t.id)
 const names=new Map((state.cashTypes??[]).map(t=>[t.id,t.name]))
 const keys=[...new Set(buckets.flatMap(b=>[...b.opex.keys()]))].sort((a,b)=>(order.indexOf(a)+1||999)-(order.indexOf(b)+1||999))
 const net=b=>sum(b.sales,-b.returns)
 const gross=b=>sum(net(b),-b.cogs)
 const stockLoss=b=>sum(sum(-b.waste,-b.internal),b.counted)
 const opex=b=>sum([...b.opex.values()].reduce(sum,0),b.payroll)
 const profit=b=>sum(sum(sum(gross(b),stockLoss(b)),-opex(b)),sum(b.otherIn,-b.otherOut))
 const rows=[
   ['Chỉ tiêu','Tổng',...(many?branchIds.map(id=>state.branchNames?.[id]??('Chi nhánh '+id)):[])],
   line('Doanh thu bán hàng',b=>b.sales),
   line('Hàng bán bị trả lại',b=>-b.returns),
   line('Doanh thu thuần',net),
   line('Giá vốn hàng bán',b=>-b.cogs),
   line('Lợi nhuận gộp',gross),
   line('Xuất hủy',b=>-b.waste),
   line('Xuất dùng nội bộ',b=>-b.internal),
   line('Chênh lệch kiểm kho',b=>b.counted),
   ...keys.map(k=>line('Chi phí: '+(names.get(k)??'Chưa phân loại'),b=>-(b.opex.get(k)??0))),
   line('Lương và hoa hồng',b=>-b.payroll),
   line('Tổng chi phí vận hành',b=>-opex(b)),
   line('Thu nhập khác',b=>b.otherIn),
   line('Chi phí khác',b=>-b.otherOut),
   line('Lợi nhuận thuần',profit)
 ]
 if(missingCost)rows.push(['Phiếu thiếu giá vốn (chưa tính)',missingCost])
 if(missingCount)rows.push(['Phiếu kiểm kê chưa có giá trị (chưa tính)',missingCount])
 return rows
}
export function asCSV(sheets){
 const encode=x=>typeof x==='string'&&/^\s*[=+@-]/.test(x)?"'"+x:String(x)
 return Object.entries(sheets).flatMap(([title,rows])=>[[title],...rows,[]])
   .map(row=>row.map(x=>'"'+encode(x).replaceAll('"','""')+'"').join(',')).join('\r\n')
}
