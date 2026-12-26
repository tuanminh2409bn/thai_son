import {check,number,text,object} from './core/database.js'
import {rights} from './core/auth.js'
import {catalog} from './core/catalog.js'
import {today} from './core/commerce.js'
import {factors} from './core/public/sales.js'

// Pinned workbook row numbers, including the header. Never use this on a reordered snapshot.
const held=new Set([784,785,1470])
const plain=/^\p{L}{1,16}$/u
const listed=['bao','chai','gói','thùng','kg']

function director(db,user){
 const granted=rights(db,user)
 check(user.role==='admin'&&granted.includes('catalog')&&granted.includes('viewCost'),'Cần quyền quản lý danh mục và giá vốn.',403)
}
// Only a base row creates a product. Conversion rows (R) become extra units of that base.
function baseRow(rows,sku){
 const index=rows.findIndex(r=>r.C===sku)
 check(index>=0&&!held.has(index+2),'Mã chưa được đối chiếu.')
 const r=rows[index]
 check(r.A==='Hàng hóa'&&r.Z==='1'&&r.AA==='1'&&!r.AE&&!r.R&&!r.U&&r.S==='1',
   'Cần nhập theo mã cơ bản đang kinh doanh.')
 return r
}
// KiotViet S counts base units per conversion unit. The book stores base stock amounts,
// which are kg for products sold by the bag.
export function conversions(rows,base,unit,kg){
 const units={}
 for(const r of rows){
   if(r.R!==base.C)continue
   const u=r.Q?.toLowerCase(),f=Number(r.S)
   if(r.A!=='Hàng hóa'||r.Z!=='1'||!u||!plain.test(u)||u===unit||u==='tấn'||(kg&&u==='kg')||
     Object.hasOwn(units,u)||!/^\d+$/.test(r.S)||!Number.isSafeInteger(f)||f<2||f>100000)continue
   units[u]=f*(kg||1)
 }
 return units
}
function activate(db,user,r,rows,line){
 const existing=db.one('SELECT unit,active,price,kg,units FROM products WHERE sku=?',r.C)
 if(existing){
   check(existing.active&&(line.price===undefined||existing.price===line.price)&&
     (line.baseUnit===undefined||line.baseUnit===existing.unit),'Thông tin hàng đã đổi. Tải lại danh mục.',409)
   // Products opened before units existed gain the pinned KiotViet conversions once.
   if(existing.units==='{}'){
     const units=conversions(rows,r,existing.unit,existing.kg)
     if(Object.keys(units).length)db.run('UPDATE products SET units=?,rev=rev+1 WHERE sku=?',JSON.stringify(units),r.C)
   }
   return
 }
 director(db,user)
 // Without a workbook unit the confirmed base unit may come as baseUnit or, from older clients, as unit.
 const unit=r.Q?.toLowerCase()||line.baseUnit||line.unit
 check(typeof unit==='string'&&/^\p{L}{1,16}$/u.test(unit)&&unit!=='tấn'&&(line.baseUnit===undefined||line.baseUnit===unit),
   'Cần xác minh đơn vị cơ bản.')
 if(!r.Q)check(listed.includes(unit),'Cần xác nhận đơn vị theo chứng từ.')
 check(/^(?:-0|\d+)$/.test(r.O),'Cần đối chiếu ngưỡng tồn tối thiểu.')
 const kg=unit==='bao'?number(line.kg,1,1000):unit==='kg'?1:0
 const units=conversions(rows,r,unit,kg)
 const draft={unit,kg,units},table=factors(draft)
 check(Object.hasOwn(table,line.unit),'Đơn vị không hợp lệ.')
 // Product cost is a reference per selling unit. Lots keep the exact amounts.
 const cost=Math.round(number(line.cost,0,100000000)*table[unit]/table[line.unit])
 // Preserve the pinned identity and base unit. L and K are never inputs.
 catalog(db,user,{type:'catalog',kind:'product',id:r.C,name:r.E,group:r.B,brand:r.G??'',
   unit,kg:line.kg,price:line.price,cost,low:Number(r.O),active:true,rev:0},r.Q?.toLowerCase())
 if(Object.keys(units).length)db.run('UPDATE products SET units=? WHERE sku=?',JSON.stringify(units),r.C)
}
// Products created in this system after the KiotViet export keep their own catalog entry.
function ownProduct(db,rows,sku){
 if(typeof sku!=='string'||rows.some(r=>r.C===sku))return false
 check(db.one('SELECT 1 FROM products WHERE sku=? AND active=1',sku),'Mã chưa có trong danh mục.')
 return true
}
const allowedSite=(db,user,warehouse)=>typeof warehouse==='string'&&(!Array.isArray(user.scope)||user.scope.includes(warehouse))&&!!db.one('SELECT 1 FROM warehouses WHERE id=? AND active=1',warehouse)
export function preparePurchase(db,user,a,rows){
 check(allowedSite(db,user,a.warehouse),'Không có quyền tại kho này.',403)
 check(Array.isArray(a.lines)&&a.lines.length>0&&a.lines.length<=100)
 for(const line of a.lines){
   check(object(line))
   if(ownProduct(db,rows,line.sku)){
     const lot=text(line.lot??'',50,false),expiry=text(line.expiry??'',10,false)
     check(!lot===!expiry&&(!expiry||expiry>=today()),'Kiểm tra mã lô và hạn dùng còn hiệu lực.')
     continue
   }
   const r=baseRow(rows,line.sku)
   const lot=text(line.lot??'',50,false),expiry=text(line.expiry??'',10,false)
   check(['0','1'].includes(r.W)&&((r.W==='0'&&!lot&&!expiry)||(lot&&expiry&&expiry>=today())),
     'Kiểm tra mã lô và hạn dùng còn hiệu lực.')
   number(line.cost,1,100000000)
   activate(db,user,r,rows,line)
 }
}
// Opening balances follow the KiotViet lot setting. Expired lots may be recorded
// as they are, but sales never take them.
export function prepareOpening(db,user,a,rows){
 director(db,user)
 check(allowedSite(db,user,a.warehouse),'Không có quyền tại kho này.',403)
 check(Array.isArray(a.lines)&&a.lines.length>0&&a.lines.length<=50,'Chọn 1–50 dòng tồn đầu kỳ.')
 const done=new Set()
 for(const line of a.lines){
   check(object(line))
   if(ownProduct(db,rows,line.sku))continue
   const r=baseRow(rows,line.sku)
   const lot=text(line.lot??'',50,false),expiry=text(line.expiry??'',10,false)
   check(['0','1'].includes(r.W),'Cần đối chiếu cách quản lý lô.')
   check(r.W==='1'?!!(lot&&expiry):!lot&&!expiry,r.W==='1'?'Mã quản lý lô cần mã lô và hạn dùng.':'Mã này không quản lý lô. Để trống lô và hạn dùng.')
   if(done.has(r.C))continue
   done.add(r.C)
   activate(db,user,r,rows,line)
 }
}
