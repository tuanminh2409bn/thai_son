import {check,text} from './database.js'

const stale='Dữ liệu đã thay đổi. Hãy đối chiếu và thử lại.'
const kinds={out:['operating','other','none'],in:['other','none']}

// Validate a manual receipt or payment category. Older clients send none:
// fall back to the general other-income or other-expense category.
export function cashCategory(db,direction,category){
 const id=category??(direction==='in'?'IN_OTHER':'OUT_OTHER')
 check(typeof id==='string','Chọn nhóm thu chi.')
 const row=db.one('SELECT * FROM cashTypes WHERE id=?',id)
 check(row&&row.active&&row.direction===direction,'Nhóm thu chi không hợp lệ hoặc đã tạm ngừng.')
 check(!row.system,'Nhóm này chỉ ghi tự động khi trả lương.',403)
 return row.id
}

// Director-only category maintenance. Direction never changes after creation,
// so earlier receipts and payments keep their meaning in reports.
export function cashType(db,user,a){
 check(user.role==='admin','Chỉ Giám đốc được sửa nhóm thu chi.',403)
 const name=text(a.name,60)
 check(typeof a.active==='boolean')
 if(!a.id){
   check(a.rev===0&&Object.hasOwn(kinds,a.direction)&&kinds[a.direction].includes(a.pnl),'Kiểm tra loại và cách tính lãi lỗ.')
   const n=db.one('SELECT count(*) n FROM cashTypes').n
   check(n<60,'Giới hạn 60 nhóm thu chi.')
   check(!db.one('SELECT 1 FROM cashTypes WHERE name=?',name),'Tên nhóm đã có.',409)
   let id
   for(let i=n+1;;i++){id='CT'+String(i).padStart(2,'0');if(!db.one('SELECT 1 FROM cashTypes WHERE id=?',id))break}
   db.run('INSERT INTO cashTypes(id,name,direction,pnl,active) VALUES(?,?,?,?,?)',id,name,a.direction,a.pnl,+a.active)
   db.audit(user.login,'cashType',id,{rev:1,name,direction:a.direction,pnl:a.pnl,active:a.active})
   return {target:id,rev:1}
 }
 const row=db.one('SELECT * FROM cashTypes WHERE id=?',text(a.id,24))
 check(row,'Không tìm thấy nhóm thu chi.',404)
 check(row.rev===a.rev,stale,409)
 check(!db.one('SELECT 1 FROM cashTypes WHERE name=? AND id<>?',name,row.id),'Tên nhóm đã có.',409)
 const pnl=row.system?row.pnl:a.pnl
 check(row.system?a.active===true&&(a.pnl===undefined||a.pnl===row.pnl):kinds[row.direction].includes(pnl),'Nhóm hệ thống chỉ được đổi tên.')
 check(a.direction===undefined||a.direction===row.direction,'Không đổi loại thu hoặc chi của nhóm đã tạo.')
 db.run('UPDATE cashTypes SET name=?,pnl=?,active=?,rev=rev+1 WHERE id=?',name,pnl,+a.active,row.id)
 db.audit(user.login,'cashType',row.id,{rev:row.rev+1,name,direction:row.direction,pnl,active:a.active})
 return {target:row.id,rev:row.rev+1}
}

export const cashTypes=db=>db.all('SELECT id,name,direction,pnl,system,active,rev FROM cashTypes ORDER BY direction DESC,system,rowid')
