import {iPhone,runIntegration} from './iphone.js'
import {Database} from '../database.js'
import {createApp} from '../server.js'
import {bootstrap,signIn,updateUser} from '../auth.js'
import {randomUUID} from 'node:crypto'
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {execFileSync} from 'node:child_process'
import {once} from 'node:events'

const phone=iPhone()
const db=new Database(':memory:')
const server=createApp({database:db})
try{
 const token=await signIn(db,{login:'web',name:'Web',password:randomUUID(),code:bootstrap(db)},true)
 const password=randomUUID()
 db.run("INSERT INTO warehouses(id,name,branch) VALUES('B','Kho B',2)")
 db.run("INSERT INTO products(sku,name,category,brand,unit,kg,price,cost,low) VALUES('X','X','NPK','','bao',50,500000,1,5)")
 db.run("INSERT INTO stock VALUES('A','X',1000)")
 db.run("INSERT INTO partners(kind,id,name,tier,discount) VALUES('customer','KH','Đại lý','Vàng',5)")
 await updateUser(db,token,{mode:'create',login:'mobile',name:'Mobile',password,role:'cashier',scope:['A'],active:true,rev:0})
 server.listen(0,'127.0.0.1')
 await once(server,'listening')
 const url='http://127.0.0.1:'+server.address().port
 const usb=process.argv[2]==='--usb'
 const device=process.argv[2]==='--android-device'
 const serial=usb||device?execFileSync('adb',[...(usb?['-d']:[]),'get-serialno'],{encoding:'utf8'}).trim():phone?.serial??process.argv[2]
 if(device)assert.ok(serial&&serial!=='unknown'&&!serial.startsWith('emulator-'),'Kết nối đúng một máy Android thử.')
 let id=''
 if(serial){
   const android=usb||device||/^emulator-\d+$/.test(serial)
   if(!android&&!phone){
     const list=JSON.parse(execFileSync('xcrun',['simctl','list','devices','booted','-j']))
     assert.ok(Object.values(list.devices).flat().some(d=>d.udid===serial))
   }
   const folder=mkdtempSync(tmpdir()+'/ts-mobile-')
   const port='tcp:'+server.address().port
   const reverse=action=>execFileSync('adb',['-s',serial,'reverse',...action])
   try{
     if(android)reverse(['--no-rebind',port,port])
     const file=folder+'/test.json'
     writeFileSync(file,JSON.stringify({THAI_SON_URL:url,SAMPLE:password,TEST_USB:phone?.ticket??''}),{mode:0o600})
     await runIntegration('sale',serial,file,phone,server.address().port)
     id='TS000002'
   }finally{
     rmSync(folder,{recursive:true})
     if(android)reverse(['--remove',port])
   }
 }else{
   const dart=spawn('dart',['mobile/tool/smoke.dart'],{stdio:['pipe','pipe','inherit']})
   dart.stdout.on('data',b=>id+=b)
   dart.stdin.end(JSON.stringify({url,password}))
   const [code]=await once(dart,'close')
   assert.equal(code,0)
 }
 const response=await fetch(url+'/state',{headers:{cookie:'ts_p0='+token}})
 assert.equal(response.status,200)
 const data=await response.json()
 assert.equal(data.orders.length,1)
 if(serial){
   assert.deepEqual([data.tickets.length,data.tickets[0].closed,data.tickets[0].deposit],[1,id,200000])
   assert.equal(data.events.reduce((sum,e)=>sum+(e.amount??0),0),1000000)
   assert.equal(data.events.filter(e=>Number.isSafeInteger(e.amount)).length,2)
   assert.equal(data.delivery.length,1)
   const [d]=data.delivery
   assert.deepEqual([d.run,d.vehicle,d.loaded],['TEST-01','XE 01',0])
   assert.deepEqual([d.id,d.stage,d.weight,d.capacity,d.cod,d.attempt,d.settled],[id,2,250,2000,1375000,2,0])
 }
 const doc=data.orders[0]
 assert.deepEqual([doc.id,doc.total,doc.due,data.stock.A.X],[id,2375000,1375000,15])
 console.log('U06 • Dart → HTTP → SQLite → Web, cùng mã, 15 bao, nợ 1.375.000 ₫.')
}finally{server.close();db.close()}
