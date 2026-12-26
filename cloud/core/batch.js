import {parseRow,columns} from './public/template.js'
import {check,Rejection,text,now} from './database.js'
import {digest} from './auth.js'
import {randomUUID} from 'node:crypto'

export function importRows(db,user,a,id,version,apply){
 check(user.role==='admin','Chỉ Giám đốc được nhập dữ liệu.',403)
 check(a.version===version,'Dữ liệu đã đổi. Kiểm tra lại tệp.',409)
 check(Array.isArray(a.rows)&&a.rows.length>0&&a.rows.length<=500)
 const fingerprint=digest(JSON.stringify([a.warehouse,a.rows]))
 check(!db.one('SELECT 1 FROM imports WHERE fingerprint=?',fingerprint),'Đã nhập tệp này.',409)
 const counts={},seen=new Set()
 let i=0
 for(const values of a.rows){
   try{
     check(Array.isArray(values)&&values.length===columns.length&&values.every(v=>typeof v==='string'&&v===v.trim()&&v.length<=120))
     let row
     try{row=parseRow(values)}catch(err){throw new Rejection(400,err.message)}
     const key=JSON.stringify([values[0],values[1],values[15]])
     check(!seen.has(key),'Dòng trùng.')
     seen.add(key)
     if(row.type==='price'){
       const prev=db.one("SELECT * FROM partners WHERE kind='customer' AND id=? AND active=1",row.id)
       check(prev,'Cần khai báo khách trước.')
       const prices=JSON.parse(prev.prices)
       check(!Object.hasOwn(prices,row.sku),'Đã có giá riêng cho mã này.',409)
       row={...prev,type:'catalog',active:true,prices:{...prices,[row.sku]:row.price}}
     }
     if(row.type==='initial'){
       const p=db.one('SELECT unit FROM products WHERE sku=? AND active=1',text(row.sku,24))
       check(p&&!db.one('SELECT 1 FROM stock WHERE warehouse=? AND sku=?',a.warehouse,row.sku),'Mã chưa khai báo hoặc kho đã phát sinh tồn.',409)
       row={type:'count',sku:row.sku,qty:row.qty,unit:p.unit,before:0,version:version+i+1,reason:'Tồn đầu kỳ '+id}
     }
     const child='TS'+String(version+i+2).padStart(6,'0')
     db.run(`INSERT INTO events(id,warehouse,actor,role,time,type,request,fingerprint,details)
       VALUES(?,?,?,?,?,?,?,?,'{}')`,child,a.warehouse,user.login,user.role,now(),row.type,randomUUID(),digest(JSON.stringify(row)))
     const details=apply(db,user,{...row,warehouse:a.warehouse},child,version+i+1)
     db.run('UPDATE events SET details=? WHERE id=?',JSON.stringify({...details,batch:id}),child)
     counts[values[0]]=(counts[values[0]]||0)+1
     i++
   }catch(err){
     if(err instanceof Rejection)throw new Rejection(err.status,'Dòng dữ liệu '+(i+1)+' • '+err.message)
     throw err
   }
 }
 db.run('INSERT INTO imports VALUES(?,?)',id,fingerprint)
 db.audit(user.login,'import',id,{warehouse:a.warehouse,counts})
 return {counts}
}
