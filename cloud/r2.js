import {createHmac,createHash} from 'node:crypto'
export const host='d7e82b90c3bf2754f521a7e9014d39f1.r2.cloudflarestorage.com'
export const bucket='devone-thaison-photos'
const sha=b=>createHash('sha256').update(b).digest('hex')
const mac=(key,data)=>createHmac('sha256',key).update(data).digest()
// S3 SigV4, path-style, restricted to generated ASCII keys. Never log URLs.
export function sign({id,secret},key,method='GET',now=new Date()){
 if(!/^[a-f0-9]{32}$/.test(id)||! /^[a-f0-9]{64}$/.test(secret)||
   !/^(?:display\/[a-f0-9]{64}-(144|960)\.webp|originals\/[a-f0-9]{64})$/.test(key)||
   !['GET','HEAD','PUT'].includes(method))throw Error('R2 configuration')
 const date=now.toISOString().replace(/[:-]|\.\d{3}/g,'')
 const day=date.slice(0,8),scope=day+'/auto/s3/aws4_request'
 const path='/'+bucket+'/'+key
 const query='X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential='+encodeURIComponent(id+'/'+scope)+'&X-Amz-Date='+date+'&X-Amz-Expires=300&X-Amz-SignedHeaders=host'
 const request=[method,path,query,'host:'+host+'\n','host','UNSIGNED-PAYLOAD'].join('\n')
 const signing=scope.split('/').reduce(mac,'AWS4'+secret)
 const sig=mac(signing,['AWS4-HMAC-SHA256',date,scope,sha(request)].join('\n')).toString('hex')
 return 'https://'+host+path+'?'+query+'&X-Amz-Signature='+sig
}
