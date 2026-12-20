import type { Context } from 'hono';
import { escapeHtml as esc } from '../web/html.ts';
import { field, hidden } from '../web/staff-session.ts';
import { AppError } from '../lib/errors.ts';
import type { ContentfulStatusCode } from 'hono/utils/http-status';

const styles = `*{box-sizing:border-box}body{margin:0;background:#f7f8f3;color:#152f2c;font:1rem/1.55 system-ui,sans-serif;overflow-wrap:anywhere}
header,nav,.row,footer{display:flex;flex-wrap:wrap;align-items:center;gap:1rem}header{justify-content:space-between;padding:1.1rem 5vw;border-bottom:1px solid #d9e3dc}
header b{letter-spacing:-.04em;font-size:1.25rem}header b:before{content:'◒';margin-right:.5rem;color:#118060}
main{margin:clamp(1rem,5vw,4rem) auto;padding:0 1rem;max-width:67rem}.narrow{max-width:35rem}
h1{font:500 clamp(2rem,5vw,3.4rem)/1.12 Georgia,serif;letter-spacing:-.035em;margin:.8rem 0 1.4rem}h2{font-size:1.22rem;margin-top:0}h3{font-size:1rem}
a,summary{color:#006047;text-underline-offset:.22em}summary{cursor:pointer}small,footer,.soft{color:#4c645f}small{font-size:.9rem}
nav{margin:1.2rem 0}nav a[aria-current],.tag{background:#dff1df;color:#185139;border-radius:.55rem;padding:.32rem .65rem;font-weight:600}
section,fieldset{border:1px solid #d9e3dc;border-radius:1.2rem;background:white;padding:clamp(1rem,3vw,1.85rem);margin:1rem 0;min-width:0}
fieldset{border-radius:.7rem}article{border-top:1px solid #e1eae4;padding:1rem 0}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,18rem),1fr));gap:1rem}
.grid>*{min-width:0}input,button,textarea,select,.button{font:inherit;border-radius:.6rem;padding:.65rem .8rem;max-width:100%;border:1px solid #849b94;background:#fff;color:inherit}
input:not([type=checkbox]),select,textarea{width:100%;display:block;margin-top:.35rem}input[type=checkbox]{width:1.2rem;height:1.2rem;vertical-align:middle}
label{display:block;margin:.85rem 0;font-weight:550}label>*{font-weight:400}button,.button{display:inline-block;background:#005644;color:#fff;border:none;font-weight:600;cursor:pointer;text-decoration:none}
button:hover,.button:hover{background:#043b34}.secondary{background:#e4ede7;color:#12392e}.secondary:hover{background:#cfdfd4}
:focus-visible{outline:3px solid #785916;outline-offset:4px}.notice{padding:1rem;border-left:.24rem solid #936216;background:#fff5d9}
svg{width:15rem;max-width:100%;height:auto}pre,code{white-space:pre-wrap;word-break:break-all}details{margin:1rem 0}footer{margin:2rem 0;font-size:.9rem}
.skip{position:absolute;left:-500px}.skip:focus{position:static}time{font-variant-numeric:tabular-nums}.phone{max-width:23rem}
@media(max-width:35rem){.row{gap:.6rem}header{gap:.5rem}button,.button{min-height:44px}nav{gap:.75rem}section{padding:.95rem}}`;
export const input = (name: string, title: string, value = '', attrs = 'required') =>
  `<label>${esc(title)}<input name="${name}" value="${esc(value)}" ${attrs}></label>`;
export const submit = (text: string, action = '', secondary = false) =>
  `<button ${action ? `name="action" value="${action}"` : ''} class="${secondary ? 'secondary' : ''}">${esc(text)}</button>`;
export const select = (name: string, title: string, items: Record<string, string>, current = '') =>
  `<label>${esc(title)}<select name="${name}">${Object.entries(items)
    .map(([key, value]) => `<option value="${esc(key)}" ${key === current ? 'selected' : ''}>${esc(value)}</option>`)
    .join('')}</select></label>`;
const formatTime = (lang: string, at: number, zone = 'UTC') =>
  `<time datetime="${new Date(at).toISOString()}">${new Intl.DateTimeFormat(lang === 'tr' ? 'tr-TR' : 'en-GB', { timeZone: zone, dateStyle: 'medium', timeStyle: 'short' }).format(at)} · ${esc(zone)}</time>`;
export const get = (form: URLSearchParams) => (key: string) => field(form, key);

export function pagination(c: Context) {
  const n = Number(c.req.query('page') ?? 1);
  if (!Number.isSafeInteger(n) || n < 1 || n > 100000) throw new RangeError('page');
  return (n - 1) * 25;
}
export function nextPage(ui: View, path: string, offset: number) {
  return ui.link(path + '&page=' + (offset / 25 + 2), ui.t('Next page', 'Sonraki sayfa'));
}
export function view(c: Context, csrf = '', staff = false) {
  const lang: 'en' | 'tr' = c.req.query('lang') === 'tr' ? 'tr' : 'en';
  const t = (en: string, tr: string) => (lang === 'tr' ? tr : en);
  const url = (path: string) => path + (path.includes('?') ? '&' : '?') + 'lang=' + lang;
  const link = (path: string, title: string, primary = false) =>
    `<a href="${esc(url(path))}" class="${primary ? 'button' : ''}">${esc(title)}</a>`;
  const form = (path: string, body: string, file = false) =>
    `<form method="post" action="${esc(url(path))}" ${file ? 'enctype="multipart/form-data"' : ''}>${hidden('csrf', csrf)}${body}</form>`;
  const page = (title: string, content: string, narrow = false, switchLanguage = true) => {
    const alternate = new URLSearchParams({ lang: t('tr', 'en') });
    for (const k of ['plan', 'id', 'step', 'tab', 'page', 'draft', 'issue']) {
      const v = c.req.query(k);
      if (v && /^[a-z0-9-]+$/u.test(v)) alternate.set(k, v);
    }
    return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
      <title>${esc(title)} · UptimeFinch</title><style>${styles}</style></head><body>
      <a class="skip" href="#main">${t('Skip to content', 'İçeriğe geç')}</a><header><b>UptimeFinch ${staff ? t('· Administration', '· Yönetim ekibi') : ''}</b>
      <div class="row"><small>${t('Private test', 'Özel test')}</small>${switchLanguage ? `<a lang="${t('tr', 'en')}" href="${c.req.method === 'POST' ? (staff ? '/staff' : '/resume') : ''}?${esc(alternate.toString())}">${t('Türkçe', 'English')}</a>` : ''}
      ${csrf ? form(staff ? '/staff/logout' : '/logout', submit(t('Sign out', 'Çıkış yap'), '', true)) : ''}</div></header>
      <main id="main" class="${narrow ? 'narrow' : ''}"><h1>${esc(title)}</h1>${content}<footer>${t('Use test data only. No real messages or charges.', 'Yalnızca test verisi kullanın. Gerçek gönderim veya tahsilat yapılmaz.')}</footer></main></body></html>`;
  };
  return { t, lang, url, link, page, form, time: (at: number, zone?: string) => formatTime(lang, at, zone) };
}
export type View = ReturnType<typeof view>;
export function failure(error: Error, c: Context, staff = false) {
  const { page, t, link } = view(c, '', staff);
  const status = error instanceof AppError ? error.status : error instanceof RangeError ? 422 : 503;
  const data =
    error instanceof AppError &&
    error.detail &&
    typeof error.detail.id === 'string' &&
    /^f-[a-f0-9]{32}$/u.test(error.detail.id)
      ? error.detail
      : null;
  const retry = staff ? '/staff' : data ? '/apply?id=' + data.id : '/resume';
  const detail =
    status === 429
      ? t('Please wait before trying again.', 'Tekrar denemeden önce bekleyin.')
      : status === 409
        ? t(
            'The record or its availability changed. Reload the saved version.',
            'Kayıt veya uygunluk durumu değişti. Kaydı yeniden açın.'
          )
        : status === 401
          ? t('Sign in again to continue.', 'Devam etmek için yeniden giriş yapın.')
          : status === 503
            ? t(
                'Service unavailable. Check the saved result before retrying.',
                'Hizmete ulaşılamadı. Tekrarlamadan önce kaydı kontrol edin.'
              )
            : t(
                'Check your entries, verification and permissions.',
                'Alanları, doğrulamanızı ve yetkilerinizi kontrol edin.'
              );
  return c.html(
    page(
      t('Action needs attention', 'İşlem tamamlanamadı'),
      `<p role="alert">${detail} ${data ? esc(String(data.field)) + ' · ' + t('Services / probes / series', 'Hizmet / kontrol / seri') + ' · ' + Number(data.components) + ' / ' + Number(data.checks) + ' / ' + Number(data.series) : ''}</p>${link(retry, t('Resume', 'Devam et'))} · ${link(staff ? '/staff/login' : '/signin', t('Sign in', 'Giriş yap'))}`,
      true
    ),
    status as ContentfulStatusCode
  );
}
