// VietQR (NAPAS 247, EMVCo merchant-presented QR) for bank transfers.
// Builds the payload locally; no third-party service. The App mirrors this file.
import {qrcodegen} from './qrcodegen.js'

const tlv=(id,value)=>id+String(value.length).padStart(2,'0')+value
// CRC-16/CCITT-FALSE (poly 0x1021, init 0xFFFF). Check value of "123456789" is 29B1.
export function crc16(text){
 let crc=0xffff
 for(const byte of new TextEncoder().encode(text)){
   crc^=byte<<8
   for(let i=0;i<8;i++)crc=crc&0x8000?((crc<<1)^0x1021)&0xffff:(crc<<1)&0xffff
 }
 return crc.toString(16).toUpperCase().padStart(4,'0')
}
// Transfer note: ASCII letters, digits and spaces only, at most 25 characters.
export function memo(text){
 return String(text??'').normalize('NFD').replace(/\p{M}/gu,'').replace(/đ/g,'d').replace(/Đ/g,'D')
   .toUpperCase().replace(/[^A-Z0-9 ]/g,' ').replace(/\s+/g,' ').trim().slice(0,25).trim()
}
export function validAccount(a){
 return !!a&&/^\d{6}$/.test(a.bin)&&/^[0-9A-Za-z]{4,19}$/.test(a.account)&&typeof a.holder==='string'&&a.holder.trim().length>0
}
// Dynamic QR when an amount is given, static otherwise.
export function payload({bin,account,amount,note}){
 if(!/^\d{6}$/.test(bin)||!/^[0-9A-Za-z]{4,19}$/.test(account))throw Error('Tài khoản nhận tiền không hợp lệ.')
 if(amount!==undefined&&(!Number.isSafeInteger(amount)||amount<1||amount>9999999999999))throw Error('Số tiền không hợp lệ.')
 const merchant=tlv('00','A000000727')+tlv('01',tlv('00',bin)+tlv('01',account))+tlv('02','QRIBFTTA')
 const text=memo(note)
 const body=tlv('00','01')+tlv('01',amount===undefined?'11':'12')+tlv('38',merchant)+tlv('53','704')+
   (amount===undefined?'':tlv('54',String(amount)))+tlv('58','VN')+(text?tlv('62',tlv('08',text)):'')+'6304'
 return body+crc16(body)
}
function fields(text){
 const out={}
 for(let i=0;i<text.length;){
   const id=text.slice(i,i+2),n=Number(text.slice(i+2,i+4))
   if(!/^\d{2}$/.test(id)||!Number.isInteger(n)||i+4+n>text.length)throw Error('Mã QR không đúng định dạng.')
   out[id]=text.slice(i+4,i+4+n)
   i+=4+n
 }
 return out
}
// Read bank and account from a VietQR code (for example the shop's printed static QR).
export function parse(text){
 if(typeof text!=='string'||text.length<20||crc16(text.slice(0,-4))!==text.slice(-4).toUpperCase())throw Error('Mã QR không hợp lệ.')
 const top=fields(text)
 const merchant=fields(top['38']??'')
 if(merchant['00']!=='A000000727')throw Error('Không phải mã VietQR chuyển khoản.')
 const target=fields(merchant['01']??'')
 if(!/^\d{6}$/.test(target['00']??'')||!target['01'])throw Error('Mã QR thiếu ngân hàng hoặc số tài khoản.')
 return {bin:target['00'],account:target['01'],amount:top['54']?Number(top['54']):undefined,note:top['62']?fields(top['62'])['08']??'':''}
}
// SVG markup with a 4-module quiet zone. Medium error correction.
export function qrSvg(text,size=168){
 const qr=qrcodegen.QrCode.encodeText(text,qrcodegen.QrCode.Ecc.MEDIUM)
 const n=qr.size+8
 let path=''
 for(let y=0;y<qr.size;y++)for(let x=0;x<qr.size;x++)if(qr.getModule(x,y))path+='M'+(x+4)+' '+(y+4)+'h1v1h-1z'
 return '<svg class="qr" role="img" aria-label="Mã QR chuyển khoản" xmlns="http://www.w3.org/2000/svg" width="'+size+'" height="'+size+'" viewBox="0 0 '+n+' '+n+'" shape-rendering="crispEdges"><rect width="'+n+'" height="'+n+'" fill="#fff"/><path d="'+path+'" fill="#000"/></svg>'
}
// The account for a warehouse: its branch account first, then the company account.
export function accountFor(settings,branch){
 const pick=settings?.['bank:'+branch]??settings?.['bank:0']
 return pick?.active!==false&&validAccount(pick)?pick:null
}
