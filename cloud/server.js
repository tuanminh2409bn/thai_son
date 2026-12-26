import {currentPhotos,mayEdit,inspect,edit} from './photo-edit.js'
import {version as photoVersion,grant} from './photos.js'
import {gunzipSync} from 'node:zlib'
import {createHash} from 'node:crypto'
import {transact} from './book.js'
import {Rejection} from './core/database.js'
import {preparePurchase,prepareOpening,conversions} from './intake.js'
let cache
const routes=new Set(['POST /photo-edit','POST /photos','POST /import/check','POST /import/save','GET /workspace','GET /status','GET /session','GET /state','POST /detail','POST /login','POST /logout','POST /users','POST /pnl','POST /archive','POST /action','POST /page','POST /export','GET /v2/bootstrap','POST /v2/order-detail'])
// All business operations are unlocked across all active warehouses and dynamic branches.
const permitted=new Set([
 'openShift','closeShift','warehouse','branch','cash','cashType','policy','creditRule','enablePoints',
 'staff','clock','attendance','payroll','setting','closePeriod',
 'special','cancelSpecial','voucher','opening','collect','pay','allocate',
 'purchase','stockOpening','stockDraft','stockDecision','count',
 'transfer','receive','cancelTransfer',
 'sell','quote','reserve','cancelTicket','exchange','return','quickReturn','supplierReturn',
 'deliver','inspectBack','cod'
])
function allowed(a){
 return permitted.has(a?.type)||(a?.type==='catalog'&&['customer','supplier','product'].includes(a.kind))
}
function reference(state,snapshot){
 const {user,actions}=state
 if(!user.scope.length||(user.role==='cashier'&&!actions.includes('sell')))return null
 return {products:snapshot.products,version:snapshot.hash}
}
export function decode({body,hash}){
 if(createHash('sha256').update(body).digest('hex')!==hash)throw Error('Snapshot integrity')
 const {headers,rows}=JSON.parse(gunzipSync(body,{maxOutputLength:24*1024*1024}))
 if(rows.length!==5301||Object.keys(headers).length!==71||new Set(rows.map(r=>r.C)).size!==5301||rows.some(r=>!r.C||!r.E))throw Error('Snapshot contents')
 const products=rows.map(({C,D,E,B,G,J,L,Q})=>({C,D,E,B,G,J,L,Q}))
 return {headers,rows,products,hash}
}
export async function serve(req,res,db){
 res.set('Cache-Control','private, no-store')
 res.set('X-Content-Type-Options','nosniff')
 const fail=(status,error)=>res.status(status).json({error})
 const {method,path:url,body:input}=req
 if(!routes.has(method+' '+url))return fail(404,'Không tìm thấy.')
 if((method==='POST'||req.headers.origin)&&req.headers.origin!=='https://phanbonthaison.web.app')return fail(403,'Sai nguồn.')
 const maxBytes=url==='/photo-edit'?8400000:['/import/check','/import/save'].includes(url)?2500000:131072
 if(method==='POST'&&(req.headers['content-type']!=='application/json'||req.rawBody.length>maxBytes))return fail(400,'Yêu cầu không hợp lệ.')
 const token=req.headers.cookie?.match(/(?:^|; *)__session=([0-9a-f]{64})(?:$|;)/)?.[1]
 if(url==='/action'&&!allowed(input))return fail(403,'Chức năng này chưa mở trên hệ thống.')
 if(!token&&!['/login','/status','/session','/logout'].includes(url))return fail(403,'Cần đăng nhập.')
 try{
  const lookup=['/photo-edit','/photos','/workspace','/state','/detail'].includes(url)
  const actor=req.headers['x-actor']
  const gate=async(sql,tx)=>{
   const product=url==='/action'&&input.type==='catalog'&&input.kind==='product'
   const importing=['/import/check','/import/save'].includes(url)
   if((url==='/action'&&(['purchase','stockOpening'].includes(input.type)||product))||importing){
    const snapshot=(await tx.get(db.doc('catalog/kv15122026'))).data()
    if(snapshot?.hash!==photoVersion)throw new Rejection(409,'Danh mục hàng hóa đã thay đổi. Tải lại trang rồi thử lại.')
    const {rows}=decode(snapshot)
    sql.preparePurchase=(user,a)=>preparePurchase(sql,user,a,rows)
    sql.prepareOpening=(user,a)=>prepareOpening(sql,user,a,rows)
    // KiotViet codes open only through an opening balance or purchase, which keep the pinned identity.
    if(product&&!sql.one('SELECT 1 FROM products WHERE sku=?',String(input.id))&&rows.some(r=>r.C===input.id))
     throw new Rejection(409,'Mã thuộc danh mục KiotViet. Mở mã tại Hàng hóa bằng Tồn đầu kỳ hoặc Nhập hàng.')
    if(importing&&Array.isArray(input?.rows)){
     const kvCodes=new Set(rows.map(r=>r.C))
     for(const r of input.rows){
      if(Array.isArray(r)&&r[0]==='HANG'&&!sql.one('SELECT 1 FROM products WHERE sku=?',String(r[1]))&&kvCodes.has(String(r[1])))
       throw new Rejection(409,'Mã '+r[1]+' thuộc danh mục KiotViet. Mở mã tại Hàng hóa bằng Tồn đầu kỳ hoặc Nhập hàng.')
     }
    }
   }
   // Two-step counts adjust products that already have a stock row at the target warehouse.
   if(url==='/action'&&input.type==='stockDraft'&&Array.isArray(input.lines)){
    const wh=String(input.warehouse??'')
    for(const l of input.lines)if(!sql.one('SELECT 1 FROM stock WHERE warehouse=? AND sku=?',wh,String(l?.sku)))
     throw new Rejection(409,'Mã chưa có tồn đầu kỳ hoặc phiếu nhập tại kho này. Ghi tồn đầu kỳ hoặc nhập hàng trước khi kiểm kê.')
   }
  }
  const result=await transact(db,lookup?{method:'GET',url:['/photos','/photo-edit'].includes(url)?'/v2/bootstrap':'/state',token}:{method,url,input,token,actor},{name:'production',gate})
  if(result.session!==undefined)res.set('Set-Cookie','__session='+result.session+'; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age='+(result.session?28800:0))
  if(!lookup||result.status!==200)return res.status(result.status).json(result.body)
  const {user,actions}=result.body
  const admin=user.role==='admin'&&actions.includes('viewCost')
  cache??=decode((await db.doc('catalog/kv15122026').get()).data())
  const snapshot=reference(result.body,cache)
  if(url==='/photo-edit'){
   if(!snapshot||!mayEdit(user)||actor!==user.login)return fail(403,'Không có quyền sửa ảnh.')
   if(snapshot.version!==photoVersion||input?.version!==photoVersion)return fail(409,'Cần tải lại danh mục.')
   if(!cache.rows.some(r=>r.C===input?.code))return fail(404,'Không tìm thấy hàng hóa.')
   return res.json(await edit(db,user,token,input))
  }
  if(url==='/photos'){
   if(!snapshot||actor!==user.login)return fail(403,'Chưa có quyền xem ảnh.')
   return res.json(grant(input,snapshot.version,process.env.THAISON_R2_READ,await currentPhotos(db)))
  }
  if(url==='/workspace'){
   if(snapshot?.version===photoVersion&&process.env.THAISON_R2_READ){
    try{snapshot.photos=await currentPhotos(db)}catch{console.error('Photo index unavailable')}
   }
   if(!admin){
    for(const product of result.body.products)delete product.cost
    result.body.actions=actions.filter(k=>k!=='viewCost')
   }
   return res.json({...result.body,reference:snapshot,stockLocked:false})
  }
  if(!snapshot)return fail(403,'Chưa có quyền tra cứu.')
  if(url==='/state')return res.json({user:{login:user.login,role:user.role},...snapshot})
  if(input?.version!==cache.hash)return fail(409,'Cần tải lại danh mục.')
  const row=cache.rows.find(r=>r.C===input.code)
  if(!row)return fail(404,'Không tìm thấy hàng hóa.')
  let album
  if(snapshot.version===photoVersion&&process.env.THAISON_R2_READ){
   try{album={...await inspect(db,row.C),editable:mayEdit(user)&&!!process.env.THAISON_R2_WRITE}}
   catch{console.error('Photo detail unavailable')}
  }
  // Conversion units that a base row will receive when it opens, in KiotViet base units.
  const units=row.R?{}:conversions(cache.rows,row,row.Q?.toLowerCase(),0)
  if(admin)return res.json({headers:cache.headers,row,album,units})
  const fields=['C','D','E','B','G','J','L','Q']
  const pick=obj=>Object.fromEntries(fields.map(k=>[k,obj[k]]))
  return res.json({headers:pick(cache.headers),row:pick(row),album,units})
 }catch(e){
  if(e instanceof Rejection)return fail(e.status,e.message)
  console.error('Catalog failed',e.name,e.code||'')
  return fail(503,'Chưa kết nối được danh mục.')
 }
}
