import {icon,wordmark} from './art.js'
export const esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
export const options=(list,choice)=>Object.entries(list).map(([id,name])=>`<option value="${esc(id)}" ${id===choice?'selected':''}>${esc(name)}</option>`).join('')
export const roles={admin:'Giám đốc',finance:'Kế toán',cashier:'Nhân viên kinh doanh',keeper:'Thủ kho'}
export const kindNames={product:'Hàng hóa',customer:'Khách hàng',supplier:'Nhà cung cấp',branch:'Chi nhánh',warehouse:'Kho',user:'Tài khoản',cashType:'Nhóm thu chi',audit:'Nhật ký'}
export const pnlKinds={operating:'Chi phí vận hành',other:'Thu nhập hoặc chi phí khác',none:'Không tính lãi lỗ',payroll:'Lương theo bảng lương'}
export const cashDirections={out:'Phiếu chi',in:'Phiếu thu'}
export const field=(name,label,value='',extra='',required=true)=>`<label>${label}<input name="${name}" ${required?'required':''} value="${esc(value)}" maxlength="100" ${extra}></label>`
export const select=(name,label,data,choice)=>`<label>${label}<select name="${name}" required>${options(data,choice)}</select></label>`
const quantityFormat=new Intl.NumberFormat('vi-VN',{maximumFractionDigits:4})
export const displayQty=n=>quantityFormat.format(n)
const integerPattern=/^(?:[0-9]+|[0-9]{1,3}(?:\.[0-9]{3})+)$/
const rawInteger=text=>integerPattern.test(text)?text.replaceAll('.',''):text===''?'':'NaN'
const groupDigits=digits=>digits.replace(/\B(?=(\d{3})+(?!\d))/g,'.')
const grouped=value=>{
 const text=String(value)
 return text.length<=20&&integerPattern.test(text)?groupDigits(rawInteger(text)):text
}
export const integerAttrs=(value,min,max)=>`type="text" inputmode="numeric" data-integer data-min="${min}" data-max="${max}" value="${esc(grouped(value))}"`
export const numeric=(name,label,value,min=0,max=1000000000000)=>`<label>${label}<input name="${name}" required ${integerAttrs(value,min,max)}></label>`
export const readInteger=el=>el.value===''?NaN:Number(rawInteger(el.value))

export function validateInteger(el){
 if(el.hasAttribute('data-qty'))el.toggleAttribute('data-wide',el.value.length>4)
 const n=readInteger(el),{min,max}=el.dataset
 const invalid=el.value!==''&&(!Number.isSafeInteger(n)||n<Number(min)||n>Number(max))
 el.setCustomValidity(invalid?'Nhập số nguyên từ '+grouped(min)+' đến '+grouped(max)+'.':'')
}
export function setInteger(el,value){
 el.value=grouped(value)
 validateInteger(el)
}

// Repeated names in purchase lines must stay ordered. Never parse codes or phones.
export function readForm(form){
 const data=new FormData(form)
 const names=new Set([...form.querySelectorAll('input[data-integer][name]')].map(el=>el.name))
 for(const name of names){
   const values=data.getAll(name)
   data.delete(name)
   for(const text of values)data.append(name,rawInteger(text))
 }
 return data
}

// Regroup separators left by an edit, but never repair malformed pasted values.
function groupedEdit(text,caret,old,event){
 const {inputType,data}=event
 const deletion=inputType?.startsWith('delete')
 const edit=old&&integerPattern.test(old.text)&&
   (deletion||typeof data==='string'&&/^[0-9]+$/.test(data))&&/^[0-9.]*$/.test(text)
 if(text.length>20||(!integerPattern.test(text)&&!edit))return
 let digits=text.replaceAll('.',''),left=text.slice(0,caret).replaceAll('.','').length
 if(old&&old.collapsed&&old.text===text.slice(0,caret)+'.'+text.slice(caret)&&
    ['deleteContentBackward','deleteContentForward'].includes(inputType)){
   const pos=inputType==='deleteContentBackward'?left-1:left
   if(pos>=0&&pos<digits.length){
     digits=digits.slice(0,pos)+digits.slice(pos+1)
     if(pos<left)left--
   }
 }
 const display=groupDigits(digits)
 if(display===text)return
 let offset=0
 while(offset<display.length&&left>0){
   if(display[offset]!=='.')left--
   offset++
 }
 return {display,offset}
}

// Customer prices are entered as one "SKU amount" pair per line.
function groupPrices(el,old,event){
 const caret=el.selectionStart
 let offset=caret
 const display=el.value.replace(/^([^\S\n]*\S+[^\S\n]+)([0-9.]+)(?=[^\S\n]*$)/gm,(line,prefix,amount,index)=>{
   const start=index+prefix.length
   if(caret>=start&&caret<=index+line.length){
     const prior=old&&old.start===start?old:null
     const change=groupedEdit(amount,caret-start,prior,event)
     if(!change)return line
     offset+=start+change.offset-caret
     return prefix+change.display
   }
   const formatted=grouped(amount)
   if(caret>index+line.length)offset+=formatted.length-amount.length
   return prefix+formatted
 })
 if(el.value!==display){
   el.value=display
   el.setSelectionRange(offset,offset)
 }
}

export function enableIntegerInputs(root){
 const previous=new WeakMap()
 const isNumeric=el=>el.matches?.('input[data-integer]')
 const isPrices=el=>el.matches?.('textarea[name=prices]')
 root.addEventListener('beforeinput',e=>{
   const el=e.target
   if(!isNumeric(el)&&!isPrices(el))return
   const collapsed=el.selectionStart===el.selectionEnd
   if(isNumeric(el))previous.set(el,{text:el.value,collapsed})
   else{
     const base=el.value.lastIndexOf('\n',el.selectionStart-1)+1
     const match=el.value.slice(base).match(/^([^\S\n]*\S+[^\S\n]+)([0-9.]+)/)
     if(match)previous.set(el,{text:match[2],start:base+match[1].length,collapsed})
   }
 },true)
 function format(e){
   const el=e.target
   const old=previous.get(el)
   previous.delete(el)
   if(isPrices(el)&&!e.isComposing)return groupPrices(el,old,e)
   if(!isNumeric(el))return
   const change=!e.isComposing&&groupedEdit(el.value,el.selectionStart,old,e)
   if(change){
     el.value=change.display
     el.setSelectionRange(change.offset,change.offset)
   }
   validateInteger(el)
 }
 root.addEventListener('input',format,true)
 root.addEventListener('compositionend',format,true)
 root.addEventListener('keydown',e=>{
   const el=e.target
   if(!isNumeric(el)||el.readOnly||el.disabled||e.isComposing||!['ArrowUp','ArrowDown'].includes(e.key))return
   e.preventDefault()
   const step=e.key==='ArrowUp'?1:-1
   const n=el.value===''?0:readInteger(el)
   if(!Number.isSafeInteger(n)||el.value!==''&&!el.validity.valid)return
   setInteger(el,Math.min(+el.dataset.max,Math.max(+el.dataset.min,n+step)))
   el.dispatchEvent(new Event('input',{bubbles:true}))
   el.dispatchEvent(new Event('change',{bubbles:true}))
 })
}
const password=(name,title,optional=false)=>`<label>${title}<input type="password" name="${name}" ${optional?'':'required'} minlength="12" maxlength="128" autocomplete="${name==='current'?'current-password':'new-password'}"></label>`
export function loginView(setup,production){
 const note=production?'':
  'Cục bộ · Chỉ dùng dữ liệu thử.'+(setup?' Trên máy chủ, chạy <code>npm run setup</code> trong thư mục app. Mã dùng một lần có hiệu lực 10 phút.':'')
 return `<div class="login-panel">
   <div class="landscape"><h2>Quản lý bán hàng<br>và kho phân bón</h2></div>
   <div class="sign-in"><form id="login">${wordmark}<h1>${setup?'Tạo Giám đốc đầu tiên':'Đăng nhập'}</h1>
   ${note?`<p>${note}</p>`:''}
   ${setup?field('code','Mã khởi tạo','','autocomplete="off"')+field('name','Họ tên'):''}
   <label for="username">Tên đăng nhập</label>
   <div class="credential">${icon('user',22)}<input id="username" name="login" required maxlength="100" autocomplete="username" autocapitalize="none" spellcheck="false" placeholder="Nhập tên đăng nhập"></div>
   ${setup?password('password','Mật khẩu (từ 12 ký tự)')+password('repeat','Nhập lại mật khẩu'):`
    <label for="current">Mật khẩu</label>
    <div class="credential">${icon('lock',22)}<input id="current" name="current" required type="password" autocomplete="current-password" minlength="12" maxlength="128" placeholder="Nhập mật khẩu">
    <button type="button" id="reveal" aria-label="Hiện mật khẩu">${icon('eye',22)}</button></div>`}
   ${setup?'':'<details><summary>Quên mật khẩu?</summary><p>Liên hệ Giám đốc để xác minh và đặt lại mật khẩu. Sau đó đăng nhập Web, chọn tên của bạn và đổi mật khẩu. Đăng nhập lại trên mọi thiết bị.</p></details>'}
   <p role="alert" id="loginError"></p><button class="primary checkout">${setup?'Tạo tài khoản':'Đăng nhập'}${icon('arrow',22)}</button>
   </form></div></div>`
}

export function profileForm(user){
 return '<p>'+esc(user.name)+' · '+roles[user.role]+'</p>'+password('current','Mật khẩu hiện tại')+
   password('password','Mật khẩu mới (từ 12 ký tự)')+password('repeat','Nhập lại mật khẩu mới')
}
export function editForm(kind,row,warehouses,branches=[]){
 const active=select('active','Trạng thái',{'1':'Hoạt động','0':'Tạm ngừng'},String(row.active??1))
 const id=field('id','Mã (chữ in hoa hoặc số)',row.sku??row.id, row.rev?'readonly':'pattern="[A-Z0-9][A-Z0-9_\\-]{0,23}"')
 const name=field('name',kind==='user'?'Họ tên':kind==='branch'?'Tên chi nhánh':'Tên hiển thị',row.name)
 if(kind==='branch')return name+active
 if(kind==='cashType'){
   const title=field('name','Tên nhóm',row.name)
   if(row.system)return title+'<p>Nhóm hệ thống chỉ đổi được tên. Khoản trả lương đã tính vào bảng lương nên không trừ lần hai.</p>'
   const direction=row.rev?'<p>Loại: '+cashDirections[row.direction]+'</p>':select('direction','Loại',cashDirections,row.direction??'out')
   const {payroll,...choices}=pnlKinds
   return title+direction+select('pnl','Cách tính lãi lỗ',row.direction==='in'?{other:'Thu nhập khác',none:choices.none}:choices,row.pnl??'operating')+
     '<p>Phiếu thu chỉ chọn được Thu nhập khác hoặc Không tính lãi lỗ.</p>'+active
 }
 if(kind==='user'){
   const scopes=Object.entries(warehouses).map(([key,title])=>`<label class="check"><input type="checkbox" name="scope" value="${key}" ${row.scope?.includes(key)?'checked':''}>${esc(title)}</label>`).join('')
   return field('login','Tên đăng nhập',row.login,row.rev?'readonly':'autocomplete="off"')+name+
     select('role','Vai trò',roles,row.role??'cashier')+'<fieldset class="scopePanel"><legend>Kho được phép truy cập</legend>'+scopes+'<small></small></fieldset>'+
     password('password',row.rev?'Đặt lại mật khẩu (bỏ trống để giữ nguyên)':'Mật khẩu (từ 12 ký tự)',!!row.rev)+active
 }
 if(kind==='warehouse'){
   const list=branches.length?branches.filter(b=>b.active||b.id===row.branch):[{id:1,name:'Chi nhánh 1'},{id:2,name:'Chi nhánh 2'}]
   const choices=Object.fromEntries(list.map(b=>[String(b.id),b.name]))
   const chosen=String(row.branch??list[0]?.id??1)
   return id+name+select('branch','Chi nhánh',choices,chosen)+active
 }
 if(kind==='product')return id+name+field('group','Nhóm hàng',row.group)+field('brand','Thương hiệu',row.brand,'',false)+
   select('unit','Đơn vị bán chính',Object.fromEntries((row.rev?[row.unit]:['bao','kg','chai','gói','thùng']).map(u=>[u,u])),row.unit)+
   numeric('kg','Kg mỗi bao (chỉ áp dụng cho bao)',row.kg||1,1,1000)+numeric('cost','Giá nhập tham khảo (₫)',row.cost??0,0,100000000)+
   numeric('price','Giá bán theo đơn vị chính (₫)',row.price??'',1,100000000)+numeric('low','Cảnh báo khi tồn bằng hoặc dưới',row.low??0,0,1000000)+active
 let out=id+name+field('phone','Điện thoại',row.phone,'',false)+field('area','Khu vực',row.area,'',false)+field('owner','Người phụ trách',row.owner,'',false)
 if(kind==='customer'){
   const prices=Object.entries(row.prices??{}).map(([key,v])=>key+' '+grouped(v)).join('\n')
   out+=field('tier','Hạng',row.tier??'Thường')+numeric('discount','Mức giảm (%)',row.discount??0,0,99)+
    '<label>Giá riêng từng mã<textarea name="prices" rows="3" placeholder="P01 460.000">'+esc(prices)+'</textarea><small>Mỗi dòng gồm mã và giá nguyên theo đồng, cách nhau một dấu cách.</small></label>'
 }
 return out+active
}
export function editCommand(kind,row,f,form){
 const body={...f,rev:row.rev??0,active:f.active==='1',kind}
 if(kind==='branch'){if(row.id!=null)body.id=Number(row.id);delete body.kind}
 if(kind==='cashType'){
   delete body.kind
   if(row.id)body.id=row.id
   if(row.system){body.active=true;delete body.pnl}
   if(row.rev)delete body.direction
 }
 if(kind==='user'){body.scope=form.getAll('scope');body.disabled=form.getAll('restricted')}
 if(kind==='warehouse')body.branch=Number(f.branch)
 if(kind==='product')for(const k of ['kg','price','cost','low'])body[k]=Number(f[k])
 if(kind==='customer'){
   body.discount=Number(f.discount)
   body.prices=Object.create(null)
   for(const line of f.prices.split('\n').filter(v=>v.trim())){
     const parts=line.trim().split(/\s+/)
     const price=parts.length===2?Number(rawInteger(parts[1])):NaN
     if(!Number.isSafeInteger(price)||Object.hasOwn(body.prices,parts[0]))throw Error('Kiểm tra mã trùng và giá riêng từng dòng.')
     body.prices[parts[0]]=price
   }
 }
 return body
}
