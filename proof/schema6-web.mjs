// Browser checks for schema-6 Web screens: cash categories, cash form,
// staff profiles, timesheet, payroll, profit and loss and self clock-in.
// Runs against an in-memory book; screenshots go to SHOTS (default /tmp).
import {seed} from './sales.mjs'
import {serve} from '../cloud/server.js'
import {Database} from '../cloud/core/database.js'
import {signIn,bootstrap,updateUser} from '../cloud/core/auth.js'
import {persist} from '../model.mjs'
import {gzipSync} from 'node:zlib'
import {randomUUID,createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'

const shots=process.env.SHOTS||'/tmp'
const body=gzipSync(JSON.stringify({headers:Object.fromEntries(Array.from({length:71},(_,i)=>[i===0?'C':i===1?'K':i,i===1?'Giá vốn':'field'])),rows:Array.from({length:5301},(_,i)=>({C:'P'+i,E:'Demo',K:'1'}))}))
const snap={body,hash:createHash('sha256').update(body).digest('hex')}
const store=new Map([['catalog/kv15122026',snap]])
function doc(path){return {path,id:path.split('/').at(-1),get:async()=>({exists:store.has(path),get:k=>store.get(path)[k],data:()=>store.get(path),id:path.split('/').at(-1)}),collection:k=>({doc:id=>doc(path+'/'+k+'/'+id)})}}
const tx={get:r=>r.get(),getAll:(...refs)=>Promise.all(refs.map(r=>r.get())),set:(r,v)=>store.set(r.path,v),delete:r=>store.delete(r.path)}
const db={doc,projectId:'kiotviet-thaison',runTransaction:f=>f(tx)}
const sql=new Database(':memory:'),password=randomUUID()
const token=await signIn(sql,{login:'giamdoc',password,code:bootstrap(sql),name:'Giám đốc'},true)
await updateUser(sql,token,{mode:'create',login:'cashier',name:'Lan Thu Ngân',password,role:'cashier',scope:['A'],active:true,rev:0})
seed(sql,token)
// Seed a past-month sale so the Web "Kỳ đã chốt" page can close and view a real archived invoice!
const {Store}=await import('../cloud/core/store.js')
const st=new Store(sql),ep=sql.one('select epoch from meta').epoch
const past=((d)=>{const y=d.getUTCFullYear(),m=d.getUTCMonth();return m===0?(y-1)+'-12':y+'-'+String(m).padStart(2,'0')})(new Date(Date.now()+25200000))
const pastIso=new Date(Date.parse(past+'-15T10:00:00+07:00')).toISOString()
const pastSale=st.commit(token,{type:'sell',warehouse:'A',epoch:ep,key:randomUUID(),customer:'retail',lines:[{sku:'TEST1',unit:'kg',qty:1}],total:25000,paid:25000,bank:0,card:0})
sql.run('UPDATE events SET time=?',pastIso)
sql.run('UPDATE documents SET settled=? WHERE settled IS NOT NULL',pastIso)
persist(sql,tx,doc('thaiSon/production'),{revision:0,hashes:{}},new Map())
sql.close()
Object.assign(process.env,{GCLOUD_PROJECT:db.projectId,K_SERVICE:'thaisonproduction',FUNCTION_TARGET:'thaiSonProduction'})
const site='https://phanbonthaison.web.app'
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',args:['--disable-background-networking']})
async function open(login,viewport={width:1366,height:860}){
 const p=await browser.newPage({viewport}),errors=[]
 p.on('pageerror',e=>{errors.push(e.message);console.log('pageerror',e.message)})
 p.setDefaultTimeout(6000)
 let cookie=''
 await p.route('**/*',async route=>{
   const req=route.request(),u=new URL(req.url())
   if(u.origin!==site)return route.abort()
   if(u.pathname==='/'||/\.(css|js|png)$/.test(u.pathname))return route.fulfill({path:'../public/'+(u.pathname.slice(1)||'index.html')})
   let status=200,json
   await serve({method:req.method(),path:u.pathname,body:req.postDataJSON(),rawBody:Buffer.from(req.postData()||''),headers:{...req.headers(),cookie}},{
     set(k,v){if(k==='Set-Cookie')cookie=v.split(';')[0]},status(n){status=n;return this},json(v){json=v}},db)
   if(process.env.TRACE)console.log('route',u.pathname,status,req.postDataJSON()?.type??'',req.postDataJSON()?.op??'',json?.error??'')
   return route.fulfill({status,json})
 })
 await p.goto(site)
 await p.fill('[name=login]',login)
 await p.fill('[name=current]',password)
 await Promise.all([p.waitForResponse(r=>r.url()===site+'/workspace'&&r.status()===200),p.click('#login button.checkout')])
 await p.waitForSelector('.mast')
 return {p,errors}
}
async function route(p,key){
 const ready=p.waitForResponse(r=>r.url()===site+'/workspace')
 await p.locator('[data-do=route][data-key="'+key+'"]').evaluate(b=>b.click())
 await (await ready).finished()
 await p.waitForFunction(k=>document.querySelector('main').classList.contains(k+'Page'),key.split(':')[0])
}
async function submit(p,expect=200){
 const sent=p.waitForResponse(r=>r.url()===site+'/action')
 const reload=p.waitForResponse(r=>r.url()===site+'/workspace')
 await p.locator('dialog form').evaluate(f=>f.requestSubmit())
 const r=await sent
 assert.equal(r.status(),expect,JSON.stringify(await r.json()))
 await (await reload).finished()
 await p.waitForTimeout(50)
 return r.request().postDataJSON()
}
const click=async(p,sel)=>{await p.locator(sel).first().evaluate(b=>b.click())}
try{
 const {p,errors}=await open('giamdoc')
 // Cash categories in settings.
 await route(p,'list:cashType')
 assert.equal(await p.locator('section.sheet table tbody tr').count(),13)
 await click(p,'[data-do=edit].primary')
 await p.fill('dialog [name=name]','Phí ngân hàng')
 await p.selectOption('dialog [name=pnl]','operating')
 assert.equal((await submit(p)).type,'cashType')
 await p.locator('section.sheet td',{hasText:'Phí ngân hàng'}).waitFor()
 await p.screenshot({path:shots+'/ts6-cash-types.png'})
 // Cash receipt or payment with a category.
 await route(p,'cashbook')
 await click(p,'main [data-do=cash]')
 await p.selectOption('dialog [name=category]','RENT')
 await p.fill('dialog [name=paid]','3.000.000')
 await p.fill('dialog [name=reason]','Thuê kho tháng 12')
 await p.screenshot({path:shots+'/ts6-cash-form.png'})
 const cash=await submit(p)
 assert.deepEqual([cash.type,cash.direction,cash.category,cash.paid],['cash','out','RENT',3000000])
 await p.locator('main',{hasText:'Tiền thuê mặt bằng'}).first().waitFor()
 // Staff profile with group commission.
 await route(p,'staff')
 await click(p,'[data-do=staffEdit].primary')
 await p.fill('dialog [name=name]','Lan Thu Ngân')
 await p.selectOption('dialog [name=login]','cashier')
 await p.fill('dialog [name=rate]','6.500.000')
 await p.fill('dialog [name=allowance]','500.000')
 await p.fill('dialog [name=commission]','1')
 await p.fill('dialog [name=groups]','Test 1,5')
 await p.screenshot({path:shots+'/ts6-staff-form.png'})
 const staff=await submit(p)
 assert.deepEqual(staff.commission,{rate:100,groups:{Test:150}})
 await p.locator('section.sheet td',{hasText:'Lan Thu Ngân'}).first().waitFor()
 await p.screenshot({path:shots+'/ts6-staff.png'})
 // Timesheet: record a session on behalf of the employee, then approve.
 await click(p,'[data-do=staffTab][data-key=time]')
 await click(p,'[data-do=attAdd]')
 // Use an earlier day so today's self clock-in cannot overlap the manual shift.
 const today=await p.locator('dialog [name=day]').inputValue()
 const prior=new Date(Date.parse(today+'T00:00:00Z')-86400000).toISOString().slice(0,10)
 await p.fill('dialog [name=day]',prior)
 await p.fill('dialog [name=start]','07:30')
 await p.fill('dialog [name=end]','17:00')
 const added=await submit(p)
 assert.equal(added.op,'add')
 assert(added.start.startsWith(prior))
 if(prior.slice(0,7)!==today.slice(0,7)){
   await p.fill('#staffMonth',prior.slice(0,7))
   await p.locator('#staffMonth').dispatchEvent('change')
 }
 await p.locator('section.sheet td',{hasText:'Đã duyệt'}).first().waitFor()
 await p.screenshot({path:shots+'/ts6-timesheet.png'})
 if(prior.slice(0,7)!==today.slice(0,7)){
   await p.fill('#staffMonth',today.slice(0,7))
   await p.locator('#staffMonth').dispatchEvent('change')
 }
 // Payroll draft and an advance payment.
 await click(p,'[data-do=staffTab][data-key=pay]')
 await click(p,'[data-do=payDraft]')
 assert.equal((await submit(p)).op,'draft')
 await p.locator('section.sheet td',{hasText:'Lan Thu Ngân'}).first().waitFor()
 await click(p,'[data-do=payPay]')
 await p.fill('dialog [name=paid]','500.000')
 const paid=await submit(p)
 assert.deepEqual([paid.op,paid.paid,paid.method],['pay',500000,'cash'])
 await p.screenshot({path:shots+'/ts6-payroll.png'})
 // Profit and loss sheet.
 await route(p,'report')
 await click(p,'[data-do=sheet][data-key="Lãi lỗ"]')
 await p.locator('section.sheet td',{hasText:'Lợi nhuận thuần'}).waitFor()
 await p.screenshot({path:shots+'/ts6-profit-loss.png',fullPage:true})
 const text=await p.locator('main').innerText()
 assert(text.includes('Chi phí: Tiền thuê mặt bằng'),text.slice(0,800))
 // Shop details, transfer account and a K80 sale layout.
 await route(p,'printing')
 await click(p,'[data-do=shopEdit]')
 await p.fill('dialog [name=name]','Cửa hàng Thái Sơn')
 await p.fill('dialog [name=address]','Ấp Bình Hòa, xã Tân Phú')
 await p.fill('dialog [name=phone]','0909 123 456')
 assert.equal((await submit(p)).name,'shop')
 await click(p,'[data-do=bankEdit][data-key="0"]')
 await p.selectOption('dialog [name=bin]','970436')
 await p.fill('dialog [name=account]','0123456789')
 await p.fill('dialog [name=holder]','CONG TY THAI SON')
 const bank=await submit(p)
 assert.deepEqual(bank.value,{bin:'970436',account:'0123456789',holder:'CONG TY THAI SON',active:true})
 await p.selectOption('#printPaper','K80')
 await p.locator('[data-block=signatures]').waitFor()
 await p.uncheck('[data-block=logo]')
 await p.fill('#layoutForm [name=footer]','Hàng đã mua miễn đổi trả sau 7 ngày')
 await p.locator('.slipPreview .slipFooter',{hasText:'miễn đổi trả'}).waitFor()
 assert.equal(await p.locator('.slipPreview .slipLogo').count(),0)
 assert.equal(await p.locator('.slipPreview svg.qr').count(),1)
 await p.screenshot({path:shots+'/ts6-print-designer.png',fullPage:true})
 await click(p,'[data-do=layoutSave]')
 const layout=await submit(p)
 assert.equal(layout.name,'print:sale:K80')
 assert.equal(layout.value.blocks.find(b=>b.id==='logo').on,false)
 // Checkout by transfer shows the VietQR code.
 await click(p,'[data-do=route][data-key=sale],[data-do=page][data-key=sale]')
 await p.waitForSelector('#products .product')
 await p.locator('#products .product').first().click()
 await p.click('[data-do=checkout]:visible')
 await p.click('dialog [data-method=bank]')
 await p.locator('#payInfo .payQr svg').waitFor()
 await p.screenshot({path:shots+'/ts6-checkout-qr.png'})
 const sold=p.waitForResponse(r=>r.url()===site+'/action')
 await p.click('dialog button.checkout')
 assert.equal((await sold).status(),200)
 await p.waitForFunction(()=>!document.querySelector('#cart [data-qty]'))
 await p.waitForTimeout(300)
 // Printed slip from the cash book, on A5 and K80.
 await click(p,'[data-do=page][data-key=overview],[data-do=toOffice]')
 await p.waitForSelector('nav [data-do=route]')
 await route(p,'cashbook')
 await click(p,'main [data-do=printCash]')
 await p.locator('dialog .slip').waitFor()
 await p.selectOption('#slipPaper','A5')
 await p.locator('dialog .slip.paperA5').waitFor()
 await p.screenshot({path:shots+'/ts6-slip-cash-a5.png'})
 await click(p,'[data-do=close]')
 await route(p,'orders')
 await click(p,'main [data-do=detail]')
 await p.locator('dialog .slip').waitFor()
 await p.selectOption('#slipPaper','K80')
 await p.locator('dialog .slip.paperK80 .slipFooter',{hasText:'miễn đổi trả'}).waitFor()
 assert.equal(await p.locator('dialog .slip .slipLogo').count(),0)
 await p.screenshot({path:shots+'/ts6-slip-sale-k80.png'})
 await p.selectOption('#slipPaper','A4')
 await p.locator('dialog .slip.paperA4 .slipTable').waitFor()
 await p.screenshot({path:shots+'/ts6-slip-sale-a4.png'})
 await click(p,'[data-do=close]')
 // Close the past month on the "Kỳ đã chốt" page, open its archive, and reprint the archived invoice!
 await route(p,'staff')
 await click(p,'[data-do=staffTab][data-key=pay]')
 await p.fill('#staffMonth',past)
 await p.locator('#staffMonth').dispatchEvent('change')
 await click(p,'[data-do=payDraft]')
 await submit(p)
 await click(p,'[data-do=payFinal]')
 await submit(p)
 await route(p,'periods')
 await p.locator('[data-do=closePeriod]').waitFor()
 await click(p,'[data-do=closePeriod]')
 assert.equal((await submit(p)).type,'closePeriod')
 await p.locator('[data-do=openArchive][data-key="'+past+'"]').waitFor()
 const archLoaded=p.waitForResponse(r=>r.url()===site+'/archive'&&r.status()===200)
 await click(p,'[data-do=openArchive][data-key="'+past+'"]')
 await (await archLoaded).finished()
 await p.locator('[data-do=archOrder][data-key="'+pastSale.id+'"]').waitFor()
 await p.screenshot({path:shots+'/ts6-periods.png',fullPage:true})
 await click(p,'[data-do=archOrder][data-key="'+pastSale.id+'"]')
 await p.locator('dialog .slip').waitFor()
 await p.screenshot({path:shots+'/ts6-archive-slip.png'})
 await click(p,'[data-do=close]')
 assert.deepEqual(errors,[])
 await p.close()
 // The linked cashier clocks in from the header.
 const c=await open('cashier',{width:390,height:844})
 await c.p.locator('[data-do=clock]').first().waitFor({state:'attached'})
 await c.p.waitForTimeout(300)
 await click(c.p,'[data-do=clock]')
 await c.p.locator('dialog[open]').waitFor()
 assert.equal((await submit(c.p)).op,'in')
 await c.p.locator('[data-do=clock]',{hasText:'Chấm ra'}).first().waitFor()
 await c.p.screenshot({path:shots+'/ts6-clock-mobile.png'})
 assert.deepEqual(c.errors,[])
 console.log('PASS schema 6 web: cash types, cash form, staff, timesheet, payroll, profit and loss, print layouts, VietQR, clock-in')
}finally{await browser.close()}
