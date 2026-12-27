export const STYLES = `
.synthetic-notice{text-align:center;padding:10px;background:#fff0c7;color:#442f00}
:root {
  color-scheme: light;
  --ink: #202c27;
  --muted: #4c5f56;
  --line: #dce4dc;
  --surface: #fff;
  --wash: #f7f8f5;
  --quiet: #eef3ed;
  --primary: #205c48;
  --focus: #2258b4;
  --radius: 12px;
}
*, *::before, *::after { box-sizing: border-box; }
body { margin: 0; min-block-size: 100svh; display: grid; grid-template-rows: auto 1fr auto; background: var(--wash); color: var(--ink); font: 1rem/1.55 system-ui, sans-serif; }
header, footer { background: var(--wash); }
header { border-bottom: 1px solid var(--line); }
footer { border-top: 1px solid var(--line); }
.wrap { width: min(100% - 2rem, 59rem); margin-inline: auto; }
.bar, .navlinks, .locale, .actions, .row { display: flex; align-items: center; flex-wrap: wrap; gap: .65rem 1rem; }
.bar { justify-content: space-between; min-block-size: 4rem; padding-block: .65rem; }
.masthead { width: 100%; display: grid; grid-template-columns: auto minmax(0,1fr) auto; align-items: center; gap: .25rem 1rem; }
.navlinks, .locale { gap: .35rem; }
.navlinks { justify-content: center; }
.navlinks a, .locale a, .footer-links a, .segment a {
  display: inline-flex; align-items: center; min-block-size: 2.5rem;
  border-radius: 7px; padding: .35rem .65rem; font-size: .875rem; font-weight: 630;
}
.navlinks a, .locale a, .segment a { color: var(--muted); text-decoration: none; }
.navlinks a:hover, .locale a:hover, .segment a:hover { color: var(--primary); background: var(--quiet); }
.navlinks a[aria-current="page"], .locale a[aria-current="page"], .segment a[aria-current="page"] { color: #1d513e; background: #e6eee5; box-shadow: inset 0 -3px var(--primary); }
.footer-links { justify-content: flex-start; }
.brand { display: inline-flex; align-items: center; gap: .6rem; min-inline-size: 0; overflow-wrap: anywhere; text-decoration: none; font-weight: 700; color: var(--ink); letter-spacing: -.02em; }
.masthead .brand { max-inline-size: 16rem; }
.brand::before {
  content: ""; inline-size: 1.42rem; block-size: 1.42rem; flex: 0 0 1.42rem;
  border: 1px solid #31674e; border-radius: 6px; background: #326a52; box-shadow: inset 0 0 0 4px #e3ece1;
}
main { padding-block: clamp(1.4rem, 4vw, 2.75rem) 3.5rem; }
main:focus { outline: none; }
h1, h2, h3, h4, p, dd, li, code, summary { overflow-wrap: anywhere; }
pre { white-space: pre-wrap; overflow-wrap: anywhere; }
h1, h2, h3 { line-height: 1.18; margin: 0; }
h1 { font-size: clamp(1.83rem, 4.5vw, 2.8rem); font-weight: 670; letter-spacing: -.047em; }
h2 { font-size: 1.2rem; font-weight: 670; letter-spacing: -.024em; }
h3 { font-size: 1.025rem; font-weight: 650; }
h4 { font-size: .95rem; font-weight: 650; margin-block: .6rem 0; }
p { margin: .55rem 0 0; }
a { color: #23604c; text-underline-offset: .18em; text-decoration-thickness: .08em; }
a:hover { color: #143e30; }
:focus-visible { outline: 3px solid var(--focus); outline-offset: 3px; }
.skip { position: absolute; inset-inline-start: .8rem; top: -10rem; padding: .65rem .95rem; border-radius: 8px; background: #fff; z-index: 2; }
.skip:focus { top: .8rem; }
.card, .summary { background: var(--surface); border: 1px solid var(--line); border-radius: var(--radius); padding: clamp(1rem, 3vw, 1.6rem); margin-block: 1rem; }
.card > :first-child { margin-block-start: 0; }
.card > form:not(:first-child) { margin-block-start: .9rem; }
.card > section { margin-block-start: 1rem; }
.page-heading.home-heading { margin-block: .25rem 1.35rem; }
.health-banner {
  display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: .8rem 1.25rem;
  padding: clamp(.9rem, 2.6vw, 1.3rem); border: 1px solid var(--line);
  border-radius: var(--radius); background: var(--surface);
}
.health-banner[data-state="operational"] { background: #f1f7ef; border-color: #d7e6d6; }
.health-banner[data-state="degraded"] { background: #fcf5e8; border-color: #ebd9b8; }
.health-banner[data-state="down"] { background: #fdf1f1; border-color: #ead1d2; }
.health-banner[data-state="unknown"] { background: #eff2ef; }
.health-banner p { max-inline-size: 50ch; font-size: .9rem; color: var(--muted); margin-block-start: .3rem; }
.health-banner .status[data-state] { padding: 0; background: transparent; font-size: 1.08rem; font-weight: 680; }
.health-meta { margin: 0; font-size: .83rem; display: grid; gap: .15rem .5rem; }
.health-meta dt { color: var(--muted); }
.health-meta dd { margin: 0; font-weight: 610; }
.notice-meta { margin-block-start: .65rem; padding-block-start: .65rem; border-top: 1px solid var(--line); }
.notice-meta .next-update { margin: 0; font-size: .88rem; }
.section-heading, .page-heading { margin-block-end: .9rem; }
.page-heading > p, .section-heading > p { color: var(--muted); }
.back-link { display: inline-block; padding-block: .35rem; margin-block-end: .2rem; font-size: .88rem; }
.stack, .section-gap { margin-block-start: clamp(1.55rem, 3vw, 2.35rem); }
.status {
  display: inline-flex; align-items: baseline; gap: .46em; max-inline-size: 100%;
  border-radius: 100px; padding: .18em .62em; background: #edf2f3; color: #425762;
  font-size: .875rem; font-weight: 730;
}
.status::before { content: ""; display: inline-block; inline-size: .49em; block-size: .49em; border-radius: 50%; flex: 0 0 .49em; background: currentColor; }
.status[data-state="operational"] { color: #125444; background: #e3f4ec; }
.status[data-state="degraded"] { color: #77440c; background: #fff0d7; }
.status[data-state="down"] { color: #8b2735; background: #fce8eb; }
.status[data-state="manual"]::before { background: transparent; border: 1px solid; }
.rows { padding: 0; list-style: none; margin: .7rem 0 0; }
.rows > li { padding-block: .9rem; border-top: 1px solid var(--line); }
.rows > li:last-child { padding-block-end: .15rem; }
.row { justify-content: space-between; align-items: baseline; }
.service-list { margin-block: .5rem 0; }
.service-list .service-name { min-block-size: 2.05rem; display: inline-flex; align-items: center; font-weight: 695; }
.service-list .row { gap: .25rem 1rem; }
.service-list small { display: block; }
.service-list details { margin-block-start: .38rem; }
.services-card { padding-block: .35rem; }
.services-card > .service-group { margin: 0; padding-block: .75rem; }
.services-card > .service-group + .service-group { border-block-start: 1px solid var(--line); }
.service-group h3 { font-size: .82rem; color: var(--muted); font-weight: 650; }
.service-group .rows > li:first-child { border-block-start: 0; padding-block-start: .25rem; }
.services-card > .service-list { margin-block: 0; }
.services-card > .service-list > li:first-child { border-block-start: 0; }
summary { cursor: pointer; color: #215966; font-size: .875rem; font-weight: 670; padding-block: .35rem; }
.evidence-list { padding-inline-start: 1.1rem; margin: .35rem 0; }
.evidence-list > li { padding: .12rem 0; border: 0; }
.notice { border-inline-start: 3px solid #ae792a; }
.notice.maintenance { border-inline-start-color: #497867; }
.notice .notice-copy { margin-block: .6rem; }
.notice .row { gap: .3rem .8rem; }
.notice .stage, .badge {
  width: fit-content; padding: .15rem .55rem; border-radius: 7px; background: #edf4f4;
  color: #35535c; font-size: .83rem; font-weight: 680;
}
.notice .next-update { font-weight: 680; }
.notice-copy { white-space: pre-wrap; overflow-wrap: anywhere; }
small, .muted { color: var(--muted); }
time { white-space: normal; font-variant-numeric: tabular-nums; }
.measurement-note { background: #eaf1f2; padding: .8rem 1rem; border-radius: 12px; }
.empty { margin: .65rem 0 0; color: var(--muted); }
.filters { display: flex; flex-wrap: wrap; align-items: end; gap: .8rem; margin-block: 1rem; }
.filters > .field { flex: 1 1 14rem; margin: 0; }
.segment { display: flex; align-items: center; flex-wrap: wrap; gap: .3rem; }
.history-tools { padding-block: .75rem; }
.history-tools .filters { margin-block-end: .25rem; width: 100%; max-width: none; }
.history-tools .field { flex-basis: 12rem; }
.history-tools .field > label { font-size: .85rem; }
.timeline { border-inline-start: 2px solid var(--line); padding-inline-start: 1.1rem; margin-inline-start: .4rem; }
.timeline > li { position: relative; border-top: 0; }
.timeline > li::before { content: ""; position: absolute; inline-size: .65rem; block-size: .65rem; border: 2px solid #fff; border-radius: 50%; background: #357788; inset-inline-start: -1.49rem; top: 1.25rem; }
.service-history { display: block; margin-block: .55rem .2rem; border-radius: 4px; color: var(--muted); text-decoration: none; }
.service-history:hover .history-caption { color: var(--ink); text-decoration: underline; }
.history-caption { display: flex; justify-content: space-between; gap: .5rem; font-size: .8rem; margin-block-start: .4rem; }
.day-strip { display: grid; grid-template-columns: repeat(90, minmax(0, 1fr)); gap: .15rem; }
.card > .day-strip { margin: .85rem 0 .65rem; }
.day-strip > span { block-size: 1.42rem; border-radius: 2px; }
.day-strip > .up { background-color: #16886a; }
.day-strip > .impaired { background-color: #ae700f; }
.day-strip > .outage { background-color: #bd3848; }
.day-strip > .no-data { background-color: #d7e0e2; outline: 1px solid #536b71; outline-offset: -1px; }
.day-strip > .partial-day { background-image: repeating-linear-gradient(135deg, transparent 0 4px, #ffffffa6 4px 6px); }
.history-narrow { display: none; }
.day-legend { gap: .35rem; }
.history-key:not([open]) { margin-inline-start: auto; }
.history-key[open] { flex-basis: 100%; }
.partial-key { display: inline-flex; align-items: center; gap: .45rem; color: var(--muted); font-size: .87rem; }
.partial-key::before { content: ""; inline-size: .85rem; block-size: .85rem; border-radius: 3px; background: repeating-linear-gradient(135deg, #5a7179 0 2px, #d0dcdf 2px 4px); }
.day-list { columns: 2 17rem; padding-inline-start: 1.2rem; }
.day-list > li { break-inside: avoid; padding-block: .15rem; }
.visually-hidden { position: absolute; inline-size: 1px; block-size: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
.pager { display: flex; gap: .85rem; flex-wrap: wrap; margin-block-start: 1rem; }
form { max-inline-size: 45rem; }
.field { margin-block: .9rem; min-width: 0; }
.grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 15rem), 1fr)); gap: .8rem; }
label, legend { font-weight: 660; }
label { display: block; }
label:has(input:is([type="radio"], [type="checkbox"])) { min-block-size: 2rem; padding-block: .16rem; }
legend { padding-inline: .3rem; }
input:not([type="checkbox"], [type="radio"], [type="hidden"]), textarea, select {
  width: 100%; min-height: 2.75rem; border: 1px solid #81999e; border-radius: 9px;
  background: #fff; color: var(--ink); padding: .5rem .7rem; font: inherit;
}
input:is([type="checkbox"], [type="radio"]) { accent-color: var(--primary); inline-size: 1.05rem; block-size: 1.05rem; vertical-align: -.1rem; }
textarea { resize: vertical; min-height: 8rem; }
fieldset { min-width: 0; border: 1px solid var(--line); margin: 1rem 0; padding: .6rem .9rem .8rem; border-radius: 12px; }
button, .button {
  display: inline-flex; align-items: center; justify-content: center; min-block-size: 2.65rem;
  border: 1px solid var(--primary); border-radius: 9px; padding: .48rem .82rem;
  background: var(--primary); color: #fff; font: inherit; font-weight: 680; cursor: pointer; text-decoration: none;
}
button:hover, .button:hover { color: #fff; background: #0d4f45; }
.button.secondary, button.secondary { color: #19574f; background: #fff; border-color: #688780; }
.button.secondary:hover, button.secondary:hover { background: #eaf3f1; }
.inline { display: inline; }
.alert { border-radius: 10px; border-inline-start: 3px solid #a72d40; background: #fceef1; color: #781c2c; padding: .7rem .9rem; }
.receipt { border-inline-start: 3px solid var(--primary); background: #f1f7ef; }
.auth-card { max-inline-size: 32rem; margin: 1rem auto; }
.auth-card h1 { margin-block-end: .7rem; font-size: clamp(1.75rem, 5vw, 2.25rem); }
.auth-card > p { color: var(--muted); }
.auth-card button { margin-block-start: .15rem; }
.form-card { width: min(100%, 42rem); }
.form-card > form { max-width: none; }
.form-card :is(button, .button) { margin-block-start: .5rem; }
hr { border: 0; border-block-start: 1px solid var(--line); margin-block: 1rem; }
.choice-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 14rem), 1fr)); column-gap: .75rem; }
.choice-grid label { min-inline-size: 0; overflow-wrap: anywhere; }
@supports selector(:has(*)) {
  .scope:not(:has(input[value="selected"]:checked)) .service-choices { display: none; }
}
.staff-status { display: grid; gap: 1rem; grid-template-columns: repeat(auto-fit, minmax(min(100%, 12rem), 1fr)); margin: .75rem 0 0; }
.staff-status dt { font-size: .88rem; color: var(--muted); }
.staff-status dd { margin: .15rem 0 0; font-weight: 670; }
.workspace-nav { gap: .6rem 1rem; border-block-end: 1px solid var(--line); padding-block-end: .65rem; }
.workspace-nav a { min-block-size: 2rem; display: inline-flex; align-items: center; }
.workspace-context { margin-block: .2rem .75rem; font-size: .88rem; }
.workspace-form { max-inline-size: none; }
.workspace-form .grid > .field { margin-block: .5rem; }
.form-extras { padding: .45rem .75rem; margin: .8rem 0; border: 1px solid var(--line); border-radius: 9px; }
.operation-group { padding-block: .7rem; }
.operation-group > summary { font-size: .97rem; }
.danger { color: #842938; }
@media (max-width: 43rem) {
  .health-banner { grid-template-columns: minmax(0, 1fr); }
  .day-strip { grid-template-columns: repeat(30, minmax(0, 1fr)); }
  .day-strip > span:nth-child(-n+60), .history-wide { display: none; }
  .history-narrow { display: inline; }
  .day-strip > span { block-size: 1.2rem; }
  .masthead { grid-template-columns: minmax(0, 1fr) auto; }
  .masthead .navlinks { grid-column: 1 / -1; grid-row: 2; justify-content: flex-start; }
  .masthead .locale { grid-column: 2; grid-row: 1; }
  .health-meta { grid-template-columns: auto minmax(0, 1fr); border-block-start: 1px solid var(--line); padding-block-start: .65rem; }
}
@media (max-width: 29rem) {
  .wrap { width: calc(100% - 1.5rem); }
  .bar { padding-block: .35rem; }
  .navlinks, .locale { gap: .2rem; }
  .navlinks a, .locale a { padding-inline: .42rem; font-size: .82rem; }
  .segment { gap: .2rem; }
  .segment a { padding-inline: .45rem; font-size: .83rem; }
  .workspace-nav { gap: .15rem .8rem; font-size: .87rem; }
  .timeline .row { gap: .2rem .75rem; }
  .note-actions { flex-direction: column; align-items: flex-start; }
}
@media (forced-colors: active) {
  .health-banner { background: Canvas; color: CanvasText; border: 1px solid; }
  .health-banner p, .health-meta dt, .status, .health-banner .status[data-state] { color: CanvasText; }
  .status { border: 1px solid; }
  a[aria-current="page"] { text-decoration: underline; }
  .day-strip > span { forced-color-adjust: none; }
}
`;

export function referenceStyles() {
  return new Response(STYLES, { headers: {
    'Content-Type': 'text/css; charset=utf-8', 'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'public, max-age=300', 'Cross-Origin-Resource-Policy': 'same-origin',
  } });
}
