import {fs,state,sku,assert,source} from './intake-fixture.mjs'
import {localBrowser} from './intake-browser.mjs'
const preview=process.argv.includes('--preview')
try{
 await localBrowser({preview,drop:!preview},async p=>{
 // Navigation paints cached state first. Wait for the authoritative repaint.
 const cached=await p.locator('nav [data-do=route][data-key=goods]').first().evaluateHandle(b=>{
   b.click()
   return document.querySelector('#find')
 })
 await p.waitForFunction(input=>input&&!input.isConnected,cached)
 await p.waitForSelector('.kvrow')
 if(preview){
   console.log('Local emulator only. Close the window to finish.')
   await p.waitForEvent('close',{timeout:0})
 }else{
   const open=async code=>{
     await p.fill('#find',code)
     const index=await p.locator('.kvrow small').evaluateAll((nodes,code)=>nodes.findIndex(n=>n.textContent.split(' · ')[0]===code),code)
     assert(index>=0)
     const detail=p.waitForRequest(r=>r.url().endsWith('/detail'))
     await p.locator('.kvrow').nth(index).click()
     assert((await detail).postDataJSON().code===code)
     await p.waitForSelector('.kvinfo strong')
   }
   // Fractional KiotViet costs read without trailing zeros.
   const fractional=source.rows.find(r=>r.K==='190310.4000')
   await open(fractional.C)
   await p.locator('.kvinfo strong',{hasText:/^190\.310,4$/}).waitFor()
   assert.equal(await p.locator('.kvinfo strong',{hasText:'190.310,4000'}).count(),0)
   await p.click('dialog .kvbar button')
   await open(source.rows[782].C)
   assert.equal(await p.getByText('Nhập hàng tại kho A').count(),0)
   await p.click('dialog .kvbar button')
   const child=source.rows.find(r=>r.R&&r.AA==='1')
   await open(child.C)
   await p.getByText('Mở mã cơ bản').click()
   assert.equal(await p.inputValue('#find'),child.R)
   const missing=source.rows.find((r,i)=>!r.Q&&r.AA==='1'&&![784,785,1470].includes(i+2))
   await open(missing.C)
   await p.getByText('Nhập hàng tại kho A').click()
   assert.equal(await p.inputValue('dialog [name=baseUnit]'),'')
   await p.selectOption('dialog [name=baseUnit]','bao')
   assert.equal(await p.inputValue('dialog [name=kg]'),'')
   await p.click('dialog [data-do=cancelForm]')
   await open(sku)
   await p.getByText('Nhập hàng tại kho A').click()
   for(const width of [1366,390]){
     await p.setViewportSize({width,height:844})
     assert(await p.locator('dialog').evaluate(el=>el.scrollWidth<=el.clientWidth+1&&el.getBoundingClientRect().right<=innerWidth))
   }
   assert.equal(await p.inputValue('dialog [name=supplier]'),'')
   await p.selectOption('dialog [name=supplier]','TEST')
   const suggested=Math.round(Number(source.rows.find(r=>r.C===sku).J))
   assert.equal(await p.inputValue('dialog [name=price]'),suggested>0?suggested.toLocaleString('vi-VN'):'')
   await p.locator('dialog [name=price]').fill('25000')
   for(const [name,value] of Object.entries({qty:'3',cost:'12000',lot:'TEST',expiry:'2099-01-01',paid:'10000'})){
     const el=p.locator('dialog [name='+name+']')
     assert.equal(await el.inputValue(),'')
     await el.fill(value)
   }
   await p.locator('#bill').filter({hasText:'26.000'}).waitFor()
   await p.click('dialog button.checkout')
   await p.click('[data-do=retry]')
   await p.waitForSelector('dialog',{state:'hidden'})
   const after=await state()
   assert.equal(after.purchases.length,1)
   assert.equal(after.stock.A[sku],3)
   // Opening balance in two lots, one by conversion unit and one expired.
   const held=[784,785,1470]
   const lotBase=source.rows.find((r,i)=>!held.includes(i+2)&&r.C!==sku&&r.A==='Hàng hóa'&&r.Z==='1'&&r.AA==='1'&&!r.AE&&!r.R&&!r.U&&r.S==='1'&&r.W==='1'&&
     r.Q?.toLowerCase()==='chai'&&source.rows.filter(c=>c.R===r.C).length===1&&source.rows.find(c=>c.R===r.C).Q.toLowerCase()==='thùng')
   const factor=Number(source.rows.find(c=>c.R===lotBase.C).S)
   await p.setViewportSize({width:1366,height:860})
   await open(lotBase.C)
   await p.getByText('Ghi tồn đầu kỳ').click()
   await p.locator('dialog [name=price]').fill('131000')
   await p.locator('dialog .openingLine').nth(0).locator('[name=unit]').selectOption('thùng')
   for(const [name,value] of Object.entries({qty:'2',cost:'3000000',lot:'L1',expiry:'2099-01-01'}))await p.locator('dialog .openingLine').nth(0).locator('[name='+name+']').fill(value)
   await p.click('#addLot')
   for(const [name,value] of Object.entries({qty:'5',cost:'125000',lot:'L2',expiry:'2020-01-01'}))await p.locator('dialog .openingLine').nth(1).locator('[name='+name+']').fill(value)
   await p.locator('#openingTotal').filter({hasText:'6.625.000'}).waitFor()
   await p.setViewportSize({width:390,height:844})
   assert(await p.locator('dialog').evaluate(el=>el.scrollWidth<=el.clientWidth+1&&el.getBoundingClientRect().right<=innerWidth))
   await p.click('dialog button.checkout')
   await p.waitForSelector('dialog',{state:'hidden'})
   const opened=await state()
   assert.equal(opened.stock.A[lotBase.C],2*factor+5)
   assert.deepEqual(opened.products.find(x=>x.sku===lotBase.C).units,{'thùng':factor})
   assert.equal(opened.events.filter(e=>e.type==='stockOpening').length,1)
   // A second opening is no longer offered once the product has a stock row.
   await p.setViewportSize({width:1366,height:860})
   const stale=await p.locator('nav [data-do=route][data-key=goods]').first().evaluateHandle(b=>{
     b.click()
     return document.querySelector('#find')
   })
   await p.waitForFunction(input=>input&&!input.isConnected,stale)
   await p.waitForSelector('.kvrow')
   await open(lotBase.C)
   assert.equal(await p.getByText('Ghi tồn đầu kỳ').count(),0)
   console.log('PASS Chrome intake 1366/390, conversion, protected row, lost response + retry, opening lots by unit')
 }
 })
}finally{await fs.terminate()}
