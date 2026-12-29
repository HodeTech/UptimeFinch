import type { Context } from 'hono';
import { escapeHtml as esc } from '../../web/html.ts';
import { PLANS, type Plan } from '../../domain/plans.ts';
import { hidden, contentLanguage, t, type Store } from '../core.ts';
import { order } from './payment.ts';
import { languages, locales, type Language } from '../public.ts';
import { select } from '../setup.ts';
import { connectionFields } from '../monitoring/request-fields.ts';
import { preference } from '../monitoring/requests.ts';
import { formRows, maxRows, visitorLanguages, visitorName, type Candidate } from './proposal.ts';
import { intakePlans, type Application } from './entry.ts';

export function progress(c: Context, step: number) {
  const tr = t(c);
  return `<ol class="apply-progress" aria-label="${tr('Application steps', 'Başvuru adımları')}">${[
    tr('Page', 'Sayfa'),
    tr('Services', 'Hizmetler'),
    tr('Review', 'Kontrol'),
    tr('Payment', 'Ödeme'),
  ]
    .map((label, i) => `<li${step === i + 1 ? ' aria-current="step"' : ''}><span>${i + 1}</span>${label}</li>`)
    .join('')}</ol>`;
}

// A reviewed import can have a completely different ordered key list from the saved draft.
export function basisStamp(store: Store, a: Application, candidate: string) {
  return store.hash('application-editor', JSON.stringify([a.owner, a.id, a.version, candidate]));
}

export function choices(store: Store, purchased?: Plan): Record<string,string> {
  const ids = purchased ? [purchased] : intakePlans(store);
  return Object.fromEntries(ids.map(id => [id, PLANS[id].name]));
}

export function planLimits(c: Context, allowed: Record<string,string>) {
  const tr = t(c);
  const rows = Object.entries(PLANS).filter(([id])=> Object.hasOwn(allowed,id)).map(
    ([id, plan]) =>
      `<span data-plan="${id}"><strong>${plan.name}</strong> · ${plan.monthlyCents / 100} USD/${tr('month', 'ay')} · ${plan.components} ${tr('services per page', 'hizmet / sayfa')} · ${plan.checks} ${tr('HTTP/HTTPS targets', 'HTTP/HTTPS hedefi')} · ${plan.series} ${tr('traffic series', 'trafik serisi')}</span>`
  );
  return '<div class="plan-limits" aria-live="polite">' + rows.join('') + '</div>';
}

export function accentColors(c: Context) {
  const tr = t(c);
  return {
    forest: tr('Forest green', 'Orman yeşili'),
    plum: tr('Plum', 'Erik moru'),
    graphite: tr('Graphite', 'Grafit grisi'),
    ocean: tr('Ocean blue', 'Okyanus mavisi'),
  };
}

function planHint(c: Context, paused: boolean, purchased: boolean) {
  const tr = t(c);
  if (paused) return tr(
    'The previous plan is paused. Choose another plan and review its limits.',
    'Önceki paket başvuruya kapalı. Başka bir paket seçip sınırlarını inceleyin.'
  );
  if (purchased) return tr('The submitted price is tied to this plan and domain.', 'Başvuru tutarı bu paket ve alan adına bağlıdır.');
  return tr(
    'Enter a discount coupon or review your transfer amount at payment.',
    'Ödeme adımında indirim kuponu girebilir veya havale tutarını görebilirsiniz.'
  );
}

export function editor(
  c: Context,
  store: Store,
  a: Application,
  manifestLink: string,
  fields?: URLSearchParams,
  invalid = '',
  reviewed?: Candidate
) {
  const tr = t(c);
  const d: Candidate = reviewed ?? JSON.parse(a.candidate);
  const purchase = order(store, a.id);
  const items = d.manifest.components;
  const initial = !d.title;
  const value = (key: string, v: string) => fields?.get(key) ?? v;
  const selectedPlan = value('plan', d.plan);
  const options = choices(store, purchase?.plan);
  const paused = !Object.hasOwn(options,selectedPlan);
  const chosen = value('primary', initial ? contentLanguage(c) : d.primary) as Language;
  const primary = locales.includes(chosen) ? chosen : contentLanguage(c);
  const selected = (l: Language) =>
    fields?.has('rows') ? fields.has('show_' + l) : !initial && l !== primary && visitorLanguages(d).includes(l);
  const rows = fields
    ? formRows(fields, Math.max(items.length, fields.has('kind' + items.length) ? items.length + 1 : 0))
    : items.length;
  const adding = fields?.get('action') === 'add';
  const count = Math.max(items.length, Math.min(maxRows, rows + Number(adding)));
  const second = !paused && (invalid
    ? !['company', 'title', 'host', 'domain', 'plan', 'primary', 'color'].includes(invalid) && !!fields
    : fields
      ? adding || fields.get('panel') === 'services'
      : !!reviewed);
  const limits = JSON.stringify(Object.fromEntries(Object.entries(PLANS).map(([id, p]) => [id, p.components])));
  const title = (name: string, label: string, v: string, hint: string, placeholder: string, max = 64) =>
    `<div><label for="app-${name}">${label}</label>
    <input name="${name}" value="${esc(value(name, v).slice(0, max))}" id="app-${name}"${purchase && name === 'domain' ? ' readonly' : ''} required maxlength="${max}" placeholder="${placeholder}"${max > 64 ? ' autocapitalize="none" spellcheck="false"' : ''}
      aria-describedby="hint-${name}${invalid === name ? ' application-error" aria-invalid="true' : ''}">
    <small id="hint-${name}">${hint}</small></div>`;
  const choice = locales
    .map(
      (l) =>
        `<label data-option="${l}"><input type="checkbox" name="show_${l}"${selected(l) ? ' checked' : ''}> <span lang="${l}">${languages[l]}</span></label>`
    )
    .join('');
  const basic = `<section class="application-panel" id="apply-page" aria-labelledby="page-heading">
    <h2 id="page-heading" tabindex="-1">${tr('Your status page', 'Durum sayfanız')}</h2>
    <div class="apply-grid">
    ${title(
      'company',
      tr('Organization name', 'Kuruluş adı'),
      d.company,
      tr('The company or team applying for access.', 'Başvuruyu yapan şirket veya ekip.'),
      tr('Your organization', 'Şirket veya ekip adı')
    )}
    ${title(
      'title',
      tr('Public page title', 'Durum sayfasının başlığı'),
      d.title,
      tr('Visitors see this title in every language.', 'Tüm dillerde sayfanın en üstünde görünür.'),
      tr('e.g. Cloud service status', 'Örn. Bulut hizmet durumu')
    )}
    ${title(
      'domain',
      tr('Product domain', 'Ürünün alan adı'),
      d.domain,
      tr(
        'Enter the domain you control, without https:// or a path.',
        'Size ait alan adını https:// ve sayfa yolu olmadan girin.'
      ),
      'example.com',
      238
    )}
    ${title(
      'host',
      tr('Status page address', 'Durum sayfasının adresi'),
      d.host,
      tr(
        'Use an unused subdomain. We will ask you to verify it via DNS.',
        'Kullanılmayan bir alt alan adı seçin. Sonraki aşamada DNS kaydıyla doğrulayacaksınız.'
      ),
      'status.example.com',
      238
    )}
    </div>
    <div class="apply-grid">
      <div>${select('primary', tr('Default page language', 'Sayfanın ana dili'), languages, primary, 'id="app-primary" aria-describedby="primary-hint"')}
      <small id="primary-hint">${tr('Used when the visitor’s browser language is unavailable. Your portal language stays the same.', 'Ziyaretçinin tarayıcı dili listede yoksa kullanılır. Panel dilini değiştirmez.')}</small></div>
      <div>${select('plan', tr('Service plan', 'Hizmet paketi'), paused ? {'': tr('Choose another plan','Başka paket seçin'), ...options} : options, paused ? '' : selectedPlan,
        ' id="app-plan" required aria-describedby="plan-hint' + (invalid === 'plan' ? ' application-error" aria-invalid="true"' : '"'))}
      <small id="plan-hint">${planHint(c, paused, !!purchase)}</small></div>
    </div>
    <noscript>${hidden('previousPrimary', primary)}</noscript>
    <details class="language-options"${locales.some((l) => l !== primary && selected(l)) ? ' open' : ''}>
      <summary>${tr('Additional languages', 'Ek diller')} <span>${tr('Optional', 'İsteğe bağlı')}</span></summary>
      <p>${tr(
        'Choose only the languages you can maintain. Each new notice needs text in all selected languages.',
        'Yalnızca içerik hazırlayabileceğiniz dilleri seçin. Her duyuruyu seçtiğiniz tüm dillerde yazmanız gerekir.'
      )}</p>
      <div>${choice}</div>
    </details>
    <details class="apply-color"><summary>${tr('Accent color', 'Vurgu rengi')} <span>${tr('Optional', 'İsteğe bağlı')}</span></summary>
      ${select(
        'color',
        tr('Color for links and buttons', 'Bağlantı ve düğme rengi'),
        accentColors(c),
        value('color', d.color)
      )}
    </details>
    ${planLimits(c,options)}
    <div class="apply-actions" data-next hidden><small>${tr('You can save after reviewing the details.', 'Bilgilerinizi son adımda kontrol edip kaydedebilirsiniz.')}</small><button type="button">${tr('Continue to services', 'Hizmetlere geç')} →</button></div>
  </section>`;

  function service(index: number) {
    const item = items[index];
    const suffix = index < 0 ? 'INDEX' : String(index);
    const legacy = item?.source && item.source.kind !== 'manual' ? item.source : undefined;
    const request = d.requests?.find((q) => q.key === item?.key)?.preference;
    const names = locales
      .map((l) => {
        const name = l + suffix;
        const label = item && !initial && visitorLanguages(d).includes(l) ? visitorName(d, index, l) : '';
        const error = invalid === name;
        return `<div data-name="${l}"><label for="app-${name}">${tr('Service name', 'Hizmet adı')} <span lang="${l}">· ${languages[l]}</span></label>
        <input name="${name}" value="${esc(value(name, label).slice(0, 240))}" id="app-${name}" lang="${l}" maxlength="240" autocomplete="off"
          placeholder="${tr('e.g. Sign in', 'Örn. Oturum açma')}" aria-describedby="service-help${error ? ' application-error" aria-invalid="true' : ''}"></div>`;
      })
      .join('');
    const removed = fields?.get('remove' + suffix) === 'on';
    return `<fieldset class="service-entry" id="service-${suffix}">
      <legend>${tr('Service', 'Hizmet')} <span>${index < 0 ? 'NUMBER' : index + 1}</span></legend>
      <div class="service-body">
        <div class="service-names">${names}</div>
        ${connectionFields(c, suffix, request ?? (legacy ? preference(legacy, 'ready') : undefined), fields, invalid, legacy?.kind)}
      </div>
      <label class="remove-service"><input type="checkbox" name="remove${suffix}"${removed ? ' checked' : ''}>
        <span>${tr('Remove this service', 'Bu hizmeti kaldır')}</span>
        <span>${tr('Removed · Undo', 'Kaldırıldı · Geri al')}</span></label>
    </fieldset>`;
  }
  const identity = reviewed ? JSON.stringify(reviewed) : '';
  return `${identity ? hidden('basis', identity) + hidden('proofOfBasis', basisStamp(store, a, identity)) : ''}
    ${hidden('rows', count)}${hidden('panel', second ? 'services' : 'page')}
    ${basic}
    <section class="application-panel" id="apply-services" aria-labelledby="services-heading">
      <h2 tabindex="-1" id="services-heading">${tr('What should visitors be able to check?', 'Hangi hizmetlerin durumu gösterilsin?')}</h2>
      <p id="service-help">${tr(
        'Add each customer-facing function separately, such as Sign in or Search. Give each a different name.',
        'Oturum açma, arama veya ödeme gibi işlevleri ayrı ayrı ekleyin. Her hizmete farklı bir ad verin.'
      )}</p>
      <small class="translation-help">${tr('Leave a translation blank to reuse the main name.', 'Çeviriyi boş bırakırsanız ana dildeki ad kullanılır.')}</small>
      <div class="service-rows" data-limits="${esc(limits)}">${Array.from({ length: count }, (_, i) => service(i)).join('')}</div>
      <template id="service-template">${service(-1)}</template>
      <div class="add-line"><button name="action" value="add" formnovalidate class="secondary">${tr('+ Add service', '+ Hizmet ekle')}</button>
      <small role="status"></small></div>
      <details class="file-import"${invalid === 'manifest' ? ' open' : ''}><summary>${tr('Import services from JSON', 'JSON dosyasından hizmet aktar')}</summary>
        <p>${tr(
          'Use the template for this application. Import replaces the service list and monitoring requests in your preview.',
          'Bu başvuruya ait şablonu kullanın. Aktarım, önizlemede mevcut hizmetlerin ve izleme taleplerinin yerini alır.'
        )}</p>
        ${manifestLink}
        <label>${tr('UTF-8 JSON file · up to 65,536 bytes', 'UTF-8 JSON dosyası · en fazla 65.536 bayt')}<input name="manifest" type="file" accept=".json,application/json" id="app-manifest"></label>
        ${tr('Imported files start with English and Turkish. Edit languages before saving.', 'Dosya İngilizce ve Türkçe ile açılır. Kaydetmeden önce dilleri düzenleyebilirsiniz.')}
        ${'<button class="secondary" name="action" value="import">' + tr('Preview file', 'Dosyayı önizle') + '</button>'}
      </details>
      <div class="apply-actions"><button type="button" class="secondary" data-prev hidden>← ${tr('Page details', 'Sayfa bilgileri')}</button>
        <button name="action" value="preview">${tr('Review application', 'Başvuruyu kontrol et')} →</button></div>
    </section>`;
}
