import test from 'node:test'
import assert from 'node:assert/strict'
import sharp from '../cloud/node_modules/sharp/dist/index.mjs'
import {prepare,choose,mayEdit,validate} from '../cloud/photo-edit.js'
const user={role:'keeper',scope:['A']}
test('any active warehouse for admin/keeper, editors exclude finance, sales and empty scope',()=>{
 assert(mayEdit(user))
 assert(mayEdit({...user,scope:['B']}))
 assert(mayEdit({...user,role:'admin'}))
 for(const u of [{...user,scope:[]},{...user,role:'cashier'},{...user,role:'finance'}])assert(!mayEdit(u))
})
test('already shared and duplicate photos kept; only selected photo promoted',()=>{
 const ids=['a','b','a','c']
 assert.deepEqual(choose(ids,'c',false),['c','a','b','a'])
 assert.deepEqual(choose(ids,'b',true),ids)
 assert.deepEqual(choose(ids,'d',true),[...ids,'d'])
 assert.throws(()=>choose(ids,'d',false))
 assert.throws(()=>choose(Array(12).fill('a'),'d',true))
})
test('reject invalid data and decoded content; generate display sizes without metadata',async()=>{
 for(const x of [null,{}, {code:'a',rev:-1}, {code:'a',rev:0,image:'test',cover:'a'.repeat(64)}])assert.throws(()=>validate(x))
 await assert.rejects(prepare(Buffer.from('invalid')))
 const jpg=await sharp({create:{width:1400,height:700,channels:3,background:'red'}}).withMetadata({orientation:6}).jpeg().toBuffer()
 const {files,id}=await prepare(jpg)
 assert.equal(files.length,3)
 for(const side of [144,960]){
  const m=await sharp(files.find(f=>f.key==='display/'+id+'-'+side+'.webp').body).metadata()
  assert.equal(m.height,side);assert.equal(m.width,side/2);assert(!m.exif)
 }
})
