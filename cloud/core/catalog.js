import {disabledFor,roles,requires} from './auth.js'
import {check,number,text,object} from './database.js'
import {today} from './commerce.js'

function uniqueCode(id){
  check(typeof id==='string'&&/^[A-Z0-9][A-Z0-9_-]{0,23}$/.test(id),'Mã cần 1–24 ký tự in hoa, số, gạch dưới hoặc gạch ngang.')
}
function revision(previous,a) {
  check((previous?.rev||0)===a.rev,'Mã đã có hoặc dữ liệu đã thay đổi. Hãy tải lại.',409)
  check(typeof a.active==='boolean')
}

export function catalog(db,user,a,verifiedUnit){
  const {kind,id,active}=a
  const name=text(a.name)
  check(typeof active==='boolean')
  const audit={active,rev:a.rev+1}
  if(a.type==='branch'){
    check(user.role==='admin','Chỉ Giám đốc được quản lý chi nhánh.',403)
    let branchId
    if(a.rev){
      branchId=number(a.id,1,1000000)
      const old=db.one('SELECT * FROM branches WHERE id=?',branchId)
      revision(old,a)
      if(!active){
        check(db.one('SELECT 1 FROM branches WHERE active=1 AND id<>?',branchId),'Cần giữ ít nhất một chi nhánh hoạt động.',409)
        check(!db.one('SELECT 1 FROM warehouses WHERE branch=? AND active=1',branchId),'Chi nhánh còn kho đang hoạt động. Hãy chuyển kho hoặc ngừng kho trước.',409)
        check(!db.one('SELECT 1 FROM specials WHERE branch=? AND closed IS NULL AND end>=?',branchId,today()),'Chi nhánh còn bảng giá đang hiệu lực. Hãy dừng bảng giá trước.',409)
      }
      db.run('UPDATE branches SET name=?,active=?,rev=rev+1 WHERE id=?',name,+active,branchId)
    }else{
      check(db.one('SELECT COUNT(*) n FROM branches').n<20,'Giới hạn 20 chi nhánh.')
      branchId=a.id!=null&&a.id!==''?number(a.id,1,1000000):(db.one('SELECT coalesce(max(id),0) n FROM branches').n+1)
      check(!db.one('SELECT 1 FROM branches WHERE id=?',branchId),'Mã chi nhánh đã tồn tại.',409)
      db.run('INSERT INTO branches(id,name,active,rev) VALUES(?,?,?,1)',branchId,name,+active)
    }
    db.audit(user.login,'branch',String(branchId),{...audit,name})
    return {target:String(branchId),kind:'branch',id:branchId}
  }
  if(a.type==='warehouse'){
    check(user.role==='admin','Không có quyền cấu hình kho.',403)
    const old=db.one('SELECT * FROM warehouses WHERE id=?',text(id,24))
    revision(old,a)
    uniqueCode(id)
    const branchId=number(a.branch,1,1000000)
    const branchRow=db.one('SELECT active FROM branches WHERE id=?',branchId)
    check(branchRow&&(branchRow.active||(old&&old.branch===branchId&&!active)),'Chi nhánh không hợp lệ hoặc đã tạm ngừng.')
    if(!old)check(db.one('SELECT COUNT(*) n FROM warehouses').n<20,'Giới hạn 20 kho.')
    if(!active){
      check(old&&user.scope.some(w=>w!==id),'Cần giữ một kho hoạt động.')
      check(!db.one('SELECT 1 FROM tickets WHERE warehouse=? AND closed IS NULL',id)&&!db.one('SELECT 1 FROM shifts WHERE warehouse=? AND closed IS NULL',id),'Kho còn đặt hàng, báo giá hoặc ca chưa đóng.',409)
      check(!db.one(`SELECT 1 FROM delivery s JOIN documents d ON s.id=d.id
        WHERE d.warehouse=? AND d.returned=0 AND s.stage<>2`,id),'Kho còn đơn đang giao hoặc chờ chuyển hoàn.',409)
      check(!db.one(`SELECT 1 FROM events d WHERE d.type='stockDraft' AND d.warehouse=?
         AND NOT EXISTS (SELECT 1 FROM events e WHERE e.type='stockDecision' AND e.warehouse=d.warehouse
         AND json_extract(e.details,'$.ref')=d.id)`,id),'Kho còn phiếu chờ duyệt. Hãy xử lý trước khi ngừng kho.',409)
      check(!db.one('SELECT 1 FROM stock WHERE warehouse=? AND amount>0',id)
        &&!db.one('SELECT 1 FROM transfers WHERE (warehouse=? OR destination=?) AND received=0 AND cancelled=0',id,id)
        &&!db.one('SELECT 1 FROM documents WHERE warehouse=? AND returned=0 AND total-credited>paid-refunded',id),
        'Kho còn hàng, phiếu đang chuyển hoặc công nợ.',409)
      check(!db.one(`SELECT 1 FROM grants g JOIN users u ON u.login=g.login WHERE g.warehouse=? AND u.active=1
      AND NOT EXISTS (SELECT 1 FROM grants x JOIN warehouses w ON w.id=x.warehouse WHERE x.login=g.login AND w.active=1 AND w.id<>?)`,id,id),
      'Có nhân viên chỉ được truy cập kho này. Hãy điều chỉnh quyền trước.',409)
    }
    db.run(`INSERT INTO warehouses(id,name,branch,active) VALUES(?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET name=excluded.name, branch=excluded.branch,active=excluded.active,rev=rev+1`,id,name,a.branch,+active)
  }else if(kind==='product'){
    uniqueCode(id)
    const prev=db.one('SELECT * FROM products WHERE sku=?',id)
    revision(prev,a)
    if(prev&&prev.price!==a.price)audit.price={before:prev.price,after:a.price}
    check((prev&&prev.unit===a.unit)||(verifiedUnit&&verifiedUnit===a.unit)||['bao','chai','gói','thùng','kg'].includes(a.unit),'Đơn vị không hợp lệ.')
    const kg=a.unit==='bao'?number(a.kg,1,1000):a.unit==='kg'?1:0
    check(!prev||(prev.kg===kg&&prev.unit===a.unit),'Quy đổi đã cố định. Dùng mã mới nếu đổi quy cách.')
    if(!active){
      check(!db.one('SELECT 1 FROM stock WHERE sku=? AND amount>0',id)&&
        !db.one('SELECT 1 FROM transfers WHERE sku=? AND received=0 AND cancelled=0',id),'Mã còn tồn hoặc hàng đang chuyển.',409)
      // Products are shared. An unresolved shipment in any warehouse needs the SKU.
      check(!db.one(`SELECT 1 FROM delivery s JOIN documents d ON d.id=s.id,json_each(d.lines) l
        WHERE d.returned=0 AND s.stage IN (0,1,3,4,5) AND json_extract(l.value,'$.sku')=? LIMIT 1`,id),
        'Mã còn đơn đang giao hoặc chờ xử lý hàng hoàn.',409)
    }
    db.run(`INSERT INTO products(sku,name,category,brand,unit,kg,price,cost,low,active) VALUES(?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(sku) DO UPDATE SET name=excluded.name,category=excluded.category,brand=excluded.brand,
      price=excluded.price,cost=excluded.cost,low=excluded.low,active=excluded.active,rev=rev+1`,
      id,name,text(a.group,40),text(a.brand,60,false),a.unit,kg,number(a.price,1,100000000),number(a.cost,0,100000000),number(a.low,0,1000000),+active)
  }else{
    check(['customer','supplier'].includes(kind))
    uniqueCode(id)
    const old=db.one('SELECT * FROM partners WHERE kind=? AND id=?',kind,id)
    revision(old,a)
    if(!active)check(!db.one('SELECT 1 FROM documents WHERE kind=? AND partner=? AND paid-refunded<total-credited AND returned=0',kind,id),'Đối tác còn công nợ.',409)
    const prices=kind==='customer'?a.prices:{}
    check(object(prices))
    for(const [sku,price] of Object.entries(prices)){
      check(db.one('SELECT 1 FROM products WHERE sku=?',sku),'Mã hàng trong bảng giá không tồn tại.')
      number(price,1,100000000)
    }
    if(old&&kind==='customer'){
      if(old.discount!==a.discount)audit.discount={before:old.discount,after:a.discount}
      const before=JSON.parse(old.prices)
      const keys=new Set([...Object.keys(before),...Object.keys(prices)])
      const changed=[...keys].filter(k=>before[k]!==prices[k])
      if(changed.length)audit.prices=changed.map(sku=>({sku,before:before[sku]??null,after:prices[sku]??null}))
    }
    db.run(`INSERT INTO partners(kind,id,name,phone,area,owner,tier,discount,prices,active) VALUES(?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(kind,id) DO UPDATE SET name=excluded.name,phone=excluded.phone,area=excluded.area,owner=excluded.owner,
      tier=excluded.tier,discount=excluded.discount,prices=excluded.prices,active=excluded.active,rev=rev+1`,
      kind,id,name,text(a.phone,32,false),text(a.area,100,false),text(a.owner,60,false),
      kind==='customer'?text(a.tier,30):'Thường',kind==='customer'?number(a.discount,0,99):0,JSON.stringify(prices),+active)
  }
  db.audit(user.login,a.type==='warehouse'?'warehouse':kind,id,audit)
}

export function masterData(db,user,actions){
  const products=db.all('SELECT sku,name,category AS "group",brand,unit,kg,price,cost,low,active,rev,units FROM products ORDER BY sku').map(p=>({...p,units:JSON.parse(p.units)}))
  if(!actions.includes('viewCost'))for(const p of products)delete p.cost
  const partners=kind=>db.all('SELECT * FROM partners WHERE kind=? ORDER BY id',kind).map(p=>({...p,prices:JSON.parse(p.prices)}))
  const branchList=db.all('SELECT * FROM branches ORDER BY id')
  const branchNames=Object.fromEntries(branchList.map(b=>[b.id,b.name]))
  const extra={branchList,branchNames}
  if(user.role==='admin'){
    extra.roleOptions=roles
    extra.requires=requires
    extra.locations=db.all('SELECT * FROM warehouses ORDER BY id')
    const rights=db.all('SELECT * FROM grants')
    extra.users=db.all('SELECT login,name,role,active,rev FROM users ORDER BY login').map(u=>({...u,
      disabled:disabledFor(db,u.login),scope:rights.filter(r=>r.login===u.login).map(r=>r.warehouse)}))
    extra.audit=db.all('SELECT * FROM audit ORDER BY seq DESC LIMIT 80')
  }
  return {products,customers:user.role==='keeper'?[]:partners('customer'),
    suppliers:user.role==='cashier'?[]:partners('supplier'),...extra}
}
