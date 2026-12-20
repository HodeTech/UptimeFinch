import type { Context } from 'hono';
import { jsx } from 'hono/jsx';
import { escapeHtml as esc } from '../web/html.ts';
import { field, hidden } from '../web/staff-session.ts';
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
interface Sidebar {
  nav: string;
  context?: string;
  meta?: string;
}
export const input = (name: string, title: string, value = '', attrs = 'required') =>
  `<label>${esc(title)}<input name="${name}" value="${esc(value)}" ${attrs}></label>`;
export const submit = (text: string, action = '', secondary = false) =>
  `<button ${action ? `name="action" value="${action}"` : ''} class="${secondary ? 'secondary' : ''}">${esc(text)}</button>`;
export const select = (name: string, title: string, items: Record<string, string>, current = '') =>
  `<label>${esc(title)}<select name="${name}"${Object.hasOwn(items, '') ? ' required' : ''}>${Object.entries(items)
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
    const d = paths[key === 'finance' ? 'billing' : key === 'operations' ? 'incident' : key === 'seats' ? 'team' : key];
    return `<a href="${esc(url(path))}"${current ? ' aria-current="page"' : ''}><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"><path d="${d}"/></svg>${esc(label)}</a>`;
  };
  const page = (title: string, content: string, layout: boolean | Sidebar = false, switchLanguage = true) => {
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
    const language = switchLanguage
      ? `<a lang="${t('tr', 'en')}" href="${c.req.method === 'POST' ? (staff ? '/staff' : '/resume') : ''}?${esc(alternate.toString())}">${t('Türkçe', 'English')}</a>`
      : '';
    const signout = csrf ? form(staff ? '/staff/logout' : '/logout', submit(t('Sign out', 'Çıkış yap'), '', true)) : '';
    const home = staff ? '/staff' : csrf ? '/resume' : '/signin';
    const header = portalHeader(lang, staff, url(home), language + signout);
    const entry = layout === true && c.req.method === 'GET' && ['/signup', '/signin'].includes(c.req.path);
    const sidebar = typeof layout === 'object' ? layout : null;
    const heading = `<h1>${esc(title)}</h1>`;
    const body = sidebar
      ? `<div class="console"><nav class="rail" aria-label="${t('Main navigation', 'Ana menü')}">${sidebar.context ?? ''}${sidebar.nav}</nav>
      <main tabindex="-1" id="main"><div class="page-title">${heading}${sidebar.meta ?? ''}</div>${content}</main></div>`
      : `<main tabindex="-1" id="main" class="${layout ? 'narrow' : ''}">${entry ? ' <div class="entry"><div>' : ''}${heading}${content}${entry ? '</div></div>' : ''}</main>`;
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
  const requested = c.req.query('plan') ?? '';
  const login = staff ? '/staff/login' : plan(requested) ? '/signin?plan=' + requested : '/signin';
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
      `<p role="alert">${detail} ${data ? esc(String(data.field)) + ' · ' + t('Services / probes / series', 'Hizmet / kontrol / seri') + ' · ' + Number(data.components) + ' / ' + Number(data.checks) + ' / ' + Number(data.series) : ''}</p>${status === 401 ? '' : link(retry, t('Resume', 'Devam et')) + ' · '}${link(login, t('Sign in', 'Giriş yap'), status === 401)}`,
      true,
      c.req.method === 'GET'
    ),
    status as ContentfulStatusCode
  );
}
