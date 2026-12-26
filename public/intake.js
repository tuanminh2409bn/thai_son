import {esc,select,numeric,field,displayQty,readForm} from './forms.js'
import {factors} from './sales.js'

const listed=['bao','chai','gói','thùng','kg']
const choices=list=>Object.fromEntries(list.map(u=>[u,u]))

// KiotViet codes open through an opening balance or a purchase. Both keep the
// pinned code, name, group and base unit. Conversion rows become extra units.
export function intakeControl({state,w,product,can,show,bill,setCommand}){
 return (box,row,index,findBase,units={})=>{
   if(!state.user.scope.includes(w))return
   const p=product(row.C)
   const panel=document.createElement('section')
   panel.className='intakePanel'
   box.prepend(panel)
   const info=document.createElement('p')
   panel.append(info)
   const opened=(state.stocked?.[w]??[]).includes(row.C)
   info.textContent=p?'Tồn hiện tại kho '+w+' · '+displayQty(state.stock[w]?.[p.sku]??0)+' '+p.unit:'Kho '+w+' · Chưa ghi tồn cho mã này'
   function button(label,onClick,cls='primary'){
     const btn=document.createElement('button')
     btn.type='button'
     btn.className=cls
     btn.textContent=label
     btn.onclick=onClick
     panel.append(btn)
   }
   const director=state.user.role==='admin'&&can('catalog')&&can('viewCost')
   if(!director&&!(p&&can('purchase')))return
   if([784,785,1470].includes(index+2)||row.AA!=='1'||row.Z!=='1'||row.AE){
     info.textContent+=' · Chỉ tra cứu, cần đối chiếu'
     return
   }
   if(row.R){
     info.textContent='Đơn vị quy đổi của mã cơ bản '+row.R+' · 1 '+(row.Q||'đơn vị')+' = '+row.S+' đơn vị cơ bản. Ghi tồn và nhập hàng tại mã cơ bản.'
     button('Mở mã cơ bản',()=>findBase(row.R))
     return
   }
   if(row.S!=='1'||row.U){
     info.textContent+=' · Cần xác minh đơn vị và quy đổi'
     return
   }
   const tracked=row.W==='1'
   const base=row.Q?.toLowerCase()||p?.unit
   const unitList=p?[p.unit,...Object.keys(factors(p)).filter(u=>u!==p.unit)]:base?[base,...Object.keys(units)]:[]
   const kvPrice=Math.round(Number(row.J))
   const conversion=!p&&Object.keys(units).length?'<p>Quy đổi theo KiotViet · '+Object.entries(units).map(([u,f])=>'1 '+esc(u)+' = '+esc(displayQty(f))+' '+esc(base||'đơn vị cơ bản')).join(' · ')+'</p>':''
   // A new product needs its selling price per base unit. The workbook price is a suggestion to check.
   const productFields=()=>p?'<p>Giá bán · '+displayQty(p.price)+' ₫ / '+esc(p.unit)+'</p>':
     (!base?select('baseUnit','Đơn vị cơ bản theo chứng từ',{'':'Chọn sau khi kiểm tra',...choices(listed)},'')+'<div id="bagWeight"></div>':
       base==='bao'?numeric('kg','Số kg mỗi bao','',1,1000):'')+
     numeric('price','Giá bán / '+esc(base||'đơn vị cơ bản')+' (₫)',kvPrice>0?kvPrice:'',1,100000000)+
     (kvPrice>0?'<p class="hint">Gợi ý theo KiotViet 15/12/2026. Kiểm tra trước khi ghi.</p>':'')+conversion
   const unitField=()=>unitList.length>1?select('unit','Đơn vị',choices(unitList),unitList[0]):
     '<input type="hidden" name="unit" value="'+esc(unitList[0]??'')+'"><p>Đơn vị · '+esc(unitList[0]??'theo đơn vị cơ bản đã chọn')+'</p>'
   const lotFields=min=>tracked?field('lot','Mã lô')+field('expiry','Hạn dùng','','type="date"'+(min?' min="'+esc(state.businessDate)+'"':'')):''
   function wireBaseUnit(){
     const pick=document.querySelector('dialog [name=baseUnit]')
     if(pick)pick.onchange=e=>{
       document.querySelector('#bagWeight').innerHTML=e.target.value==='bao'?numeric('kg','Số kg mỗi bao','',1,1000):''
     }
   }
   const firstLine=(f,unit)=>p?{price:p.price}:{price:Number(f.price),...(!row.Q?{baseUnit:f.baseUnit}:{}),...((base||f.baseUnit)==='bao'?{kg:Number(f.kg)}:{})}

   if(director&&!opened&&can('stockOpening')){
     button('Ghi tồn đầu kỳ',()=>{
       const line=()=>'<fieldset class="openingLine"><legend>'+(tracked?'Lô hàng':'Số lượng')+'</legend>'+unitField()+
         numeric('qty','Số lượng đếm được','',1,10000000)+numeric('cost','Giá vốn / đơn vị (₫)','',0,100000000)+lotFields(false)+'</fieldset>'
       const body='<p>'+esc(row.C+' · '+row.E)+'</p><p>Ghi số lượng thực tế đếm tại kho '+esc(w)+'. Tồn KiotViet 15/12 chỉ để tham khảo. Mỗi mã chỉ ghi tồn đầu kỳ một lần tại mỗi kho, sau đó dùng nhập hàng hoặc kiểm kê.</p>'+
         (tracked?'<p>Mã quản lý lô: ghi từng lô kèm hạn dùng. Lô đã hết hạn được ghi nhận nhưng không bán.</p>':'')+
         productFields()+'<div id="openingLines">'+line()+'</div>'+
         (tracked?'<button type="button" class="light" id="addLot">Thêm lô</button>':'')+'<p id="openingTotal" aria-live="polite"></p>'
       setCommand((f,data)=>{
         const unitsIn=data.getAll('unit'),costs=data.getAll('cost'),lots=data.getAll('lot'),expiries=data.getAll('expiry')
         return {type:'stockOpening',warehouse:w,lines:data.getAll('qty').map((q,i)=>({sku:row.C,unit:unitsIn[i]||f.baseUnit,qty:Number(q),cost:Number(costs[i]),
           ...(tracked?{lot:lots[i],expiry:expiries[i]}:{}),...(i===0?firstLine(f):{})}))}
       })
       show('Tồn đầu kỳ kho '+esc(w),body,'Ghi tồn đầu kỳ')
       wireBaseUnit()
       const form=document.querySelector('dialog form')
       const total=()=>{
         const data=readForm(form),costs=data.getAll('cost')
         const value=data.getAll('qty').reduce((s,q,i)=>s+Number(q||0)*Number(costs[i]||0),0)
         document.querySelector('#openingTotal').textContent='Giá trị tồn đầu kỳ · '+displayQty(value)+' ₫'
       }
       form.addEventListener('input',total)
       total()
       const add=document.querySelector('#addLot')
       if(add)add.onclick=()=>{
         if(document.querySelectorAll('.openingLine').length>=20)return
         document.querySelector('#openingLines').insertAdjacentHTML('beforeend',line())
       }
     })
   }
   const suppliers=Object.fromEntries(state.suppliers.filter(s=>s.active).map(s=>[s.id,s.name]))
   if(!can('purchase'))return
   if(!Object.keys(suppliers).length){
     info.textContent+=' · Thêm nhà cung cấp để nhập hàng'
     return
   }
   button('Nhập hàng tại kho '+w,()=>{
     const body='<p>'+esc(row.C+' · '+row.E)+'</p><p>Chỉ nhập hàng mua mới theo chứng từ. Không cộng tồn từ danh sách KiotViet.</p>'+
       select('supplier','Nhà cung cấp',{'':'Chọn nhà cung cấp',...suppliers},'')+productFields()+unitField()+
       numeric('qty','Số lượng','',1,10000000)+numeric('cost','Giá nhập / đơn vị (₫)','',1,100000000)+lotFields(true)+
       numeric('fee','Chi phí nhập (₫)',0)+(can('pay')?numeric('paid','Đã trả nhà cung cấp (₫)',''):'<input type="hidden" name="paid" value="0"><p>Kế toán ghi nhận thanh toán.</p>')+
       '<p id="bill" aria-live="polite"></p>'
     setCommand(f=>({type:'purchase',warehouse:w,supplier:f.supplier,fee:Number(f.fee),paid:Number(f.paid),
       lines:[{sku:row.C,unit:f.unit||f.baseUnit,qty:Number(f.qty),cost:Number(f.cost),...firstLine(f),...(tracked?{lot:f.lot,expiry:f.expiry}:{})}]}))
     show('Nhập hàng kho '+esc(w),body,'Ghi phiếu nhập')
     wireBaseUnit()
     bill()
   },opened||!can('stockOpening')?'primary':'light')
 }
}
