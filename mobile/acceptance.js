// Companion to smoke.js. Each target gets a separate throwaway ledger.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {once} from 'node:events'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {iPhone,runIntegration} from './iphone.js'
import {Database} from '../database.js'
import {createApp} from '../server.js'
import {bootstrap,signIn,updateUser} from '../auth.js'
import {Store} from '../store.js'
import {reportData} from '../public/reports.js'

const phone=iPhone()
const device=process.argv[2]==='--android-device'
const serial=device?execFileSync('adb',['get-serialno'],{encoding:'utf8'}).trim():phone?.serial??process.argv[2]
if(device){
  assert.ok(serial && serial!=='unknown' && !serial.startsWith('emulator-'),'Kết nối đúng một máy Android thử.')
  const prop=name=>execFileSync('adb',['-s',serial,'shell','getprop',name],{encoding:'utf8'}).trim()
  assert.ok(prop('ro.kernel.qemu')!=='1' && prop('ro.boot.qemu')!=='1','Cần máy Android thật.')
}
const android=device||/^emulator-\d+$/.test(serial)
if(!android&&!phone){
  const list=JSON.parse(execFileSync('xcrun',['simctl','list','devices','booted','-j']))
  assert.ok(Object.values(list.devices).flat().some(d=>d.udid===serial))
}
const db=new Database(':memory:')
const server=createApp({database:db})
const dir=mkdtempSync(tmpdir()+'/thai-son-matrix-')
try {
  const password=randomUUID()
  const token=await signIn(db,{login:'owner',name:'Chủ sổ thử',password,code:bootstrap(db)},true)
  db.run("INSERT INTO warehouses(id,name,branch) VALUES('B','Kho B',2)")
  for(const role of ['admin','keeper','cashier','finance']){
    await updateUser(db,token,{mode:'create',login:role,name:role,password,role,scope:role==='admin'?[]:['A'],active:true,rev:0})
  }
  for(const [sku,price] of [['X',500000],['Y',570000],['Z',100000]]){
    db.run("INSERT INTO products(sku,name,category,brand,unit,kg,price,cost,low) VALUES(?,?,'NPK','','bao',50,?,1,5)",sku,sku,price)
    db.run("INSERT INTO stock VALUES('A',?,?),('B',?,500)",sku,sku==='Y'?0:5000,sku)
  }
  for(const id of ['KH','LATE','LIMIT'])db.run("INSERT INTO partners(kind,id,name) VALUES('customer',?,?)",id,id)
  db.run("INSERT INTO partners(kind,id,name) VALUES('supplier','N1','N1')")
  const book=new Store(db)
  const epoch=book.view(token).epoch
  const post=data=>book.commit(token,{epoch,key:randomUUID(),warehouse:'A',...data}).id
  post({type:'purchase',sku:'Y',qty:20,lot:'LO-B',cost:100000,supplier:'N1',paid:0})
  for(const customer of ['LIMIT','LATE'])post({type:'creditRule',customer,active:true,rev:0,days:30,limit:customer==='LIMIT'?500000:5000000})
  const late=post({type:'sell',customer:'LATE',lines:[{sku:'X',qty:1}],paid:0,total:500000})
  db.run("UPDATE events SET details=json_set(details,'$.dueDate','2020-01-01') WHERE id=?",late)
  // Two real postings one second apart on either side of midnight in Vietnam.
  const prior=post({warehouse:'B',type:'sell',lines:[{sku:'Z',qty:1}],customer:'KH',total:100000,paid:60000})
  const reversal=post({warehouse:'B',type:'return',ref:prior,refund:60000,due:40000,before:0})
  db.run('UPDATE events SET time=? WHERE id=?','2025-01-31T16:59:59Z',prior)
  db.run('UPDATE events SET time=? WHERE id=?','2025-01-31T17:00:00Z',reversal)
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const port='tcp:'+server.address().port
  const file=dir+'/settings.json'
  writeFileSync(file,JSON.stringify({THAI_SON_URL:'http://127.0.0.1:'+server.address().port,SAMPLE:password,TEST_USB:phone?.ticket??''}),{mode:0o600})
  const reverse=(...args)=>execFileSync('adb',['-s',serial,'reverse',...args])
  if(android)reverse('--no-rebind',port,port)
  try {
    await runIntegration('ledger',serial,file,phone,server.address().port)
  } finally { if(android)reverse('--remove',port) }
  const response=await fetch('http://127.0.0.1:'+server.address().port+'/state',{headers:{cookie:'ts_p0='+token}})
  assert.equal(response.status,200)
  const state=await response.json()
  const cod=state.delivery.find(d=>d.run==='COD-01')
  assert.deepEqual([cod.stage,cod.due,cod.settled],[2,300000,700000])
  const back=state.delivery.find(d=>d.stage===6)
  assert.deepEqual([back.due,back.run,state.stock.A.Y],[0,'TS-01',20])
  assert.equal(state.events.filter(e=>e.type==='return'&&e.ref===back.id&&e.amount===-140000).length,1)
  assert.equal(state.batches.filter(b=>b.warehouse==='A'&&b.sku==='Y'&&b.lot==='LO-B').reduce((n,b)=>n+b.amount,0),1000)
  assert.equal(state.events.filter(e=>e.type==='stockDecision'&&e.decision==='approve').length,3)
  const january=reportData(state,'B','2025-01-31','2025-01-31')
  const february=reportData(state,'B','2025-02-01','2025-02-01')
  assert.deepEqual([january.revenue,january.cash,february.revenue,february.cash],[100000,60000,-100000,-60000])
  assert.equal(state.stock.A.Z,25)
  console.log('Web · hai ngày VN, doanh thu +100000 / -100000, thu trừ chi +60000 / -60000.')
  console.log('Web · COD 700000, nợ 300000, nhập lại 2 bao LO-B, hoàn 140000, 3 phiếu đã duyệt.')
}finally {
  server.close()
  db.close()
  rmSync(dir,{recursive:true})
}
