// Test-only loopback. Reuse the pinned fixture and its disposable login.
import {db,fs,site,password,source,sku,state,assert,save,action} from './intake-fixture.mjs'
import {localBrowser} from './intake-browser.mjs'
import {serve} from '../cloud/server.js'
import {createServer} from 'node:http'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
const id=process.argv[2]
assert(/^emulator-\d+$|^[0-9A-F-]{36}$/.test(id))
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
  },db,true)
 }catch{res.writeHead(500).end()}
})
try{
 server.listen(18412,'127.0.0.1')
 await once(server,'listening')
 const child=spawn('flutter',['test','--no-pub','-r','expanded','-d',id,
  '--dart-define=SAMPLE='+password,'--dart-define=ROW='+source.rows.findIndex(r=>r.C===sku),
  'integration_test/intake_test.dart'],{cwd:new URL('../mobile/',import.meta.url),stdio:'inherit'})
 const [status]=await once(child,'exit')
 assert.equal(status,0)
 const bought=await state()
 assert.equal(bought.purchases.length,1)
 assert.equal(bought.purchases[0].due,26003)
 assert.equal(bought.stock.A[sku],2)
 await localBrowser({},async p=>{
   const cached=await p.locator('nav [data-do=route][data-key=sale]').first().evaluateHandle(b=>{
    b.click()
    return document.querySelector('#products')
   })
   await p.waitForFunction(el=>el&&!el.isConnected,cached)
   const product=p.locator('#products .product[data-key="'+sku+'"]')
   await product.click()
   await p.waitForSelector('#cart [data-qty]')
   await p.click('[data-do=checkout]:visible')
   const response=p.waitForResponse(r=>r.url().endsWith('/action'))
   await p.click('dialog button.checkout')
   assert.equal((await response).status(),200)
   await p.waitForFunction(()=>!document.querySelector('#cart [data-qty]'))
 })
 const sold=await state()
 assert.equal(sold.stock.A[sku],1)
 assert.equal(sold.orders.length,2)
 for(const order of sold.orders){
   assert.equal(order.net,25000)
   assert.equal(order.lines[0].cost,12001)
   await save(action('return',{ref:order.id,refund:25000}))
 }
 const after=await state()
 assert.equal(after.stock.A[sku],3)
 assert(after.orders.every(o=>o.net===0))
 assert.equal(after.purchases[0].due,26003)
 console.log('PASS mobile receipt, mobile sale, Chrome sale and two returns')
}finally{
 server.close()
 await fs.terminate()
}
