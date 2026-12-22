import { escapeHtml as esc } from '../web/html.ts';
import type { Actor } from './core.ts';

const paths = {
  '/account': 'M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0M4 21a8 7 0 1 1 16 0',
  '/applications': 'M5 3h14v18H5z M9 8h6 M9 12h6 M9 16h3',
  '/team': 'M13 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0M2 20a7 6 0 0 1 14 0 M16 5a4 4 0 0 1 0 7 M17 14q5 1 5 6',
  '/': 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  '/help': 'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5Q17 3 12 6v14',
  '/setup': 'M5 12h14M12 5v14 M12 2a10 10 0 1 1 0 20 10 10 0 1 1 0-20',
  '/reviews': 'M9 4H5v17h14V4h-4 M9 2h6v4H9z M8 13l3 3 5-6',
  '/customers': 'M2 21h20M5 21V3h10v18M15 9h4v12M9 8h2M9 12h2M9 16h2',
  '/inbox': 'M3 5h18v14H3zM3 6l9 7 9-7',
  '/promotions': 'M3 6h18v4a2 2 0 0 0 0 4v4H3v-4a2 2 0 0 0 0-4z M9 15l6-6 M9 9h.1 M15 15h.1',
  '/sources': 'M3 5h18v14H3z M6 12h3l2-4 3 8 2-4h2',
  '/cases': 'M4 4h16v16H4z M8 9h8 M8 14h5',
  '/diagnostics': 'M2 12h5l3-9 4 18 3-9h5',
};
export type Route = keyof typeof paths;
export type Destination = { path: Route; label: string };
type Translate = (en: string, tr: string) => string;

export function destinations(user: Actor, tr: Translate, diagnostics: boolean) {
  const routes: Destination[] = [{ path: '/', label: tr('Overview', 'Genel bakış') }];
  if (user.operations) {
    const customer = user.portal === 'management';
    if (customer || user.roles.some((duty) => duty === 'sales' || duty === 'review'))
      routes.push({ path: '/applications', label: tr('Applications', 'Başvurular') });
    if (customer || user.roles.includes('review'))
      routes.push({ path: '/team', label: tr('Team access', 'Ekip erişimi') });
    routes.push({ path: '/account', label: tr('Account', 'Hesap') });
  }
  if (user.portal === 'management') {
    if (user.scope) routes.push({ path: '/setup', label: tr('New page', 'Yeni sayfa') });
    if ((user.scope || user.operations) && user.monitored)
      routes.push({ path: '/sources', label: tr('Monitoring', 'İzleme') });
    routes.push({ path: '/help', label: tr('Guide', 'Rehber') });
    return routes;
  }
  const has = (role: Actor['roles'][number]) => user.roles.includes(role);
  if (!user.operations && has('review')) routes.push({ path: '/reviews', label: tr('Setup reviews', 'Başvurular') });
  if (has('sales') || has('support') || has('integrations'))
    routes.push({ path: '/inbox', label: tr('Inquiries', 'İletişim kutusu') });
  if (has('operations')) routes.push({ path: '/customers', label: tr('Platforms', 'Platformlar') });
  if (has('promotions')) routes.push({ path: '/promotions', label: tr('Promotions', 'Kampanyalar') });
  if (user.monitored && has('review')) routes.push({ path: '/sources', label: tr('Monitoring', 'İzleme') });
  if (user.monitored && has('operations')) routes.push({ path: '/cases', label: tr('Investigations', 'İncelemeler') });
  if (has('operations') && diagnostics)
    routes.push({ path: '/diagnostics', label: tr('Service health', 'Sistem sağlığı') });
  return routes;
}
export const symbol = (path: Route) =>
  `<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"><path d="${paths[path]}"/></svg>`;

export function navigation(routes: Destination[], title: string, current: string, href: (path: string) => string) {
  const items = routes.map(({ path, label }) => {
    const state =
      current === path
        ? ' aria-current="page"'
        : current === 'workspace' && path === '/'
          ? ' aria-current="location"'
          : '';
    return `<a href="${esc(href(path))}"${state}>${symbol(path)}${label}</a>`;
  });
  return `<nav class="primary-nav" aria-label="${title}">${items.join('')}</nav>`;
}
