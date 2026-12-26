// Test-only loopback for Android Emulator or iOS Simulator. Isolated emulator book,
// disposable login, synthetic quantities and prices. Never touches Production.
import {db,fs,site,password,source,sku as intakeSku,state,assert,old} from './intake-fixture.mjs'
import {serve} from '../cloud/server.js'
import {createServer} from 'node:http'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
const id=process.argv[2]
assert(/^emulator-\d+$|^[0-9A-F-]{36}$/.test(id))
const held=[784,785,1470]
const index=source.rows.findIndex((r,i)=>!held.includes(i+2)&&r.C!==intakeSku&&!old.some(o=>o.C===r.C)&&r.A==='Hàng hóa'&&r.Z==='1'&&r.AA==='1'&&!r.AE&&!r.R&&!r.U&&r.S==='1'&&r.W==='1'&&
 r.Q?.toLowerCase()==='chai'&&source.rows.filter(c=>c.R===r.C).length===1&&source.rows.find(c=>c.R===r.C).Q.toLowerCase()==='thùng'&&/^(?:-0|\d+)$/.test(r.O))
const sku=source.rows[index].C,factor=Number(source.rows.find(c=>c.R===sku).S)
const origin='http://127.0.0.1:18412'
const server=createServer(async(req,res)=>{
 try{
  const {method,url,headers}=req
  if(headers.origin!==origin||!['/login','/state','/session','/action','/detail','/logout'].includes(url)){
   res.writeHead(403).end();return
  }
  const chunks=[]
  for await(const chunk of req)chunks.push(chunk)
  const rawBody=Buffer.concat(chunks)
  const body=rawBody.length?JSON.parse(rawBody):undefined
  await serve({path:url==='/state'?'/workspace':url,headers:{...headers,origin:site},method,body,rawBody},{
   set:(k,v)=>res.setHeader(k,v),
   status(n){res.statusCode=n;return this},
   json(value){res.setHeader('Content-Type','application/json');res.end(JSON.stringify(value))}
  },db)
 }catch{res.writeHead(500).end()}
})
try{
 server.listen(18412,'127.0.0.1')
 await once(server,'listening')
 const child=spawn('flutter',['test','--no-pub','-r','expanded','-d',id,
  '--dart-define=SAMPLE='+password,'--dart-define=ROW='+index,'--dart-define=FACTOR='+factor,
  'integration_test/opening_test.dart'],{cwd:new URL('../mobile/',import.meta.url),stdio:'inherit'})
 const [status]=await once(child,'exit')
 assert.equal(status,0)
 const after=await state()
 assert.equal(after.stock.A[sku],factor+5)
 assert.equal(after.events.filter(e=>e.type==='stockOpening').length,1)
 assert.equal(after.orders.length,1)
 assert.equal(after.orders[0].lines[0].amount,factor)
 assert.equal(after.orders[0].lines[0].cost,3000000)
 for(const o of old)assert.equal(after.stock.A[o.C],5)
 console.log('PASS device opening lots by thùng, expired lot kept, sale by thùng',JSON.stringify({id,sku,factor}))
}finally{
 server.close()
 await fs.terminate()
}
