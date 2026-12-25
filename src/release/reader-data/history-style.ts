export const historyCss = `
 .operational{--tone:#238363;--wash:#e5f5ed;--ink:#15523e}
 .degraded{--tone:#b07a1c;--wash:#fdf6e7;--ink:#795014}
 .down{--tone:#ba4835;--wash:#fdf0ec;--ink:#8f3523}
 .unknown{--tone:#828f89}
 .regions,.report-times,.daily li,.history-filters div{display:flex;align-items:center;flex-wrap:wrap;gap:.4rem 1rem}
 .readings small,.manual-services{display:block;margin-top:.32rem}
 .day-rates{display:flex;flex-wrap:wrap;align-items:baseline;gap:.35rem 1.1rem;color:#425950;font-size:.87rem;margin-top:.8rem;font-variant-numeric:tabular-nums}
 .day-rates strong{color:#1a392f;margin-inline-start:.2rem}
 .daily .day-rates{flex-basis:100%;margin-top:.18rem}
 .trend,.back-history{display:block;margin-top:.95rem}
 .trend{text-decoration:none;padding-block:.35rem}
 .trend:hover .range>span:last-child{text-decoration-thickness:2px}
 .bars{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);gap:2px;margin-bottom:.32rem}
 .bars i{height:1.38rem;background:var(--tone);border-radius:2px}
 .bars .gap{background-image:repeating-linear-gradient(135deg,transparent 0 3px,#fff9 3px 5px)}
 .short-date{display:none}
 .trend .range>span:last-child,.paging a{color:var(--accent);text-decoration:underline;font-weight:600}
 .history-filters{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:1rem;margin-top:1.25rem;align-items:end}
 .history-filters label{font-size:.9rem;font-weight:600;min-width:0}
 .history-filters select,.history-filters input,.history-filters button{
   display:block;margin-top:.35rem;padding:.6rem;border-radius:.42rem;border:1px solid #78867f;background:white;color:inherit;min-height:2.9rem;min-width:0;max-width:100%;font:400 1rem/1.4 system-ui}
 .history-filters select,.history-filters input{width:100%;text-overflow:ellipsis}
 .history-filters button{background:var(--accent);color:white;cursor:pointer;font-weight:620;padding-inline:1rem;border-color:transparent;margin:0}
 .history-filters button:hover{filter:brightness(.82)}
 .history-filters a,.report-times a{padding-block:.5rem}
 .history-filters small{grid-column:1/-1}
 .daily>small{display:block;margin:.55rem 0 .7rem}
 .daily summary{padding:.7rem 0}
 .daily details+details,.daily li,.report-times{border-top:1px solid #dfe6e1}
 .daily li{margin:0;padding:.65rem 0}
 .daily li>time{min-width:8rem}
 .report-times{margin-top:.95rem;padding-top:.5rem;font-size:.86rem}
 .report-times a,.paging a[rel="next"]{margin-left:auto}
 @media(max-width:50rem){.history-filters{grid-template-columns:repeat(2,minmax(0,1fr))}}
 @media(max-width:40rem){
   .bars i:nth-last-child(n+31),.wide-date{display:none}
   .short-date{display:inline}
   .history-filters{grid-template-columns:minmax(0,1fr);gap:.7rem}
   .history-filters button{flex:1}
   .report-times a{margin-left:0}
   .daily li>time{width:100%}
 }
`;
