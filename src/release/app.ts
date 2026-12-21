import { Hono } from 'hono';
import { getCookie } from 'hono/cookie';
import { access } from './access.ts';
import { receive, inbox } from './contact.ts';
import { account, cookie, link, page, protect, t, url, type Store } from './core.ts';
import { setup } from './setup.ts';
import { overview, workspaces } from './workspaces.ts';
import { promotions } from './promotions.ts';
import { diagnostics } from './diagnostics.ts';
import type { Telemetry } from './telemetry.ts';
import { help } from './help.ts';

export function portals(store: Store, metrics?: Telemetry) {
  const admin = new Hono(),
    management = new Hono(),
    site = new Hono();
  protect(site, 'site');
  receive(site, store);
  protect(admin, 'admin');
  protect(management, 'management');
  setup(management, admin, store);
  workspaces(management, admin, store);
  promotions(admin, management, store);

  for (const surface of ['admin', 'management'] as const) {
    const app = surface === 'admin' ? admin : management;
    access(app, store, surface);
    app.get('/', (c) => {
      if (!getCookie(c, cookie)) return c.redirect(url(c, '/signin'), 303);
      const actor = account(c, store, surface),
        tr = t(c);
      if (surface === 'admin') {
        const tools = [
          [
            'review',
            '/reviews',
            tr('Setup reviews', 'Kurulum incelemeleri'),
            tr('Check ownership and activate a page.', 'Sahipliği doğrulayın ve sayfayı etkinleştirin.'),
          ],
          [
            'operations',
            '/customers',
            tr('Platforms', 'Platformlar'),
            tr('Check trials, service dates and publication.', 'Deneme, hizmet bitişi ve yayın durumunu izleyin.'),
          ],
          [
            'promotions',
            '/promotions',
            tr('Promotions', 'Kampanyalar'),
            tr('Issue codes and manage redemption limits.', 'Kod üretin ve kullanım sınırlarını yönetin.'),
          ],
        ] as const;
        const cards = tools
          .filter(([role]) => actor.roles.includes(role))
          .map(
            ([, path, title, copy]) =>
              `<section><h2>${title}</h2><p>${copy}</p>${link(c, path, tr('Open ' + title.toLowerCase(), title + ' ekranını aç'), true)}</section>`
          )
          .join('');
        const contact = actor.roles.some((r) => ['sales', 'support', 'integrations'].includes(r));
        const diagnosticCard =
          metrics && actor.roles.includes('operations')
            ? `<section><h2>${tr('Diagnostics', 'Tanılama')}</h2><p>${tr('Requests, queues and errors', 'İstekler, kuyruklar ve hatalar')}</p>${link(c, '/diagnostics', tr('Service health', 'Sistem sağlığı'), true)}</section>`
            : '';
        const inboxCard = contact
          ? `<section><h2>${tr('Contact requests', 'İletişim talepleri')}</h2><p>${tr('Review new messages, assign an owner and follow up.', 'Yeni mesajları inceleyin, üstlenin ve takip edin.')}</p>${link(c, '/inbox', tr('Open inbox', 'Mesajları aç'), true)}</section>`
          : '';
        return c.html(
          page(
            c,
            surface,
            tr('Operations', 'Operasyonlar'),
            `<div class="grid operations">${cards}${diagnosticCard}${inboxCard}</div>`,
            actor
          )
        );
      }
      return c.html(page(c, surface, tr('Status pages', 'Durum sayfaları'), overview(c, store, actor), actor));
    });
  }
  management.get('/help', (c) => help(c, store));
  if (metrics) diagnostics(admin, store, metrics);
  inbox(admin, store);
  return { site, management, admin };
}
