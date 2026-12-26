import {createHash} from 'node:crypto'
import {Rejection} from './core/database.js'
import {photos,version} from './photos.js'
import {sign} from './r2.js'
import {transact} from './book.js'

const sha=bytes=>createHash('sha256').update(bytes).digest('hex')
const idPattern=/^[a-f0-9]{64}$/
const reject=(status,message)=>{throw new Rejection(status,message)}
const root='photoAlbums/'+version
const album=(db,code)=>db.doc(root+'/items/'+sha(code))
const original=code=>Object.hasOwn(photos,code)?photos[code]:[]
const base=code=>({code,ids:original(code),rev:0})
export const mayEdit=user=>Array.isArray(user?.scope)&&user.scope.length>0&&['admin','keeper'].includes(user.role)
export function validate(input){
 if(!input||typeof input.code!=='string'||!input.code||input.code.length>128||
   !Number.isSafeInteger(input.rev)||input.rev<0||input.version!==version||
   Object.keys(input).length!==4||
   !(typeof input.cover==='string'&&idPattern.test(input.cover)||
     typeof input.image==='string'&&input.image.length>0&&input.image.length<=8388608))
  reject(400,'Thông tin ảnh không hợp lệ.')
}
export function choose(ids,id,adding){
 if(adding){
  if(ids.includes(id))return ids
  if(ids.length>=12)reject(409,'Mỗi mã được lưu tối đa 12 ảnh.')
  return [...ids,id]
 }
 const i=ids.indexOf(id)
 if(i<0)reject(400,'Ảnh không thuộc sản phẩm này.')
 return i===0?ids:[id,...ids.slice(0,i),...ids.slice(i+1)]
}
export async function prepare(raw){
 const {default:sharp}=await import('sharp')
 sharp.cache(false)
 try{
  const image=sharp(raw,{limitInputPixels:25000000,failOn:'warning'})
  const m=await image.metadata()
  if(!['jpeg','png','webp'].includes(m.format)||Math.min(m.width,m.height)<32||(m.pages||1)!==1)throw Error()
  const id=sha(raw)
  const files=[{key:'originals/'+id,body:raw,type:'image/'+m.format}]
  for(const side of [144,960]){
   const body=await image.clone().rotate().resize(side,side,{fit:'inside',withoutEnlargement:true})
     .webp({quality:side===144?82:88}).toBuffer()
   files.push({key:'display/'+id+'-'+side+'.webp',body,type:'image/webp'})
  }
  return {files,id}
 }catch{reject(400,'Ảnh không hợp lệ. Dùng JPEG, PNG hoặc WebP tĩnh, tối đa 25 triệu điểm ảnh.')}
}
async function store({key,body,type}){
 const credentials=JSON.parse(process.env.THAISON_R2_WRITE)
 const options={signal:AbortSignal.timeout(14000),redirect:'error'}
 const put=await fetch(sign(credentials,key,'PUT'),{...options,method:'PUT',body,
  headers:{'Content-Type':type,'Cache-Control':'private, no-store','If-None-Match':'*','Content-MD5':createHash('md5').update(body).digest('base64')}})
 await put.arrayBuffer()
 if(!put.ok&&put.status!==412)throw Error('R2 write')
 const get=await fetch(sign(credentials,key),options)
 if(!get.ok||get.headers.get('content-type')!==type||!body.equals(Buffer.from(await get.arrayBuffer())))throw Error('R2 verification')
}
// Read one version document and only fetch rows changed since the cached revision.
const caches=new WeakMap()
export async function currentPhotos(db){
 const previous=caches.get(db)
 const seq=(await db.doc(root).get()).data()?.seq??0
 if(!seq)return photos
 if(previous?.seq===seq)return previous.index
 const prior=previous?.seq<seq?previous:null
 const index={...(prior?.index??photos)}
 const rows=await db.doc(root).collection('items').where('seq','>',prior?.seq??0).get()
 for(const row of rows.docs){
  const {code,ids}=row.data()
  if(row.id!==sha(code)||!Array.isArray(ids)||!ids.length||ids.length>12||!ids.every(id=>idPattern.test(id)))throw Error('album')
  Object.defineProperty(index,code,{value:ids,enumerable:true,configurable:true})
 }
 if((caches.get(db)?.seq??0)<seq)caches.set(db,{seq,index})
 return index
}
export async function inspect(db,code){
 const value=(await album(db,code).get()).data()??base(code)
 return {ids:value.ids,rev:value.rev}
}
let processing=false
export async function edit(db,user,token,input){
 if(!mayEdit(user)||!process.env.THAISON_R2_WRITE)reject(403,'Không có quyền sửa ảnh.')
 validate(input)
 const {code,rev,cover,image}=input
 const adding=image!==undefined
 let id=cover,raw
 if(adding){
  raw=Buffer.from(image,'base64')
  if(raw.toString('base64')!==image||raw.length>6291456)reject(400,'Dữ liệu ảnh không hợp lệ.')
  id=sha(raw)
 }
 const change=old=>{
  const ids=choose(old.ids,id,adding)
  if(ids===old.ids)return null
  if(old.rev!==rev)reject(409,'Ảnh đã thay đổi. Mở lại sản phẩm trước khi lưu.')
  return ids
 }
 const old=await inspect(db,code)
 if(!change(old))return old
 if(adding){
  if(processing)reject(429,'Đang xử lý ảnh khác. Vui lòng thử lại.')
  processing=true
  try{
   const {files}=await prepare(raw)
   const writes=await Promise.allSettled(files.map(store))
   if(writes.some(r=>r.status==='rejected'))reject(503,'Chưa lưu được ảnh. Vui lòng thử lại.')
  }finally{processing=false}
 }
 // Recheck current grants and commit the pointer and audit together. No R2 side effects in transaction retries.
 const result=await transact(db,{method:'GET',url:'/v2/bootstrap',token},{name:'production',
  afterBootstrap:async(tx,auth)=>{
   if(!mayEdit(auth.user)||auth.user.login!==user.login||auth.user.rev!==user.rev)reject(403,'Quyền đã thay đổi.')
   const ref=album(db,code),head=db.doc(root)
   const [doc,clock,catalog]=await tx.getAll(ref,head,db.doc('catalog/kv15122026'))
   if(catalog.get('hash')!==version)reject(409,'Cần tải lại danh mục.')
   const before=doc.data()??base(code)
   const ids=change(before)
   if(!ids)return {ids:before.ids,rev:before.rev}
   const seq=(clock.data()?.seq??0)+1
   const next={code,ids,rev:rev+1,seq}
   tx.set(head,{seq})
   tx.set(ref,next)
   tx.create(ref.collection('history').doc(String(next.rev)),{...next,previous:before.ids,
    actor:user.login,at:new Date(),operation:adding?'add':'cover'})
   return {ids,rev:next.rev}
  }})
 if(result.status!==200)reject(result.status,result.body.error)
 return result.body
}
