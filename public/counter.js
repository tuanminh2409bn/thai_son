import {factors} from './sales.js'

export function restoreBills(input,state,w){
 const bills=[]
 if(!Array.isArray(input))return bills
 for(const b of input.slice(0,12)){
   if(!b||typeof b.key!=='string'||!/^[-a-f0-9]{36}$/.test(b.key)||bills.some(d=>d.key===b.key))continue
   if(!state.customers.some(c=>c.active&&c.id===b.customer))continue
   if(!b.cart||typeof b.cart!=='object'||Array.isArray(b.cart)||!['normal','quick','ship'].includes(b.mode))continue
   const cart={},unitMap={}
   const entries=Object.entries(b.cart)
   if(entries.length>100||!entries.every(([sku,qty])=>{
     const p=state.products.find(x=>x.sku===sku&&x.active)
     if(!p||!Number.isSafeInteger(qty)||qty<1||qty>10000000)return false
     const unit=b.unitMap?.[sku]??p.unit
     if(typeof unit!=='string'||!Object.hasOwn(factors(p),unit))return false
     cart[sku]=qty
     unitMap[sku]=unit
     return true
   }))continue
   const ticketId=b.ticketId||null
   if(ticketId){
     const t=state.tickets.find(t=>t.id===ticketId&&t.warehouse===w&&t.customer===b.customer&&!t.closed&&!t.cancelled)
     if(!t||t.lines.length!==entries.length||bills.some(x=>x.ticketId===ticketId)||
       !t.lines.every(l=>cart[l.sku]===l.qty&&unitMap[l.sku]===l.unit))continue
   }
   bills.push({key:b.key,customer:b.customer,cart,unitMap,ticketId,mode:b.mode})
 }
 return bills
}
export function scanMatch(query,ids,exact=false){
 const code=query.trim().toUpperCase()
 return ids.includes(code)?code:!exact&&ids.length===1?ids[0]:null
}

// Alternating dark and light module widths for Code 128, sets B and C.
const patterns=`212222 222122 222221 121223 121322 131222 122213 122312 132212 221213
221312 231212 112232 122132 122231 113222 123122 123221 223211 221132
221231 213212 223112 312131 311222 321122 321221 312212 322112 322211
212123 212321 232121 111323 131123 131321 112313 132113 132311 211313
231113 231311 112133 112331 132131 113123 113321 133121 313121 211331
231131 213113 213311 213131 311123 311321 331121 312113 312311 332111
314111 221411 431111 111224 111422 121124 121421 141122 141221 112214
112412 122114 122411 142112 142211 241211 221114 413111 241112 134111
111242 121142 121241 114212 124112 124211 411212 421112 421211 212141
214121 412121 111143 111341 131141 114113 114311 411113 411311 113141
114131 311141 411131 211412 211214 211232 2331112`.split(/\s+/)
export function barcode(sku){
 if(!/^[A-Z0-9][A-Z0-9_-]{0,23}$/.test(sku))throw Error('Mã không hợp lệ.')
 // Pair long digit strings without converting the entire SKU to a number.
 const pairs=/^[0-9]{8,}$/.test(sku)
 const start=pairs?105:104
 const data=pairs?sku.match(/../g).map(Number):Array.from(sku,c=>c.charCodeAt(0)-32)
 if(pairs&&sku.length%2)data.push(100,sku.charCodeAt(sku.length-1)-32)
 const checksum=data.reduce((s,n,i)=>s+(i+1)*n,start)%103
 const symbols=[start,...data,checksum,106]
 let x=10,path=''
 for(const code of symbols){
   Array.from(patterns[code],Number).forEach((width,i)=>{
     if(i%2===0)path+='M'+x+' 0h'+width+'v48h-'+width+'z'
     x+=width
   })
 }
 return '<svg aria-hidden="true" data-symbols="'+symbols.join(' ')+'" viewBox="0 0 '+(x+10)+' 48" preserveAspectRatio="none"><path d="'+path+'"/></svg>'
}

// Use only values visible to the current role. Later collections belong to
// the document balance, never to the original checkout breakdown.
export function receiptFacts(o,event){
 const ticket=o.kind==='quote'||o.kind==='reserve'
 const facts={ticket,time:o.issued??event?.time}
 if(ticket){
   facts.status=o.cancelled?'Đã hủy':o.closed?'Đã bán · '+o.closed:'Chưa chuyển bán'
   if(o.kind==='reserve'){
     facts.deposit=o.deposit
     if(!o.closed&&!o.cancelled)facts.remaining=o.total-o.deposit
   }
 }else if(event?.type==='sell'){
   if(event.deposit)facts.deposit=event.deposit
   if(Number.isSafeInteger(event.amount)){
     facts.collected=event.amount
     facts.methods=[['Tiền mặt',event.cash],['Chuyển khoản',event.bank],['Thẻ',event.card]].filter(([,n])=>n>0)
   }
 }
 return facts
}
