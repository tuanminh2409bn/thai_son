import {Store} from './store.js'
import {check,object,number,text} from './database.js'
import {limitedCashier,listRows,sortedRows} from './public/list-data.js'
import {rights as effectiveRights,digest,signIn,updateUser,account} from './auth.js'

import {today} from './commerce.js'
import {config} from './policy.js'
import {reportData} from './public/reports.js'

function mayReadOrders(user,actions){
 return user.role!=='keeper'&&!limitedCashier(user.role,actions)
}
function bootstrapView(db,token,sample){
 return db.tx(()=>{
   const user=account(db,token),actions=effectiveRights(db,user)
   const locations=db.all('SELECT id,name,branch FROM warehouses WHERE id IN (SELECT value FROM json_each(?))',JSON.stringify(user.scope))
   return {user,actions,sample,capabilities:{orderDetail:mayReadOrders(user,actions)},
     warehouses:Object.fromEntries(locations.map(r=>[r.id,r.name])),
     branches:Object.fromEntries(locations.map(r=>[r.id,r.branch])),
     branchNames:Object.fromEntries(db.all('SELECT id,name FROM branches').map(r=>[r.id,r.name])),
     epoch:db.one('SELECT epoch FROM meta').epoch,version:db.one('SELECT coalesce(max(seq),0) n FROM events').n,
     businessDate:today(),policyRev:config(db).rev}
 },true)
}
function orderDetail(store,token,user,actions,input){
 check(object(input)&&Object.keys(input).every(k=>['id','warehouse','epoch','version','userRev'].includes(k)))
 const {id,warehouse,epoch,version,userRev}=input
 check(text(warehouse,24)===warehouse&&text(id,24)===id&&text(epoch,64)===epoch)
 number(version,0,Number.MAX_SAFE_INTEGER)
 number(userRev,1,Number.MAX_SAFE_INTEGER)
 check(user.scope.includes(warehouse)&&mayReadOrders(user,actions),'Không có quyền xem hóa đơn.',403)
 // The existing view applies the same field-level restrictions as /state.
 const state=store.view(token)
 check(state.epoch===epoch&&state.version===version&&state.user.rev===userRev,'Dữ liệu đã đổi. Hãy tải lại.',409)
 const order=state.orders.find(o=>o.id===id&&o.warehouse===warehouse)
 check(order,'Không tìm thấy hóa đơn.',404)
 const events=[]
 for(const e of state.events){
   if(e.warehouse!==warehouse)continue
   const {id:eventId,type,actor,time}=e
   const header={id:eventId,type,actor,time,warehouse}
   if(type==='allocate'){
     if(!actions.includes('report'))continue
     const splits=e.splits.filter(s=>s.ref===id).map(({ref,paid})=>({ref,paid}))
     if(splits.length)events.push({...header,splits})
   }else if(eventId===id||e.ref===id){
     for(const k of ['ref','deposit','amount','cash','bank','card','exception'])if(Object.hasOwn(e,k))header[k]=e[k]
     events.push(header)
   }
 }
 const skus=new Set(order.lines.map(l=>l.sku))
 return {epoch,version,userRev,warehouse,businessDate:state.businessDate,policyRev:state.policy.rev,order,events,
   products:state.products.filter(p=>skus.has(p.sku)).map(({sku,name,unit})=>({sku,name,unit})),
   delivery:state.delivery.find(d=>d.warehouse===warehouse&&d.id===id)??null,
   ticket:state.tickets.find(t=>t.warehouse===warehouse&&t.closed===id)??null}
}

export function authorizeImport(db,token){
  check(account(db,token).role==='admin','Chỉ Giám đốc được nhập dữ liệu.',403)
}
export async function dispatch(db,{method,url,token,actor,input,sample=false},checked){
 const store=new Store(db)
 let session
 const cookie=value=>{session=value}
 const send=(status,body)=>({status,body,session})
 if(method==='GET'){
  if(url==='/health'){
    check(db.one('SELECT 1 ok FROM meta')?.ok===1,'Sổ không khả dụng.',503)
    return send(200,{ok:true})
  }
  if(url==='/v2/bootstrap')return send(200,bootstrapView(db,token,sample))
  if(url==='/state')return send(200,{...store.view(token),sample})
  if(url==='/status'||url==='/session'){
    const session=token&&db.one(`SELECT u.login,u.rev FROM users u JOIN sessions s ON s.login=u.login
      WHERE u.active=1 AND s.digest=? AND s.expires>?`,digest(token),Date.now())
    return send(200,{setup:!db.one('SELECT 1 FROM users'),session:session??null})
  }

 }
 if(method==='POST'){
  const batch=['/import/check','/import/save'].includes(url)
  if(batch)authorizeImport(db,token)
  if(url==='/login'||url==='/setup'){
    cookie(await signIn(db,input,url==='/setup'))
    return send(200,{ok:true})
  }
  if(url==='/logout'){
    if(token)db.run('DELETE FROM sessions WHERE digest=?',digest(token))
    cookie('')
    return send(200,{ok:true})
  }
  const user=account(db,token)
  check(actor===user.login,'Tài khoản đã đổi. Tải lại trang.',403)
  if(url==='/v2/order-detail')return send(200,orderDetail(store,token,user,effectiveRights(db,user),input))
  if(batch){
    check(input?.type==='import')
    const signature=digest(JSON.stringify([token,input.epoch,input.key,input.warehouse,input.version,input.rows]))
    if(url==='/import/check'){
      const details=store.commit(token,input,true)
      checked.set(user.login,{signature,until:Date.now()+600000})
      return send(200,details)
    }
    const preview=checked.get(user.login)
    const retry=typeof input.key==='string'&&db.one('SELECT 1 FROM events WHERE request=?',input.key)
    check(retry||(preview?.signature===signature&&preview.until>Date.now()),'Kiểm tra lại tệp trước khi nhập.',409)
    const saved=store.commit(token,input)
    checked.delete(user.login)
    return send(200,saved)
  }
  if(url==='/page'){
    const {warehouse,list,epoch,version,limit=20,page=0,query='',facets={},from='',to='',sort=null,dir=1}=input??{}
    check(user.scope.includes(warehouse),'Không có quyền tại kho này.',403)
    const effective=effectiveRights(db,user),can=k=>effective.includes(k)
    const finance=can('report')
    const limited=limitedCashier(user.role,effective)
    const lists={goods:!limited,delivery:['inspectBack','deliver','cod','report','return'].some(can),
      people:!limited&&user.role!=='keeper',orders:!limited&&user.role!=='keeper',supplier:can('catalog'),buying:finance,
      tickets:can('sell'),shifts:can('openShift')||can('closeShift'),cashbook:finance,returns:finance,
      buybacks:finance,receipts:can('purchase'),transit:user.role!=='cashier',
      counts:can('stockDraft')||can('stockDecision')||finance,age:finance||can('sell')}
    check(typeof list==='string'&&Object.hasOwn(lists,list))
    check(lists[list],'Không có quyền xem danh sách.',403)
    check([10,20,50].includes(limit)&&[1,-1].includes(dir)&&object(facets))
    number(page,0,1000000)
    if(sort!==null)number(sort,0,15)
    check(typeof query==='string'&&query.length<=200&&Object.values(facets).every(x=>typeof x==='string'&&x.length<=100))
    for(const day of [from,to])check(typeof day==='string'&&(!day||/^\d{4}-\d\d-\d\d$/.test(day)))
    if(list==='orders'&&(sort===null||sort===1)&&!query.trim()&&!from&&!to&&!Object.values(facets).some(Boolean)){
      return send(200,store.orderPage(token,{warehouse,epoch,version,limit,page,sort,dir}))
    }
    const state=store.view(token)
    check(epoch===state.epoch&&version===state.version,'Danh sách đã thay đổi. Vui lòng làm mới.',409)
    const matched=sortedRows(listRows(state,warehouse,list),{query,facets,from,to,sort,dir})
    const position=Math.min(page,Math.max(0,Math.ceil(matched.length/limit)-1))
    const rows=matched.slice(position*limit,(position+1)*limit).map(({key,values})=>({key,values}))
    return send(200,{total:matched.length,page:position,rows,version})
  }
  if(url==='/export'){
    const {target,format,scope,epoch,version}=input??{}
    const rights=effectiveRights(db,user)
    check(rights.includes('exportFile')&&rights.includes('report'),'Không có quyền xuất tệp.',403)
    check(Array.isArray(scope)&&scope.length>0&&new Set(scope).size===scope.length&&scope.every(w=>user.scope.includes(w)),'Kho không thuộc phạm vi xuất.',403)
    check(['Báo cáo','Hàng hóa','Nhà cung cấp','Khách hàng','Hóa đơn','Đặt hàng và báo giá','Nhập hàng','Trả hàng nhập','Trả hàng','Giao hàng','Ca bán hàng','Chuyển kho','Sổ quỹ','Phiếu kho','Tuổi nợ đại lý'].includes(target))
    check(format==='xlsx'||(format==='csv'&&target==='Báo cáo'))
    check(epoch===db.one('SELECT epoch FROM meta').epoch&&version===db.one('SELECT coalesce(max(seq),0) n FROM events').n,'Sổ đã thay đổi. Tải lại trước khi xuất tệp.',409)
    db.audit(user.login,'exportFile',target,{scope,format,version})
    return send(200,{ok:true})
  }
  // Read-only profit and loss with the same rules as the Web report sheet.
  if(url==='/pnl'){
    check(object(input)&&Object.keys(input).every(k=>['warehouse','from','to'].includes(k)))
    const {warehouse='',from='',to=''}=input
    check(typeof warehouse==='string'&&(warehouse===''||user.scope.includes(warehouse)),'Kho không thuộc phạm vi báo cáo.',403)
    for(const day of [from,to])check(typeof day==='string'&&(!day||/^\d{4}-\d\d-\d\d$/.test(day)))
    const effective=effectiveRights(db,user)
    check(effective.includes('report'),'Không có quyền xem báo cáo.',403)
    const state=store.view(token)
    let rows
    try{rows=reportData(state,warehouse,from,to).profitLoss}catch(e){check(false,e.message)}
    return send(200,{rows,warehouse,from,to})
  }
  if(url==='/users'){
    await updateUser(db,token,input)
    return send(200,{ok:true})
  }
  if(url==='/action'&&input?.type!=='import')return send(200,store.commit(token,input))

 }
 return send(404,{error:'Không tìm thấy.'})
}
