import {gzipSync} from 'node:zlib'

export const temporary=id=>/^(sessions|bootstrap)-/.test(id)
export const epochPage=epoch=>gzipSync(JSON.stringify([epoch]),{level:0})
const epochBytes=epochPage('00000000-0000-0000-0000-000000000000').length

// Count the complete restorable book, including space for a fresh UUID.
export function measure(entries){
 let pages=0,bytes=0
 for(const [id,value] of entries){
   if(temporary(id))continue
   const length=(value.body??value).length
   pages++
   bytes+=id==='meta-0'?Math.max(epochBytes,length):length
 }
 return {pages,bytes}
}
export function fitsWrite(count,bytes){
 return count<490&&bytes<=8000000
}
export function capacityAlerts({pages,bytes}){
 if(![pages,bytes].every(n=>Number.isSafeInteger(n)&&n>0))throw Error('Sai số đo dung lượng sổ.')
 const alerts=[]
 if(pages>=392)alerts.push('BACKUP_PAGES')
 if(bytes>=6400000)alerts.push('BACKUP_BYTES')
 if(!fitsWrite(pages,bytes))alerts.push('BACKUP_LIMIT')
 return alerts
}
