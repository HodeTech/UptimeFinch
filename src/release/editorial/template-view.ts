import type { Context } from 'hono';
import { randomToken } from '../../lib/crypto.ts';
import { escapeHtml as esc } from '../../web/html.ts';
import { button, hidden, input, link, page, t, url, type Actor } from '../core.ts';
import { languages, locales, type Language } from '../public.ts';
import type { Template } from './types.ts';

export interface Library {
  id: string;
  host: string;
  enabled: Language[];
  claim: string;
  list: Template[];
}

export function path(id: string, template?: string) {
  return '/templates?id=' + encodeURIComponent(id) + (template ? '&template=' + encodeURIComponent(template) : '');
}

function translations(c: Context, state: Library, item: Template, invalid: string[]) {
  const tr = t(c);
  return locales
    .map((l) => {
      const required = state.enabled.includes(l);
      const problem = invalid.includes(l) ? ' aria-invalid="true" aria-describedby="template-errors"' : '';
      const status = required ? tr('Required', 'Gerekli') : tr('Optional', 'İsteğe bağlı');
      return `<label><span><span lang="${l}">${languages[l]}</span> · ${status}</span>
   <textarea id="copy-${l}" lang="${l}" name="text_${l}" maxlength="1000" rows="3"${required ? ' required' : ''}${problem}>${esc(item.text[l] ?? '')}</textarea></label>`;
    })
    .join('');
}

function errorSummary(c: Context, state: Library, item: Template, invalid: string[], status: number) {
  const tr = t(c);
  if (status === 409)
    return `<section role="alert" tabindex="-1" autofocus>
 <p>${tr('Your changes are here for comparison. Open the latest version before trying again.', 'Değişikliklerinizi karşılaştırabilirsiniz. Yeniden denemeden önce son sürümü açın.')}</p>
 ${link(c, path(state.id, item.revision ? item.id : undefined), tr('Open latest version', 'Son sürümü aç'))}</section>`;
  if (!invalid.length) return '';
  const fields: Record<string, string> = {
    name: tr('Check the template name', 'Şablon adını kontrol edin'),
    review: tr('Confirm your review', 'Kontrolü onaylayın'),
    limit: tr(
      'This page has 50 templates. Edit a saved template.',
      'Bu sayfada 50 şablon var. Kayıtlı bir şablonu düzenleyin.'
    ),
  };
  const errors = invalid
    .map((key) => {
      const label = fields[key] ?? languages[key as Language];
      const target = fields[key] ? key : 'copy-' + key;
      return `<li><a href="#${target}">${esc(label)}</a></li>`;
    })
    .join('');
  return `<section id="template-errors" role="alert" tabindex="-1" autofocus>
 <strong>${tr('Check the required fields and placeholders. Use plain text without links.', 'Zorunlu alanları ve değişkenleri kontrol edin. Bağlantı içermeyen düz metin kullanın.')}</strong>
 <ul>${errors}</ul></section>`;
}

export function templateView(
  c: Context,
  user: Actor,
  state: Library,
  item: Template,
  status: 200 | 409 | 422 = 200,
  invalid: string[] = [],
  saved?: number
) {
  const tr = t(c);
  const title = tr('Update templates', 'Duyuru şablonları');
  const category = { incident: tr('Incident', 'Olay'), maintenance: tr('Maintenance', 'Bakım') };
  const rows = state.list
    .map((t) => `<li>${link(c, path(state.id, t.id), t.name)} · ${category[t.category]} · v${t.revision}</li>`)
    .join('');
  const list = `<section id="limit"><div class="row"><h2>${tr('Saved templates', 'Kayıtlı şablonlar')}</h2>
 ${item.revision ? link(c, path(state.id), tr('New template', 'Yeni şablon'), true) : ''}</div>
 ${rows ? '<ul>' + rows + '</ul>' : '<p>' + tr('Create a template to reuse a message on this page.', 'Bir metni bu sayfada tekrar kullanmak için şablon oluşturun.') + '</p>'}</section>`;
  const options = (['incident', 'maintenance'] as const)
    .map((k) => `<option value="${k}"${k === item.category ? ' selected' : ''}>${category[k]}</option>`)
    .join('');
  const fields =
    hidden('csrf', user.csrf) +
    hidden('id', state.id) +
    hidden('claim', state.claim) +
    hidden('template', item.id) +
    hidden('revision', item.revision) +
    hidden('operation', randomToken(18));
  const editor = `<section><h2>${item.revision ? tr('Edit template', 'Şablonu düzenle') + ' · v' + item.revision : tr('New template', 'Yeni şablon')}</h2>
 <p>${tr('Saving creates a private version. Existing drafts and scheduled updates keep their original text.', 'Her kayıt özel bir sürüm oluşturur. Mevcut taslaklar ve planlanmış duyurular ilk metinlerini korur.')}</p>
 <form id="template-editor" method="post" action="${esc(url(c, '/templates'))}">${fields}
 ${status === 409 ? '<fieldset disabled>' : ''}
 ${input('name', tr('Template name', 'Şablon adı'), item.name, 'id="name" maxlength="64" required')}
 <label>${tr('Type', 'Tür')}<select name="category">${options}</select></label>
 <h3>${tr('Messages', 'Metinler')}</h3>
 <p>${tr('Use up to 1,000 characters per language. Add other translations before enabling a language.', 'Her dil için en fazla 1.000 karakter kullanın. Yeni bir dili etkinleştirmeden önce çevirisini ekleyin.')}</p>
 <ul><li><code>{service}</code> · ${tr('Selected service names', 'Seçilen hizmetlerin adları')}</li>
 <li><code>{start}</code> · ${tr('Maintenance start in UTC', 'Bakım başlangıcı (UTC)')}</li>
 <li><code>{next}</code> · ${tr('Requires a next update in UTC. Omit for scheduled or closed stages.', 'Sonraki güncelleme saati (UTC) gerektirir. Planlanmış veya kapanmış aşamalarda kullanmayın.')}</li></ul>
 ${translations(c, state, item, invalid)}
 <label><input type="checkbox" id="review" name="review" required> ${tr('I reviewed the translations and placeholders.', 'Çevirileri ve değişkenleri kontrol ettim.')}</label>
 ${button(tr('Save template', 'Şablonu kaydet'), 'save')}
 ${status === 409 ? '</fieldset>' : ''}</form></section>`;
  const back = `<p>${link(c, '/updates?id=' + encodeURIComponent(state.id), tr('Prepare an update', 'Duyuru hazırla'))} · ${esc(state.host)}</p>`;
  const receipt = saved ? `<p role="status">${tr('Template saved', 'Şablon kaydedildi')} · v${saved}</p>` : '';
  const alternate = tr('tr', 'en') as Language;
  const destination = path(state.id, item.revision ? item.id : undefined);
  const toggle =
    status === 409
      ? undefined
      : '<input type="submit" hidden form="template-editor" name="action" value="save">' +
        `<button class="secondary" form="template-editor" name="action" value="language" formnovalidate formaction="${esc(destination)}&amp;lang=${alternate}" lang="${alternate}">${languages[alternate]}</button>`;
  return c.html(
    page(
      c,
      'management',
      title,
      back + receipt + errorSummary(c, state, item, invalid, status) + list + editor,
      user,
      false,
      toggle
    ),
    status
  );
}
