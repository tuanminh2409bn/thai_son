// Read-only check after hosting deploy: every public file served by Production
// matches this source tree byte for byte. Prints file counts only.
import {readdirSync,readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
const site='https://phanbonthaison.web.app'
const dir=new URL('../public/',import.meta.url)
const hash=b=>createHash('sha256').update(b).digest('hex')
let ok=0
const bad=[]
for(const name of readdirSync(dir).filter(n=>!n.startsWith('.')).sort()){
 const local=readFileSync(new URL(name,dir))
 const r=await fetch(site+'/'+(name==='index.html'?'':name),{signal:AbortSignal.timeout(20000)})
 const body=Buffer.from(await r.arrayBuffer())
 if(r.ok&&hash(body)===hash(local))ok++
 else bad.push(name+' '+r.status)
}
console.log(bad.length?'FAIL':'PASS','web files',ok,'match',bad.length?bad.join(', '):'')
if(bad.length)process.exitCode=1
