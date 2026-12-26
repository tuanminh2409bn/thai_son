import {editPhotos} from './photo-editor.js'
import {updateAlbum} from './photos.js'
import {productPhoto,offerPreload} from './photos.js'
import {esc} from './forms.js'
const $=s=>document.querySelector(s),main=$('#main'),modal=$('#dialog')
// KiotViet exports four decimals. Drop trailing zeros so 190310.4000 reads 190.310,4.
const fmt=v=>String(v??'').replace(/^-0(?:\.0+)?$/,'0').replace(/(\.\d*?)0+$/,'$1').replace(/\.$/,'').replace(/^(\-?\d+)(.*)$/,(_,a,b)=>a.replace(/\B(?=(\d{3})+(?!\d))/g,'.')+b.replace('.',','))
const norm=s=>s.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'').replaceAll('đ','d')
function show(k,x){
 if(['AG','AJ','AM','AP','AS','AV','AY','BB','BE','BH','BK','BN','BQ','BS'].includes(k)&&Number(x)>0&&Number(x)<100000)
  return new Date(Date.UTC(1899,11,30)+Math.round(Number(x)*86400)*1000).toLocaleString('vi-VN',{timeZone:'UTC',...(k==='BS'?{}:{dateStyle:'short'})})
 return ['J','L','K','H','O','P','S','X'].includes(k)?fmt(x):x
}
export function reference({products,version},api,control){
 main.className='kv'
 main.innerHTML='<section><div class="kvbar"><h1>Hàng hóa</h1><button data-do="ledgerGoods">Danh mục nghiệp vụ</button></div><p>KiotViet · 15/12/2026 · Tồn tại ngày xuất</p><input id="find" aria-label="Tìm hàng hóa" placeholder="Tìm tên, mã hàng, mã vạch hoặc nhóm" type="search"><div id="count" role="status"></div><div id="rows"></div><div class="kvnav"><button id="prev">Trước</button><span id="pos"></span><button id="next">Sau</button></div></section>'
 offerPreload($('#count'))
 const index=products.map(r=>({...r,key:norm([r.C,r.D,r.E,r.B,r.G].join(' '))}))
 let page=0,list=index
 function draw(){
  $('#rows').innerHTML=list.slice(page*40,page*40+40).map((r,i)=>'<button class="kvrow" data-i="'+i+'">'+productPhoto(version,r.C)+'<span><b>'+esc(r.E)+'</b><small>'+esc([r.C,r.G,r.B].filter(Boolean).join(' · '))+'</small></span><span class="kvnum">'+esc(fmt(r.J))+' ₫<small>Tồn '+esc(fmt(r.L))+' '+esc(r.Q)+'</small></span></button>').join('')
  $('#count').textContent=list.length.toLocaleString('vi-VN')+' mặt hàng'
  $('#pos').textContent=list.length?(page+1)+' / '+Math.ceil(list.length/40):'Không có kết quả'
  $('#prev').disabled=!page
  $('#next').disabled=(page+1)*40>=list.length
 }
 $('#find').oninput=e=>{page=0;const q=norm(e.target.value.trim());list=index.filter(r=>r.key.includes(q));draw()}
 for(const [id,step] of [['#prev',-1],['#next',1]])$(id).onclick=()=>{page+=step;draw();main.scrollTop=0}
 $('#rows').onclick=async e=>{
  const item=e.target.closest('button')
  if(!item)return
  const r=list[page*40+Number(item.dataset.i)]
  modal.innerHTML='<div class="kvbar"><h2 id="dialog-title">'+esc(r.E)+'</h2><button>Đóng</button></div><div class="kvinfo">Đang tải…</div>'
  modal.querySelector('button').onclick=()=>modal.close()
  modal.showModal()
  const box=$('.kvinfo')
  try{
   const {headers,row,album,units}=await api('/detail',{code:r.C,version})
   if(!box.isConnected||!modal.open||row.C!==r.C)return
   if(album){updateAlbum(r.C,album.ids);draw()}
   const gallery=!album?.editable?productPhoto(version,r.C,true):''
   box.innerHTML=(gallery?'<div class="kvphotos">'+gallery+'</div>':'')+Object.entries(headers).filter(([k])=>row[k]!=null&&row[k]!=='').map(([k,v])=>'<div><small>'+esc(k==='L'?'Tồn tại ngày xuất 15/12/2026':v)+'</small><strong>'+esc(show(k,row[k]))+'</strong></div>').join('')
   control?.(box,row,products.findIndex(p=>p.C===row.C),code=>{
     modal.close()
     $('#find').value=code
     page=0;list=index.filter(p=>p.C===code);draw()
   },units)
   if(album?.editable){
    const element=document.createElement('section')
    element.className='photoManager'
    box.prepend(element)
    editPhotos({element,code:r.C,version,album,api,draw,modal})
   }
  }catch(err){box.textContent=err.message}
 }
 draw()
}
