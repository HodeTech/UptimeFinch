import type { RawState } from '../domain/m1/types.ts';
import { EVIDENCE_TTL_MS } from '../domain/m1/expiry.ts';
import { formatOffset, formatUtc, formatZonedDateTime, parseUtc, timeZoneOffsetMinutes } from '../domain/time.ts';
import type { ReadStatus } from '../services/snapshots.ts';

export function escapeHtml(value: string | number): string {
  const escaped: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return String(value).replace(/[&<>"']/gu, (char) => escaped[char] ?? char);
}

const STYLES = `
:root{color-scheme:light;--ink:#172938;--muted:#425b69;--line:#c8d6db;--surface:#fff;--wash:#f3f7f8;--primary:#15574c;--focus:#1d50bd}
*,*::before,*::after{box-sizing:border-box}
body{margin:0;background:var(--wash);color:var(--ink);font-family:system-ui,sans-serif;line-height:1.6}
header,footer{background:var(--surface);border-block:1px solid var(--line)}
.wrap{width:min(100% - 2rem, 58rem);margin-inline:auto}
.bar{display:flex;align-items:center;justify-content:space-between;gap:.8rem;flex-wrap:wrap;padding-block:.8rem}
main{padding-block:2rem 3rem}
h1,h2,h3{line-height:1.2;margin-block:0 .7em;overflow-wrap:anywhere}
p{margin:.4em 0 1em;overflow-wrap:anywhere}
h1{font-size:clamp(1.65rem,6vw,2.6rem);letter-spacing:-.025em}
h2{font-size:1.22rem}h3{font-size:1.04rem}
a{color:#174f81;text-underline-offset:.16em}
a:focus-visible,button:focus-visible,input:focus-visible,select:focus-visible,textarea:focus-visible{outline:3px solid var(--focus);outline-offset:3px}
.skip{position:absolute;left:1rem;top:-10rem;background:#fff;padding:.7rem;z-index:2}.skip:focus{top:1rem}
.card,.summary{background:var(--surface);border:1px solid var(--line);border-radius:.8rem;padding:clamp(.9rem,3vw,1.5rem);margin-block:1rem}
.summary{border-inline-start:.38rem solid #718592}
.summary[data-state=operational]{border-inline-start-color:#218468}.summary[data-state=degraded]{border-inline-start-color:#aa5c19}.summary[data-state=down]{border-inline-start-color:#a23639}
.status{font-weight:700}.status[data-state=operational]{color:#16634e}.status[data-state=degraded]{color:#87450d}.status[data-state=down]{color:#a22736}
.rows{padding:0;list-style:none;margin:0}.rows li{padding:.9rem 0;border-top:1px solid var(--line)}
.row{display:flex;justify-content:space-between;column-gap:1rem;flex-wrap:wrap}
small,.muted{color:var(--muted)}time{white-space:normal}
form{max-width:42rem}.field{margin-block:1rem}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,15rem),1fr));gap:1rem}
label{display:block;font-weight:650}
input:not([type=checkbox]),textarea,select{width:100%;min-height:2.75rem;border:1px solid #6d8590;border-radius:.35rem;background:#fff;color:inherit;padding:.55rem;font:inherit}
textarea{resize:vertical;min-height:8rem}fieldset{border:1px solid var(--line);margin:1rem 0;border-radius:.4rem}
button{border:1px solid var(--primary);border-radius:.4rem;padding:.55rem .9rem;background:var(--primary);color:white;font:inherit;font-weight:650;cursor:pointer}
.inline{display:inline}.notice-copy{white-space:pre-wrap;overflow-wrap:anywhere}
@media(max-width:25rem){.row{display:block}main{padding-block:1.35rem 2rem}}
`;

export function documentHtml(input: { title: string; lang?: 'en' | 'tr'; header: string; main: string; footer?: string }): string {
  return `<!doctype html><html lang="${input.lang ?? 'en'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(input.title)}</title><style>${STYLES}</style></head><body><a class="skip" href="#main">${input.lang === 'tr' ? 'Ana içeriğe geç' : 'Skip to main content'}</a>
<header><div class="wrap bar">${input.header}</div></header><main class="wrap" id="main">${input.main}</main>
${input.footer ? `<footer><div class="wrap bar">${input.footer}</div></footer>` : ''}</body></html>`;
}

const COPY = {
  en: {
    publicStatus: 'Service status', operations: 'Monitored services', partial: 'Partial disruption', outage: 'Major outage',
    fresh: 'Last published', aged: 'Current status unknown', stale: 'Measurement data is delayed. Approved updates remain available below.',
    manual: 'No automated coverage', noEvidence: 'Never observed', last: 'Last observed', notices: 'Current updates',
    next: 'Next update by', overdue: 'Update overdue', refresh: 'Refresh status', fallback: 'Independent bulletin',
    pending: 'Translation pending', inherited: 'Required service disruption', report: 'Reported impact',
    recovery: 'Recovery checks', region: 'Region', missing: 'Awaiting evidence', lowVolume: 'Insufficient traffic',
    history: 'History', subscribe: 'Email updates', zone: 'Time zone', apply: 'Apply', current: 'Current status',
    noHistory: 'No observation history is available for this period.', corrected: 'Measurement corrected',
    gaps: 'Minutes unknown', availability: 'Observed availability', coverage: 'Measurement coverage', success: 'Request success',
    timeline: 'Public timeline', newer: 'Newer entries', older: 'Older entries', correction: 'Correction of revision',
    partialPeriod: 'Partial observation period', gap: 'Coverage incomplete', known: 'Known minutes', provisional: 'Provisional', superseded: 'Superseded by a correction',
  },
  tr: {
    publicStatus: 'Hizmet durumu', operations: 'İzlenen hizmetler', partial: 'Kısmi aksaklık', outage: 'Büyük kesinti',
    fresh: 'Son yayın', aged: 'Güncel durum bilinmiyor', stale: 'Ölçüm verisi gecikiyor. Onaylı güncellemeler aşağıda yer alıyor.',
    manual: 'Otomatik izleme yok', noEvidence: 'Henüz ölçülmedi', last: 'Son ölçüm', notices: 'Güncel duyurular',
    next: 'Sonraki güncelleme', overdue: 'Güncelleme gecikti', refresh: 'Durumu yenile', fallback: 'Bağımsız durum duyurusu',
    pending: 'Çeviri bekleniyor', inherited: 'Bağımlı hizmette kesinti', report: 'Bildirilen etki',
    recovery: 'Düzelme kontrolleri', region: 'Bölge', missing: 'Ölçüm bekleniyor', lowVolume: 'Yetersiz trafik',
    history: 'Geçmiş', subscribe: 'E-posta güncellemeleri', zone: 'Saat dilimi', apply: 'Uygula', current: 'Güncel durum',
    noHistory: 'Bu dönem için gözlem geçmişi yok.', corrected: 'Ölçüm düzeltildi',
    gaps: 'Ölçülemeyen dakika', availability: 'Gözlemlenen kullanılabilirlik', coverage: 'Ölçüm kapsamı', success: 'Başarılı istekler',
    timeline: 'Kamusal zaman çizelgesi', newer: 'Daha yeni kayıtlar', older: 'Daha eski kayıtlar', correction: 'Düzeltilen sürüm',
    partialPeriod: 'Kısmi gözlem dönemi', gap: 'Ölçüm kapsamı eksik', known: 'Ölçülen dakika', provisional: 'Sonuçlar geçici', superseded: 'Düzeltmeyle değiştirildi',
  },
} as const;

const STATES: Record<'en' | 'tr', Record<RawState, string>> = {
  en: { operational: 'Operational', degraded: 'Degraded', down: 'Unavailable', unknown: 'Unknown' },
  tr: { operational: 'Çalışıyor', degraded: 'Aksaklık var', down: 'Kullanılamıyor', unknown: 'Bilinmiyor' },
};

const STAGE_LABELS: Record<string, readonly [string, string]> = {
  investigating: ['Investigating', 'İnceleniyor'], identified: ['Identified', 'Nedeni belirlendi'],
  monitoring: ['Monitoring recovery', 'Düzelme izleniyor'], resolved: ['Resolved', 'Çözüldü'],
  scheduled: ['Scheduled', 'Planlandı'], active: ['Maintenance in progress', 'Bakım sürüyor'],
  'awaiting-verification': ['Awaiting verification', 'Doğrulama bekleniyor'],
  completed: ['Completed', 'Tamamlandı'], cancelled: ['Cancelled', 'İptal edildi'],
};

export function timeTag(value: string, lang: 'en' | 'tr' = 'en', zone = 'UTC'): string {
  const ms = parseUtc(value);
  const display = lang === 'en'
    ? formatZonedDateTime(ms, zone)
    : `${new Intl.DateTimeFormat('tr-TR', { timeZone: zone, dateStyle: 'medium', timeStyle: 'short' }).format(ms)} ${formatOffset(timeZoneOffsetMinutes(ms, zone))}`;
  return `<time datetime="${escapeHtml(value)}">${escapeHtml(display)}</time>`;
}

export function stageLabel(stage: string, locale: 'en' | 'tr'): string {
  return STAGE_LABELS[stage]?.[locale === 'en' ? 0 : 1] ?? stage;
}

export function publicHtml(read: ReadStatus, now: number, enrollment = false): string {
  const { status, title, fallbackUrl, manualKeys, inheritedKeys } = read;
  const lang = status.lang;
  const copy = COPY[lang];
  const states = STATES[lang];
  function evidenceDetails(key: string) {
    const detail = read.details.get(key);
    if (!detail) return '';
    return `${detail.recoveryChecks ? `<p><small>${copy.recovery} ${detail.recoveryChecks}/3</small></p>` : ''}
      ${detail.lowVolume ? `<p><small>${copy.lowVolume}</small></p>` : ''}
      ${detail.regions ? `<ul>${(['a', 'b'] as const).map((region) => {
        const value = detail.regions![region];
        const current = value.observedAt !== null && now < value.observedAt + EVIDENCE_TTL_MS && value.state !== 'missing';
        return `<li><small>${copy.region} ${region.toUpperCase()} · ${current && value.state !== 'missing' ? states[value.state] : copy.missing}
          ${value.observedAt === null ? '' : ` · ${timeTag(formatUtc(value.observedAt), lang)}`}</small></li>`;
      }).join('')}</ul>` : ''}`;
  }
  const labels = new Map(status.components.map((component) => [component.key, component.label]));
  const updates = status.notices.map((notice) => {
    const components = notice.keys.map((key) => labels.get(key) ?? key).join(', ');
    const reported = notice.impact ? `<p>${copy.report}: ${states[notice.impact]}</p>` : '';
    const next = notice.next
      ? `<p>${parseUtc(notice.next) <= now ? copy.overdue : copy.next} ${timeTag(notice.next, lang)}</p>` : '';
    const schedule = notice.begins && notice.ends ? `<p>${timeTag(notice.begins, lang)} – ${timeTag(notice.ends, lang)}</p>` : '';
    return `<article class="card"><h3>${escapeHtml(stageLabel(notice.stage, lang))} · ${escapeHtml(components)}</h3>
      <small>${timeTag(notice.published, lang)}</small>
      ${notice.lang !== lang ? `<p class="muted">${copy.pending}</p>` : ''}
      <p class="notice-copy" lang="${notice.lang}">${escapeHtml(notice.text)}</p>${schedule}${reported}${next}</article>`;
  }).join('');
  const summary = status.state === 'degraded' ? copy.partial : status.state === 'down' ? copy.outage
    : status.state === 'unknown' ? copy.aged : states.operational;
  return documentHtml({
    title, lang,
    header: `<strong>${copy.publicStatus}</strong><nav aria-label="${lang === 'en' ? 'Language' : 'Dil'}">
      <a href="/?lang=en" lang="en"${lang === 'en' ? ' aria-current="page"' : ''}>English</a>
      <span aria-hidden="true"> · </span><a href="/?lang=tr" lang="tr"${lang === 'tr' ? ' aria-current="page"' : ''}>Türkçe</a></nav>`,
    main: `<h1>${escapeHtml(title)}</h1>
      ${updates ? `<section aria-labelledby="updates"><h2 id="updates">${copy.notices}</h2>${updates}</section>` : ''}
      <section class="summary" data-state="${status.state}" aria-labelledby="summary"><h2 id="summary">${summary}</h2>
      <p>${copy.fresh} ${timeTag(status.generated, lang)}</p>${status.stale ? `<p>${copy.stale}</p>` : ''}</section>
      <section class="card" aria-labelledby="services"><h2 id="services">${copy.operations}</h2><ul class="rows">
      ${status.components.map((component) => `<li><div class="row"><a href="/components/${encodeURIComponent(component.key)}?lang=${lang}">${escapeHtml(component.label)}</a>
        <span class="status" data-state="${component.state}">${manualKeys.has(component.key) ? copy.manual : states[component.state]}</span></div>
        ${manualKeys.has(component.key) ? '' : `<small>${component.last ? `${copy.last} ${timeTag(component.last, lang)}` : copy.noEvidence}
          ${inheritedKeys.has(component.key) ? ` · ${copy.inherited}` : ''}</small>${evidenceDetails(component.key)}`}</li>`).join('')}
      </ul></section>`,
    footer: `<a href="/?lang=${lang}">${copy.refresh}</a><a href="/history?lang=${lang}">${copy.history}</a>
      ${enrollment ? `<a href="/subscribe?lang=${lang}">${copy.subscribe}</a>` : ''}<a href="${escapeHtml(fallbackUrl)}">${copy.fallback}</a>`,
  });
}

export function historyHtml(read: ReadStatus, zone: string, page: number, componentKey?: string): string {
  const { status, history } = read;
  const lang = status.lang;
  const copy = COPY[lang];
  const component = status.components.find((item) => item.key === componentKey);
  const title = component ? component.label : copy.history;
  const base = component ? `/components/${encodeURIComponent(component.key)}` : '/history';
  const link = (value: number) => `${base}?lang=${lang}&amp;zone=${encodeURIComponent(zone)}&amp;page=${value}`;
  const windows = history.windows.filter((item) => !component || item.componentKey === component.key);
  const labels = new Map(status.components.map((item) => [item.key, item.label]));
  const updates = history.updates.filter((item) => !component || item.keys.includes(component.key));
  const perPage = 30;
  const offset = (page - 1) * perPage;
  return documentHtml({ title, lang, header: `<a href="/?lang=${lang}"><strong>${escapeHtml(read.title)}</strong></a>`,
    main: `<h1>${escapeHtml(title)}</h1>
    ${component ? `<p>${read.manualKeys.has(component.key) ? copy.manual : `${STATES[lang][component.state]}
      ${component.last ? ` · ${copy.last} ${timeTag(component.last, lang, zone)}` : ` · ${copy.noEvidence}`}`}</p>` : ''}
    <form method="get" action="${base}"><input type="hidden" name="lang" value="${lang}">
      <label for="zone">${copy.zone}</label><input id="zone" name="zone" value="${escapeHtml(zone)}" list="timezones" maxlength="64">
      <datalist id="timezones"><option value="UTC"><option value="Europe/Istanbul"><option value="America/New_York"></datalist>
      <p><button>${copy.apply}</button></p></form>
    <section class="card"><h2>${copy.history}</h2>${windows.length === 0 ? `<p>${copy.noHistory}</p>` : `<ul class="rows">
      ${windows.slice(offset, offset + perPage).map((item) => `<li><strong>${escapeHtml(item.period)} UTC · ${escapeHtml(labels.get(item.componentKey) ?? item.componentKey)}</strong>
      <p>${STATES[lang][item.state]}${item.hasGaps ? ` · ${copy.gap}` : ''}${item.partial ? ` · ${copy.partialPeriod}` : ''}${item.provisional ? ` · ${copy.provisional}` : ''}${item.corrected ? ` · ${copy.corrected}` : ''}</p>
      ${item.amendedAt ? `<p>${timeTag(item.amendedAt, lang, zone)}</p>` : ''}
      ${item.expected !== undefined ? `<p>${copy.known} ${item.expected - (item.unknown ?? 0)} / ${item.expected}</p>` : ''}
      ${item.availability ? `<p>${copy.availability} ${escapeHtml(item.availability)}</p>` : ''}${item.coverage ? `<p>${copy.coverage} ${escapeHtml(item.coverage)}</p>` : ''}
      ${item.success ? `<p>${copy.success} ${escapeHtml(item.success)}</p>` : ''}</li>`).join('')}</ul>`}</section>
    ${updates.length ? `<section class="card"><h2>${copy.timeline}</h2><ol class="rows">${updates.slice(offset, offset + perPage).map((item) => `<li>
      <h3>${escapeHtml(stageLabel(item.stage, lang))} · ${timeTag(item.published, lang, zone)}</h3>
      ${item.superseded ? `<p><strong>${copy.superseded}</strong></p>` : ''}
      ${item.correctionOf !== null ? `<p>${copy.correction} ${item.correctionOf}</p>` : ''}
      ${item.lang !== lang ? `<p>${copy.pending}</p>` : ''}<p class="notice-copy" lang="${item.lang}">${escapeHtml(item.text)}</p>
      ${item.begins && item.ends ? `<p>${timeTag(item.begins, lang, zone)} – ${timeTag(item.ends, lang, zone)}</p>` : ''}</li>`).join('')}</ol></section>` : ''}
    <nav>${page > 1 ? `<a href="${link(page - 1)}">${copy.newer}</a> ` : ''}
    ${Math.max(windows.length, updates.length) > offset + perPage ? `<a href="${link(page + 1)}">${copy.older}</a>` : ''}</nav>`,
    footer: `<a href="/?lang=${lang}">${copy.current}</a><a href="${escapeHtml(read.fallbackUrl)}">${copy.fallback}</a>`,
  });
}
