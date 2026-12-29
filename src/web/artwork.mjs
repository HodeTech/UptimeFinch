import { drawMascot } from './comic.mjs';

// These pictures have no operational meaning. Never infer service counts, times
// or health from them or interpolate tenant content into SVG.
const layers = `<svg viewBox="0 0 380 306" aria-hidden="true">
<defs>
 <linearGradient id="uf-glass" x2=".7" y2="1"><stop stop-color="#fff"/><stop offset=".65" stop-color="#c5eee3"/><stop offset="1" stop-color="#83bdb5"/></linearGradient>
 <linearGradient id="uf-edge"><stop stop-color="#6bb7a9"/><stop offset=".42" stop-color="#defff6"/><stop offset=".51" stop-color="#fff"/><stop offset=".63" stop-color="#a3ddd5"/><stop offset="1" stop-color="#508a85"/></linearGradient>
 <linearGradient id="uf-gold" x2=".75" y2="1"><stop stop-color="#fff3c6"/><stop offset="1" stop-color="#ffbe6b"/></linearGradient>
 <linearGradient id="uf-brass"><stop stop-color="#d88636"/><stop offset=".27" stop-color="#ffe199"/><stop offset=".52" stop-color="#fff7cf"/><stop offset="1" stop-color="#dc8736"/></linearGradient>
</defs>
<path d="M30 10v238M354 10v240M192 0v300" stroke="#227265" stroke-dasharray="1 5" opacity=".6"/>
${[2,1,0].map((n) => `<g transform="translate(${n === 1 ? 0 : 16} ${n*65+6})" stroke="white" stroke-width="1.7">
 <path fill="url(#uf-${n===1?'brass':'edge'})" d="M12 73v23q0 6 11 11l134 60q17 8 34 0l135-60q11-5 11-12V72"/>
 <path fill="url(#uf-${n===1?'gold':'glass'})" opacity=".92" d="M22 64 158 4q16-7 33 0l136 60q21 9 0 19l-136 61q-17 8-34 0L22 83Q2 73 22 64Z"/>
 <path fill="none" stroke-width="1" d="M31 69 162 11q13-6 25 0l130 58q10 4 0 9l-129 58q-12 6-25 0L31 78q-10-5 0-9Z"/>
 <path d="M286 112l16-7" stroke="#254340" stroke-width="5" stroke-linecap="round"/><path d="M286 112l16-7" stroke-width="2.5"/>
</g>`).join('')}
<path d="m159 75 31-15 31 15-31 15Zm0 8 31 15 31-15" stroke="#285950" stroke-width="2.8" fill="none"/>
</svg>`;

const desktop = `<svg viewBox="0 0 360 190" preserveAspectRatio="xMidYMid slice" aria-hidden="true" shape-rendering="crispEdges">
<defs><pattern id="uf-pixel" width="4" height="4" patternUnits="userSpaceOnUse"><rect width="1.5" height="1.5" fill="#fff" opacity=".27"/></pattern></defs>
<rect width="360" height="190" fill="#1b3988"/>
<path fill="#ffb557" d="M112 98V72h5V61h10V52h9v-5h30v5h11v9h9v9h5v28Z"/>
<path fill="#597dca" d="M0 67h35v9h21v10h17v10h46V84h25V72h20v-6h25V52h22V41h16V31h19v9h25v10h9v10h24v6h22v11h34v113H0Z"/>
<path fill="#384d9e" d="M0 97h48V85h20v-8h14v8h30v13h17v10h18v12h28v-11h31V98h27V84h27V72h29v15h20v11h51v92H0Z"/>
<path fill="#12296c" d="M0 119h30v-19h23v15h11v7h29v12h33v15h30v11h59v-10h25v-12h26v-13h22v-10h26v-9h46v84H0Z"/>
<rect width="360" height="190" fill="url(#uf-pixel)"/>
</svg>`;

const xray = `<svg viewBox="0 0 420 256" aria-hidden="true">
<defs><pattern width="18" height="18" patternUnits="userSpaceOnUse" id="uf-grid"><path d="M0 18V0h18" fill="none" stroke="#6488ec"/></pattern><clipPath id="uf-cut"><rect x="210" width="210" height="256"/></clipPath></defs>
<rect width="420" height="256" fill="#ffc4a2"/>
<g transform="rotate(-11 210 128)" stroke="#211914" stroke-width="2">
<rect x="60" y="37" width="300" height="195" rx="16" fill="#211914"/>
<rect x="60" y="29" width="300" height="195" rx="16" fill="#ff6935"/>
<rect x="85" y="58" width="210" height="132" rx="6" fill="#fff2de"/>
<path d="M85 93h160M85 136h158M104 75h27m-27 40h80" stroke-width="4"/>
<path d="M106 149v28m6 0v-28m6 0v28m8 0v-28m4 0v28m4 0v-28m8 0v28m6 0v-28m5 0v28m10 0v-28m6 0v28m4 0v-28m6 0v28" stroke-width="3"/>
</g>
<g clip-path="url(#uf-cut)"><rect width="420" height="256" fill="#123cbe"/><rect width="420" height="256" fill="url(#uf-grid)"/>
<g transform="rotate(-11 210 128)" stroke="#e8f7ff" fill="none">
<rect x="60" y="29" width="300" height="195" rx="16" stroke-width="2"/>
<rect x="66" y="35" width="288" height="183" rx="12"/>
${Array.from({length:14},(_,i)=>`<circle cx="173" cy="127" r="${24+i*5}" stroke-width="${i%4===0?1.4:.6}"/>`).join('')}
<path d="m220 142 59-78 41 22-12 27-30-9Z" fill="#173fbd" stroke-width="2"/><circle cx="293" cy="85" r="14"/><circle cx="293" cy="85" r="8"/>
<path d="M277 154v31h38v-31Zm9 8h19v15h-19ZM332 42v163H225M241 40v12h71l29 37v121H226"/>
</g></g><path stroke="white" d="M210 0v256" stroke-width="2"/></svg>`;
export const artwork = { layers, comic: drawMascot('theme-dots'), desktop, xray };
