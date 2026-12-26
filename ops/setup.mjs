import {createServer} from 'node:http'
import {randomBytes} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {sign} from '../cloud/r2.js'
import admin from '../../production-opening/admin.cjs'
const {pr,api}=admin
const mode=process.argv[2]
if(mode!=='write')throw Error('mode')
const token=randomBytes(24).toString('hex')
let busy=false
const server=createServer(async(req,res)=>{
 res.setHeader('Cache-Control','no-store')
 res.setHeader('Content-Security-Policy',"default-src 'none'; form-action 'self'; frame-ancestors 'none'")
 const base='127.0.0.1:'+server.address().port
 if(req.headers.host!==base||req.url!=='/'+mode||busy)return res.writeHead(404).end()
 if(req.method==='GET')return res.writeHead(200,{'Content-Type':'text/html'}).end(`<h1>DEV.ONE Thai Son R2 · ${mode}</h1><form method="post" autocomplete="off"><input type="hidden" name="nonce" value="${token}"><label>Access Key ID<input type=password name=id required autocomplete="new-password"></label><label>Secret Access Key<input type=password name=secret required autocomplete="new-password"></label><button>Configure ${mode}</button></form>`)
 if(req.method!=='POST'||req.headers.origin!=='http://'+base||!(Number(req.headers['content-length'])<=512))return res.writeHead(403).end()
 let data=''
 for await(const part of req)data+=part
 const form=new URLSearchParams(data)
 if(form.get('nonce')!==token||busy)return res.writeHead(403).end()
 const credentials={id:form.get('id'),secret:form.get('secret')}
 busy=true
 try{
  const file=readFileSync('../anh-01/SHA256','utf8').split('\n').find(x=>x.slice(66).startsWith('display/')).slice(66)
  sign(credentials,file)
  if(mode==='write'){
   const r=await fetch(sign(credentials,file,'HEAD'),{method:'HEAD',redirect:'error'})
   if(r.status!==200)throw Error('read key validation')
   const root='https://secretmanager.googleapis.com/v1/'+pr+'/secrets'
   const name='THAISON_R2_WRITE'
   await api(root+'?secretId='+name,'POST',{replication:{automatic:{}}})
   const added=await api(root+'/'+name+':addVersion','POST',{payload:{data:Buffer.from(JSON.stringify(credentials)).toString('base64')}})
   if(added.state!=='ENABLED')throw Error('secret')
   console.log('Secret Manager ready')
  }
  res.end('Accepted '+mode)
  server.close()
 }catch(e){
  console.error('Setup failed',e.name, e.message.startsWith('secretmanager.googleapis.com ')?e.message:'')
  if(!res.writableEnded)res.writeHead(500).end('Configuration failed')
  process.exitCode=1
  server.close()
 }
})
server.listen(0,'127.0.0.1',()=>console.log('http://127.0.0.1:'+server.address().port+'/'+mode))
server.unref
setTimeout(()=>server.close(),1200000).unref()
