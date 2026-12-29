import type { Context, Hono } from 'hono';
import { setCookie } from 'hono/cookie';
import { account, body, button, check, field, form, hidden, lang, t, type Actor, type Store } from './core.ts';
import { dashboardPages } from './customer-access.ts';
import { displayCookie, isLanguage, preference, zones } from './display-defaults.ts';

// Cosmetic defaults for this host and browser. No identity, session or tenant data.
const options = { secure: true, httpOnly: true, sameSite: 'Strict', path: '/' } as const;
export function customerDisplay(app: Hono, store: Store) {
  app.post('/settings', async (c) => {
    account(c, store, 'management');
    const f = await body(c, 1024);
    const user = account(c, store, 'management', f);
    const allowed = ['csrf', 'action', 'id', 'language'];
    if (user.operations) allowed.push('zone');
    check([...f.keys()].every(key => allowed.includes(key) && f.getAll(key).length === 1), 400);
    store.limit('display', user.id, 15);
    const reset = field(f, 'action') === 'reset';
    check(reset || field(f, 'action') === 'display');
    const language = reset ? 'auto' : field(f, 'language');
    const zone = user.operations && !reset ? field(f, 'zone') : preference(c)?.zone ?? 'Europe/Istanbul';
    check(isLanguage(language) && zones.includes(zone));
    const selected = field(f, 'id');
    const target = new URLSearchParams({ result: reset ? 'reset' : 'saved' });
    if (selected) {
      check(dashboardPages(store, user).some((p) => p.id === selected), 404);
      target.set('id', selected);
    }
    setCookie(c, displayCookie, reset ? '' : language + '|' + zone, { ...options, maxAge: reset ? 0 : 180 * 86400 });
    return c.redirect('/settings?' + target + '#display', 303);
  });
}

function displayFeedback(c: Context) {
  const tr = t(c);
  const result = c.req.query('result');
  if (result === 'saved' && preference(c))
    return tr('Display preferences saved in this browser.', 'Görünüm tercihleri bu tarayıcıya kaydedildi.');
  if (result === 'reset' && !preference(c))
    return tr('Browser defaults restored.', 'Tarayıcıdaki tercihler sıfırlandı.');
  if (result === 'saved' || result === 'reset')
    return tr('Could not confirm the change. Check browser cookies.', 'Değişiklik doğrulanamadı. Tarayıcı çerezlerini kontrol edin.');
  return '';
}

export function displayOptions(c: Context, user: Actor) {
  const tr = t(c);
  const language = c.get('displayLanguage') ?? 'auto';
  const selected = (b: boolean) => (b ? ' selected' : '');
  const option = (value: string, label: string) =>
    `<option value="${value}"${selected(value === language)}>${label}</option>`;
  const zone = c.get('displayZone') ?? 'Europe/Istanbul';
  const feedback = displayFeedback(c);
  const zoneOptions = zones.map(z => '<option' + selected(z === zone) + '>' + z + '</option>').join('');
  const zoneField = user.operations ? `<label>${tr('Time zone for portfolio and billing', 'Portföy ve faturalama saat dilimi')}
    <select name="zone">${zoneOptions}</select></label>` : '';
  const controls = `${hidden('id', c.req.query('id') ?? '')}<div class="grid"><label>${tr('Default portal language', 'Varsayılan panel dili')}
    <select name="language">${option('auto', tr('Browser language', 'Tarayıcı dili'))}${option('tr', 'Türkçe')}${option('en', 'English')}</select></label>
    ${zoneField}</div>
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
