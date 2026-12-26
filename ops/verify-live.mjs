// Read-only check of the live API after deploy, without a session: routes, origin,
// session requirement and status. Prints status codes only.
import assert from 'node:assert/strict'
const site='https://phanbonthaison.web.app'
async function call(path,{method='GET',body,origin=site}={}){
 const r=await fetch(site+path,{method,redirect:'manual',signal:AbortSignal.timeout(30000),
  headers:{...(origin?{Origin:origin}:{}),...(body?{'Content-Type':'application/json'}:{})},body:body&&JSON.stringify(body)})
 return {status:r.status,json:await r.json().catch(()=>null)}
}
const status=await call('/status')
assert.equal(status.status,200)
assert.equal((await call('/workspace')).status,403)
assert.equal((await call('/action',{method:'POST',body:{type:'stockOpening',warehouse:'A'}})).status,403)
assert.equal((await call('/action',{method:'POST',body:{type:'branch',warehouse:'A'}})).status,403)
assert.equal((await call('/action',{method:'POST',body:{type:'import',warehouse:'A'}})).status,403)
assert.equal((await call('/import/check',{method:'POST',body:{type:'import',warehouse:'A'}})).status,403)
assert.equal((await call('/action',{method:'POST',body:{type:'sell',warehouse:'A'},origin:'https://example.com'})).status,403)
assert.equal((await call('/nope')).status,404)
console.log('PASS live API without session: status 200, workspace 403, opening 403, branch 403, import 403, foreign origin 403, unknown 404')
