import {browser} from '../preview/chrome.mjs'
import assert from 'node:assert/strict'
import {resolve} from 'node:path'
try {
 for(const [origin,label] of [
  ['https://thaison-devone.web.app',null],['https://thaison-devone-uat.web.app',null],['https://kiotviet-thaison--uat-91ii3fmd.web.app',null],
  ['https://phanbonthaison.web.app.invalid',null],['https://phanbonthaison.web.app:444',null],
  ['http://phanbonthaison.web.app',null],['https://phanbonthaison.web.app',''],
  ['http://127.0.0.1:4181','Cục bộ'],['https://localhost:4181','Cục bộ'],['http://[::1]:4181','Cục bộ']]){
  const page=await browser.newPage()
  const requests=[],errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.route('**/*',route=>{
   const req=route.request(),u=new URL(req.url())
   if(u.origin!==origin)return route.abort()
   if(['fetch','xhr'].includes(req.resourceType())){
    requests.push(u.pathname)
    return route.fulfill({json:{setup:false}})
   }
   return route.fulfill({path:resolve('public',u.pathname==='/'?'index.html':u.pathname.slice(1))})
  })
  await page.goto(origin)
  if(label!==null){
   await page.locator('#login').waitFor({timeout:4000})
   const text=await page.locator('.login-panel').innerText()
   if(label)assert(text.includes(label))
   else{
    assert(!/production/i.test(text),'login screen must not show dev wording')
    assert(!/Dùng tài khoản/i.test(text),'login screen must not show instructional note')
    assert(!/dev\.?one/i.test(text),'login screen must not mention DEV.ONE')
   }
   assert.deepEqual(requests,['/status'])
   assert.deepEqual(errors,[])
  }else{
   assert.deepEqual(requests,[])
   assert.equal(await page.locator('input').count(),0)
   assert.match(await page.locator('#main').innerText(),/Địa chỉ truy cập không hợp lệ/)
  }
  await page.close()
  console.log('PASS',origin)
 }
} finally {await browser.close()}
