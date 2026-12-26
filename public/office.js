import {esc,options,displayQty} from './forms.js'
import {icon} from './art.js'
import {vnDate} from './reports.js'

export function navigation(allowed,current,can){
 const sections=[
  ['Tổng quan','overview',[['overview','Tổng quan']]],
  ['Hàng hóa','box',[['goods','Danh sách hàng hóa'],['prices','Thiết lập giá'],['warehouse','Kho hàng'],['counts','Kiểm kho và xuất dùng'],['transit','Chuyển kho']]],
  ['Mua hàng','truck',[['list:supplier','Nhà cung cấp'],['buying','Nhập hàng'],['buybacks','Trả hàng nhập']]],
  ['Đơn hàng','orders',[['tickets','Đặt hàng và báo giá'],['orders','Hóa đơn'],['returns','Trả hàng'],['delivery','Giao hàng']]],
  ['Khách hàng','people',[['people','Khách hàng'],['age','Tuổi nợ đại lý'],['list:customer','Hồ sơ khách hàng'],['rewards','Hạng và chiết khấu']]],
  ['Nhân viên','user',[['staff','Nhân viên và lương'],['list:user','Tài khoản'],['shifts','Ca bán hàng']]],
  ['Sổ quỹ','cash',[['cashbook','Sổ quỹ']]],
  ['Báo cáo','report',[['report','Báo cáo'],['periods','Kỳ đã chốt']]],
  ['Thiết lập','settings',[['list:branch','Chi nhánh'],['list:warehouse','Kho hàng'],['list:cashType','Nhóm thu chi'],['printing','Mẫu in và chuyển khoản'],['list:audit','Nhật ký'],['list:product','Quản lý danh mục']]],
  ['Bán hàng','sale',[['sale','Bán hàng']]]
 ]
 const route=(key,name,svg='')=>'<button data-do="route" data-key="'+key+'" '+(key===current?'aria-current="page"':'')+'>'+svg+name+'</button>'
 return '<nav aria-label="Chức năng">'+sections.map(([name,id,items])=>{
   const visible=items.filter(([k])=>allowed.includes(k.split(':')[0])&&(!['list:user','list:branch','list:warehouse','list:cashType','list:audit'].includes(k)||can('users')))
   if(!visible.length)return ''
   const direct=visible.length===1&&visible[0][1]===name
   const label=icon(id)+name
   return direct?route(visible[0][0],name,icon(id)):
    '<details class="category'+(visible.some(([k])=>k===current)?' current':'')+'"><summary>'+label+'</summary><div class="flyout">'+visible.map(([k,n])=>route(k,n)).join('')+'</div></details>'
 }).join('')+'</nav>'
}

import {filteredRows,sortedRows} from './list-data.js'
export {filteredRows}
const cmp=new Intl.Collator('vi',{numeric:true,sensitivity:'base'})
// Bind only rows already rendered through the role- and warehouse-scoped view.
export function directory(main,{title,placeholder,actions='',html,records,exportRows,filters,remote,collapsed=[]}){
 const groups=[...new Set(records.flatMap(r=>Object.keys(r.facets)))]
 const dated=records.some(r=>r.date)
 const fields=groups.map((label,i)=>{
   const values=[...new Set(records.map(r=>r.facets[label]).filter(Boolean))].sort(cmp.compare)
   if(filters.facets[label]&&!values.includes(filters.facets[label]))values.push(filters.facets[label])
   if(!values.length)return ''
   return '<label>'+esc(label)+'<select data-facet="'+i+'"><option value="">Tất cả</option>'+options(Object.fromEntries(values.map(v=>[v,v])),filters.facets[label])+'</select></label>'
 }).join('')
 if(!dated){filters.from='';filters.to=''}
 main.innerHTML=`<div class="directory">
  <h1>${title}</h1>
  <div class="dirBar"><label class="search">${icon('search')}<input type="search" id="lookup" maxlength="200" aria-label="Tìm trong danh sách" placeholder="${placeholder}" value="${esc(filters.query)}"></label>
  <div class="tools">${actions}${exportRows?'<button id="fileOut" title="Xuất tất cả dòng đã lọc theo mẫu Excel, kể cả cột ẩn">'+icon('download',16)+'Xuất file</button>':''}
  <details class="columns"><summary title="Ẩn hiện cột" aria-label="Ẩn hiện cột">${icon('list')}</summary><div></div></details></div></div>
  <details class="criteria" open><summary>${icon('filter',16)} Bộ lọc</summary><div>
  ${fields}${dated?'<label>Từ ngày<input type="date" id="startAt" value="'+filters.from+'"></label><label>Đến ngày<input type="date" id="endAt" value="'+filters.to+'"></label>':''}
  <p class="matchCount" role="status"></p><button id="clearSearch" class="link">Xóa bộ lọc</button></div></details>
  <section class="resultList">${html}<div class="pager"><label>Hiển thị <select aria-label="Số dòng mỗi trang">${options({'10':10,'20':20,'50':50},String(filters.limit))}</select></label><span></span><button aria-label="Trang trước">${icon('back',16)}</button><button aria-label="Trang sau">${icon('arrow',16)}</button></div></section>
 </div>`
 const $=s=>main.querySelector(s)
 if(matchMedia('(max-width: 760px)').matches)$('.criteria').open=false
 for(const k of Object.keys(filters.facets))if(!groups.includes(k))delete filters.facets[k]
 const body=$('tbody'),nodes=Array.from(body.rows),headers=Array.from($('thead tr').cells)
 const labels=headers.map(c=>c.textContent)
 const preferences=JSON.stringify(['ts.columns.v2',filters.owner,title,labels])
 try{
   const saved=JSON.parse(localStorage.getItem(preferences))
   if(Array.isArray(saved))filters.hidden=new Set(saved.filter(i=>Number.isInteger(i)&&i>0&&i<labels.length))
   else if(!filters.hidden.size)filters.hidden=new Set(labels.flatMap((v,i)=>collapsed.includes(v)?[i]:[]))
 }catch{}
 const choices=$('.columns div')
 const blank=document.createElement('p')
 blank.className='blank'
 $('.table .blank')?.remove()
 $('.table').append(blank)
 const [prev,next]=main.querySelectorAll('.pager button')
 const dataset=remote?records:records.map((r,i)=>({...r,node:nodes[i],search:[r.search,...Array.from(nodes[i].cells,c=>c.textContent)].join(' ')}))
 let matching=[]
 const lookup=new Map(records.map((r,i)=>[r.key,nodes[i]]))
 let request=0,delay
 const draw=()=>{
   if(remote){
     const seq=++request
     const status=$('.matchCount')
     clearTimeout(delay)
     body.replaceChildren()
     blank.hidden=true
     prev.disabled=next.disabled=true
     if(exportRows)$('#fileOut').disabled=true
     status.textContent='Đang tải…'
     $('.pager span').textContent=''
     delay=setTimeout(async()=>{
       if(!status.isConnected)return
       try{
         const {total,page,rows}=await remote(filters)
         if(seq!==request||!status.isConnected)return
         const items=rows.map(r=>lookup.get(r.key))
         if(items.some(el=>!el))throw Error('Danh sách đã thay đổi. Vui lòng làm mới.')
         filters.page=page
         present(total,items)
       }catch(e){
         if(seq===request&&status.isConnected){
           status.textContent='Không tải được dữ liệu.'
           blank.hidden=false;blank.textContent=e.message
         }
       }
     },filters.query?220:0)
     return
   }
   matching=filteredRows(dataset,filters)
   if(filters.sort!==null){
     const val=r=>r.sort?.[filters.sort]??r.node.cells[filters.sort]?.textContent??''
     matching.sort((a,b)=>{
       const x=val(a),y=val(b)
       return filters.dir*(typeof x==='number'&&typeof y==='number'?x-y:cmp.compare(x,y))
     })
   }
   present(matching.length)
 }
 const present=(count,items)=>{
   filters.page=Math.min(filters.page,Math.max(0,Math.ceil(count/filters.limit)-1))
   const start=filters.page*filters.limit
   body.replaceChildren(...(items??matching.slice(start,start+filters.limit).map(r=>r.node)))
   blank.hidden=!!count
   blank.textContent=filters.from&&filters.to&&filters.from>filters.to?'Ngày bắt đầu phải trước hoặc bằng ngày kết thúc.':dataset.length?'Không có kết quả phù hợp.':'Chưa có dữ liệu tại kho này.'
   $('.matchCount').textContent=displayQty(count)+' kết quả'
   $('.pager span').textContent=count?displayQty(start+1)+' – '+displayQty(Math.min(count,start+filters.limit))+' / '+displayQty(count):'0 / 0'
   prev.disabled=!start
   next.disabled=start+filters.limit>=count
   if(exportRows)$('#fileOut').disabled=!count
 }
 headers.forEach((h,i)=>{
   const label=labels[i]
   if(!label||['Xử lý','Thao tác'].includes(label))return
   const sort=document.createElement('button')
   sort.textContent=label
   const sorted=()=>h.setAttribute('aria-sort',filters.sort!==i?'none':filters.dir===1?'ascending':'descending')
   sorted()
   sort.onclick=()=>{
     filters.dir=filters.sort===i?-filters.dir:1
     filters.sort=i
     filters.page=0
     headers.forEach(c=>c.setAttribute('aria-sort','none'))
     sorted();draw()
   }
   h.replaceChildren(sort)
   if(i===0||label==='Tên hàng')return
   const line=document.createElement('label'),check=document.createElement('input')
   check.type='checkbox'
   check.checked=!filters.hidden.has(i)
   const toggle=()=>{h.hidden=!check.checked;for(const node of nodes)node.cells[i].hidden=!check.checked}
   check.onchange=()=>{check.checked?filters.hidden.delete(i):filters.hidden.add(i);toggle();try{localStorage.setItem(preferences,JSON.stringify([...filters.hidden]))}catch{$('.matchCount').textContent='Chỉ lưu cột trong phiên này.'}}
   toggle()
   line.append(check,label);choices.append(line)
 })
 const refresh=()=>{filters.page=0;draw()}
 $('#lookup').oninput=e=>{filters.query=e.target.value;refresh()}
 for(const sel of main.querySelectorAll('[data-facet]'))sel.onchange=()=>{filters.facets[groups[sel.dataset.facet]]=sel.value;refresh()}
 if(dated){
   $('#startAt').onchange=e=>{filters.from=e.target.value;refresh()}
   $('#endAt').onchange=e=>{filters.to=e.target.value;refresh()}
 }
 $('#clearSearch').onclick=()=>{
   Object.assign(filters,{query:'',facets:{},from:'',to:''})
   for(const e of main.querySelectorAll('.criteria input,.criteria select,#lookup'))e.value=''
   refresh()
 }
 $('.pager select').onchange=e=>{filters.limit=+e.target.value;refresh()}
 prev.onclick=()=>{filters.page--;draw()}
 next.onclick=()=>{filters.page++;draw()}
 if(exportRows)$('#fileOut').onclick=()=>exportRows((remote?sortedRows(records,filters):matching).map(r=>r.values))
 draw()
}
export const newFilters=()=>({query:'',page:0,limit:20,sort:null,dir:1,facets:{},from:'',to:'',hidden:new Set()})
export const eventRow=(e,facets,values)=>({facets:{...facets,'Người tạo':e?.actor},date:e?.time?vnDate(e.time):'',values})
export function wireMenu(top){
 const nav=top.querySelector('nav')
 const menus=nav.querySelectorAll('.category')
 const closeOthers=current=>{for(const el of menus)if(el!==current)el.open=false}
 for(const el of menus){
   let hover=false
   el.addEventListener('pointerenter',e=>{
     if(e.pointerType!=='mouse'||!matchMedia('(min-width: 1100px)').matches)return
     closeOthers(el)
     hover=true
     el.open=true
   })
   el.addEventListener('pointerleave',()=>{
     if(hover)el.open=false
     hover=false
   })
   el.querySelector('summary').addEventListener('click',e=>{
     closeOthers(el)
     if(hover&&e.detail) e.preventDefault()
     hover=false
   })
   el.addEventListener('focusout',e=>{if(e.relatedTarget&&!el.contains(e.relatedTarget))el.open=false})
 }
 const active=nav.querySelector('[aria-current]')?.closest('.category,nav > button')
 if(active&&nav.scrollWidth>nav.clientWidth){
   const box=active.getBoundingClientRect()
   nav.scrollLeft+=box.left-(nav.clientWidth-box.width)/2
 }
}
