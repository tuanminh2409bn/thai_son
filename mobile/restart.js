// D2.3 only. Run from a disposable build directory with one approved test phone.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {randomUUID,randomBytes,createHash} from 'node:crypto'
import {once} from 'node:events'
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import {Database} from '../database.js'
import {Store} from '../store.js'
import {bootstrap,signIn,updateUser} from '../auth.js'
import {createApp} from '../server.js'
import {iPhone,phoneLog,relay} from './iphone.js'

// Only the random log name leaves the temp directory. Do not echo device
// identifiers, signing metadata or credentials when a command fails.
const phone=iPhone()
assert.ok(phone||process.argv[2]==='--android-device')
const android='vn.devone.thai_son',ios='vn.devone.thaiSon'
function cmd(name,...args){
  try{
    return execFileSync(name,args,{timeout:40000,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim()
  }catch(error){
    const safe=new Error(name+' không hoàn tất thao tác trên máy thử. Mã '+error.status)
    Object.defineProperty(safe,'stderr',{value:error.stderr})
    throw safe
  }
}
const serial=phone?.serial??cmd('adb','get-serialno')
const adb=(...args)=>cmd('adb','-s',serial,...args)
const apple=(sub,op,...args)=>cmd('xcrun','devicectl','device',sub,op,'--device',serial,...args)
if(phone){
  assert.ok(apple('info','details').includes('Transport Type: wired'),'Cần iPhone thử qua USB.')
  assert.ok(apple('info','lockState').includes('passcodeRequired: false'),'Cần mở khóa iPhone thử.')
}else{
  assert.equal(adb('shell','getprop','ro.product.model'),'SM-A366B')
  assert.equal(adb('shell','pm','list','packages',android),'')
}
const dir=mkdtempSync(join(tmpdir(),'ts-d2-'))
const run=randomBytes(12).toString('hex'),file='d2-'+run+'.log'
const db=new Database(':memory:'),store=new Store(db)
const server=createApp({database:db})
const controller=new AbortController(),links=[]
const apk='mobile/build/app/outputs/flutter-apk/app-debug.apk'
let mapping,installed=false,linkError
function launch(){
  if(phone)apple('process','launch','--terminate-existing',ios)
  else{
    adb('shell','am','force-stop',android)
    assert.match(adb('shell','am','start','-W','-n',android+'/.MainActivity'),/Status: ok/)
  }
}
function readLog(i){
  if(!phone){
    for(const cache of ['code_cache','cache']){
      const data=execFileSync('adb',['-s',serial,'exec-out','run-as',android,'cat',cache+'/'+file],{encoding:'utf8',timeout:5000})
      if(!data.startsWith('cat:'))return data
    }
    if(i<16)return ''
    throw Error('Không tìm thấy nhật ký D2.')
  }
  const target=join(dir,String(i))
  apple('copy','from','--domain-type','appDataContainer','--domain-identifier',ios,'--source','tmp/'+file,'--destination',target)
  return readFileSync(target,'utf8')
}
async function monitor(port,check){
  const log=phoneLog()
  let stopped,read,started=false
  for(let i=0;i<240;i++){
    await wait(350)
    if(linkError)throw linkError
    let text
    try{text=readLog(i)}catch(e){
      if(log.retry(e)||(!started&&i<8&&/not found|no such file|does not exist/i.test(e.stderr??'')))continue
      throw e
    }
    for(const line of log.append(text)){
      started=true
      const open=line.match(/^TS_IPHONE_PORT (\d+)$/)
      if(open){
        links.push(relay(phone,Number(open[1]),port,controller.signal).catch(e=>{if(!controller.signal.aborted)linkError??=e}))
      }else if(/^D2_STOP \d+$/.test(line)){
        assert.ok(!stopped)
        stopped=line.split(' ')[1]
        check()
        console.log('Đã xác nhận hai lần mất kết nối và trạng thái khóa trên giao diện. Dừng ứng dụng.')
        launch()
      }else if(/^D2_READ \d+$/.test(line)){
        assert.ok(stopped)
        read=line.split(' ')[1]
        assert.notEqual(read,stopped)
      }else if(line.endsWith('All tests passed!')){
        assert.ok(read&&!linkError)
        check()
        console.log('D2 • tiến trình mới, đăng nhập lại, giao diện và SQLite khớp. 1 đơn, 1 cọc, đã thu 1.000.000 đ, nợ 1.375.000 đ, tồn 15 bao.')
        return
      }else if(/D2_ERROR|Some tests failed|All tests skipped|^\d+:\d+ \+\d+ [~-]\d+/.test(line)){
        throw Error(line.slice(0,150))
      }
    }
  }
  assert.fail('Quá thời gian thử D2.')
}
try{
  const token=await signIn(db,{login:'web',name:'Web',password:randomUUID(),code:bootstrap(db)},true)
  const password=randomUUID()
  db.run("INSERT INTO warehouses(id,name,branch) VALUES('B','Kho B',2)")
  db.run("INSERT INTO products(sku,name,category,brand,unit,kg,price,cost,low) VALUES('X','X','NPK','','bao',50,500000,1,5)")
  db.run("INSERT INTO stock VALUES('A','X',1000)")
  db.run("INSERT INTO partners(kind,id,name,tier,discount) VALUES('customer','KH','Đại lý','Vàng',5)")
  await updateUser(db,token,{mode:'create',login:'mobile',name:'Mobile',password,role:'cashier',scope:['A'],active:true,rev:0})
  store.commit(token,{key:randomUUID(),epoch:store.view(token).epoch,type:'reserve',warehouse:'A',customer:'KH',
    lines:[{sku:'X',qty:5}],total:2375000,deposit:200000})
  // Drop request one before dispatch, then drop the response after commit.
  const handle=server.listeners('request')[0],attempts=[]
  let status,before
  server.off('request',handle)
  server.on('request',async(req,res)=>{
    if(req.url!=='/action')return handle(req,res)
    const chunks=[]
    req.on('data',c=>chunks.push(c))
    req.on('end',()=>attempts.push(Buffer.concat(chunks).toString()))
    if(!attempts.length){
      await once(req,'end')
      before=store.view(token)
      res.destroy()
      return
    }
    res.end=()=>{status=res.statusCode;res.destroy()}
    await handle(req,res)
  })
  const check=()=>{
    assert.deepEqual([before.version,before.orders.length,before.stock.A.X,before.tickets[0].deposit,before.tickets[0].closed],[1,0,20,200000,null])
    assert.equal(attempts.length,2)
    assert.equal(attempts[0],attempts[1])
    assert.equal(JSON.parse(attempts[0]).type,'sell')
    assert.equal(status,200)
    const v=store.view(token)
    assert.deepEqual([v.orders.length,v.tickets.length,v.version,v.stock.A.X],[1,1,2,15])
    assert.deepEqual([v.tickets[0].deposit,v.tickets[0].closed,v.orders[0].id],[200000,'TS000002','TS000002'])
    assert.deepEqual([v.orders[0].total,v.orders[0].due],[2375000,1375000])
    assert.deepEqual(v.events.map(e=>e.amount),[800000,200000])
  }
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const port=server.address().port,settings=join(dir,'test.json')
  writeFileSync(settings,JSON.stringify({THAI_SON_URL:'http://127.0.0.1:'+port,TEST_RUN:run,SAMPLE:password,TEST_USB:phone?.ticket??''}),{mode:0o600})
  execFileSync('flutter',['build',...(phone?['ios','--profile']:['apk','--debug']),'--no-pub','--dart-define-from-file='+settings,'-t','integration_test/restart.dart'],{cwd:'mobile',stdio:'inherit',timeout:300000})
  if(phone)apple('install','app','mobile/build/ios/iphoneos/Runner.app')
  else{
    adb('reverse','--no-rebind','tcp:'+port,'tcp:'+port)
    mapping='tcp:'+port
    assert.equal(adb('shell','pm','list','packages',android),'')
    assert.match(adb('install',apk),/Success/)
    installed=true
  }
  launch()
  await monitor(port,check)
}finally{
  controller.abort()
  await Promise.allSettled(links)
  server.close()
  server.closeAllConnections()
  db.close()
  rmSync(dir,{recursive:true})
  if(mapping)adb('reverse','--remove',mapping)
  if(installed){
    const path=adb('shell','pm','path',android).replace(/^package:/,'')
    assert.equal(adb('shell','sha256sum',path).split(' ')[0],createHash('sha256').update(readFileSync(apk)).digest('hex'))
    assert.match(adb('uninstall',android),/Success/)
  }
}
