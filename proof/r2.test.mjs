import test from 'node:test'
import assert from 'node:assert/strict'
import {grant,version,photos} from '../cloud/photos.js'
const id=Object.values(photos)[0][0], key=id+'-144.webp'
const creds=JSON.stringify({id:'a'.repeat(32),secret:'b'.repeat(64)})
const ask={version,keys:[key]}
test('reject other catalog versions, empty batches, originals, arbitrary paths and unlisted images',()=>{
 for(const input of [null,{...ask,version:'other'},... [[],[key,key],['../'+key],[id],['0'.repeat(64)+'-144.webp'],['originals/'+id],[null],Array(130).fill(key)].map(keys=>({version,keys}))]){
  assert.throws(()=>grant(input,version,creds))
 }
 assert.throws(()=>grant(ask,'other',creds))
 assert.throws(()=>grant(ask,version,''))
})
test('only 144 and 960, GET URL, expires in five minutes',()=>{
 const keys=[key,id+'-960.webp']
 const result=grant({version,keys},version,creds)
 assert.deepEqual(Object.keys(result),keys)
 for(const k of keys){
  const u=new URL(result[k])
  assert.equal(u.pathname,'/devone-thaison-photos/display/'+k)
  assert.equal(u.searchParams.get('X-Amz-Expires'),'300')
  assert(!u.href.includes('b'.repeat(64)))
 }
})
