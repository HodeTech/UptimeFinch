import type { Context } from 'hono';
import { jsx } from 'hono/jsx';
import { escapeHtml as esc } from '../web/html.ts';
import { field, hidden } from '../web/staff-session.ts';
import { ContractError } from '../domain/contracts.ts';
import { AppError } from '../lib/errors.ts';
import type { ContentfulStatusCode } from 'hono/utils/http-status';

import { plan } from './identity.ts';
import { portalHead, portalHeader } from '../web/portal.ts';

const paths: Record<string, string> = {
  home: 'M3 4h7v6H3z M14 4h7v6h-7z M3 14h7v6H3z M14 14h7v6h-7z',
  team: 'M15 20v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2 M12 7a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0 M16 4a3.5 3.5 0 0 1 0 6.5 M18 13a5 5 0 0 1 4 5v2',
  settings: 'M3 4h18v16H3z M3 9h18 M9 9v11',
  incident: 'M3 12h4l3-9 4 18 3-9h4',
  billing: 'M3 5h18v14H3z M3 10h18 M7 15h3',
  support: 'M21 11a8 8 0 0 1-8 8H9l-5 3v-7a8 8 0 0 1 7-12h2a8 8 0 0 1 8 8Z M9 9h7 M9 13h4',
  applications: 'M4 4h16l2 11v5H2v-5Z M2 14h6l1 2h6l1-2h6 M8 8h8',
  portfolio: 'M3 21h18 M5 21V4h10v17 M15 9h4v12 M9 8h2 M9 12h2 M9 16h2',
  trial: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M12 7v5l3 2',
  audit: 'M6 3h12v18H6z M9 8h6 M9 12h6 M9 16h3',
  custody: 'M3 5l9-3 9 3v6q0 7-9 11-9-4-9-11Z M8 12l3 3 5-6',
};
const iconAliases: Record<string, string> = { finance: 'billing', operations: 'incident', seats: 'team' };
interface Sidebar {
  nav: string;
  context?: string;
  meta?: string;
}
export const input = (name: string, title: string, value = '', attrs = 'required') =>
  `<label>${esc(title)}<input name="${esc(name)}" value="${esc(value)}" ${attrs}></label>`;
export const submit = (text: string, action = '', secondary = false) => {
  const attrs = action ? `name="action" value="${esc(action)}"` : '';
  return `<button ${attrs} class="${secondary ? 'secondary' : ''}">${esc(text)}</button>`;
};
export const select = (name: string, title: string, items: Record<string, string>, current = '') =>
  `<label>${esc(title)}<select name="${esc(name)}"${Object.hasOwn(items, '') ? ' required' : ''}>${Object.entries(items)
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
export function pageLinks(ui: View, path: string, offset: number, more: boolean) {
  if (!offset && !more) return '';
  const current = offset / 25 + 1;
  const link = (page: number, rel: string, text: string) =>
    jsx('a', { href: ui.url(path + '&page=' + page), rel }, text);
  return jsx(
    'span',
    { class: 'pager', role: 'navigation', 'aria-label': ui.t('List pages', 'Liste sayfaları') },
    offset ? link(current - 1, 'prev', ui.t('Previous page', 'Önceki sayfa')) : null,
    jsx('span', { 'aria-current': 'page' }, ui.t('Page ', 'Sayfa ') + current),
    more ? link(current + 1, 'next', ui.t('Next page', 'Sonraki sayfa')) : null
  ).toString();
}
export function view(c: Context, csrf = '', staff = false) {
  const lang: 'en' | 'tr' = c.req.query('lang') === 'tr' ? 'tr' : 'en';
  const t = (en: string, tr: string) => (lang === 'tr' ? tr : en);
  const url = (path: string) => path + (path.includes('?') ? '&' : '?') + 'lang=' + lang;
  const link = (path: string, title: string, primary = false) =>
    `<a href="${esc(url(path))}" class="${primary ? 'button' : ''}">${esc(title)}</a>`;
  const form = (path: string, body: string, file = false) =>
    `<form method="post" action="${esc(url(path))}" ${file ? 'enctype="multipart/form-data"' : ''}>${hidden('csrf', csrf)}${body}</form>`;
  const destination = (key: string, path: string, label: string, current = false) => {
    const d = paths[iconAliases[key] ?? key];
    return `<a href="${esc(url(path))}"${current ? ' aria-current="page"' : ''}><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"><path d="${d}"/></svg>${esc(label)}</a>`;
  };
  function languageLink() {
    const alternate = new URLSearchParams({ lang: t('tr', 'en') });
    for (const k of ['plan', 'id', 'step', 'tab', 'page', 'draft', 'issue']) {
      const v = c.req.query(k);
      if (v && /^[a-z0-9-]+$/u.test(v)) alternate.set(k, v);
    }
    if (staff && ['/office', '/staff'].includes(c.req.path)) {
      for (const name of ['q', 'filter', 'after', 'at']) {
        const value = c.req.query(name);
        if (value && value.length <= 100) alternate.set(name, value);
      }
    }
    const afterPost = staff ? '/staff' : '/resume';
    const path = c.req.method === 'POST' ? afterPost : '';
    return `<a lang="${t('tr', 'en')}" href="${path}?${esc(alternate.toString())}">${t('Türkçe', 'English')}</a>`;
  }
  function pageBody(title: string, content: string, layout: boolean | Sidebar) {
    const heading = `<h1>${esc(title)}</h1>`;
    if (typeof layout === 'object') {
      return `<div class="console"><nav class="rail" aria-label="${t('Main navigation', 'Ana menü')}">${layout.context ?? ''}${layout.nav}</nav>
      <main tabindex="-1" id="main"><div class="page-title">${heading}${layout.meta ?? ''}</div>${content}</main></div>`;
    }
    const entry = layout && c.req.method === 'GET' && ['/signup', '/signin'].includes(c.req.path);
    return `<main tabindex="-1" id="main" class="${layout ? 'narrow' : ''}">${entry ? ' <div class="entry"><div>' : ''}${heading}${content}${entry ? '</div></div>' : ''}</main>`;
  }
  const page = (title: string, content: string, layout: boolean | Sidebar = false, switchLanguage = true) => {
    const language = switchLanguage ? languageLink() : '';
    const logoutPath = staff ? '/staff/logout' : '/logout';
    const signout = csrf ? form(logoutPath, submit(t('Sign out', 'Çıkış yap'), '', true)) : '';
    const customerHome = csrf ? '/resume' : '/signin';
    const home = staff ? '/staff' : customerHome;
    const header = portalHeader(lang, staff, url(home), language + signout);
    const body = pageBody(title, content, layout);
    return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
      <title>${esc(title)} · UptimeFinch</title>${portalHead}</head><body class="portal journey">
      <a class="skip" href="#main">${t('Skip to content', 'İçeriğe geç')}</a><header>${header}</header>
      ${body}<footer>${t('Use test data only. No real messages or charges.', 'Yalnızca test verisi kullanın. Gerçek gönderim veya tahsilat yapılmaz.')}</footer></body></html>`;
  };
  return {
    t,
    lang,
    url,
    link,
    page,
    form,
    destination,
    time: (at: number, zone?: string) => formatTime(lang, at, zone),
  };
}
export type View = ReturnType<typeof view>;
function errorStatus(error: Error) {
  if (error instanceof AppError) return error.status;
  return error instanceof RangeError || error instanceof ContractError ? 422 : 503;
}
function errorMessage(status: number, t: View['t']) {
  switch (status) {
    case 429:
      return t('Please wait before trying again.', 'Tekrar denemeden önce bekleyin.');
    case 409:
      return t(
        'The record or its availability changed. Reload the saved version.',
        'Kayıt veya uygunluk durumu değişti. Kaydı yeniden açın.'
      );
    case 401:
      return t('Sign in again to continue.', 'Devam etmek için yeniden giriş yapın.');
    case 503:
      return t(
        'Service unavailable. Check the saved result before retrying.',
        'Hizmete ulaşılamadı. Tekrarlamadan önce kaydı kontrol edin.'
      );
    default:
      return t(
        'Check your entries, verification and permissions.',
        'Alanları, doğrulamanızı ve yetkilerinizi kontrol edin.'
      );
  }
}
export function failure(error: Error, c: Context, staff = false) {
  const { page, t, link } = view(c, '', staff);
  const status = errorStatus(error);
  const data =
    error instanceof AppError &&
    error.detail &&
    typeof error.detail.id === 'string' &&
    /^f-[a-f0-9]{32}$/u.test(error.detail.id)
      ? error.detail
      : null;
  const requested = c.req.query('plan') ?? '';
  const signInPath = plan(requested) ? '/signin?plan=' + requested : '/signin';
  const resumePath = data ? '/apply?id=' + data.id : '/resume';
  const login = staff ? '/staff/login' : signInPath;
  const retry = staff ? '/staff' : resumePath;
  const detail = errorMessage(status, t);
  const limits = data
    ? `${esc(String(data.field))} · ${t('Services / probes / series', 'Hizmet / kontrol / seri')} · ${Number(data.components)} / ${Number(data.checks)} / ${Number(data.series)}`
    : '';
  const resume = status === 401 ? '' : link(retry, t('Resume', 'Devam et')) + ' · ';
  return c.html(
    page(
      t('Action needs attention', 'İşlem tamamlanamadı'),
      `<p role="alert">${detail} ${limits}</p>${resume}${link(login, t('Sign in', 'Giriş yap'), status === 401)}`,
      true,
      c.req.method === 'GET'
    ),
    status as ContentfulStatusCode
  );
}
