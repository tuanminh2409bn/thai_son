// OOXML only. Text stays inline, including strings that start with "=".
const utf8=new TextEncoder()
const decoder=new TextDecoder('utf-8',{fatal:true})
const escapeXml=v=>String(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const mime='application/vnd.openxmlformats-officedocument.spreadsheetml.'
const main='http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const doc='http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const rels='http://schemas.openxmlformats.org/package/2006/relationships'
const crcTable=Uint32Array.from({length:256},(_,n)=>{
 for(let j=0;j<8;j++)n=n&1?0xedb88320^(n>>>1):n>>>1
 return n
})
function crc(data){
 let n=-1
 for(const byte of data)n=crcTable[(n^byte)&255]^(n>>>8)
 return (n^-1)>>>0
}
const u16=n=>[n&255,n>>>8&255]
const u32=n=>[...u16(n),...u16(n>>>16)]
function zip(parts){
 const files=[],directory=[]
 let size=0
 for(const [name,xml] of Object.entries(parts)){
   const path=utf8.encode(name),bytes=utf8.encode(xml)
   const fields=[20,0,0,0,0,0,0,0,33,0,...u32(crc(bytes)),...u32(bytes.length),...u32(bytes.length),...u16(path.length),0,0]
   const header=Uint8Array.from([80,75,3,4,...fields,...path])
   files.push(header,bytes)
   directory.push(...[80,75,1,2,20,0,...fields,...Array(10).fill(0),...u32(size),...path])
   size+=header.length+bytes.length
 }
 const count=u16(files.length/2)
 return new Blob([...files,Uint8Array.from([...directory,80,75,5,6,0,0,0,0,...count,...count,...u32(directory.length),...u32(size),0,0])],{type:mime+'sheet'})
}
export function excel(sheets){
 const names=Object.keys(sheets)
 const each=fn=>names.map((name,i)=>fn(i+1,escapeXml(name))).join('')
 const parts={
  '[Content_Types].xml':`<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${mime}sheet.main+xml"/>${each(n=>`<Override PartName="/xl/worksheets/sheet${n}.xml" ContentType="${mime}worksheet+xml"/>`)}</Types>`,
  '_rels/.rels':`<Relationships xmlns="${rels}"><Relationship Id="rId1" Type="${doc}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
  'xl/workbook.xml':`<workbook xmlns="${main}" xmlns:r="${doc}"><sheets>${each((n,name)=>`<sheet name="${name}" sheetId="${n}" r:id="rId${n}"/>`)}</sheets></workbook>`,
  'xl/_rels/workbook.xml.rels':`<Relationships xmlns="${rels}">${each(n=>`<Relationship Id="rId${n}" Type="${doc}/worksheet" Target="worksheets/sheet${n}.xml"/>`)}</Relationships>`
 }
 names.forEach((name,i)=>{
   const rows=sheets[name]
   if(rows.length>1048576||rows[0].length>26)throw Error('Báo cáo quá lớn. Vui lòng thu hẹp kỳ.')
   const xml=rows.map((row,j)=>'<row r="'+(j+1)+'">'+row.map((value,k)=>{
     const id=String.fromCharCode(65+k)+(j+1)
     return typeof value==='number'?`<c r="${id}"><v>${value}</v></c>`:`<c r="${id}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(value)}</t></is></c>`
   }).join('')+'</row>').join('')
   parts['xl/worksheets/sheet'+(i+1)+'.xml']=`<worksheet xmlns="${main}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" state="frozen"/></sheetView></sheetViews><cols><col min="1" max="26" width="23" customWidth="1"/></cols><sheetData>${xml}</sheetData></worksheet>`
 })
 return zip(parts)
}

function requireValid(ok,message='Tệp Excel không đúng mẫu hoặc bị hỏng.'){
 if(!ok)throw Error(message)
}
export async function readParts(buffer){
 const data=new Uint8Array(buffer),v=new DataView(buffer)
 const short=i=>v.getUint16(i,true),long=i=>v.getUint32(i,true)
 let end=data.length-22
 requireValid(end>=0&&end<=2_000_000&&long(end)===0x06054b50&&short(end+10)<=100)
 const files=new Map()
 let at=long(end+16),remaining=8_000_000
 for(let i=0;i<short(end+10);i++){
   requireValid(long(at)===0x02014b50)
   const name=decoder.decode(data.slice(at+46,at+46+short(at+28)))
   const compressed=long(at+20),size=long(at+24),method=short(at+10),offset=long(at+42),checksum=long(at+16)
   at+=46+short(at+28)+short(at+30)+short(at+32)
   if(!/^xl\/(?:worksheets\/sheet\d+|workbook|sharedStrings|_rels\/workbook\.xml\.rels)\.?(?:xml)?$/.test(name))continue
   requireValid(!files.has(name)&&long(offset)===0x04034b50&&size<=remaining&&[0,8].includes(method))
   const start=offset+30+short(offset+26)+short(offset+28)
   requireValid(start+compressed<=end)
   remaining-=size
   let bytes=data.subarray(start,start+compressed)
   if(method===8){
     const reader=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader()
     bytes=new Uint8Array(size)
     let pos=0
     while(true){
       const {done,value}=await reader.read()
       if(done)break
       if(pos+value.length>size){await reader.cancel();throw Error('Tệp nén vượt giới hạn.')}
       bytes.set(value,pos);pos+=value.length
     }
     requireValid(pos===size)
   }
   requireValid(bytes.length===size&&crc(bytes)===checksum)
   const xml=decoder.decode(bytes)
   requireValid(!/<!DOCTYPE|<!ENTITY/i.test(xml))
   files.set(name,xml)
 }
 return files
}
export async function readTemplate(file,headers){
 requireValid(file&&file.size<=2_000_000,'Chọn một tệp .xlsx tối đa 2 MB.')
 const files=await readParts(await file.arrayBuffer())
 const parse=path=>{
   const xml=files.get(path)
   requireValid(xml)
   const node=new DOMParser().parseFromString(xml,'application/xml')
   requireValid(!node.querySelector('parsererror'))
   return node
 }
 const sheets=parse('xl/workbook.xml').querySelectorAll('sheet')
 requireValid(sheets.length===1,'Chỉ nhập tệp có đúng một trang tính.')
 const rel=[...parse('xl/_rels/workbook.xml.rels').querySelectorAll('Relationship')].find(r=>r.getAttribute('Id')===sheets[0].getAttributeNS(doc,'id'))
 const path=rel?.getAttribute('Target')
 requireValid(/^(?:\/xl\/)?worksheets\/sheet\d+\.xml$/.test(path))
 const sheet=parse(path.startsWith('/')?path.slice(1):'xl/'+path)
 requireValid(!sheet.querySelector('f'),'Chỉ nhập giá trị, không nhập công thức.')
 const shared=files.has('xl/sharedStrings.xml')?[...parse('xl/sharedStrings.xml').querySelectorAll('si')].map(s=>s.textContent):[]
 const result=[]
 for(const row of sheet.querySelectorAll('sheetData row')){
   const values=headers.map(()=>''),seen=new Set()
   for(const cell of row.querySelectorAll('c')){
     const ref=cell.getAttribute('r')
     const type=cell.getAttribute('t')||'n'
     const raw=cell.querySelector('v')?.textContent??''
     const value=type==='inlineStr'?cell.querySelector('is')?.textContent:type==='s'?shared[Number(raw)]:raw
     if(value==='')continue
     requireValid(typeof value==='string'&&['n','s','inlineStr','str'].includes(type)&&/^[A-Z]\d+$/.test(ref))
     const col=ref.charCodeAt(0)-65
     requireValid(col<values.length&&!seen.has(col))
     seen.add(col);values[col]=value.trim()
   }
   if(values.some(Boolean))result.push(values)
   requireValid(result.length<=501,'Mỗi lần kiểm tra tối đa 500 dòng.')
 }
 requireValid(result.length>1&&JSON.stringify(result.shift())===JSON.stringify(headers),'Sai tên cột, thứ tự cột hoặc chưa có dữ liệu.')
 return result
}
