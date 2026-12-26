import {stockDraft,stockDecision,stockOpening,configureCredit,checkCredit,creditView} from './controls.js'
import {cut,move,costOf,part} from './lots.js'
import {extras,businessView,shiftView,today,specialPrice,points,payment,ticketFor,registerTicket,adjustment,afterSale} from './commerce.js'
import {randomUUID} from 'node:crypto'
import {importRows} from './batch.js'
import {deliveryView,shipment,guardDelivery,settleCod} from './dispatch.js'
import {account,rights,digest} from './auth.js'
import {catalog,masterData} from './catalog.js'
import {check,number,text,object,now} from './database.js'
import {config,configure,ranked} from './policy.js'
import {cashCategory,cashType,cashTypes} from './finance.js'
import {saveStaff,clock,attendance,payroll,staffView,scopedEvent} from './staff.js'
import {saveSetting,settingsView} from './settings.js'
import {closePeriod,periodsView} from './periods.js'
import {limitedCashier,listRows,sortedRows} from './public/list-data.js'
import {linePrice,factors,returnPlan} from './public/sales.js'

const stale='Dữ liệu đã thay đổi. Hãy đối chiếu và thử lại.'
function identifier(value){
  check(value===text(value,24),'Mã không được chứa khoảng trắng ở hai đầu.')
  return value
}
function partner(db,kind,id){
  const row=db.one('SELECT * FROM partners WHERE kind=? AND id=? AND active=1',kind,identifier(id))
  check(row,'Không tìm thấy đối tác đang hoạt động.')
  return {...row,prices:JSON.parse(row.prices)}
}
function product(db,sku,{allowInactive=false}={}){
  const p=db.one('SELECT * FROM products WHERE sku=?',identifier(sku))
  check(p&&(p.active||allowInactive),'Không tìm thấy hàng đang kinh doanh.')
  if(db.verifiedSales)check(db.verifiedSales.has(p.sku),'Mã chưa có nguồn tồn hợp lệ tại kho A.',403)
  return p
}
function amount(p,qty,unit){
  const units=factors(p)
  check(typeof unit==='string'&&Object.hasOwn(units,unit),'Đơn vị không hợp lệ.')
  return number(qty,1,10000000)*units[unit]
}
function balance(db,w,sku){
  return db.one('SELECT amount FROM stock WHERE warehouse=? AND sku=?',w,sku)?.amount??0
}
function invoice(db,a,id,user){
  const draft=['quote','reserve'].includes(a.type)
  const sale=draft||a.type==='sell', opening=a.type==='opening'
  const kind=opening?a.kind:sale?'customer':'supplier'
  check(['customer','supplier'].includes(kind))
  const raw=partner(db,kind,opening?a.partner:sale?a.customer:a.supplier)
  const policy=config(db)
  const c=sale?ranked(db,[raw],policy)[0]:raw
  if(sale)check((a.policyRev===undefined||a.policyRev===policy.rev)&&(a.tier===undefined||a.tier===c.tier),stale,409)
  const fee=a.type==='purchase'?number(a.fee??0):0
  let total=fee
  const lines=[]
  if(opening){
    check(!db.one('SELECT 1 FROM documents WHERE kind=? AND warehouse=? AND partner=?',kind,a.warehouse,c.id)
      &&!db.one("SELECT 1 FROM carry WHERE kind='partner' AND key=?",JSON.stringify([kind,a.warehouse,c.id])),
      'Số đầu kỳ phải được ghi trước giao dịch đầu tiên.',409)
    total=number(a.total,1)
  }else{
    const input=sale?a.lines:(a.lines??[a])
    check(Array.isArray(input)&&input.length>0&&input.length<=100)
    const seen=new Set()
    for(const l of input){
      check(object(l)&&!seen.has(l.sku),'Mỗi mã chỉ ghi một dòng.')
      const p=product(db,l.sku)
      seen.add(p.sku)
      const unit=l.unit??p.unit
      const n=amount(p,l.qty,unit)
      const item={sku:p.sku,name:p.name,qty:l.qty,unit,amount:n,kg:p.kg}
      if(sale){
        check(Math.max(p.price,c.prices[p.sku]??0)*l.qty<=Number.MAX_SAFE_INTEGER/factors(p)[unit])
        p.group=p.category
        p.special=specialPrice(db,p.sku,a.warehouse)
        const manual=number(l.manual??0,0,99)
        if(manual){
          check(manual<=policy.limits[user.role],'Vượt hạn mức giảm của vai trò.',403)
          check(!p.special&&!Object.hasOwn(c.prices,p.sku),'Không giảm thêm khi có giá riêng.')
          check(manual>=linePrice(p,c,l.qty,unit).discount,'Không được giảm ít hơn ưu đãi hiện có.')
          item.manual=manual
          item.reason=text(l.reason,120)
          db.audit(user.login,'manual',id,{sku:p.sku,manual,reason:item.reason,original:p.price})
        }
        Object.assign(item,linePrice(p,c,l.qty,unit,manual),{listPrice:p.price,group:p.group})
        check(l.price===undefined||l.price===item.price,stale,409)
        check((l.rev===undefined||l.rev===p.rev)&&(a.customerRev===undefined||a.customerRev===c.rev),stale,409)
        check(item.subtotal>0,'Giá quá nhỏ sau quy đổi.')
      }else{
        item.price=number(l.cost,1,100000000)
        item.subtotal=number(l.qty*item.price,1)
        item.lot=text(l.lot??'',50,false)
        item.expiry=text(l.expiry??'',10,false)
        if(item.expiry)check(/^\d{4}-\d\d-\d\d$/.test(item.expiry)&&Number.isFinite(Date.parse(item.expiry))&&new Date(item.expiry).toISOString().slice(0,10)===item.expiry,'Ngày hết hạn không hợp lệ.')
      }
      if(sale&&!draft){
        item.batches=move(db,a.warehouse,p.sku,-n,{saleDate:today()})
        item.cost=costOf(item.batches)
      }
      total=number(total+item.subtotal,1)
      lines.push(item)
    }
  }
  if(sale&&!draft)total=adjustment(db,a,c,lines,total)
  if(sale)check(a.total===total,'Tổng tiền không khớp. Kiểm tra lại giá.',409)
  if(draft)return registerTicket(db,a,id,c,lines,total)
  const deposit=sale?ticketFor(db,a,lines):0
  const paid=opening?0:number(a.paid,deposit,total)
  const terms=kind==='customer'?checkCredit(db,user,a,id,c.id,total-paid):{}
  if(!sale&&!opening){
    let base=0
    for(const l of lines){
      const cost=l.subtotal+part(fee,base+l.subtotal,total-fee)-part(fee,base,total-fee)
      base+=l.subtotal
      l.batches=move(db,a.warehouse,l.sku,l.amount,{purchase:true,batches:[{lot:l.lot,expiry:l.expiry,origin:id,amount:l.amount,cost}]})
    }
  }
  db.run(`INSERT INTO documents(id,warehouse,kind,partner,name,tier,total,paid,fee,lines,opening)
    VALUES(?,?,?,?,?,?,?,?,?,?,?)`,id,a.warehouse,kind,c.id,c.name,c.tier,total,paid,fee,JSON.stringify(lines),+opening)
  if(sale&&paid===total)db.run('UPDATE documents SET settled=? WHERE id=?',now(),id)
  if(sale)afterSale(db,a,id,c)
  return {...terms,...(sale?payment(a,paid-deposit):{amount:-paid}),deposit,...(a.ticket?{ticket:a.ticket}:{}),partner:c.id,total,kind,items:lines.map(l=>({sku:l.sku,qty:l.qty,unit:l.unit}))}
}

function documentView(row,credits=[]){
  const lines=JSON.parse(row.lines)
  const taken=new Map()
  for(const c of credits)for(const l of c.items)taken.set(l.sku,(taken.get(l.sku)||0)+l.qty)
  for(const l of lines)l.returnedQty=row.returned?l.qty:taken.get(l.sku)||0
  return {...row,lines,credits,...documentAmounts(row)}
}
function documentAmounts(row){
  const net=row.total-row.credited,paidNet=row.paid-row.refunded
  return {[row.kind]:row.partner,returned:!!row.returned,net,paidNet,due:net-paidNet}
}
function postReturn(db,row,a,id){
  check(!row.opening&&(a.before??0)===row.credited,stale,409)
  const credits=db.all('SELECT items FROM credits WHERE original=?',row.id).map(r=>({items:JSON.parse(r.items)}))
  const order=documentView(row,credits)
  const requested=a.items===undefined?order.lines.map(l=>({sku:l.sku,qty:l.qty-l.returnedQty})).filter(l=>l.qty):a.items
  check(Array.isArray(requested)&&requested.length<=order.lines.length)
  let plan
  try{plan=returnPlan(order,requested)}catch(err){check(false,err.message)}
  const {items,credit,refund}=plan
  check(a.refund===refund&&(a.due===undefined||a.due===order.due),stale,409)
  const complete=order.lines.every(l=>l.qty===l.returnedQty+(items.find(i=>i.sku===l.sku)?.qty||0))
  check(complete||credit<order.net,'Trả hết phần hàng còn lại do giới hạn làm tròn.')
  const supplier=row.kind==='supplier'
  for(const l of items){
    // guardDelivery already validated the full inspection and its reference.
    // A historic shipment may have been deactivated before that guard existed.
    const inspected=!supplier&&a.type==='return'&&!!a.handover
    product(db,l.sku,{allowInactive:inspected})
    const old=order.lines.find(item=>item.sku===l.sku)
    if(inspected)check(Array.isArray(old.batches)&&old.batches.length,'Cần đối chiếu lô trên hóa đơn gốc trước khi duyệt hoàn.',409)
    check(!supplier||old.batches?.length,'Phiếu nhập cũ chưa có lô để đối chiếu.',409)
    const batches=old.batches?cut(old.batches,old.returnedQty*(old.amount/old.qty),l.amount):[]
    const moved=move(db,row.warehouse,l.sku,supplier?-l.amount:l.amount,{batches,origin:supplier&&old.batches?row.id:null})
    if(old.batches)l.cost=costOf(moved)
  }
  db.run('INSERT INTO credits VALUES(?,?,?,?,?)',id,row.id,credit,refund,JSON.stringify(items))
  db.run(`UPDATE documents SET credited=credited+?,refunded=refunded+?,returned=?,
    settled=coalesce(settled,?) WHERE id=?`,credit,refund,+(complete&&!row.fee),credit>=order.due?now():null,row.id)
  return {ref:row.id,credit,items,amount:supplier?refund:-refund}
}

function change(db,user,a,id,version){
  const {warehouse:w,type,ref}=a
  switch(type){
    case 'creditRule':return configureCredit(db,a)
    case 'deliver':case 'inspectBack':return shipment(db,a)
    case 'cod':return settleCod(db,a)
    case 'stockDraft':return stockDraft(db,a,version)
    case 'stockDecision':return stockDecision(db,a)
    case 'stockOpening':return stockOpening(db,a,id)
    case 'import':return importRows(db,user,a,id,version,change)
    case 'policy':return configure(db,user,a,id)
    case 'branch':
      return catalog(db,user,a)
    case 'catalog': case 'warehouse':
      catalog(db,user,a)
      return {target:a.id,kind:type==='warehouse'?type:a.kind}
    case 'purchase':
      check(a.paid===0||rights(db,user).includes('pay'),'Cần quyền chi tiền cho nhà cung cấp.',403)
      return invoice(db,a,id,user)
    case 'exchange':{
      check(object(a.back)&&object(a.replacement))
      const next=a.replacement
      check(!next.address&&!a.back.handover,'Đổi hàng không kèm chuyển hoàn hoặc giao mới.')
      check(next.paid===next.total&&!next.bank&&!next.card&&!next.voucher&&!next.points&&!next.ticket,'Đơn đổi cần được thanh toán đủ bằng tiền mặt.')
      const old=db.one("SELECT partner FROM documents WHERE id=? AND kind='customer' AND warehouse=?",identifier(a.back.ref),w)
      check(old&&old.partner===a.replacement.customer,'Đổi hàng phải cùng khách và kho.')
      const back=change(db,user,{...a.back,type:'return',warehouse:w},id,version)
      const child='TS'+String(version+2).padStart(6,'0')
      db.run("INSERT INTO events(id,warehouse,actor,role,time,type,request,fingerprint,details) VALUES(?,?,?,?,?,'sell',?,?,'{}')",
        child,w,user.login,user.role,now(),randomUUID(),digest(id))
      const sold=invoice(db,{...a.replacement,type:'sell',warehouse:w},child,user)
      db.run('UPDATE events SET details=? WHERE id=?',JSON.stringify({...sold,exchange:id}),child)
      return {...back,replacement:child}
    }
    case 'quote':case 'reserve':case 'opening':case 'sell':
      if(a.address)check(rights(db,user).includes('deliver'),'Không có quyền giao hàng.',403)
      return invoice(db,a,id,user)
    case 'collect': case 'pay': case 'return':case 'supplierReturn':{
      const row=db.one('SELECT * FROM documents WHERE id=? AND warehouse=? AND kind=?',identifier(ref),w,type==='pay'||type==='supplierReturn'?'supplier':'customer')
      check(row,'Không tìm thấy phiếu tại kho này.',404)
      check(!row.returned,'Đã trả hàng.',409)
      if(row.kind==='customer')guardDelivery(db,row,a)
      if(type==='return'||type==='supplierReturn'){
        const result=postReturn(db,row,a,id)
        if(a.handover&&type==='return'){
          db.run('UPDATE delivery SET stage=6 WHERE id=?',row.id)
          result.handover=a.handover
        }
        return result
      }
      const due=row.total-row.credited-row.paid+row.refunded
      check(due>0&&due===a.before,stale,409)
      number(a.paid,1,due)
      db.run('UPDATE documents SET paid=paid+? WHERE id=?',a.paid,row.id)
      if(type==='collect'&&a.paid===due&&!row.opening)db.run('UPDATE documents SET settled=? WHERE id=?',now(),row.id)
      return {ref,amount:type==='collect'?a.paid:-a.paid}
    }
    case 'cash':
      check(['in','out'].includes(a.direction))
      return {reason:text(a.reason,120),amount:number(a.paid,1)*(a.direction==='in'?1:-1),category:cashCategory(db,a.direction,a.category)}
    case 'cashType':return cashType(db,user,a)
    case 'staff':return saveStaff(db,user,a)
    case 'clock':return clock(db,user,a,id)
    case 'attendance':return attendance(db,user,a,id)
    case 'payroll':return payroll(db,user,a,id)
    case 'setting':return saveSetting(db,user,a)
    case 'closePeriod':return closePeriod(db,user,a,id)
    case 'transfer':{
      const p=product(db,a.sku)
      const unit=a.unit??p.unit
      const n=amount(p,a.qty,unit)
      check(typeof a.to==='string'&&a.to!==w&&db.one('SELECT 1 FROM warehouses WHERE id=? AND active=1',a.to),'Kho nhận không hợp lệ.')
      const batches=move(db,w,p.sku,-n,{lot:text(a.lot??'',50,false)})
      db.run('INSERT INTO transfers(id,warehouse,destination,sku,qty,unit,amount) VALUES(?,?,?,?,?,?,?)',id,w,a.to,p.sku,a.qty,unit,n)
      db.run('UPDATE transfers SET batches=? WHERE id=?',JSON.stringify(batches),id)
      return {sku:p.sku,qty:a.qty,unit,to:a.to,lot:a.lot??''}
    }
    case 'receive':case 'cancelTransfer':
      identifier(ref)
      return extras(db,user,a,id,version)
    case 'count':{
      const p=product(db,a.sku)
      const unit=a.unit??p.unit
      const prev=balance(db,w,p.sku)
      check(typeof unit==='string'&&Object.hasOwn(factors(p),unit))
      const before=prev/factors(p)[unit]
      check(a.before===before&&a.version===version,stale,409)
      const next=number(a.qty,0,10000000)*factors(p)[unit]
      // Signed stock value change at lot cost, for the profit and loss report.
      const value=move(db,w,p.sku,next-prev).reduce((s,b)=>s+b.cost,0)*(next<prev?-1:1)
      return {sku:p.sku,qty:a.qty,unit,before,reason:text(a.reason,120),value}
    }
    default:return extras(db,user,a,id,version)
  }
}

export class Store {
  constructor(db){this.db=db}
  // Only unfiltered pages. Search and facets also need actor visibility and item SKUs.
  orderPage(token,{warehouse,epoch,version,limit,page,sort,dir}){
    const db=this.db
    return db.tx(()=>{
      const user=account(db,token)
      check(user.scope.includes(warehouse)&&user.role!=='keeper'&&!limitedCashier(user.role,rights(db,user)),
        'Không có quyền xem danh sách.',403)
      check(epoch===db.one('SELECT epoch FROM meta').epoch&&version===db.one('SELECT coalesce(max(seq),0) n FROM events').n,
        'Danh sách đã thay đổi. Vui lòng làm mới.',409)
      const source=`FROM documents d JOIN events e ON d.id=e.id
        WHERE d.warehouse=? AND d.kind='customer'`
      const total=db.one('SELECT count(*) n '+source,warehouse).n
      const position=Math.min(page,Math.max(0,Math.ceil(total/limit)-1)),offset=position*limit
      const fields='SELECT d.id,d.warehouse,d.kind,d.name,d.partner,d.opening,d.returned,d.total,d.credited,d.paid,d.refunded,e.time issued '
      let docs
      if(sort===null){
        docs=db.all(fields+source+' ORDER BY d.rowid DESC LIMIT ? OFFSET ?',warehouse,limit,offset)
      }else{
        // Preserve the same Vietnamese numeric collation and stable tie order as the Web.
        const keys=db.all('SELECT d.id,e.time issued '+source+' ORDER BY d.rowid DESC',warehouse)
        const ordered=sortedRows(keys.map(r=>({key:r.id,sort:{1:r.issued},search:''})),{sort,dir,query:'',facets:{}})
        const find=db.db.prepare(fields+source+' AND d.id=?')
        docs=ordered.slice(offset,offset+limit).map(r=>find.get(warehouse,r.key))
      }
      const orders=docs.map(r=>({...r,...documentAmounts(r),lines:[]}))
      const rows=listRows({events:[],orders},warehouse,'orders').map(({key,values})=>({key,values}))
      return {total,page:position,rows,version}
    },true)
  }
  view(token){
    const db=this.db
    return db.tx(()=>{
      const user=account(db,token)
      const {role,scope}=user
      const actions=rights(db,user)
      const finance=actions.includes('report')
      const policy=config(db)
      const stamp={epoch:db.one('SELECT epoch FROM meta').epoch,version:db.one('SELECT coalesce(max(seq),0) n FROM events').n}
      if(limitedCashier(role,actions)){
        // Keep the existing state shape. Never build a sales ledger for a dispatch session.
        const locations=db.all('SELECT id,name,branch FROM warehouses WHERE id IN (SELECT value FROM json_each(?))',JSON.stringify(scope))
        const emptyStock=()=>Object.fromEntries(scope.map(w=>[w,{}]))
        const shifts=actions.some(k=>k==='openShift'||k==='closeShift')?shiftView(db,user,scope,false):[]
        const delivery=deliveryView(db,scope,actions,{dispatchOnly:true})
        const events=shifts.length?db.all(`SELECT id,actor,role,time,type,warehouse FROM events
          WHERE actor=? AND type IN ('openShift','closeShift') AND warehouse IN (SELECT value FROM json_each(?))
          ORDER BY seq DESC`,user.login,JSON.stringify(scope)):[]
        const branchList=db.all('SELECT * FROM branches ORDER BY id')
        const branchNames=Object.fromEntries(branchList.map(b=>[b.id,b.name]))
        return {user,actions,...stamp,businessDate:today(),shifts,delivery,branchList,branchNames,...staffView(db,user,actions),settings:settingsView(db),
          warehouses:Object.fromEntries(locations.map(w=>[w.id,w.name])),branches:Object.fromEntries(locations.map(w=>[w.id,w.branch])),
          policy:{active:false,months:policy.months,rev:policy.rev},manualLimit:0,pointsEnabled:false,
          stock:emptyStock(),base:emptyStock(),customers:[],suppliers:[],orders:[],purchases:[],products:[],events,transfers:[],
          batches:[],tickets:[],creditRules:[],specials:[],voucherList:[]}
      }
      const master=masterData(db,user,actions)
      master.customers=ranked(db,master.customers,policy,role==='admin')
      master.policy=role==='admin'?policy:{active:policy.active,months:policy.months,rev:policy.rev}
      master.manualLimit=policy.limits[role]??0
      const warehouses=Object.fromEntries(db.all('SELECT id,name FROM warehouses WHERE active=1').map(r=>[r.id,r.name]))
      const extra=businessView(db,user,scope,finance,actions.includes('sell'))
      extra.delivery=deliveryView(db,scope,actions)
      const balances=points(db)
      for(const c of master.customers)c.points=balances.get(c.id)??0
      const stock={},base={},stocked={}
      for(const w of scope){
        const rows=new Map(db.all('SELECT sku,amount FROM stock WHERE warehouse=?',w).map(r=>[r.sku,r.amount]))
        // A stock row, even at zero, means the opening balance is already closed for this site.
        stocked[w]=[...rows.keys()]
        base[w]=Object.fromEntries(master.products.map(p=>[p.sku,rows.get(p.sku)??0]))
        stock[w]=Object.fromEntries(master.products.map(p=>[p.sku,base[w][p.sku]/(p.kg||1)]))
      }
      const filter='warehouse IN (SELECT value FROM json_each(?))'
      const ids=JSON.stringify(scope)
      const credits=new Map()
      if(role!=='keeper')for(const r of db.all(`SELECT c.*,time FROM credits c JOIN events e ON e.id=c.id WHERE ${filter} ORDER BY seq`,ids)){
        if(!credits.has(r.original))credits.set(r.original,[])
        credits.get(r.original).push({...r,items:JSON.parse(r.items)})
      }
      const docs=kind=>Array.from(db.db.prepare(`SELECT d.*,e.time issued,json_extract(e.details,'$.dueDate') dueDate
        FROM documents d JOIN events e ON d.id=e.id WHERE d.${filter} AND kind=? ORDER BY d.rowid DESC`).iterate(ids,kind),r=>{
          const doc=documentView(r,credits.get(r.id))
          if(!actions.includes('viewCost')){
            for(const l of doc.lines){delete l.batches;delete l.cost}
            for(const c of doc.credits)for(const l of c.items)delete l.cost
          }
          return doc
        })
      const eventRows=db.db.prepare(`SELECT id,actor,role,time,type,warehouse,details FROM events WHERE ${filter} ORDER BY seq DESC`).iterate(ids)
        .filter(r=>finance||(['stockDraft','stockDecision'].includes(r.type)&&actions.some(k=>['stockDraft','stockDecision'].includes(k)))||(actions.includes(r.type)&&(!['openShift','closeShift','clock'].includes(r.type)||r.actor===user.login)))
      const events=Array.from(eventRows,({details,...e})=>{
          const data=JSON.parse(details)
          if(!finance){delete data.amount;delete data.total;delete data.cash;delete data.card;delete data.bank;delete data.exception}
          if(!actions.includes('viewCost')){
            for(const item of data.items??[]){delete item.cost;delete item.batches}
            if(e.type==='count')delete data.value
            if(e.type==='quickReturn')delete data.cost
          }
          return scopedEvent({...e,...data},user,actions)
        }).filter(Boolean)
      const transfers=role==='cashier'?[]:db.all(`SELECT id,warehouse,destination AS "to",sku,qty,unit,received,accepted,cancelled FROM transfers WHERE ${filter}
        OR destination IN (SELECT value FROM json_each(?)) ORDER BY rowid DESC`,ids,ids).map(t=>({...t,received:!!t.received}))
      if(actions.includes('cash')||finance)extra.cashTypes=cashTypes(db)
      if(finance)extra.periods=periodsView(db,scope,actions)
      Object.assign(extra,staffView(db,user,actions))
      extra.settings=settingsView(db)
      return {...master,...extra,user,actions,businessDate:today(),creditRules:role==='keeper'?[]:creditView(db,scope),warehouses,stock,base,stocked,events,transfers,
        ...stamp,
        orders:role==='keeper'?[]:docs('customer'),purchases:finance?docs('supplier'):[]}
    },true)
  }
  commit(token,a,preview=false){
    const db=this.db
    const rollback=new Error('preview')
    try{return db.tx(()=>{
      const user=account(db,token)
      check(object(a)&&typeof a.key==='string'&&/^[\da-f-]{36}$/i.test(a.key))
      check(a.epoch===db.one('SELECT epoch FROM meta').epoch,'Sổ dữ liệu không còn khớp. Hãy tải lại.',409)
      check(user.scope.includes(a.warehouse)&&rights(db,user).includes(a.type),'Không có quyền tại kho này.',403)
      const fingerprint=digest(JSON.stringify([user.login,a]))
      const prev=db.one('SELECT id,fingerprint FROM events WHERE request=?',a.key)
      if(prev){
        check(!preview,'Lô đã được ghi.',409)
        check(prev.fingerprint===fingerprint,'Mã gửi lại không khớp phiếu ban đầu.',409)
        return {id:prev.id}
      }
      const version=db.one('SELECT coalesce(max(seq),0) n FROM events').n
      const id='TS'+String(version+1).padStart(6,'0')
      db.run(`INSERT INTO events(id,warehouse,actor,role,time,type,request,fingerprint,details)
        VALUES(?,?,?,?,?,?,?,?,'{}')`,id,a.warehouse,user.login,user.role,now(),a.type,a.key,fingerprint)
      if(a.type==='purchase')db.preparePurchase?.(user,a)
      if(a.type==='stockOpening')db.prepareOpening?.(user,a)
      const details=change(db,user,a,id,version)
      db.run('UPDATE events SET details=? WHERE id=?',JSON.stringify(details),id)
      if(preview){rollback.result=details;throw rollback}
      return {id}
    })}catch(err){
      if(err!==rollback)throw err
      return rollback.result
    }
  }
}
