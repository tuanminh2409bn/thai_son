export const columns=['Loại','Mã','Tên','Nhóm hàng','Đơn vị','Kg mỗi bao','Giá bán','Giá nhập','Thương hiệu','Cảnh báo','Điện thoại','Khu vực','Phụ trách','Hạng','Giảm %','Mã hàng','Số lượng hoặc tiền']
export const examples=[
 ['HANG','PB01','Phân NPK','NPK','bao','50','500000','300000','Thái Sơn','5'],
 ['KH','KH01','Đại lý mẫu'],['NCC','NCC01','Nguồn mẫu'],
 ...[['TON','PB01',100],['NO_KH','KH01',1200000],['NO_NCC','NCC01',2000000],['GIA','KH01',460000]].map(([type,id,n])=>[type,id,...Array(13).fill(''),type==='GIA'?'PB01':'',String(n)])
]
export function parseRow(values){
 const [kind,id,name,group,unit,kg,price,cost,brand,low,phone,area,owner,tier,discount,sku,value]=values
 const num=s=>{
   if(!/^\d+$/.test(s)||!Number.isSafeInteger(+s))throw Error('Cần số nguyên không âm.')
   return +s
 }
 const base={type:'catalog',rev:0,id,name,active:true}
 const docs={HANG:[2,3,4,5,6,7,8,9],KH:[2,10,11,12,13,14],NCC:[2,10,11,12],TON:[16],NO_KH:[16],NO_NCC:[16],GIA:[15,16]}
 if(!Object.hasOwn(docs,kind)||!id)throw Error('Thiếu loại hoặc mã.')
 if(values.some((v,i)=>v&&i>1&&!docs[kind].includes(i)))throw Error('Có dữ liệu sai cột.')
 switch(kind){
 case 'HANG':return {...base,kind:'product',group,unit,kg:num(kg||'0'),price:num(price),cost:num(cost||'0'),brand,low:num(low||'0')}
 case 'KH':case 'NCC':return {...base,kind:kind==='KH'?'customer':'supplier',phone,area,owner,tier:tier||'Thường',discount:num(discount||'0'),prices:{}}
 case 'TON':return {type:'initial',sku:id,qty:num(value)}
 case 'NO_KH':case 'NO_NCC':return {type:'opening',kind:kind==='NO_KH'?'customer':'supplier',partner:id,total:num(value)}
 case 'GIA':return {type:'price',id,sku,price:num(value)}
 }
}
