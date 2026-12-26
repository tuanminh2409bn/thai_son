// Print layouts (A4, A5, K80, K58) for every printable document, plus the
// settings screen for shop details, transfer accounts and layouts.
// A layout only orders, shows or hides fixed blocks and changes plain texts.
import {esc,field,select} from './forms.js'
import {qrSvg,payload,accountFor,memo} from './vietqr.js'
import {banks} from './banks.js'

export const printKinds={sale:'Hóa đơn bán hàng',quote:'Báo giá',reserve:'Phiếu đặt hàng',purchase:'Phiếu nhập hàng',return:'Phiếu trả hàng',transfer:'Phiếu chuyển kho',cash:'Phiếu thu chi'}
export const papers={A4:'A4',A5:'A5',K80:'K80 (80 mm)',K58:'K58 (58 mm)'}
export const blockNames={logo:'Logo',shop:'Thông tin cửa hàng',meta:'Số phiếu, ngày, kho',party:'Khách hàng hoặc đối tác',lines:'Bảng hàng',
 totals:'Tổng tiền và thanh toán',debt:'Công nợ',qr:'QR chuyển khoản',signatures:'Chữ ký',footer:'Ghi chú cuối phiếu'}
const order=Object.keys(blockNames)
const pageSize={A4:'A4',A5:'A5',K80:'80mm auto',K58:'58mm auto'}
const thermal=paper=>paper==='K80'||paper==='K58'

export function defaultLayout(kind,paper){
 const off=new Set()
 if(thermal(paper))off.add('signatures')
 if(!['sale','reserve'].includes(kind))off.add('qr')
 if(['transfer','quote','cash'].includes(kind))off.add('debt')
 if(['transfer','cash'].includes(kind))off.add('totals')
 return {title:'',header:'',footer:kind==='sale'?'Cảm ơn quý khách!':'',blocks:order.map(id=>({id,on:!off.has(id)}))}
}
export function layoutFor(settings,kind,paper){
 const saved=settings?.['print:'+kind+':'+paper]
 return saved?{...defaultLayout(kind,paper),...saved}:defaultLayout(kind,paper)
}
export function pageRule(paper){return '@page{size:'+(pageSize[paper]??'A4')+';margin:'+(thermal(paper)?'2mm':'10mm')+'}'}

// QR for an amount still to be paid, when a transfer account is set up.
export function transferQr(settings,branch,amount,note){
 const account=accountFor(settings,branch)
 if(!account||!Number.isSafeInteger(amount)||amount<1)return null
 const bank=banks.find(b=>b[0]===account.bin)
 return {svg:qrSvg(payload({bin:account.bin,account:account.account,amount,note})),bank:bank?.[1]??account.bin,account:account.account,holder:account.holder,amount,note:memo(note)}
}

const money=n=>Number(n).toLocaleString('vi-VN')+' ₫'
// Rows are [label, html, class] or a raw HTML string (already escaped).
const pairs=rows=>rows.filter(Boolean).map(r=>typeof r==='string'?r:'<div class="pair '+(r[2]??'')+'"><span>'+r[0]+'</span><strong>'+r[1]+'</strong></div>').join('')
// model: {kind,title,shop,mark,meta,party,lines,columns,totals,debt,qr,signatures}
// meta/party/totals/debt are [label, html, class?]; lines are {name,detail,qty,price,amount}.
export function renderSlip(model,layout,paper){
 const narrow=thermal(paper)
 const shop=model.shop
 const parts={
   logo:()=>model.mark?'<div class="slipLogo">'+model.mark+'</div>':'',
   shop:()=>'<div class="slipShop"><b>'+esc(shop.name)+'</b>'+(shop.address?'<span>'+esc(shop.address)+'</span>':'')+(shop.phone?'<span>Điện thoại: '+esc(shop.phone)+'</span>':'')+'</div>',
   meta:()=>pairs(model.meta),
   party:()=>pairs(model.party),
   lines:()=>!model.lines.length?'':narrow?
     '<div class="slipLines">'+model.lines.map(l=>'<div class="slipLine"><div class="pair"><span>'+l.name+'</span><strong>'+(l.amount===undefined?'':money(l.amount))+'</strong></div><small>'+[l.qty,l.price!==undefined?'× '+money(l.price):'',l.detail].filter(Boolean).join(' · ')+'</small></div>').join('')+'</div>':
     '<table class="slipTable"><thead><tr><th>#</th><th>Hàng hóa</th><th>Số lượng</th>'+(model.priced?'<th>Đơn giá</th><th>Thành tiền</th>':'')+'</tr></thead><tbody>'+
     model.lines.map((l,i)=>'<tr><td>'+(i+1)+'</td><td>'+l.name+(l.detail?'<small>'+l.detail+'</small>':'')+'</td><td>'+l.qty+'</td>'+(model.priced?'<td>'+(l.price===undefined?'':money(l.price))+'</td><td>'+money(l.amount)+'</td>':'')+'</tr>').join('')+'</tbody></table>',
   totals:()=>pairs(model.totals),
   debt:()=>pairs(model.debt),
   qr:()=>model.qr?'<div class="slipQr">'+model.qr.svg+'<div><b>Quét mã để chuyển khoản</b><span>'+esc(model.qr.bank)+' · '+esc(model.qr.account)+'</span><span>'+esc(model.qr.holder)+'</span><span>Số tiền: '+money(model.qr.amount)+'</span><span>Nội dung: '+esc(model.qr.note)+'</span></div></div>':'',
   signatures:()=>'<p class="signatures">'+model.signatures.map(s=>'<span>'+s+'</span>').join('')+'</p>',
   footer:()=>[layout.footer,shop.note].filter(Boolean).map(t=>'<p class="slipFooter">'+esc(t)+'</p>').join('')
 }
 const title='<div class="slipTitle"><h3>'+esc(layout.title||model.title)+'</h3>'+(layout.header?'<p>'+esc(layout.header)+'</p>':'')+'</div>'
 let html='',titled=false
 for(const b of layout.blocks){
   if(!b.on||!parts[b.id])continue
   if(!titled&&!['logo','shop'].includes(b.id)){html+=title;titled=true}
   html+=parts[b.id]()
 }
 if(!titled)html+=title
 return '<article class="slip paper'+paper+'">'+html+'</article>'
}

// Paper picker and print button above a slip.
export function slipControls(paper,canEdit,button){
 return '<div class="printControls"><select id="slipPaper" aria-label="Khổ in">'+Object.entries(papers).map(([k,v])=>'<option value="'+k+'"'+(k===paper?' selected':'')+'>'+v+'</option>').join('')+'</select>'+
  button('printSlip','In phiếu','primary')+(canEdit?button('route','Chỉnh mẫu in','link','printing'):'')+'</div>'
}

// Settings screen: shop details, transfer accounts per branch, layouts.
let kind='sale',paper='K80',draft=null
export function printingPage({state,button,sample,mark}){
 const s=state.settings??{}
 const shop=s.shop??{name:'Thái Sơn',address:'',phone:'',note:''}
 const branches=[{id:0,name:'Toàn công ty (mặc định)'},...(state.branchList??[]).filter(b=>b.active)]
 const bankName=bin=>banks.find(b=>b[0]===bin)?.[1]??bin
 const accounts=branches.map(b=>{
   const a=s['bank:'+b.id]
   return '<tr><td>'+esc(b.name)+'</td><td>'+(a?esc(bankName(a.bin))+' · '+esc(a.account)+' · '+esc(a.holder)+(a.active?'':' (tạm tắt)'):'Chưa khai báo')+'</td><td>'+button('bankEdit',a?'Sửa':'Khai báo','link',String(b.id))+'</td></tr>'
 }).join('')
 const layout=draft??layoutFor(s,kind,paper)
 const blocks=layout.blocks.map((b,i)=>'<li><label class="check"><input type="checkbox" data-block="'+b.id+'" '+(b.on?'checked':'')+'>'+blockNames[b.id]+'</label>'+
   button('blockUp','↑','link',String(i))+button('blockDown','↓','link',String(i))+'</li>').join('')
 return '<section class="sheet"><div class="toolbar"><h2>Thông tin cửa hàng trên phiếu</h2>'+button('shopEdit','Sửa thông tin','light')+'</div>'+
  pairs([['Tên',esc(shop.name)],['Địa chỉ',esc(shop.address||'—')],['Điện thoại',esc(shop.phone||'—')],['Ghi chú cuối phiếu',esc(shop.note||'—')]])+'</section>'+
  '<section class="sheet"><div class="toolbar"><h2>Tài khoản nhận chuyển khoản (VietQR)</h2></div><p>Chưa khai báo tài khoản thì phiếu và màn hình thanh toán không hiện mã QR. Chi nhánh không có tài khoản riêng dùng tài khoản toàn công ty.</p>'+
  '<table><thead><tr><th>Áp dụng cho</th><th>Tài khoản</th><th></th></tr></thead><tbody>'+accounts+'</tbody></table></section>'+
  '<section class="sheet printDesigner"><div class="toolbar"><h2>Mẫu in</h2><div class="tools">'+
  '<label>Loại phiếu<select id="printKind">'+Object.entries(printKinds).map(([k,v])=>'<option value="'+k+'"'+(k===kind?' selected':'')+'>'+v+'</option>').join('')+'</select></label>'+
  '<label>Khổ giấy<select id="printPaper">'+Object.entries(papers).map(([k,v])=>'<option value="'+k+'"'+(k===paper?' selected':'')+'>'+v+'</option>').join('')+'</select></label></div></div>'+
  '<div class="designer"><form id="layoutForm" class="editor">'+field('title','Tiêu đề phiếu (bỏ trống dùng mặc định)',layout.title,'maxlength="60"',false)+
  field('header','Dòng dưới tiêu đề',layout.header,'maxlength="200"',false)+field('footer','Ghi chú cuối phiếu',layout.footer,'maxlength="200"',false)+
  '<fieldset><legend>Khối hiển thị và thứ tự</legend><ol class="blockList">'+blocks+'</ol></fieldset>'+
  '<div class="tools">'+button('layoutSave','Lưu mẫu','primary')+(s['print:'+kind+':'+paper]?button('layoutReset','Về mẫu mặc định','light'):'')+'</div></form>'+
  '<div class="slipPreview">'+renderSlip(sample(kind,state,mark),layout,paper)+'</div></div></section>'
}
export function designerState(state){return {kind,paper,layout:draft??layoutFor(state.settings,kind,paper)}}
export function setDesigner(k,p){if(k)kind=k;if(p)paper=p;draft=null}
export function setDraft(layout){draft=layout}
// Read the unsaved layout from the designer form.
export function readLayout(form,current){
 const on=new Map([...form.querySelectorAll('[data-block]')].map(el=>[el.dataset.block,el.checked]))
 return {title:form.elements.title.value.trim(),header:form.elements.header.value.trim(),footer:form.elements.footer.value.trim(),
  blocks:current.blocks.map(b=>({id:b.id,on:on.get(b.id)??b.on}))}
}
export function bankForm(account){
 const choices=Object.fromEntries(banks.map(b=>[b[0],b[1]+' · '+b[2]]))
 return select('bin','Ngân hàng',choices,account?.bin??'970436')+field('account','Số tài khoản',account?.account??'','pattern="[0-9A-Za-z]{4,19}" inputmode="numeric"')+
  field('holder','Tên chủ tài khoản (không dấu)',account?.holder??'','pattern="[A-Za-z0-9 .\\-]+" style="text-transform:uppercase"')+
  select('active','Trạng thái',{'1':'Đang dùng','0':'Tạm tắt'},String(account?.active===false?0:1))
}
export {pairs,money}
