import {intakeControl} from './intake.js'
import {productPhoto,setPhotos} from './photos.js'
import {reference} from './reference.js'
let ledgerGoods=false
const freezeNote='Tài khoản chưa có kho hoạt động. Liên hệ Giám đốc để cấp quyền.'
import {stamp as date,limitedCashier,actions,listRows,stages,outstanding} from './list-data.js'
import {accessFilter,accountRow,auditRow,shipmentForm,rightsPanel,shipmentTable} from './shipping.js'
import {restoreBills,barcode,scanMatch,receiptFacts} from './counter.js'
import {esc,roles,options,field,select,numeric,displayQty,integerAttrs,readForm,readInteger,setInteger,enableIntegerInputs,validateInteger,loginView,profileForm,editForm,editCommand,kindNames,pnlKinds,cashDirections} from './forms.js'
import {workbench,exposure} from './workbench.js'
import {tradeForm,names,ledger} from './trading.js'
import {reportData,asCSV,vnDate} from './reports.js'
import {excel,readTemplate} from './excel.js'
import {columns,examples} from './template.js'
import {pricing,linePrice,factors,returnPlan} from './sales.js'
import {icon,mark,pack,emptyArt} from './art.js'

const $=q=>document.querySelector(q)
const production=location.origin==='https://phanbonthaison.web.app'
const local=['http:','https:'].includes(location.protocol)&&['localhost','127.0.0.1','[::1]'].includes(location.hostname)
if(!production&&!local){
 document.querySelector('#main').textContent='Địa chỉ truy cập không hợp lệ.'
 throw Error('Địa chỉ truy cập không hợp lệ.')
}
enableIntegerInputs(document)
const main=$('#main'),dialog=$('#dialog')
let range='month',axis='day',mode='normal',filters=newFilters()
import {wireMenu,navigation,directory,newFilters} from './office.js'
import {dashboard} from './overview.js'
import {staffPage,staffAction,staffAllowed,clockButton} from './people.js'
import {periodsPage,periodsAction,archiveSource,currentArchive} from './periods.js'
import {renderSlip,layoutFor,slipControls,pageRule,transferQr,printingPage,designerState,setDesigner,setDraft,readLayout,bankForm,printKinds} from './printing.js'
const pages={overview:'Tổng quan',sale:'Bán hàng',orders:'Hóa đơn',warehouse:'Kho hàng',people:'Khách hàng',report:'Báo cáo',list:'Quản lý',goods:'Hàng hóa',prices:'Thiết lập giá',tickets:'Đặt hàng và báo giá',returns:'Trả hàng',delivery:'Giao hàng',buying:'Nhập hàng',buybacks:'Trả hàng nhập',counts:'Phiếu kho',age:'Tuổi nợ đại lý',transit:'Chuyển kho',cashbook:'Sổ quỹ',shifts:'Ca bán hàng',rewards:'Hạng và chiết khấu',staff:'Nhân viên và lương',printing:'Mẫu in và chuyển khoản',periods:'Kỳ đã chốt'}

const fmt=n=>n.toLocaleString('vi-VN')+' ₫'
const button=(id,txt,cls='',key='')=>`<button type="button" class="${cls}" data-do="${id}" data-key="${key}">${txt}</button>`
const row=(label,value,cls='')=>`<div class="pair ${cls}"><span>${label}</span><strong>${value}</strong></div>`
function table(headers,rows,cards=false){
 const classes=headers.map(h=>['Tổng đơn','Còn nợ','Phải thu','Đã bán tại kho','Tại kho','Đơn vị cơ sở','Tổng kho được cấp','Giá trị','Đã chi','Giá bán','Giá vốn','Tồn kho','Tổng nhập','Tiền mặt','Chuyển khoản','Thẻ','Đã cọc','Đầu ca','Theo sổ','Kiểm đếm','Số tiền','Số lượng'].includes(h)?' class="num"':'')
 const head=headers.map((h,i)=>'<th scope="col"'+classes[i]+'>'+h+'</th>').join('')
 const body=rows.map(r=>'<tr>'+r.map((value,i)=>{
   if(headers[i]==='Trạng thái'&&!value.startsWith('<')){
     const tone=['Còn nợ','Đang chuyển','Chờ gán lại','Chưa có kho'].includes(value)?'debt':['Tạm ngừng','Đã trả hàng','Đầu kỳ'].includes(value)?'off':''
     value='<span class="tag '+tone+'">'+value+'</span>'
   }
   return '<td'+classes[i]+(cards?' data-label="'+esc(headers[i])+'"':'')+'>'+value+'</td>'
 }).join('')+'</tr>').join('')
 return '<div class="table'+(cards?' cardTable':'')+'"><table><thead><tr>'+head+'</tr></thead><tbody>'+body+'</tbody></table>'+(rows.length?'':'<p class="blank">Chưa có dữ liệu tại kho này.</p>')+'</div>'
}
let state,role,section='product',unitMap={},page='sale',w='A',group='',query='',list=false,customer='retail',cart={},mobileCart=false
let busy=false,loading=false,pending=null,timer
const can=action=>state.actions.includes(action)
let exactScan=false,scanTab=false
let ticket=null,shippingAddress='',quickMethod='cash',tendered=''
const branchName=id=>state.branchNames?.[id]??state.branchList?.find(b=>b.id===id)?.name??('Chi nhánh '+id)
const product=sku=>state.products.find(p=>p.sku===sku)
const buyer=id=>state.customers.find(c=>c.id===id)
const here=r=>r.warehouse===w
const orderRows=()=>state.orders.filter(here)
const purchases=()=>state.purchases.filter(here)
const sum=(rows,key)=>rows.reduce((total,r)=>total+r[key],0)
let manuals={}
const lines=()=>Object.entries(cart).map(([sku,qty])=>({sku,qty,...manuals[sku],...linePrice(product(sku),buyer(customer),qty,unitMap[sku],manuals[sku]?.manual)}))
const available=(p,unit)=>Math.floor(state.base[w][p.sku]/factors(p)[unit??p.unit])
const unitOptions=p=>Object.fromEntries(Object.keys(factors(p)).map(u=>[u,u]))
const unitSelect=(p,id)=>Object.keys(factors(p)).length>1?'<select aria-label="Đơn vị '+id+'" data-unit="'+id+'">'+options(unitOptions(p),unitMap[id]??p.unit)+'</select>':esc(p.unit)
const total=()=>lines().reduce((s,l)=>s+l.subtotal,0)
const units=()=>Object.values(cart).reduce((s,q)=>s+q,0)
function notify(text){
  clearTimeout(timer)
  $('#notice').textContent=text
  timer=setTimeout(()=>$('#notice').textContent='',4200)
}
function resetBuyer(){shippingAddress='';quickMethod='cash';tendered=''}
function reset(){resetBuyer();ticket=null;manuals={};cart={};unitMap={};customer='retail';mobileCart=false;group='';query=''}
// Keep temporary carts isolated by ledger, account revision and warehouse.
// Only identifiers, units and quantities survive a reload. Reprice against live data.
let desk=null,cacheWarning=false
const cacheName='ts.counter.v1'
const deskOwner=()=>JSON.stringify([state.epoch,state.user.login,state.user.rev,w])
const emptyBill=()=>({key:crypto.randomUUID(),cart:{},customer:'retail',unitMap:{},mode:'normal',ticketId:null})
function clearDesk(){
 desk=null
 try{sessionStorage.removeItem(cacheName)}catch{cacheWarning=true}
}
function rememberBill(){
 if(!desk||!state||desk.owner!==deskOwner())return
 const bill=desk.bills[desk.index]
 Object.assign(bill,{customer,cart,unitMap,ticketId:ticket?.id??null,mode,manuals,shippingAddress,quickMethod,tendered})
 try{
   const bills=desk.bills.map(({customer,cart,unitMap,ticketId,mode,key})=>({customer,cart,unitMap,ticketId,mode,key}))
   sessionStorage.setItem(cacheName,JSON.stringify({owner:desk.owner,index:desk.index,bills,w}))
 }catch{
   if(!cacheWarning)notify('Trình duyệt không lưu được bản nháp. Giữ trang mở.')
   cacheWarning=true
 }
}
function activateBill(index){
 const b=desk.bills[index]
 desk.index=index
 reset()
 customer=b.customer;cart=b.cart;unitMap=b.unitMap;mode=b.mode==='ship'&&!can('deliver')?'normal':b.mode
 ticket=state.tickets.find(t=>t.id===b.ticketId)??null
 if(ticket){
   for(const l of ticket.lines)if(l.manual)manuals[l.sku]={manual:l.manual,reason:l.reason}
 }else manuals=b.manuals??{}
 shippingAddress=b.shippingAddress??''
 quickMethod=b.quickMethod??'cash'
 tendered=b.tendered??''
}
function refreshDesk(){
 if(!can('sell')){clearDesk();return}
 if(!desk){
   let cached
   try{cached=JSON.parse(sessionStorage.getItem(cacheName)??'null')}catch{cacheWarning=true}
   if(cached&&Object.hasOwn(state.stock,cached.w)&&cached.owner===JSON.stringify([state.epoch,state.user.login,state.user.rev,cached.w])){
     w=cached.w
     const bills=restoreBills(cached.bills,state,w)
     const index=bills.findIndex(b=>b.key===cached.bills?.[cached.index]?.key)
     if(bills.length){
       desk={owner:deskOwner(),bills,index:Math.max(0,index)}
       activateBill(desk.index)
       if(bills.some(b=>Object.keys(b.cart).length)){
         page='sale'
         notify('Đã khôi phục giỏ. Kiểm tra lại giá, giảm thủ công, giao hàng và thanh toán.')
       }
     }
   }
 }
 if(!desk||desk.owner!==deskOwner()){
   desk={owner:deskOwner(),bills:[emptyBill()],index:0}
   activateBill(0)
 }else{
   const valid=new Set(restoreBills(desk.bills,state,w).map(b=>b.key))
   for(const [i,b] of desk.bills.entries()){
     if(!valid.has(b.key)){
       desk.bills[i]=emptyBill()
       if(i===desk.index)activateBill(i)
       notify('Đã bỏ giỏ có khách, hàng hoặc phiếu đặt không còn hiệu lực.')
     }
   }
 }
 rememberBill()
}
function newBill(){
 if(desk.bills.length>=12){notify('Đã mở 12 hóa đơn. Đóng một hóa đơn trước.');return false}
 rememberBill()
 desk.bills.push(emptyBill())
 activateBill(desk.bills.length-1)
 return true
}
function closeBill(){
 desk.bills.splice(desk.index,1)
 if(!desk.bills.length)desk.bills.push(emptyBill())
 activateBill(Math.min(desk.index,desk.bills.length-1))
 rememberBill()
}
function billTabs(){
 return '<div class="billStrip"><div class="billScroll">'+desk.bills.map((b,i)=>
   '<button data-do="switchBill" data-key="'+i+'" aria-pressed="'+(i===desk.index)+'" title="'+esc(buyer(b.customer)?.name)+'">'+icon('orders',16)+'Hóa đơn '+(i+1)+'</button>').join('')+'</div>'+
   iconButton('newBill','Thêm hóa đơn','plus')+iconButton('closeBill','Đóng hóa đơn hiện tại','close')+'</div>'
}
function findBuyer(){
 show('Tìm khách hàng','<label class="search">'+icon('search')+'<input type="search" id="buyerSearch" aria-label="Mã, tên hoặc điện thoại" placeholder="Mã, tên hoặc điện thoại"></label><div id="buyerResults"></div>')
 const search=$('#buyerSearch')
 search.oninput=()=>{
   const q=norm(search.value.trim())
   $('#buyerResults').innerHTML=state.customers.filter(c=>c.active&&norm([c.id,c.name,c.phone].join(' ')).includes(q)).slice(0,50).map(c=>
      button('pickBuyer',esc(c.name)+'<small>'+esc([c.id,c.phone,c.tier].filter(Boolean).join(' · '))+'</small>','',c.id)).join('')||'<p>Không tìm thấy khách hàng.</p>'
 }
 search.onkeydown=e=>{
   if(e.key==='Enter'&&!e.isComposing){
     e.preventDefault()
     const matches=$('#buyerResults').querySelectorAll('button')
     if(matches.length===1)matches[0].click()
   }
 }
 search.oninput();search.focus()
}
const paperSelect='<select id="paper" aria-label="Khổ in"><option value="full">A4</option><option value="small">K80</option><option value="narrow">K58</option></select>'
const sampleNote=()=>state.sample?'<span class="sampleNote">Dữ liệu mẫu</span>':''
function equipmentCheck(){
 const code='001-TS_05'
 show('Thử máy in và máy quét',`
   <div class="equipmentCheck">Chọn đúng khổ giấy và máy in trong hộp thoại in. Đặt tỷ lệ 100%.</div>
   <div class="printControls">${paperSelect}${button('print','In tem thử','primary')}</div>
   <div id="tagSheet"><div class="tagPrint"><b>THÁI SƠN · TEM THỬ</b>${barcode(code)}<span>${code}</span></div></div>
   <div class="equipmentCheck">
     <p>Kết nối máy quét USB hoặc Bluetooth ở chế độ bàn phím (HID). Chọn ô dưới, quét tem rồi gửi Enter hoặc Tab.</p>
     <label>Mã nhận từ máy quét<input id="probe" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="64"></label>
     <p id="scanResult" role="status">Thử tại đây sẽ giữ nguyên giỏ hàng.</p>
   </div>`)
 const input=$('#probe'),result=$('#scanResult')
 input.oninput=()=>{result.textContent='Chờ Enter hoặc Tab…'}
 input.onkeydown=e=>{
   if(!['Enter','Tab'].includes(e.key)||e.isComposing||e.repeat||e.shiftKey||e.ctrlKey||e.altKey||e.metaKey||!input.value)return
   e.preventDefault()
   const key=e.key==='Tab'?'Tab':'Enter'
   result.textContent=scanMatch(input.value,[code],true)
     ?'Đúng mã '+code+' · '+key+'. Khi bán, bật Đúng mã'+(key==='Tab'?' và Tab.':'.')
     :'Sai mã. Kiểm tra bộ gõ, thiết lập Code 128 và quét lại.'
   input.value=''
 }
 input.focus()
}
function labelPrint(sku){
 const p=product(sku)
 const label='<div class="tagPrint">'+sampleNote()+'<b>'+esc(p.name)+'</b>'+barcode(sku)+'<span>'+esc(sku)+'</span><strong>'+fmt(p.special??p.price)+' / '+esc(p.unit)+'</strong></div>'
 show('In tem hàng hóa','<div class="printControls">'+numeric('copies','Số tem',1,1,100)+paperSelect+button('print','In tem','primary')+'</div><div id="tagSheet">'+label+'</div>')
 const count=dialog.querySelector('[name=copies]')
 const modules=$('#tagSheet svg').viewBox.baseVal.width
 const warning=document.createElement('p')
 warning.className='printAdvice'
 warning.setAttribute('role','status')
 $('#tagSheet').before(warning)
 const update=()=>{
   const paper=$('#paper').value
   const width=paper==='narrow'?44:paper==='small'?67:81
   // Reserve at least two dots per narrow bar at 203 dpi on the roll.
   const rotate=modules*2>width*203/25.4
   $('#tagSheet').classList.toggle('longCode',rotate)
   warning.textContent='Mã dài sẽ in dọc theo cuộn giấy. In đúng tỷ lệ 100% và quét thử một tem.'
   warning.hidden=!rotate
   const valid=count.checkValidity()
   $('#tagSheet').innerHTML=valid?label.repeat(readInteger(count)):''
   dialog.querySelector('[data-do=print]').disabled=!valid
 }
 count.oninput=update
 $('#paper').onchange=update
 update()
}

function allowed(){
  if(limitedCashier(role,state.actions))return ['delivery','shifts'].filter(k=>k==='delivery'?can('deliver'):can('openShift')||can('closeShift'))
  return Object.keys(pages).filter(id=>({
    overview:can('report'),sale:can('sell'), orders:role!=='keeper',warehouse:true,people:role!=='keeper',report:can('report'),list:can('catalog'),goods:true,prices:can('special'),tickets:can('sell'),returns:can('report'),delivery:['deliver','cod','report','return','inspectBack'].some(can),buying:can('report')||can('purchase'),buybacks:can('report'),counts:can('stockDraft')||can('stockDecision')||can('report'),age:can('report')||can('sell'),transit:role!=='cashier',cashbook:can('report'),staff:staffAllowed(state,can),printing:can('setting'),periods:can('report'),shifts:can('openShift')||can('closeShift'),rewards:can('policy')
  })[id])
}
async function post(path,body){
  const response=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json','X-Actor':state?.user.login??''},
    body:JSON.stringify(body),signal:AbortSignal.timeout(path==='/photo-edit'?45000:12000)})
  const data=await response.json()
  if(!response.ok)throw Object.assign(Error(data.error),{status:response.status})
  return data
}
async function status(poll=false){
  const r=await fetch(poll?'/session':'/status',{signal:AbortSignal.timeout(15000)})
  if(!r.ok)throw Error()
  return r.json()
}
async function login(info){
  setPhotos(null)
  ledgerGoods=false
  scanTab=false
  clearDesk();state=null;role=null;pending=null;reset();page='sale';section='product';filters=newFilters();mode='normal'
  $('.confirmChange[open]')?.close()
  dialog.close();dialog.replaceChildren()
  command=null
  clearTimeout(timer)
  $('#notice').textContent=''
  $('#top').replaceChildren()
  $('#top').hidden=true
  main.className='auth'
  main.innerHTML=button('reload','Kết nối lại','primary')
  const {setup}=info??await status()
  main.innerHTML=loginView(setup,production)
  if(!setup)$('#reveal').onclick=()=>displayPassword($('#current').type==='password')
  $('#login').onsubmit=async e=>{
    e.preventDefault()
    const form=e.target
    const f=Object.fromEntries(new FormData(form))
    displayPassword(false)
    const submit=form.querySelector('button.checkout')
    if(submit.disabled)return
    submit.disabled=true
    try{
      if(setup&&f.password!==f.repeat)throw Error('Mật khẩu nhập lại chưa khớp.')
      await post(setup?'/setup':'/login',{code:f.code,name:f.name,login:f.login,password:setup?f.password:f.current})
      await load()
    }catch(err){
      $('#loginError').textContent=err.message
    }finally{submit.disabled=false}
  }
}
function displayPassword(show){
 const toggle=$('#login #reveal')
 if(!toggle)return
 $('#current').type=show?'text':'password'
 toggle.setAttribute('aria-label',show?'Ẩn mật khẩu':'Hiện mật khẩu')
 toggle.innerHTML=icon(show?'hide':'eye',22)
}
window.addEventListener('blur',()=>displayPassword(false))
document.addEventListener('visibilitychange',()=>{if(document.hidden)displayPassword(false)})
// Opt in only on initial navigation. Never replace an active sales desk.
let invoicePilot=location.hash==='#orders-v2',invoiceTurn=0
async function readInvoices(index=0,id=null){
 if(!invoicePilot||!state||loading&&id)return
 const source=state,warehouse=w,turn=++invoiceTurn
 const current=()=>turn===invoiceTurn&&source===state&&warehouse===w
 const {epoch,version,user}=source
 const results=$('#invoiceResults')
 if(!id)results.textContent='Đang tải hóa đơn…'
 try{
   const stamp={epoch,version,warehouse}
   const data=id?await post('/v2/order-detail',{...stamp,id,userRev:user.rev}):
     await post('/page',{...stamp,list:'orders',limit:20,page:index,query:$('#invoiceQuery').value.trim()})
   if(!current())return
   if(data.version!==version||id&&(data.epoch!==epoch||data.userRev!==user.rev||data.warehouse!==w||
      data.businessDate!==source.businessDate||data.policyRev!==source.policyRev||
      data.order.id!==id||data.order.warehouse!==w))throw Object.assign(Error('Hãy làm mới dữ liệu.'),{status:409})
   if(id){
     preview(data.order,'Hóa đơn '+esc(id),data)
     return
   }
   const rows=data.rows.map(({key,values:[code,time,name,net,due,status]})=>
     [button('invoiceDetail',esc(code),'',esc(key)),esc(time),esc(name),fmt(net),fmt(due),esc(status)])
   results.innerHTML=table(['Mã hóa đơn','Ngày lập','Khách hàng','Giá trị','Còn nợ','Trạng thái'],rows,true)+
     '<div class="toolbar">'+(data.page?button('invoicePage','Trước','',data.page-1):'')+
     '<span>Trang '+(data.page+1)+' · '+fmt(data.total)+' hóa đơn</span>'+
     ((data.page+1)*20<data.total?button('invoicePage','Sau','',data.page+1):'')+'</div>'
 }catch(e){
   if(e.status===403&&source===state){await login();return}
   if(!current())return
   results.textContent=e.status===409?'Dữ liệu đã đổi. Chọn Tải lại để cập nhật.':'Không tải được hóa đơn. Vui lòng thử lại.'
 }
}
async function startInvoices(){
 const r=await fetch('/v2/bootstrap',{signal:AbortSignal.timeout(15000)})
 if(r.status===403){await login();return true}
 const data=await r.json()
 if(!state&&r.status===404&&data.error==='Không tìm thấy.'){invoicePilot=false;return false}
 if(!r.ok)throw Error()
 if(state&&(state.user.login!==data.user.login||state.user.rev!==data.user.rev||state.epoch!==data.epoch)){
   await login();return true
 }
 if(data.capabilities?.orderDetail===false){
   if(state){await login();return true}
   invoicePilot=false
   return false
 }
 if(data.capabilities?.orderDetail!==true)throw Error()
 setPhotos(null)
 state=data
 page='orders'
 if(!data.user.scope.includes(w))w=data.user.scope[0]
 const top=$('#top')
 top.hidden=false
 top.className='office other'
 top.innerHTML='<div class="toolbar"><h2 class="brand">Hóa đơn</h2>'+sampleNote()+
   button('fullDesk','Mở đầy đủ','primary')+button('reload','Tải lại')+button('logout','Đăng xuất')+'</div>'
 main.className='other ordersPage'
 main.innerHTML='<section class="sheet"><div class="toolbar"><select aria-label="Kho" id="invoiceWarehouse">'+
   data.user.scope.map(k=>'<option value="'+esc(k)+'"'+(k===w?' selected':'')+'>'+wh(k)+'</option>').join('')+
   '</select><input id="invoiceQuery" aria-label="Tìm hóa đơn" maxlength="200" placeholder="Mã, khách hàng hoặc mã hàng">'+
   button('invoicePage','Tìm','primary',0)+'</div><div id="invoiceResults" aria-live="polite"></div></section>'
 $('#invoiceWarehouse').onchange=e=>{w=e.target.value;void readInvoices()}
 $('#invoiceQuery').onkeydown=e=>{if(e.key==='Enter')void readInvoices()}
 await readInvoices()
 return true
}
async function load(){
  if(loading||busy||pending)return
  loading=true
  const shift=main.querySelector('button:is([data-do=openShift],[data-do=closeShift]):enabled')
  const label=shift?.innerHTML
  if(shift){
    shift.disabled=true
    shift.textContent='Đang tải…'
  }
  try{
    if(!state){
      const info=await status()
      if(!info.session){await login(info);return}
    }
    if(invoicePilot){
      invoiceTurn++
      if(await startInvoices())return
    }
    const response=await fetch('/workspace',{signal:AbortSignal.timeout(15000)})
    if(response.status===403){await login();return}
    if(!response.ok)throw Error()
    const next=await response.json()
    if(state&&(next.epoch!==state.epoch||next.user.login!==state.user.login||next.user.rev!==state.user.rev)){
      clearDesk();reset();section='product';page='sale'
    }
    if(state&&desk&&(next.policy.rev!==state.policy.rev||next.version!==state.version)){
      const changed=desk.bills.some(b=>!b.ticketId&&Object.keys(b.manuals??{}).length)
      for(const b of desk.bills)if(!b.ticketId)b.manuals={}
      if(!ticket)manuals={}
      if(changed)notify('Dữ liệu đã đổi. Vui lòng kiểm tra lại giảm giá.')
    }
    if(!state||role!==next.user.role||state.user.login!==next.user.login||state.epoch!==next.epoch){
      filters=newFilters()
      page=next.actions.includes('report')?'overview':next.actions.includes('sell')?'sale':'warehouse'
      section='product'
    }
    role=next.user.role
    setPhotos(next.reference,JSON.stringify([next.epoch,next.user.login,next.user.rev,next.user.scope]),post)
    state=next
    if(!state.stock[w]){reset();w=state.user.scope[0]}
    refreshDesk()
    if(!allowed().includes(page))page=allowed()[0]
    render()
  }catch{
    setPhotos(null)
    state=null
    $('#top').replaceChildren()
    $('#top').hidden=true
    main.className='auth'
    main.innerHTML=button('reload','Tải lại','primary')
    notify('Chưa kết nối được hệ thống. Vui lòng tải lại.')
  }finally{
    loading=false
    if(shift?.isConnected){
      shift.innerHTML=label
      shift.disabled=false
    }
  }
}
async function logout(){
  if(desk?.bills.some(b=>Object.keys(b.cart).length)&&!await confirmChange('Đăng xuất?','Tất cả giỏ chưa lưu trên máy này sẽ bị xóa. Phiếu đã lưu vẫn được giữ.','Bỏ giỏ và đăng xuất'))return
  try{await post('/logout',{});await login()}catch{notify('Đăng xuất chưa thành công. Kiểm tra kết nối.')}
}
function iconButton(id,label,name,key=''){
  return `<button type="button" class="square" data-do="${id}" data-key="${key}" title="${label}" aria-label="${label}">${icon(name,19)}</button>`
}
function setPageRule(paper){
 let el=document.getElementById('pageRule')
 if(!el){el=document.createElement('style');el.id='pageRule';document.head.append(el)}
 el.textContent=paper?pageRule(paper):''
}
function designerForm(){return document.getElementById('layoutForm')}
function printingAction(id,key){
 switch(id){
 case 'printSlip':setPageRule(slipPaper);window.print();return true
 case 'printReturn':{const [o,c]=key.split('|');printReturn(o,c);return true}
 case 'printTransfer':printTransfer(key);return true
 case 'printCash':printCash(key);return true
 case 'shopEdit':{
   const s=state.settings?.shop
   command=f=>({type:'setting',warehouse:w,name:'shop',rev:s?.rev??0,value:{name:f.name,address:f.address,phone:f.phone,note:f.note}})
   const info=shopInfo()
   show('Thông tin cửa hàng trên phiếu','<div class="editor">'+field('name','Tên cửa hàng',info.name)+field('address','Địa chỉ',info.address,'maxlength="160"',false)+
     field('phone','Điện thoại',info.phone,'maxlength="40"',false)+field('note','Ghi chú cuối phiếu',info.note,'maxlength="160"',false)+'</div>','Lưu')
   return true
 }
 case 'bankEdit':{
   const k='bank:'+key,old=state.settings?.[k]
   command=f=>({type:'setting',warehouse:w,name:k,rev:old?.rev??0,value:{bin:f.bin,account:f.account.trim(),holder:f.holder.trim().toUpperCase(),active:f.active==='1'}})
   show('Tài khoản nhận chuyển khoản · '+(key==='0'?'Toàn công ty':esc(branchName(Number(key)))),'<div class="editor">'+bankForm(old)+'</div><p>Thông tin này in trên phiếu và mã QR. Kiểm tra kỹ số tài khoản trước khi lưu.</p>','Lưu tài khoản')
   return true
 }
 case 'blockUp':case 'blockDown':{
   const {layout}=designerState(state)
   const next=readLayout(designerForm(),layout),i=Number(key),j=id==='blockUp'?i-1:i+1
   if(j<0||j>=next.blocks.length)return true
   ;[next.blocks[i],next.blocks[j]]=[next.blocks[j],next.blocks[i]]
   setDraft(next);render();return true
 }
 case 'layoutSave':case 'layoutReset':{
   const {kind,paper,layout}=designerState(state)
   const k='print:'+kind+':'+paper,old=state.settings?.[k]
   const value=id==='layoutSave'?readLayout(designerForm(),layout):null
   command=()=>({type:'setting',warehouse:w,name:k,rev:old?.rev??0,value})
   show(id==='layoutSave'?'Lưu mẫu in':'Về mẫu mặc định','<p>'+printKinds[kind]+' · khổ '+paper+'</p>',id==='layoutSave'?'Lưu mẫu':'Dùng mẫu mặc định')
   return true
 }
 }
 return false
}
function staffContext(){
  return {state,w,can,button,table,fmt,show,render,notify,setCommand:f=>{command=f}}
}
function periodsContext(){
  return {state,w,can,button,table,fmt,post,show,render,notify,preview,printTransfer,printCash,excel,download,setCommand:f=>{command=f}}
}
function render(){
  const today=state.businessDate
  const branch=state.branches[w]
  const prices=new Map(state.specials.filter(s=>s.branch===branch&&s.start<=today&&s.end>=today).map(s=>[s.sku,s.price]))
  for(const p of state.products)p.special=prices.get(p.sku)
  const sale=page==='sale'
  rememberBill()
  filters.owner=deskOwner()
  const top=$('#top')
  document.title=state.sample?'Thái Sơn • Dữ liệu mẫu':'Thái Sơn • Quản lý bán hàng'
  top.inert=false
  top.hidden=false
  top.className=sale?'counter':'office'
  const nav=navigation(allowed(),page==='list'?'list:'+section:page,can)
  const modes=[['quick','bolt','Bán nhanh'],['normal','clock','Bán thường'],['ship','truck','Bán giao hàng']]
  const modeBar='<nav class="modeBar" aria-label="Chế độ bán">'+modes.filter(([value])=>value!=='ship'||can('deliver')).map(([value,id,label])=>'<button data-do="mode" data-key="'+value+'" aria-pressed="'+(mode===value)+'">'+icon(id,20)+label+'</button>').join('')+button('page',icon('grid')+'Quản lý','toOffice',can('report')?'overview':'goods')+'</nav>'
  const search=`<label class="search">${icon('search',20)}<input type="search" id="query" autocomplete="off" aria-label="Tìm mặt hàng" aria-keyshortcuts="F3" placeholder="Tìm hàng hóa (F3)" value="${esc(query)}"><kbd>F3</kbd></label>`
  const locations=Object.fromEntries(Object.keys(state.stock).map(id=>[id,state.warehouses[id]]))
  top.innerHTML=`<div class="mast">
    <div class="brand">${mark}Thái Sơn${state.sample?'<small class="sample">MẪU</small>':''}</div>
    ${sale?search+billTabs():''}
    <label class="where">${icon('warehouse')}<select id="where" aria-label="Kho đang chọn">${options(locations,w)}</select></label>
    ${iconButton('reload','Làm mới dữ liệu','refresh')}
    ${clockButton(state,can,button,icon)}
    <div class="profile"><button class="account" data-do="profile" title="Đổi mật khẩu"><span class="avatar" aria-hidden="true">${esc(state.user.name.slice(0,1).toUpperCase())}</span><span>${esc(state.user.name)}</span></button>
    ${iconButton('logout','Đăng xuất','logout')}</div>
    </div>${sale?'':nav}`
  if(!sale)wireMenu(top)
  main.className=sale?'pos '+mode:'other '+page+'Page'
  if(sale){
    main.innerHTML=`<section id="cart" class="${mobileCart?'open':''}" aria-label="Chi tiết hóa đơn"></section>
      <section class="catalog" aria-label="Hàng hóa">
        <div class="client" id="client"></div>
        <div class="filters"><label class="groupPicker">${icon('filter',17)}<select id="groups" aria-label="Nhóm hàng"></select></label>
          <label class="exactScan"><input type="checkbox" id="exactScan" ${exactScan?'checked':''}>Đúng mã</label>
          <label class="exactScan" id="tabMode" ${exactScan?'':'hidden'}><input type="checkbox" id="scanTab" ${scanTab?'checked':''} aria-label="Thêm hàng khi máy quét gửi Tab">Tab</label>
          ${button('equipment','Thử máy','light')}
          <span id="matches" role="status"></span>
          <div class="switch"><button aria-label="Dạng lưới" title="Dạng lưới" data-do="grid" aria-pressed="${!list}">${icon('grid')}</button><button aria-label="Dạng danh sách" title="Dạng danh sách" data-do="list" aria-pressed="${list}">${icon('list')}</button></div>
        </div>
        <div id="products"></div><div id="checkout"></div>
      </section><div id="bar"></div>${modeBar}`
    catalog()
    receipt()
    const selected=$('.billScroll [aria-pressed=true]')
    $('.billScroll').scrollLeft=selected.offsetLeft-8
  }else{
    if(!page)main.innerHTML='<section class="sheet">Tài khoản chưa được cấp thao tác. Vui lòng liên hệ Giám đốc.</section>'
    else if(page==='overview')main.innerHTML=dashboard(state,w,range,actions,axis)
    else if(page==='printing'){
      main.innerHTML='<div class="toolbar"><h1>'+pages.printing+'</h1></div>'+printingPage({state,button,mark,sample:sampleSlip})
      const form=designerForm()
      $('#printKind').onchange=e=>{setDesigner(e.target.value,null);render()}
      $('#printPaper').onchange=e=>{setDesigner(null,e.target.value);render()}
      form.oninput=()=>{
        const next=readLayout(form,designerState(state).layout)
        setDraft(next)
        main.querySelector('.slipPreview').innerHTML=renderSlip(sampleSlip(designerState(state).kind,state,mark),next,designerState(state).paper)
      }
      form.onsubmit=e=>e.preventDefault()
    }
    else if(page==='periods'){
      main.innerHTML='<div class="toolbar"><h1>'+pages.periods+'</h1></div>'+periodsPage(periodsContext())
      const picker=$('#closeMonth')
      if(picker)picker.onchange=()=>{if(picker.value)void periodsAction(periodsContext(),'closeMonth',picker.value)}
    }
    else if(page==='staff'){
      main.innerHTML='<div class="toolbar"><h1>'+pages.staff+'</h1></div>'+staffPage(staffContext())
      const picker=$('#staffMonth')
      if(picker)picker.onchange=()=>{if(picker.value)staffAction(staffContext(),'staffMonth',picker.value)}
    }
    else if(page==='goods'&&state.reference&&!ledgerGoods)reference(state.reference,post,intakeControl({state,w,product,can,show,bill,setCommand:f=>{command=f}}))
    else if(!renderDirectory()){
      const title=pages[page]
      const find=['report','rewards'].includes(page)?'':'<label class="search">'+icon('search')+'<input type="search" id="filterRows" aria-label="Tìm trong danh sách" placeholder="Tìm trong danh sách"></label>'
      main.innerHTML='<div class="toolbar"><h1>'+title+'</h1>'+find+'</div>'+({warehouse,report,list:management,prices:priceTools,rewards:rewardPage})[page]()
    }
    if(state.reference&&state.stockLocked&&['overview','warehouse','counts','transit','buying','buybacks','prices','list','goods','tickets'].includes(page)&&main.className!=='kv'){
      const hint=document.createElement('div')
      hint.className='referenceHint'
      hint.textContent=freezeNote
      hint.insertAdjacentHTML('beforeend',button('showReference','Tra cứu KiotViet','link'))
      main.prepend(hint)
    }
  }
}
const narrow=matchMedia('(max-width: 760px)')
function syncMobile(){
  if(!$('#cart'))return
  const open=mobileCart&&narrow.matches
  $('#cart').classList.toggle('open',open)
  for(const el of document.querySelectorAll('#top,.catalog,.pos nav,#bar'))el.inert=open
  const location=open?$('#mobileClient'):$('#client')
  const client=$('.buyer')
  if(client&&client.parentElement!==location)location.append(client)
}
narrow.addEventListener('change',syncMobile)
const norm=s=>s.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replaceAll('đ','d')
function catalog(){
  const groups=[...new Set(state.products.filter(p=>p.active).map(p=>p.group))]
  if(!groups.includes(group))group=''
  $('#groups').innerHTML='<option value="">Tất cả nhóm hàng</option>'+options(Object.fromEntries(groups.map(g=>[g,g])),group)
  const box=$('#products')
  if(state.stockLocked||state.products.length===0){
    box.className='lockedCatalog'
    box.innerHTML='<p>'+(state.stockLocked?freezeNote:'Chưa có hàng hóa có tồn kho.')+'</p>'+(state.reference?button('showReference','Tra cứu 5.301 mặt hàng KiotViet','primary'):'')
    return
  }
  box.className=list?'list':'tiles'
  box.innerHTML=state.products.map((p,i)=>{
    if(!p.active||group!=='' && p.group!==group || !norm(p.sku+' '+p.name).includes(norm(query.trim())))return ''
    const n=state.stock[w][p.sku]
    const {price}=pricing(p,buyer(customer),manuals[p.sku]?.manual)
    return `<button class="product ${cart[p.sku]?'chosen':''}" data-do="add" data-key="${p.sku}" ${n?'':'disabled'}>
      <span class="photo">${(productPhoto(state.reference?.version,p.sku,false,'pack')||pack(p,i))}</span>
      <span class="info"><b>${esc(p.name)}</b><small>${p.sku} · ${p.unit==='bao'?displayQty(p.kg)+' kg/bao':p.unit}</small>
        <small class="${n<=p.low?'low':''}">${n?'Tồn '+displayQty(n)+' '+p.unit:'Hết hàng'}</small>
        <span class="price">${fmt(price)}</span>
      </span>
      ${cart[p.sku]?'<span class="picked">'+icon('check',14)+'</span>':''}</button>`
  }).join('')||(state.products.some(p=>p.active)?'<div class="blank">'+icon('search',32)+'<h3>Không tìm thấy hàng hóa</h3>'+button('clearFilter','Xóa bộ lọc','link')+'</div>':
    '<div class="blank">'+icon('box',34)+'<h3>Chưa có hàng hóa</h3>'+(can('catalog')?button('newProduct',icon('plus')+'Thêm hàng hóa','primary'):'')+'</div>')
  main.classList.toggle('searching',!!query.trim())
  $('#matches').textContent=displayQty(box.querySelectorAll('.product').length)+' mặt hàng'
}
function validQuantity(el){
  return !!el.value&&el.validity.valid&&readInteger(el)<=available(product(el.dataset.qty),unitMap[el.dataset.qty])
}
function checkout(){
  return `<button class="primary checkout" data-do="checkout" aria-keyshortcuts="F9" ${units()?'':'disabled'}>Thanh toán <kbd>F9</kbd></button>`
}
function receipt(changed){
  rememberBill()
  const c=buyer(customer)
  const subtotal=lines().reduce((s,l)=>s+linePrice({...product(l.sku),special:null},{prices:{},discount:0},l.qty,l.unit).subtotal,0)
  const items=lines().map((l,i)=>`<div class="item">
   <span class="index">${i+1}</span>
   <div class="description"><b>${esc(product(l.sku).name)}</b><small>${l.sku} · ${esc(l.policy)}</small>${state.manualLimit&&!product(l.sku).special&&!Object.hasOwn(c.prices,l.sku)?button('manual','Giảm giá','link cut',l.sku):''}</div>
   <div class="step"><button aria-label="Giảm số lượng" data-do="minus" data-key="${l.sku}">${icon('minus',15)}</button><input ${integerAttrs(l.qty,1,10000000)} aria-label="Số lượng ${l.sku}" data-qty="${l.sku}" ${l.qty>=1000?'data-wide':''}><button aria-label="Tăng số lượng" data-do="add" data-key="${l.sku}">${icon('plus',15)}</button></div>
   <div class="unit">${unitSelect(product(l.sku),l.sku)}</div>
   <span class="each">${fmt(l.price)}<small>/ ${product(l.sku).unit}</small></span>
   <strong>${fmt(l.subtotal)}</strong>
   ${iconButton('remove','Xóa '+l.sku,'trash',l.sku)}</div>`).join('')
  if(changed){
    const item=lines().find(l=>l.sku===changed)
    const input=document.querySelector('[data-qty="'+changed+'"]')
    input.closest('.item').querySelector('strong').textContent=fmt(item.subtotal)
    updateAmounts(subtotal)
    return
  }
  const scroll=$('.items')?.scrollTop??0
  $('#cart').innerHTML=`<div class="cartHead">
    ${button('back',icon('back')+'Chọn tiếp','link mobile')}
    <h2>${icon('orders',20)} Chi tiết hóa đơn <span class="count">${displayQty(lines().length)}</span></h2>
    ${units()?button('clear',icon('trash',16)+'Xóa đơn','clear'):''}</div>
    <div id="mobileClient"></div>
    <div class="items">${items?`<div class="item headings"><span>#</span><span>Hàng hóa</span><span>Số lượng</span><span>ĐVT</span><span>Đơn giá</span><span>Thành tiền</span></div>`+items:
      `<div class="empty">${emptyArt}<b>Hóa đơn chưa có sản phẩm</b></div>`}</div>
    <div class="payment">
      ${units()?'<div class="tools quoteTools">'+button('quote',icon('print')+'In báo giá','light')+(ticket?button('detach','Bỏ liên kết '+ticket.id,'light'):(can('quote')?button('saveQuote','Lưu báo giá','light'):'')+(can('reserve')?button('reserve','Đặt hàng','light'):''))+'</div>':''}
      <div class="amounts">${row('Tổng tiền hàng','', 'subtotal')}${row('Ưu đãi','', 'discount')}${ticket?.deposit?row('Đã đặt cọc',fmt(ticket.deposit)):''}${row('Khách cần trả','','due')}</div>
      <div class="mobile">${checkout()}</div>
    </div>`
  $('#client').innerHTML=`<div class="buyer"><label>${icon('user')}<select aria-label="Khách mua hàng" aria-keyshortcuts="F4" id="customer">${options(Object.fromEntries(state.customers.filter(x=>x.active).map(x=>[x.id,x.name+(x.id!=='retail'?' • '+x.tier:'')])),c.id)}</select><kbd>F4</kbd></label>
  ${ticket?'':iconButton('findBuyer','Tìm khách theo tên hoặc điện thoại','search')}
  ${can('catalog')?iconButton('newCustomer','Thêm khách','plus'):''}</div>`
  $('#checkout').innerHTML=`<div>Khách cần trả<strong></strong></div>${checkout()}`
  $('.modeInfo')?.remove()
  if(mode==='ship'){
    $('#checkout').insertAdjacentHTML('beforebegin','<div class="modeInfo">'+icon('truck',24)+'<h2>Tự giao hàng</h2><label><input id="shipTo" aria-label="Địa chỉ giao hàng" maxlength="100" placeholder="Địa chỉ giao hàng" value="'+esc(shippingAddress)+'"></label></div>')
    $('#shipTo').oninput=e=>{shippingAddress=e.target.value;rememberBill()}
  }else if(mode==='quick'){
    $('#checkout').insertAdjacentHTML('beforebegin','<div class="modeInfo"><h2>'+icon('bolt',20)+'Bán nhanh</h2><div id="quickTotals"></div>'+
      '<label>Phương thức thanh toán<select id="quickMethod"><option value="cash">Tiền mặt</option><option value="bank">Chuyển khoản</option><option value="card">Thẻ</option></select></label>'+
      '<label id="tenderLabel">Tiền khách đưa (₫)<input '+integerAttrs('',0,1000000000000)+' id="tender" placeholder="Khách trả đủ"></label>'+
      '<div id="changeDue" aria-live="polite"></div></div>')
    setInteger($('#tender'),tendered)
    $('#quickMethod').value=quickMethod
    $('#tender').oninput=e=>{tendered=e.target.value;showChange()}
    $('#quickMethod').onchange=e=>{
      quickMethod=e.target.value
      tendered='';setInteger($('#tender'),'')
      showChange()
    }
  }
  $('#bar').innerHTML=button('cart',icon('sale')+' Xem đơn ('+displayQty(lines().length)+') <b></b>','primary')
  if(ticket)for(const el of document.querySelectorAll('#cart [data-qty],#cart [data-unit],#cart .step button,#cart [data-do=remove],#cart [data-do=manual],#customer'))el.disabled=true
  $('.items').scrollTop=scroll
  updateAmounts(subtotal)
  syncMobile()
}
function showChange(){
 const cash=$('#quickMethod').value==='cash'
 $('#tenderLabel').hidden=!cash
 const due=Math.max(0,total()-(ticket?.deposit??0))
 if(cash&&!$('#tender').validity.valid){$('#changeDue').textContent=$('#tender').validationMessage;return}
 const diff=cash&&$('#tender').value!==''?readInteger($('#tender'))-due:0
 $('#changeDue').innerHTML=cash?row(diff>=0?'Tiền thừa trả khách':'Còn nợ',fmt(Math.abs(diff))):''
}
function updateAmounts(subtotal){
  const due=Math.max(0,total()-(ticket?.deposit??0))
  if($('#quickTotals')){
    $('#quickTotals').innerHTML=row('Tổng tiền hàng ('+displayQty(units())+')',fmt(subtotal))+row('Ưu đãi',fmt(subtotal-total()))+(ticket?row('Đã cọc',fmt(ticket.deposit)):'')+row('Khách cần trả',fmt(due),'due')
    showChange()
  }
  $('.payment .subtotal strong').textContent=fmt(subtotal)
  $('.payment .discount strong').textContent=fmt(subtotal-total())
  for(const el of document.querySelectorAll('.payment .due strong,#bar b,#checkout strong'))el.textContent=fmt(due)
}
const wh=id=>esc(state.warehouses[id]??id)
const inScope=t=>here(t)||t.to===w
const activeData=rows=>Object.fromEntries(rows.filter(x=>x.active).map(x=>[x.id,x.name]))
const valueSold=o=>o.opening?0:o.net
function orderTable(rows,byId=new Map(state.events.filter(here).map(e=>[e.id,e]))){
 const deliveries=new Map(state.delivery.map(d=>[d.id,d]))
 const blocked=id=>{const d=deliveries.get(id);return d&&(d.stage!==2||outstanding(d)>0)}
 const active=new Set(state.customers.filter(c=>c.active).map(c=>c.id))
 return table(['Mã đơn','Thời gian','Khách hàng','Tổng đơn','Còn nợ','Trạng thái','Thao tác'],rows.map(o=>[
    button('detail',o.id,'link',o.id),byId.has(o.id)?date(byId.get(o.id).time):'—',esc(o.name),fmt(o.net)+(o.credited?'<small>Đã trả '+fmt(o.credited)+'</small>':''),fmt(o.due),
    o.returned?'Đã trả hàng':o.opening?'Đầu kỳ':o.due?'Còn nợ':'Đã thanh toán',
    (o.due&&can('collect')&&!blocked(o.id)?button('collect','Thu tiền','light',o.id):'')+
    (!o.returned&&!o.opening&&can('return')&&!blocked(o.id)?button('return','Trả hàng','light',o.id)+(can('exchange')&&active.has(o.customer)?button('exchange','Đổi hàng','link',o.id):''):'')+
    (deliveries.has(o.id)?deliveryAction(deliveries.get(o.id)):'')
 ]),true)
}
function deliveryAction(d){
 return button('shipment',outstanding(d)?'Đối soát COD':stages[d.stage],'link',d.id)
}
function transferTable(transfers){return table(['Phiếu','Hàng','Từ','Đến','Số lượng','Trạng thái'],transfers.map(t=>[button('printTransfer',t.id,'link',t.id),esc(product(t.sku).name),wh(t.warehouse),wh(t.to),displayQty(t.qty)+' '+t.unit,t.received?'Đã nhận':t.cancelled?'Đã nhận '+displayQty(t.accepted)+' • Đã hủy phần còn lại':'Đang chuyển '+displayQty(t.qty-t.accepted)+' '+t.unit+' '+(t.to===w&&can('receive')?button('receive','Nhận hàng','primary',t.id):t.warehouse===w&&can('cancelTransfer')?button('cancelTransfer','Hủy chuyển','light',t.id):'')]),true)}
function purchaseTable(){return table(['Phiếu','Nhà cung cấp','Giá trị','Đã chi','Còn nợ',''],purchases().map(p=>[button('purchaseDetail',p.id,'link',p.id),esc(p.name),fmt(p.net),fmt(p.paidNet),fmt(p.due),(p.due&&can('pay')?button('pay','Trả nợ','light',p.id):'')+(can('allocate')?button('allocate','Sổ nợ','link','supplier:'+p.supplier):'')+(can('supplierReturn')&&p.lines.some(l=>l.qty>l.returnedQty)?button('supplierReturn','Trả hàng nhập','light',p.id):'')]),true)}
function rewardPage(){
 const {tiers,months,active}=state.policy
 return '<section class="sheet"><div class="toolbar"><h2>Xét hạng '+months+' tháng · '+(active?'Đang bật':'Đang tắt')+'</h2>'+button('policy','Thiết lập','primary')+'</div>'+
 table(['Hạng','Doanh số tối thiểu','Chiết khấu','Theo nhóm hàng'],tiers.map(t=>[esc(t.name),fmt(t.min),t.rate+'%',Object.entries(t.groups).map(([name,n])=>esc(name)+' '+n+'%').join(', ')||'—']))+'</section>'
}
function pageSource(list){
 const warehouse=w,{epoch,version}=state
 return ({query,sort,dir,page,limit,from,to,facets})=>post('/page',{list,warehouse,epoch,version,query,sort,dir,page,limit,from,to,facets})
}
function toolsForStore(){
 const output=(title,headers)=>rows=>exportFile({[title]:[headers,...rows]},title)
 return workbench({state,w,pageSource,main,table,button,fmt,row,can,filters,show,output,confirmChange})
}
function statement(id){
 const {rows,balance}=ledger(state,w,'customer',id)
 const info=exposure(state,w,id)
 if(balance!==info.balance)return notify('Sổ nợ chưa khớp. Cần kiểm tra lại các phiếu.')
 show('Đối chiếu công nợ',row('Đại lý',esc(buyer(id).name))+row('Kho',wh(w))+row('Ngày',state.businessDate)+
   table(['Ngày','Phiếu','Diễn giải','Tăng / giảm','Dư nợ'],rows.map(([day,ref,detail,change,due])=>[day,ref,esc(detail),fmt(change),fmt(due)]),true)+
   row('Phải thu',fmt(balance),'due')+row('Quá hạn',fmt(info.late))+'<p class="signatures">Kế toán <span>Đại lý</span></p>'+button('print','In đối chiếu','primary'))
}
function eventDetail(e,includeTarget=false){
 return esc([e.ref,includeTarget&&e.target,e.sku,e.items?.map(l=>l.sku+' × '+displayQty(l.qty)+' '+l.unit).join(', '),
    e.qty!=null?(e.before!=null?displayQty(e.before)+' → ':'')+displayQty(e.qty)+' '+e.unit:'',e.reason].filter(Boolean).join(' '))
}
function renderDirectory(){
 if(page==='counts'){toolsForStore().inventory();return true}
 if(page==='age'){toolsForStore().debt();return true}
 const title=page==='list'?kindNames[section]:pages[page]
 function showList(html,records,actions='',placeholder='Tìm theo mã, tên hoặc nội dung',headers){
   const exportRows=headers&&can('exportFile')?rows=>exportFile({[title]:[headers,...rows]},title):null
   const list=page==='list'?section:page
   const remote=pageSource(list==='buying'&&!can('report')?'receipts':list)
   directory(main,{title,html,records,actions,placeholder,filters,exportRows,remote,
     collapsed:list==='delivery'?['Địa chỉ','Xe','Kg','Chênh lệch']:[]})
   return true
 }
 const create=id=>can(id)?button(id,icon('plus',16)+actions[id],'primary'):''
 if(page==='goods'){
   const costs=can('viewCost')
   const headers=['Mã hàng','Tên hàng','Nhóm hàng','Đơn vị','Giá bán',...(costs?['Giá vốn']:[]),'Tồn kho']
   const records=listRows(state,w,'goods')
   const rows=records.map(({values:v},i)=>{
     const p=state.products[i]
     return ['<div class="sku">'+(productPhoto(state.reference?.version,p.sku,false,'pack')||pack(p,i))+(can('catalog')?button('editGoods',esc(p.sku),'link',i):esc(p.sku))+'</div>',
       esc(p.name)+(!p.active?'<small>Tạm ngừng</small>':''),esc(p.group),esc(p.unit),displayQty(v[4])+(p.special!=null?'<small>Giá chi nhánh</small>':''),
       ...(costs?[displayQty(p.cost)]:[]),'<span class="'+(v.at(-1)<=p.low?'warn':'')+'">'+displayQty(v.at(-1))+'</span>',button('labels',icon('print',15)+'In tem','link',p.sku)]
   })
   return showList(table([...headers,'Thao tác'],rows,true),records,(state.reference?button('showReference','Danh mục KiotViet','light'):'')+(can('catalog')?button('newProduct',icon('plus',16)+'Tạo mới','primary'):'')+
     (can('import')?button('import',icon('upload',16)+'Nhập Excel') :''),'Theo mã, tên hàng hoặc thương hiệu',headers)
 }
 if(page==='list'&&section==='supplier'){
   const headers=['Mã','Nhà cung cấp','Điện thoại','Khu vực','Tổng nhập','Còn nợ','Trạng thái']
   const data=listRows(state,w,'supplier')
   const html=table([...headers,'Thao tác'],data.map(({values:v},i)=>[
     button('edit',esc(v[0]),'link',i),esc(v[1]),esc(v[2]),esc(v[3]),fmt(v[4]),fmt(v[5]),v[6],
     can('allocate')?button('allocate','Sổ nợ','link','supplier:'+v[0]):''
   ]),true)
   return showList(html,data,button('edit',icon('plus',16)+'Nhà cung cấp','primary')+create('purchase'),'Theo mã, tên hoặc điện thoại',headers)
 }
 if(page==='people'){
   const data=listRows(state,w,'people')
   const totals=new Map(data.map(r=>[r.key,r.values.slice(-2)]))
   return showList(people(totals),data,can('catalog')?button('newCustomer',icon('plus')+'Khách hàng','primary'):'','Theo mã, tên hoặc điện thoại',['Mã','Tên','Điện thoại','Hạng','Đã bán tại kho','Phải thu'])
 }
 if(!['orders','tickets','buying','delivery','shifts','transit','cashbook','returns','buybacks'].includes(page))return false
 const byId=new Map(state.events.filter(here).map(e=>[e.id,e]))
 if(page==='orders'){
   const rows=orderRows()
   return showList(orderTable(rows,byId),listRows(state,w,'orders'),salesTools(),'Theo mã đơn hoặc khách hàng',['Mã đơn','Thời gian','Khách hàng','Tổng đơn','Còn nợ','Trạng thái'])
 }
 if(page==='tickets')return showList(ticketList(),listRows(state,w,'tickets'),button('page','Bán hàng','primary','sale'))
 if(page==='buying'&&can('report'))return showList(purchaseTable(),listRows(state,w,'buying'),create('purchase')+create('opening'),'Theo phiếu hoặc nhà cung cấp',['Phiếu','Nhà cung cấp','Giá trị','Đã chi','Còn nợ'])
 if(page==='delivery'){
   const data=listRows(state,w,'delivery')
   const {headers,html}=shipmentTable(data,state.delivery.filter(here),{can,button,table,fmt})
   return showList(html,data,'','Theo mã đơn, người nhận, điện thoại, tuyến hoặc tài xế',headers)
 }
 if(page==='shifts'){
   const rows=state.shifts.filter(here)
   const id=rows.some(r=>r.actor===state.user.login&&!r.closed)?'closeShift':'openShift'
   return showList(table(['Phiếu','Người mở','Đầu ca','Theo sổ','Kiểm đếm','Ghi chú'],rows.map(r=>[r.id,esc(r.actor),fmt(r.initial),fmt(r.expected),r.closed?fmt(r.actual):'Đang mở',esc(r.note)]),true),listRows(state,w,'shifts'),create(id))
 }
 if(page==='transit'){
   const rows=state.transfers.filter(inScope)
   return showList(transferTable(rows),listRows(state,w,'transit'),create('transfer'))
 }
 const cash=page==='cashbook'
 const headers=['Phiếu','Thời gian','Nghiệp vụ','Người tạo','Chi tiết',...(cash?['Số tiền','Tiền mặt','Chuyển khoản','Thẻ']:[])]
 const records=listRows(state,w,page==='buying'?'receipts':page)
 const tools={returns:create('quickReturn')+button('page','Hóa đơn','light','orders'),buybacks:button('page','Phiếu nhập','light','buying'),cashbook:create('cash'),buying:create('purchase')}
 return showList(table(headers,records.map(r=>r.values.map((v,i)=>i===0&&cash&&byId.get(r.key)?.amount?button('printCash',esc(v),'link',r.key):i===4&&byId.has(r.key)?eventDetail(byId.get(r.key)):typeof v==='number'?displayQty(v):esc(v))),true),records,tools[page],undefined,headers)
}

function warehouse(){
 const transfers=state.transfers.filter(inScope)
 return `<section class="sheet"><div class="toolbar"><h2>Tồn kho</h2><div class="tools">${['purchase','transfer','stockDraft','count'].filter(can).map(id=>button(id,actions[id],id==='purchase'?'primary':'light')).join('')}</div></div>
 ${transfers.length?'<h3>Điều chuyển</h3>'+transferTable(transfers):''}
 ${table(['Mã','Tên hàng','Quy cách','Tại kho','Đơn vị cơ sở','Tổng kho được cấp'],state.products.map(p=>{
  const qty=state.stock[w][p.sku]
  return [p.sku,esc(p.name),p.unit==='bao'?displayQty(p.kg)+' kg/bao':p.unit,'<b class="'+(qty<=p.low?'warn':'')+'">'+displayQty(qty)+' '+p.unit+'</b>',
    displayQty(state.base[w][p.sku])+' '+(p.kg?'kg':p.unit),displayQty(Object.values(state.base).reduce((s,r)=>s+r[p.sku],0)/(p.kg||1))+' '+p.unit]
 }))}</section>
 ${state.batches.some(here)?'<section class="sheet"><h2>Tồn theo lô</h2>'+table(['Mã hàng','Nguồn','Lô','Hạn dùng','Lượng cơ sở'],state.batches.filter(here).map(l=>[esc(l.sku),l.origin||'Đầu kỳ',esc(l.lot||'Chưa phân lô'),esc(l.expiry||'—'),displayQty(l.amount)+' '+(product(l.sku).kg?'kg':product(l.sku).unit)]))+'</section>':''}
 <section class="sheet"><h2>Nhật ký giao dịch</h2>${table(['Phiếu','Thời gian','Nghiệp vụ','Người ghi','Chi tiết'],state.events.filter(here).map(e=>[
   e.id,date(e.time),actions[e.type],e.actor,eventDetail(e,true)]))}</section>`
}
function people(totals){
 return table(['Khách hàng','Liên hệ','Hạng','Giá riêng','Đã bán tại kho','Phải thu',''],state.customers.map(c=>{
   const [sales,due]=totals.get(c.id)??[0,0]
   return [button('history',esc(c.name),'link',c.id),esc(c.phone),esc(c.tier)+' ('+c.discount+'%)'+(c.points?'<small>'+displayQty(c.points)+' điểm</small>':'')+(c.qualified!=null?'<small>Đủ điều kiện '+fmt(c.qualified)+'</small>':''),Object.entries(c.prices).map(([id,v])=>id+' '+fmt(v)).join(', ')||'—',
     fmt(sales),fmt(due),(can('sell')&&c.active?button('choose','Lập đơn','light',c.id):'')+(can('allocate')?button('allocate','Sổ nợ','link','customer:'+c.id)+button('statement','Đối chiếu','link',c.id):'')+(can('creditRule')&&c.active&&c.id!=='retail'?button('creditRule','Hạn mức','link',c.id):'')]
 }))
}
let period={from:'',to:'',scope:'one'},sheet='Doanh thu'
function applyPeriod(){
 const from=$('[name=from]'),to=$('[name=to]')
 if(!from.reportValidity()||!to.reportValidity())return false
 if(from.value&&to.value&&from.value>to.value){
   notify('Ngày bắt đầu phải trước hoặc bằng ngày kết thúc.')
   return false
 }
 period={from:from.value,to:to.value,scope:$('[name=scope]').value}
 return true
}
function summary(){
 return reportData(state,period.scope==='one'?w:'',period.from,period.to)
}
function report(){
 const {sheets,revenue,cash,debtor,creditor}=summary()
 const [header,...rows]=sheets[sheet]
 const metrics=[['Doanh thu thuần',revenue],['Phải thu hiện tại',debtor],['Phải trả hiện tại',creditor],['Thu trừ chi',cash]]
 return '<section class="sheet"><div class="toolbar"><div class="tools period">'+
 select('scope','Phạm vi',{one:state.warehouses[w],all:'Tất cả kho được cấp'},period.scope)+
 field('from','Từ ngày',period.from,'type="date"',false)+field('to','Đến ngày',period.to,'type="date"',false)+
 button('apply','Áp dụng','primary')+button('todayReport','Cuối ngày hôm nay','light')+'</div><div class="tools">'+(can('exportFile')?button('export','Xuất CSV','light')+button('xlsx','Xuất Excel','light'):'')+'</div></div>'+
 '<div class="metrics">'+metrics.map(([label,n])=>row(label,fmt(n))).join('')+'</div>'+
 '<div class="tabs">'+Object.keys(sheets).map(s=>button('sheet',s,s===sheet?'primary':'light',s)).join('')+'</div>'+
 (sheet==='Lãi lỗ'?'<p>Lương và hoa hồng chỉ tính cho tháng đã chốt lương khi chọn trọn tháng và đủ các kho của chi nhánh.</p>':'')+
 (sheet==='Cuối ngày'?'<p>Nhóm theo ngày Việt Nam, kho và người ghi phiếu. Phương thức hiển thị số thu trừ chi. Tiền cọc đã tính trong dòng tiền.</p>':'')+
 table(header.map(esc),rows.map(r=>r.map(v=>typeof v==='number'?displayQty(v):esc(v))))+'</section>'+
 '<section class="sheet"><div class="toolbar"><h2>Phải trả nhà cung cấp • '+wh(w)+'</h2><div class="tools">'+(can('opening')?button('opening','Ghi nợ đầu kỳ','light'):'')+(can('cash')?button('cash','Lập phiếu thu chi','primary'):'')+'</div></div>'+
 purchaseTable()+'</section>'
}
async function exportFile(sheets,target,format='xlsx'){
 if(busy||loading||pending||!can('exportFile'))return
 busy=true
 try{
   const scope=target==='Báo cáo'&&period.scope==='all'?Object.keys(state.base):[w]
   const blob=format==='xlsx'?excel(sheets):new Blob(['\ufeff',asCSV(sheets)],{type:'text/csv;charset=utf-8'})
   await post('/export',{scope,target,format,epoch:state.epoch,version:state.version})
   download(blob,(target==='Báo cáo'?'Bao-cao-Thai-Son':target)+'.'+format)
 }catch(err){notify(err.message)}
 finally{busy=false}
}
function download(blob,name){
 const link=document.createElement('a')
 link.href=URL.createObjectURL(blob)
 link.download=name
 link.click()
 setTimeout(()=>URL.revokeObjectURL(link.href),2000)
}
function records(kind){
 return ({product:state.products,customer:state.customers.filter(c=>c.id!=='retail'),supplier:state.suppliers,
    branch:state.branchList??[],warehouse:state.locations,user:state.users,cashType:state.cashTypes??[],audit:state.audit})[kind]
}
function management(){
 const groups=can('users')?Object.keys(kindNames):['product','customer','supplier']
 if(!groups.includes(section))section='product'
 const tabs=groups.map(g=>button('section',kindNames[g],g===section?'primary':'light',g)).join('')
 const rows=records(section)
 const head='<div class="tools tabs">'+tabs+(can('policy')?button('policy','Hạng và chiết khấu','light')+button('import','Nhập Excel','light'):'')+'</div><section class="sheet">'
 if(section==='audit')return head+'<h2>Nhật ký hoạt động</h2>'+table(['Thời gian','Người thực hiện','Thao tác','Đối tượng','Chi tiết'],rows.map(r=>auditRow(state,r)),true)+'</section>'
 const title=head+'<div class="toolbar"><h2>'+kindNames[section]+'</h2>'+(section==='user'?accessFilter(state):'')+button('edit',icon('plus')+'Thêm mới','primary')+'</div>'
 const editButton=i=>button('edit','Chỉnh sửa','light',i)
 if(section==='user')return title+table(['Mã','Tên','Vai trò và kho','Quyền thao tác','Trạng thái',''],
   rows.map((r,i)=>accountRow(state,r,r.login===state.user.login?button('profile','Đổi mật khẩu','link'):editButton(i))),true)+'</section>'
 if(section==='cashType')return title+table(['Mã','Tên nhóm','Loại','Lãi lỗ','Trạng thái',''],rows.map((r,i)=>
   [r.id,esc(r.name),cashDirections[r.direction],pnlKinds[r.pnl],r.active?'Hoạt động':'Tạm ngừng',editButton(i)]),true)+'</section>'
 if(section==='branch')return title+table(['Mã','Tên chi nhánh','Kho hoạt động','Trạng thái',''],rows.map((r,i)=>{
   const count=(state.locations??[]).filter(l=>l.branch===r.id&&l.active).length
   return [String(r.id),esc(r.name),displayQty(count)+' kho',r.active?'Hoạt động':'Tạm ngừng',editButton(i)]
 }),true)+'</section>'
 return title+table(['Mã','Tên','Thông tin','Trạng thái',''],rows.map((r,i)=>{
  const info=section==='warehouse'?branchName(r.branch):
    section==='product'?[r.group,r.brand,fmt(r.price)+' / '+r.unit].filter(Boolean).join(' • '):
    [r.phone,r.area,r.owner,section==='supplier'?'Còn nợ tại kho '+fmt(sum(purchases().filter(p=>p.supplier===r.id),'due')):''].filter(Boolean).join(' • ')
  return [r.id??r.sku,esc(r.name),esc(info),r.active?'Hoạt động':'Tạm ngừng',editButton(i)]
 }),true)+'</section>'
}
function edit(kind,r={}){
 if(r.baseTier!=null)r={...r,tier:r.baseTier,discount:r.baseDiscount}
 const title=(r.rev?'Chỉnh sửa ':'Thêm ')+kindNames[kind].toLocaleLowerCase('vi')
 command=(f,form)=>({...editCommand(kind,r,f,form),type:kind==='user'?'user':kind==='warehouse'?'warehouse':kind==='branch'?'branch':kind==='cashType'?'cashType':'catalog',warehouse:w})
 show(title,'<div class="editor">'+editForm(kind,r,state.warehouses,state.branchList??[])+'</div>','Lưu thay đổi')
 if(kind==='user')rightsPanel(dialog.querySelector('form'),state,r)
}
function show(title,body,submitText){
  dialog.classList.remove('smallPaper','narrowPaper')
  dialog.innerHTML=`<form>
    <div class="toolbar"><h2 id="dialog-title" tabindex="-1">${title}</h2><button type="button" aria-label="Đóng" data-do="close">${icon('close',20)}</button></div>
    <div class="dialogBody">${body}</div>
    <p role="alert" id="error"></p>
    ${submitText?'<div class="dialogActions">'+button('cancelForm','Hủy','cancel')+'<button class="primary checkout">'+submitText+'</button></div>':''}
  </form>`
  dialog.querySelectorAll('[data-integer]').forEach(validateInteger)
  if(!dialog.open)dialog.showModal()
  dialog.scrollTop=0
  $('#dialog-title').focus({preventScroll:true})
}

// A second modal preserves a partially filled form until the user decides.
function confirmChange(title,message,action){
  const owner=state
  const prompt=document.createElement('dialog')
  prompt.className='confirmChange'
  prompt.setAttribute('aria-labelledby','confirmTitle')
  prompt.setAttribute('aria-describedby','confirmDetail')
  prompt.innerHTML=`<form method="dialog">
    <div class="toolbar"><h2 id="confirmTitle">${esc(title)}</h2></div>
    <div class="dialogBody" id="confirmDetail">${esc(message)}</div>
    <div class="dialogActions"><button autofocus value="cancel">Hủy</button><button class="danger" value="yes">${esc(action)}</button></div>
  </form>`
  document.body.append(prompt)
  return new Promise(resolve=>{
    prompt.onclose=()=>{
      prompt.remove()
      resolve(prompt.returnValue==='yes'&&state===owner&&!busy&&!pending&&!loading)
    }
    prompt.showModal()
  })
}
// Slip documents use the saved layout for the chosen paper.
let slipPaper=localStorage.getItem('ts.slipPaper')||'A4'
let slipOpen=null
const shopInfo=()=>({name:'Thái Sơn',address:'',phone:'',note:'',...(state.settings?.shop??{})})
function openSlip(kind,title,model){
 slipOpen={kind,model:{...model,kind,shop:shopInfo(),mark}}
 show(title,slipControls(slipPaper,can('setting'),button)+'<div class="slipHost">'+renderSlip(slipOpen.model,layoutFor(state.settings,kind,slipPaper),slipPaper)+'</div>')
}
function refreshSlip(){
 const host=dialog.querySelector('.slipHost')
 if(host&&slipOpen)host.innerHTML=renderSlip(slipOpen.model,layoutFor(state.settings,slipOpen.kind,slipPaper),slipPaper)
}
const qtyText=(qty,unit)=>displayQty(qty)+' '+esc(unit)
function preview(o,title,source=state){
 const item=sku=>source.products.find(p=>p.sku===sku)
 const original=source.events.find(e=>e.id===o.id)
 const facts=receiptFacts(o,original)
 const stamp=facts.time?date(facts.time):o.id?'Chưa rõ thời điểm lập':date(new Date())
 const kind=o.supplier?'purchase':['quote','reserve'].includes(o.kind)?o.kind:o.id?'sale':'quote'
 const party=o.supplier?source.suppliers?.find(s=>s.id===o.supplier):buyer(o.customer)
 const lines=o.lines.map(l=>({name:esc(l.name??item(l.sku)?.name??l.sku),qty:qtyText(l.qty,l.unit),price:l.price,amount:l.subtotal,
   detail:esc([l.sku,l.policy,l.lot,l.expiry].filter(Boolean).join(' • '))}))
 const credits=(o.credits??[]).map(c=>'<hr><h4>Phiếu trả '+c.id+' · '+date(c.time)+'</h4>'+
   c.items.map(l=>'<div class="pair"><span>'+esc(l.sku)+' • '+qtyText(l.qty,l.unit)+'</span><strong>'+fmt(l.value)+'</strong></div>').join('')+
   row('Cấn trừ nợ',fmt(c.credit-c.refund))+row('Hoàn tiền',fmt(c.refund))+button('printReturn','In phiếu trả','link',o.id+'|'+c.id))
 const totals=[
   o.fee?['Chi phí nhập',fmt(o.fee)]:null,['Tổng ban đầu',fmt(o.total),'due'],facts.status?['Trạng thái',esc(facts.status)]:null,
   facts.deposit===undefined?null:[facts.ticket?'Cọc ban đầu':'Cọc đã tính',fmt(facts.deposit)],
   facts.collected===undefined?null:['Thu lúc bán',fmt(facts.collected)],...(facts.collected===undefined?[]:facts.methods.map(([label,value])=>[label,fmt(value),'methodRow'])),
   facts.remaining!==undefined?['Còn lại theo phiếu',fmt(facts.remaining),'due']:null,
   ...(o.id&&!facts.ticket?[[o.supplier?'Đã trả':'Tổng đã thu',fmt(o.paid)],...credits,
     ...(o.credited?[['Tổng hàng trả',fmt(o.credited)],['Đã hoàn',fmt(o.refunded)],['Sau trả hàng',fmt(o.net)]]:[])]:[]),
   original?.exception?['Duyệt ngoại lệ',esc(original.actor+' · '+original.exception.reason),'internalNote']:null]
 const owed=source===state&&!o.supplier&&o.customer&&o.customer!=='retail'?orderRows().filter(x=>x.customer===o.customer).reduce((n,x)=>n+(x.due||0),0):null
 const debt=[o.id&&!facts.ticket?['Còn nợ phiếu này',fmt(o.due),'due']:null,o.dueDate?['Hạn thanh toán',esc(o.dueDate)]:null,
   owed!==null&&o.id?['Tổng nợ hiện tại của khách',fmt(owed)]:null]
 const toPay=source===state?(kind==='sale'?o.due:kind==='reserve'?(facts.remaining??0):0):0
 const whName=id=>esc(source.warehouses?.[id]??state.warehouses?.[id]??id)
 const qr=transferQr(state.settings,source.branches?.[o.warehouse??w]??state.branches[o.warehouse??w],toPay,(o.id||'')+' THAI SON')
 openSlip(kind,title,{title:printKinds[kind],priced:true,lines,totals,debt,qr,
   meta:[['Số phiếu',esc(o.id||'Chưa lưu')],['Thời gian',stamp],['Kho',whName(o.warehouse??w)],original?['Người lập',esc(original.actor)]:null],
   party:[[o.supplier?'Nhà cung cấp':'Khách hàng',esc(o.name??party?.name??'')],party?.phone?['Điện thoại',esc(party.phone)]:null],
   signatures:['Người lập phiếu',o.supplier?'Nhà cung cấp':'Khách hàng']})
}
// Return, transfer, receipt and payment slips.
function printReturn(orderId,creditId){
 const src=currentArchive()?.orders.some(x=>x.id===orderId)?archiveSource(state):state
 const o=(src===state?orderRows():src.orders).find(x=>x.id===orderId),c=o.credits.find(x=>x.id===creditId)
 const whName=id=>esc(src.warehouses?.[id]??state.warehouses?.[id]??id)
 openSlip('return','Phiếu trả '+c.id,{title:printKinds.return,priced:true,
   lines:c.items.map(l=>({name:esc(product(l.sku)?.name??l.sku),qty:qtyText(l.qty,l.unit),amount:l.value,detail:esc(l.sku)})),
   totals:[['Tổng hàng trả',fmt(c.credit),'due'],['Cấn trừ nợ',fmt(c.credit-c.refund)],['Hoàn tiền',fmt(c.refund)]],debt:[['Còn nợ hóa đơn',fmt(o.due)]],qr:null,
   meta:[['Số phiếu',esc(c.id)],['Hóa đơn gốc',esc(o.id)],['Thời gian',date(c.time)],['Kho',whName(o.warehouse)]],
   party:[['Khách hàng',esc(o.name)]],signatures:['Người lập phiếu','Khách hàng']})
}
function printTransfer(id,source=state){
 const t=source.transfers.find(x=>x.id===id),e=source.events.find(x=>x.id===id)
 const whName=x=>esc(source.warehouses?.[x]??state.warehouses?.[x]??x)
 openSlip('transfer','Phiếu chuyển '+id,{title:printKinds.transfer,priced:false,
   lines:[{name:esc(product(t.sku)?.name??t.sku),qty:qtyText(t.qty,t.unit),detail:esc(t.sku)}],totals:[],debt:[],qr:null,
   meta:[['Số phiếu',esc(id)],['Thời gian',e?date(e.time):''],['Từ kho',whName(t.warehouse)],['Đến kho',whName(t.to)]],
   party:[['Trạng thái',t.received?'Đã nhận':t.cancelled?'Đã nhận '+displayQty(t.accepted)+', hủy phần còn lại':'Đang chuyển']],
   signatures:['Người xuất kho','Người nhận hàng']})
}
function printCash(id,source=state){
 const e=source.events.find(x=>x.id===id)
 const group=e.type==='cash'?source.cashTypes?.find(t=>t.id===e.category)?.name??'Chưa phân loại':actions[e.type]??e.type
 const whName=x=>esc(source.warehouses?.[x]??state.warehouses?.[x]??x)
 const incoming=e.amount>0
 openSlip('cash',(incoming?'Phiếu thu ':'Phiếu chi ')+id,{title:incoming?'Phiếu thu':'Phiếu chi',priced:false,lines:[],qr:null,debt:[],
   totals:[['Số tiền',fmt(Math.abs(e.amount)),'due'],e.bank?['Chuyển khoản',fmt(Math.abs(e.bank))]:null,e.card?['Thẻ',fmt(Math.abs(e.card))]:null,
     ['Tiền mặt',fmt(Math.abs(e.cash??e.amount))]],
   meta:[['Số phiếu',esc(id)],['Thời gian',date(e.time)],['Kho',whName(e.warehouse)],['Người lập',esc(e.actor)]],
   party:[['Nội dung',esc(group)],e.reason?['Diễn giải',esc(e.reason)]:null,e.ref?['Tham chiếu',esc(e.ref)]:null],
   signatures:['Người lập phiếu',incoming?'Người nộp tiền':'Người nhận tiền']})
}
// Sample document for the layout designer preview.
function sampleSlip(kind,source,markHtml){
 const lines=[{name:'Phân NPK 16-16-8',qty:'2 bao',price:460000,amount:920000,detail:'NPK16'},{name:'Thuốc trừ sâu sinh học',qty:'3 chai',price:85000,amount:255000,detail:'TS01'}]
 return {kind,title:printKinds[kind],shop:shopInfo(),mark:markHtml,priced:kind!=='transfer',lines:kind==='cash'?[]:kind==='transfer'?lines.map(({price,amount,...l})=>l):lines,
   meta:[['Số phiếu','TS000123'],['Thời gian',date(new Date())],['Kho',wh(w)]],party:[[kind==='purchase'?'Nhà cung cấp':kind==='cash'?'Nội dung':'Khách hàng','Đại lý Minh Phát'],['Điện thoại','0900 000 000']],
   totals:[['Tổng tiền',fmt(1175000),'due'],['Đã thu',fmt(675000)]],debt:[['Còn nợ phiếu này',fmt(500000),'due']],
   qr:transferQr(source.settings,source.branches[w],500000,'TS000123 THAI SON'),signatures:['Người lập phiếu','Khách hàng']}
}
function tierFields(t={name:'',min:'',rate:0,groups:{}}){
 const groups=[...new Set([...state.products.map(p=>p.group),...Object.keys(t.groups)])]
 return '<fieldset class="tierFields"><legend>Hạng khách hàng</legend><div class="editor">'+
 field('name','Tên hạng',t.name)+numeric('min','Doanh số từ (₫)',t.min)+numeric('rate','Giảm chung (%)',t.rate,0,99)+
 button('removeTier','Bỏ hạng','link')+'</div><details><summary>Giảm theo nhóm hàng • '+displayQty(Object.keys(t.groups).length)+'</summary>'+
 '<div class="editor">'+groups.map(g=>'<label>'+esc(g)+' (%)<input '+integerAttrs(Object.hasOwn(t.groups,g)?t.groups[g]:'',0,99)+' placeholder="Theo hạng" data-rate="'+esc(g)+'"></label>').join('')+'</div></details></fieldset>'
}
function settings(){
 const p=state.policy
 const tiers=p.tiers.length?p.tiers:[{name:'Thường',min:0,rate:0,groups:{}}]
 show('Hạng và chiết khấu','<div class="editor">'+select('active','Xét hạng',{off:'Theo hồ sơ khách',on:'Tự động theo doanh số'},p.active?'on':'off')+
 numeric('months','Số tháng xét gần nhất',p.months,1,60)+'</div><p>Chỉ tính đơn đã tất toán sau trả hàng, trên toàn công ty. Giá riêng ưu tiên cao nhất. Giảm theo nhóm thay cho giảm chung.</p>'+
 '<div id="tiers">'+tiers.map(tierFields).join('')+'</div>'+button('addTier','+ Thêm hạng','light')+
 '<h3>Giới hạn giảm thủ công (%)</h3><div class="editor">'+['cashier','admin'].map(r=>numeric(r,roles[r],p.limits[r],0,99)).join('')+'</div><p>Đặt 0 để khóa. Mức giảm thay thế ưu đãi hạng và cần lý do.</p>','Lưu chính sách')
 command=f=>({type:'policy',warehouse:w,rev:p.rev,active:f.active==='on',months:+f.months,limits:{cashier:+f.cashier,admin:+f.admin},
  tiers:[...dialog.querySelectorAll('.tierFields')].map(el=>({
   name:el.querySelector('[name=name]').value,min:readInteger(el.querySelector('[name=min]')),rate:readInteger(el.querySelector('[name=rate]')),
   groups:Object.fromEntries([...el.querySelectorAll('[data-rate]')].filter(i=>i.value!=='').map(i=>[i.dataset.rate,readInteger(i)]))
  }))})
}
function importFile(){
 show('Nhập dữ liệu đầu kỳ','<p>Kho nhận • '+wh(w)+'</p>'+button('template','Tải mẫu Excel có ví dụ','light')+
 '<p>Thay các dòng mẫu bằng dữ liệu cần nhập. Khai báo hàng và đối tác trước tồn, nợ và giá riêng. Dùng một trang tính, tối đa 500 dòng và 2 MB.</p><label>Tệp Excel<input type="file" accept=".xlsx" id="xlsx" required></label><div id="counts" role="status"></div>','Xác nhận nhập')
 const file=$('#xlsx'),submit=dialog.querySelector('button.checkout'),counts=$('#counts')
 submit.disabled=true
 let checked=null,generation=0
 command=()=>{
   if(!checked)throw Error('Chưa kiểm tra xong tệp.')
   return checked
 }
 file.onchange=async()=>{
   const n=++generation
   submit.disabled=true
   checked=null
   $('#error').textContent=''
   counts.textContent='Đang kiểm tra…'
   try{
     const request={type:'import',version:state.version,warehouse:w,epoch:state.epoch,key:crypto.randomUUID(),rows:await readTemplate(file.files[0],columns)}
     const result=await post('/import/check',request)
     if(n!==generation||!file.isConnected)return
     const labels={HANG:'Hàng hóa',KH:'Khách hàng',NCC:'Nhà cung cấp',TON:'Tồn đầu',NO_KH:'Phải thu',NO_NCC:'Phải trả',GIA:'Giá riêng'}
     counts.innerHTML='<p>Hợp lệ • Chưa ghi dữ liệu</p>'+Object.entries(result.counts).map(([k,v])=>row(labels[k],displayQty(v))).join('')
     checked=request
     submit.disabled=false
   }catch(err){
     if(n!==generation||!file.isConnected)return
     counts.textContent=''
     $('#error').textContent=err.message
   }
 }
}
function returnForm(order,html){
 const supplier=!!order.supplier
 const remaining=order.lines.filter(l=>l.qty>l.returnedQty)
 show(supplier?'Trả hàng nhập':'Trả hàng',html+(supplier?'<p>Xuất trả theo lô nhập. Cấn nợ nhà cung cấp trước, giữ chi phí nhập ban đầu.</p>':'<p>Nhập số lượng thực nhận tại kho gốc. Phần trả được trừ nợ trước khi hoàn tiền.</p>')+
 remaining.map((l,i)=>numeric('qty'+i,esc(l.name)+' • còn '+displayQty(l.qty-l.returnedQty)+' '+esc(l.unit),0,0,l.qty-l.returnedQty)).join('')+
 button('allItems','Chọn tất cả','light')+'<div id="refund" role="status"></div>','Xác nhận trả hàng')
 const inputs=[...dialog.querySelectorAll('input')]
 const items=()=>remaining.map((l,i)=>({sku:l.sku,qty:readInteger(inputs[i])})).filter(l=>l.qty!==0)
 const calculate=()=>{
   const submit=dialog.querySelector('button.checkout')
   try{
     const {credit,refund}=returnPlan(order,items())
     $('#refund').innerHTML=row('Giá trị trả',fmt(credit))+row('Dư nợ còn lại',fmt(Math.max(0,order.due-credit)))+row(supplier?'Nhận lại từ NCC':'Hoàn cho khách',fmt(refund),'due')
     submit.disabled=false
   }catch(err){$('#refund').textContent=err.message;submit.disabled=true}
 }
 inputs.forEach(el=>el.oninput=calculate)
 dialog.querySelector('[data-do=allItems]').onclick=()=>{inputs.forEach(el=>setInteger(el,el.dataset.max));calculate()}
 calculate()
 command=()=>({type:supplier?'supplierReturn':'return',warehouse:w,ref:order.id,before:order.credited,due:order.due,items:items(),refund:returnPlan(order,items()).refund})
}
let command
const stockItem=()=>select('sku','Sản phẩm',Object.fromEntries(state.products.filter(p=>p.active).map(p=>[p.sku,p.sku+' • '+p.name+' (tồn '+displayQty(state.stock[w][p.sku])+' '+p.unit+')'])))+
 '<div class="unitField"></div>'
function purchaseLine(){
 return '<fieldset class="purchaseLine"><legend>Hàng nhập</legend>'+stockItem()+numeric('qty','Số lượng',1,1,10000000)+numeric('cost','Giá nhập / đơn vị (₫)','',1,100000000)+field('lot','Lô','','',false)+field('expiry','Hạn dùng','','type="date"',false)+button('removeLine','Bỏ dòng','link')+'</fieldset>'
}
function syncItem(container){
 const p=product(container.querySelector('[name=sku]').value)
 if(!p)return
 container.querySelector('.unitField').innerHTML=select('unit','Đơn vị',unitOptions(p),p.unit)
 const cost=container.querySelector('[name=cost]')
 if(cost)setInteger(cost,p.cost||'')
}
function cartRows(){
 return lines().map(({sku,qty,unit,price})=>({sku,qty,unit,price,...manuals[sku],rev:product(sku).rev}))
}
function payForm(){
 const amount=total(),deposit=ticket?.deposit??0,c=buyer(customer)
 if(ticket&&ticket.total!==amount)return notify('Giá đã thay đổi. Hủy phiếu cũ và lập lại để đối chiếu cọc.')
 if(lines().some(l=>l.qty>available(product(l.sku),l.unit)))return notify('Đơn vượt tồn kho. Giảm số lượng hoặc đổi đơn vị.')
 const quick=mode==='quick'&&!narrow.matches
 const method=quick?$('#quickMethod').value:'cash'
 const tender=quick&&method==='cash'?$('#tender'):null
 if(tender&&!tender.checkValidity()){
   query='';$('#query').value='';catalog();tender.reportValidity();return
 }
 const credit=exposure(state,w,customer)
 const allowOverride=!!credit.rule&&can('overrideCredit')
 const due=amount-deposit
 const paid=tender?.value?Math.min(readInteger(tender),due):due
 const extras=!ticket&&lines().length===1&&lines()[0].policy==='Giá lẻ'
 const choices=[['cash','cash','Tiền mặt'],['bank','bank','Chuyển khoản'],['card','card','Thẻ'],['mix','grid','Kết hợp']]
 const items=lines()
 const goods=items.length===1?displayQty(items[0].qty)+' '+esc(items[0].unit):displayQty(items.length)+' mã'
 const creditHtml=credit.rule?.active||credit.late?'<section class="creditPanel">'+row('Nợ hiện tại',fmt(credit.balance))+row('Hạn mức',credit.rule?.active?fmt(credit.rule.limit):'Không áp dụng')+row('Quá hạn',fmt(credit.late))+
 '<div id="creditAlert" hidden><p class="warn" role="alert"></p>'+(allowOverride?field('exception','Lý do duyệt ngoại lệ cho lần bán này','','',false):'')+'</div></section>':''
 show('Thanh toán',`<div class="payLayout">
   <section class="tender">
    <h3>Phương thức thu</h3>
    <div class="payModes" role="group" aria-label="Phương thức thu">${choices.map(([id,svg,label])=>
      `<button type="button" data-method="${id}" aria-pressed="${method===id}">${icon(svg,20)}${label}${icon('check',15)}</button>`).join('')}</div>
    <div class="paidHead"><label for="paidNow">Khách trả lần này (₫)</label><button type="button" class="link" id="fillDue">Thu đủ</button></div>
    <input ${integerAttrs(paid,0,due)} id="paidNow" name="paid" required aria-describedby="payProblem">
    <div id="splitFields" hidden>${numeric('bank','Chuyển khoản (₫)',0,0,amount)}${numeric('card','Thẻ (₫)',0,0,amount)}</div>
    <p id="payProblem" role="alert"></p>
    <div id="cashPart"></div>
    ${extras?'<details><summary>Voucher và điểm · '+displayQty(c.points||0)+' điểm</summary>'+field('voucher','Mã voucher','','',false)+numeric('value','Giá trị ghi trên voucher (₫)',0,0,amount-1)+numeric('points','Số điểm sử dụng',0,0,Math.max(0,c.points||0))+'</details>':''}
    ${can('deliver')?'<details'+(mode==='ship'?' open':'')+'><summary>Giao hàng</summary>'+field('address','Địa chỉ giao hàng',mode==='ship'?shippingAddress:'','',mode==='ship')+'</details>':''}
   </section>
   <section class="saleRecap">
    <div class="clientName">${icon('user',24)}<div><b>${esc(c.name)}</b><small>${esc(state.warehouses[w])} · Hóa đơn ${desk.index+1}</small></div></div>
    ${row('Tiền hàng · '+goods,fmt(amount))}${row('Đã đặt cọc',fmt(deposit))}
    <div id="target"></div><div id="payInfo" aria-live="polite"></div>${creditHtml}
   </section>
 </div>`,'Xác nhận bán hàng')
 const form=dialog.querySelector('form')
 form.querySelector('.dialogActions').before($('#payProblem'))
 let selected=method
 const {paid:paidInput,bank,card}=form.elements
 const net=f=>amount-Number(f.points||0)*1000-Number(f.value||0)
 const compute=(f)=>{
   if(selected!=='mix' && (+f.bank!==(selected==='bank'?+f.paid:0) || +f.card!==(selected==='card'?+f.paid:0)))throw Error('Kiểm tra lại phương thức thu.')
   if(mode==='ship'&&!f.address.trim())throw Error('Cần nhập địa chỉ giao hàng.')
   const voucher=f.voucher?.trim().toUpperCase()||'',points=Number(f.points||0),value=Number(f.value||0)
   if(!!voucher!==!!value||points&&value)throw Error('Nhập cả mã và giá trị voucher hoặc dùng điểm.')
   const sum=net(f),paid=+f.paid+deposit,cash=+f.paid-f.bank-f.card
   if(sum<=0||paid>sum||cash<0)throw Error('Kiểm tra lại ưu đãi và số tiền từng phương thức.')
   const exception=credit.exceeds(sum-paid)&&allowOverride?{rev:credit.rule.rev,before:credit.balance,reason:f.exception?.trim()}:undefined
   return {type:'sell',exception,customer,customerRev:c.rev,tier:c.tier,policyRev:state.policy.rev,warehouse:w,ticket:ticket?.id,lines:cartRows(),total:sum,paid,bank:+f.bank,card:+f.card,address:f.address?.trim()??'',voucher,points}
 }
 const update=()=>{
   if(selected!=='mix'){
     setInteger(bank,selected==='bank'?paidInput.value:0)
     setInteger(card,selected==='card'?paidInput.value:0)
   }
   const f=Object.fromEntries(readForm(form))
   const sum=net(f),received=Number(f.paid)
   const submit=form.querySelector('button.checkout')
   const blocked=credit.exceeds(sum-deposit-received)
   if($('#creditAlert')){
     $('#creditAlert').hidden=!blocked
     $('#creditAlert p').textContent=(credit.late?'Còn nợ quá hạn. ':'Vượt hạn mức. ')+(allowOverride?'Duyệt ngoại lệ cần lý do.':'Thu đủ hoặc lưu báo giá để Giám đốc kiểm tra.')
     if(allowOverride)form.elements.exception.required=blocked
   }
   const invalidBenefit=sum<deposit||sum<=0||!Number.isSafeInteger(sum)||sum>amount||
     !!form.querySelector('input[name=value]:invalid,input[name=points]:invalid')
   $('#target').innerHTML=invalidBenefit?'':(amount!==sum?row('Giảm thêm',fmt(amount-sum)):'')+row('Cần thu',fmt(sum-deposit),'due')
   $('#fillDue').disabled=invalidBenefit
   submit.disabled=true
   submit.textContent=blocked&&allowOverride?'Duyệt ngoại lệ và xác nhận bán':'Xác nhận bán'
   $('#payProblem').textContent=''
   $('#cashPart').replaceChildren()
   $('#payInfo').replaceChildren()
   try{
     if(invalidBenefit)throw Error('Kiểm tra lại giá trị voucher hoặc số điểm sử dụng.')
     if(!paidInput.validity.valid||received>sum-deposit)throw Error('Nhập số tiền nguyên từ 0 đến '+fmt(Math.max(0,sum-deposit))+'.')
     if(!bank.validity.valid||!card.validity.valid)throw Error('Kiểm tra số tiền chuyển khoản và thẻ. Chỉ nhập số nguyên từ 0 đến '+fmt(amount)+'.')
     const excess=Number(f.bank)+Number(f.card)-received
     if(excess>0)throw Error('Chuyển khoản và thẻ vượt số khách trả '+fmt(excess)+'. Tổng không được vượt '+fmt(received)+'.')
     const v=compute(f)
     const debt=v.total-v.paid
     $('#cashPart').innerHTML=row(selected==='mix'?'Tiền mặt còn lại':choices.find(([id])=>id===selected)[2],fmt(selected==='mix'?received-v.bank-v.card:received))+
       (tender?.value&&received===paid&&!v.bank&&!v.card?row('Tiền thừa trả khách',fmt(readInteger(tender)-paid)):'')
     $('#payInfo').innerHTML=row('Khách trả lần này',fmt(received))+row('Còn nợ',fmt(debt),debt?'balance':'settled')+(customer==='retail'&&debt?'<p class="warn">Nên chọn khách có hồ sơ để đối chiếu nợ.</p>':'')
     const qr=v.bank>0?transferQr(state.settings,state.branches[w],v.bank,'THAI SON '+desk.bills[desk.index].key.slice(0,8)):null
     if(qr)$('#payInfo').insertAdjacentHTML('beforeend','<div class="payQr">'+qr.svg+'<div><b>Khách quét mã để chuyển '+fmt(qr.amount)+'</b><span>'+esc(qr.bank)+' · '+esc(qr.account)+'</span><span>'+esc(qr.holder)+'</span><span>Nội dung: '+esc(qr.note)+'</span><small>Xác nhận bán sau khi đã thấy tiền vào tài khoản.</small></div></div>')
     if(received===0 && debt>0)submit.textContent+=' chịu'
     else submit.textContent+=received===0 && deposit>0?' · Đã cọc đủ':' · Thu '+fmt(received)
     submit.disabled=blocked&&!allowOverride
   }catch(e){$('#payProblem').textContent=e.message}
 }
 form.querySelectorAll('[data-method]').forEach(btn=>btn.onclick=()=>{
   if(selected===btn.dataset.method)return
   selected=btn.dataset.method
   for(const choice of form.querySelectorAll('[data-method]'))choice.setAttribute('aria-pressed',String(choice===btn))
   $('#splitFields').hidden=selected!=='mix'
   setInteger(bank,0);setInteger(card,0)
   update()
 })
 $('#fillDue').onclick=()=>{
   setInteger(paidInput,net(Object.fromEntries(readForm(form)))-deposit)
   update()
 }
 form.oninput=()=>{$('#error').textContent='';update()}
 update()
 command=f=>{
   const v=compute(f)
   if(credit.exceeds(v.total-v.paid)&&!v.exception?.reason)throw Error('Cần Giám đốc duyệt và ghi lý do.')
   return v
 }
}
function ticketList(){
 return table(['Phiếu','Loại','Khách hàng','Tổng đơn','Đã cọc','Xử lý'],state.tickets.filter(here).map(t=>[
 button('ticketDetail',t.id,'link',t.id),t.kind==='quote'?'Báo giá':'Đặt hàng',esc(t.name),fmt(t.total),fmt(t.deposit),
 t.cancelled?'Đã hủy':t.closed?'Đã bán • '+t.closed:button('convert','Lập đơn bán','light',t.id)+(can('cancelTicket')?button('cancelTicket','Hủy','link',t.id):'')]),true)
}
function salesTools(){
 const shift=state.shifts.find(s=>here(s)&&s.actor===state.user.login&&!s.closed)
 const id=shift?'closeShift':'openShift'
 return '<div class="tools">'+(can(id)?button(id,names[id],'light'):'')+(can('quickReturn')?button('quickReturn','Trả nhanh','light'):'')+ (can('sell')?button('page','Bán hàng','primary','sale'):'')+'</div>'
}
function priceTools(){
 return '<section class="sheet"><div class="toolbar"><h2>Giá và khuyến mại</h2><div class="tools">'+button('enablePoints',state.pointsEnabled?'Tích điểm • đang bật':'Tích điểm • đang tắt','light')+button('voucher','Tạo voucher','light')+button('special','Giá chi nhánh','primary')+'</div></div>'+
 table(['Hàng hóa','Chi nhánh','Từ','Đến','Giá',''],state.specials.map(r=>[esc(r.sku),esc(branchName(r.branch)),r.start,r.end,fmt(r.price),button('cancelSpecial','Dừng','link',r.id)]))+
 table(['Mã voucher','Giá trị','Hạn dùng','Đã dùng'],state.voucherList.map(v=>[esc(v.code),fmt(v.amount),v.expiry,v.used||'—']))+'</section>'
}
function openForm(id,ref) {
 const head='<p>'+wh(w)+'</p>'
 const base={type:id,warehouse:w}
 let html='',title=actions[id],confirm='Xác nhận'
 if(['purchase','transfer','count'].includes(id)&&!state.products.some(p=>p.active))return notify('Cần thêm hàng hóa trước.')
 if(id==='checkout'){
   if(!units())return
   const invalid=$('[data-qty][data-restored]')
   if(invalid){
     if(narrow.matches){mobileCart=true;syncMobile()}
     delete invalid.dataset.restored
     invalid.focus()
     notify('Đã khôi phục số lượng cũ. Kiểm tra lại trước khi thanh toán.')
     return
   }
   return payForm()
 }else if(names[id]&&id!=='supplierReturn'){
   const form=tradeForm(id,ref,{state,w,product,buyer,fmt,row,stockItem,wh,lines,total,customer,cartRows,button,table})
   html=head+form.body;confirm=form.submit;command=form.command
 }else if(id==='purchase'){
   if(!state.suppliers.some(s=>s.active))return notify('Thêm nhà cung cấp trong Mua hàng → Nhà cung cấp.')
   html=head+select('supplier','Nhà cung cấp',activeData(state.suppliers))+'<div id="purchaseLines">'+purchaseLine()+'</div>'+
     button('addLine','Thêm dòng hàng','light')+numeric('fee','Chi phí nhập (₫)',0)+
     (can('pay')?numeric('paid','Đã trả nhà cung cấp (₫)',0):'<input type="hidden" name="paid" value="0"><p>Kế toán sẽ ghi nhận khoản thanh toán.</p>')+'<p id="bill" aria-live="polite"></p>'
   command=(f,data)=>({...base,lines:data.getAll('sku').map((sku,i)=>({
     sku,unit:data.getAll('unit')[i],qty:Number(data.getAll('qty')[i]),cost:Number(data.getAll('cost')[i]),lot:data.getAll('lot')[i],expiry:data.getAll('expiry')[i]
   })),supplier:f.supplier,fee:Number(f.fee),paid:Number(f.paid)})
 }else if(id==='transfer'){
   const destinations=Object.fromEntries(Object.entries(state.warehouses).filter(([key])=>key!==w))
   if(!Object.keys(destinations).length)return notify('Cần thêm kho nhận tại Thiết lập → Kho và chi nhánh.')
   html=row('Xuất từ',wh(w))+select('to','Chuyển đến',destinations)+stockItem()+numeric('qty','Số lượng',1,1,10000000)+field('lot','Lô cụ thể (để trống để ưu tiên hạn gần)','','',false)
   command=f=>({...base,sku:f.sku,qty:Number(f.qty),unit:f.unit,to:f.to,lot:f.lot})
   confirm='Xác nhận xuất kho'
 }else if(id==='count'){
   html=head+stockItem()+numeric('qty','Tồn thực tế','',0,10000000)+field('reason','Lý do')
   command=f=>({...base,version:state.version,sku:f.sku,unit:f.unit,before:state.base[w][f.sku]/factors(product(f.sku))[f.unit],qty:Number(f.qty),reason:f.reason})
 }else if(id==='receive'){
   const t=state.transfers.find(t=>t.id===ref)
   html=head+row('Phiếu chuyển',ref)+row(esc(product(t.sku).name),displayQty(t.qty)+' '+t.unit)
   html+=numeric('qty','Số thực nhận',t.qty-t.accepted,1,t.qty-t.accepted)+field('reason','Lý do nhận thiếu','','',false)+'<p>Phần thiếu vẫn trên đường. Hàng thừa phải lập phiếu xuất bổ sung tại kho nguồn.</p>'
   command=f=>({...base,ref,qty:+f.qty,before:t.accepted,reason:f.reason})
   confirm='Xác nhận số thực nhận'
 }else if(id==='opening'){
   const choices={}
   for(const p of [...state.customers,...state.suppliers])if(p.active&&p.id!=='retail')choices[p.kind+':'+p.id]=(p.kind==='customer'?'Phải thu':'Phải trả')+' • '+p.id+' • '+p.name
   if(!Object.keys(choices).length)return notify('Hãy thêm khách hàng hoặc nhà cung cấp trước.')
   html=head+select('party','Đối tác',choices)+numeric('total','Nợ đầu kỳ (₫)','',1)+'<p>Chỉ ghi một lần cho mỗi đối tác tại kho này, trước giao dịch đầu tiên.</p>'
   command=f=>({...base,kind:f.party.split(':')[0],partner:f.party.split(':')[1],total:Number(f.total)})
 }else if(id==='cash'){
   const types=(state.cashTypes??[]).filter(t=>t.active&&!t.system)
   const choices=Object.fromEntries(types.map(t=>[t.id,(t.direction==='in'?'Thu · ':'Chi · ')+t.name]))
   html=head+select('category','Nhóm thu chi',choices,'OUT_OTHER')+numeric('paid','Số tiền (₫)','',1)+field('reason','Nội dung')+'<p>Phiếu độc lập không thay đổi dư nợ theo đơn.</p>'
   command=f=>({...base,direction:types.find(t=>t.id===f.category).direction,category:f.category,paid:Number(f.paid),reason:f.reason})
 }else if(id==='collect'||id==='pay'||id==='return'||id==='supplierReturn'){
   const order=(['pay','supplierReturn'].includes(id)?purchases():orderRows()).find(o=>o.id===ref)
   html=head+row('Phiếu',ref)+row('Đối tác',esc(order.name))+row('Còn nợ',fmt(order.due))
   if(id==='return'||id==='supplierReturn'){
     return returnForm(order,html)
   }else{
     html+=numeric('paid','Số tiền (₫)',order.due,1,order.due)
     command=f=>({...base,ref,paid:Number(f.paid),before:order.due})
   }
 }else return
 const submitLabel={purchase:'Ghi phiếu nhập',count:'Cập nhật tồn',opening:'Ghi nợ đầu kỳ',cash:'Ghi phiếu',collect:'Xác nhận thu nợ',pay:'Xác nhận trả nợ',quickReturn:'Xác nhận hoàn tiền',special:'Lưu giá',voucher:'Tạo voucher',allocate:'Phân bổ công nợ',exchange:'Xác nhận đổi hàng'}
 show(title,html,confirm==='Xác nhận'?submitLabel[id]??confirm:confirm)
 if(id==='purchase')dialog.querySelector('.dialogActions').prepend($('#bill'))
 if(id==='exchange'){
   const form=dialog.querySelector('form')
   form.oninput=()=>{
     try{
       const v=command(Object.fromEntries(readForm(form)))
       const delta=v.replacement.total-v.back.refund
       $('#difference').innerHTML=row('Hoàn sau cấn nợ',fmt(v.back.refund))+row('Đơn mới',fmt(v.replacement.total))+row(delta<0?'Chi lại khách':'Thu thêm tiền mặt',fmt(Math.abs(delta)),'due')
     }catch(e){$('#difference').textContent=e.message}
   }
   form.oninput()
 }
 if(dialog.querySelector('.unitField'))syncItem(dialog)
 bill()
}
function bill(){
 if(!dialog.open||!$('#bill'))return
 if([...dialog.querySelectorAll('[data-integer]:invalid')].some(el=>el.value!=='')){
   $('#bill').textContent='Kiểm tra số lượng và số tiền nhập.'
   return
 }
 const f=readForm(dialog.querySelector('form'))
 const total=Number(f.get('fee'))+f.getAll('qty').reduce((s,q,i)=>s+Number(q)*Number(f.getAll('cost')[i]),0)
 $('#bill').textContent='Tổng '+fmt(total)+' • Còn phải trả '+fmt(total-Number(f.get('paid')))
}
async function save(){
 if(busy || !pending)return
 busy=true
 const enabled=dialog.querySelectorAll('button:enabled,input:enabled,select:enabled,textarea:enabled')
 enabled.forEach(el=>el.disabled=true)
 try{
   const r=await fetch(JSON.parse(pending).type==='import'?'/import/save':'/action',{method:'POST',headers:{'X-Actor':state.user.login,'Content-Type':'application/json'},body:pending,signal:AbortSignal.timeout(8000)})
   const data=await r.json()
   if(r.status>=500)throw Error()
   if(!r.ok){
     pending=null
     if(r.status===403 || r.status===409 || dialog.querySelector('[data-do=retry]')){
       dialog.close()
       notify(data.error)
     }else $('#error').textContent=data.error
     return
   }
   if(['sell','quote','reserve'].includes(JSON.parse(pending).type))closeBill()
   pending=null
   dialog.close()
   notify('Đã ghi phiếu '+data.id)
 }catch{
   show('Chưa xác định kết quả','<p>Kiểm tra kết nối rồi gửi lại cùng mã phiếu để tránh ghi trùng. Giữ trang này mở.</p>'+button('retry','Gửi lại phiếu','primary'))
   dialog.querySelector('[data-do=close]').remove()
 }finally{
   busy=false
   enabled.forEach(el=>el.disabled=false)
   if(!dialog.open)await load()
 }
}
dialog.addEventListener('close',()=>{
 if(!dialog.open){dialog.replaceChildren();command=null}
})
dialog.addEventListener('cancel',e=>{if(pending||busy)e.preventDefault()})
dialog.addEventListener('submit',async e=>{
 e.preventDefault()
 if(busy||pending||!dialog.querySelector('button.checkout:enabled'))return
 e.target.querySelectorAll('[data-integer]').forEach(validateInteger)
 if(!e.target.reportValidity())return
 const data=readForm(e.target)
 try{
   const input=command(Object.fromEntries(data),data)
   if(state.stockLocked&&(['sell','reserve','quote','exchange','return','purchase','stockOpening','stockDraft','stockDecision'].includes(input.type)||input.type==='catalog'&&input.kind==='product'))throw Error(freezeNote)
   if(input.type==='manual'){
     if(input.manual)manuals[input.sku]={manual:input.manual,reason:input.reason}
     else delete manuals[input.sku]
     dialog.close();receipt();catalog();return
   }
   if(input.type==='user'){
     busy=true
     try{
       await post('/users',input)
       dialog.close()
       dialog.replaceChildren()
       notify(input.mode==='password'?'Đã đổi mật khẩu. Hãy đăng nhập lại.':'Đã cập nhật tài khoản.')
     }finally{busy=false}
     await load()
     if(input.mode==='password')notify('Đã đổi mật khẩu. Hãy đăng nhập lại.')
   }else{
     const key=['sell','quote','reserve'].includes(input.type)?desk.bills[desk.index].key:crypto.randomUUID()
     pending=JSON.stringify({epoch:state.epoch,key,...input})
     void save()
   }
 }catch(err){
   if(err.status===403)await checkSession()
   if($('#error'))$('#error').textContent=err.message
 }
})
function adjust(sku,qty){
 if(!Number.isInteger(qty)||qty<0||qty>Math.min(10000000,available(product(sku),unitMap[sku])))notify('Kiểm tra số lượng. Kho còn '+state.stock[w][sku]+ ' '+product(sku).unit+'.')
 else if(qty===0){delete manuals[sku];delete cart[sku];delete unitMap[sku]}
 else cart[sku]=qty
 if(!units()){quickMethod='cash';tendered=''}
 receipt()
 catalog()
}
document.addEventListener('click',async e=>{
 for(const el of document.querySelectorAll('.category[open],.columns[open]'))if(!el.contains(e.target))el.open=false
 const btn=e.target.closest('button[data-do]')
 if(!btn||busy)return
 if(loading)return notify('Đang tải dữ liệu. Vui lòng thử lại sau.')
 if(btn.dataset.do==='quote'&&$('[data-qty][data-restored]')){
   delete $('[data-qty][data-restored]').dataset.restored
   notify('Đã khôi phục số lượng cũ. Kiểm tra lại trước khi in báo giá.')
   return
 }
 const {do:id,key}=btn.dataset
 if(pending && id!=='retry')return
 if(staffAction(staffContext(),id,key))return
 if(printingAction(id,key))return
 if(periodsAction(periodsContext(),id,key))return
 switch(id){
   case 'alert':{
     const [target,field,value]=key.split('|')
     if(!allowed().includes(target))return
     filters=newFilters()
     if(field)filters.facets[field]=value
     page=target;render();void load();return
   }
   case 'stockLine':case 'dropLine':return
   case 'shipment':case 'shipStep':{
     const [ref,op]=key.split(':')
     const d=state.delivery.find(t=>here(t)&&t.id===ref)
     if(d)command=shipmentForm(d,op,{deliveries:state.delivery.filter(here),can,show,row,button,fmt,table})
     return
   }
   case 'statement':statement(key);return
   case 'stockDraft':case 'inspectStock':case 'rejectStock':case 'creditRule':{
     const tools=toolsForStore()
     try{
       command=id==='stockDraft'?tools.newDraft():id==='creditRule'?tools.credit(key):tools.inspect(key,id==='rejectStock')
     }catch(err){notify(err.message)}
     return
   }
   case 'switchBill':
     if(+key===desk.index)return
     rememberBill();activateBill(+key);render();return
   case 'newBill':if(newBill()){render();$('#query').focus()}return
   case 'closeBill':
     if(units()&&!await confirmChange('Đóng hóa đơn?','Giỏ hàng của hóa đơn đang chọn sẽ bị xóa.','Đóng và bỏ giỏ'))return
     closeBill();render();return
   case 'findBuyer':if(!ticket)findBuyer();return
   case 'pickBuyer':
     if(ticket)return
     dialog.close();manuals={};resetBuyer();customer=key;render();return
   case 'labels':labelPrint(key);return
   case 'axis':axis=key;render();$('.chartTabs [aria-pressed=true]').focus({preventScroll:true});return
   case 'mode':if(key===mode)return;tendered='';quickMethod='cash';mode=key;render();if(mode==='quick')$('#query').focus();return
   case 'ledgerGoods':ledgerGoods=true;render();return
   case 'showReference':ledgerGoods=false;page='goods';mobileCart=false;render();return
   case 'route':{
     ledgerGoods=false
     const [target,part]=key.split(':')
     if(!allowed().includes(target))return
     if(part)section=part
     filters=newFilters();page=target;mobileCart=false;render();void load();return
   }
   case 'fullDesk':
     invoicePilot=false;state=null;main.replaceChildren()
     history.replaceState(null,'',location.pathname+location.search)
     void load();return
   case 'invoicePage':void readInvoices(Number(key));return
   case 'invoiceDetail':void readInvoices(0,key);return
   case 'logout':void logout();return
   case 'profile':
     command=f=>{
       if(f.password!==f.repeat)throw Error('Mật khẩu chưa khớp.')
       return {type:'user',mode:'password',current:f.current,password:f.password}
     }
     show('Đổi mật khẩu',profileForm(state.user),'Đổi mật khẩu');return
   case 'section':filters=newFilters();section=key;render();return
   case 'edit':edit(section,key===''?{}:records(section)[Number(key)]);return
   case 'newCustomer':edit('customer');return
   case 'editGoods':edit('product',state.products[+key]);return
   case 'newProduct':edit('product');return
   case 'history':show('Lịch sử khách hàng','<p>'+esc(buyer(key).name)+'</p>'+orderTable(orderRows().filter(o=>o.customer===key)));return
   case 'addLine':
     $('#purchaseLines').insertAdjacentHTML('beforeend',purchaseLine())
     syncItem($('#purchaseLines').lastElementChild);bill();return
   case 'removeLine':
     if(dialog.querySelectorAll('.purchaseLine').length>1)btn.closest('.purchaseLine').remove()
     bill();return
   case 'purchaseDetail':preview(purchases().find(o=>o.id===key),'Phiếu nhập '+key);return
   case 'retry':void save();return
   case 'reload':void load();return
   case 'page':if(!allowed().includes(key))return;filters=newFilters();page=key;mobileCart=false;render();void load();return
   case 'list':case 'grid':list=id==='list';render();return
   case 'clearFilter':group='';query='';$('#query').value='';catalog();$('#query').focus();return
   case 'add':case 'minus':case 'remove':
     if(ticket)return notify('Bỏ liên kết phiếu trước khi sửa giỏ hàng.')
     if(id==='add'&&!cart[key]&&!available(product(key))&&product(key).kg)unitMap[key]='kg'
     adjust(key,id==='remove'?0:(cart[key]||0)+(id==='add'?1:-1))
     if(e.detail===0){
       const parent=btn.classList.contains('product')?$('#products'):$('#cart')
       parent.querySelector('[data-do="'+id+'"][data-key="'+key+'"]')?.focus()
     }
     return
   case 'clear':
     if(await confirmChange('Xóa đơn đang lập?','Toàn bộ mặt hàng trong giỏ này sẽ bị xóa.','Xóa đơn')){reset();render()}
     return
   case 'cart':case 'back':
     mobileCart=id==='cart';syncMobile()
     $(mobileCart?'[data-do=back]':'[data-do=cart]').focus()
     return
   case 'choose':if(ticket)return notify('Bỏ liên kết phiếu trước khi đổi khách.');manuals={};resetBuyer();customer=key;page='sale';render();return
   case 'detail':preview(orderRows().find(o=>o.id===key),'Phiếu bán '+key);return
   case 'saveQuote':openForm('quote');return
   case 'detach':reset();render();return
   case 'ticketDetail':{
     const t=state.tickets.find(t=>t.id===key)
     preview(t,(t.kind==='reserve'?'Đặt hàng ':'Báo giá ')+t.id);return
   }
   case 'convert':{
     const t=state.tickets.find(t=>t.id===key)
     if(!buyer(t.customer)?.active||t.lines.some(l=>!product(l.sku)?.active))return notify('Có hàng hoặc khách đã ngừng hoạt động.')
     const existing=desk.bills.findIndex(b=>b.ticketId===key)
     if(existing>=0){
       rememberBill();activateBill(existing);page='sale';render();return
     }
     if((ticket||units())&&!newBill())return
     reset();ticket=t;customer=t.customer
     for(const l of t.lines){cart[l.sku]=l.qty;unitMap[l.sku]=l.unit;if(l.manual)manuals[l.sku]={manual:l.manual,reason:l.reason}}
     page='sale';render()
     if(t.total!==total())notify('Giá đã thay đổi. Đối chiếu trước khi chốt.')
     return
   }
   case 'quote':preview({lines:lines(),customer,total:total()},'Báo giá');return
   case 'equipment':if(page==='sale'&&can('sell'))equipmentCheck();return
   case 'print':window.print();return
   case 'cancelForm':case 'close':if(!busy)dialog.close();return
   case 'todayReport':
     period={from:state.businessDate,to:state.businessDate,scope:$('[name=scope]').value}
     sheet='Cuối ngày';render();return
   case 'apply':case 'sheet':case 'xlsx':case 'export':
     if(!applyPeriod())return
     if(id==='sheet')sheet=key
     try{
       render()
       if(id==='xlsx'||id==='export')void exportFile(summary().sheets,'Báo cáo',id==='xlsx'?'xlsx':'csv')
     }catch(err){notify(err.message)}
     return
   case 'template':download(excel({'Dữ liệu':[columns,...examples]}),'Mau-Thai-Son.xlsx');return
   case 'policy':settings();return
   case 'addTier':$('#tiers').insertAdjacentHTML('beforeend',tierFields());return
   case 'removeTier':btn.closest('fieldset').remove();return
   case 'import':importFile();return
   case 'manual':{
     const m=manuals[key]
     show('Giảm giá • '+esc(product(key).name),'<p>Thay thế ưu đãi hiện tại. Nhập 0 để dùng giá theo hồ sơ.</p>'+
       numeric('manual','Giảm tối đa '+state.manualLimit+'%',m?.manual??0,0,state.manualLimit)+field('reason','Lý do giảm',m?.reason??'','',false),'Áp dụng')
     command=f=>{
       if(+f.manual&&+f.manual<pricing(product(key),buyer(customer)).discount)throw Error('Mức giảm phải bằng hoặc cao hơn ưu đãi hiện có.')
       if(+f.manual&&!f.reason.trim())throw Error('Hãy nhập lý do giảm.')
       return {type:'manual',sku:key,manual:+f.manual,reason:f.reason}
     }
     return
   }
   default:openForm(id,key)
 }
})
document.addEventListener('input',e=>{
 const el=e.target
 if(el.closest('.purchaseLine')||['fee','paid','qty','cost'].includes(el.name))bill()
 if(el.id==='filterRows'||el.id==='accessFilter'){
   const term=norm($('#filterRows').value.trim())
   const access=$('#accessFilter')?.value
   for(const table of main.querySelectorAll('.table')){
     const rows=table.querySelectorAll('tbody tr')
     if(!rows.length)continue
     let count=0
     for(const r of rows){
       const granted=!access||r.querySelector('[data-access]')?.dataset.access.split(' ').includes(access)
       r.hidden=!granted||!norm([...r.cells].map(cell=>cell.textContent).join(' ')).includes(term)
       if(!r.hidden)count++
     }
     table.querySelector('.blank')?.remove()
     if(!count)table.insertAdjacentHTML('beforeend','<p class="blank">Không có kết quả phù hợp.</p>')
   }
 }
 if(el.name==='address'&&mode==='ship')shippingAddress=el.value
 if(el.id==='query'){query=el.value;catalog();$('#products').scrollTop=0}
 if(el.name==='paid' && $('#debt')){
   const due=total()-readInteger(el)
   $('#debt').textContent=el.validity.valid?'Còn nợ '+fmt(due)+(customer==='retail'&&due>0?' • Đây là nợ khách lẻ. Nên chọn khách có hồ sơ để đối chiếu.':''):'Nhập số tiền từ 0 đến '+fmt(total())
 }
})
window.addEventListener('afterprint',()=>setPageRule(null))
document.addEventListener('change',async e=>{
 const el=e.target
 if(el.id==='slipPaper'){slipPaper=el.value;localStorage.setItem('ts.slipPaper',slipPaper);refreshSlip();return}
 if(el.id==='paper'){
   dialog.classList.toggle('smallPaper',['small','narrow'].includes(el.value))
   dialog.classList.toggle('narrowPaper',el.value==='narrow')
   return
 }
 if(el.id==='range'){range=el.value;render();$('#range').focus({preventScroll:true});return}
 if(el.name==='sku'&&dialog.querySelector('.unitField')){syncItem(el.closest('.purchaseLine')??dialog);bill();return}
 if(el.name==='unit'&&el.closest('.purchaseLine')){setInteger(el.closest('.purchaseLine').querySelector('[name=cost]'),'');bill();return}
 if(el.dataset.unit){
   const sku=el.dataset.unit
   unitMap[sku]=el.value
   if(cart[sku]>available(product(sku),el.value))notify('Số lượng vượt tồn kho.')
   receipt()
   return
 }
 if(el.dataset.qty){
   const code=el.dataset.qty
   if(!validQuantity(el)){
     setInteger(el,cart[code])
     el.dataset.restored='true'
     notify('Số lượng không hợp lệ. Kho còn '+displayQty(state.stock[w][code])+ ' '+product(code).unit+'.')
     return
   }
   delete el.dataset.restored
   cart[code]=readInteger(el)
   receipt(code)
   catalog()
   return
 }
 if(el.id==='groups'){group=el.value;catalog();$('#products').scrollTop=0;return}
 if(el.id==='exactScan'){
   exactScan=el.checked
   $('#tabMode').hidden=!exactScan
   if(!exactScan){
     scanTab=false
     $('#scanTab').checked=false
   }
   $('#query').focus()
   return
 }
 if(el.id==='scanTab'){scanTab=exactScan&&el.checked;$('#query').focus();return}
 if(el.id==='customer'){if(ticket){el.value=customer;notify('Không thể đổi khách của phiếu đang chuyển.');return}manuals={};resetBuyer();customer=el.value;catalog();receipt();return}
 if(el.id!=='where')return
 if(loading||busy||pending||(desk?.bills.some(b=>Object.keys(b.cart).length)&&!await confirmChange('Đổi kho?','Đổi kho sẽ xóa tất cả giỏ chưa bán tại kho hiện tại.','Bỏ giỏ và đổi kho'))){el.value=w;return}
 filters=newFilters();clearDesk();reset();w=el.value;refreshDesk();render();void load()
})
document.addEventListener('keydown',e=>{
 if($('.confirmChange[open]'))return
 if(!dialog.open&&e.key==='Escape'){
   const menu=$('.category[open],.columns[open]')
   if(menu){menu.open=false;menu.querySelector('summary').focus()}
 }
 if(dialog.open||!state||page!=='sale'||busy||pending||loading||e.altKey||e.metaKey||e.ctrlKey)return
 const scannerTab=e.key==='Tab'&&exactScan&&scanTab&&!e.shiftKey
 if((e.key==='Enter'||scannerTab)&&!e.isComposing&&!e.repeat&&e.target.id==='query'&&query.trim()&&!ticket){
   const items=[...main.querySelectorAll('.product')]
   const id=scanMatch(query,items.map(b=>b.dataset.key),exactScan)
   const item=items.find(b=>b.dataset.key===id)
   // A rejected scan selects its text. A second Tab must still advance focus.
   if(scannerTab&&(!item||item.disabled)&&e.target.selectionStart===0&&e.target.selectionEnd===query.length)return
   e.preventDefault()
   if(!item||item.disabled){
     if(exactScan)$('#query').select()
     return notify(item?'Hàng đã hết tại kho này.':exactScan?'Mã không khớp. Kiểm tra nhóm hàng và quét lại.':'Chọn một mặt hàng từ kết quả tìm kiếm.')
   }
   if(exactScan)notify('')
   adjust(item.dataset.key,(cart[item.dataset.key]||0)+1)
   query='';$('#query').value='';catalog()
   return
 }
 if(e.key==='F3'){
   e.preventDefault()
   if(narrow.matches&&mobileCart){mobileCart=false;syncMobile()}
   $('#query').focus()
   $('#query').select()
 }
 if(e.key==='F4'){
   e.preventDefault()
   if(!ticket)findBuyer()
 }
 if(e.key==='F9'&&units()&&!e.repeat){
   e.preventDefault()
   const el=document.activeElement
   if(el.dataset.qty&&!validQuantity(el)){
     notify('Kiểm tra lại số lượng trước khi thanh toán.')
     return
   }
   el.blur()
   openForm('checkout')
 }
})
async function checkSession(){
 if(!state||busy||pending||loading)return
 const previous=state
 try{
   const info=await status(true)
   if(state!==previous||busy||pending||loading)return
   if(info.session?.login!==state.user.login||info.session.rev!==state.user.rev){
     await login(info)
     notify('Phiên đã thay đổi. Vui lòng đăng nhập lại.')
   }
 }catch{notify('Mất kết nối. Kiểm tra mạng trước khi tiếp tục.')}
}
setInterval(checkSession,30000)
window.addEventListener('focus',()=>{
 if(document.querySelector('dialog[open],input:focus'))void checkSession()
 else if(state)void load()
})
void load()
