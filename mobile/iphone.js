// Physical iPhone integration tests only. Keep both the ledger and iproxy
// on IPv4 loopback. Relay raw HTTP so cookies, status and timeouts stay real.
import assert from 'node:assert/strict'
import {execFile,execFileSync,spawn} from 'node:child_process'
import {randomBytes} from 'node:crypto'
import {once} from 'node:events'
import {existsSync,realpathSync} from 'node:fs'
import {connect,createServer} from 'node:net'
import {dirname,join} from 'node:path'
import {mkdtemp,readFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {promisify} from 'node:util'
import {setTimeout as wait} from 'node:timers/promises'

const host='127.0.0.1'
export function iPhone(){
  if(process.argv[2]!=='--iphone-usb')return null
  const devices=JSON.parse(execFileSync('flutter',['devices','--machine'],{encoding:'utf8'}))
  const phones=devices.filter(d=>d.targetPlatform==='ios'&&!d.emulator&&d.isSupported&&d.sdk?.startsWith('iOS'))
  assert.equal(phones.length,1,'Kết nối đúng một iPhone thử qua USB.')
  const bin=dirname(realpathSync(execFileSync('which',['flutter'],{encoding:'utf8'}).trim()))
  const root=join(bin,'cache','artifacts')
  const proxy=join(root,'libusbmuxd','iproxy')
  assert.ok(existsSync(proxy),'Không tìm thấy iproxy của Flutter.')
  const libs=['libusbmuxd','libimobiledeviceglue','libplist','openssl'].map(d=>join(root,d))
  return {serial:phones[0].id,ticket:randomBytes(24).toString('hex'),proxy,libs}
}

export async function relay(phone,devicePort,ledgerPort,signal){
  assert.ok(devicePort>1024&&devicePort<=65535)
  const probe=createServer()
  probe.listen(0,host)
  await once(probe,'listening')
  const port=probe.address().port
  await new Promise(resolve=>probe.close(resolve))
  signal.throwIfAborted()
  const child=spawn(phone.proxy,['-s',host,'-u',phone.serial,port+':'+devicePort],{
    stdio:'ignore',env:{...process.env,DYLD_LIBRARY_PATH:phone.libs.join(':')}
  })
  let peer,server
  const stop=()=>{peer?.destroy();server?.destroy();child.kill()}
  signal.addEventListener('abort',stop,{once:true})
  try {
    const closed=once(child,'close')
    for(let i=0;i<40;i++){
      await wait(50,undefined,{signal})
      assert.equal(child.exitCode,null,'iproxy đã dừng.')
      peer=connect(port,host)
      try {await once(peer,'connect');break}
      catch(e){if(e.code!=='ECONNREFUSED'||i===39)throw e}
    }
    peer.setTimeout(7000,()=>peer.destroy())
    peer.write('mac-'+phone.ticket+'\n')
    const expected=Buffer.from('ios-'+phone.ticket+'\n')
    let hello=Buffer.alloc(0)
    await new Promise((resolve,reject)=>{
      peer.on('error',reject)
      peer.on('close',()=>server?resolve():reject(new Error('Không bắt tay được với máy thử qua USB.')))
      function identify(chunk){
        hello=Buffer.concat([hello,chunk])
        if(hello.length<expected.length)return
        if(!hello.subarray(0,expected.length).equals(expected))return reject(new Error('Sai phiên thử USB.'))
        peer.off('data',identify)
        peer.setTimeout(0)
        server=connect(ledgerPort,host)
        server.on('error',reject)
        server.write(hello.subarray(expected.length))
        peer.pipe(server).pipe(peer)
      }
      peer.on('data',identify)
    })
    stop()
    await closed
  } finally {
    signal.removeEventListener('abort',stop)
    stop()
  }
}

const execute=promisify(execFile)
const bundle='vn.devone.thaiSon'

// The Flutter summary can include setup and teardown. Count distinct test
// declarations and require the critical cases in the current suite.
const counts={ui:66,ledger:8,sale:1}
const required={
  ui:['Regression D0.1 tạm tắt hạn mức vẫn chặn nợ quá hạn, quyền duyệt false',
      'Regression D0.1 tạm tắt hạn mức vẫn chặn nợ quá hạn, quyền duyệt true',
      ...['cashier','finance'].map(role=>'Access D4 giới hạn '+role+' giữ kho, phiên bản và quyền đã khóa'),
      'Access D4.1 tài khoản cũ cần gán lại trên Web, không tự nâng quyền',
      'Access D4.1 Kế toán vào giao hàng và COD, không có phân quyền hoặc bán',
      ...[true,false].map(enabled=>'Access D4 tài khoản giới hạn, giao hàng '+enabled),
      'Access D4 hướng dẫn khôi phục không gửi thông tin đăng nhập'],
  ledger:['D0.1 · tạm tắt không xóa nợ quá hạn của M04'],
  sale:['U06 chọn kho, khách, bán năm bao và kiểm tra tồn']
}
export function phoneProgress(suite){
  assert.ok(Object.hasOwn(counts,suite))
  const names=new Set()
  return line=>{
    assert.doesNotMatch(line,/Some tests failed\.|All tests skipped\.|^\d+:\d+ \+\d+ [~-]\d+/)
    const match=line.match(/^\d+:\d+ \+\d+: (.+)$/)
    if(!match||/\((setUpAll|tearDownAll)\)$/.test(match[1]))return
    const name=match[1]
    if(name==='All tests passed!'){
      assert.equal(names.size,counts[suite], 'Sai số bài thử iPhone của bộ '+suite)
      for(const expected of required[suite])assert.ok(names.has(expected),'Thiếu bài '+expected)
      return names.size
    }
    assert.ok(!names.has(name),'Trùng bài thử iPhone '+name)
    names.add(name)
  }
}

// devicectl copies the entire append-only log on each poll. A transient
// transport error may be retried without re-running a single business action.
export function phoneLog(){
  let prefix='',failures=0
  return {
    retry(error){
      return /com\.apple\.dt\.remoteservices\.error error 11001\b/.test(error.stderr??'')&&++failures<=3
    },
    append(data){
      assert.ok(data.startsWith(prefix),'Nhật ký thử bị gián đoạn.')
      const complete=data.slice(0,data.lastIndexOf('\n')+1)
      const lines=complete.slice(prefix.length).split('\n').filter(Boolean)
      prefix=complete
      failures=0
      return lines
    }
  }
}

// A development-signed Profile build needs no LLDB or mDNS discovery.
// Use an unguessable per-run path in the test app's own temporary directory.
// Count test declarations, not the runner's setUpAll / tearDownAll callbacks.
async function runPhone(phone,suite,settings,port){
  const progress=phoneProgress(suite)
  const device=['--device',phone.serial]
  const run=randomBytes(12).toString('hex')
  const control=(...args)=>execute('xcrun',['devicectl','device',...args],{timeout:30000})
  const details=await control('info','details',...device)
  assert.ok(details.stdout.includes('Transport Type: wired')&&details.stdout.includes('iPhone'),
    'Kết nối đúng iPhone thử bằng USB.')
  const build=spawn('flutter',['build','ios','--profile','--no-pub',
    '--dart-define=TEST_SUITE='+suite,'--dart-define=TEST_RUN='+run,
    ...(settings?['--dart-define-from-file='+settings]:[]),
    '-t','integration_test/iphone.dart'],{cwd:'mobile',stdio:'inherit'})
  const [code]=await once(build,'close')
  assert.equal(code,0)
  await control('install','app',...device,'mobile/build/ios/iphoneos/Runner.app')
  await control('process','launch',...device,'--terminate-existing',bundle)

  const dir=await mkdtemp(join(tmpdir(),'ts-phone-'))
  const controller=new AbortController()
  const active=[]
  const log=phoneLog()
  let failure,started=false
  const end=Date.now()+(suite==='ui'?720000:240000)
  try {
    for(let i=0;Date.now()<end;i++){
      if(failure)throw failure
      await wait(suite==='ui'?2000:300)
      const file=join(dir,String(i))
      try {
        await control('copy','from',...device,'--domain-type','appDataContainer',
          '--domain-identifier',bundle,'--source','tmp/ts-'+run+'.log','--destination',file)
      } catch(e){
        if(log.retry(e)){
          console.warn('Gián đoạn đọc nhật ký USB 11001, đọc lại cùng lượt thử.')
          continue
        }
        if(!started&&i<5&&/not found|no such file|does not exist/i.test(e.stderr??''))continue
        throw e
      }
      const data=await readFile(file,'utf8')
      const lines=log.append(data)
      if(lines.length)started=true
      for(const line of lines){
        const open=line.match(/^TS_IPHONE_PORT (\d+)$/)
        if(open){
          assert.ok(settings&&port)
          active.push(relay(phone,Number(open[1]),port,controller.signal).catch(err=>{
            if(!controller.signal.aborted)failure??=err
          }))
          continue
        }
        console.log(line.replaceAll(phone.ticket,'[redacted]'))
        const tests=progress(line)
        if(tests!==undefined){
          if(failure)throw failure
          if(settings)assert.ok(active.length,'Thiếu kết nối USB.')
          console.log('iPhone · '+suite+' · '+tests+' bài đạt, không tính khởi tạo và dọn dẹp.')
          return
        }
      }
    }
    assert.fail('Quá thời gian chờ kết quả thử trên iPhone.')
  } finally {
    controller.abort()
    await Promise.all(active)
    await rm(dir,{recursive:true})
  }
}

export async function runIntegration(suite,serial,settings,phone,port){
  if(phone)return runPhone(phone,suite,settings,port)
  const task=spawn('flutter',['test','--no-pub','-r','expanded','-d',serial,
    '--dart-define-from-file='+settings,'integration_test/'+suite+'_test.dart'],
    {cwd:'mobile',stdio:'inherit'})
  const [code]=await once(task,'close')
  assert.equal(code,0)
}

if(import.meta.main){
  const phone=iPhone()
  assert.ok(phone,'Dùng node mobile/iphone.js --iphone-usb')
  await runPhone(phone,'ui')
}
