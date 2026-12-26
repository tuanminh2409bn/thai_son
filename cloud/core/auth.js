import { randomBytes, scrypt, timingSafeEqual, createHash } from 'node:crypto'
import { promisify } from 'node:util'
import { check, text, object } from './database.js'

const counter=['quote','reserve','openShift','closeShift','deliver']
const reporting=['cod','report','viewCost','exportFile']
const supervision=['stockDraft','stockDecision','overrideCredit','cancelTicket','cancelTransfer','allocate','supplierReturn','quickReturn','exchange']
export const roles={
  admin:[...counter,...supervision,'creditRule','enablePoints','special','cancelSpecial','voucher','sell','purchase','transfer','receive','count','collect','pay','return',...reporting,'catalog','opening','cash','users','warehouse','branch','policy','import','stockOpening','cashType','staff','clock','attendance','payroll','setting','closePeriod'],
  cashier:[...counter,'sell','clock'],keeper:['purchase','transfer','receive','stockDraft','inspectBack','clock'],finance:['deliver','allocate','openShift','closeShift','collect','pay',...reporting,'opening','cash','clock','attendance','payroll']
}
// A restriction can only subtract from the current role. Read the last account
// revision, including restrictions saved before a password change.
export function disabledFor(db,login){
 const row=db.one("SELECT details FROM audit WHERE kind IN ('createUser','updateUser') AND target=? ORDER BY seq DESC LIMIT 1",login)
 return row?JSON.parse(row.details).disabled??[]:[]
}

// A missing account revision could otherwise silently remove restrictions.
// Password changes increment rev but do not replace the last permission record.
export function verifyAccounts(sql,status=409){
 const message='Cần đối chiếu lịch sử cấp quyền, tài khoản và kho.'
 const history=new Map()
 // A v1/v2 book may predate the initial setup entry. Only the founding
 // administrator can have that baseline, never a scoped employee.
 if(!sql.prepare("SELECT 1 FROM audit WHERE kind='setup' LIMIT 1").get()){
   const first=sql.prepare('SELECT login,role FROM users ORDER BY rowid LIMIT 1').get()
   if(first?.role==='admin')history.set(first.login,{rev:1,assignment:{role:'admin',active:true,scope:[],disabled:[]}})
 }
 for(const row of sql.prepare(`SELECT kind,target,details FROM audit
   WHERE kind IN ('setup','createUser','updateUser','password') ORDER BY seq`).iterate()){
   const previous=history.get(row.target)
   const first=row.kind==='setup'||row.kind==='createUser'
   check(first?!previous:!!previous,message,status)
   if(first)history.set(row.target,{rev:0})
   const entry=history.get(row.target)
   entry.rev++
   if(row.kind==='password')continue
   if(row.kind==='setup'){
     entry.assignment={role:'admin',active:true,scope:[],disabled:[]}
   }else{
     try{entry.assignment=JSON.parse(row.details)}catch{check(false,message,status)}
   }
 }
 const assignments=sql.prepare('SELECT warehouse FROM grants WHERE login=?')
 for(const u of sql.prepare('SELECT login,role,active,rev FROM users').iterate()){
   const entry=history.get(u.login)
   check(entry&&entry.rev===u.rev&&object(entry.assignment),message,status)
   const {role,active,scope,disabled}=entry.assignment
   check(role===u.role&&active===!!u.active&&Array.isArray(scope)&&Array.isArray(disabled)
     &&Object.hasOwn(roles,role)&&disabled.every(k=>typeof k==='string'&&role!=='admin'&&roles[role].includes(k)),message,status)
   const actual=assignments.all(u.login)
   check(role==='admin'?actual.length===0:
     actual.length===scope.length&&actual.every(r=>scope.includes(r.warehouse)),message,status)
   history.delete(u.login)
 }
 check(!history.size,message,status)
}
export const requires={stockOpening:['catalog','viewCost'],cod:['collect'],allocate:['pay','collect','report'],exchange:['sell','return'],count:['stockDecision'],catalog:['viewCost'],report:['viewCost'],exportFile:['report'],reserve:['sell'],quote:['sell'],overrideCredit:['sell'],supplierReturn:['pay'],quickReturn:['return']}
export function rights(db,user){
 check(Object.hasOwn(roles,user.role),denied,403)
 const blocked=new Set(disabledFor(db,user.login))
 const allow=k=>roles[user.role].includes(k)&&!blocked.has(k)&&(requires[k]??[]).every(allow)
 // Preserve report dependencies while keeping unit costs director-only.
 return roles[user.role].filter(k=>allow(k)&&(!db.directorCostOnly||k!=='viewCost'||user.role==='admin'))
}
export const digest=value=>createHash('sha256').update(value).digest('hex')
const random=()=>randomBytes(32).toString('hex')
const hash=promisify(scrypt)
const invalid='Tài khoản hoặc mật khẩu không đúng.'
const denied='Bạn cần đăng nhập lại.'
const loginName=s=>{
  check(typeof s==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9._-]{2,31}$/.test(s),'Tài khoản gồm 3–32 chữ không dấu, số, dấu gạch hoặc chấm.')
  return s.toLowerCase()
}
let running=0
async function derive(password,salt){
  check(running<4,'Có nhiều lượt đăng nhập. Hãy thử lại.',429)
  running++
  try{
    return await hash(password,salt,64,{N:32768,r:8,p:3,maxmem:64*1024*1024})
  }finally{running--}
}
async function encode(password){
  check(typeof password==='string'&&password.trim().length>=12&&password.length<=128,'Mật khẩu cần từ 12 đến 128 ký tự.')
  const salt=random()
  return salt+':'+(await derive(password,salt)).toString('hex')
}
async function verify(password,encoded){
  const [salt,expected]=encoded?.split(':')??[random(),'00'.repeat(64)]
  return timingSafeEqual(await derive(password,salt),Buffer.from(expected,'hex'))&&!!encoded
}
export function bootstrap(db){
  return db.tx(()=>{
    check(!db.one('SELECT 1 FROM users'),'Hệ thống đã có Giám đốc.',409)
    const code=randomBytes(12).toString('hex')
    db.run('INSERT OR REPLACE INTO bootstrap VALUES(1,?,?)',digest(code),Date.now()+600000)
    return code
  })
}
export function account(db,token){
  check(typeof token==='string'&&/^[a-f0-9]{64}$/.test(token),denied,403)
  const user=db.one(`SELECT u.login,u.role,u.name,u.rev FROM sessions s JOIN users u ON u.login=s.login
     WHERE s.digest=? AND s.expires>? AND u.active=1`,digest(token),Date.now())
  check(user&&Object.hasOwn(roles,user.role),denied,403)
  user.scope=(user.role==='admin'?db.all('SELECT id FROM warehouses WHERE active=1'):
    db.all('SELECT id FROM warehouses JOIN grants ON warehouse=id WHERE active=1 AND login=?',user.login)).map(r=>r.id)
  check(user.scope.length,'Tài khoản chưa có kho hoạt động.',403)
  return user
}
function session(db,login){
  const token=random()
  db.run('DELETE FROM sessions WHERE expires<=?',Date.now())
  db.run('INSERT INTO sessions VALUES(?,?,?)',digest(token),login,Date.now()+8*3600000)
  account(db,token)
  return token
}
export async function signIn(db,body,setup){
  check(object(body)&&typeof body.password==='string'&&body.password.length<=128)
  const login=loginName(body.login)
  if(setup){
    const code=typeof body.code==='string'?digest(body.code):''
    const valid=()=>db.one('SELECT 1 FROM bootstrap WHERE digest=? AND expires>?',code,Date.now())&&!db.one('SELECT 1 FROM users')
    check(valid(),'Mã khởi tạo sai hoặc đã hết hạn.',403)
    const encoded=await encode(body.password)
    return db.tx(()=>{
      check(valid(),'Khởi tạo không còn hiệu lực.',409)
      db.run("INSERT INTO users(login,name,role,hash,active) VALUES(?,?,'admin',?,1)",login,text(body.name),encoded)
      db.run('DELETE FROM bootstrap')
      db.audit(login,'setup',login)
      return session(db,login)
    })
  }
  const blocked=()=>db.one('SELECT 1 FROM attempts WHERE login=? AND until>? AND failures>=6',login,Date.now())
  check(!blocked(),'Tạm khóa đăng nhập. Thử lại sau 5 phút.',429)
  const row=db.one('SELECT hash,role FROM users WHERE login=? AND active=1',login)
  const matches=await verify(body.password,row&&Object.hasOwn(roles,row.role)?row.hash:null)
  if(!matches){
    db.tx(()=>{
      db.run('DELETE FROM attempts WHERE until<=?',Date.now())
      db.run('INSERT INTO attempts VALUES(?,?,1) ON CONFLICT(login) DO UPDATE SET failures=failures+1',login,Date.now()+300000)
    })
    check(false,invalid,403)
  }
  return db.tx(()=>{
    check(!blocked()&&db.one('SELECT 1 FROM users WHERE login=? AND active=1 AND hash=?',login,row.hash),invalid,403)
    db.run('DELETE FROM attempts WHERE login=?',login)
    return session(db,login)
  })
}

export async function updateUser(db,token,body){
  check(object(body))
  const actor=account(db,token)
  const own=body.mode==='password'
  check(own||actor.role==='admin','Chỉ Giám đốc được cấp quyền.',403)
  const login=own?actor.login:loginName(body.login)
  if(own){
    const cur=db.one('SELECT hash FROM users WHERE login=?',login)
    check(typeof body.current==='string'&&body.current.length<=128&&await verify(body.current,cur.hash),invalid,403)
  }
  const encoded=body.password||own?await encode(body.password):null
  db.tx(()=>{
    const principal=account(db,token)
    const previous=db.one('SELECT login,role,rev FROM users WHERE login=?',login)
    if(own){
      db.run('UPDATE users SET hash=?,rev=rev+1 WHERE login=?',encoded,login)
      db.audit(login,'password',login)
    }else{
      check(principal.role==='admin'&&principal.login!==login,'Không thể tự sửa quyền hoặc tự khóa.',403)
      const {role,scope,active}=body
      check(typeof role==='string'&&Object.hasOwn(roles,role)&&typeof active==='boolean')
      check(Array.isArray(scope)&&scope.length<=10&&new Set(scope).size===scope.length)
      check(role==='admin'||!active||scope.length,'Cần chọn kho cho nhân viên.')
      for(const id of scope)check(principal.scope.includes(id),'Kho không hợp lệ.')
      const disabled=body.disabled??(previous?disabledFor(db,login):[])
      check(Array.isArray(disabled)&&new Set(disabled).size===disabled.length&&disabled.every(k=>role!=='admin'&&roles[role].includes(k)),'Kiểm tra quyền giới hạn theo vai trò.')
      check(!(disabled.includes('closeShift')&&!disabled.includes('openShift')),'Để khóa kết ca, cần khóa cả mở ca.')
      if(active&&role!=='admin'){
        const shifts=db.all('SELECT warehouse FROM shifts WHERE actor=? AND closed IS NULL',login)
        check(!shifts.length||roles[role].includes('closeShift')&&!disabled.includes('closeShift')&&shifts.every(s=>scope.includes(s.warehouse)),'Cần kết ca trước khi thu hồi quyền tại kho.',409)
      }
      const name=text(body.name)
      if(previous){
        check(body.rev===previous.rev,'Tài khoản đã tồn tại hoặc được cập nhật.',409)
        db.run('UPDATE users SET name=?,role=?,active=?,hash=coalesce(?,hash),rev=rev+1 WHERE login=?',name,role,+active,encoded,login)
      }else{
        check(!body.rev&&encoded,'Cần mật khẩu cho tài khoản mới.')
        check(db.one('SELECT count(*) n FROM users').n<20,'Đã đủ 20 tài khoản.',409)
        db.run('INSERT INTO users(login,name,role,active,hash) VALUES(?,?,?,?,?)',login,name,role,+active,encoded)
      }
      db.run('DELETE FROM grants WHERE login=?',login)
      if(role!=='admin')for(const id of scope)db.run('INSERT INTO grants VALUES(?,?)',login,id)
      db.audit(principal.login,previous?'updateUser':'createUser',login,{role,scope,active,disabled,passwordReset:!!encoded})
    }
    db.run('DELETE FROM sessions WHERE login=?',login)
    db.run('DELETE FROM attempts WHERE login=?',login)
  })
}
