import type { Context } from 'hono';
import { evaluateSnapshot } from '../../domain/m1/expiry.ts';
import { computePeriodMetrics, formatPercentOf } from '../../domain/m1/metrics.ts';
import type { ValidatedObservationV1 } from '../../domain/contracts.ts';
import { isoDateOf } from '../../domain/time.ts';
import { escapeHtml as esc } from '../../web/html.ts';
import { day, lang, link, minute, t, type Store } from '../core.ts';
import { copy } from '../reader-data/history-copy.ts';
import { certificate } from './field.ts';
import { dailyHistory, dependencyDeadlines, liveDisplay, type Daily } from './history.ts';
import type { Registration } from './types.ts';

type Tr = ReturnType<typeof t>;
const instant = (ms: number) => new Date(ms).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
function number(label: string, value: string) {
  return `<div><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`;
}
function sum(rows: Daily[]) {
  const totals = { D: 0, G: 0, H: 0, U: 0, ok: 0, attempts: 0, complete: 0, probes: 0, votes: 0 };
  for (const row of rows) for (const k of Object.keys(totals) as (keyof typeof totals)[]) totals[k] += row[k];
  return { ...totals, ...computePeriodMetrics(totals) };
}
export function readings(store: Store, page: string, binding: number, now: number) {
  // One bounded, indexed read per page. Select the last correction before
  // calculating latencies. Keep runner failures out of response-time samples.
  const result = new Map<string, ValidatedObservationV1[]>();
  const slot = Math.floor(now / minute) * minute;
  const rows = store.db.all<{ registration: string; body: string }>(
    `SELECT registration, body, max(revision) FROM observation INDEXED BY observation_slot WHERE page=? AND binding=?
     AND slot BETWEEN ? AND ? GROUP BY series,region,slot ORDER BY slot DESC,region`,
    [page, binding, slot - 59 * minute, slot]
  );
  for (const row of rows) {
    const stream = result.get(row.registration) ?? [];
    stream.push(JSON.parse(row.body));
    result.set(row.registration, stream);
  }
  return result;
}
function samples(store: Store, r: Registration, events: ValidatedObservationV1[], tr: Tr) {
  const recent = events.filter((e) => e.observedAt <= store.now && store.now - e.observedAt < 4 * minute);
  if (r.source.kind === 'traffic') {
    const bucket = recent.find((e) => e.kind === 'traffic');
    if (!bucket) return '';
    const p = bucket.complete && bucket.performance?.finishMs;
    return `<small>${tr('Last bucket', 'Son veri aralığı')} · ${instant(bucket.observedAt)}
      ${!bucket.complete ? tr('Incomplete', 'Eksik') : p ? ` · ${tr('Completion', 'Tamamlanma')} p50 ${p.p50} ms · p95 ${p.p95} ms · n=${p.n}` : ''}</small>`;
  }
  const times = events
    .filter((e) => e.observedAt <= store.now)
    .flatMap((e) => (e.kind === 'probe' && e.result === 'pass' ? [e.durationMs] : []))
    .sort((a, b) => a - b);
  const percentile = (pct: number) => times[Math.ceil((times.length * pct) / 100) - 1];
  const timing = times.length
    ? `<small>${tr('Response time · successful checks in the last hour', 'Yanıt süresi · son saatteki başarılı kontroller')}
    · p50 ${percentile(50)} ms · p95 ${percentile(95)} ms · n=${times.length}</small>`
    : '';
  const labels = {
    runner: tr('Missing check', 'Ölçüm eksik'),
    dns: tr('DNS error', 'DNS hatası'),
    tls: tr('TLS verification failed', 'TLS doğrulanamadı'),
    connect: tr('Connection failed', 'Bağlantı kurulamadı'),
    response: tr('Unexpected response', 'Beklenmeyen yanıt'),
    timeout: tr('Timed out', 'Zaman aşımı'),
    pass: tr('Passed', 'Başarılı'),
  };
  const secure = r.source.url.startsWith('https:');
  const regions = ['a', 'b'].map((region) => {
    const event = recent.find((e) => e.kind === 'probe' && e.region === region);
    const name = tr('Region', 'Bölge') + ' ' + region.toUpperCase();
    if (!event || event.kind !== 'probe') return `<li>${name} · ${labels.runner}</li>`;
    const when = event.result === 'runner' ? '' : ' · ' + event.durationMs + ' ms';
    const until = secure && event.result === 'pass' && certificate(store, r.revision, region, event.startAt);
    const expiration = until
      ? `<small>${tr('TLS certificate expires', 'TLS sertifikası bitişi')} · ${instant(until)}
      ${until <= store.now + 14 * day ? '<strong>' + tr('Review renewal', 'Yenilemeyi kontrol edin') + '</strong>' : ''}</small>`
      : '';
    return `<li>${name} · ${labels[event.result]}${when} · ${instant(event.observedAt)}${expiration}</li>`;
  });
  return `${timing}<ul>${regions.join('')}</ul>${secure ? '' : '<small>' + tr('HTTP only · no TLS validation', 'Yalnız HTTP · TLS doğrulaması yok') + '</small>'}`;
}

function breakdown(rows: Daily[], tr: Tr) {
  const m = sum(rows);
  if (!m.E)
    return (
      '<p>' + tr('Waiting for the first finalized minute.', 'İlk dakikanın kesinleşmesi bekleniyor.') + '</p>'
    );
  const minutes = tr('min', 'dk');
  const traffic = m.E - m.probes;
  const local = (value: string) => tr(value, '%' + value.replace('%', '').replace('.', ','));
  const pct = (n: number, count: number) => (count ? local(formatPercentOf(n, count)) : '—');
  const daily = rows
    .toReversed()
    .map((row) => {
      const d = computePeriodMetrics(row);
      return `<li><strong>${isoDateOf(row.day)}</strong> · ${d.K ? local(d.observedAvailabilityDisplay) : tr('Unknown', 'Bilinmiyor')}
      · ${tr('Coverage', 'Kapsam')} ${local(d.coverageDisplay)}
      · ${tr('Down', 'Kesinti')} ${d.D} ${minutes} · ${tr('Unknown', 'Bilinmiyor')} ${d.U} ${minutes}
      ${row.probes < d.E ? ' · ' + tr('Success / error', 'Başarılı / hatalı') + ' ' + row.ok + ' / ' + (row.attempts - row.ok) : ''}
      ${row.correction !== null ? ' · ' + tr('Corrected', 'Düzeltildi') : ''}</li>`;
    })
    .join('');
  const success = traffic
    ? number(tr('Successful requests', 'Başarılı istekler'), pct(m.ok, m.attempts)) +
      number(tr('Success / error', 'Başarılı / hatalı'), m.ok + ' / ' + (m.attempts - m.ok)) +
      number(tr('Complete buckets', 'Tam veri aralıkları'), m.complete + ' / ' + traffic)
    : '';
  return `<dl class="measure-values">
    ${number(tr('Uptime', 'Erişilebilirlik'), m.K ? local(m.observedAvailabilityDisplay) : '—')}
    ${number(tr('Coverage', 'Ölçüm kapsamı'), local(m.coverageDisplay))}
    ${number(tr('Downtime', 'Kesinti'), m.D + ' ' + minutes)}
    ${number(tr('Partial disruption', 'Kısmi aksama'), m.G + ' ' + minutes)}
    ${number(tr('Unknown', 'Bilinmiyor'), m.U + ' ' + minutes)}
    ${m.probes ? number(tr('Valid votes', 'Geçerli ölçümler'), m.votes + ' / ' + 2 * m.probes) : ''}
    ${success}</dl>
    <details><summary>${tr('Daily history', 'Günlük geçmiş')} · UTC</summary><ul>${daily}</ul></details>`;
}

export function dashboard(
  c: Context,
  store: Store,
  page: string,
  binding: number,
  labels: Map<string, string>,
  active: Registration[],
  events: ReturnType<typeof readings>
) {
  const tr = t(c),
    w = copy(lang(c)),
    now = store.now;
  const days = [1, 7, 30, 90].find((n) => String(n) === c.req.query('days')) ?? 7;
  const start = Math.floor(now / day) * day - (days - 1) * day;
  const data = dailyHistory(store, page, binding, start, days);
  if (!data.length && !active.length)
    return `<p class="empty-panel">${tr('No measurements yet. History starts when an approved source becomes active.', 'Henüz ölçüm yok. Onaylı bir kaynak etkinleştiğinde hizmet geçmişi oluşmaya başlar.')}</p>`;
  const live = liveDisplay(store, page, binding);
  const evaluated = evaluateSnapshot({ generatedAt: now, now, watermarkAt: live.watermark, evidence: live.items });
  const deadlines = dependencyDeadlines(active, live.items);
  const cards: string[] = [];
  for (const [key, label] of labels) {
    const r = active.find((x) => x.key === key);
    const rows = data.filter((row) => row.key === key);
    if (!r && !rows.length) continue;
    const item = evaluated.items.find((i) => i.key === key);
    const state = item && (deadlines.get(key) ?? Infinity) > now ? item.state : 'unknown';
    const note =
      item?.recoveryChecks && state !== 'unknown' ? ' · ' + w.recovery + ' ' + item.recoveryChecks + '/3' : '';
    cards.push(`<section class="measure-card"><div class="measure-heading"><h3>${esc(label)}</h3>
      <strong>${r ? w[state] : tr('Manual', 'Manuel')}${note}</strong></div>
      ${r ? samples(store, r, events.get(r.revision) ?? [], tr) : ''}${breakdown(rows, tr)}
      <a href="#connection-${esc(key)}">${tr('Connection details', 'Bağlantı ayrıntıları')}</a></section>`);
  }
  const tabs = [1, 7, 30, 90].map((n) => {
    const label = n === 1 ? tr('Today', 'Bugün') : n + tr(' days', ' gün');
    return n === days
      ? `<strong aria-current="page">${label}</strong>`
      : link(c, '/sources?id=' + encodeURIComponent(page) + '&days=' + n, label);
  });
  return `<h2>${tr('Service health', 'Hizmet sağlığı')}</h2>
    <nav class="measure-range" aria-label="${tr('Measurement period', 'Ölçüm dönemi')}">${tabs.join('')}</nav>
    <p>${isoDateOf(start)} – ${isoDateOf(now)} UTC · ${
      live.watermark
        ? tr('Evaluated through', 'Son değerlendirme') + ' ' + instant(live.watermark)
        : tr('Waiting for data', 'Veri bekleniyor')
    }</p>
    ${cards.join('')}<small>${w.ratesGuide} ${tr('Recent days may change as late data arrives.', 'Geciken veriler son günlerin sonuçlarını değiştirebilir.')}</small>`;
}
