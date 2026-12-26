import admin from '../../production-opening/admin.cjs'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const {pr,region,sa,api,base,db}=admin
const before=JSON.parse(readFileSync('logs/before'))
const f=await api('https://cloudfunctions.googleapis.com/v2/'+pr+'/locations/'+region+'/functions/thaiSonProduction')
const c=f.serviceConfig
console.log(f.state,c.revision,c.allTrafficOnLatestRevision)
assert(f.state==='ACTIVE'&&c.serviceAccountEmail===sa&&c.revision!==before.rev&&c.allTrafficOnLatestRevision)
assert.deepEqual(c.secretEnvironmentVariables.map(v=>v.key).sort(),['THAISON_R2_READ','THAISON_R2_WRITE'])
const url='https://secretmanager.googleapis.com/v1/'+pr+'/secrets/THAISON_R2_WRITE'
assert.deepEqual((await api(url+':getIamPolicy')).bindings,[{role:'roles/secretmanager.secretAccessor',members:['serviceAccount:'+sa]}])
try{
 await api(base+'/databases/'+db+'/documents/photoAlbums/'+before.source+'?mask.fieldPaths=seq')
 throw Error('Album changed. Check latest activity.')
}catch(e){if(!e.message.includes('404 NOT_FOUND'))throw e}
console.log('PASS traffic, secret scope, no album mutations')
