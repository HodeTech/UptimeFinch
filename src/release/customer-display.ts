import type { Context, Hono } from 'hono';
import { getCookie, setCookie } from 'hono/cookie';
import { account, body, button, check, field, form, hidden, lang, t, type Actor, type Store } from './core.ts';
import { dashboardPages } from './customer-access.ts';
import { zones } from './management-ui.ts';

// Cosmetic defaults for this host and browser. No identity, session or tenant data.
const name = '__Host-uf-display';
const options = { secure: true, httpOnly: true, sameSite: 'Strict', path: '/' } as const;
const isLanguage = (value: string) => value === 'auto' || value === 'tr' || value === 'en';

export function customerDisplay(app: Hono, store: Store) {
  app.use('*', async (c, next) => {
    const saved = getCookie(c, name);
    if (saved) {
      const [language, zone, extra] = saved.split('|');
      if (language && isLanguage(language) && zone && zones.includes(zone) && extra === undefined) {
        if (language !== 'auto') c.set('displayLanguage', language);
        if (store.config.operations) c.set('displayZone', zone);
      }
    }
    await next();
  });
  app.post('/settings', async (c) => {
    account(c, store, 'management');
    const f = await body(c, 1024);
    const user = account(c, store, 'management', f);
    const reset = field(f, 'action') === 'reset';
    check(reset || field(f, 'action') === 'display');
    const language = reset ? 'auto' : field(f, 'language');
    const zone = reset || !user.operations ? 'Europe/Istanbul' : field(f, 'zone');
    check(isLanguage(language) && zones.includes(zone));
    const selected = field(f, 'id');
    const target = new URLSearchParams({ result: reset ? 'reset' : 'saved' });
    if (selected && dashboardPages(store, user).some((p) => p.id === selected)) target.set('id', selected);
    setCookie(c, name, reset ? '' : language + '|' + zone, { ...options, maxAge: reset ? 0 : 180 * 86400 });
    return c.redirect('/settings?' + target + '#display', 303);
  });
}

export function displayOptions(c: Context, user: Actor) {
  const tr = t(c);
  const language = c.get('displayLanguage') ?? 'auto';
  const selected = (b: boolean) => (b ? ' selected' : '');
  const option = (value: string, label: string) =>
    `<option value="${value}"${selected(value === language)}>${label}</option>`;
  const zone = c.get('displayZone') ?? 'Europe/Istanbul';
  const result = c.req.query('result');
  const feedback =
    result === 'saved' && getCookie(c, name)
      ? tr('Display preferences saved in this browser.', 'Görünüm tercihleri bu tarayıcıya kaydedildi.')
      : result === 'reset' && !getCookie(c, name)
        ? tr('Browser defaults restored.', 'Tarayıcıdaki tercihler sıfırlandı.')
        : '';
  const controls = `${hidden('id', c.req.query('id') ?? '')}<div class="grid"><label>${tr('Default portal language', 'Varsayılan panel dili')}
    <select name="language">${option('auto', tr('Browser language', 'Tarayıcı dili'))}${option('tr', 'Türkçe')}${option('en', 'English')}</select></label>
    ${
      user.operations
        ? `<label>${tr('Time zone for portfolio and billing', 'Portföy ve faturalama saat dilimi')}
    <select name="zone">${zones.map((z) => `<option${selected(z === zone)}>${z}</option>`).join('')}</select></label>`
        : ''
    }</div>
    <p>${tr(
      'Saved for 180 days for everyone using this browser. Links can override these defaults. Visitor languages stay the same.',
      'Bu tarayıcıyı kullanan herkes için 180 gün saklanır. Bağlantıdaki tercihler önceliklidir. Ziyaretçi dilleri değişmez.'
    )}</p>
    <div class="row">${button(tr('Save preferences', 'Tercihleri kaydet'), 'display')}
      ${button(tr('Reset', 'Sıfırla'), 'reset', true)}</div>`;
  return `<section id="display"><h2>${tr('Display preferences', 'Görünüm tercihleri')}</h2>
    ${feedback ? `<p role="status" tabindex="-1" autofocus>${feedback}</p>` : ''}
    <small>${tr('Current language', 'Şu anki dil')} · ${lang(c) === 'tr' ? 'Türkçe' : 'English'}</small>
    ${form(c, '/settings', controls, user)}</section>`;
}
