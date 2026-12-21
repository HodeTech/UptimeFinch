import { Hono } from 'hono';
import { getCookie } from 'hono/cookie';
import { access } from './access.ts';
import { receive, inbox } from './contact.ts';
import { account, cookie, link, page, protect, t, url, type Store } from './core.ts';
import { help } from './help.ts';

export function portals(store: Store) {
  const admin = new Hono(),
    management = new Hono(),
    site = new Hono();
  protect(site, 'site');
  receive(site, store);
  for (const surface of ['admin', 'management'] as const) {
    const app = surface === 'admin' ? admin : management;
    protect(app, surface);
    access(app, store, surface);
    app.get('/', (c) => {
      if (!getCookie(c, cookie)) return c.redirect(url(c, '/signin'), 303);
      const actor = account(c, store, surface),
        tr = t(c);
      if (surface === 'admin') {
        const contact = actor.roles.some((r) => ['sales', 'support', 'integrations'].includes(r));
        return c.html(
          page(
            c,
            surface,
            tr('Operations', 'Operasyonlar'),
            `<div class="grid">${contact ? `<section><h2>${tr('Contact requests', 'İletişim talepleri')}</h2><p>${tr('Review new messages, assign an owner and follow up.', 'Yeni mesajları inceleyin, üstlenin ve takip edin.')}</p>${link(c, '/inbox', tr('Open inbox', 'Mesajları aç'), true)}</section>` : ''}</div>`,
            actor
          )
        );
      }
      return c.html(
        page(
          c,
          surface,
          tr('Your platforms', 'Platformlarınız'),
          link(c, '/help', tr('Getting started', 'İlk adımlar'), true),
          actor
        )
      );
    });
  }
  management.get('/help', (c) => help(c, store));
  inbox(admin, store);
  return { site, management, admin };
}
