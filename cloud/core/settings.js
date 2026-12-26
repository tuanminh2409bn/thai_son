import {check,text,object} from './database.js'

const stale='Dữ liệu đã thay đổi. Hãy đối chiếu và thử lại.'
export const printKinds=['sale','quote','reserve','purchase','return','transfer','cash']
export const papers=['A4','A5','K80','K58']
export const blocks=['logo','shop','meta','party','lines','totals','debt','qr','signatures','footer']
const plain=(value,max)=>text(value??'',max,false)

function shop(v){
 check(object(v),'Kiểm tra thông tin cửa hàng.')
 return {name:text(v.name,80),address:plain(v.address,160),phone:plain(v.phone,40),note:plain(v.note,160)}
}
function bank(v){
 check(object(v)&&typeof v.active==='boolean','Kiểm tra tài khoản nhận tiền.')
 check(typeof v.bin==='string'&&/^\d{6}$/.test(v.bin),'Chọn ngân hàng.')
 check(typeof v.account==='string'&&/^[0-9A-Za-z]{4,19}$/.test(v.account),'Số tài khoản gồm 4–19 chữ hoặc số, không dấu cách.')
 const holder=text(v.holder,50)
 check(/^[A-Za-z0-9 .\-]+$/.test(holder),'Tên chủ tài khoản viết không dấu, như trên thẻ ngân hàng.')
 return {bin:v.bin,account:v.account,holder:holder.toUpperCase(),active:v.active}
}
function layout(v){
 check(object(v)&&Array.isArray(v.blocks)&&v.blocks.length===blocks.length,'Kiểm tra bố cục mẫu in.')
 const seen=new Set()
 const list=v.blocks.map(b=>{
   check(object(b)&&blocks.includes(b.id)&&!seen.has(b.id)&&typeof b.on==='boolean','Kiểm tra bố cục mẫu in.')
   seen.add(b.id)
   return {id:b.id,on:b.on}
 })
 return {title:plain(v.title,60),header:plain(v.header,200),footer:plain(v.footer,200),blocks:list}
}
function rule(key){
 if(key==='shop')return shop
 const m=/^bank:(\d{1,7})$/.exec(key)
 if(m)return bank
 const p=/^print:([a-z]+):([A-Z0-9]+)$/.exec(key)
 if(p&&printKinds.includes(p[1])&&papers.includes(p[2]))return layout
 return null
}
// Director-only. A null value deletes the key and restores the default.
export function saveSetting(db,user,a){
 check(user.role==='admin','Chỉ Giám đốc được sửa thiết lập in và thanh toán.',403)
 check(typeof a.name==='string'&&a.name.length<=40)
 const validate=rule(a.name)
 check(validate,'Thiết lập không hợp lệ.')
 const m=/^bank:(\d+)$/.exec(a.name)
 if(m&&m[1]!=='0')check(db.one('SELECT 1 FROM branches WHERE id=?',Number(m[1])),'Chi nhánh không tồn tại.')
 const old=db.one('SELECT * FROM settings WHERE key=?',a.name)
 check((old?.rev??0)===a.rev,stale,409)
 if(a.value===null){
   check(old,'Thiết lập đang dùng mặc định.',409)
   db.run('DELETE FROM settings WHERE key=?',a.name)
   db.audit(user.login,'setting',a.name,{reset:true})
   return {target:a.name,rev:0}
 }
 const value=validate(a.value)
 if(old)db.run('UPDATE settings SET value=?,rev=rev+1 WHERE key=?',JSON.stringify(value),a.name)
 else db.run('INSERT INTO settings(key,value) VALUES(?,?)',a.name,JSON.stringify(value))
 db.audit(user.login,'setting',a.name,{rev:(old?.rev??0)+1,...(a.name.startsWith('bank:')?{bin:value.bin,active:value.active}:{})})
 return {target:a.name,rev:(old?.rev??0)+1}
}
// Settings are not secret: every signed-in role prints receipts and shows QR codes.
export function settingsView(db){
 const out={}
 for(const r of db.all('SELECT * FROM settings ORDER BY key'))out[r.key]={...JSON.parse(r.value),rev:r.rev}
 return out
}
