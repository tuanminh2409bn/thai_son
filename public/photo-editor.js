import {productPhoto,updateAlbum} from './photos.js'
import {esc} from './forms.js'

function canvasFor(image,w,h){
 const canvas=document.createElement('canvas')
 const ratio=Math.min(1,2048/Math.max(w,h))
 canvas.width=Math.round(w*ratio);canvas.height=Math.round(h*ratio)
 const ctx=canvas.getContext('2d')
 ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height)
 ctx.drawImage(image,0,0,canvas.width,canvas.height)
 return canvas.toDataURL('image/jpeg',.9)
}

export function editPhotos({element,code,version,album,api,draw,modal}){
 const find=s=>element.querySelector(s)
 let {ids,rev}=album
 let preview='',stream,busy=false,turn=0,closed=false
 function stop(){
  turn++
  stream?.getTracks().forEach(track=>track.stop())
  stream=null
 }
 const live=()=>!closed&&element.isConnected&&modal.open
 modal.addEventListener('close',()=>{closed=true;stop();element.replaceChildren()},{once:true})
 const message=text=>{if(live())find('[role=status]').textContent=text}
 function render(note=''){
  stop()
  if(note)element.parentElement.scrollTop=0
  updateAlbum(code,ids)
  draw()
  element.innerHTML=`<header><b>Ảnh sản phẩm</b><span>${ids.length} / 12</span></header>
   <p>Mã hàng · ${esc(code)}</p>
   <div class="photoActions">
   <button type="button" class="primary" data-cam>Chụp ảnh</button>
   <button type="button" data-pick>Thêm ảnh</button>
   <input type="file" hidden accept="image/jpeg,image/png,image/webp">
   </div><div class="photoDraft"></div><p role="status"></p>
   <div class="photoTiles"></div>`
  const tiles=find('.photoTiles')
  const images=document.createElement('template')
  images.innerHTML=productPhoto(version,code,true)
  const pics=[...images.content.children]
  ids.forEach((id,i)=>{
   const tile=document.createElement('section')
   if(pics[i])tile.append(pics[i])
   if(i===0||id===ids[0])tile.insertAdjacentHTML('beforeend','<b>Ảnh đại diện</b>')
   else{
    const button=document.createElement('button')
    button.type='button';button.textContent='Đặt làm đại diện'
    button.onclick=()=>save({cover:id})
    tile.append(button)
   }
   tiles.append(tile)
  })
  if(!ids.length)tiles.textContent='Chưa có ảnh. Ảnh đầu tiên sẽ làm đại diện.'
  const file=find('input')
  find('[data-pick]').onclick=()=>{file.removeAttribute('capture');file.click()}
  find('[data-cam]').onclick=async()=>{
   if(navigator.maxTouchPoints>0||!navigator.mediaDevices?.getUserMedia){
    file.setAttribute('capture','environment');file.click();return
   }
   stop()
   find('.photoDraft').replaceChildren()
   const n=turn
   message('Đang mở camera…')
   try{
    const media=await navigator.mediaDevices.getUserMedia({video:{width:{ideal:1920},facingMode:{ideal:'environment'}},audio:false})
    if(!live()||turn!==n){media.getTracks().forEach(t=>t.stop());return}
    stream=media
    find('.photoDraft').innerHTML='<video autoplay muted playsinline></video><div class="photoActions"><button class="primary" data-snap>Chụp</button><button data-cancel>Hủy</button></div>'
    const v=find('video')
    v.srcObject=media
    find('[data-snap]').onclick=()=>{if(v.videoWidth)confirmImage(canvasFor(v,v.videoWidth,v.videoHeight))}
    find('[data-cancel]').onclick=()=>render()
    message('')
   }catch{if(n===turn)message('Không mở được camera. Kiểm tra quyền hoặc chọn Thêm ảnh.')}
  }
  file.onchange=async()=>{
   const f=file.files?.[0]
   file.value=''
   if(!f)return
   stop()
   const n=turn
   try{
    if(f.size>20971520||!['image/jpeg','image/png','image/webp'].includes(f.type))throw Error()
    const img=await createImageBitmap(f)
    try{
     if(!live()||n!==turn)return
     if(Math.min(img.width,img.height)<32||img.width*img.height>50000000)throw Error()
     confirmImage(canvasFor(img,img.width,img.height))
    }finally{img.close()}
   }catch{if(n===turn)render('Chọn ảnh JPEG, PNG hoặc WebP hợp lệ, tối đa 20 MB và 50 triệu điểm ảnh.')}
  }
  if(ids.length>=12){
   find('.photoActions').hidden=true
   note=note||'Đã đủ 12 ảnh.'
  }
  message(note)
 }
 function confirmImage(data){
  stop()
  preview=data.split(',')[1]
  if(!preview||preview.length>8388608){preview='';render('Ảnh quá lớn. Vui lòng chọn ảnh nhỏ hơn.');return}
  find('.photoDraft').innerHTML='<img alt="Ảnh sắp thêm"><div class="photoActions"><button data-save class="primary">Lưu ảnh</button><button data-cancel>Hủy</button></div>'
  find('.photoDraft img').src=data
  find('[data-save]').onclick=()=>save({image:preview})
  find('[data-cancel]').onclick=()=>{preview='';render()}
  find('.photoActions').hidden=true
  find('.photoTiles').hidden=true
  message('Kiểm tra đúng sản phẩm trước khi lưu.')
 }
 async function save(change){
  if(!live()||busy)return
  busy=true
  stop()
  find('.photoDraft video')?.remove()
  const buttons=[...element.querySelectorAll('button')]
  buttons.forEach(b=>b.disabled=true)
  message('Đang lưu ảnh…')
  try{
   const result=await api('/photo-edit',{version,code,rev,...change})
   if(!live())return
   const duplicate=rev===result.rev
   ids=result.ids;rev=result.rev;preview=''
   render(duplicate?'Ảnh đã có trong sản phẩm.':change.cover?'Đã đổi ảnh đại diện.':'Đã thêm ảnh.')
  }catch(e){
   if(live()){
    element.parentElement.scrollTop=0
    if(![403,409].includes(e.status))buttons.forEach(b=>b.disabled=false)
    message(e.status?e.message:'Chưa xác nhận được kết quả. Mở lại sản phẩm để kiểm tra.')
   }
  }finally{busy=false}
 }
 render()
}
