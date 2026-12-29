import { artwork } from '../../web/artwork.mjs';
import type { Design } from './design.ts';
import type { Language } from '../public.ts';

const question = {
  tr: 'Sadece bende mi?', en: 'Is it just me?', de: 'Nur bei mir?', es: '¿Solo me pasa a mí?', fr: 'Ça vient de chez moi ?',
};

export function illustration(design: Design, lang: Language) {
  const bubble = design === 'comic' ? `<span>${question[lang]}</span>` : '';
  return `<div class="drawing" aria-hidden="true">${bubble}${artwork[design]}</div>`;
}

// Keep the independent reader self-contained. All artwork is decorative.
// State colours belong to the measurements and never to the theme.
export const designCss = `
 [data-design]{font-family:system-ui,sans-serif}
 [data-design] :is(.wrap, main, footer){width:min(70rem,90%)}
 [data-design] .wrap{padding-block:1rem}
 [data-design] .identity{font-size:1.14rem}
 [data-design] main{padding-top:1.8rem}
 .cover{display:grid;grid-template-columns:minmax(0,1fr) 29%;align-items:center;gap:4%;margin:0 0 1.5rem}
 .cover h1{font-size:clamp(1.85rem,4.1vw,3.65rem);letter-spacing:-.055em;line-height:1.06}
 .drawing{min-width:0;text-align:center}
 .drawing svg{display:block;width:100%;height:clamp(9rem,16vw,13rem);margin:auto}
 .cover .summary{padding:1rem 1.2rem}
 [data-design] .summary .kind{font-size:1.12rem}
 [data-design] .summary .shortcuts a{padding-block:.25rem}
 [data-design] nav a[rel=noreferrer]{background:var(--accent);color:white;border-radius:2rem}
 [data-design] :where(.history-filters,.sheet,.summary,article,.timeline,.heading){min-width:0}
 [data-design=layers]{background:radial-gradient(ellipse at 76% 11rem,#d5eee7,transparent 28rem) no-repeat,#f7fbf9;color:#103834}
 [data-design=layers] h1{font-weight:510}
 [data-design=layers] :is(.sheet,article,.summary){border-color:#b7d3cc;border-radius:1rem;box-shadow:0 9px 26px -20px #124d42a8}
 [data-design=comic]{background:#ded4f6;color:#211c29}
 [data-design=comic] header{background:#fffef6;border-bottom:2px solid}
 [data-design=comic] .cover{grid-template-columns:32% minmax(0,1fr);gap:5%}
 [data-design=comic] .drawing{grid-column:1;grid-row:1;background:radial-gradient(#34275146 1px,transparent 1px) center/6px 6px}
 [data-design=comic] .drawing span{display:block;margin:.4rem auto 1rem;max-width:12em;padding:.62em 1em;background:#fffef6;border-radius:55% 49%;border:2px solid;box-shadow:-3px 3px;font-size:clamp(1rem,1.85vw,1.46rem);font-weight:900;letter-spacing:-.05em;transform:rotate(-6deg) skew(-9deg);line-height:1;text-transform:uppercase;text-wrap:balance}
 [data-design=comic] .drawing svg{height:clamp(6rem,12vw,10rem)}
 [data-design=comic] h1{font-weight:820}
 [data-design=comic] :is(.sheet,article,.summary){border:2px solid #211c29;border-radius:2px;box-shadow:5px 5px #211c29;background:#fffef6}
 [data-design=comic] .cover>div:first-child{border:2px solid;background:#ffbe91;box-shadow:6px 6px #211c29;padding:clamp(1rem,2vw,1.8rem)}
 [data-design=comic] .summary{margin-top:1rem;box-shadow:none}
 [data-design=comic] :is(.context,footer,.heading small,main>p,main>.back-history){color:#302741}
 [data-design=comic] nav a[aria-current]{background:#211c29;color:#fff;box-shadow:none;border-radius:2rem}
 [data-design=xray]{background:#fffcf4;color:#1c1917}
 [data-design=xray] header{background:transparent;border-bottom:1px solid}
 [data-design=xray] .cover{border-block:1px solid;padding-block:1.35rem;grid-template-columns:minmax(0,1fr) 39%}
 [data-design=xray] .drawing svg{height:auto}
 [data-design=xray] :is(.sheet,article,.summary,nav a[rel=noreferrer]){border-radius:0}
 [data-design=xray] :is(.sheet,article,.summary){border-color:#292727;box-shadow:none}
 [data-design=xray] .heading h2{padding-left:.6em;border-left:.28em solid #143fbd}
 [data-design=xray] :is(.identity,time){font-family:monospace}
 [data-design=desktop]{background:#1a3786;color:#192137}
 [data-design=desktop] .skip:focus{display:inline-block;margin:.5rem;padding:.6rem 1rem;background:white;color:#192137;outline:3px solid white}
 [data-design=desktop] header{background:#f3f1e9;border-bottom:2px solid #141d38}
 [data-design=desktop] :is(main,footer){background:#fffef9;border:5px ridge #d9dbe3;box-shadow:7px 7px #0c183e88;margin-block:1.7rem;padding:clamp(1rem,2.4vw,2rem)}
 [data-design=desktop] footer{margin-bottom:2.5rem}
 [data-design=desktop] :is(.sheet,article,.summary){border-radius:0;border:2px inset #d2d4df}
 [data-design=desktop] .heading{background:#1b3788;color:white;padding:.6rem .85rem;font-family:monospace}
 [data-design=desktop] .heading :is(small,a){color:white}
 [data-design=desktop] .cover{display:block;position:relative;isolation:isolate;padding:clamp(1.5rem,4vw,3.5rem) 4%}
 [data-design=desktop] .cover>div:first-child{background:#e7e6df;border:4px outset #f0eee9;box-shadow:6px 6px #10173188;padding:.28rem;max-width:68%}
 [data-design=desktop] .cover h1{color:white;background:linear-gradient(90deg,#132f83,#324f97);padding:.55em;font-size:clamp(1.35rem,2.6vw,2.05rem);letter-spacing:-.025em}
 [data-design=desktop] .cover .summary{margin-top:.35rem;gap:.6rem}
 [data-design=desktop] .drawing{position:absolute;inset:0;z-index:-1;background:#1b3988}
 [data-design=desktop] .drawing svg{height:100%;width:100%}
 [data-design=desktop] nav a{border:2px outset #e2e6ee;border-radius:0;background:#e5e6ee}
 [data-design=desktop] nav a[aria-current]{border-style:inset;box-shadow:none}
 [data-design] .summary:is(.incident,.maintenance,.notice,.resolved){background:var(--wash);border-color:var(--edge,var(--tone))}
 [data-design] article:is(.incident,.maintenance,.notice,.resolved){border-left:3px solid var(--tone)}
 @media(max-width:44rem){
  .cover,[data-design=comic] .cover,[data-design=xray] .cover{display:flex;gap:.8rem;flex-direction:column;align-items:stretch}
  .drawing svg,[data-design=comic] .drawing svg,[data-design=xray] .drawing svg{height:5.4rem;width:auto;max-width:100%}
  [data-design=comic] .drawing{display:flex;order:-1;align-items:center}
  [data-design=comic] .drawing svg{width:46%}
  [data-design=comic] .drawing span{font-size:1rem;margin:.3rem;padding:.7rem}
  [data-design=desktop] :is(main,footer){width:94%;padding:.6rem}
  [data-design=desktop] .cover{padding:4.25rem .6rem .85rem}
  [data-design=desktop] .cover>div:first-child{max-width:100%}
  [data-design=desktop] .drawing svg{height:9rem;max-width:none}
  [data-design=desktop] .cover .summary{padding:.65rem}
  .cover .summary{padding:.85rem}
  [data-design] .summary .kind{font-size:1rem}
  [data-design] main{padding-top:1rem}
 }
`;

export const subscriberDesignCss = `
 body[data-design=layers]{background:#eef8f4}
 body[data-design=comic]{background:#ded4f6;color:#211c29}
 [data-design=comic] article{background:#fffef6;border:2px solid #211c29;border-radius:2px;box-shadow:6px 6px #211c29}
 body[data-design=xray]{background:#fffcf4}
 [data-design=xray] article{border:1px solid #211c29;border-top:8px solid #143fbd;border-radius:0}
 body[data-design=desktop]{background:#1a3786}
 [data-design=desktop] article{border:5px ridge #d9dbe3;border-radius:0;box-shadow:6px 6px #0c183e88}
 [data-design=desktop] main>:is(nav,a,footer){background:white;padding:.7rem}
`;
