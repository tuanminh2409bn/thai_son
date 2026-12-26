import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {photos,version} from '../cloud/photos.js'
import {host,bucket} from '../cloud/r2.js'
const origin='https://phanbonthaison.web.app'
let cookie=''
async function check(path,status,body){
 assert(['/login','/logout','/photos','/workspace','/detail','/photo-edit'].includes(path))
 const r=await fetch(origin+path,{method:body?'POST':'GET',headers:{origin,cookie,'x-actor':'giamdoc','content-type':'application/json'},body:body&&JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(25000)})
 console.log(path,r.status)
 assert.equal(r.status,status)
 if(path==='/login')cookie=r.headers.get('set-cookie').split(';')[0]
 assert(r.headers.get('cache-control').includes('no-store'))
 return r.json()
}
const ids=Object.values(photos).find(list=>list.length===5)
const keys=[ids[0]+'-144.webp',...ids.map(id=>id+'-960.webp')]
const req={version,keys}
await check('/photos',403,req)
await check('/login',200,{login:'giamdoc',password:execFileSync('security',['find-generic-password','-a','giamdoc','-s',process.env.THAISON_KEYCHAIN_SERVICE,'-w'],{encoding:'utf8'}).trim()})
try{
 const ws=await check('/workspace',200)
 assert(ws.reference.version===version&&ws.stockLocked===false&&ws.products.length===2&&ws.reference.products.length===5301)
 assert(JSON.stringify(ws.reference.photos)===JSON.stringify(photos))
 const code=Object.keys(photos).find(k=>photos[k]===ids)
 const {album}=await check('/detail',200,{code,version})
 assert(album.editable===true&&album.rev===0&&album.ids.join()===ids.join())
 await check('/photo-edit',409,{code,version:'wrong',rev:0,cover:ids[0]})
 await check('/photo-edit',400,{code,version,rev:0,cover:'invalid'})
 const invalid=await check('/photo-edit',400,{code,version,rev:0,image:Buffer.from('not an image').toString('base64')})
 assert(invalid.error.includes('WebP'))
 assert.deepEqual((await check('/detail',200,{code,version})).album,album)
 await check('/photos',409,{...req,version:'wrong'})
 await check('/photos',400,{...req,keys:['originals/'+ids[0]]})
 const links=await check('/photos',200,req)
 await Promise.all(keys.map(async k=>{
  const u=new URL(links[k])
  assert(u.origin==='https://'+host&&u.pathname==='/'+bucket+'/display/'+k)
  const r=await fetch(u,{headers:{origin},redirect:'error',signal:AbortSignal.timeout(18000)})
  assert.equal(r.status,200)
  assert.equal(r.headers.get('access-control-allow-origin'),origin)
  assert(Buffer.from(await r.arrayBuffer()).equals(readFileSync('../anh-01/display/'+k)))
 }))
 console.log('PASS live data, scope, manifest 1769, 6 exact objects')
}finally{await check('/logout',200,{})}
await check('/photos',403,req)
