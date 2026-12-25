import type { Context } from 'hono';
import { randomToken } from '../../lib/crypto.ts';
import { escapeHtml as esc } from '../../web/html.ts';
import { button, form, hidden, input, link, page, t, url, type Actor, type Store } from '../core.ts';
import { languages, locales, type Language } from '../public.ts';
import { subscriberBrand } from './model.ts';
import {
  labelBlockers,
  localeBlockers,
  localeDependencies,
  previewId,
  type Draft,
  type LocalePage,
  type LocaleDependency,
} from './locale-data.ts';

const languageName = (l: Language) => `<span lang="${l}">${languages[l]}</span>`;
const path = (id: string) => '/languages?id=' + encodeURIComponent(id);
function controls(state: LocalePage) {
  return (
    hidden('id', state.r.id) +
    hidden('claim', state.scope.alias) +
    hidden('expectedRevision', state.revision) +
    hidden('operation', randomToken(18))
  );
}
function languageEditor(c: Context, state: LocalePage, draft: Draft, invalid: Set<string>) {
  const tr = t(c);
  const switches = locales
    .map(
      (l) =>
        `<label><input type="checkbox" name="show_${l}"${draft.languages.includes(l) ? ' checked' : ''}> ${languageName(l)}</label>`
    )
    .join('');
  const options = draft.languages
    .map((l) => `<option lang="${l}" value="${l}"${draft.primary === l ? ' selected' : ''}>${languages[l]}</option>`)
    .join('');
  const unavailable = !draft.languages.includes(draft.primary);
  const groups = locales.map((l) => {
    const fields = state.catalog.map(({ publicKey, label }) => {
      const field = publicKey + '_' + l;
      const bad = invalid.has(field) ? ' aria-invalid="true" aria-describedby="language-errors"' : '';
      const published = state.live.labels[publicKey]?.[state.live.primary] ?? label;
      return input(field, published, draft.labels[publicKey]?.[l] ?? '', `id="${field}" lang="${l}" maxlength="240"${bad}`);
    });
    return `<fieldset data-service-language="${l}"${draft.languages.includes(l) ? '' : ' hidden disabled'}><legend>${languageName(l)}</legend>${fields.join('')}
    <label><input type="checkbox" name="share_${l}"> ${tr('Fill blanks with the published names shown above each field.', 'Boş bıraktığım alanlarda yukarıda gösterilen, yayındaki adları kullan.')}</label></fieldset>`;
  });
  return `<fieldset class="language-set"><legend>${tr('Visitor languages', 'Ziyaretçi dilleri')}</legend><div>${switches}</div></fieldset>
    ${button(tr('Update fields for selected languages', 'Seçtiğim dillerin alanlarını göster'), 'options', true)}
    <label>${tr('Default page language', 'Sayfanın ana dili')}<select name="primary"${unavailable ? ' aria-invalid="true"' : ''}>
      ${unavailable ? `<option value="" selected>${tr('Choose a language', 'Dil seçin')}</option>` : ''}${options}</select></label>
    <small>${tr('Used if the visitor’s browser language is unavailable.', 'Ziyaretçinin tarayıcı dili seçili diller arasında yoksa bu dil kullanılır.')}</small>
    <h3>${tr('Service names', 'Hizmet adları')}</h3>
    <p>${tr(
      'Enter a unique name for each service, up to 240 characters. You can save incomplete translations privately.',
      'Her hizmet için en fazla 240 karakterlik farklı bir ad girin. Eksik çevirileri özel taslak olarak kaydedebilirsiniz.'
    )}</p>
    ${groups.join('')}${button(tr('Save draft and preview', 'Taslağı kaydet ve önizle'), 'draft')}`;
}

function review(
  c: Context,
  store: Store,
  state: LocalePage,
  user: Actor,
  sources: LocaleDependency[],
  blocked: boolean
) {
  const tr = t(c);
  const { draft } = state;
  const brand = subscriberBrand(store, state.r.id);
  const sections = draft.languages.map((l) => {
    const names = state.catalog.map(({ publicKey }) => `<li>${esc(draft.labels[publicKey]?.[l] || '—')}</li>`).join('');
    const examples = sources
      .slice(0, 3)
      .map((m) =>
        m.translations[l] && !m.stale.includes(l) ? `<p class="verbatim">${esc(m.translations[l]!)}</p>` : ''
      )
      .join('');
    return `<h3>${languageName(l)}${l === draft.primary ? tr(' · Default', ' · Varsayılan') : ''}</h3>
      <section lang="${l}" class="page-preview" data-color="${esc(brand.color)}">
      <small>${esc(state.r.host)}</small><h4>${esc(brand.title)}</h4><ul>${names}</ul>${examples}</section>
      <label><input type="checkbox" name="review_${l}" required> ${tr('I reviewed this preview', 'Bu önizlemeyi kontrol ettim')} · ${languageName(l)}</label>`;
  });
  const removed = state.settings.languages.filter((l) => !draft.languages.includes(l));
  const warning = removed.length
    ? `<p>${tr(
        'Delivery pauses for subscribers using these languages until they choose a replacement.',
        'Bu dilleri kullanan aboneler yeni bir dil seçene kadar bildirim gönderimi durur.'
      )} ${removed.map(languageName).join(' · ')}</p>`
    : '';
  return (
    `<section><h2>${tr('Private preview', 'Özel önizleme')}</h2>
    <p>${tr(
      'Changing the languages, default or service translations cancels pending update notifications approved for the previous settings.',
      'Diller, varsayılan dil veya hizmet çevirileri değiştiğinde önceki ayarlar için onaylanan bekleyen duyuru bildirimleri iptal edilir.'
    )}</p>
    <p>${tr(
      'Service names and a sample of recent translations. Only the saved draft can be published.',
      'Hizmet adları ve son çevirilerden örnekler. Yalnızca kayıtlı taslak yayımlanabilir.'
    )}</p>` +
    form(
      c,
      '/languages',
      controls(state) +
        hidden('preview', previewId(store, state, sources)) +
        sections.join('') +
        warning +
        (blocked ? '' : button(tr('Publish reviewed languages', 'Kontrol edilen dilleri yayımla'), 'apply')),
      user
    ) +
    form(c, '/languages', controls(state) + button(tr('Discard draft', 'Taslağı sil'), 'discard', true), user) +
    '</section>'
  );
}

export function translationIssues(c: Context, missing: ReturnType<typeof localeBlockers>) {
  const tr = t(c);
  const kinds = {
    report: tr('Update', 'Duyuru'),
    schedule: tr('Maintenance', 'Bakım'),
    template: tr('Template', 'Şablon'),
  };
  return missing.map(
    (item) =>
      `<li>${languages[item.locale]} · ${kinds[item.kind]} ${esc(item.reference)} · v${item.revision} · ${esc(item.field)} · ${
        item.stale
          ? tr('Review after correction', 'Düzeltme sonrası kontrol edin')
          : tr('Missing translation', 'Çeviri eksik')
      }</li>`
  );
}

function restoreForm(c: Context, state: LocalePage, user: Actor) {
  if (!state.prior || state.saved) return '';
  const label = t(c)('Load previous languages and names as a draft', 'Önceki dilleri ve adları taslağa yükle');
  return form(c, '/languages', controls(state) + button(label, 'restore', true), user);
}

export function localeView(
  c: Context,
  store: Store,
  user: Actor,
  state: LocalePage,
  input?: Draft,
  error = '',
  status: 200 | 409 | 422 = 200
) {
  const tr = t(c);
  const { r, settings } = state;
  const draft = input ?? state.draft;
  const sources = localeDependencies(store, r.id, state.scope.binding, state.plan);
  const names = labelBlockers(state.catalog, draft);
  const missing = localeBlockers(draft.languages, sources);
  const problem = {
    missing: tr('Enter a name', 'Ad girin'),
    invalid: tr('Enter a plain name of up to 240 characters', 'En fazla 240 karakterlik düz metin girin'),
    duplicate: tr('Choose a unique name', 'Farklı bir ad seçin'),
  };
  const issues = [
    ...names.map(
      (item) =>
        `<li><a href="#${item.field}">${languages[item.locale]} · ${esc(item.label)} · ${problem[item.problem]}</a></li>`
    ),
    ...translationIssues(c, missing),
  ];
  const translations = missing.length
    ? link(c, '/page?id=' + r.id + '&tab=updates', tr('Review translations', 'Çevirileri kontrol et'))
    : '';
  const reload = status === 409 ? link(c, path(r.id), tr('Open saved version', 'Kayıtlı sürümü aç')) : '';
  const list = issues.length ? `<ul>${issues.join('')}</ul>` : '';
  const summary =
    error || issues.length
      ? `<section id="language-errors" role="alert" tabindex="-1" autofocus>
    <strong>${esc(error || tr('Complete these fields before publishing', 'Yayımlamadan önce bu alanları tamamlayın'))}</strong>
    ${list}
    ${translations}${reload}</section>`
      : '';
  const receipt = c.req.query('receipt') ?? '';
  const revision = Number(receipt);
  const accepted =
    Number.isSafeInteger(revision) &&
    /^[1-9]\d{0,15}$/u.test(receipt) &&
    store.db.get<{ revision: number }>(
      'SELECT revision FROM locale_receipt WHERE page=? AND binding=? AND actor=? AND revision=?',
      [r.id, state.scope.binding, user.id, revision]
    );
  const intro = `<p>${link(c, '/page?id=' + r.id + '&tab=design', tr('Page settings', 'Sayfa ayarları'))} · ${esc(r.host)}</p>
    ${accepted ? `<p role="status">${tr('Change recorded', 'Değişiklik kaydedildi')} · v${esc(accepted.revision)}</p>` : ''}
    <section><h2>${tr('Published languages', 'Yayımlanan diller')} · v${state.liveRevision}</h2>
    <p>${settings.languages.map((l) => languageName(l) + (l === settings.primary ? tr(' (default)', ' (varsayılan)') : '')).join(' · ')}</p>
    <small>${r.dirty ? tr('Publication queued', 'Yayın sırada') : tr('Published', 'Yayımlandı')}</small></section>`;
  const editor = `<section><h2>${tr('Private draft', 'Özel taslak')} · v${state.revision}</h2>
    <p>${tr(
      'Choose the languages visitors can switch between. Changes stay private until you approve the preview. Your portal language stays the same.',
      'Ziyaretçilerin kullanabileceği dilleri seçin. Önizlemeyi onaylayana kadar değişiklikler yayımlanmaz. Panel dili değişmez.'
    )}</p>
    <form id="language-editor" method="post" action="${esc(url(c, '/languages'))}">
    ${hidden('csrf', user.csrf)}${controls(state)}
    ${status === 409 ? '<fieldset disabled>' : ''}
    ${languageEditor(c, state, draft, new Set(names.map((n) => n.field)))}
    ${status === 409 ? '</fieldset>' : ''}
    </form>${status === 409 ? '' : '<script src="/ui/languages.js" defer></script>'}</section>`;
  const alternate = tr('tr', 'en') as Language;
  const toggle =
    status === 409
      ? `<a href="${path(r.id)}&amp;lang=${alternate}">${languages[alternate]}</a>`
      : '<input type="submit" hidden form="language-editor" name="action" value="draft">' +
        `<button class="secondary" form="language-editor" name="action" value="options" formnovalidate formaction="/languages?lang=${alternate}">${languages[alternate]}</button>`;
  const preview =
    state.saved && !input && status !== 409 ? review(c, store, state, user, sources, issues.length > 0) : '';
  const restore = !input && status === 200 ? restoreForm(c, state, user) : '';
  return c.html(
    page(
      c,
      'management',
      tr('Languages and service names', 'Diller ve hizmet adları'),
      intro + summary + editor + preview + restore,
      user,
      false,
      toggle
    ),
    status
  );
}
