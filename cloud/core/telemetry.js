import {randomUUID} from 'node:crypto'
import {createInterface} from 'node:readline'

const routes=new Set(['/health','/session','/status','/setup','/login','/logout','/state','/page','/v2/bootstrap','/v2/order-detail','/export','/action','/users','/import/check','/import/save'])
const count=x=>Number.isSafeInteger(x)&&x>=0

// Never log request metadata, arbitrary paths, queries, payloads or response text.
export function observe(res,path,write=console.log){
 const start=performance.now(),id=randomUUID()
 const meter={reads:0,mutations:0,attempts:0}
 const route=routes.has(path)?path:'other'
 function end(){
   res.off('finish',end)
   res.off('close',end)
   const status=res.writableFinished?res.statusCode:0
   try{
     write(JSON.stringify({time:new Date().toISOString(),id,route,status,ms:Math.round(performance.now()-start),
       reads:meter.reads,mutations:meter.mutations,attempts:meter.attempts,
       capacity:meter.capacity?{pages:meter.capacity.pages,bytes:meter.capacity.bytes}:undefined}))
   }catch{ /* Logging must not alter a transaction. */ }
 }
 res.once('finish',end)
 res.once('close',end)
 return meter
}

export async function summary(lines,{maxReads,maxMutations,backupMinutes}={}){
 for(const limit of [maxReads,maxMutations,backupMinutes]){
   if(limit!==undefined&&(!count(limit)||limit===0))throw Error()
 }
 let latestBackup=0
 let failures=0,aborted=0,backupErrors=0,backups=0,reads=0,mutations=0,retries=0
 const times=[]
 for await(const line of lines){
   if(line.length>2048)throw Error()
   const r=JSON.parse(line)
   const time=Date.parse(r.time)
   if(!Number.isFinite(time)||typeof r.time!=='string'||new Date(time).toISOString()!==r.time)throw Error()
   if(r.backup==='ok'){backups++;latestBackup=Math.max(time,latestBackup);continue}
   if(r.backup==='error'){backupErrors++;continue}
   if(!count(r.status)||r.status>599||(r.status>0&&r.status<100)||!count(r.ms)||times.length>=100000)throw Error()
   if(![r.reads,r.mutations,r.attempts].every(count))throw Error()
   reads+=r.reads
   mutations+=r.mutations
   retries+=Math.max(0,r.attempts-1)
   if(![reads,mutations,retries].every(count))throw Error()
   times.push(r.ms)
   if(r.status>=500)failures++
   if(!r.status)aborted++
 }
 if(!times.length&&!backups&&!backupErrors)throw Error()
 times.sort((a,b)=>a-b)
 const p95ms=times[Math.ceil(times.length*.95)-1]??null
 const alerts=[]
 if(backupErrors)alerts.push('BACKUP')
 if(backupMinutes!==undefined&&(latestBackup===0||latestBackup>Date.now()||Date.now()-latestBackup>backupMinutes*60000))alerts.push('BACKUP_AGE')
 if(reads>maxReads)alerts.push('READ_LIMIT')
 if(mutations>maxMutations)alerts.push('MUTATION_LIMIT')
 if(failures)alerts.push('HTTP_5XX')
 if(aborted)alerts.push('DISCONNECT')
 if(p95ms>2000)alerts.push('LATENCY')
 return {requests:times.length,p95ms,failures,aborted,backups,backupErrors,reads,mutations,retries,alerts}
}
async function run(){
 try{
   const limits={}
   for(const arg of process.argv.slice(2)){
     const [,name,value]=/^(maxReads|maxMutations|backupMinutes)=([1-9][0-9]*)$/.exec(arg)??[]
     if(!name||Object.hasOwn(limits,name))throw Error()
     limits[name]=Number(value)
   }
   const result=await summary(createInterface({input:process.stdin,crlfDelay:Infinity}),limits)
   console.log(JSON.stringify(result))
   if(result.alerts.length)process.exitCode=2
 }catch{
   console.error('Thiếu hoặc sai dữ liệu đo. Dùng từng cửa sổ tối đa 100.000 yêu cầu.')
   process.exitCode=1
 }
}
if(import.meta.main)void run()
