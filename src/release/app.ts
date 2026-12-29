import { customerDisplay } from './customer-display.ts';
import { customerSettings } from './customer-settings.ts';
import { accountRoutes } from './accounts/routes.ts';
import { admissionRoutes } from './admissions/routes.ts';
import { teamRoutes } from './team/routes.ts';
import { portfolioRoutes } from './operations/portfolio.ts';
import { retirementRoutes } from './operations/retirement.ts';
import { migrationRoutes } from './migration/routes.ts';
import { restrictedRoutes } from './restricted/routes.ts';
import { supportRoutes } from './support/routes.ts';
import { openingRoutes } from './operations/opening.ts';
import { editorialRoutes } from './editorial/portal.ts';
import { apiRoutes } from './editorial/api.ts';
import { templateRoutes } from './editorial/templates.ts';
import { brandRoutes } from './branding/routes.ts';
import { localeRoutes } from './branding/locales.ts';
import { sourceRoutes } from './monitoring/sources.ts';
import { caseRoutes } from './monitoring/case-routes.ts';
import { subscribe } from './subscribers/routes.ts';
import type { Journal } from './subscribers/journal.ts';
export function subscriptions(store: Store, journal: Journal, held: () => boolean) {
  return subscribe(store, journal, held);
}
import { symbol } from './navigation.ts';
import { Hono, type Context } from 'hono';
import { getCookie } from 'hono/cookie';
import { access } from './access.ts';
import { receive, inbox } from './contact.ts';
import {
  account,
  cookie,
  type Surface,
  origins,
  portalRoutes,
  page,
  protect,
  t,
  url,
  type Store,
  type Actor,
} from './core.ts';
import { setup } from './setup.ts';
import { overview, workspaces } from './workspaces.ts';
import { billingRoutes } from './commerce/routes.ts';
import { promotions } from './promotions.ts';
import { diagnostics } from './diagnostics.ts';
import { effect, type Telemetry } from './telemetry.ts';
import { adminGuide } from './admin-guide.ts';
import { help } from './help.ts';

declare module 'hono' {
  interface ContextVariableMap {
    ufDiagnostics?: boolean;
    ufLoginLocale?: string;
    displayLanguage?: 'tr' | 'en';
    displayZone?: string;
    editingPage?: boolean;
    managedPage?: string;
    heldProfile?: boolean;
    teamInvite?: boolean;
  }
}

function operations(c: Context, user: Actor, store: Store) {
  const tr = t(c);
  const routes = portalRoutes(c, user).slice(1);
  const descriptions = {
    '/billing': tr('Transfers, plans and statements', 'Havaleler, paketler ve hesap özetleri'),
    '/portfolio': tr('Dates, usage and reviewed trial changes', 'Tarihler, kullanım ve deneme değişiklikleri'),
    '/retirement': tr('Review closure and withdrawal', 'Kapanışı ve erişim sonunu inceleyin'),
    '/support': tr('Assigned customer cases and response times', 'Atanan müşteri talepleri ve yanıt süreleri'),
    '/restricted': tr('Private page and identity approvals', 'Özel sayfa ve kimlik onayları'),
    '/migration': tr('History imports and authorized exports', 'Geçmiş aktarımı ve yetkili dışa aktarımlar'),
    '/account': tr('Sessions and recovery', 'Oturumlar ve hesap kurtarma'),
    '/applications': user.roles.some((r) => r === 'admin' || r === 'finance')
      ? tr('Transfer approvals and application status', 'Havale onayları ve başvuru durumu')
      : tr('Applications, proof and private activation', 'Başvuru, doğrulama ve özel etkinleştirme'),
    '/team': tr('Review role and ownership changes', 'Rol değişikliklerini ve sahiplik devirlerini inceleyin'),
    '/reviews': tr('Awaiting verification and approval', 'Doğrulama ve onay bekleyenler'),
    '/inbox': tr('Open inquiries assigned to your teams', 'Ekiplerinize gelen açık talepler'),
    '/customers': tr('Trials, access dates and publication', 'Deneme süreleri, erişim ve yayın durumu'),
    '/promotions': tr('Codes, recipients and limits', 'Kodlar, alıcılar ve kullanım sınırları'),
    '/sources': tr('Service connections, tests and approvals', 'Hizmet bağlantıları, testler ve onaylar'),
    '/cases': tr('Staff alerts, impact and recovery', 'Ekip uyarıları, etki ve iyileşme'),
    '/diagnostics': tr('Delivery, queues and recent errors', 'Teslimat, kuyruklar ve son hatalar'),
    '/': '',
    '/setup': '',
    '/settings': '',
    '/help': tr('Steps and permissions for your tools', 'Menülerinize göre işlemler ve yetkiler'),
  };
  function pending(path: string) {
    // Bound the dashboard queries independently of the queue size.
    let count: number;
    if (path === '/reviews') count = store.db.all("SELECT 1 FROM pages WHERE state='submitted' LIMIT 100").length;
    else if (path === '/inbox')
      count = store.db.all(
        `SELECT 1 FROM contacts WHERE closed IS NULL AND role IN (${user.roles.map(() => '?')}) LIMIT 100`,
        user.roles
      ).length;
    else return '';
    return `<strong>${count === 100 ? '99+' : count}</strong>`;
  }
  const links = routes
    .map(
      ({ path, label }) =>
        `<a href="${url(c, path)}">${symbol(path)}<span>${label}<small>${descriptions[path]}</small></span>${pending(path)}<span aria-hidden="true">→</span></a>`
    )
    .join('');
  return `<p class="ops-head">${tr('Your review queues and platform tools.', 'Sorumlu olduğunuz iş kuyrukları ve yönetim araçları.')}</p><div class="operations">${links}</div>`;
}

// The shared placement has no sender. Never collect unserviceable requests.
function accessHold(app: Hono, surface: Surface) {
  app.all('*', (c) => {
    c.set('heldProfile', true);
    const tr = t(c);
    const entry =
      c.req.method !== 'POST' && surface !== 'site' && ['/', '/signin', '/signup', '/recover'].includes(c.req.path);
    if (!entry) {
      effect('access_held');
      c.header('Retry-After', '3600');
      if (c.req.path.startsWith('/v1/'))
        return c.json({ error: 'unavailable', reference: 'ref-' + crypto.randomUUID() }, 503);
    }
    const heading =
      surface === 'admin'
        ? tr('Staff access', 'Ekip erişimi')
        : surface === 'management'
          ? tr('Workspace access', 'Çalışma alanı erişimi')
          : tr('Contact requests', 'İletişim talepleri');
    const content =
      '<p data-access="held">' +
      tr(
        'Sign-in and new requests are paused. No information has been saved. For urgent help, use your agreed support channel.',
        'Giriş ve yeni talepler duraklatıldı. Bilgileriniz kaydedilmedi. Acil yardım için kuruluşunuzun destek kanalını kullanın.'
      ) +
      '</p><a class="button" href="' +
      origins.site +
      tr('/contact.html', '/iletisim.html') +
      '">' +
      tr('Access and support', 'Erişim ve destek') +
      '</a> <a href="' +
      origins.site +
      tr('/faq.html', '/sss.html') +
      '">' +
      tr('Frequently asked questions', 'Sık sorulan sorular') +
      '</a>';
    return c.html(page(c, surface, heading, content, undefined, true), entry ? 200 : 503);
  });
}

export function portals(store: Store, metrics?: Telemetry) {
  const admin = new Hono(),
    management = new Hono(),
    site = new Hono();
  protect(site, 'site');
  protect(admin, 'admin');
  if (metrics)
    admin.use('*', async (c, next) => {
      c.set('ufDiagnostics', true);
      await next();
    });
  protect(management, 'management', store.config.operations && !!store.config.enterprise);
  if (store.config.profile === 'shared-cx33') {
    accessHold(site, 'site');
    accessHold(management, 'management');
    accessHold(admin, 'admin');
  }
  customerDisplay(management, store);
  management.get('/settings', (c) => customerSettings(c, store));
  receive(site, store);
  if (store.config.operations) {
    accountRoutes(management, admin, store);
    admissionRoutes(management, admin, store);
    teamRoutes(management, admin, store);
    openingRoutes(management, store);
    billingRoutes(management, admin, store);
    portfolioRoutes(management, admin, store);
    retirementRoutes(management, admin, store);
    supportRoutes(management, admin, store);
    migrationRoutes(management, admin, store);
    restrictedRoutes(management, admin, store);
  }
  sourceRoutes(management, admin, store);
  localeRoutes(management, store);
  brandRoutes(management, store);
  apiRoutes(management, store);
  editorialRoutes(management, store);
  templateRoutes(management, store);
  caseRoutes(admin, store);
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
        return c.html(page(c, surface, tr('Operations', 'Operasyonlar'), operations(c, actor, store), actor));
      }
      return c.html(page(c, surface, tr('Overview', 'Genel bakış'), overview(c, store, actor), actor));
    });
  }
  admin.get('/help', (c) => adminGuide(c, store));
  management.get('/help', (c) => help(c, store));
  if (metrics) diagnostics(admin, store, metrics);
  inbox(admin, store);
  return { site, management, admin };
}
