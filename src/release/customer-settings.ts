import type { Context } from 'hono';
import { PLANS } from '../domain/plans.ts';
import { escapeHtml as esc } from '../web/html.ts';
import { linked } from './accounts/sessions.ts';
import { account, check, hidden, lang, link, page, t, type Actor, type Store } from './core.ts';
import { defaultDesign } from './branding/design.ts';
import { subscriberBrand } from './branding/model.ts';
import { designName } from './branding/picker.ts';
import { languages } from './public.ts';
import { canCustomize, customerAccess, dashboardPages, editorialTools, pageLive } from './customer-access.ts';
import { displayOptions } from './customer-display.ts';
import { destinationRow } from './management-ui.ts';
import { getPage } from './publication.ts';
import { date, select } from './setup.ts';
import { available } from './subscribers/journal.ts';
import { teamRole } from './team/authority.ts';
import { labels, teamPath } from './team/controls.ts';
import type { Role } from './team/schema.ts';

function personal(c: Context, store: Store, user: Actor) {
  const tr = t(c);
  const method =
    user.operations && linked(store, user.id)
      ? tr('Organization sign-in', 'Kurumsal oturum')
      : tr('Email and authenticator', 'E-posta ve doğrulama uygulaması');
  return `<section id="personal"><h2>${tr('My account', 'Hesabım')}</h2>
    <strong>${esc(user.email)}</strong>
    <dl><dt>${tr('Sign-in method', 'Giriş yöntemi')}</dt><dd>${method}</dd>
    <dt>${tr('Session time limit', 'Oturumun son geçerlilik zamanı')}</dt><dd>${date(user.expires)}</dd></dl>
    ${
      user.operations
        ? link(c, '/account', tr('Security and sessions', 'Güvenlik ve oturumlar') + ' →')
        : tr(
            'To end this session, use Sign out at the top of the page.',
            'Bu oturumu kapatmak için sayfanın üstündeki çıkış düğmesini kullanın.'
          )
    }</section>`;
}

function platforms(c: Context, store: Store, user: Actor) {
  const tr = t(c);
  if (!user.operations)
    return user.scope
      ? `<section><h2>${tr('New page', 'Yeni sayfa')}</h2>
    <p>${esc(user.scope)}</p>${link(c, '/setup', tr('Set up a status page', 'Durum sayfası oluştur'))}</section>`
      : '';
  const { duties, owner, scale, member, transfer } = customerAccess(store, user.id);
  const rows: string[] = [];
  const add = (path: string, label: string, detail: string) =>
    rows.push(destinationRow(c, path, label, detail, tr('Open', 'Aç')));
  if (!user.enterpriseLinked)
    add(
      '/applications',
      tr('Applications', 'Başvurular'),
      tr('New platform, drafts and transfer status', 'Yeni platform, taslaklar ve havale durumu')
    );
  add(
    '/team?view=mine',
    tr('My invitations', 'Davetlerim'),
    tr('Review invitations to join a team', 'Ekip davetlerini inceleyin')
  );
  if (member) {
    add(
      '/team?view=platforms',
      tr('Team access', 'Ekip erişimi'),
      owner || duties.includes('admin')
        ? tr('People, roles and page access', 'Kişiler, roller ve sayfa erişimi')
        : tr('Check your assigned roles', 'Size atanan rolleri kontrol edin')
    );
    add('/support', tr('Support', 'Destek'), tr('Requests and replies', 'Talepler ve yanıtlar'));
  }
  if (owner || duties.includes('billing')) {
    add(
      '/portfolio',
      tr('Portfolio', 'Portföy'),
      owner
        ? tr('Usage, service dates and closure requests', 'Kullanım, hizmet süreleri ve kapanış talepleri')
        : tr('Usage and service dates', 'Kullanım ve hizmet süreleri')
    );
    add(
      '/billing',
      tr('Plans and billing', 'Paket ve faturalama'),
      tr('Review plans and billing records', 'Paketleri ve fatura kayıtlarını inceleyin')
    );
  }
  if (scale)
    add(
      '/restricted',
      tr('Private pages', 'Özel sayfalar'),
      tr('Manage restricted audiences', 'Erişimi sınırlı kitleleri yönetin')
    );
  if (transfer)
    add(
      '/migration',
      tr('Import and export', 'Veri aktarımı'),
      tr('Select a page to review available actions', 'Yapabileceğiniz işlemler için sayfa seçin')
    );
  return `<section id="platforms"><h2>${tr('Across platforms', 'Platformlarım')}</h2>
    <p>${tr('Access varies by platform and role.', 'Yetkileriniz her platformda farklı olabilir.')}</p>
    <ul class="work-list">${rows.join('')}</ul></section>`;
}

function pageSummary(
  c: Context,
  store: Store,
  user: Actor,
  info: ReturnType<typeof getPage>,
  { publisher, responder }: ReturnType<typeof editorialTools>
) {
  const { r, role, contract, settings } = info;
  const owner = role === 'owner';
  const tr = t(c);
  const names = labels(c);
  const roles = owner ? [tr('Owner', 'Sahip')] : [];
  if (user.operations) {
    const assigned = store.db.all<{ role: Role }>(
      `SELECT DISTINCT role FROM team_grant WHERE domain=? AND principal=? AND page IN ('',?)
       AND role IN ('admin','publisher','backup','responder','viewer') ORDER BY role`,
      [r.domain, user.id, r.id]
    );
    roles.push(...assigned.map(({ role }) => names[role]));
  } else if (role === 'editor') roles.push(tr('Publisher', 'Yayıncı'));
  else if (role === 'responder' || role === 'viewer') roles.push(names[role]);
  let hint = '';
  if (owner && user.operations && !publisher)
    hint = tr(
      'Publishing requires a primary or backup publisher role. Check assignments in Team access.',
      'Duyuru yayımlamak için asıl veya yedek yayıncı rolü gerekir. Görevleri Ekip erişiminde inceleyin.'
    );
  else if (role === 'viewer')
    hint = tr(
      'You can read updates. Ask the team administrator for editing access.',
      'Duyuruları okuyabilirsiniz. Düzenleme yetkisi için ekip yöneticinize başvurun.'
    );
  else if (responder)
    hint = tr('Prepare an update and submit it to a publisher.', 'Duyuruyu hazırlayıp yayıncıya gönderebilirsiniz.');
  return `<div class="settings-page"><div><h3>${esc(settings.title)}</h3><strong>${esc(r.host)}</strong></div>
    <span class="tag">${roles.join(' · ')}${contract ? ' · ' + PLANS[contract.plan].name : ''}</span></div>
    ${hint ? '<p class="settings-hint">' + hint + '</p>' : ''}`;
}

function ownerControls(
  c: Context,
  store: Store,
  { r, contract, settings }: ReturnType<typeof getPage>,
  live: boolean,
  add: (target: string, label: string, description: string) => void
) {
  if (!contract) return;
  const tr = t(c);
  const id = r.id;
  const key = encodeURIComponent(id);
  const path = '/page?id=' + key;
  add(
    path + '&tab=design',
    tr('Page and services', 'Sayfa ve hizmetler'),
    settings.services.length +
      tr(settings.services.length === 1 ? ' service' : ' services', ' hizmet') +
      tr(' · Page details and address', ' · Sayfa bilgileri ve adres')
  );
  if (live && canCustomize(store, settings.plan, contract.plan)) {
    add(
      '/brand?id=' + key,
      tr('Theme and branding', 'Tema ve marka'),
      designName(c, subscriberBrand(store, id).design ?? defaultDesign) +
        tr(' · Preview and edit', ' · Önizle ve düzenle')
    );
    add(
      '/languages?id=' + key,
      tr('Visitor languages', 'Ziyaretçi dilleri'),
      [settings.primary, ...settings.languages.filter((l) => l !== settings.primary)]
        .map((l) => languages[l])
        .join(' · ')
    );
  }
  if (live)
    add(
      '/sources?id=' + key,
      tr('Monitoring', 'İzleme'),
      tr('Service checks, data sources and connections', 'Hizmet kontrolleri, veri kaynakları ve bağlantılar')
    );
  add(
    path + '&tab=term',
    tr('Plan and promotion', 'Paket ve kampanya'),
    tr('Service ends ', 'Hizmet bitişi · ') + date(contract.until)
  );
}

function teamDestination(store: Store, user: Actor, { r, role }: ReturnType<typeof getPage>, live: boolean) {
  if (role !== 'owner' && !(user.operations && live && teamRole(store, r.domain, user.id, 'admin'))) return;
  if (!user.operations) return '/page?id=' + encodeURIComponent(r.id) + '&tab=team';
  return teamPath(r.domain, '', live ? r.id : '');
}

function pageControls(c: Context, store: Store, user: Actor, id: string) {
  const info = getPage(store, id, user);
  const { r, role, contract, settings } = info;
  const tr = t(c);
  const key = encodeURIComponent(id);
  const path = '/page?id=' + key;
  const owner = role === 'owner';
  const tools = editorialTools(store, r, user, role);
  const { publisher, responder } = tools;
  const rows: string[] = [];
  const add = (target: string, label: string, description: string) =>
    rows.push(destinationRow(c, target, label, description, tr('Open', 'Aç')));
  const summary = pageSummary(c, store, user, info, tools);
  if (!contract) return summary + link(c, path, tr('View setup status', 'Kurulum durumunu gör') + ' →');
  const live = pageLive(store, r, contract.until);
  add(
    path,
    tr('Page overview', 'Sayfa özeti'),
    live
      ? tr('Publication status and updates', 'Yayın durumu ve duyurular')
      : tr(
          'Publishing unavailable. Check the service term and address verification.',
          'Yayın yapılamıyor. Hizmet süresini ve adres doğrulamasını kontrol edin.'
        )
  );
  if (owner) ownerControls(c, store, info, live, add);
  const team = teamDestination(store, user, info, live);
  if (team) {
    add(
      team,
      tr('Team access', 'Ekip erişimi'),
      tr('Members and roles', 'Üyeler ve roller')
    );
  }
  if (live && settings.plan === contract.plan && (publisher || responder)) {
    add(
      '/updates?id=' + key,
      tr('Incidents and maintenance', 'Olaylar ve bakım'),
      tr('Prepare and follow updates', 'Duyuruları hazırlayın ve izleyin')
    );
    if (publisher && contract.plan !== 'launch')
      add(
        '/templates?id=' + key,
        tr('Templates', 'Şablonlar'),
        tr('Reusable update text', 'Tekrar kullanılabilir duyuru metinleri')
      );
  }
  if (publisher)
    add(
      path + '&tab=delivery',
      tr('Subscriber email', 'Abone e-postaları'),
      available(store) ? tr('Delivery status', 'Teslimat durumu') : tr('Sending paused', 'Gönderim duraklatıldı')
    );
  return summary + `<ul class="work-list">${rows.join('')}</ul>`;
}

function pageSettings(c: Context, store: Store, user: Actor) {
  const tr = t(c);
  const pages = dashboardPages(store, user);
  const id = c.req.query('id') ?? pages[0]?.id;
  if (id === undefined) return '';
  check(
    pages.some((p) => p.id === id),
    404
  );
  const choices = Object.fromEntries(
    pages.map((p) => [p.id, p.title && p.title !== p.host ? p.title + ' · ' + p.host : p.host])
  );
  const selector =
    pages.length > 1
      ? `<form method="get" action="/settings#pages" class="settings-switch">${hidden('lang', lang(c))}
    ${select('id', tr('Status page', 'Durum sayfası'), choices, id)}
    <button>${tr('Show settings', 'Ayarları göster')}</button></form>`
      : '';
  return `<section id="pages"><h2>${tr('Page settings', 'Sayfa ayarları')}</h2>
    ${selector}${pageControls(c, store, user, id)}</section>`;
}

export function customerSettings(c: Context, store: Store) {
  const user = account(c, store, 'management');
  const tr = t(c);
  const pages = pageSettings(c, store, user);
  const jump = (anchor: string, text: string) => `<a href="#${anchor}">${text}</a>`;
  const pageFirst = !!c.req.query('id');
  const order = (account: string, pages: string) => (pageFirst ? pages + account : account + pages);
  const nav = `<nav class="settings-jump" aria-label="${tr('Settings sections', 'Ayar bölümleri')}">
    ${order(
      jump('personal', tr('My account', 'Hesabım')) + jump('display', tr('Display', 'Görünüm')),
      pages ? jump('pages', tr('Page settings', 'Sayfa ayarları')) : ''
    )}
    ${user.operations ? jump('platforms', tr('Platforms', 'Platformlar')) : ''}</nav>`;
  const profile = `<div class="settings-profile">${personal(c, store, user)}${displayOptions(c, user)}</div>`;
  const content = order(profile, pages);
  return c.html(page(c, 'management', tr('Settings', 'Ayarlar'), nav + content + platforms(c, store, user), user));
}
