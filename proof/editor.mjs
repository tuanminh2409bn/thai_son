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
 await p.evaluate(async({code,version,ids,host})=>{
  const {reference}=await import('/reference.js')
  const {setPhotos}=await import('/photos.js')
  const data={products:[{C:code,E:'Test'}],version,photos:{}}
  setPhotos(data,'a',async(_,body)=>Object.fromEntries(body.keys.map(key=>[key,'https://'+host+'/devone-thaison-photos/display/'+key])))
  const canvas=document.createElement('canvas')
  canvas.width=640;canvas.height=480
  navigator.mediaDevices.getUserMedia=async()=>{
   const stream=canvas.captureStream()
   window.track=stream.getTracks()[0]
   requestAnimationFrame(()=>canvas.getContext('2d').fillRect(0,0,160,160))
   return stream
  }
  window.posts=[]
  let album={editable:true,ids:[],rev:0}
  reference(data,async(path,body)=>{
   if(path==='/detail')return {row:{C:code},headers:{C:'SKU'},album}
   window.posts.push([path,body])
   if(body.code!==code||body.rev!==album.rev||body.version!==version)throw Error()
   if(window.stale)throw Object.assign(Error('Mở lại sản phẩm'),{status:409})
   album={editable:true,rev:album.rev+1,ids:body.cover?[body.cover,ids[0]]:ids.slice(0,album.rev+1)}
   return album
  })
 },{code,version,ids:photos[code],host})
 await p.click('.kvrow')
 await p.click('[data-cam]')
 await p.waitForFunction(()=>document.querySelector('video')?.videoWidth)
 await p.click('[data-snap]')
 await p.waitForSelector('[data-save]')
 assert(await p.evaluate(()=>window.track.readyState==='ended'))
 await p.click('[data-cancel]')
 assert.equal(await p.evaluate(()=>window.posts.length),0)
 const input='dialog input[type=file]'
 await p.setInputFiles(input,{name:'bad.png',mimeType:'image/png',buffer:Buffer.from('bad')})
 await p.getByText(/Chọn ảnh JPEG/).waitFor()
 const sharp=(await import('../cloud/node_modules/sharp/dist/index.mjs')).default
 for(const background of ['blue','red']){
  const buffer=await sharp({create:{width:120,height:120,channels:3,background}}).png().toBuffer()
  await p.setInputFiles(input,{name:'ok.png',mimeType:'image/png',buffer})
  await p.click('[data-save]')
  await p.getByText('Đã thêm ảnh.').waitFor()
 }
 assert(await p.evaluate(()=>window.posts.every(([path,b])=>path==='/photo-edit'&&b.image.startsWith('/9j/'))))
 await p.click('.photoTiles button')
 await p.getByText('Đã đổi ảnh đại diện.').waitFor()
 assert.equal(await p.locator('.kvrow img').getAttribute('data-photo'),photos[code][1]+'-144.webp')
 assert(await p.evaluate(()=>document.querySelector('dialog').scrollWidth<=document.querySelector('dialog').clientWidth))
 await p.evaluate(()=>window.stale=true)
 await p.click('.photoTiles button')
 await p.getByText('Mở lại sản phẩm').waitFor()
 assert(await p.isDisabled('.photoTiles button'))
 await p.click('dialog .kvbar button')
 await p.click('.kvrow')
 await p.waitForSelector('.photoTiles img')
 assert.equal(await p.locator('.photoTiles img').first().getAttribute('data-photo'),photos[code][1]+'-960.webp')
 assert.deepEqual(errors,[])
 console.log('PASS Web camera preview cancel, stop, invalid, save, cover, conflict, reopen')
}finally{await browser.close()}
