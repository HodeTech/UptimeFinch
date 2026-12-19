import type { Context, Hono } from 'hono';
import type { AppConfig } from '../config.ts';
import { hostnameFromHostHeader } from '../domain/domains.ts';
import { AppError } from '../lib/errors.ts';
import type { Consent, Preferences } from '../services/consent.ts';
import type { Binding } from '../services/registry.ts';
import { documentHtml, escapeHtml } from './html.ts';
import { readForm } from './http.ts';

type Lang = 'en' | 'tr';
const COPY = {
  en: {
    subscribe: 'Email updates', email: 'Synthetic email address', explain: 'Receive verified updates about the services you choose.',
    scope: 'Choose the whole page or individual services', all: 'Whole page', incidents: 'Incidents', maintenance: 'Maintenance',
    selected: 'Selected services', scopeHelp: 'Service selections apply when you choose Selected services.',
    check: 'Check the synthetic address, service selection and update types, then try again.',
    chooseService: 'Choose at least one service for Selected services.', retry: 'The subscription form is temporarily unavailable. Return to the status page and try again.',
    narrow: 'Choose available services and update types within your verified preferences. To add coverage, verify a new request on the status page.',
    verify: 'Send verification link', submitted: 'Check for a verification link', received: 'If this address is eligible, the local mail sink will receive a verification link.',
    confirm: 'Confirm email updates', confirmHelp: 'Confirm to activate the preferences requested for this page.',
    activated: 'Subscription verified', unavailable: 'Link unavailable', preferences: 'Email preferences',
    save: 'Save preferences', stop: 'Unsubscribe', withdraw: 'Email updates stopped',
    delete: 'Request deletion', deletion: 'Deletion request received',
    withdrawHelp: 'Confirm to stop future email updates for this subscription.',
  },
  tr: {
    subscribe: 'E-posta güncellemeleri', email: 'Sentetik e-posta adresi', explain: 'Seçtiğiniz hizmetlerle ilgili doğrulanmış güncellemeleri alın.',
    scope: 'Sayfanın tamamını veya ayrı hizmetleri seçin', all: 'Sayfanın tamamı', incidents: 'Olaylar', maintenance: 'Bakım',
    selected: 'Seçili hizmetler', scopeHelp: 'Hizmet seçimleri, Seçili hizmetler seçeneğini işaretlediğinizde uygulanır.',
    check: 'Sentetik adresi, hizmet seçimini ve güncelleme türlerini kontrol edip tekrar deneyin.',
    chooseService: 'Seçili hizmetler kapsamında en az bir hizmet seçin.', retry: 'Abonelik formu şu anda kullanılamıyor. Durum sayfasına dönüp tekrar deneyin.',
    narrow: 'Doğrulanmış tercihlerinizdeki hizmetleri ve güncelleme türlerini seçin. Kapsamı genişletmek için durum sayfasından yeni bir isteği doğrulayın.',
    verify: 'Doğrulama bağlantısı gönder', submitted: 'Doğrulama bağlantısını kontrol edin', received: 'Adres uygunsa doğrulama bağlantısı yerel posta kutusuna ulaşır.',
    confirm: 'E-posta güncellemelerini onayla', confirmHelp: 'Bu sayfa için seçtiğiniz tercihleri etkinleştirmek için onaylayın.',
    activated: 'Abonelik doğrulandı', unavailable: 'Bağlantı kullanılamıyor', preferences: 'E-posta tercihleri',
    save: 'Tercihleri kaydet', stop: 'Abonelikten çık', withdraw: 'E-posta güncellemeleri durduruldu',
    delete: 'Silme talebi gönder', deletion: 'Silme talebi alındı',
    withdrawHelp: 'Bu aboneliğe ait yeni e-postaları durdurmak için onaylayın.',
  },
} as const;

function locale(value?: string | null): Lang { return value === 'tr' ? 'tr' : 'en'; }
function hidden(name: string, value: string) { return `<input type="hidden" name="${name}" value="${escapeHtml(value)}">`; }

function page(title: string, mark: string, lang: Lang, content: string) {
  return documentHtml({ title, lang, header: `<strong>${escapeHtml(mark)}</strong>`, main: `<h1>${escapeHtml(title)}</h1>${content}` });
}

function readOptions(form: URLSearchParams): Preferences {
  const scope = form.getAll('scope');
  const keys = form.getAll('keys');
  const legacy = scope.length === 0;
  const pageWide = legacy ? form.get('whole') === 'yes' && keys.length === 0 : scope.length === 1 && scope[0] === 'whole';
  const specific = legacy ? form.get('whole') !== 'yes' : scope.length === 1 && scope[0] === 'selected';
  return { pageWide, keys: specific ? keys : [], incidents: form.get('incidents') === 'yes',
    maintenance: form.get('maintenance') === 'yes', lang: locale(form.get('lang')) };
}

function addressOrigin(c: Context): string {
  const url = new URL(c.req.url);
  const actualHost = c.req.header('host') ?? url.host;
  return `${url.protocol}//${actualHost}`;
}

function sameOrigin(c: Context) {
  if (c.req.header('origin') !== addressOrigin(c)) throw new AppError(403, 'scope', 'same-origin submission required');
}

function formFields(lang: Lang, choices: { key: string; label: string }[], selected?: Preferences, specific = !!selected?.keys.length) {
  const copy = COPY[lang];
  return `<fieldset><legend>${copy.scope}</legend>
    <p id="coverage-help">${copy.scopeHelp}</p>
    <label><input type="radio" name="scope" value="whole" aria-describedby="coverage-help" required${selected?.pageWide ? ' checked' : ''}> ${copy.all}</label>
    <label><input type="radio" name="scope" value="selected" aria-describedby="coverage-help"${!selected?.pageWide && specific ? ' checked' : ''}> ${copy.selected}</label>
    ${choices.map((item) => `<label><input type="checkbox" name="keys" value="${escapeHtml(item.key)}"${selected?.keys.includes(item.key) ? ' checked' : ''}> ${escapeHtml(item.label)}</label>`).join('')}</fieldset>
    <fieldset><legend>${copy.subscribe}</legend>
    <label><input type="checkbox" name="incidents" value="yes"${selected?.incidents ? ' checked' : ''}> ${copy.incidents}</label>
    <label><input type="checkbox" name="maintenance" value="yes"${selected?.maintenance ? ' checked' : ''}> ${copy.maintenance}</label></fieldset>
    <label for="language">${lang === 'tr' ? 'Dil' : 'Language'}</label><select name="lang" id="language">
    <option value="en"${lang === 'en' ? ' selected' : ''}>English</option><option value="tr"${lang === 'tr' ? ' selected' : ''}>Türkçe</option></select>`;
}

export function subscriptionHtml(mark: string, lang: Lang, choices: { key: string; label: string }[], correction?: {
  selected: Preferences; message: string; specific: boolean;
}) {
  const copy = COPY[lang];
  return page(copy.subscribe, mark, lang, `<p>${copy.explain}</p>${correction ? `<p role="alert">${escapeHtml(correction.message)}</p>` : ''}<form method="post" action="/subscribe">
    <div class="field"><label for="destination">${copy.email}</label><input type="email" id="destination" name="email" maxlength="254" autocomplete="email" required></div>
    ${formFields(lang, choices, correction?.selected, correction?.specific)}<p><button>${copy.verify}</button></p></form><p><a href="/?lang=${lang}">${escapeHtml(mark)}</a></p>`);
}

export async function submitEnrollment(c: Context, binding: Binding, consent: Consent, view: (lang: Lang) => { title: string; choices: { key: string; label: string }[] } | undefined) {
  sameOrigin(c);
  const form = await readForm(c, 8192);
  const lang = locale(form.get('lang'));
  const copy = COPY[lang];
  const selected = readOptions(form);
  const specific = form.getAll('scope').length === 1 && form.get('scope') === 'selected' || selected.keys.length > 0;
  const endpoint = c.env?.incoming?.socket?.remoteAddress as string | undefined;
  try {
    consent.enroll(binding, form.get('email') ?? '', selected, endpoint ?? 'synthetic-loopback');
    return c.html(page(copy.submitted, copy.subscribe, lang, `<p>${copy.received}</p>`), 202);
  } catch (error) {
    if (!(error instanceof AppError) || (error.status !== 422 && error.status !== 429)) throw error;
    const message = error.status === 429
      ? (lang === 'tr' ? 'Daha sonra tekrar deneyin.' : 'Try again later.')
      : specific && selected.keys.length === 0 ? copy.chooseService : copy.check;
    if (error.retryAfterSeconds !== undefined) c.header('Retry-After', String(error.retryAfterSeconds));
    const current = view(lang);
    if (!current) {
      return c.html(page(copy.subscribe, copy.subscribe, lang, `<p role="alert">${copy.retry}</p><p><a href="/?lang=${lang}">${lang === 'tr' ? 'Durum sayfası' : 'Status page'}</a></p>`),
        error.status === 429 ? 429 : 503);
    }
    return c.html(subscriptionHtml(current.title, lang, current.choices, { selected, message, specific }), error.status);
  }
}

export function addConsentRoutes(app: Hono, config: AppConfig, consent: Consent): void {
  function hosted(c: Context) {
    return hostnameFromHostHeader(c.req.header('host') ?? new URL(c.req.url).host) === config.serviceHost;
  }
  app.get('/consent/confirm', (c) => {
    if (!hosted(c)) return c.notFound();
    const proof = c.req.query('proof') ?? '';
    const preview = consent.preview(proof);
    const lang = preview?.options.lang ?? locale(c.req.query('lang'));
    const copy = COPY[lang];
    if (!preview) return c.html(page(copy.unavailable, 'StatusTide', lang, ''), 404);
    const chosen = preview.options.pageWide ? copy.all : preview.choices
      .filter((item) => preview.options.keys.includes(item.key)).map((item) => item.label).join(', ');
    return c.html(page(copy.confirm, preview.title, lang, `<p>${copy.confirmHelp}</p>
      <p>${escapeHtml(chosen)} · ${[preview.options.incidents ? copy.incidents : '', preview.options.maintenance ? copy.maintenance : ''].filter(Boolean).join(', ')}</p>
      <form method="post">${hidden('proof', proof)}${hidden('lang', lang)}<button>${copy.confirm}</button></form>`));
  });
  app.post('/consent/confirm', async (c) => {
    if (!hosted(c)) return c.notFound();
    sameOrigin(c);
    const form = await readForm(c, 4096);
    const verified = consent.confirm(form.get('proof') ?? '');
    const lang = verified?.lang ?? locale(form.get('lang'));
    if (!verified) return c.html(page(COPY[lang].unavailable, 'StatusTide', lang, ''), 404);
    const url = `/consent/preferences?proof=${encodeURIComponent(verified.management)}`;
    return c.html(page(COPY[lang].activated, 'StatusTide', lang, `<p><a href="${url}">${COPY[lang].preferences}</a></p>`));
  });
  function preferences(c: Context, proof: string, lang: Lang, error?: string) {
    const status = consent.status(proof);
    lang = error ? lang : status?.lang ?? lang;
    const copy = COPY[lang];
    if (!status) return c.html(page(copy.unavailable, 'StatusTide', lang, ''), 404);
    const statusPage = error ? consent.managementPageUrl(proof, lang) : undefined;
    const statusLink = statusPage ? `<p><a href="${escapeHtml(statusPage)}">${lang === 'tr' ? 'Durum sayfası' : 'Status page'}</a></p>` : '';
    return c.html(page(copy.preferences, 'StatusTide', lang, `${error ? `<p role="alert">${escapeHtml(error)}</p>${statusLink}` : ''}<form method="post">
      ${hidden('proof', proof)}${formFields(lang, consent.managementChoices(proof, lang), status)}
      <p><button>${copy.save}</button></p></form><p><a href="/consent/unsubscribe?proof=${encodeURIComponent(consent.withdrawalProof(proof) ?? '')}&amp;lang=${lang}">${copy.stop}</a></p>
      <form method="post" action="/consent/delete">${hidden('proof', consent.withdrawalProof(proof) ?? '')}${hidden('lang', lang)}<button>${copy.delete}</button></form>`), error ? 422 : 200);
  }
  app.get('/consent/preferences', (c) => {
    if (!hosted(c)) return c.notFound();
    return preferences(c, c.req.query('proof') ?? '', locale(c.req.query('lang')));
  });
  app.post('/consent/preferences', async (c) => {
    if (!hosted(c)) return c.notFound();
    sameOrigin(c);
    const form = await readForm(c, 4096);
    const lang = locale(form.get('lang'));
    const proof = form.get('proof') ?? '';
    let next: string | undefined;
    try { next = consent.narrow(proof, readOptions(form)); }
    catch (error) {
      if (!(error instanceof AppError) || error.status !== 422) throw error;
      return preferences(c, proof, lang, COPY[lang].narrow);
    }
    if (!next) return c.html(page(COPY[lang].unavailable, 'StatusTide', lang, ''), 404);
    return c.redirect(`/consent/preferences?proof=${encodeURIComponent(next)}&lang=${lang}`, 303);
  });
  app.get('/consent/unsubscribe', (c) => {
    if (!hosted(c)) return c.notFound();
    const lang = locale(c.req.query('lang'));
    const copy = COPY[lang];
    return c.html(page(copy.stop, 'StatusTide', lang, `<p>${copy.withdrawHelp}</p><form method="post">
      ${hidden('proof', c.req.query('proof') ?? '')}${hidden('lang', lang)}<button>${copy.stop}</button></form>`));
  });
  app.post('/consent/unsubscribe', async (c) => {
    if (!hosted(c)) return c.notFound();
    const form = await readForm(c, 4096);
    if (form.get('List-Unsubscribe') === 'One-Click') {
      consent.withdraw(c.req.query('proof') ?? '');
      return c.body(null, 204);
    }
    sameOrigin(c);
    const lang = locale(form.get('lang'));
    consent.withdraw(form.get('proof') ?? '');
    return c.html(page(COPY[lang].withdraw, 'StatusTide', lang, ''));
  });
  app.post('/consent/delete', async (c) => {
    if (!hosted(c)) return c.notFound();
    sameOrigin(c);
    const form = await readForm(c, 4096);
    const lang = locale(form.get('lang'));
    consent.requestDeletion(form.get('proof') ?? '');
    return c.html(page(COPY[lang].deletion, 'StatusTide', lang, ''));
  });
}
