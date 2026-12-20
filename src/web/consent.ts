import type { Context, Hono } from 'hono';
import { publicOrigin, type AppConfig } from '../config.ts';
import { hostnameFromHostHeader } from '../domain/domains.ts';
import { AppError } from '../lib/errors.ts';
import type { Consent, Preferences } from '../services/consent.ts';
import type { Binding } from '../services/registry.ts';
import { syntheticAddress } from '../services/mail.ts';
import { documentHtml, escapeHtml, publicHeader } from './html.ts';
import { clientNetwork, readForm } from './http.ts';

type Lang = 'en' | 'tr';
const COPY = {
  en: {
    subscribe: 'Email updates', email: 'Synthetic email address',
    scope: 'Notification scope', all: 'Whole page', incidents: 'Incidents', maintenance: 'Maintenance',
    selected: 'Selected services',
    check: 'Check the synthetic address, service selection and update types, then try again.',
    chooseService: 'Choose at least one service for Selected services.', retry: 'The subscription form is temporarily unavailable. Return to the status page and try again.',
    narrow: 'Choose available services and update types within your verified preferences. To add coverage, verify a new request on the status page.',
    verify: 'Send verification link', submitted: 'Check for a verification link', received: 'If this address is eligible, the local mail sink will receive a verification link.',
    confirm: 'Confirm email updates', confirmHelp: 'Confirm to activate the preferences requested for this page.',
    activated: 'Subscription verified', unavailable: 'Link unavailable', preferences: 'Email preferences',
    save: 'Save preferences', stop: 'Unsubscribe', withdraw: 'Email updates stopped',
    delete: 'Request deletion', deletion: 'Deletion request received',
    withdrawHelp: 'Confirm to stop future email updates for this subscription.',
    verifyHelp: 'Choose services and update types. Your subscription starts after you confirm the email link.',
    unsubscribeHelp: 'You can unsubscribe from any notice.',
    addressHelp: 'Use a test address such as visitor@example.test.', types: 'Update types',
    audience: 'Services', more: 'Choose other services', statusPage: 'Status page', manageHelp: 'You can reduce the scope here. To follow more services or update types, verify a new request from the status page.',
    unavailableHelp: 'Open the most recent link you received or return to the status page to request a new verification link.',
    serviceUnavailable: 'The requested service cannot be followed. You can choose from the services available here.',
  },
  tr: {
    subscribe: 'E-posta güncellemeleri', email: 'Sentetik e-posta adresi',
    scope: 'Bildirim kapsamı', all: 'Sayfanın tamamı', incidents: 'Olaylar', maintenance: 'Bakım',
    selected: 'Seçili hizmetler',
    check: 'Sentetik adresi, hizmet seçimini ve güncelleme türlerini kontrol edip tekrar deneyin.',
    chooseService: 'Seçili hizmetler kapsamında en az bir hizmet seçin.', retry: 'Abonelik formu şu anda kullanılamıyor. Durum sayfasına dönüp tekrar deneyin.',
    narrow: 'Doğrulanmış tercihlerinizdeki hizmetleri ve güncelleme türlerini seçin. Kapsamı genişletmek için durum sayfasından yeni bir isteği doğrulayın.',
    verify: 'Doğrulama bağlantısı gönder', submitted: 'Doğrulama bağlantısını kontrol edin', received: 'Adres uygunsa doğrulama bağlantısı yerel posta kutusuna ulaşır.',
    confirm: 'E-posta güncellemelerini onayla', confirmHelp: 'Bu sayfa için seçtiğiniz tercihleri etkinleştirmek için onaylayın.',
    activated: 'Abonelik doğrulandı', unavailable: 'Bağlantı kullanılamıyor', preferences: 'E-posta tercihleri',
    save: 'Tercihleri kaydet', stop: 'Abonelikten çık', withdraw: 'E-posta güncellemeleri durduruldu',
    delete: 'Silme talebi gönder', deletion: 'Silme talebi alındı',
    withdrawHelp: 'Bu aboneliğe ait yeni e-postaları durdurmak için onaylayın.',
    verifyHelp: 'Hizmetleri ve güncelleme türlerini seçin. Abonelik, e-posta bağlantısını onaylayınca başlar.',
    unsubscribeHelp: 'Her bildirimden abonelikten çıkabilirsiniz.',
    addressHelp: 'Örneğin ziyaretci@example.test gibi bir deneme adresi kullanın.', types: 'Güncelleme türleri',
    audience: 'Hizmetler', more: 'Diğer hizmetleri seç', statusPage: 'Durum sayfası', manageHelp: 'Kapsamı burada daraltabilirsiniz. Daha fazla hizmet veya güncelleme türü için durum sayfasından yeni bir isteği doğrulayın.',
    unavailableHelp: 'Size ulaşan en yeni bağlantıyı açın veya durum sayfasından yeni bir doğrulama bağlantısı isteyin.',
    serviceUnavailable: 'İstenen hizmet takip edilemiyor. Buradaki hizmetlerden seçim yapabilirsiniz.',
  },
} as const;

function locale(value?: string | null): Lang { return value === 'tr' ? 'tr' : 'en'; }
function hidden(name: string, value: string) { return `<input type="hidden" name="${name}" value="${escapeHtml(value)}">`; }

function page(title: string, mark: string, lang: Lang, content: string) {
  return documentHtml({ title, lang, header: `<strong class="brand">${escapeHtml(mark)}</strong>`,
    main: `<section class="card auth-card"><h1>${escapeHtml(title)}</h1>${content}</section>` });
}

function unavailablePage(lang: Lang, statusPage?: string) {
  const action = statusPage ? `<p><a class="button" href="${escapeHtml(statusPage)}">${COPY[lang].statusPage}</a></p>` : '';
  return page(COPY[lang].unavailable, 'UptimeFinch', lang, `<p>${COPY[lang].unavailableHelp}</p>${action}`);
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

function sameOrigin(c: Context, config: AppConfig, hostname = config.serviceHost) {
  if (c.req.header('origin') !== publicOrigin(config, hostname)) {
    throw new AppError(403, 'scope', 'same-origin submission required');
  }
}

function formFields(lang: Lang, choices: { key: string; label: string }[], selected?: Preferences, specific = !!selected?.keys.length, narrow = false) {
  const copy = COPY[lang];
  const wholeAllowed = !narrow || selected?.pageWide === true;
  const picked = new Set(selected?.keys);
  const included = choices.filter((item) => picked.has(item.key));
  const remaining = choices.filter((item) => !picked.has(item.key));
  const choiceList = (items: typeof choices, checked = false) => `<div class="choice-grid">${items.map((item) =>
    `<label><input type="checkbox" name="keys" value="${escapeHtml(item.key)}"${checked ? ' checked' : ''}> ${escapeHtml(item.label)}</label>`).join('')}</div>`;
  const checklist = included.length ? choiceList(included, true) +
    (remaining.length ? `<details><summary>${copy.more}</summary>${choiceList(remaining)}</details>` : '') : choiceList(remaining);
  return `<fieldset class="scope"><legend>${copy.scope}</legend>
    ${wholeAllowed ? `<label><input type="radio" name="scope" value="whole" required${selected?.pageWide ? ' checked' : ''}> ${copy.all}</label>` : ''}
    <label><input type="radio" name="scope" value="selected" required${!wholeAllowed || (!selected?.pageWide && specific) ? ' checked' : ''}> ${copy.selected}</label>
    <div class="service-choices">${checklist}</div></fieldset>
    <fieldset><legend>${copy.types}</legend>
    ${!narrow || selected?.incidents ? `<label><input type="checkbox" name="incidents" value="yes"${selected?.incidents ? ' checked' : ''}> ${copy.incidents}</label>` : ''}
    ${!narrow || selected?.maintenance ? `<label><input type="checkbox" name="maintenance" value="yes"${selected?.maintenance ? ' checked' : ''}> ${copy.maintenance}</label>` : ''}</fieldset>
    <label for="language">${lang === 'tr' ? 'E-posta dili' : 'Email language'}</label><select name="lang" id="language">
    <option value="en"${lang === 'en' ? ' selected' : ''}>English</option><option value="tr"${lang === 'tr' ? ' selected' : ''}>Türkçe</option></select>`;
}

export function subscriptionHtml(mark: string, lang: Lang, choices: { key: string; label: string }[], input: {
  selected?: string; selection?: URLSearchParams; unavailableSelection?: boolean; fallback: string; brand?: string;
  correction?: { options: Preferences; message: string; specific: boolean; address: string };
}) {
  const copy = COPY[lang];
  const { correction } = input;
  const keys = new Set(input.selection?.get('services')?.split(','));
  const previous = input.selection?.get('scope');
  const restored = previous === 'selected' || previous === 'whole' ? {
    pageWide: previous === 'whole', keys: previous === 'whole' ? [] : choices.filter((item) => keys.has(item.key)).map((item) => item.key),
    incidents: input.selection?.get('incidents') === 'yes', maintenance: input.selection?.get('maintenance') === 'yes', lang,
  } : undefined;
  const selected = correction?.options ?? restored ??
    (input.selected ? { pageWide: false, keys: [input.selected], incidents: false, maintenance: false, lang } : undefined);
  const query: Record<string, string> = {};
  if (selected && (correction || restored)) {
    if (selected.pageWide || correction?.specific || restored) query.scope = selected.pageWide ? 'whole' : 'selected';
    const valid = choices.filter(({ key }) => selected.keys.includes(key));
    if (valid.length) query.services = valid.map(({ key }) => key).join(',');
    if (selected.incidents) query.incidents = 'yes';
    if (selected.maintenance) query.maintenance = 'yes';
  } else if (input.selected) query.component = input.selected;
  return documentHtml({ title: copy.subscribe, lang, header: publicHeader(lang, 'subscribe', {
    enrollment: true, fallback: input.fallback, brand: input.brand, path: '/subscribe', query,
  }), main: `<div class="page-heading"><h1>${copy.subscribe}</h1><p>${escapeHtml(mark)}</p></div><section class="card form-card" aria-label="${copy.subscribe}">
    <p>${copy.verifyHelp}</p>${correction ? `<p class="alert" id="enrollment-error" tabindex="-1" autofocus>${escapeHtml(correction.message)}</p>` : ''}
    ${input.unavailableSelection ? `<p class="measurement-note" role="status">${copy.serviceUnavailable}</p>` : ''}
    <form method="post" action="/subscribe">
    <div class="field"><label for="destination">${copy.email}</label><input type="email" id="destination" name="email" maxlength="254" autocomplete="email"
      value="${escapeHtml(correction?.address ?? '')}" aria-describedby="address-help${correction && !correction.address ? ' enrollment-error' : ''}"${correction && !correction.address ? ' aria-invalid="true"' : ''} required><small id="address-help">${copy.addressHelp}</small></div>
    ${formFields(lang, choices, selected, correction?.specific ?? (selected && !selected.pageWide))}<p><button>${copy.verify}</button></p>
    <p><small>${copy.unsubscribeHelp}</small></p></form></section>` });
}

export async function submitEnrollment(c: Context, binding: Binding, consent: Consent,
  view: (lang: Lang) => { title: string; brand?: string; choices: { key: string; label: string }[] } | undefined) {
  sameOrigin(c, consent.stores.config, binding.hostname);
  const form = await readForm(c, 8192);
  const lang = locale(form.get('lang'));
  const copy = COPY[lang];
  const selected = readOptions(form);
  const address = form.get('email') ?? '';
  const specific = form.getAll('scope').length === 1 && form.get('scope') === 'selected' || selected.keys.length > 0;
  const endpoint = clientNetwork(c, consent.stores.config);
  try {
    const result = consent.enroll(binding, address, selected, endpoint);
    const received = result.holdNew ? (lang === 'tr'
      ? 'Yeni abonelikler geçici olarak durduruldu. Zaten aboneyseniz doğrulama e-postası için gelen kutunuzu kontrol edin.'
      : 'New subscriptions are temporarily on hold. If you already subscribe, check your inbox for a verification link.') : copy.received;
    return c.html(page(copy.submitted, view(lang)?.brand ?? 'UptimeFinch', lang, `<p>${received}</p><p><a href="/?lang=${lang}">${copy.statusPage}</a></p>`), 202);
  } catch (error) {
    if (error instanceof AppError && (error.status === 409 || error.status === 503)) {
      const message = lang === 'tr' ? 'Yeni abonelikler geçici olarak durduruldu.' : 'New subscriptions are temporarily on hold.';
      return c.html(page(copy.subscribe, 'UptimeFinch', lang, `<p role="status">${message}</p><p><a href="/?lang=${lang}">${copy.statusPage}</a></p>`), 503);
    }
    if (!(error instanceof AppError) || (error.status !== 422 && error.status !== 429)) throw error;
    const message = error.status === 429
      ? (lang === 'tr' ? 'Daha sonra tekrar deneyin.' : 'Try again later.')
      : specific && selected.keys.length === 0 ? copy.chooseService : copy.check;
    if (error.retryAfterSeconds !== undefined) c.header('Retry-After', String(error.retryAfterSeconds));
    const current = view(lang);
    if (!current) {
      return c.html(page(copy.subscribe, 'UptimeFinch', lang, `<p class="alert" tabindex="-1" autofocus>${copy.retry}</p><p><a href="/?lang=${lang}">${copy.statusPage}</a></p>`),
        error.status === 429 ? 429 : 503);
    }
    let retainedAddress = '';
    try { retainedAddress = syntheticAddress(address); } catch { /* Retain eligible synthetic addresses only. */ }
    return c.html(subscriptionHtml(current.title, lang, current.choices, {
      fallback: binding.fallbackUrl, brand: current.brand, correction: { options: selected, message, specific, address: retainedAddress },
    }), error.status);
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
    if (!preview) return c.html(unavailablePage(lang, consent.returnUrl(proof, lang)), 404);
    const chosen = preview.options.pageWide ? copy.all : preview.choices
      .filter((item) => preview.options.keys.includes(item.key)).map((item) => item.label).join(', ');
    return c.html(page(copy.confirm, preview.title, lang, `<p>${copy.confirmHelp}</p>
      <dl class="staff-status"><div><dt>${copy.audience}</dt><dd>${escapeHtml(chosen)}</dd></div>
      <div><dt>${copy.types}</dt><dd>${[preview.options.incidents ? copy.incidents : '', preview.options.maintenance ? copy.maintenance : ''].filter(Boolean).join(', ')}</dd></div></dl>
      <form method="post">${hidden('proof', proof)}${hidden('lang', lang)}<button>${copy.confirm}</button></form>`));
  });
  app.post('/consent/confirm', async (c) => {
    if (!hosted(c)) return c.notFound();
    sameOrigin(c, config);
    const form = await readForm(c, 4096);
    let verified: ReturnType<Consent['confirm']>;
    try { verified = consent.confirm(form.get('proof') ?? ''); }
    catch (error) {
      if (!(error instanceof AppError) || (error.status !== 409 && error.status !== 503)) throw error;
      const lang = locale(form.get('lang'));
      const message = lang === 'tr' ? 'Yeni abonelikler geçici olarak durduruldu.' : 'New subscriptions are temporarily on hold.';
      return c.html(page(COPY[lang].confirm, 'UptimeFinch', lang, `<p role="status">${message}</p>`), 503);
    }
    const lang = verified?.lang ?? locale(form.get('lang'));
    if (!verified) return c.html(unavailablePage(lang, consent.returnUrl(form.get('proof') ?? '', lang)), 404);
    const url = `/consent/preferences?proof=${encodeURIComponent(verified.management)}`;
    return c.html(page(COPY[lang].activated, 'UptimeFinch', lang, `<p><a href="${url}">${COPY[lang].preferences}</a></p>`));
  });
  function preferences(c: Context, proof: string, lang: Lang, error?: string) {
    const status = consent.status(proof);
    lang = error ? lang : status?.lang ?? lang;
    const copy = COPY[lang];
    if (!status) return c.html(unavailablePage(lang, consent.returnUrl(proof, lang)), 404);
    const statusPage = consent.managementPageUrl(proof, lang);
    const statusLink = statusPage ? `<p><a href="${escapeHtml(statusPage)}">${copy.statusPage}</a></p>` : '';
    const withdrawal = consent.withdrawalProof(proof) ?? '';
    return c.html(page(copy.preferences, 'UptimeFinch', lang, `${error ? `<p class="alert" tabindex="-1" autofocus>${escapeHtml(error)}</p>` : `<p>${copy.manageHelp}</p>`}${statusLink}<form method="post">
      ${hidden('proof', proof)}${formFields(lang, consent.managementChoices(proof, lang), status, undefined, true)}
      <p><button>${copy.save}</button></p></form><hr><div class="actions"><a href="/consent/unsubscribe?proof=${encodeURIComponent(withdrawal)}&amp;lang=${lang}">${copy.stop}</a>
      <form method="post" action="/consent/delete">${hidden('proof', withdrawal)}${hidden('lang', lang)}<button class="secondary">${copy.delete}</button></form></div>`), error ? 422 : 200);
  }
  app.get('/consent/preferences', (c) => {
    if (!hosted(c)) return c.notFound();
    return preferences(c, c.req.query('proof') ?? '', locale(c.req.query('lang')));
  });
  app.post('/consent/preferences', async (c) => {
    if (!hosted(c)) return c.notFound();
    sameOrigin(c, config);
    const form = await readForm(c, 4096);
    const lang = locale(form.get('lang'));
    const proof = form.get('proof') ?? '';
    let next: string | undefined;
    try { next = consent.narrow(proof, readOptions(form)); }
    catch (error) {
      if (!(error instanceof AppError) || error.status !== 422) throw error;
      return preferences(c, proof, lang, COPY[lang].narrow);
    }
    if (!next) return c.html(unavailablePage(lang, consent.returnUrl(proof, lang)), 404);
    return c.redirect(`/consent/preferences?proof=${encodeURIComponent(next)}&lang=${lang}`, 303);
  });
  app.get('/consent/unsubscribe', (c) => {
    if (!hosted(c)) return c.notFound();
    const lang = locale(c.req.query('lang'));
    const copy = COPY[lang];
    return c.html(page(copy.stop, 'UptimeFinch', lang, `<p>${copy.withdrawHelp}</p><form method="post">
      ${hidden('proof', c.req.query('proof') ?? '')}${hidden('lang', lang)}<button>${copy.stop}</button></form>`));
  });
  app.post('/consent/unsubscribe', async (c) => {
    if (!hosted(c)) return c.notFound();
    const form = await readForm(c, 4096);
    if (form.get('List-Unsubscribe') === 'One-Click') {
      return c.body(null, consent.withdraw(c.req.query('proof') ?? '') ? 204 : 404);
    }
    sameOrigin(c, config);
    const lang = locale(form.get('lang'));
    if (!consent.withdraw(form.get('proof') ?? '')) return c.html(unavailablePage(lang, consent.returnUrl(form.get('proof') ?? '', lang)), 404);
    return c.html(page(COPY[lang].withdraw, 'UptimeFinch', lang, ''));
  });
  app.post('/consent/delete', async (c) => {
    if (!hosted(c)) return c.notFound();
    sameOrigin(c, config);
    const form = await readForm(c, 4096);
    const lang = locale(form.get('lang'));
    if (!consent.requestDeletion(form.get('proof') ?? '')) return c.html(unavailablePage(lang, consent.returnUrl(form.get('proof') ?? '', lang)), 404);
    return c.html(page(COPY[lang].deletion, 'UptimeFinch', lang, ''));
  });
}
