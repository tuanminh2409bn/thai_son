import {check,text,number,object} from './database.js'
import {vnDate} from './public/reports.js'
// Discount limits exist only for roles that sell. Older policies may still carry
// a retired manager limit; it is ignored on read and never written again.
export function config(db){
 const p=db.one('SELECT * FROM policies ORDER BY rev DESC LIMIT 1')
 if(!p)return {rev:0,active:false,months:12,tiers:[],limits:{admin:0,cashier:0}}
 const c=JSON.parse(p.config)
 return {rev:p.rev,...c,limits:{admin:c.limits?.admin??0,cashier:c.limits?.cashier??0}}
}
export function configure(db,user,a,id){
 check(user.role==='admin','Chỉ Giám đốc được cấu hình.',403)
 check(config(db).rev===a.rev,'Chính sách đã thay đổi.',409)
 check(typeof a.active==='boolean'&&object(a.limits)&&Array.isArray(a.tiers)&&a.tiers.length<=30)
 const limits={}
 for(const role of ['admin','cashier'])limits[role]=number(a.limits[role],0,99)
 check(limits.cashier<=limits.admin,'Hạn mức cần tăng dần theo quyền.')
 const names=new Set(),thresholds=new Set()
 const tiers=a.tiers.map(t=>{
   check(object(t)&&object(t.groups))
   const name=text(t.name,30),min=number(t.min)
   check(!names.has(name)&&!thresholds.has(min),'Không trùng hạng hoặc ngưỡng.')
   names.add(name);thresholds.add(min)
   const groups=Object.create(null)
   for(const [key,rate] of Object.entries(t.groups)){
     check(text(key,40)===key&&db.one('SELECT 1 FROM products WHERE category=?',key),'Nhóm hàng không tồn tại.')
     groups[key]=number(rate,0,99)
   }
   return {name,min,rate:number(t.rate,0,99),groups}
 }).sort((a,b)=>b.min-a.min)
 check(!a.active||thresholds.has(0),'Cần hạng cơ sở có ngưỡng 0.')
 const data={active:a.active,months:number(a.months,1,60),limits,tiers}
 db.run('INSERT INTO policies VALUES(?,?,?)',a.rev+1,id,JSON.stringify(data))
 db.audit(user.login,'policy',id,data)
 return {target:id,rev:a.rev+1}
}
export function cutoff(months,at=new Date()){
 const local=new Date(+at+25200000)
 const day=local.getUTCDate()
 local.setUTCDate(1)
 local.setUTCMonth(local.getUTCMonth()-months)
 const last=new Date(Date.UTC(local.getUTCFullYear(),local.getUTCMonth()+1,0)).getUTCDate()
 local.setUTCDate(Math.min(day,last))
 return new Date(+local-25200000).toISOString()
}
export function ranked(db,partners,policy,admin=false){
 if(!policy.active)return partners
 const since=cutoff(policy.months),until=new Date().toISOString()
 const totals=new Map(db.all(`SELECT partner,sum(total-credited) AS amount FROM documents
   WHERE kind='customer' AND returned=0 AND opening=0 AND settled>=? AND settled<=? GROUP BY partner`,
   since,until).map(r=>[r.partner,r.amount]))
 const sinceDay=vnDate(since),untilDay=vnDate(until)
 for(const row of db.all('SELECT summary FROM periods')){
   const list=JSON.parse(row.summary).tierSales??[]
   for(const [partner,day,amount] of list){
     if(day>=sinceDay&&day<=untilDay)totals.set(partner,(totals.get(partner)??0)+amount)
   }
 }
 return partners.map(c=>{
   if(c.id==='retail')return c
   const amount=totals.get(c.id)??0
   const tier=policy.tiers.find(t=>amount>=t.min)
   return {...c,baseTier:c.tier,baseDiscount:c.discount,tier:tier.name,discount:tier.rate,groups:tier.groups,
    ...(admin?{qualified:amount}:{})}
 })
}
