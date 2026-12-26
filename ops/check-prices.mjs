import {read,original} from '../../production-opening/image.mjs'
const live=await read(),file=original()
const by=new Map(live.cat.rows.map(r=>[r.C,r]))
const out={rows:file.rows.length,snapshotRows:live.cat.rows.length,snapshotHash:live.snap.hash.slice(0,12)}
for(const k of ['H','I','J','K'])out[k+'_match']=file.rows.filter(r=>by.get(r.C)?.[k]===r[k]).length
out.headers=['H','J','K'].map(k=>live.cat.headers[k]).join(' | ')
out.listShows=live.cat.products.length&&Object.keys(live.cat.products[0]).join('')
out.ledgerProducts='see workspace'
console.log(JSON.stringify(out))
