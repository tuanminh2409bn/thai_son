export function pricing(product,customer,manual=0){
  if(Object.hasOwn(customer.prices,product.sku))
    return {price:customer.prices[product.sku],policy:'Giá riêng',discount:0}
  if(product.special)return {price:product.special,policy:'Giá chi nhánh',discount:0}
  const rate=manual||(Object.hasOwn(customer.groups??{},product.group)?customer.groups[product.group]:customer.discount)
  return {price:Math.round(product.price*(100-rate)/100),discount:rate,
    policy:rate?(manual?'Thủ công':customer.tier)+' −'+rate+'%':'Giá lẻ'}
}

// Extra units are fixed conversions to the base stock unit. They never replace a base unit.
export function unitsOf(p){
  const u=p?.units
  return !u?{}:typeof u==='string'?JSON.parse(u):u
}
export function factors(p) {
  return {...unitsOf(p),...(p.kg?{[p.unit]:p.kg,kg:1,'tấn':1000}:{[p.unit]:1})}
}
export function lineTotal(p,price,qty,unit){
  return Math.round(price*qty*factors(p)[unit]/(p.kg||1))
}
export function linePrice(p,c,qty,unit=p.unit,manual=0){
  const {price,policy,discount}=pricing(p,c,manual)
  return {unit,price,policy,discount,subtotal:lineTotal(p,price,qty,unit)}
}
// Allocate cumulative VND, so splitting a return never gains or loses a đồng.
export function returnPlan(order,requested){
 const seen=new Set()
 let credit=0
 const items=[]
 for(const item of requested){
   const l=order.lines.find(l=>l.sku===item?.sku)
   const qty=item?.qty,prev=l?.returnedQty||0
   if(!l||seen.has(l.sku)||!Number.isSafeInteger(qty)||qty<1||qty>l.qty-prev)throw Error('Số lượng trả không hợp lệ hoặc trùng mã.')
   seen.add(l.sku)
   const valueAt=n=>Number((BigInt(l.subtotal)*BigInt(n)*2n+BigInt(l.qty))/(2n*BigInt(l.qty)))
   const value=valueAt(prev+qty)-valueAt(prev)
   credit+=value
   items.push({sku:l.sku,qty,unit:l.unit,amount:l.amount/l.qty*qty,value})
 }
 if(!credit)throw Error('Chọn hàng trả có giá trị từ một đồng.')
 return {items,credit,refund:Math.max(0,credit-order.due)}
}
