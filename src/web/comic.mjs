// Original artwork shared by the static website and the independent HTML surfaces.
export function drawMascot(pattern = 'dots') {
  return `<svg class="comic" aria-hidden="true" viewBox="0 0 555 318" xmlns="http://www.w3.org/2000/svg">
<defs><pattern id="${pattern}" width="6" height="6" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1.25" fill="#482969"/></pattern></defs>
<g stroke="#211c29" stroke-linecap="round" stroke-width="5" stroke-linejoin="round" fill="none">
<ellipse cx="277" cy="294" rx="179" ry="10" fill="#211c29"/>
<path d="M190 126Q63 90 115 171L86 179Q-.5 59 183 111" fill="#201b29"/>
<path d="M84 169C42 175 40 214 67 221 66 240 83 250 99 235 117 242 129 226 117 208 132 196 151 222 154 205 158 181 131 163 113 166Z" fill="#fffdf5"/>
<path d="M63 221q-1-14 8-18M98 231q-9-11 3-23M83 171l31-10 4 13-30 8Z"/>
<path d="M214 190Q247 254 194 274M318 203Q287 248 351 274" stroke-width="21"/>
<path fill="#f7935e" d="M201 245Q216 238 225 256L219 281Q211 292 130 282 105 278 121 254 132 236 159 251L175 263Z M334 251Q351 237 361 262 402 232 416 268 430 295 332 285L313 279Q302 246 321 248Z"/>
<path d="M123 270Q145 279 219 272M317 267Q335 280 415 274"/>
<g transform="rotate(-9 273 135)">
<rect x="162" y="34" width="232" height="178" rx="24" fill="#ac97ce"/>
<rect x="155" y="30" width="236" height="178" rx="24" fill="url(#${pattern})"/>
<rect x="132" y="26" width="222" height="179" rx="26" fill="#fffef6"/>
<rect x="153" y="47" width="181" height="124" rx="18" fill="#e1d6fd"/>
<path d="M154 154V64Q154 47 171 47H316Q333 47 333 66C286 46 191 55 154 154Z" fill="#bba1e4" stroke-width="0"/>
<path d="M163 187h30m12 0h8"/>
<circle cx="312" cy="187" r="5" fill="#f19153" stroke-width="3"/>
<g fill="#211c29"><ellipse cx="211" cy="105" rx="8" ry="18"/><ellipse cx="279" cy="100" rx="8" ry="18"/></g>
<path d="M196 83l28-11M262 71l31 6" stroke-width="6"/>
<path d="M226 137Q245 149 270 134" stroke-width="6"/>
</g>
<path d="M393 161Q505 211 438 108" stroke-width="20"/>
<path d="M424 133L455 119Q447 104 460 87 465 80 457 74 443 69 436 83L425 48C420 29 400 35 405 54L408 68C389 56 378 77 387 86 370 93 380 114 397 117L418 121Z" fill="#fffdf5"/>
<path d="M408 69l5 15q-6 12-19 2M389 87q20 6 12 18m38-19q-15 4-10 22m-7 28 38-14"/>
<path d="m462 35 14-15m-5 36 22-5M387 34l-9-17M63 46 40 29m36 4L65 8m-9 55-25-6" stroke-width="6"/>
</g></svg>`;
}
export const mascot = drawMascot();
