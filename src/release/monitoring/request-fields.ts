import type { Context } from 'hono';
import { escapeHtml as esc } from '../../web/html.ts';
import { input, t } from '../core.ts';
import { select } from '../setup.ts';
import type { Preference, ConnectionRequest } from './requests.ts';

export function instructions(c: Context) {
  return (
    '<p class="monitor-note">' +
    t(c)(
      'Choose how to monitor each service. You can start manually and add a connection later. Connection details stay private. Never enter credentials or customer data.',
      'Her hizmet için bir izleme yöntemi seçin. Elle başlayıp bağlantıyı daha sonra ekleyebilirsiniz. Bağlantı bilgileri gizli kalır. Parola, erişim anahtarı veya müşteri verisi girmeyin.'
    ) +
    '</p>'
  );
}

export function describePreference(c: Context, p: Preference) {
  const tr = t(c);
  if (p.kind === 'probe')
    return (
      esc(p.url) +
      ' · ' +
      tr('Expected response', 'Beklenen yanıt') +
      ' <code>' +
      esc(p.marker === 'ready' ? '{"ready":true}' : p.marker) +
      '</code>'
    );
  return (
    tr('Traffic', 'Trafik') +
    ' · ' +
    esc(p.series) +
    ' · ' +
    (p.region === 'all'
      ? tr('All regions', 'Tüm bölgeler')
      : tr('Region', 'Bölge') + ' ' + esc(p.region.toUpperCase()))
  );
}

export function connectionProblem(c: Context, key: string) {
  const tr = t(c);
  if (/^url\d*$/u.test(key))
    return tr(
      'Enter an HTTP or HTTPS address on your product domain. Exclude the status page, credentials, query, fragment and custom ports.',
      'Ürün alan adınızda HTTP veya HTTPS adresi girin. Durum sayfasını, kimlik bilgilerini, sorgu parametrelerini, # işaretini ve özel portları kullanmayın.'
    );
  if (/^marker\d+$/u.test(key))
    return tr(
      'Enter ready or a single response word starting with a lowercase letter. Use up to 64 lowercase letters, numbers or hyphens.',
      'ready ya da küçük harfle başlayan tek bir yanıt sözcüğü girin. En fazla 64 küçük İngilizce harf, rakam veya kısa çizgi kullanın.'
    );
  if (/^series\d+$/u.test(key))
    return tr(
      'Use a unique identifier starting with a lowercase letter. Use up to 64 lowercase letters, numbers or hyphens.',
      'Küçük harfle başlayan benzersiz bir kimlik girin. En fazla 64 küçük İngilizce harf, rakam veya kısa çizgi kullanın.'
    );
  if (key === 'checks' || key === 'series')
    return tr(
      'This selection exceeds your monitoring limits. Reduce the number of connections or select another plan.',
      'Seçiminiz paketinizdeki izleme sınırını aşıyor. Bağlantı sayısını azaltın veya başka bir paket seçin.'
    );
  return '';
}

export function connectionFields(
  c: Context,
  i: string,
  p?: Preference,
  fields?: URLSearchParams,
  invalid = '',
  legacy = '',
  required = false,
  scope = ''
) {
  const tr = t(c);
  const choices: Record<string, string> = required ? {} : { manual: tr('Manual updates', 'Elle güncelleme') };
  choices.check = tr('HTTP / HTTPS health check', 'HTTP / HTTPS sağlık kontrolü');
  choices.counter = tr('Real traffic · successful and failed requests', 'Gerçek trafik · başarılı ve hatalı istekler');
  if (legacy) choices[legacy] = tr('Keep verified manifest settings', 'Dosyadaki kaynak ayarlarını koru');
  const value = (name: string, initial = '') => fields?.get(name + i) ?? initial;
  const fallback = p || required ? 'check' : 'manual';
  const selected = p?.kind === 'traffic' ? 'counter' : fallback;
  const kind = value('kind', legacy || selected);
  const hint = (key:string) => 'hint-' + scope + key + i;
  const attrs = (key: string) =>
    ' id="app-' +
    scope +
    key +
    i +
    '"' +
    (invalid === key + i ? ' aria-invalid="true"' : '') +
    (key !== 'kind' || invalid === key + i
      ? ' aria-describedby="' + [key === 'kind' ? '' : hint(key === 'region' ? 'series' : key),
        invalid === key + i ? 'connection-error' : ''].filter(Boolean).join(' ') + '"' : '');
  const url = value('url', p?.kind === 'probe' ? p.url : '');
  const preview = (v: string) => (/^[a-z0-9-]{0,64}$/u.test(v) ? v : '');
  return `<div class="connection-fields">
 ${select('kind' + i, tr('Monitoring method', 'İzleme yöntemi'), choices, kind, attrs('kind'))}
 ${required ? '' : `<small class="manual-explanation">${tr('Your team posts updates when something changes. No automatic checks run. You can connect a source later.',
   'Hizmetin durumunu ekibiniz duyuru yayımlayarak günceller. Otomatik kontrol yapılmaz. Daha sonra bağlantı ekleyebilirsiniz.')}</small>`}
 <div class="connection-probe">
 ${input('url' + i, tr('Health check URL', 'Sağlık kontrolü adresi'), /[@?#\\\s]/u.test(url) ? '' : url.slice(0, 512), 'autocomplete="off" spellcheck="false" inputmode="url" maxlength="512" placeholder="https://api.example.com/health"' + attrs('url'))}
 <small id="${hint('url')}">${tr('Use a public URL on your product domain without credentials, redirects or query parameters. HTTPS also checks the certificate and expiry.', 'Ürünün alan adında, dışarıdan erişilebilen bir adres girin. Parola, yönlendirme veya sorgu parametresi kullanmayın. HTTPS ile sertifika da denetlenir.')}</small>
 <div class="connection-marker">${input('marker' + i, tr('Expected response', 'Beklenen yanıt'), preview(value('marker', p?.kind === 'probe' ? p.marker : 'ready')), 'autocomplete="off" maxlength="64"' + attrs('marker'))}
 <small id="${hint('marker')}">${tr('The endpoint must return HTTP 200. For', 'Adres HTTP 200 döndürmeli.')} <code>{"ready":true}</code> ${tr('enter', 'yanıtı için')} <code>ready</code>${tr('. For plain text, enter the exact word, such as ok.', ' yazın. Düz metin için dönen kelimeyi aynen girin. Örneğin ok.')}</small></div>
 </div>
 <div class="connection-traffic">
 ${input('series' + i, tr('Traffic series ID', 'Trafik serisi kimliği'), preview(value('series', p?.kind === 'traffic' ? p.series : '')), 'autocomplete="off" spellcheck="false" maxlength="64" placeholder="checkout-api"' + attrs('series'))}
 ${select('region' + i, tr('Traffic scope', 'Trafik kapsamı'), { all: tr('All regions', 'Tüm bölgeler'), a: tr('Region A', 'Bölge A'), b: tr('Region B', 'Bölge B') }, value('region', p?.kind === 'traffic' ? p.region : 'all'), attrs('region'))}
 <small id="${hint('series')}">${tr('Use the ID agreed with your developer. The product must send aggregate request counts every minute. No user records are needed.', 'Geliştiricinizle belirlediğiniz kimliği girin. Ürününüz her dakika toplu istek sayılarını göndermelidir. Kullanıcı kaydı gerekmez.')}</small>
 </div></div>`;
}

export function requestSummary(c: Context, requests: ConnectionRequest[]) {
  if (!requests.length) return '';
  const tr = t(c);
  return (
    '<section><h2>' +
    tr('Monitoring requests', 'İzleme talepleri') +
    '</h2><ul>' +
    requests.map((x) => '<li>' + esc(x.key) + ' · ' + describePreference(c, x.preference) + '</li>').join('') +
    '</ul><p>' +
    tr(
      'After opening, follow verification under Monitoring.',
      'Sayfa açıldıktan sonra doğrulama durumunu İzleme bölümünden takip edin.'
    ) +
    '</p></section>'
  );
}

export function setupConnections(
  c: Context,
  keys: string[],
  saved: ConnectionRequest[],
  fields?: URLSearchParams,
  issue = ''
) {
  const tr = t(c);
  return (
    '<details' +
    (saved.length || fields ? ' open' : '') +
    '><summary>' +
    tr('Monitoring · optional', 'İzleme · isteğe bağlı') +
    '</summary>' +
    instructions(c) +
    keys
      .map(
        (key, i) =>
          '<fieldset><legend>' +
          esc(key) +
          '</legend>' +
          connectionFields(c, String(i), saved.find((x) => x.key === key)?.preference, fields, issue) +
          '</fieldset>'
      )
      .join('') +
    '<p>' +
    tr('Each connection requires separate verification.', 'Her bağlantı ayrıca doğrulanır.') +
    '</p></details>'
  );
}
