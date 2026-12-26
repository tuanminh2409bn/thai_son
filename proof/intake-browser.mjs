import {db,site,token,assert} from './intake-fixture.mjs'
import {serve} from '../cloud/server.js'
import {readFileSync} from 'node:fs'
import {chromium} from 'playwright'
export async function localBrowser({preview=false,drop=false},work){
const browser=await chromium.launch({headless:!preview,executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',args:['--disable-background-networking']})
try{
 const p=await browser.newPage({viewport:{width:1366,height:860},serviceWorkers:'block'})
 const errors=[]
 p.on('pageerror',e=>errors.push(e.name))
 p.setDefaultTimeout(7000)
 await p.context().route('**/*',async route=>{
   const req=route.request(),u=new URL(req.url())
   if(u.origin!=='https://127.0.0.1:4181')return route.abort()
   if(u.pathname==='/')return route.fulfill({contentType:'text/html',body:readFileSync(new URL('../public/index.html',import.meta.url),'utf8').replace('<html ','<html data-local-intake ')})
   if(/^\/[a-z0-9-]+\.(js|css|png)$/.test(u.pathname))return route.fulfill({path:new URL('../public'+u.pathname,import.meta.url).pathname})
   if(['/photos','/photo-edit','/login','/users'].includes(u.pathname))return route.abort()
   let status=200,json
   await serve({path:u.pathname,body:req.postDataJSON(),method:req.method(),rawBody:Buffer.from(req.postData()??''),
     headers:{...req.headers(),origin:site,cookie:'__session='+token}},
     {set(){},status(n){status=n;return this},json(v){json=v}},db,true)
   if(drop&&u.pathname==='/action'&&status===200){drop=false;return route.abort()}
   return route.fulfill({status,json})
 })
 await p.goto('https://127.0.0.1:4181/')
 await work(p)
 assert.deepEqual(errors,[])
}finally{await browser.close()}
}
