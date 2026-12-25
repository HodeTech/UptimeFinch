import type { RawState } from '../domain/m1/types.ts';
import { EVIDENCE_TTL_MS } from '../domain/m1/expiry.ts';
import { DAY_MS, formatOffset, formatUtc, formatZonedDateTime, parseUtc, timeZoneOffsetMinutes } from '../domain/time.ts';
import type { HistoryWindow } from '../services/history.ts';
import type { ReadStatus } from '../services/snapshots.ts';
import { STYLES } from './styles.ts';

export function escapeHtml(value: string | number): string {
  const escaped: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return String(value).replace(/[&<>"']/gu, (char) => escaped[char] ?? char);
}

export function documentHtml(input: { title: string; lang?: 'en' | 'tr'; header: string; main: string; footer?: string; portalHead?: string }): string {
  return `<!doctype html><html lang="${input.lang ?? 'en'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(input.title)}</title><style>${STYLES}</style>${input.portalHead ?? ''}</head><body${input.portalHead ? ' class="portal reference"' : ''}><a class="skip" href="#main">${input.lang === 'tr' ? 'Ana içeriğe geç' : 'Skip to main content'}</a>
<header><div class="wrap bar">${input.header}</div></header><main class="wrap" id="main" tabindex="-1">${input.main}</main>
${input.footer ? `<footer><div class="wrap bar">${input.footer}</div></footer>` : ''}</body></html>`;
}

const COPY = {
  en: {
    operations: 'Monitored services', partial: 'Partial disruption', outage: 'Major outage',
    fresh: 'Last published', aged: 'Current status unknown', stale: 'Measurement data is delayed. Approved updates remain available below.',
    manual: 'Manual updates · No automated coverage', noEvidence: 'Never observed', last: 'Last observed', notices: 'Current updates',
    next: 'Next update by', overdue: 'Update overdue', refresh: 'Refresh status', fallback: 'Independent bulletin',
    pending: 'Translation pending', inherited: 'Required service disruption', report: 'Reported impact',
    recovery: 'Recovery checks', region: 'Region', missing: 'Awaiting evidence', lowVolume: 'Insufficient traffic',
    history: 'History', subscribe: 'Email updates', zone: 'Time zone', apply: 'Apply', current: 'Current status',
    historyFilter: 'History view', allEntries: 'All', updatesOnly: 'Incidents and maintenance', measurementsOnly: 'Measurements',
    service: 'Service', allServices: 'All services',
    navigation: 'Status navigation', navStatus: 'Status', navSubscribe: 'Subscribe', navFallback: 'Backup bulletin', evidence: 'Measurement details', follow: 'Follow this service',
    maintenance: 'Maintenance', affected: 'Affected services', other: 'Other services',
    steady: 'Monitored services operational', disrupted: 'See affected services',
    unavailable: 'All monitored services are currently unavailable.', waiting: 'No current readings are available yet.',
    incomplete: 'Some services are missing current readings.', noPage: 'There are no entries for this page.',
    methodTitle: 'How this page is measured', method: 'Reported states come from the latest available checks and service outcomes. Insufficient or expired evidence is shown as unknown. Some services are covered by manual updates.',
    windows: 'Observed periods', scoped: 'Current service status', lastUpdate: 'Posted', sequence: 'History pages',
    timelineEmpty: 'No published incidents or maintenance in this period.', zoneError: 'Choose a valid time zone. Times below are shown in UTC.',
    recentDays: 'Last 90 days · UTC', recentDaysNarrow: 'Last 30 days · UTC', today: 'Today',
    dailyDetails: 'Daily history', daysInText: 'Read the daily statuses for all 90 days', noReading: 'Unknown or no reading',
    missingDay: 'No reading', partialDay: 'Partial evidence', noDailyHistory: 'No daily measurement history yet.', historyKey: 'History colors',
    noHistory: 'No observation history is available for this period.', corrected: 'Measurement corrected',
    gaps: 'Minutes unknown', availability: 'Observed availability', coverage: 'Measurement coverage', success: 'Request success',
    timeline: 'Incident and maintenance history', newer: 'Newer entries', older: 'Older entries', correction: 'Correction of revision',
    partialPeriod: 'Partial observation period', gap: 'Coverage incomplete', known: 'Known minutes', provisional: 'Provisional', superseded: 'Superseded by a correction',
  },
  tr: {
    operations: 'İzlenen hizmetler', partial: 'Kısmi aksaklık', outage: 'Büyük kesinti',
    fresh: 'Son yayın', aged: 'Güncel durum bilinmiyor', stale: 'Ölçüm verisi gecikiyor. Onaylı güncellemeler aşağıda yer alıyor.',
    manual: 'Durum, ekibin duyurularıyla güncellenir · Otomatik izleme yok', noEvidence: 'Henüz ölçülmedi', last: 'Son ölçüm', notices: 'Güncel duyurular',
    next: 'Sonraki güncelleme', overdue: 'Güncelleme gecikti', refresh: 'Durumu yenile', fallback: 'Bağımsız durum duyurusu',
    pending: 'Çeviri bekleniyor', inherited: 'Bağımlı hizmette kesinti', report: 'Bildirilen etki',
    recovery: 'Düzelme kontrolleri', region: 'Bölge', missing: 'Ölçüm bekleniyor', lowVolume: 'Yetersiz trafik',
    history: 'Geçmiş', subscribe: 'E-posta güncellemeleri', zone: 'Saat dilimi', apply: 'Uygula', current: 'Güncel durum',
    historyFilter: 'Geçmiş görünümü', allEntries: 'Tümü', updatesOnly: 'Olay ve bakım', measurementsOnly: 'Ölçümler',
    service: 'Hizmet', allServices: 'Tüm hizmetler',
    navigation: 'Durum sayfası menüsü', navStatus: 'Durum', navSubscribe: 'Bildirim al', navFallback: 'Yedek', evidence: 'Ölçüm ayrıntıları', follow: 'Bu hizmeti takip et',
    maintenance: 'Bakım çalışmaları', affected: 'Etkilenen hizmetler', other: 'Diğer hizmetler',
    steady: 'İzlenen hizmetler çalışıyor', disrupted: 'Etkilenen hizmetleri gör',
    unavailable: 'İzlenen hizmetlerin tümü şu anda kullanılamıyor.', waiting: 'Henüz güncel ölçüm yok.',
    incomplete: 'Bazı hizmetler için güncel ölçüm eksik.', noPage: 'Bu sayfada kayıt yok.',
    methodTitle: 'Bu sayfa nasıl ölçüm yapıyor?', method: 'Durumlar son kontrollerden ve hizmet sonuçlarından hesaplanır. Ölçüm yetersizse veya güncelliğini yitirirse durum bilinmiyor olarak görünür. Bazı hizmetler yalnızca elle yayımlanan duyurularla izlenir.',
    windows: 'Ölçülen dönemler', scoped: 'Hizmetin güncel durumu', lastUpdate: 'Yayın', sequence: 'Geçmiş sayfaları',
    timelineEmpty: 'Bu dönemde yayımlanmış olay veya bakım kaydı yok.', zoneError: 'Geçerli bir saat dilimi seçin. Aşağıdaki saatler UTC olarak gösteriliyor.',
    recentDays: 'Son 90 gün · UTC', recentDaysNarrow: 'Son 30 gün · UTC', today: 'Bugün',
    dailyDetails: 'Günlük ölçüm geçmişi', daysInText: '90 günlük durumları metin olarak oku', noReading: 'Bilinmiyor veya ölçüm yok',
    missingDay: 'Ölçüm yok', partialDay: 'Kısmi ölçüm', noDailyHistory: 'Henüz günlük ölçüm geçmişi yok.', historyKey: 'Şerit renkleri',
    noHistory: 'Bu dönem için gözlem geçmişi yok.', corrected: 'Ölçüm düzeltildi',
    gaps: 'Ölçülemeyen dakika', availability: 'Gözlemlenen kullanılabilirlik', coverage: 'Ölçüm kapsamı', success: 'Başarılı istekler',
    timeline: 'Olay ve bakım geçmişi', newer: 'Daha yeni kayıtlar', older: 'Daha eski kayıtlar', correction: 'Düzeltilen sürüm',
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

type Locale = 'en' | 'tr';
type PublicView = 'current' | 'history' | 'subscribe';
export type HistoryView = 'all' | 'updates' | 'measurements';

function publicPath(path: string, lang: Locale, query?: Record<string, string>): string {
  return escapeHtml(`${path}?${new URLSearchParams({ lang, ...query })}`);
}

export function publicHeader(lang: Locale, view: PublicView, input: {
  enrollment: boolean; fallback?: string; path?: string; query?: Record<string, string>; brand?: string;
}) {
  const copy = COPY[lang];
  const links = [
    ['current', '/', copy.navStatus],
    ['history', '/history', copy.history],
  ] as const;
  return `<div class="masthead"><a class="brand" href="${publicPath('/', lang)}">${escapeHtml(input.brand ?? 'UptimeFinch')}</a>
    <nav class="navlinks" aria-label="${copy.navigation}">
      ${links.map(([key, path, label]) => `<a href="${publicPath(path, lang)}"${view === key ? ' aria-current="page"' : ''}>${label}</a>`).join('')}
      ${input.enrollment ? `<a href="${publicPath('/subscribe', lang)}" aria-label="${copy.navSubscribe} · ${copy.subscribe}"${view === 'subscribe' ? ' aria-current="page"' : ''}>${copy.navSubscribe}</a>` : ''}
      ${input.fallback ? `<a href="${escapeHtml(input.fallback)}" aria-label="${copy.navFallback} · ${copy.fallback}" rel="alternate">${copy.navFallback}</a>` : ''}
    </nav>
    <nav class="locale" aria-label="${lang === 'tr' ? 'Sayfa dili' : 'Page language'}">
      <a href="${publicPath(input.path ?? '/', 'en', input.query)}" lang="en" aria-label="EN · English"${lang === 'en' ? ' aria-current="page"' : ''}>EN</a>
      <a href="${publicPath(input.path ?? '/', 'tr', input.query)}" lang="tr" aria-label="TR · Türkçe"${lang === 'tr' ? ' aria-current="page"' : ''}>TR</a>
    </nav></div>`;
}

function statusLabel(state: RawState | 'manual', lang: Locale) {
  return `<span class="status" data-state="${state}">${state === 'manual' ? COPY[lang].manual : STATES[lang][state]}</span>`;
}

function evidenceDetails(read: ReadStatus, key: string, now: number, zone = 'UTC') {
  const detail = read.details.get(key);
  if (!detail) return '';
  const lang = read.status.lang;
  const copy = COPY[lang];
  const regions = detail.regions;
  return `${detail.recoveryChecks ? `<p><small>${copy.recovery} ${detail.recoveryChecks}/3</small></p>` : ''}
    ${detail.lowVolume ? `<p><small>${copy.lowVolume}</small></p>` : ''}
    ${regions ? `<ul class="evidence-list">${(['a', 'b'] as const).map((region) => {
      const value = regions[region];
      const current = value.observedAt !== null && now < value.observedAt + EVIDENCE_TTL_MS && value.state !== 'missing';
      return `<li><small>${copy.region} ${region.toUpperCase()} · ${current && value.state !== 'missing' ? STATES[lang][value.state] : copy.missing}
        ${value.observedAt === null ? '' : ` · ${timeTag(formatUtc(value.observedAt), lang, zone)}`}</small></li>`;
    }).join('')}</ul>` : ''}`.trim();
}

function serviceEvidence(read: ReadStatus, component: ReadStatus['status']['components'][number], zone = 'UTC') {
  const lang = read.status.lang;
  const copy = COPY[lang];
  if (read.manualKeys.has(component.key)) return '';
  return `${component.last ? `${copy.last} ${timeTag(component.last, lang, zone)}` : copy.noEvidence}
    ${read.inheritedKeys.has(component.key) ? ` · ${copy.inherited}` : ''}`;
}

function noticesHtml(read: ReadStatus, now: number, componentKey?: string, zone = 'UTC', reportKey?: string): { incidents: string; maintenance: string } {
  const lang = read.status.lang;
  const copy = COPY[lang];
  const labels = new Map(read.status.components.map((component) => [component.key, component.label]));
  const grouped = { incidents: '', maintenance: '' };
  for (const notice of read.status.notices) {
    if (componentKey && !notice.keys.includes(componentKey)) continue;
    if (reportKey && notice.key !== reportKey) continue;
    const components = notice.keys.map((key) => labels.get(key) ?? key).join(', ');
    const scheduled = !!notice.begins && !!notice.ends;
    const reported = notice.impact ? `<p>${copy.report} · ${STATES[lang][notice.impact]}</p>` : '';
    const next = notice.next
      ? `<p class="next-update">${parseUtc(notice.next) <= now ? copy.overdue : copy.next} · ${timeTag(notice.next, lang, zone)}</p>` : '';
    const schedule = notice.begins && notice.ends ? `<p>${timeTag(notice.begins, lang, zone)} – ${timeTag(notice.ends, lang, zone)}</p>` : '';
    grouped[scheduled ? 'maintenance' : 'incidents'] += `<article class="card notice${scheduled ? ' maintenance' : ''}">
      <div class="row"><h3>${escapeHtml(components)}</h3><span class="stage">${escapeHtml(stageLabel(notice.stage, lang))}</span></div>
      ${notice.lang !== lang ? `<p class="muted">${copy.pending}</p>` : ''}
      <p class="notice-copy" lang="${notice.lang}">${escapeHtml(notice.text)}</p>${schedule}${reported}
      <div class="row notice-meta"><small>${copy.lastUpdate} · ${timeTag(notice.published, lang, zone)}</small>${next}
      ${reportKey ? '' : `<a href="${publicPath(`/incidents/${encodeURIComponent(notice.key)}`, lang)}">${lang === 'tr' ? 'Duyuru ayrıntıları' : 'Update details'}</a>`}</div></article>`;
  }
  return grouped;
}

function noticeSection(heading: string, anchor: string, entries: string) {
  return entries ? `<section aria-labelledby="${anchor}" class="section-gap"><h2 id="${anchor}">${heading}</h2>${entries}</section>` : '';
}

const HISTORY_DAYS = 90;

function historyDays(now: number) {
  const utcDay = Math.floor(now / DAY_MS) * DAY_MS;
  return Array.from({ length: HISTORY_DAYS }, (_, index) =>
    formatUtc(utcDay - (HISTORY_DAYS - 1 - index) * DAY_MS).slice(0, 10));
}

function dailyByComponent(windows: readonly HistoryWindow[]) {
  const byComponent = new Map<string, Map<string, HistoryWindow>>();
  for (const window of windows) {
    if (window.period.length !== 10) continue;
    const daily = byComponent.get(window.componentKey) ?? new Map<string, HistoryWindow>();
    daily.set(window.period, window);
    byComponent.set(window.componentKey, daily);
  }
  return byComponent;
}

function rangeLabel(lang: Locale) {
  const copy = COPY[lang];
  return `<span class="history-wide">${copy.recentDays}</span><span class="history-narrow">${copy.recentDaysNarrow}</span>`;
}

function dailyBars(days: readonly string[], daily: ReadonlyMap<string, HistoryWindow>) {
  const tone = { operational: 'up', degraded: 'impaired', down: 'outage', unknown: 'no-data' } as const;
  return `<div class="day-strip" aria-hidden="true">${days.map((day) => {
    const sample = daily.get(day);
    const state = sample?.state ?? 'unknown';
    const partial = sample?.partial || sample?.hasGaps;
    return `<span class="${tone[state]}${partial ? ' partial-day' : ''}"></span>`;
  }).join('')}</div>`;
}

function historyLegend(lang: Locale, partial: boolean) {
  const copy = COPY[lang];
  return `<div class="actions day-legend">
    ${(['operational', 'degraded', 'down'] as const).map((state) => statusLabel(state, lang)).join('')}
    <span class="status" data-state="unknown">${copy.noReading}</span>
    ${partial ? `<span class="partial-key">${copy.partialDay}</span>` : ''}</div>`;
}

function dailyHistory(key: string, windows: readonly HistoryWindow[], now: number, lang: Locale) {
  const daily = dailyByComponent(windows).get(key);
  if (!daily) return '';
  const copy = COPY[lang];
  const days = historyDays(now);
  const dates = new Intl.DateTimeFormat(lang, { timeZone: 'UTC', dateStyle: 'medium' });
  const partial = days.some((day) => {
    const sample = daily.get(day);
    return sample?.partial || sample?.hasGaps;
  });
  return `<section class="card" id="daily-history" aria-labelledby="daily-history-title"><h2 id="daily-history-title">${rangeLabel(lang)}</h2>
    ${dailyBars(days, daily)}
    ${historyLegend(lang, partial)}
    <details><summary>${copy.daysInText}</summary><ul class="day-list">${[...days].reverse().map((day) => {
      const sample = daily.get(day);
      return `<li><time datetime="${day}">${dates.format(parseUtc(`${day}T00:00:00Z`))}</time> ·
        ${sample ? STATES[lang][sample.state] : copy.missingDay}${sample?.partial || sample?.hasGaps ? ` · ${copy.partialDay}` : ''}</li>`;
    }).join('')}</ul></details></section>`;
}

export function publicHtml(read: ReadStatus, now: number, enrollment = false): string {
  const { status, title, fallbackUrl, manualKeys } = read;
  const lang = status.lang;
  const copy = COPY[lang];
  const notices = noticesHtml(read, now);
  const headline = { operational: copy.steady, degraded: copy.partial, down: copy.outage, unknown: copy.aged }[status.state];
  const unknownDescription = status.stale ? copy.stale
    : status.components.every((item) => item.last === null) ? copy.waiting : copy.incomplete;
  const context = { operational: '', degraded: `<p><a href="#affected-services">${copy.disrupted}</a></p>`,
    down: `<p>${copy.unavailable}</p>`, unknown: `<p>${unknownDescription}</p>` }[status.state];
  const affected = (component: typeof status.components[number]) => component.state === 'down' || component.state === 'degraded';
  const daily = dailyByComponent(read.history.windows.filter(({ componentKey }) => !manualKeys.has(componentKey)));
  const days = daily.size ? historyDays(now) : [];
  const partialHistory = read.history.windows.some(({ period, componentKey, partial, hasGaps }) =>
    period.length === 10 && daily.has(componentKey) && (partial || hasGaps));
  const affectedServices = status.components.filter(affected);
  const unaffectedServices = status.components.filter((component) => !affected(component));
  function serviceRows(components: typeof status.components) {
    return `<ul class="rows service-list">${components.map((component) => {
      const evidence = serviceEvidence(read, component);
      const details = evidenceDetails(read, component.key, now);
      const series = daily.get(component.key);
      const componentPath = publicPath(`/components/${encodeURIComponent(component.key)}`, lang);
      const recent = series ? `<a class="service-history" href="${componentPath}#daily-history">
        ${dailyBars(days, series)}
        <span class="history-caption">${rangeLabel(lang)}<span>${copy.today}</span></span>
        <span class="visually-hidden">${copy.dailyDetails} · ${escapeHtml(component.label)}</span></a>` : '';
      return `<li><div class="row">
        <a class="service-name" href="${componentPath}">${escapeHtml(component.label)}</a>
        ${statusLabel(manualKeys.has(component.key) ? 'manual' : component.state, lang)}</div>
        ${evidence ? `<small>${evidence}</small>` : ''}
        ${recent}
        ${details ? `<details><summary>${copy.evidence}</summary>${details}</details>` : ''}</li>`;
    }).join('')}</ul>`;
  }
  function groupedRows(components: typeof status.components, nested: boolean) {
    if (!read.groups?.length) return serviceRows(components);
    const ungrouped = new Map(components.map((component) => [component.key, component]));
    const heading = nested ? 'h4' : 'h3';
    const configured = read.groups.map(({ label, keys }) => {
      const selected = keys.flatMap((key) => {
        const item = ungrouped.get(key);
        ungrouped.delete(key);
        return item ? [item] : [];
      });
      return selected.length ? `<div class="service-group"><${heading}>${escapeHtml(label)}</${heading}>${serviceRows(selected)}</div>` : '';
    }).join('');
    return configured + (ungrouped.size ? serviceRows([...ungrouped.values()]) : '');
  }
  const statusContent = affectedServices.length
    ? `<div class="card services-card"><section class="service-group" aria-labelledby="affected-services"><h3 id="affected-services">${copy.affected}</h3>${groupedRows(affectedServices, true)}</section>
      ${unaffectedServices.length ? `<section class="service-group" aria-labelledby="other-services"><h3 id="other-services">${copy.other}</h3>${groupedRows(unaffectedServices, true)}</section>` : ''}</div>`
    : status.components.length ? `<div class="card services-card">${groupedRows(status.components, false)}</div>` : `<p class="empty">${copy.waiting}</p>`;
  return documentHtml({
    title, lang, header: publicHeader(lang, 'current', { enrollment, fallback: fallbackUrl, brand: read.brand }),
    main: `<div class="page-heading home-heading"><h1>${escapeHtml(title)}</h1></div>
      <section class="health-banner" data-state="${status.state}" aria-labelledby="page-status">
      <div><h2 id="page-status" class="status" data-state="${status.state}">${headline}</h2>${context}</div>
      <dl class="health-meta"><dt>${copy.fresh}</dt><dd>${timeTag(status.generated, lang)}</dd></dl></section>
      ${noticeSection(copy.notices, 'updates', notices.incidents)}
      <section class="section-gap" aria-labelledby="services"><div class="row"><h2 id="services">${copy.operations}</h2>
      ${daily.size ? `<details class="history-key"><summary>${copy.historyKey}</summary>${historyLegend(lang, partialHistory)}</details>` : ''}</div>
      ${!read.history.windows.length && status.components.some(({ key }) => !manualKeys.has(key)) ? `<p class="empty">${copy.noDailyHistory}</p>` : ''}
      ${statusContent}</section>
      ${noticeSection(copy.maintenance, 'maintenance', notices.maintenance)}
      <details class="measurement-note"><summary>${copy.methodTitle}</summary><p>${copy.method}</p></details>`,
    footer: `<nav class="actions footer-links" aria-label="${copy.navigation}">
      <a href="${publicPath('/', lang)}">${copy.refresh}</a>
      <a href="${publicPath('/history', lang)}">${copy.history}</a>
      ${enrollment ? `<a href="${publicPath('/subscribe', lang)}">${copy.subscribe}</a>` : ''}
      <a href="${escapeHtml(fallbackUrl)}" rel="alternate">${copy.fallback}</a></nav>`,
  });
}

export function historyHtml(read: ReadStatus, input: {
  zone: string; page: number; now: number; componentKey?: string; filter?: string;
  view: HistoryView; enrollment: boolean; zoneError?: boolean; reportKey?: string;
}): string {
  const { status, history } = read;
  const { zone, page, componentKey, filter, view, enrollment, now, reportKey } = input;
  const lang = status.lang;
  const copy = COPY[lang];
  const component = status.components.find((item) => item.key === componentKey);
  const selected = status.components.find((item) => item.key === filter);
  const title = component ? component.label : reportKey ? copy.updatesOnly : copy.history;
  const base = reportKey ? `/incidents/${encodeURIComponent(reportKey)}` : component ? `/components/${encodeURIComponent(component.key)}` : '/history';
  const scope = component?.key ?? filter;
  const query = { zone, ...(filter ? { component: filter } : {}), ...(view === 'all' ? {} : { view }) };
  const windows = view === 'updates' ? [] : history.windows.filter((item) => !scope || item.componentKey === scope);
  const labels = new Map(status.components.map((item) => [item.key, item.label]));
  const updates = view === 'measurements' ? [] : history.updates.filter((item) => (!scope || item.keys.includes(scope)) && (!reportKey || item.key === reportKey));
  const perPage = 30;
  const offset = (page - 1) * perPage;
  const visiblePeriods = windows.slice(offset, offset + perPage);
  const visibleUpdates = updates.slice(offset, offset + perPage);
  const hasOlder = Math.max(windows.length, updates.length) > offset + perPage;
  const details = component ? evidenceDetails(read, component.key, now, zone) : '';
  const notices = component || reportKey ? noticesHtml(read, now, component?.key, zone, reportKey) : undefined;
  const views = [['all', copy.allEntries], ['updates', copy.updatesOnly], ['measurements', copy.measurementsOnly]] as const;
  const tabs = views.map(([option, label]) => {
    const selection = { zone, ...(filter ? { component: filter } : {}), ...(option === 'all' ? {} : { view: option }) };
    return `<a href="${publicPath(base, lang, selection)}"${option === view ? ' aria-current="page"' : ''}>${label}</a>`;
  }).join('');
  const serviceField = reportKey || component || !status.components.length ? '' : `<div class="field"><label for="history-service">${copy.service}</label>
    <select name="component" id="history-service"><option value="">${copy.allServices}</option>
    ${status.components.map((item) => `<option value="${escapeHtml(item.key)}"${item.key === filter ? ' selected' : ''}>${escapeHtml(item.label)}</option>`).join('')}</select></div>`;
  const filters = `<div class="card history-tools">
    ${reportKey ? '' : `<nav class="segment" aria-label="${copy.historyFilter}">${tabs}</nav>`}
    ${input.zoneError ? `<p class="alert" id="zone-error" tabindex="-1" autofocus>${copy.zoneError}</p>` : ''}
    <form class="filters" method="get" action="${base}"><input type="hidden" name="lang" value="${lang}">
      ${view === 'all' ? '' : `<input type="hidden" name="view" value="${view}">`}${serviceField}
      <div class="field"><label for="zone">${copy.zone}</label><input id="zone" name="zone" value="${escapeHtml(zone)}" list="timezones" maxlength="64"${input.zoneError ? ' aria-invalid="true" aria-describedby="zone-error"' : ''}>
      <datalist id="timezones"><option value="UTC"><option value="Europe/Istanbul"><option value="America/New_York"></datalist></div>
      <button class="secondary">${copy.apply}</button></form></div>`;
  const timeline = view === 'measurements' ? '' : `<section id="timeline" class="card" aria-labelledby="timeline-title"><h2 id="timeline-title">${copy.timeline}</h2>
      ${visibleUpdates.length ? `<ol class="rows timeline">${visibleUpdates.map((item) => `<li>
      <div class="row"><h3>${reportKey ? escapeHtml(stageLabel(item.stage, lang)) : `<a href="${publicPath(`/incidents/${encodeURIComponent(item.key)}`, lang, { zone })}">${escapeHtml(stageLabel(item.stage, lang))}</a>`}</h3><small>${timeTag(item.published, lang, zone)}</small></div>
      <small>${escapeHtml(item.keys.map((key) => labels.get(key) ?? key).join(', '))}</small>
      ${item.superseded ? `<p><strong>${copy.superseded}</strong></p>` : ''}
      ${item.correctionOf !== null ? `<p>${copy.correction} ${item.correctionOf}</p>` : ''}
      ${item.lang !== lang ? `<p class="muted">${copy.pending}</p>` : ''}<p class="notice-copy" lang="${item.lang}">${escapeHtml(item.text)}</p>
      ${item.begins && item.ends ? `<p>${timeTag(item.begins, lang, zone)} – ${timeTag(item.ends, lang, zone)}</p>` : ''}</li>`).join('')}</ol>`
      : `<p class="empty">${updates.length ? copy.noPage : copy.timelineEmpty}</p>`}</section>`;
  const measurements = view === 'updates' ? '' : `<section id="measurements" class="card" aria-labelledby="measurements-title">
      <h2 id="measurements-title">${copy.windows}${selected ? ` · ${escapeHtml(selected.label)}` : ''}</h2>
      ${visiblePeriods.length ? `<ul class="rows">${visiblePeriods.map((item) => `<li><div class="row">
      <strong>${escapeHtml(item.period)} UTC${scope ? '' : ` · ${escapeHtml(labels.get(item.componentKey) ?? item.componentKey)}`}</strong>
      ${statusLabel(item.state, lang)}</div>
      <small>${[item.hasGaps && copy.gap, item.partial && copy.partialPeriod, item.provisional && copy.provisional, item.corrected && copy.corrected].filter(Boolean).join(' · ')}</small>
      ${item.amendedAt ? `<p>${timeTag(item.amendedAt, lang, zone)}</p>` : ''}
      ${item.expected !== undefined ? `<p>${copy.known} ${item.expected - (item.unknown ?? 0)} / ${item.expected}</p>` : ''}
      ${item.availability ? `<p>${copy.availability} ${escapeHtml(item.availability)}</p>` : ''}${item.coverage ? `<p>${copy.coverage} ${escapeHtml(item.coverage)}</p>` : ''}
      ${item.degraded !== undefined ? `<p>${lang === 'tr' ? 'Kısıtlı hizmet süresi (dk)' : 'Degraded minutes'} ${item.degraded}</p>` : ''}
      ${item.validVotes ? `<p>${lang === 'tr' ? 'Geçerli ölçüm oranı' : 'Valid probe votes'} ${escapeHtml(item.validVotes)}</p>` : ''}
      ${item.insufficientTraffic ? `<p>${lang === 'tr' ? 'Yetersiz trafik' : 'Insufficient traffic'}</p>` : ''}
      ${item.success ? `<p>${copy.success} ${escapeHtml(item.success)}</p>` : ''}</li>`).join('')}</ul>`
      : `<p class="empty">${windows.length ? copy.noPage : copy.noHistory}</p>`}</section>`;
  const pager = page > 1 || hasOlder ? `<nav class="pager" aria-label="${copy.sequence}">
    ${page > 1 ? `<a class="button secondary" href="${publicPath(base, lang, { ...query, page: String(page - 1) })}">${copy.newer}</a>` : ''}
    ${hasOlder ? `<a class="button secondary" href="${publicPath(base, lang, { ...query, page: String(page + 1) })}">${copy.older}</a>` : ''}</nav>` : '';
  const evidence = component ? serviceEvidence(read, component, zone) : '';
  return documentHtml({ title, lang, header: publicHeader(lang, 'history', {
    enrollment, fallback: read.fallbackUrl, brand: read.brand, path: base, query: { ...query, page: String(page) },
  }),
  main: `<div class="page-heading"><a class="back-link" href="${publicPath('/', lang)}">${escapeHtml(read.title)}</a>
    <h1>${escapeHtml(title)}</h1></div>
    ${component ? `<section class="card" aria-labelledby="service-status"><div class="row"><h2 id="service-status">${copy.scoped}</h2>
      ${statusLabel(read.manualKeys.has(component.key) ? 'manual' : component.state, lang)}</div>
      ${evidence ? `<p class="muted">${evidence}</p>` : ''}${details}
      ${enrollment ? `<p><a class="button secondary" href="${publicPath('/subscribe', lang, { component: component.key })}">${copy.follow}</a></p>` : ''}</section>` : ''}
    ${notices ? noticeSection(copy.notices, 'updates', notices.incidents) + noticeSection(copy.maintenance, 'maintenance', notices.maintenance) : ''}
    ${component && !read.manualKeys.has(component.key) ? dailyHistory(component.key, windows, now, lang) : ''}
    ${filters}
    ${timeline}${measurements}
    ${pager}`,
    footer: `<nav class="actions footer-links" aria-label="${copy.navigation}"><a href="${publicPath('/', lang)}">${copy.current}</a>
      <a href="${escapeHtml(read.fallbackUrl)}" rel="alternate">${copy.fallback}</a></nav>`,
  });
}
