// Screenshots of the opening dialog on the isolated emulator book. Synthetic values only.
import {fs,sku,source} from './intake-fixture.mjs'
import {localBrowser} from './intake-browser.mjs'
const out=new URL('../logs/',import.meta.url).pathname
const held=[784,785,1470]
const lotBase=source.rows.find((r,i)=>!held.includes(i+2)&&r.C!==sku&&r.A==='Hàng hóa'&&r.Z==='1'&&r.AA==='1'&&!r.AE&&!r.R&&!r.U&&r.S==='1'&&r.W==='1'&&
  r.Q?.toLowerCase()==='chai'&&source.rows.filter(c=>c.R===r.C).length===1)
try{
 await localBrowser({},async p=>{
  const cached=await p.locator('nav [data-do=route][data-key=goods]').first().evaluateHandle(b=>{b.click();return document.querySelector('#find')})
  await p.waitForFunction(input=>input&&!input.isConnected,cached)
  await p.waitForSelector('.kvrow')
  await p.fill('#find',lotBase.C)
  await p.locator('.kvrow').first().click()
  await p.waitForSelector('.intakePanel')
  await p.screenshot({path:out+'shot-detail-1366.png'})
  await p.getByText('Ghi tồn đầu kỳ').click()
  await p.locator('dialog .openingLine').nth(0).locator('[name=unit]').selectOption('thùng')
  for(const [n,v] of Object.entries({qty:'2',cost:'3000000',lot:'L1',expiry:'2099-01-01'}))await p.locator('dialog .openingLine').nth(0).locator('[name='+n+']').fill(v)
  await p.click('#addLot')
  await p.screenshot({path:out+'shot-opening-1366.png'})
  await p.setViewportSize({width:390,height:844})
  await p.waitForTimeout(400)
  await p.screenshot({path:out+'shot-opening-390.png'})
 })
}finally{await fs.terminate()}
console.log('shots saved')
