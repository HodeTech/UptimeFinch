import { escapeHtml as esc } from '../web/html.ts';
import type { Actor } from './core.ts';

const paths = {
  '/portfolio': 'M3 4h18v16H3z M3 10h18 M9 10v10',
  '/retirement': 'M5 4h14v16H5z M8 8h8 M10 15h4',
  '/support': 'M4 14V9a8 8 0 1 1 16 0v8l-6 4 M3 11h4v6H3z M17 11h4v6h-4z',
  '/migration': 'M4 8h15l-4-4 M20 16H5l4 4',
  '/restricted': 'M5 10h14v11H5z M8 10V7a4 4 0 0 1 8 0v3 M12 14v3',
  '/settings': 'M3 6h6m4 0h8M3 12h12m4 0h2M3 18h3m4 0h11M9 4h4v4H9zM15 10h4v4h-4zM6 16h4v4H6z',
  '/account': 'M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0M4 21a8 7 0 1 1 16 0',
  '/applications': 'M5 3h14v18H5z M9 8h6 M9 12h6 M9 16h3',
  '/team': 'M13 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0M2 20a7 6 0 0 1 14 0 M16 5a4 4 0 0 1 0 7 M17 14q5 1 5 6',
  '/': 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  '/help': 'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5Q17 3 12 6v14',
  '/setup': 'M5 12h14M12 5v14 M12 2a10 10 0 1 1 0 20 10 10 0 1 1 0-20',
  '/reviews': 'M9 4H5v17h14V4h-4 M9 2h6v4H9z M8 13l3 3 5-6',
  '/customers': 'M2 21h20M5 21V3h10v18M15 9h4v12M9 8h2M9 12h2M9 16h2',
  '/inbox': 'M3 5h18v14H3zM3 6l9 7 9-7',
  '/billing': 'M5 3h14v18l-4-2-3 2-3-2-4 2z M8 8h8 M8 12h8 M8 16h4',
  '/promotions': 'M3 6h18v4a2 2 0 0 0 0 4v4H3v-4a2 2 0 0 0 0-4z M9 15l6-6 M9 9h.1 M15 15h.1',
  '/sources': 'M3 5h18v14H3z M6 12h3l2-4 3 8 2-4h2',
  '/cases': 'M4 4h16v16H4z M8 9h8 M8 14h5',
  '/diagnostics': 'M2 12h5l3-9 4 18 3-9h5',
};
export type Route = keyof typeof paths;
export function isRoute(path: string): path is Route {
  return Object.hasOwn(paths, path);
}
export type Destination = { path: Route; label: string };
type Translate = (en: string, tr: string) => string;

export function destinations(user: Actor, tr: Translate, diagnostics: boolean) {
  const routes: Destination[] = [{ path: '/', label: tr('Overview', 'Genel bakış') }];
  const customer = user.portal === 'management';
  if (user.monitored && (customer ? user.scope || user.operations : user.roles.includes('review')))
    routes.push({ path: '/sources', label: tr('Monitoring', 'İzleme') });
  if (user.operations) {
    if ((customer && !user.enterpriseLinked) || user.roles.some((duty) => ['sales', 'review', 'finance', 'admin'].includes(duty)))
      routes.push({ path: '/applications', label: tr('Applications', 'Başvurular') });
    if (customer || user.roles.includes('review'))
      routes.push({ path: '/team', label: customer ? tr('Team access', 'Ekip erişimi') : tr('Access reviews', 'Erişim onayları') });
    if (customer || user.roles.includes('operations') || user.roles.includes('terms'))
      routes.push({ path: '/portfolio', label: tr('Portfolio', 'Portföy') });
    if (customer || user.roles.includes('finance'))
      routes.push({ path: '/billing', label: tr('Plans and billing', 'Paket ve faturalama') });
    if (customer || user.roles.includes('support')) routes.push({ path: '/support', label: tr('Support', 'Destek') });
    if (customer || user.roles.includes('review'))
      routes.push({ path: '/restricted', label: tr('Private pages', 'Özel sayfalar') });
    if (customer) routes.push({ path: '/migration', label: tr('Import and export', 'Veri aktarımı') });
    if (!customer && user.roles.includes('review'))
      routes.push({ path: '/retirement', label: tr('Closure requests', 'Kapanış talepleri') });
    routes.push({ path: '/account', label: tr('Account', 'Hesap') });
  }
  if (user.portal === 'management') {
    if (user.scope) routes.push({ path: '/setup', label: tr('New page', 'Yeni sayfa') });
    routes.push(
      { path: '/settings', label: tr('Settings', 'Ayarlar') },
      { path: '/help', label: tr('Guide', 'Rehber') }
    );
    return routes;
  }
  const has = (role: Actor['roles'][number]) => user.roles.includes(role);
  if (!user.operations && has('review')) routes.push({ path: '/reviews', label: tr('Setup reviews', 'Başvurular') });
  if (has('sales') || has('support') || has('integrations'))
    routes.push({ path: '/inbox', label: tr('Inquiries', 'İletişim kutusu') });
  if (!user.operations && has('operations')) routes.push({ path: '/customers', label: tr('Platforms', 'Platformlar') });
  if (has('promotions') || has('revokePromotions')) routes.push({ path: '/promotions', label: tr('Promotions', 'Kampanyalar') });
  if (user.investigations && has('operations'))
    routes.push({ path: '/cases', label: tr('Investigations', 'İncelemeler') });
  if (has('operations') && diagnostics)
    routes.push({ path: '/diagnostics', label: tr('Service health', 'Sistem sağlığı') });
  routes.push({ path: '/help', label: tr('Admin guide', 'Admin rehberi') });
  return routes;
}
export const symbol = (path: Route) =>
  `<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"><path d="${paths[path]}"/></svg>`;

export function navigation(routes: Destination[], title: string, current: string, href: (path: string) => string, menu: string) {
  let parent = current.split('/').slice(0, 2).join('/');
  if (current === 'workspace') parent = '/';
  if (current === '/opening') parent = '/applications';
  if (current === '/retirement' && routes.some(r => r.path === '/settings')) parent = '/portfolio';
  const items = routes.map(({ path, label }) => {
    const state =
      current === path
        ? ' aria-current="page"'
        : path === parent
          ? ' aria-current="location"'
          : '';
    return `<a href="${esc(href(path))}"${state}>${symbol(path)}${label}</a>`;
  });
  const label = routes.find(({ path }) => path === parent)?.label;
  return `<button hidden class="section-menu" type="button" aria-controls="portal-nav" aria-expanded="false">
    <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true" stroke="currentColor" stroke-width="1.6"><path d="M2 5h16M2 10h16M2 15h16"/></svg>
    ${menu}${label ? '<span>' + esc(label) + '</span>' : ''}</button>
    <nav id="portal-nav" class="primary-nav" aria-label="${esc(title)}">${items.join('')}</nav>
    <script src="/ui/navigation.js" defer></script>`;
}
