import { join } from 'node:path';
import { designs } from '../../src/release/branding/design.ts';
import { renderSnapshot, statusStyles, type Snapshot } from '../../src/release/public.ts';
import { build, now, today, day } from './health.ts';
import { readFileSync, writeFileSync } from 'node:fs';
import { Hono } from 'hono';
export async function renderExamples(output: string) {
  const app = new Hono();
  app.get('/status.css', statusStyles);
  const baseStyle = await (await app.request('/status.css')).text();
  const style = baseStyle + readFileSync(new URL('./health.css', import.meta.url), 'utf8');
  if (!style.includes('data-design')) throw Error('no style');

  const audit = [];
  for (const state of ['issue', 'resolved']) {
    const status = [0, 1, 2, 3].map((i) => build(i, state === 'resolved'));
    audit.push({
      state,
      services: status.map(({ live, windows, days }) => ({
        live,
        windows,
        marks: days.filter((d) => d.tone !== 'up'),
      })),
    });
    for (const lang of ['tr', 'en'] as const) {
      const tr = lang === 'tr';
      const t = (trValue: string, enValue: string) => (tr ? trValue : enValue);
      const services = ['Web', 'API', t('Mobil', 'Mobile'), t('Ödeme', 'Checkout')];
      const txt = {
        up: t('Çalışıyor', 'Operational'),
        down: t('Kesinti', 'Outage'),
        slow: t('Yavaşlama', 'Degraded'),
        planned: t('Planlı bakım', 'Planned maintenance'),
        unknown: t('Ölçüm yok', 'No data'),
      };
      const date = new Intl.DateTimeFormat(tr ? 'tr-TR' : 'en-GB', { dateStyle: 'medium', timeZone: 'UTC' }).format;
      const percent = (s: string | null) =>
        !s ? t('Yetersiz veri', 'Insufficient data') : tr ? '%' + s.replace('%', '').replace('.', ',') : s;
      const minute = t('dk', 'min');
      const periods = (a: string, b: string) =>
        '<span class="period30">' + a + '</span><span class="period90">' + b + '</span>';
      const summary =
        state === 'issue'
          ? t('API hizmetinde kesinti', 'API outage')
          : t('Tüm hizmetler çalışıyor', 'All services operational');
      const updated = t('Son kontrol', 'Last check');
      const duration =
        '<div class="range-controls" role="radiogroup" aria-label="' +
        t('Geçmiş aralığı', 'History period') +
        '">' +
        [30, 90]
          .map(
            (v) =>
              '<input type="radio" id="uf' +
              v +
              '" name="period" value="' +
              v +
              '" ' +
              (v === 90 ? 'checked' : '') +
              '><label for="uf' +
              v +
              '">' +
              v +
              t(' gün', ' days') +
              '</label>'
          )
          .join('') +
        '</div>';
      const legend =
        '<div class="health-notes"><div class="health-legend">' +
        (['up', 'down', 'planned'] as const).map((k) => '<b class="' + k + '">' + txt[k] + '</b>').join('') +
        '</div><span>' +
        t('Örnek veriler', 'Sample data') +
        ' · UTC</span></div>';
      const method =
        '<details class="metric-guide"><summary>' +
        t('Kullanılabilirlik nasıl hesaplanır?', 'How is availability calculated?') +
        '</summary><p>' +
        t(
          'Ölçüm yapılan dakikaların ne kadarında hizmetin erişilebilir olduğunu gösterir. Veri olmayan süreler hesaba katılmaz. Planlı bakım sırasında yalnızca ölçülen kesinti oranı düşürür. Bugün son kontrole kadar olan süre dahildir.',
          'The share of measured minutes when the service was available. Missing minutes are excluded. Only measured downtime during planned maintenance lowers availability. Today includes time up to the last check.'
        ) +
        '</p></details>';
      for (const design of designs) {
        const snap: Snapshot = {
          title: 'Atlas',
          host: 'status.example.com',
          primary: lang,
          languages: [lang],
          version: 1,
          expires: now + 60000,
          color: 'forest',
          items: [],
          services,
          brand: { design, alt: '', hideBadge: false, groups: {} },
        };
        const skeleton = renderSnapshot(snap, lang, now)
          .replace('<link rel="stylesheet" href="/status.css">', () => '<style>' + style + '</style>')
          .replace(/ href="https?:\/\/[^"]*"/g, ' aria-disabled="true"');
        for (const mode of ['full', 'bars', 'compact']) {
          const showBars = mode !== 'compact',
            showRates = mode === 'full';
          const rows = services
            .map((name, i) => {
              const { days, live, windows } = status[i]!;
              const label = live === 'operational' ? 'up' : live === 'degraded' ? 'slow' : live;
              const rates = showRates
                ? '<span class="pc">' +
                  t('Kullanılabilirlik', 'Availability') +
                  '<strong>' +
                  periods(percent(windows[30].value), percent(windows[90].value)) +
                  '</strong></span>'
                : '';
              const head =
                '<div class="service-head"><h3>' +
                name +
                '</h3><span class="now-tag ' +
                label +
                '">' +
                txt[label] +
                '</span>' +
                rates +
                '</div>';
              if (!showBars) return '<li class="service">' + head + '</li>';
              const blocks = days
                .map((d, j) => {
                  const info = [
                    date(d.date),
                    txt[d.tone],
                    ...(d.D ? [d.D + ' ' + minute] : []),
                    ...(d.maintenance ? [d.maintenance + ' ' + minute] : []),
                    ...(d.U ? [d.U + ' ' + minute + ' ' + txt.unknown] : []),
                  ];
                  return (
                    '<i class="' +
                    d.tone +
                    '" role="img" tabindex="' +
                    (d.tone === 'up' ? '-1' : '0') +
                    '" aria-label="' +
                    info.join(' · ') +
                    '" style="--pos:' +
                    (((j + 0.5) * 100) / 90).toFixed(2) +
                    ';--short:' +
                    (((j - 59.5) * 100) / 30).toFixed(2) +
                    '"></i>'
                  );
                })
                .join('');
              return (
                '<li class="service">' +
                head +
                '<div class="health-bars">' +
                blocks +
                '</div><div class="health-dates"><span>' +
                periods(date(today - 29 * day), date(today - 89 * day)) +
                '</span><span>' +
                t('Bugün', 'Today') +
                '</span></div></li>'
              );
            })
            .join('');
          const snippet =
            '<section id="services"><div class="heading"><h2>' +
            t('Hizmetler', 'Services') +
            '</h2>' +
            (showBars ? duration : '') +
            '</div><div class="sheet"><ul>' +
            rows +
            '</ul></div>' +
            (showBars ? legend : '') +
            (showRates ? method : '') +
            '</section>';
          const top =
            '<div class="summary ' +
            (state === 'issue' ? 'incident' : 'resolved') +
            '"><div><span class="kind">' +
            summary +
            '</span><div class="shortcuts"><a href="#services">' +
            t('Hizmetleri gör', 'View services') +
            ' ↓</a></div></div><div><small>' +
            updated +
            '</small><time datetime="2026-12-29T09:09:00.000Z">' +
            date(today) +
            ' 09:09 UTC</time></div></div></div>';
          const hd = skeleton.indexOf('<div class="summary '),
            art = skeleton.indexOf('<div class="drawing"'),
            tail = skeleton.indexOf('<section id="services">');
          if (hd < 0 || art < hd || tail < art) throw Error('Reader structure changed');
          const html =
            skeleton.slice(0, hd) +
            top +
            skeleton.slice(art, tail) +
            snippet +
            skeleton.slice(skeleton.indexOf('</main>', tail));
          const file = design + '-' + lang + '-' + state + (mode === 'full' ? '' : '-' + mode) + '.html';
          writeFileSync(join(output, 'view', file), html);
        }
      }
    }
  }
  writeFileSync(join(output, 'availability-checks.json'), JSON.stringify(audit, null, 2));
}
