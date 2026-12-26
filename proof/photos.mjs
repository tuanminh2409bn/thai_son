import {browser} from '../preview/chrome.mjs'
import {photos,version} from '../cloud/photos.js'
import {host} from '../cloud/r2.js'
import assert from 'node:assert/strict'
import path from 'node:path'
import config from '../firebase.json' with {type:'json'}
const code=Object.keys(photos).find(k=>photos[k].length===5)
const errors=[],hits=[]
const csp=config.hosting.headers[0].headers.find(x=>x.key==='Content-Security-Policy').value
try{
 const p=await browser.newPage({viewport:{width:390,height:844}})
 p.setDefaultTimeout(4500)
 p.on('pageerror',e=>errors.push(e.name))
 let fail=false
 await p.route('**/*',route=>{
  const u=new URL(route.request().url())
  if(u.hostname===host){
   const key=path.basename(u.pathname)
   assert(photos[code].includes(key.split('-')[0]))
   hits.push(key)
   return fail?route.abort():route.fulfill({path:path.resolve('../../anh-01/display',key),headers:{'access-control-allow-origin':'https://local.test'}})
  }
  if(u.origin!=='https://local.test')return route.abort()
  if(u.pathname==='/')return route.fulfill({headers:{'Content-Security-Policy':csp},contentType:'text/html',body:'<meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/style.css"><main id="main"></main><dialog id="dialog"></dialog>'})
  return route.fulfill({path:path.resolve('../public',u.pathname.slice(1))})
 })
 await p.goto('https://local.test/')
 async function render(v,actor){
  await p.evaluate(async({v,code,ids,host,actor})=>{
   const {reference}=await import('/reference.js')
   const {setPhotos}=await import('/photos.js')
   const data={products:[{C:'unknown',E:'Other'},{C:code,E:'Test'}],version:v,photos:{[code]:ids}}
   setPhotos(data,actor,async(_,body)=>Object.fromEntries(body.keys.map(key=>[key,'https://'+host+'/devone-thaison-photos/display/'+key])))
   reference(data,async()=>({headers:{C:'SKU'},row:{C:code}}))
  },{v,code,ids:photos[code],host,actor})
 }
 await render('other','a')
 assert.equal(await p.locator('.kvrow img').count(),0)
 await render(version,'a')
 await p.waitForSelector('.kvrow img[src]')
 await p.fill('#find','Test')
 await p.waitForSelector('.kvrow img[src]')
 await p.locator('.kvrow img').evaluate(img=>img.decode())
 assert.deepEqual(hits,[photos[code][0]+'-144.webp'])
 await p.click('.kvrow')
 await p.waitForSelector('dialog img')
 assert.deepEqual(await p.locator('dialog img').evaluateAll(a=>a.map(i=>i.dataset.photo)),photos[code].map(k=>k+'-960.webp'))
 for(const img of await p.locator('dialog img').all()){
  await img.scrollIntoViewIfNeeded()
  await p.waitForFunction(i=>i.src.startsWith('blob:')&&i.naturalWidth>0,await img.elementHandle())
 }
 assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
 assert.equal(hits.length,6)
 await p.click('dialog button')
 fail=true
 await render(version,'b')
 await p.waitForSelector('.kvrow img',{state:'detached'})
 assert.equal(hits.length,7)
 await p.click('.kvrow:last-child')
 await p.waitForSelector('dialog .kvinfo strong')
 await p.getByText(/Không tải được/).first().waitFor()
 assert.deepEqual(errors,[])
 console.log('PASS private Web: SKU order, version, 5 images, responsive, cache hit, actor isolation, unavailable images')
}finally{await browser.close()}
