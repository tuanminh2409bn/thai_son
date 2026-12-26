// Cache private bytes by content ID, never by the expiring R2 URL.
const version='cef6ca2a37eba89a824be7b4cb1aeddf642d86bd8768da2526c447c2dfbc5e3e'
const origin='https://d7e82b90c3bf2754f521a7e9014d39f1.r2.cloudflarestorage.com'
let active=null
export function setPhotos(reference,identity,post){
 if(active&&active.identity===identity&&reference?.version===version&&reference.photos){active.photos=reference.photos;return}
 if(active){
  active.stop.abort()
  for(const {url} of active.cache.values())URL.revokeObjectURL(url)
  for(const img of document.querySelectorAll('img[data-photo]'))img.remove()
  active=null
 }
 if(reference?.version===version&&reference.photos){
  active={identity,post,photos:reference.photos,stop:new AbortController(),cache:new Map(),bytes:0,pending:new Map(),batch:new Map(),timer:null}
 }
}
async function download(s,key,href){
 const u=new URL(href)
 if(u.origin!==origin||u.pathname!=='/devone-thaison-photos/display/'+key)throw Error()
 const res=await fetch(u,{credentials:'omit',redirect:'error',cache:'no-store',referrerPolicy:'no-referrer',
  signal:AbortSignal.any([s.stop.signal,AbortSignal.timeout(12000)])})
 if(!res.ok||res.headers.get('content-type')!=='image/webp')throw Error()
 const blob=await res.blob()
 if(!blob.size||blob.size>4000000||s!==active)throw Error()
 const url=URL.createObjectURL(blob)
 s.bytes+=blob.size
 s.cache.set(key,{url,size:blob.size})
 while(s.bytes>100000000){
  const [old,v]=s.cache.entries().next().value
  URL.revokeObjectURL(v.url);s.cache.delete(old);s.bytes-=v.size
 }
 return url
}
async function flush(s){
 s.timer=null
 const jobs=Array.from(s.batch.entries()).slice(0,128)
 for(const [key] of jobs)s.batch.delete(key)
 if(s.batch.size)s.timer=setTimeout(()=>flush(s),80)
 try{
  if(s!==active)throw Error()
  const links=await s.post('/photos',{version,keys:jobs.map(([k])=>k)})
  async function worker(){
   while(jobs.length){
    const [key,done]=jobs.shift()
    try{done(await download(s,key,links[key]))}catch{done(null)}
   }
  }
  await Promise.all(Array.from({length:6},worker))
 }catch(e){
  if(e.status===403&&active===s)setPhotos(null)
  for(const [,done] of jobs)done(null)
 }
}
function load(s,key){
 const item=s.cache.get(key)
 if(item){
  s.cache.delete(key);s.cache.set(key,item)
  return Promise.resolve(item.url)
 }
 if(!s.pending.has(key)){
  s.pending.set(key,new Promise(resolve=>{
   s.batch.set(key,resolve)
   s.timer??=setTimeout(()=>flush(s),30)
  }).finally(()=>s.pending.delete(key)))
 }
 return s.pending.get(key)
}
const visible=new IntersectionObserver(entries=>{
 for(const {target:img,isIntersecting} of entries){
  if(!isIntersecting)continue
  visible.unobserve(img)
  const s=active
  if(!s||!img.isConnected)continue
  load(s,img.dataset.photo).then(url=>{
   if(!img.isConnected||s!==active)return
   if(url)img.src=url
   else if(img.alt)img.replaceWith(document.createTextNode(img.alt+' · Không tải được'))
   else img.remove()
  })
 }
},{rootMargin:'180px'})
function track(node,observe){
 if(node.nodeType!==1)return
 const query='img[data-photo]'
 const visit=img=>observe?visible.observe(img):visible.unobserve(img)
 if(node.matches(query))visit(node)
 node.querySelectorAll(query).forEach(visit)
}
new MutationObserver(changes=>{
 for(const c of changes){
  c.removedNodes.forEach(n=>track(n,false))
  c.addedNodes.forEach(n=>track(n,true))
 }
}).observe(document.body,{childList:true,subtree:true})
export function productPhoto(v,sku,detail=false,style='kvthumb'){
 if(!active||v!==version||!Object.hasOwn(active.photos,sku))return ''
 const list=active.photos[sku]
 return list.slice(0,detail?list.length:1).filter(id=>/^[a-f0-9]{64}$/.test(id)).map((id,i)=>
  `<img class="${style}" decoding="async" alt="${detail?'Ảnh '+(i+1)+' / '+list.length:''}" data-photo="${id}-${detail?960:144}.webp">`).join('')
}
// Explicit opt-in. Browsers may not disclose network type.
export function offerPreload(container){
 const s=active
 if(!s||s.warming||navigator.connection?.saveData||navigator.connection?.type==='cellular')return
 const button=document.createElement('button')
 button.textContent='Tải trước ảnh nhỏ · khoảng 7 MB (nên dùng Wi-Fi)'
 button.className='link'
 container.after(button)
 button.onclick=async()=>{
  if(s.warming||s!==active)return
  s.warming=true;button.disabled=true
  const keys=[...new Set(Object.values(s.photos).map(ids=>ids[0]+'-144.webp'))]
  let n=0
  for(let i=0;i<keys.length&&s===active&&button.isConnected;i+=100){
   if(navigator.connection?.saveData||navigator.connection?.type==='cellular')break
   button.textContent='Đã tải '+n+' / '+keys.length+' ảnh'
   const got=await Promise.all(keys.slice(i,i+100).map(k=>load(s,k)))
   n+=got.filter(Boolean).length
   if(got.every(v=>!v))break
  }
  button.textContent='Đã tải '+n+' / '+keys.length+' ảnh'
  s.warming=false;button.disabled=n===keys.length
 }
}

export function updateAlbum(code,ids){
 if(!active)return
 if(ids.length)active.photos[code]=ids
 else delete active.photos[code]
}
