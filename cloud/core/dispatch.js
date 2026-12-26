import {check,number,text,now,object} from './database.js'

const changed='Đơn giao đã thay đổi hoặc không thuộc kho. Hãy tải lại.'
const locked='Đơn đang giao hoặc chờ đối soát. Hãy xử lý trong Giao hàng.'
const steps={dispatch:[0,1],done:[1,2],fail:[1,3],retry:[3,1],back:[3,4],hold:[4,4],inspect:[4,5]}

function inspectionMatches(items,checked,op){
 if(!Array.isArray(checked)||!items.length||checked.length!==items.length)return false
 let complete=true
 for(const [i,item] of items.entries()){
   const line=checked[i]
   if(!object(line)||line.sku!==item.sku||line.unit!==item.unit||
      !Number.isSafeInteger(line.qty)||line.qty<0||line.qty>item.qty||
      !Number.isSafeInteger(line.damaged)||line.damaged<0||line.damaged>line.qty)return false
   if(line.qty!==item.qty||line.damaged)complete=false
 }
 return complete?op==='inspect':op==='hold'
}

// Track each vehicle's load at the time of each event, including failed
// deliveries. A retry replaces the earlier load of the same order.
function replayLoad(runs,row,trip,status,message){
 if(trip===undefined){
   check(row.initial===0&&row.current===0,message,status)
   return
 }
 check(object(trip)&&Number.isSafeInteger(trip.capacity)&&trip.capacity>=1&&trip.capacity<=1000000&&
   Number.isSafeInteger(trip.weight)&&trip.weight>=1&&trip.weight>=weight(row.items)&&trip.weight<=trip.capacity,message,status)
 if(!trip.run&&!trip.vehicle&&!row.run)return
 check(typeof trip.run==='string'&&/^[A-Z0-9][A-Z0-9._-]{0,31}$/.test(trip.run)&&
   typeof trip.vehicle==='string'&&trip.vehicle.trim()&&(!row.run||row.run===trip.run),message,status)
 const key=JSON.stringify([row.warehouse,trip.run])
 const group=runs.get(key)??{trip,load:0}
 check(['vehicle','driver','route','capacity'].every(k=>group.trip[k]===trip[k]),message,status)
 group.load+=trip.weight-(row.load??0)
 check(group.load<=trip.capacity,message,status)
 runs.set(key,group)
 row.run=trip.run
 row.group=group
 row.load=trip.weight
}

// Replay recorded steps in order. A returned delivery is closed by a return
// event with the inspection ID, not by another dispatch.
export function verifyDeliveries(sql,status=409){
 const message='Cần đối chiếu lịch sử giao hàng và thu COD.'
 const rows=new Map(),runs=new Map()
 for(const row of sql.prepare(`SELECT s.id,s.stage,d.warehouse,d.kind,d.opening,d.lines,
   d.total-coalesce(json_extract(e.details,'$.amount'),0)-coalesce(json_extract(e.details,'$.deposit'),0) initial
   FROM delivery s LEFT JOIN documents d ON d.id=s.id LEFT JOIN events e ON e.id=s.id`).iterate()){
   check(row.kind==='customer'&&!row.opening,message,status)
   rows.set(row.id,{stage:row.stage,warehouse:row.warehouse,initial:row.initial,items:lines(row),current:0,left:0})
 }
 for(const e of sql.prepare(`SELECT id,warehouse,type,details FROM events WHERE type IN
   ('deliver','inspectBack','cod','return','exchange','collect','allocate') ORDER BY seq`).iterate()){
   const data=JSON.parse(e.details)
   if(['collect','allocate','exchange'].includes(e.type)||e.type==='return'&&!data?.handover){
     for(const part of e.type==='allocate'?data.splits:[data]){
       const d=rows.get(part.ref)
       if(d)check(d.current===2&&d.left===0,message,status)
     }
     continue
   }
   const row=rows.get(data?.ref)
   check(row&&row.warehouse===e.warehouse,message,status)
   if(e.type==='return'){
     check(row.current===5&&row.inspection===data.handover,message,status)
     row.current=6
   }else if(e.type==='cod'){
     check(row.current===2&&row.left>0&&Number.isSafeInteger(data.amount)&&data.amount>=0&&data.amount<=row.left,message,status)
     check(typeof data.closed==='boolean'&&(data.closed||data.amount>0&&data.amount<row.left),message,status)
     row.left=data.closed?0:row.left-data.amount
   }else{
     const op=data.op??(data.stage===1?'dispatch':'done')
     check(Object.hasOwn(steps,op)&&steps[op][0]===row.current&&steps[op][1]===data.stage
       &&(e.type==='inspectBack')===(op==='inspect'||op==='hold'),message,status)
     if(e.type==='inspectBack')check(inspectionMatches(row.items,data.checked,op),message,status)
     if(data.stage===1)replayLoad(runs,row,data.trip,status,message)
     if(row.group&&!onBoard(data.stage))row.group.load-=row.load
     row.current=data.stage
     if(row.current===1){
       row.left=data.trip===undefined?0:data.trip?.cod
       check(Number.isSafeInteger(row.left)&&row.left>=0&&row.left<=row.initial,message,status)
     }else check(data.trip===undefined,message,status)
     if(row.current===5)row.inspection=e.id
   }
 }
 for(const row of rows.values())check(row.stage===row.current,message,status)
}
function history(db,where,...params){
 const map=new Map()
 for(const e of db.all(`SELECT id,actor,time,type,details FROM events WHERE type IN ('deliver','inspectBack','cod','return') AND ${where} ORDER BY seq`,...params)){
   const {ref,trip,op,stage,amount,reason,closed,handover,checked}=JSON.parse(e.details)
   if(!ref||e.type==='return'&&!handover)continue
   const r=map.get(ref)??{rev:0,attempt:0,cod:0,settled:0,closed:false,history:[]}
   if(trip)Object.assign(r,trip)
   if(e.type==='cod'){
     r.settled+=amount
     r.closed=closed
   }else{
     r.rev++
     if(stage===1)r.attempt++
     if(e.type==='inspectBack'){
       if(op==='hold')r.hold={items:checked,reason}
       else{r.handover=e.id;delete r.hold}
     }
   }
   r.history.push({id:e.id,actor:e.actor,time:e.time,op:op??(handover?'approved':stage===1?'dispatch':'done'),reason,amount,trip,checked})
   map.set(ref,r)
 }
 return map
}
function route(db,ref){
 return history(db,"json_extract(details,'$.ref')=?",ref).get(ref)??{rev:0,attempt:0,cod:0,settled:0,closed:false,history:[]}
}
const baseQuery=`SELECT s.*,d.warehouse,d.name,d.lines,d.credited,d.paid-d.refunded AS refund,
 d.total-d.credited-d.paid+d.refunded AS due FROM delivery s JOIN documents d ON d.id=s.id`
function load(db,a){
 const id=text(a.ref,24)
 const d=db.one(baseQuery+' WHERE s.id=? AND d.warehouse=? AND d.returned=0',id,a.warehouse)
 check(d&&id===a.ref,changed,409)
 return {...d,...route(db,id)}
}
function lines(row){
 return JSON.parse(row.lines).map(l=>({sku:l.sku,name:l.name,qty:l.qty,unit:l.unit,kg:l.kg?l.amount:0}))
}
const weight=items=>items.reduce((n,l)=>n+l.kg,0)
// Only unfulfilled loads occupy the vehicle. A failed delivery stays on board
// until successful delivery or complete inspection, regardless of COD timing.
const onBoard=stage=>[1,3,4].includes(stage)
function assignVehicle(db,d,a,trip){
 const run=text(a.run??'',32,false).toUpperCase()
 const vehicle=text(a.vehicle??'',40,false).toUpperCase()
 if(!run&&!vehicle&&!d.run)return
 check(/^[A-Z0-9][A-Z0-9._-]{0,31}$/.test(run)&&vehicle,'Nhập mã chuyến và biển số xe. Mã gồm chữ không dấu, số, dấu chấm, gạch dưới hoặc gạch ngang.')
 check(!d.run||d.run===run,'Giao lại phải giữ mã chuyến cũ.',409)
 Object.assign(trip,{run,vehicle})
 const all=history(db,'warehouse=?',d.warehouse)
 const active=new Set(db.all('SELECT s.id,s.stage FROM delivery s JOIN documents d ON d.id=s.id WHERE d.warehouse=?',d.warehouse).filter(s=>onBoard(s.stage)).map(s=>s.id))
 let kg=trip.weight
 for(const [ref,t] of all){
   if(t.run!==run)continue
   check(['vehicle','driver','route','capacity'].every(k=>t[k]===trip[k]),'Chuyến đã có xe, tài xế, tuyến hoặc tải trọng khác. Kiểm tra lại mã chuyến.',409)
   if(ref!==d.id&&active.has(ref))kg+=t.weight
 }
 check(kg<=trip.capacity,'Tổng tải chuyến '+run+' là '+kg+' kg, vượt tải trọng '+trip.capacity+' kg.',409)
}
export function deliveryView(db,scope,actions,{dispatchOnly=false}={}){
 const warehouse=actions.includes('inspectBack')
 if(!warehouse&&!actions.some(k=>['deliver','cod','report','return'].includes(k)))return []
 const ids=JSON.stringify(scope)
 const data=history(db,'warehouse IN (SELECT value FROM json_each(?))',ids)
 const rows=db.all(baseQuery+' WHERE d.warehouse IN (SELECT value FROM json_each(?)) AND (d.returned=0 OR stage=6) ORDER BY d.rowid DESC',ids)
 const loads=new Map()
 for(const d of rows){
   const t=data.get(d.id)
   if(t?.run&&onBoard(d.stage)){
     const key=d.warehouse+':'+t.run
     loads.set(key,(loads.get(key)??0)+t.weight)
   }
 }
 return rows.filter(d=>!warehouse||d.stage===4).map(d=>{
   const tracking=data.get(d.id)??{rev:0,attempt:0,cod:0,settled:0,closed:false,history:[]}
   const items=lines(d)
   if(warehouse)return {id:d.id,warehouse:d.warehouse,rev:tracking.rev,stage:d.stage,lines:items,hold:tracking.hold}
   // Dispatch needs the COD ceiling, never the refund on the invoice or on its return event.
   const bill=dispatchOnly?{id:d.id,warehouse:d.warehouse,stage:d.stage,address:d.address,name:d.name,due:d.due}:d
   if(dispatchOnly)tracking.history=tracking.history.map(({amount,reason,...entry})=>
     entry.op==='cod'?{...entry,amount}:{...entry,reason})
   return {...bill,...tracking,loaded:tracking.run?(loads.get(d.warehouse+':'+tracking.run)??0):undefined,lines:items,minimum:weight(items)}
 })
}
export function shipment(db,a){
 const d=load(db,a)
 const legacy=a.type==='deliver'&&a.op===undefined&&d.due===0&&!d.driver&&d.attempt<=1
 check(d.stage===a.before&&(a.rev===d.rev||legacy),changed,409)
 const op=a.type==='inspectBack'?(a.op??'inspect'):legacy?(d.stage?'done':'dispatch'):a.op
 check((op==='inspect'||op==='hold')===(a.type==='inspectBack'),'Chỉ thủ kho được kiểm nhận.',403)
 check(typeof op==='string'&&Object.hasOwn(steps,op)&&steps[op][0]===d.stage,changed,409)
 check(!d.credited,'Đơn đã trả một phần. Cần đối chiếu riêng.',409)
 const result={ref:d.id,op,stage:steps[op][1]}
 if(result.stage===1&&!legacy){
   const capacity=number(a.capacity,1,1000000)
   const kg=number(a.weight,1,capacity)
   check(kg>=weight(lines(d)),'Khối lượng phải bao gồm toàn bộ hàng hóa.')
   const phone=text(a.phone,20)
   check(/^\+?[0-9][0-9 .-]{5,18}[0-9]$/.test(phone),'Kiểm tra điện thoại người nhận.')
   result.trip={fee:number(a.fee??0),capacity,weight:kg,driver:text(a.driver),route:text(a.route),recipient:text(a.recipient),phone,cod:number(a.cod,0,d.due)}
   assignVehicle(db,d,a,result.trip)
 }
 if(['fail','back','inspect','hold'].includes(op))result.reason=text(a.reason)
 if(op==='inspect'||op==='hold'){
   const items=lines(d)
   check(Array.isArray(a.items)&&a.items.length===items.length,'Cần kiểm từng mã trong đơn.',409)
   result.checked=items.map(l=>{
     const line=a.items.find(i=>object(i)&&i.sku===l.sku)
     check(line&&(line.unit===undefined||line.unit===l.unit),'Cần đúng mã và đơn vị bán.',409)
     const qty=number(line.qty,0,l.qty)
     return {sku:l.sku,unit:l.unit,qty,damaged:number(line.damaged===undefined?0:line.damaged,0,qty)}
   })
   const complete=result.checked.every((l,i)=>l.qty===items[i].qty&&!l.damaged)
   check(op==='hold'?!complete:complete,op==='hold'?'Đã đủ hàng tốt. Hãy dùng Kiểm nhận hàng hoàn.':'Chỉ xác nhận khi đã nhận đủ từng mã theo đơn vị bán và không còn hàng hỏng.',409)
 }
 db.run('UPDATE delivery SET stage=? WHERE id=?',result.stage,d.id)
 return result
}
export function settleCod(db,a){
 const d=load(db,a)
 const left=d.cod-d.settled
 check(d.stage===2&&!d.closed&&left>0&&left===a.before&&d.due>=left,changed,409)
 const paid=number(a.paid,a.close===true?0:1,left)
 const bank=number(a.bank??0,0,paid)
 const reason=text(a.reason??'',100,paid<left)
 db.run('UPDATE documents SET paid=paid+?,settled=coalesce(settled,?) WHERE id=?',paid,paid===d.due?now():null,d.id)
 return {ref:d.id,op:'cod',amount:paid,cash:paid-bank,bank,card:0,reason,closed:a.close===true||paid===left}
}
export function guardDelivery(db,doc,a){
 const d=db.one('SELECT stage FROM delivery WHERE id=?',doc.id)
 if(!d){check(!a.handover,changed,409);return}
 const r=route(db,doc.id)
 if(d.stage===5&&a.type==='return'){
   const inspections=r.history.filter(e=>e.op==='inspect'||e.op==='hold')
   const items=lines(doc)
   check(inspections.at(-1)?.id===r.handover&&inspections.every(e=>inspectionMatches(items,e.checked,e.op)),
     'Cần đối chiếu biên bản kiểm nhận hàng hoàn.',409)
   check(r.handover&&a.handover===r.handover&&a.items===undefined&&doc.credited===0,'Cần duyệt toàn bộ hàng đã kiểm nhận.',409)
   return
 }
 check(!a.handover&&d.stage===2&&(r.closed||r.cod===r.settled),locked,409)
}
