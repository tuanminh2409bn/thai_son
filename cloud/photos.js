import index from './photo-index.json' with {type:'json'}
import {sign} from './r2.js'
import {Rejection} from './core/database.js'
export const version='cef6ca2a37eba89a824be7b4cb1aeddf642d86bd8768da2526c447c2dfbc5e3e'
export const photos=index
const grants=new WeakMap()
function allowedKeys(list){
 if(grants.has(list))return grants.get(list)
 const allowed=new Set(Object.values(list).flat().flatMap(id=>[id+'-144.webp',id+'-960.webp']))
 grants.set(list,allowed)
 return allowed
}
export function grant(input,current,config,list=photos){
 const allowed=allowedKeys(list)
 if(current!==version||input?.version!==version)throw new Rejection(409,'Cần tải lại danh mục.')
 const keys=input.keys
 if(!Array.isArray(keys)||!keys.length||keys.length>128||new Set(keys).size!==keys.length||keys.some(k=>!allowed.has(k)))
   throw new Rejection(400,'Ảnh không hợp lệ.')
 const credentials=JSON.parse(config)
 const now=new Date()
 return Object.fromEntries(keys.map(key=>[key,sign(credentials,'display/'+key,'GET',now)]))
}
