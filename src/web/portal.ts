import { escapeHtml as esc } from './html.ts';

export const portalHead = `<meta name="theme-color" content="#fbfaf5"><meta name="robots" content="noindex">
  <link rel="icon" type="image/svg+xml" href="/ui/symbol.svg">
  <link rel="stylesheet" href="/ui/portal.css">`;

export function portalHeader(lang: 'en' | 'tr', staff: boolean, home: string, actions: string) {
  const tr = lang === 'tr';
  const workforce = tr ? 'Yönetim ekibi' : 'Administration';
  const management = tr ? 'Yönetim Paneli' : 'Management Portal';
  const name = staff ? workforce : management;
  const environment = tr ? 'Özel test' : 'Private test';
  return `<div class="portal-bar"><a class="signature" href="${esc(home)}">
    <picture><source media="(max-width: 39rem)" srcset="/ui/symbol.svg" width="56" height="52">
    <img src="/ui/logo.svg" alt="UptimeFinch" width="265" height="52"></picture>
    <span>${name}<small>${environment}</small></span></a>
    <div class="utilities"><small class="environment">${environment}</small>${actions}</div></div>`;
}
