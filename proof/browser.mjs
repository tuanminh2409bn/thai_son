import {host} from '../cloud/r2.js'
import {photos} from '../cloud/photos.js'
import {seed} from './sales.mjs'
import {serve,decode} from '../cloud/server.js'
import {Database} from '../cloud/core/database.js'
import {signIn,bootstrap,updateUser} from '../cloud/core/auth.js'
import {persist} from '../model.mjs'
import {gzipSync} from 'node:zlib'
import {randomUUID,createHash} from 'node:crypto'
import assert from 'node:assert/strict'
const body=gzipSync(JSON.stringify({headers:Object.fromEntries(Array.from({length:71},(_,i)=>[i===0?'C':i===1?'K':i,i===1?'Giá vốn':'field'])),rows:Array.from({length:5301},(_,i)=>({C:'P'+i,E:'Demo',K:'123.45',L:'-0.05'}))}))
const snap={body,hash:createHash('sha256').update(body).digest('hex')}
assert.throws(()=>decode({...snap,hash:'bad'}))
const store=new Map([['catalog/kv15122026',snap]])
function doc(path){return {path,id:path.split('/').at(-1),get:async()=>({exists:store.has(path),get:k=>store.get(path)[k],data:()=>store.get(path),id:path.split('/').at(-1)}),collection:k=>({doc:id=>doc(path+'/'+k+'/'+id)})}}
const tx={get:r=>r.get(),getAll:(...refs)=>Promise.all(refs.map(r=>r.get())),set:(r,v)=>store.set(r.path,v),delete:r=>store.delete(r.path)}
const db={doc,projectId:'kiotviet-thaison',runTransaction:f=>f(tx)}
const sql=new Database(':memory:'),password=randomUUID()
const token=await signIn(sql,{login:'giamdoc',password,code:bootstrap(sql),name:'Director'},true)
await updateUser(sql,token,{mode:'create',login:'finance',name:'Finance',password,role:'finance',scope:['A'],active:true,rev:0})
const fin=await signIn(sql,{login:'finance',password})
for(const role of ['keeper','cashier'])await updateUser(sql,token,{mode:'create',login:role,name:role,password,role,scope:['A'],active:true,rev:0})
seed(sql,token)
persist(sql,tx,doc('thaiSon/production'),{revision:0,hashes:{}},new Map())
sql.close()
Object.assign(process.env,{GCLOUD_PROJECT:db.projectId,K_SERVICE:'thaisonproduction',FUNCTION_TARGET:'thaiSonProduction'})
import {chromium} from 'playwright'
import {execFileSync} from 'node:child_process'
const site='https://phanbonthaison.web.app',live=process.argv[2]==='live'
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',args:['--disable-background-networking']})
try{
for(const login of live?['giamdoc']:['giamdoc','cashier','keeper','finance']){
 const p=await browser.newPage({viewport:{width:1366,height:860}}),errors=[]
 p.on('pageerror',e=>{errors.push(e.name);console.log('pageerror',e.name,live?'':e.stack.slice(0,220))})
 p.setDefaultTimeout(live?18000:5000)
 let cookie=''
 await p.route('**/*',async route=>{
 const req=route.request(),u=new URL(req.url())
 if(live&&u.origin==='https://'+host&&req.method()==='GET'&&u.pathname.startsWith('/devone-thaison-photos/display/'))return route.continue()
 if(u.origin!==site)return route.abort()
 if(live){
 if(['/action','/users','/export','/photo-edit'].includes(u.pathname))return route.abort()
 return route.continue()
 }
 if(u.pathname==='/'||/\.(css|js|png)$/.test(u.pathname))return route.fulfill({path:'../public/'+(u.pathname.slice(1)||'index.html')})
 let status=200,json
 await serve({method:req.method(),path:u.pathname,body:req.postDataJSON(),rawBody:Buffer.from(req.postData()||''),headers:{...req.headers(),cookie}},{
 set(k,v){if(k==='Set-Cookie')cookie=v.split(';')[0]},status(n){status=n;return this},json(v){json=v}},db)
 return route.fulfill({status,json})
 })
 await p.goto(site)
 await p.fill('[name=login]',login)
 await p.fill('[name=current]',live?execFileSync('security',['find-generic-password','-s',process.env.THAISON_KEYCHAIN_SERVICE,'-a','giamdoc','-w'],{encoding:'utf8'}).trim():password)
 await Promise.all([p.waitForResponse(r=>r.url()===site+'/workspace'&&r.status()===200),p.click('#login button.checkout')])
 await p.waitForSelector('.mast')
 async function route(key){
 const ready=p.waitForResponse(r=>r.url()===site+'/workspace')
 await p.locator('[data-do=route][data-key="'+key+'"]').evaluate(b=>b.click())
 await (await ready).finished()
 await p.waitForFunction(k=>document.querySelector('main').classList.contains(k+'Page')||(k==='goods'&&document.querySelector('.kvrow'))||(k==='sale'&&document.querySelector('.pos')),key.split(':')[0])
 }
 if(login==='cashier'){
 await p.click('[data-do=toOffice],[data-do=page][data-key=goods]')
 await p.waitForSelector('.kvrow')
 }
 const keys=await p.locator('nav [data-do=route]').evaluateAll(a=>a.map(b=>b.dataset.key))
 console.log(login,keys.length)
 if(login==='giamdoc')assert.equal(keys.length,30)
 else assert(!keys.includes('list:user'))
 for(const key of [...keys.filter(k=>k!=='sale'),'sale'].filter(k=>keys.includes(k))){
 console.log('opening',key)
 await route(key)
 if(key==='list:user' && !live){
 await p.click('[data-do=edit].primary')
 await p.fill('dialog [name=login]','stafftest')
 await p.fill('dialog [name=name]','Test Staff')
 await p.check('dialog [name=scope][value=A]')
 await p.fill('dialog [name=password]',password)
 const created=p.waitForResponse(r=>r.url()===site+'/users')
 await p.locator('dialog form').evaluate(f=>f.requestSubmit())
 assert.equal((await created).status(),200)
 await p.getByText('Test Staff',{exact:true}).first().waitFor()
 console.log('PASS create form')
 }
 if(key==='list:branch' && !live){
 await p.click('[data-do=edit].primary')
 await p.fill('dialog [name=name]','Chi nhánh Bình Dương')
 const created=p.waitForResponse(r=>r.url()===site+'/action')
 await p.locator('dialog form').evaluate(f=>f.requestSubmit())
 assert.equal((await created).status(),200)
 await p.getByText('Chi nhánh Bình Dương',{exact:true}).first().waitFor()
 console.log('PASS branch create form')
 }
 if(key==='list:warehouse' && !live){
 await p.click('[data-do=edit].primary')
 await p.fill('dialog [name=id]','B')
 await p.fill('dialog [name=name]','Kho Bình Dương')
 await p.selectOption('dialog [name=branch]','3')
 const created=p.waitForResponse(r=>r.url()===site+'/action')
 await p.locator('dialog form').evaluate(f=>f.requestSubmit())
 assert.equal((await created).status(),200)
 await p.locator('section.sheet table td',{hasText:'Kho Bình Dương'}).first().waitFor()
 assert.equal(await p.locator('#where option[value="B"]').count(),1)
 console.log('PASS warehouse create form in dynamic branch')
 }
 if(key==='list:audit' && !live){
 await p.locator('h2',{hasText:'Nhật ký hoạt động'}).waitFor()
 const text=await p.locator('section.sheet table').innerText()
 assert(text.includes('Khởi tạo hệ thống'),'audit should display human-readable setup action')
 assert(text.includes('Tạo tài khoản'),'audit should display human-readable user creation')
 assert(text.includes('Thêm chi nhánh'),'audit should display branch creation')
 assert(text.includes('Thêm kho'),'audit should display warehouse creation')
 assert(!/[{}]/.test(text),'audit must never display raw JSON')
 assert(!/\b(createUser|updateUser|passwordReset|setup|exportFile)\b/.test(text),'audit must not leak internal field names')
 console.log('PASS audit view')
 }
 if(key==='goods'){
 await p.waitForSelector('.kvrow')
 assert.equal(await p.locator('.kvrow').count(),40)
 await p.locator('.kvrow').first().click()
 await p.waitForSelector('.kvinfo strong')
 assert.equal(await p.locator('.kvinfo small').filter({hasText:'Giá vốn'}).count(),login==='giamdoc'?1:0)
 await p.click('dialog .kvbar button')
 if(live){
  const code=Object.keys(photos).find(k=>photos[k].length===5)
  await p.fill('#find',code)
  const sample=p.locator('img[data-photo="'+photos[code][0]+'-144.webp"]').first()
  await sample.scrollIntoViewIfNeeded()
  await p.waitForFunction(img=>img.src.startsWith('blob:')&&img.naturalWidth>0,await sample.elementHandle())
  await sample.click()
  await p.waitForSelector('.photoTiles img')
  assert.equal(await p.locator('dialog [data-cam]').count(),1)
  const gallery=p.locator('.photoTiles img')
  assert.equal(await gallery.count(),5)
  for(const [i,img] of (await gallery.all()).entries()){
   assert.equal(await img.getAttribute('data-photo'),photos[code][i]+'-960.webp')
   await img.scrollIntoViewIfNeeded()
   await p.waitForFunction(el=>el.naturalWidth>0,await img.elementHandle())
  }
  await p.click('dialog .kvbar button')
  console.log('PASS live private thumbnail and five ordered detail photos')
 }
 }
 if(key==='sale'){
 await p.waitForSelector('#products .product')
 assert.equal(await p.locator('#products .product').count(),2)
 if(!live){
 await p.locator('#products .product').first().click()
 await p.waitForSelector('#cart [data-qty]')
 await p.click('[data-do=checkout]:visible')
 const committed=p.waitForResponse(r=>r.url()===site+'/action')
 await p.click('dialog button.checkout')
 const response=await committed
 assert.equal(response.status(),200)
 assert.equal(response.request().postDataJSON().type,'sell')
 await p.waitForFunction(()=>!document.querySelector('#cart [data-qty]'))
 console.log('PASS checkout in isolation',login)
 }
 }
 }
 await Promise.all([p.waitForResponse(r=>r.url()===site+'/logout'&&r.status()===200),p.click('[data-do=logout]')])
 await p.waitForSelector('#login')
 assert.deepEqual(errors,[])
 console.log('PASS',login,keys.length)
 await p.close()
}
}finally{await browser.close()}
