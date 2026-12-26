import {Store} from '../cloud/core/store.js'
import {randomUUID} from 'node:crypto'
const reason='Tồn đầu kỳ kho A · KiotViet 15/12/2026'
export function seed(db,token){
 const epoch=db.one('select epoch from meta').epoch
 const store=new Store(db)
 for(const id of ['TEST1','TEST2']){
  const commit=a=>store.commit(token,{key:randomUUID(),warehouse:'A',epoch,...a})
  commit({type:'catalog',id,name:id,group:'Test',brand:'',kind:'product',price:25000,cost:12345,unit:'kg',low:0,rev:0,active:true})
  commit({type:'count',sku:id,unit:'kg',qty:5,before:0,version:db.one('SELECT max(seq) n FROM events').n,reason})
 }
}
