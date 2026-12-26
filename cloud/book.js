import {fitsWrite,measure} from './capacity.js'
import {localTarget} from './targets.js'
import {gzipSync,gunzipSync} from 'node:zlib'
import {createHash} from 'node:crypto'
import {Database,check,Rejection,seedSchema6,object} from './core/database.js'
import {verifyDeposits,verifyReceipts} from './core/commerce.js'
import {verifyLots} from './core/lots.js'
import {dispatch} from './core/api.js'
import {bootstrap,verifyAccounts,account,rights} from './core/auth.js'
import {verifyDeliveries} from './core/dispatch.js'
import {unpackArchive,filterArchive} from './core/periods.js'

// Firestore controls serialization. Each transaction gets its own ephemeral SQL workspace.
// The manifest and all modified pages commit together, including idempotency and sessions.
const checksum=b=>createHash('sha256').update(b).digest('hex')
const tables=db=>db.all("SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").map(r=>r.name)
const limit=700000
function pages(db){
 const out=new Map()
 for(const name of tables(db)){
   let page=0,lines=[],bytes=0
   function flush(){
     if(!lines.length)return
     const body=gzipSync(lines.join('\n'))
     check(body.length<=limit,'Phiếu lớn hơn giới hạn lưu trữ.',413)
     out.set(name+'-'+page++,{body,hash:checksum(body)})
     lines=[];bytes=0
   }
   for(const row of db.db.prepare('SELECT * FROM '+name+' ORDER BY rowid').iterate()){
     const line=JSON.stringify(Object.values(row))
     const n=Buffer.byteLength(line)+1
     check(n<4000000,'Phiếu quá lớn.',413)
     if(bytes+n>limit||lines.length===256)flush()
     lines.push(line);bytes+=n
   }
   flush()
 }
 return out
}
// Partial restoration is read-only. Always include current grants, restrictions
// (audit), epoch and event versions. Include FK parents for every selected table.
function readTables(action){
 if(action?.method==='GET'&&action.url==='/session')return new Set(['meta','users','sessions'])
 if(action?.method==='GET'&&action.url==='/v2/bootstrap')return new Set(['meta','users','sessions','grants','branches','warehouses','audit','events','policies'])
 if(action?.method==='POST'&&action.url==='/archive')return new Set(['meta','users','sessions','grants','branches','warehouses','audit','events','periods'])
 if(action?.method!=='POST'||action.url!=='/page')return null
 const documents=['partners','documents']
 const byList={
   goods:['products','stock','specials'],people:[...documents,'policies','periods','carry','rewards'],
   supplier:documents,orders:documents,buying:documents,age:documents,
   delivery:[...documents,'delivery'],tickets:['tickets'],shifts:['shifts'],
   transit:['products','transfers'],counts:[],cashbook:['cashTypes'],buybacks:[],returns:[],receipts:[]
 }
 const list=action.input?.list
 if(typeof list!=='string'||!Object.hasOwn(byList,list))return null
 return new Set(['meta','users','sessions','grants','branches','warehouses','audit','events',...byList[list]])
}
async function restore(db,tx,ref,manifest,selected,meter){
 const names=tables(db)
 let keys=Object.keys(manifest.hashes).filter(k=>!selected||selected.has(k.split('-')[0])).sort((a,b)=>a.localeCompare(b,'en',{numeric:true}))
 check([3,4,5,6].includes(manifest.schema)&&keys.includes('meta-0')&&keys.length<=3000,'Hệ thống tạm ngừng ghi để bảo vệ dữ liệu. Liên hệ bộ phận hỗ trợ.',503)
 // Goods and bootstrap only need max(seq). Events are in INTEGER PRIMARY KEY
 // order. Restore all parents when special prices or policies reference events.
 const parent=selected?.has('specials')?'specials':selected?.has('policies')&&!selected.has('documents')?'policies':null
 if(parent&&!keys.some(k=>k.startsWith(parent+'-'))){
   const history=keys.filter(k=>k.startsWith('events-'))
   if(history.length>1&&history.every((k,i)=>k==='events-'+i)){
     keys=keys.filter(k=>!k.startsWith('events-')||k===history.at(-1))
   }
 }
 if(meter)meter.reads+=keys.length
 const docs=await tx.getAll(...keys.map(k=>ref.collection('pages').doc(k)))
 db.tx(()=>{
   db.db.exec('PRAGMA defer_foreign_keys=ON')
   for(const name of names)db.run('DELETE FROM '+name)
   for(const snapshot of docs){
     const [name]=snapshot.id.split('-')
     const body=snapshot.get('body')
     check(names.includes(name)&&body&&checksum(body)===manifest.hashes[snapshot.id],'Hệ thống tạm ngừng ghi để bảo vệ dữ liệu. Liên hệ bộ phận hỗ trợ.',503)
     const cols=db.all('PRAGMA table_info('+name+')')
     const insert=db.db.prepare('INSERT INTO '+name+' VALUES('+cols.map(()=>'?').join(',')+')')
     // Schema 3 pages predate products.units. Its default '{}' keeps old rows unchanged.
     const legacy=manifest.schema===3&&name==='products'?db.db.prepare('INSERT INTO products('+cols.slice(0,-1).map(c=>c.name).join(',')+') VALUES('+cols.slice(1).map(()=>'?').join(',')+')'):null
     for(const line of gunzipSync(body,{maxOutputLength:4000000}).toString().split('\n')){
       const values=JSON.parse(line)
       check(Array.isArray(values)&&(values.length===cols.length||legacy&&values.length===cols.length-1),'Hệ thống tạm ngừng ghi để bảo vệ dữ liệu. Liên hệ bộ phận hỗ trợ.',503)
       ;(values.length===cols.length?insert:legacy).run(...values)
     }
   }
   // Schema 3/4 books predate the dynamic branches table. Seed the legacy pair.
   if(manifest.schema<5&&(!selected||selected.has('branches'))&&!manifest.hashes['branches-0']){
     db.run("INSERT INTO branches(id,name,active,rev) VALUES (1,'Chi nhánh 1',1,1),(2,'Chi nhánh 2',1,1)")
   }
   // Schema 3-5 books predate cash categories. Seed the defaults once.
   if(manifest.schema<6&&(!selected||selected.has('cashTypes'))&&!manifest.hashes['cashTypes-0'])seedSchema6(db.db)
   check(!db.one('PRAGMA foreign_key_check')&&db.one('SELECT epoch FROM meta')?.epoch===manifest.epoch,'Hệ thống tạm ngừng ghi để bảo vệ dữ liệu. Liên hệ bộ phận hỗ trợ.',503)
   // /page, /session and /v2/bootstrap intentionally restore only a read-only subset.
   if(!selected||selected.has('tickets'))verifyDeposits(db.db,503)
   if(!selected)verifyReceipts(db.db,503)
   if(!selected)verifyLots(db.db,503)
   if(!selected||selected.has('delivery'))verifyDeliveries(db.db,503)
   if(!selected||selected.has('audit'))verifyAccounts(db.db,503)
 })
}
function persist(db,tx,ref,manifest,checked,meter,existingArchive){
 const next=pages(db),hashes={}
 let size=0,changed=0
 for(const [key,{body,hash}] of next){
   hashes[key]=hash
   if(hash===manifest.hashes[key])continue
   changed++
   size+=body.length
   tx.set(ref.collection('pages').doc(key),{body})
 }
 for(const key of Object.keys(manifest.hashes))if(!next.has(key)){
   changed++
   tx.delete(ref.collection('pages').doc(key))
 }
 const archives={...(manifest.archives??{})}
 if(db.pendingArchive){
   const arch=db.pendingArchive
   check(!archives[arch.month]&&!existingArchive?.exists,'Kho lưu trữ tháng này đã tồn tại.',409)
   const archRef=ref.collection('archives').doc(arch.month)
   for(const [k,{body}] of arch.pages){
     changed++
     size+=body.length
     tx.set(archRef.collection('pages').doc(k),{body})
   }
   const archMeta={schema:6,month:arch.month,epoch:arch.epoch,closeEvent:arch.closeEvent,
     closedBy:arch.closedBy,closedAt:arch.closedAt,bookRevision:manifest.revision+1,
     counts:arch.counts,hashes:arch.hashes,archiveHash:arch.archiveHash}
   changed++
   size+=Buffer.byteLength(JSON.stringify(archMeta))
   tx.set(archRef,archMeta)
   archives[arch.month]=arch.archiveHash
 }
 check(fitsWrite(changed,size)&&next.size<=3000,
   db.pendingArchive?'Kỳ chốt quá lớn cho một lần ghi. Hãy chốt sớm hơn theo từng tháng.':'Phiếu quá lớn. Hãy chia thành nhiều phiếu nhỏ hơn.',413)
 const previews=Object.fromEntries(checked)
 if(changed||JSON.stringify(previews)!==JSON.stringify(manifest.previews)){
   if(meter)meter.mutations+=changed+1
   tx.set(ref,{schema:6,revision:manifest.revision+1,epoch:db.one('SELECT epoch FROM meta').epoch,hashes,previews,
     ...(Object.keys(archives).length?{archives}:{})})
   if(meter)return measure(next)
 }
}
async function readArchive(db,tx,ref,action,meter){
 const user=account(db,action.token)
 if(action.actor)check(user.login===action.actor,'Bạn cần đăng nhập lại.',403)
 const actions=rights(db,user)
 check(actions.includes('report'),'Không có quyền xem kỳ đã chốt.',403)
 check(object(action.input)&&typeof action.input.month==='string'&&/^\d{4}-(0[1-9]|1[0-2])$/.test(action.input.month),'Tháng không hợp lệ.')
 const month=action.input.month
 const period=db.one('SELECT * FROM periods WHERE month=?',month)
 check(period,'Chưa chốt kỳ cho tháng này.',404)
 const archRef=ref.collection('archives').doc(month)
 if(meter)meter.reads++
 const archDoc=await tx.get(archRef)
 check(archDoc.exists,'Không tìm thấy kho lưu trữ kỳ này.',503)
 const archManifest=archDoc.data()
 check(archManifest.epoch===db.one('SELECT epoch FROM meta').epoch&&archManifest.month===month,'Kho lưu trữ không khớp sổ hiện hành.',503)
 const keys=Object.keys(archManifest.hashes??{}).sort((a,b)=>a.localeCompare(b,'en',{numeric:true}))
 const pageMap=new Map()
 if(keys.length){
   if(meter)meter.reads+=keys.length
   const snaps=await tx.getAll(...keys.map(k=>archRef.collection('pages').doc(k)))
   for(const snap of snaps)pageMap.set(snap.id,snap.get('body'))
 }
 const {records}=unpackArchive(archManifest,pageMap,period.archiveHash)
 return {status:200,body:{month,archiveHash:period.archiveHash,...filterArchive(records,user,actions,db)}}
}
export async function transact(firestore,action,{initialize=false,meter,name,gate,afterBootstrap}={}){
 const target=localTarget(name,firestore.projectId)
 const ref=firestore.doc(target.book)
 let capacity
 const committed=await firestore.runTransaction(async tx=>{
   capacity=undefined
   if(meter){meter.attempts++;meter.reads++}
   const root=await tx.get(ref)
   let setup
   if(!root.exists&&!initialize){
     if(meter)meter.reads++
     const invite=firestore.doc(target.book+'Setup')
     setup=(await tx.get(invite)).data()
     if(!setup)throw new Rejection(503,'Hệ thống chưa sẵn sàng. Liên hệ bộ phận hỗ trợ.')
     if(action.method==='GET'&&action.url==='/status')return {status:200,body:{setup:true,session:null}}
     check(setup.expires>Date.now(),'Mã khởi tạo đã hết hạn. Tạo mã mới trên máy quản trị.',403)
     check(action.method==='POST'&&action.url==='/setup','Chưa khởi tạo quản trị viên.',403)
   }
   const manifest=root.data()??{revision:0,hashes:{},previews:{}}
   const db=new Database(':memory:')
   db.directorCostOnly=name==='production'
   try{
     const selected=initialize?null:readTables(action)
     if(root.exists)await restore(db,tx,ref,manifest,selected,meter)
     let existingArchive
     if(action.method==='POST'&&action.url==='/action'&&action.input?.type==='closePeriod'
       &&typeof action.input?.month==='string'&&/^\d{4}-(0[1-9]|1[0-2])$/.test(action.input.month)){
       if(meter)meter.reads++
       existingArchive=await tx.get(ref.collection('archives').doc(action.input.month))
     }
     if(gate)await gate(db,tx)
     if(setup)db.run('INSERT INTO bootstrap VALUES(1,?,?)',setup.digest,setup.expires)
     const checked=new Map(Object.entries(manifest.previews))
     let result
     try{
       result=initialize?bootstrap(db)
         :action.method==='POST'&&action.url==='/archive'?await readArchive(db,tx,ref,action,meter)
         :await dispatch(db,{...action,sample:target.sample},checked)
     }catch(e){
       if(initialize||!(e instanceof Rejection))throw e
       // Failed logins must retain the rate-limiter update. Business writes roll back in Store.
       result={status:e.status,body:{error:e.message}}
     }
     if(afterBootstrap&&action.method==='GET'&&action.url==='/v2/bootstrap'&&result.status===200){
       result={status:200,body:await afterBootstrap(tx,result.body)}
     }
     if(setup){
       if(result.status!==200)return result
       if(meter)meter.mutations++
       tx.delete(firestore.doc(target.book+'Setup'))
     }
     if(initialize||action.method==='POST'&&!['/page','/v2/order-detail','/pnl','/archive'].includes(action.url)){
       check(!selected,'Hệ thống tạm ngừng ghi để bảo vệ dữ liệu. Liên hệ bộ phận hỗ trợ.',503)
       capacity=persist(db,tx,ref,manifest,checked,meter,existingArchive)
     }
     return result
   }finally{db.close()}
 })
 if(meter&&capacity)meter.capacity=capacity
 return committed
}

// Verify a complete set of pages in memory before publishing any restored
// data. Reuse the same business checks as a normal full read.
export async function verifyImage(manifest,images){
 const db=new Database(':memory:')
 try{
   const ref={collection:()=>({doc:key=>key})}
   const tx={getAll:async(...keys)=>keys.map(id=>({id,get:()=>images.get(id)}))}
   await restore(db,tx,ref,manifest,null)
   check(db.one("SELECT 1 FROM users WHERE role='admin' AND active=1 LIMIT 1"),
     'Sổ cần có quản trị viên đang hoạt động để phục hồi.',409)
 }finally{db.close()}
}

// Verify main book + every closed-period archive together (for full recovery).
export async function verifyFullBook(manifest,images,archives=new Map()){
 const db=new Database(':memory:')
 try{
   const ref={collection:()=>({doc:key=>key})}
   const tx={getAll:async(...keys)=>keys.map(id=>({id,get:()=>images.get(id)}))}
   await restore(db,tx,ref,manifest,null)
   check(db.one("SELECT 1 FROM users WHERE role='admin' AND active=1 LIMIT 1"),
     'Sổ cần có quản trị viên đang hoạt động để phục hồi.',409)
   const periods=db.all('SELECT month,archiveHash FROM periods ORDER BY month')
   const expected=manifest.archives??{}
   check(Object.keys(expected).length===periods.length,'Danh sách kỳ đã chốt không khớp bảng kê sổ.',503)
   for(const p of periods){
     check(expected[p.month]===p.archiveHash,'Mã toàn vẹn kỳ '+p.month+' không khớp bảng kê.',503)
     const bundle=archives.get(p.month)
     check(bundle,'Thiếu kho lưu trữ cho kỳ '+p.month+'.',503)
     check(bundle.manifest?.epoch===manifest.epoch&&bundle.manifest?.month===p.month,'Kho lưu trữ kỳ '+p.month+' sai sổ.',503)
     unpackArchive(bundle.manifest,bundle.pages,p.archiveHash)
   }
 }finally{db.close()}
}
