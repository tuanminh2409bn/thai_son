import {glyphs} from './phosphor.js'
export function icon(name,size=18) {
 return `<svg aria-hidden="true" viewBox="0 0 256 256" width="${size}" height="${size}" fill="currentColor">${glyphs[name]}</svg>`
}
export const mark='<img class="horse" src="/horse.png" width="32" height="32" alt="">'
export const wordmark='<img class="wordmark" src="/thaison.png" width="180" height="54" alt="Thái Sơn">'
const colors=[
 ['#106749','#81ad29'],['#18509c','#38b6c3'],['#ba3529','#f89537'],
 ['#146084','#46abba'],['#845024','#bf9939'],['#007385','#43b38e'],
 ['#b05210','#ebb926'],['#233e80','#6aa8ce'],['#395c22','#92b336'],['#283c47','#e1a126']
]
// All packaging is illustrative. Only validated product codes, units and numbers enter the artwork.
export function pack(p,i) {
 const [a,b]=colors[i%colors.length]
 const svg=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="33 0 114 152">
 <defs>
 <linearGradient id="film"><stop stop-color="#131b25" stop-opacity=".32"/><stop offset=".07" stop-color="white" stop-opacity=".4"/><stop offset=".16" stop-opacity=".07"/><stop offset=".48" stop-color="white" stop-opacity=".08"/><stop offset=".85" stop-opacity="0"/><stop offset=".95" stop-opacity=".19"/><stop offset="1" stop-color="white" stop-opacity=".45"/></linearGradient>
 <radialGradient id="s"><stop stop-color="#182819" stop-opacity=".36"/><stop offset="1" stop-color="#182819" stop-opacity="0"/></radialGradient>
 <clipPath id="clip"><path d="M48 13Q90 16 132 13L130 22Q137 73 131 125L134 138Q90 144 46 138L49 125Q42 72 50 22Z"/></clipPath></defs>
 <ellipse cx="91" cy="140" rx="65" ry="8" fill="url(#s)"/>
 <g clip-path="url(#clip)"><rect width="180" height="150" fill="#fffef7"/>
 <path d="M42 0h96v23Q89 29 42 23Z" fill="${a}"/>
 <path d="M45 18Q86 21 135 18" stroke="white" stroke-dasharray="2 2" opacity=".65"/>
 <path d="M61 30q11 0 10 10q-9-1-10-10 M71 37q1-8 10-9q-1 10-10 12" fill="${a}"/>
 <g font-family="Arial,sans-serif" font-weight="bold"><text x="81" y="38" font-size="7" fill="${a}">THÁI SƠN</text>
 <text x="90" y="53" text-anchor="middle" font-size="7.5" letter-spacing="1.2" fill="${a}">${p.unit==='bao'?'PHÂN BÓN':'THÁI SƠN'}</text>
 <text x="90" y="73" text-anchor="middle" font-size="${p.sku.length>5?17:20}" fill="${a}">${p.sku.slice(0,7)}</text>
 <circle cx="112" cy="90" r="12" fill="#ffc535"/>
 <path d="M42 86Q75 78 139 113V141H41" fill="${b}"/>
 <path d="M40 112Q92 94 137 89V150H40Z" fill="${a}"/>
 <path d="M40 113Q95 94 138 89 M44 129Q74 102 138 91 M63 132Q90 102 139 91 M84 130Q99 106 135 93" stroke="white" fill="none" stroke-width="2" opacity=".8"/>
 <path d="M43 126Q90 131 137 126V132H43" fill="${b}"/>
 <text x="121" y="122" text-anchor="end" font-size="8" fill="white">${p.kg?p.kg.toLocaleString('vi-VN')+' kg':p.unit}</text></g>
 <rect width="90" height="150" x="45" fill="url(#film)"/>
 <path d="M48 21L68 28 51 24M132 23L115 34 132 27M47 124L60 112 46 121M131 117L116 128 133 120M54 130L65 134 47 133" fill="#262a33" opacity=".14"/>
 </g></svg>`
 return '<img class="pack" alt="" src="data:image/svg+xml,'+encodeURIComponent(svg)+'">'
}

export const emptyArt=`<svg width="170" height="126" viewBox="0 0 170 126" aria-hidden="true">
 <ellipse fill="#e4edfc" cx="84" cy="110" rx="62" ry="6"/>
 <path fill="#e9f2ff" d="M38 103C16 84 23 48 50 41Q71 36 82 22C114-5 163 49 139 89L124 105Z"/>
 <g stroke="#89b2ff" stroke-linecap="round" stroke-linejoin="round" stroke-width="2">
 <path d="M28 32h10m-5-5v10m100 38h12m-6-6v12M31 80h7m-3-4v8"/>
 <g transform="rotate(-8 82 63)"><path fill="#b4cff9" d="M56 28h61v72H56Z"/>
 <path fill="white" d="M49 21h62v81l-8-5-8 5-8-5-8 5-8-5-8 5-7-5-7 5Z"/>
 <path d="M62 57h35M62 66h26M62 76h19" stroke-width="3" stroke="#c5dcff"/>
 <path fill="none" d="M70 31h-7l4 16h18l4-12H66m5 15h1m10 0h1" stroke="#3577e5"/>
 </g></g><circle cx="115" cy="87" r="19" fill="#347af0" stroke="white" stroke-width="3"/>
 <path stroke="white" stroke-linecap="round" stroke-width="3" d="M107 87h16m-8-8v16"/></svg>`
