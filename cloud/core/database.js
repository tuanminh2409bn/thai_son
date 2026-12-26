import { DatabaseSync } from 'node:sqlite'
import { readFileSync, mkdirSync, existsSync, chmodSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { randomUUID } from 'node:crypto'

export const home=fileURLToPath(new URL('./.local/',import.meta.url))
export const defaultPath=home+'thaison.sqlite'
export class Rejection extends Error {
  constructor(status,message){super(message);this.status=status}
}
export function check(valid,message='Dữ liệu không hợp lệ.',status=400) {
  if(!valid) throw new Rejection(status,message)
}
export function number(value,min=0,max=1_000_000_000_000) {
  check(Number.isSafeInteger(value)&&value>=min&&value<=max,'Số tiền hoặc số lượng không hợp lệ.')
  return value
}
export function text(value,max=100,required=true) {
  check(typeof value==='string'&&(!required||value.trim())&&value.length<=max&&!/[\x00-\x1f<>]/u.test(value),
    'Vui lòng kiểm tra các trường văn bản, độ dài và ký tự đặc biệt.')
  return value.trim()
}
export const object=v=>!!v&&typeof v==='object'&&!Array.isArray(v)
export const now=()=>new Date().toISOString()
// Default rows for schema-6 tables. Also used when an older stored book is
// restored, because restoring clears every table before loading pages.
const seed6=readFileSync(new URL('seed-6.sql',import.meta.url),'utf8')
export function seedSchema6(sql){sql.exec(seed6)}
export class Database {
  constructor(path=defaultPath,{upgrade=false,verifyUpgrade}={}){
    if(path===defaultPath)mkdirSync(home,{recursive:true,mode:0o700})
    const fresh=path===':memory:' || !existsSync(path)
    this.db=new DatabaseSync(path,{timeout:5000})
    try{
      if(path!==':memory:'&&fresh)chmodSync(path,0o600)
      this.db.exec('PRAGMA foreign_keys=ON; PRAGMA synchronous=FULL;')
      const v=this.one('PRAGMA user_version').user_version
      if(v===6 && this.one('SELECT epoch FROM meta')){
        // Already at current schema.
      }else if(v>=1&&v<=5){
        check(upgrade,'Cần sao lưu và nâng cấp sổ bằng npm run upgrade.')
        this.db.exec('PRAGMA foreign_keys=OFF;')
        this.tx(()=>{
          if(v===1)this.db.exec(readFileSync(new URL('migration-2.sql',import.meta.url),'utf8'))
          if(v<=2)this.db.exec(readFileSync(new URL('migration-3.sql',import.meta.url),'utf8'))
          if(v<=3)this.db.exec(readFileSync(new URL('migration-4.sql',import.meta.url),'utf8'))
          if(v<=4)this.db.exec(readFileSync(new URL('migration-5.sql',import.meta.url),'utf8'))
          this.db.exec(readFileSync(new URL('migration-6.sql',import.meta.url),'utf8'))
          seedSchema6(this.db)
          check(!this.one('PRAGMA foreign_key_check'),'Sai liên kết sau nâng cấp.')
          verifyUpgrade?.(this.db)
        })
        this.db.exec('PRAGMA foreign_keys=ON;')
      }else{
        if(v!==0||!fresh||this.one('SELECT 1 FROM sqlite_master LIMIT 1'))throw Error('Không nhận diện được phiên bản dữ liệu. Dừng mở sổ.')
        this.db.exec('PRAGMA foreign_keys=OFF;')
        this.tx(()=>{
          this.db.exec(readFileSync(new URL('schema.sql',import.meta.url),'utf8'))
          this.run('INSERT INTO meta VALUES(?)',randomUUID())
          this.db.exec(readFileSync(new URL('migration-2.sql',import.meta.url),'utf8'))
          this.db.exec(readFileSync(new URL('migration-3.sql',import.meta.url),'utf8'))
          this.db.exec(readFileSync(new URL('migration-4.sql',import.meta.url),'utf8'))
          this.db.exec(readFileSync(new URL('migration-5.sql',import.meta.url),'utf8'))
          this.db.exec(readFileSync(new URL('migration-6.sql',import.meta.url),'utf8'))
          seedSchema6(this.db)
          check(!this.one('PRAGMA foreign_key_check'),'Sai liên kết khởi tạo sổ.')
        })
        this.db.exec('PRAGMA foreign_keys=ON;')
      }
      this.db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;')
    }catch(err){this.db.close();throw err}
  }
  one(sql,...args){return this.db.prepare(sql).get(...args)}
  all(sql,...args){return this.db.prepare(sql).all(...args)}
  run(sql,...args){return this.db.prepare(sql).run(...args)}
  tx(work,read=false){
    this.db.exec(read?'BEGIN':'BEGIN IMMEDIATE')
    try{
      const result=work()
      if(result instanceof Promise)throw Error('Giao dịch phải đồng bộ.')
      this.db.exec('COMMIT')
      return result
    }catch(err){
      if(this.db.isTransaction)this.db.exec('ROLLBACK')
      throw err
    }
  }
  audit(actor,kind,target,info={}){
    this.run('INSERT INTO audit(actor,time,kind,target,details) VALUES(?,?,?,?,?)',actor,now(),kind,target,JSON.stringify(info))
  }
  close(){this.db.close()}
}
