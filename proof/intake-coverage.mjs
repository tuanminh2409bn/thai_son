import {pages} from '../model.mjs'
import {measure,capacityAlerts} from '../cloud/capacity.js'
import {preparePurchase,prepareOpening} from '../cloud/intake.js'
import {Database,Rejection} from '../cloud/core/database.js'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
import {version} from '../cloud/photos.js'
import {gzipSync} from 'node:zlib'
import {createHash} from 'node:crypto'
const source=JSON.parse(execFileSync('python3',['-I',process.env.READER],{env:{PATH:process.env.PATH,KV_LOCAL_PIPE:'1'},maxBuffer:32000000}))
assert.equal(createHash('sha256').update(gzipSync(JSON.stringify(source))).digest('hex'),version)
const {rows}=source
const sql=new Database(':memory:')
const stats={ready:0,missing:0,linked:0,held:0}
const byCode=new Map(rows.map(r=>[r.C,r]))
const actor={role:'admin',login:'test'}
const denied=e=>e instanceof Rejection&&e.status===400
try{
 for(const [i,r] of rows.entries()){
   const unit=r.Q?.toLowerCase()
   const check=patch=>preparePurchase(sql,actor,{warehouse:'A',lines:[{sku:r.C,unit,price:500,cost:300,qty:1,
     ...(unit==='bao'?{kg:5}:{}),...(r.W==='1'?{lot:'TEST',expiry:'2099-01-01'}:{}),...patch}]},rows)
   if(r.R){
     assert(byCode.has(r.R)&&!byCode.get(r.R).R&&Number(r.S)>0)
     assert.throws(()=>check({}),denied)
     stats.linked++
   }else if([784,785,1470].includes(i+2)||r.AA==='0'){
     assert.throws(()=>check({unit:unit||'chai'}),denied)
     stats.held++
   }else if(!unit){
     assert.throws(()=>check({}),denied)
     check({unit:'chai'})
     stats.missing++
   }else{
     if(unit==='bao')assert.throws(()=>check({kg:undefined}),denied)
     check({})
     stats.ready++
   }
 }
 assert.deepEqual(stats,{ready:2742,missing:194,linked:2361,held:4})
 assert.equal(sql.one('SELECT count(*) n FROM products').n,2936)
 assert.equal(sql.one('SELECT count(*) n FROM stock').n,0)
 const size=measure(pages(sql))
 assert.deepEqual(capacityAlerts(size),[])
 console.log('Synthetic products and audit only, no documents',size)
 console.log('PASS 5301 validation only, no stock',stats)
 // Every base product also opens through an opening balance, with conversion units attached.
 const other=new Database(':memory:')
 try{
   let opened=0,withUnits=0
   for(const [i,r] of rows.entries()){
     if(r.R||[784,785,1470].includes(i+2)||r.AA==='0')continue
     const unit=r.Q?.toLowerCase()||'chai'
     prepareOpening(other,actor,{warehouse:'A',lines:[{sku:r.C,unit,...(r.Q?{}:{baseUnit:'chai'}),price:500,cost:300,qty:1,
       ...(unit==='bao'?{kg:5}:{}),...(r.W==='1'?{lot:'TEST',expiry:'2020-01-01'}:{})}]},rows)
     opened++
   }
   withUnits=other.one("SELECT count(*) n FROM products WHERE units<>'{}'").n
   assert.equal(opened,2936)
   assert.equal(other.one('SELECT count(*) n FROM products').n,2936)
   assert(withUnits>=2300,'conversion units attached: '+withUnits)
   console.log('PASS opening activation for all base products',{opened,withUnits})
 }finally{other.close()}
}finally{sql.close()}
