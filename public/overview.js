import {stamp} from './list-data.js'
import {esc,options,displayQty} from './forms.js'
import {icon} from './art.js'
import {reportData,vnDate} from './reports.js'

const money=n=>n.toLocaleString('vi-VN')+' ₫'
const compact=n=>new Intl.NumberFormat('vi-VN',{notation:'compact',maximumFractionDigits:1}).format(n)
const offset=(d,n)=>new Date(Date.parse(d)+n*86400000).toISOString().slice(0,10)
const periods={month:'Tháng này',today:'Hôm nay',week:'7 ngày qua',rolling:'30 ngày qua',previous:'Tháng trước'}
const axes={day:'Theo ngày',hour:'Theo giờ',weekday:'Theo thứ'}
const minusMonth=d=>{
 const end=offset(d.slice(0,7)+'-01',-1)
 return end.slice(0,8)+(end.slice(8)<d.slice(8)?end.slice(8):d.slice(8))
}

export function chartSeries(state,w,period,axis,now=Date.now()){
 const today=vnDate(now),first=today.slice(0,8)+'01'
 const to=period==='previous'?offset(first,-1):today
 const from=({today,week:offset(today,-6),rolling:offset(today,-29),month:first,previous:to.slice(0,8)+'01'})[period]
 const data=reportData(state,w,from,to)
 const sales=new Map(state.orders.filter(o=>o.warehouse===w&&!o.opening).map(o=>[o.id,o.total]))
 const days=(Date.parse(to)-Date.parse(from))/86400000+1
 const count=axis==='day'?days:axis==='hour'?24:7
 const values=Array(count).fill(0)
 const labels=values.map((_,i)=>axis==='day'?offset(from,i).slice(8):axis==='hour'?i+'h':i===6?'CN':'T'+(i+2))
 const daily=new Map()
 let gross=0,returned=0,bills=0
 for(const e of state.events){
   if(e.warehouse!==w||!['sell','return','quickReturn','exchange'].includes(e.type))continue
   const d=vnDate(e.time),sale=e.type==='sell'
   const value=sale?sales.get(e.id):-(e.credit??sales.get(e.ref))
   if(!Number.isSafeInteger(value))throw Error('Thiếu tham chiếu đơn bán.')
   daily.set(d,(daily.get(d)??0)+value)
   if(d===today){if(sale){gross+=value;bills++}else returned-=value}
   if(d<from||d>to)continue
   const index=axis==='day'?(Date.parse(d)-Date.parse(from))/86400000:
     axis==='hour'?(new Date(e.time).getUTCHours()+7)%24:(new Date(d).getUTCDay()+6)%7
   values[index]+=value
 }
 for(const p of state.periods??[]){
   for(const d of p.summary?.daily??[]){
     if(d.warehouse!==w||(!d.sales&&!d.returns))continue
     const value=d.sales-d.returns
     daily.set(d.day,(daily.get(d.day)??0)+value)
     if(d.day<from||d.day>to||axis==='hour')continue
     const index=axis==='day'?(Date.parse(d.day)-Date.parse(from))/86400000:(new Date(d.day).getUTCDay()+6)%7
     values[index]+=value
   }
 }
 const comparison=day=>{
   const past=daily.get(day)
   return past>0?Math.round(((gross-returned)/past-1)*10000)/100:null
 }
 return {labels,values,from,to,data,gross,returned,bills,changes:[comparison(offset(today,-1)),comparison(minusMonth(today))]}
}

function chart({labels,values,from,to}){
 const max=Math.max(0,...values),min=Math.min(0,...values)
 if(!max&&!min)return '<div class="zeroGraph">'+icon('report',34)+'Chưa có doanh thu thuần trong kỳ này</div>'
 const unit=10**Math.floor(Math.log10((max-min)/6))
 const step=Math.max(1,Math.ceil((max-min)/6/unit)*unit)
 const top=Math.ceil(max/step)*step,bottom=Math.floor(min/step)*step
 const y=n=>340-(n-bottom)/(top-bottom)*310
 const spacing=905/labels.length,width=Math.min(44,spacing*.44)
 const grid=Array.from({length:Math.round((top-bottom)/step)+1},(_,i)=>{
   const v=bottom+i*step
   return '<text x="71" y="'+(y(v)+4)+'" text-anchor="end">'+compact(v)+'</text><path d="M82 '+y(v)+'h905" stroke="'+(v?'#e5e7eb':'#a8b2bf')+'"/>'
 }).join('')
 const bars=labels.map((label,i)=>{
   const x=82+(i+.5)*spacing,n=values[i]
   return '<g><title>'+label+' · '+money(n)+'</title><rect x="'+(x-width/2)+'" y="'+Math.min(y(n),y(0))+'" width="'+width+'" height="'+Math.abs(y(n)-y(0))+'" fill="'+(n<0?'#d85d20':'#0070f4')+'"/>'+
     '<text x="'+x+'" y="363" text-anchor="middle" class="'+(i%2?'alternate':'')+'">'+label+'</text></g>'
 }).join('')
 return '<div class="chart"><svg role="img" aria-label="Doanh thu thuần từ '+from+' đến '+to+'" viewBox="0 0 1000 380">'+grid+bars+'</svg></div>'
}
function ranking(title,rows){
 return '<section class="sheet"><h2>'+title+'</h2>'+rows.slice(0,10).map(([name,value])=>
   '<div class="trend"><span>'+esc(name)+'</span><meter aria-label="'+esc(name)+'" value="'+Math.max(0,value)+'" max="'+Math.max(1,rows[0][1])+'"></meter><b>'+money(value)+'</b></div>').join('')+
   (rows.length?'':'<p class="blank">Chưa có giao dịch trong kỳ.</p>')+'</section>'
}
export function dashboard(state,w,period,labels,axis){
 const series=chartSeries(state,w,period,axis)
 const {data,gross,bills,returned,changes}=series
 const products=state.products.filter(p=>p.active&&state.stock[w][p.sku]<=p.low)
 const moving=state.transfers.filter(t=>!t.received&&!t.cancelled&&(t.warehouse===w||t.to===w))
 const metrics=[['cash','Doanh thu',money(gross),displayQty(bills)+' hóa đơn'],['back','Trả hàng',money(returned),''],
 ...changes.map((n,i)=>[n===null?'minus':n<0?'down':'up','Doanh thu thuần',n===null?'—':n.toLocaleString('vi-VN')+'%',i?'So với cùng ngày tháng trước':'So với hôm qua'])]
 const alerts=[['goods|Cảnh báo|Dưới hoặc bằng ngưỡng','Hàng sắp hết',products.length],['transit|Trạng thái|Đang chuyển','Đang điều chuyển',moving.length],['orders|Phải thu|Còn nợ','Đơn còn nợ',state.orders.filter(o=>o.warehouse===w&&o.due).length],['orders|Phải thu|Còn nợ','Phải thu',money(data.debtor)],['buying|Thanh toán|Còn nợ','Phải trả',money(data.creditor)]]
 return `<div class="overview"><div class="dashboardGrid"><div>
 <section class="sheet daily"><h2>Kết quả bán hàng hôm nay</h2><div class="totals">${metrics.map(([id,label,n,note])=>'<div class="'+id+'">'+icon(id,22)+'<span>'+label+'</span><strong>'+n+'</strong><small>'+note+'</small></div>').join('')}</div></section>
 <section class="sheet monthly"><div class="toolbar"><h2>Doanh thu thuần <b>${money(data.revenue)}</b></h2><select id="range" aria-label="Kỳ báo cáo">${options(periods,period)}</select></div>
 <div class="chartTabs">${Object.entries(axes).map(([key,title])=>'<button data-do="axis" data-key="'+key+'" aria-pressed="'+(key===axis)+'">'+title+'</button>').join('')}</div>
 ${chart(series)}</section>
 <div class="rankings">${ranking('Top 10 hàng bán chạy',data.goods.map(r=>[r[1],r[4]]))}${ranking('Top 10 khách mua nhiều nhất',data.clients.filter(r=>r[0]&&r[2]).map(r=>[r[1],r[3]]))}</div>
 </div><aside><section class="sheet reminders"><h2>Cần xử lý</h2>
 ${alerts.map(([id,title,value])=>'<button data-do="alert" data-key="'+id+'">'+title+'<b>'+(typeof value==='number'?displayQty(value):esc(value))+'</b>'+icon('arrow',14)+'</button>').join('')}</section>
 <section class="sheet activityList"><h2>Hoạt động gần đây</h2>${state.events.filter(e=>e.warehouse===w).slice(0,16).map(e=>'<div class="activity"><i>'+icon(e.type==='sell'?'sale':'orders',16)+'</i><div><b>'+esc(e.actor)+'</b> · '+esc(labels[e.type]||e.type)+' '+esc(e.id)+(e.total?' <strong>'+money(e.total)+'</strong>':'')+'<small>'+stamp(e.time)+'</small></div></div>').join('')||'<p class="blank">Chưa có giao dịch tại kho.</p>'}</section></aside>
 </div></div>`
}
