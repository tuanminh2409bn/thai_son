import {inventory} from '../../r2-01/ops/load.mjs'
import {readFileSync as read,readdirSync} from 'node:fs'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {photos,version} from '../cloud/photos.js'
import {photos as mapped} from '../../anh-01/app/public/local-index.js'
const before=JSON.parse(read('logs/before'))
const current=JSON.parse(execFileSync('node',['../production-opening/preflight.cjs']))
assert.deepEqual(current,before)
assert.equal(current.rev,'thaisonproduction-00004-joj')
assert.equal(current.version,'sites/thaison-devone/versions/25f73aaa349f003a')
assert.equal(version,current.source)
assert.deepEqual(mapped,photos)
const files=inventory(),keys=new Set(read('../r2-01/logs/upload.jsonl','utf8').trim().split('\n'))
assert.equal(keys.size,7035)
assert(files.every(f=>keys.has(f.key)))
assert(Object.values(photos).flat().every(id=>['originals/'+id,'display/'+id+'-144.webp','display/'+id+'-960.webp'].every(k=>keys.has(k))))
assert(!readdirSync('public').some(f=>f==='photos'||f.includes('index.js')||f.startsWith('.')))
for(const name of ['authorize','closed','test','photos','read','editor','emu-test'])assert(read('logs/'+name,'utf8').includes('PASS'))
assert.equal(read('logs/browser','utf8').match(/PASS \w+ \d+/g).length,4)
console.log('PASS unchanged target, 7035 verified, release tests and manifest')
assert(read('logs/unit','utf8').includes('ℹ pass 5'))
assert(read('logs/flutter','utf8').includes('+108: All tests passed!'))
assert(read('logs/analyze','utf8').includes('No issues found!'))
assert(read('logs/ios','utf8').includes('✓ Built build/ios/iphonesimulator/Runner.app'))
assert(read('logs/android','utf8').includes('✓ Built build/app/outputs/flutter-apk/app-debug.apk'))
console.log('PASS local platform checks')
