// Read-only: save (or with --verify-only, verify) the live Production book pages,
// closed-period archives and manifest using schema 3-6 verification.
// Uses GET requests only. Prints counts and hashes only. Never prints data.
import admin from '../../production-opening/admin.cjs'
import {verifyFullBook} from '../cloud/book.js'
import {mkdirSync,writeFileSync,chmodSync,existsSync} from 'node:fs'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'

const hash=b=>createHash('sha256').update(b).digest('hex')
function unpack(x){
 if(x.mapValue)return Object.fromEntries(Object.entries(x.mapValue.fields||{}).map(([k,v])=>[k,unpack(v)]))
 if(x.bytesValue)return Buffer.from(x.bytesValue,'base64')
 if(x.integerValue)return Number(x.integerValue)
 if(typeof x.stringValue==='string')return x.stringValue
 if(typeof x.booleanValue==='boolean')return x.booleanValue
 throw Error('unexpected field')
}

const rootUrl=admin.base+'/databases/'+admin.db+'/documents'
const bookUrl=rootUrl+'/thaiSon/production'
const r=await admin.api(bookUrl)
const m=unpack({mapValue:r})
assert([3,4,5,6].includes(m.schema),'Unsupported schema: '+m.schema)
const pages=new Map(await Promise.all(Object.keys(m.hashes).map(async k=>{
 assert(/^[a-zA-Z_]+-\d+$/.test(k))
 return [k,unpack((await admin.api(bookUrl+'/pages/'+k)).fields.body)]
})))
const archives=new Map()
for(const month of Object.keys(m.archives??{})){
 assert(/^\d{4}-(0[1-9]|1[0-2])$/.test(month))
 const archUrl=bookUrl+'/archives/'+month
 const am=unpack({mapValue:await admin.api(archUrl)})
 const apages=new Map(await Promise.all(Object.keys(am.hashes??{}).map(async k=>{
   assert(/^archive-\d+$/.test(k))
   return [k,unpack((await admin.api(archUrl+'/pages/'+k)).fields.body)]
 })))
 archives.set(month,{manifest:am,pages:apages})
}
assert((await admin.api(bookUrl+'?mask.fieldPaths=revision')).updateTime===r.updateTime,'Book changed during read')
await verifyFullBook(m,pages,archives)

if(process.argv.includes('--verify-only')){
 console.log('PASS verified live book',JSON.stringify({revision:m.revision,schema:m.schema,pages:pages.size,archives:archives.size,bookUpdateTime:r.updateTime}))
 process.exit(0)
}

const dir=new URL('../backup-rev'+m.revision+'/',import.meta.url).pathname
assert(!existsSync(dir),'Backup folder already exists')
mkdirSync(dir+'pages',{recursive:true,mode:0o700})
chmodSync(dir,0o700)
const lines=[]
for(const [k,body] of pages){
 writeFileSync(dir+'pages/'+k,body,{mode:0o600})
 assert.equal(hash(body),m.hashes[k])
 lines.push(hash(body)+'  pages/'+k)
}
for(const [month,{manifest:am,pages:apages}] of archives){
 mkdirSync(dir+'archives/'+month+'/pages',{recursive:true,mode:0o700})
 writeFileSync(dir+'archives/'+month+'/manifest.json',JSON.stringify(am),{mode:0o600})
 for(const [k,body] of apages){
   writeFileSync(dir+'archives/'+month+'/pages/'+k,body,{mode:0o600})
   assert.equal(hash(body),am.hashes[k])
   lines.push(hash(body)+'  archives/'+month+'/pages/'+k)
 }
}
writeFileSync(dir+'manifest.json',JSON.stringify({...m,readAt:new Date().toISOString(),bookUpdateTime:r.updateTime}),{mode:0o600})
writeFileSync(dir+'SHA256',lines.sort().join('\n')+'\n',{mode:0o600})
console.log('PASS saved live book',JSON.stringify({revision:m.revision,schema:m.schema,pages:pages.size,archives:archives.size,bookUpdateTime:r.updateTime}))
