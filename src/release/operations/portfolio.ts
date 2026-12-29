import { AppError } from '../../lib/errors.ts';
import type { Hono, Context } from 'hono';
import { PLANS } from '../../domain/plans.ts';
import { escapeHtml as esc } from '../../web/html.ts';
import {
  account,
  reviewDomains,
  body,
  button,
  check,
  day,
  field,
  form,
  hidden,
  input,
  link,
  minute,
  page,
  t,
  url,
  type Store,
  type Actor,
} from '../core.ts';
import { authorized } from '../publication.ts';
import { destinationRow, instant, localDeadline, meter, remaining, zones } from '../management-ui.ts';
import { teamRole, seats } from '../team/authority.ts';
import { confirmTerm, propose, selection, term, type Proposal, type Term } from './deadlines.ts';

function authority(user: Actor) {
  const manager = user.portal === 'admin' && user.roles.includes('terms');
  check(manager || user.portal === 'management' || user.roles.includes('operations'), 403);
  return manager;
}
function allowed(store: Store, user: Actor, row: Term) {
  if (user.portal === 'admin')
    return user.roles.includes('terms') || reviewDomains(store, user.email).includes(row.domain);
  return user.id === row.owner || teamRole(store, row.domain, user.id, 'billing');
}
const path = '/portfolio';
function benefit(c: Context, row: Term) {
  const tr = t(c);
  if (row.benefit === 'sponsor') return tr('Sponsored', 'Sponsorlu');
  if (row.benefit === 'days') return tr('Extra service days', 'Ek hizmet günleri');
  if (row.benefit === 'percent') return tr('Discount quote', 'İndirim teklifi');
  if (row.until > row.effectiveEnd) return tr('First month covered', 'İlk ay karşılandı');
  return tr('Trial', 'Deneme');
}
function back(c: Context, zone: string) {
  const query = new URLSearchParams({ zone });
  const filter = c.req.query('filter'),
    after = c.req.query('after');
  if (filter && ['all', 'active', 'soon', 'expired', 'closed'].includes(filter)) query.set('filter', filter);
  if (after && /^\d{1,15}\/[a-z0-9.-]{0,238}$/u.test(after)) query.set('after', after);
  return link(c, path + '?' + query, t(c)('← Platform list', '← Platform listesi'));
}
function overview(c: Context, row: Term, zone: string, now: number) {
  const tr = t(c);
  const closed = row.retired !== null;
  const end = row.retired ?? row.until;
  const status = closed ? tr('Closed', 'Kapatıldı') : remaining(c, end, now);
  return `<section class="work-summary">
 <div><small>${tr('Plan', 'Paket')}</small><strong>${PLANS[row.plan].name}</strong><small>${benefit(c, row)}</small></div>
 <div><small>${tr('Service term', 'Hizmet süresi')}</small><strong>${status}</strong></div>
 <div><small>${closed ? tr('Closed on', 'Kapanış tarihi') : tr('Service ends', 'Hizmet bitişi')}</small>
 <strong><time datetime="${new Date(end).toISOString()}">${esc(localDeadline(c, end, zone))}</time></strong><small>${esc(zone)}</small></div></section>`;
}
function list(c: Context, store: Store, user: Actor, zone: string) {
  const tr = t(c),
    filter = c.req.query('filter') ?? 'all',
    after = c.req.query('after') ?? '0/';
  const conditions = {
    all: '1',
    active: 't.retired IS NULL AND p.until>?',
    soon: 't.retired IS NULL AND p.until>? AND p.until<=?',
    expired: 't.retired IS NULL AND p.until<=?',
    closed: 't.retired IS NOT NULL',
  };
  check(Object.hasOwn(conditions, filter) && /^\d{1,15}\/[a-z0-9.-]{0,238}$/u.test(after));
  const labels = {
    all: tr('All', 'Tümü'),
    active: tr('Active', 'Etkin'),
    soon: tr('Next 7 days', 'Önümüzdeki 7 gün'),
    expired: tr('Expired', 'Süresi dolan'),
    closed: tr('Closed', 'Kapalı'),
  };
  const [deadline, domain] = after.split('/');
  const customer = user.portal === 'management';
  const restricted = !customer && !user.roles.includes('terms');
  let restriction = customer
    ? `AND p.domain IN (SELECT domain FROM platforms WHERE owner=? UNION SELECT g.domain FROM team_grant g JOIN platform_term scoped USING(domain) WHERE g.role='billing' AND g.principal=? AND g.page='' AND scoped.retired IS NULL)`
    : '';
  const scope = customer ? [user.id, user.id] : [];
  if (restricted) {
    restriction = 'AND p.domain IN (SELECT value FROM json_each(?))';
    scope.push(JSON.stringify(reviewDomains(store, user.email)));
  }
  const now = store.now;
  const params = filter === 'soon' ? [now, now + 7 * day] : filter === 'active' || filter === 'expired' ? [now] : [];
  const rows = store.db.all<Term>(
    selection +
      ` WHERE (p.until,p.domain)>(?,?) ${restriction} AND ${conditions[filter as keyof typeof conditions]}
 ORDER BY p.until,p.domain LIMIT 26`,
    [Number(deadline), domain!, ...scope, ...params]
  );
  const address = path + '?zone=' + zone + '&filter=';
  const controls =
    '<form method="get" class="portfolio-controls">' +
    hidden('lang', tr('en', 'tr')) +
    '<label>' +
    tr('Service status', 'Hizmet durumu') +
    '<select name="filter">' +
    Object.entries(labels)
      .map(([k, label]) => '<option value="' + k + '" ' + (k === filter ? 'selected' : '') + '>' + label + '</option>')
      .join('') +
    '</select></label>' +
    '<label>' +
    tr('Time zone', 'Saat dilimi') +
    '<select name="zone">' +
    zones.map((z) => '<option ' + (z === zone ? 'selected' : '') + '>' + z + '</option>').join('') +
    '</select></label><button>' +
    tr('Apply', 'Uygula') +
    '</button></form>';
  const content = rows
    .slice(0, 25)
    .map((row) => {
      const status = row.retired !== null ? tr('Closed', 'Kapalı') : remaining(c, row.until, now);
      const deadline = row.retired === null ? ' · ' + tr('Ends ', 'Bitiş ') + localDeadline(c, row.until, zone) : '';
      return destinationRow(
        c,
        path + '?domain=' + row.domain + '&zone=' + zone + '&filter=' + filter + '&after=' + encodeURIComponent(after),
        row.domain,
        PLANS[row.plan].name + ' · ' + benefit(c, row) + ' · ' + status + deadline,
        tr('View platform', 'Platformu aç')
      );
    })
    .join('');
  const next =
    rows.length > 25
      ? link(c, address + filter + '&after=' + rows[24]!.until + '/' + rows[24]!.domain, tr('Next', 'Sonraki'))
      : '';
  if (content)
    return `<p class="lead">${customer ? tr('Check when access ends, then open a platform to manage its pages and see usage.', 'Hizmet süresini, durum sayfalarını ve kullanımı incelemek için bir platform seçin.') : tr('Platforms are ordered by service end. Filter the next seven days to review upcoming deadlines.', 'Platformlar hizmet bitişine göre sıralanır. Yaklaşan bitişleri görmek için önümüzdeki 7 günü seçin.')}</p>
  ${controls}<ul class="work-list">${content}</ul>${next}`;
  const reset = filter !== 'all' || !!domain || Number(deadline) > 0;
  const action = reset
    ? link(c, address + 'all', tr('Show all platforms', 'Tüm platformları göster'))
    : customer
      ? link(c, '/team', tr('Check team access', 'Ekip erişimini kontrol et'))
      : '';
  return (
    controls +
    '<div class="empty-panel">' +
    tr('No matching platforms.', 'Eşleşen platform yok.') +
    ' ' +
    action +
    '</div>'
  );
}

function approvals(c: Context, store: Store, user: Actor, row: Term, zone: string, draft?: URLSearchParams) {
  const tr = t(c);
  if (row.until !== row.effectiveEnd || row.benefit || row.retired !== null || row.until <= store.now) return '';
  const proposals = store.db.all<Proposal>(
    `SELECT * FROM term_proposal WHERE domain=? AND owner=? AND version=? AND at>? ORDER BY at DESC,id LIMIT 20`,
    [row.domain, row.owner, row.version, store.now - 5 * minute]
  );
  const domain = hidden('domain', row.domain) + hidden('zone', zone);
  const issue = form(
    c,
    path,
    domain +
      hidden('version', row.version) +
      input(
        'deadline',
        tr('New UTC end (ISO 8601)', 'Yeni UTC bitişi (ISO 8601)'),
        draft?.get('deadline')?.slice(0, 36) ?? new Date(row.until).toISOString()
      ) +
      input(
        'reason',
        tr('Reason shown to the customer', 'Müşteriye gösterilecek neden'),
        draft?.get('reason')?.slice(0, 240) ?? '',
        'required minlength="5" maxlength="240"'
      ) +
      button(tr('Propose for independent review', 'Bağımsız incelemeye gönder'), 'propose'),
    user
  );
  const votes = proposals
    .map(
      (p) =>
        '<section><h3>' +
        tr('Review change', 'Değişikliği incele') +
        '</h3><p>' +
        esc(p.reason) +
        '</p>' +
        instant(c, p.previous, zone) +
        ' → ' +
        instant(c, p.deadline, zone) +
        (p.actor === user.id
          ? '<p>' +
            tr('Waiting for another trial manager.', 'Başka bir deneme yöneticisinin onayı bekleniyor.') +
            '</p>'
          : form(
              c,
              path,
              domain + hidden('proposal', p.id) + button(tr('Confirm new deadline', 'Yeni bitişi onayla'), 'confirm'),
              user
            )) +
        '</section>'
    )
    .join('');
  return (
    '<h2>' +
    tr('Trial corrections', 'Deneme düzeltmeleri') +
    '</h2><p>' +
    tr(
      'Both managers must verify within five minutes. The original maximum is fixed.',
      'İki yönetici de son beş dakika içinde kimliğini doğrulamalıdır. İlk üst sınır sabittir.'
    ) +
    '</p>' +
    votes +
    issue
  );
}
function detail(c: Context, store: Store, user: Actor, row: Term, zone: string, manager: boolean) {
  check(allowed(store, user, row), 403);
  const tr = t(c),
    { db, now } = store;
  const audit = db.get<{ reason: string; at: number; previous: number; deadline: number }>(
    `SELECT p.reason,d.at,p.previous,p.deadline FROM term_decision d
   JOIN term_proposal p ON p.id=d.proposal WHERE d.domain=? ORDER BY d.version DESC LIMIT 1`,
    [row.domain]
  );
  const owner = user.portal === 'management' && user.id === row.owner;
  let actions = '';
  if (user.portal === 'management' && row.retired === null) {
    const team = teamRole(store, row.domain, user.id, 'admin')
      ? link(c, '/team?domain=' + row.domain, tr('Manage team', 'Ekibi yönet'))
      : '';
    actions =
      '<div>' +
      team +
      link(c, '/billing?domain=' + row.domain + '&zone=' + zone, tr('Plans and billing', 'Paket ve faturalama')) +
      '</div>';
  } else if (user.roles.includes('finance') && store.person(user.email)?.financeDomains?.includes(row.domain)) {
    actions = link(c, '/billing?domain=' + row.domain, tr('Review billing', 'Faturalamayı incele'));
  }
  let html = `<div class="work-toolbar">${back(c, zone)}${actions}</div>` + overview(c, row, zone, now);
  let dates = `<dl class="work-facts">
    <div><dt>${tr('Trial started', 'Deneme başlangıcı')}</dt><dd>${instant(c, row.originT, zone)}</dd></div>
    <div><dt>${tr('Latest permitted trial end', 'Denemenin uzatılabileceği son tarih')}</dt><dd>${instant(c, row.hardEnd, zone)}</dd></div>
    <div><dt>${tr('Trial deadline', 'Deneme bitişi')} · v${row.version}</dt><dd>${instant(c, row.effectiveEnd, zone)}</dd></div>
    ${row.until !== row.effectiveEnd ? `<div><dt>${tr('Service ends', 'Hizmet bitişi')}</dt><dd>${instant(c, row.until, zone)}</dd></div>` : ''}
    </dl>`;
  if (audit && (manager || user.portal === 'management'))
    dates +=
      '<section><h2>' +
      tr('Last adjustment', 'Son düzeltme') +
      '</h2>' +
      instant(c, audit.at, zone) +
      '<p>' +
      esc(audit.reason) +
      '</p>' +
      instant(c, audit.previous, zone) +
      ' → ' +
      instant(c, audit.deadline, zone) +
      '</section>';
  if (user.id === row.owner) {
    const reminders = db.all<{ at: number; reference: string }>(
      "SELECT at,reference FROM term_notice WHERE domain=? AND owner=? AND reference LIKE 'days/%' ORDER BY at DESC LIMIT 3",
      [row.domain, row.owner]
    );
    if (reminders.length)
      dates +=
        '<section><h2>' +
        tr('Service term reminders', 'Hizmet süresi hatırlatmaları') +
        '</h2>' +
        reminders
          .map(
            (r) =>
              '<p>' +
              esc(r.reference.split('/').at(-1)!) +
              ' ' +
              tr('days before expiry', 'gün kala') +
              ' · ' +
              instant(c, r.at, zone) +
              '</p>'
          )
          .join('') +
        '</section>';
  }
  const timeline = `<details class="work-more"${manager || (audit && user.portal === 'management') ? ' open' : ''}><summary>${tr('Term details and changes', 'Süre ayrıntıları ve değişiklikler')}</summary>${dates}</details>`;
  if (row.retired !== null)
    return (
      html +
      timeline +
      (user.id === row.owner || user.roles.includes('review')
        ? link(c, '/retirement?domain=' + row.domain, tr('Closure receipt', 'Kapanış makbuzu'))
        : '')
    );
  const usage = seats(store, row.domain);
  const totals = db.get<{ subscriptions: number; sources: number }>(
    `WITH live AS MATERIALIZED(
  SELECT p.id page,i.binding FROM pages p JOIN page_identity i ON p.id=i.page WHERE p.domain=? AND p.owner=? AND p.state='active')
  SELECT (SELECT count(*) FROM live JOIN enrollment USING(page,binding) WHERE withdrawn IS NULL) subscriptions,
  (SELECT count(*) FROM live JOIN source_registration r USING(page,binding) JOIN service s ON s.page=r.page AND s.publicKey=r.key
  WHERE s.retiredAt IS NULL AND r.suspended=0 AND r.starts<=? AND (r.ends IS NULL OR r.ends>?)) sources`,
    [row.domain, row.owner, now, now]
  )!;
  const pages = db.all<{ id: string; host: string; verified: number; dirty: number; services: number }>(
    `SELECT id,host,verified,dirty,json_array_length(settings,'$.services') services
     FROM pages WHERE domain=? AND owner=? AND state='active' ORDER BY host LIMIT 10`,
    [row.domain, row.owner]
  );
  const expired = row.until <= now;
  if (expired)
    html += `<p class="work-notice">${tr(
      'Contact support about renewal. Existing public pages depend on current proof for at most 24 further hours.',
      'Yenileme için destekle iletişime geçin. Doğrulaması güncel olan sayfalar en fazla 24 saat daha yayında kalabilir.'
    )}</p>`;
  else if (row.until - now <= 7 * day && user.portal === 'management')
    html += `<p class="work-notice">${tr('Access ends within seven days. There is no automatic renewal.', 'Hizmet süresi yedi gün içinde doluyor. Otomatik yenileme yapılmaz.')} ${link(c, '/billing?domain=' + row.domain + '&zone=' + zone, tr('Review plan', 'Paketi incele'))}</p>`;
  const waiting =
    owner && !expired && !pages.length
      ? db.get<{ id: string }>(
          `SELECT id FROM admission_workspace
      WHERE domain=? AND owner=? AND ready<=? ORDER BY ready DESC,id LIMIT 1`,
          [row.domain, row.owner, now]
        )
      : undefined;
  const destinations = pages
    .map((p) => {
      const valid = authorized(store, p) && p.verified <= now;
      const status =
        now >= row.until + day
          ? tr('Publication ended', 'Yayın sona erdi')
          : !valid
            ? tr('Check domain verification', 'Alan adı doğrulamasını kontrol edin')
            : p.dirty
              ? tr('Publication pending', 'Yayın bekliyor')
              : expired
                ? tr('Temporary access', 'Geçici erişim')
                : tr('Domain verified', 'Alan adı doğrulandı');
      return `<li class="work-row"><div><strong>${esc(p.host)}</strong>
       <small>${p.services} ${tr(p.services === 1 ? 'service' : 'services', 'hizmet')} · ${status}</small></div>
       ${
         owner
           ? `<div class="work-actions">
          ${user.monitored && valid && !expired ? link(c, '/sources?id=' + encodeURIComponent(p.id), tr('Monitoring', 'İzleme')) : ''}
          ${link(c, '/settings?id=' + encodeURIComponent(p.id), tr('Page settings', 'Sayfa ayarları'))}
          ${link(c, '/page?id=' + encodeURIComponent(p.id), tr('Manage page', 'Sayfayı yönet'), true)}</div>`
           : ''
       }</li>`;
    })
    .join('');
  html +=
    `<section class="work-panel"><h2>${tr('Status pages', 'Durum sayfaları')}</h2>
      ${
        destinations
          ? `<ul class="work-rows">${destinations}</ul>`
          : `<p>${tr('There are no active pages on this platform.', 'Bu platformda henüz etkin durum sayfası yok.')}</p>
       ${
         waiting
           ? link(
               c,
               '/applications/workspace?id=' + encodeURIComponent(waiting.id),
               tr('Continue setup', 'Kuruluma devam et'),
               true
             )
           : owner && !expired
             ? link(c, '/applications', tr('Check applications', 'Başvuruları kontrol et'))
             : ''
       }`
      }
    </section>
    <section class="work-panel"><h2>${tr('Usage', 'Kullanım')}</h2>
      <div class="work-meters">
      ${meter(
        tr('Team members', 'Ekip üyeleri'),
        usage.used + usage.reserved,
        usage.limit,
        (usage.reserved ? usage.reserved + tr(' reserved. ', ' davet için ayrıldı. ') : '') +
          (row.pool.startsWith('org/') ? tr('Shared across your organization.', 'Kuruluş genelinde paylaşılır.') : '')
      )}
      ${meter(tr('Subscribers', 'Aboneler'), totals.subscriptions, PLANS[row.plan].subscribers)}</div>
      <p>${tr('Monitoring sources registered on this platform', 'Platformdaki izleme kaynağı sayısı')} · <strong>${totals.sources}</strong></p>
    </section>` + timeline;
  if (manager) html += approvals(c, store, user, row, zone);
  if (owner)
    html += `<div class="work-actions">
       ${link(c, '/support?for=' + row.domain, tr('Get support', 'Destek al'))}
       ${link(c, pages.length === 1 ? '/migration?id=' + encodeURIComponent(pages[0]!.id) : '/migration', tr('Data transfer', 'Veri aktarımı'))}
       </div><details class="work-more"><summary>${tr('Close this platform', 'Platformu kapatma')}</summary>
       <p>${tr('Check the consequences and requirements before requesting closure.', 'Kapatma talebi oluşturmadan önce etkilerini ve gereken onayları inceleyin.')}</p>
       ${link(c, '/retirement?domain=' + row.domain, tr('Review closure', 'Kapanış adımlarını incele'))}</details>`;
  return html;
}
export function portfolioRoutes(management: Hono, admin: Hono, store: Store) {
  for (const portal of ['management', 'admin'] as const) {
    const app = portal === 'admin' ? admin : management;
    app.get(path, (c) => {
      const user = account(c, store, portal),
        manager = authority(user),
        zone = c.req.query('zone') ?? c.get('displayZone') ?? 'Europe/Istanbul';
      check(zones.includes(zone));
      const domain = c.req.query('domain');
      const main = domain ? detail(c, store, user, term(store, domain), zone, manager) : list(c, store, user, zone);
      return c.html(page(c, portal, domain || t(c)('Platform portfolio', 'Platform portföyü'), main, user));
    });
  }
  admin.post(path, async (c) => {
    account(c, store, 'admin');
    const f = await body(c, 4096),
      user = account(c, store, 'admin', f);
    check(authority(user), 403);
    store.limit('term', user.id, 30, minute);
    const domain = field(f, 'domain'),
      action = field(f, 'action'),
      zone = field(f, 'zone') || 'Europe/Istanbul';
    check(zones.includes(zone));
    check(action === 'confirm' || action === 'propose');
    if (action === 'confirm') confirmTerm(store, user, domain, field(f, 'proposal'));
    else
      try {
        const value = field(f, 'deadline');
        check(
          /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/u.test(value) &&
            Number.isFinite(Date.parse(value)) &&
            new Date(value).toISOString() === value
        );
        propose(store, user, domain, Number(field(f, 'version')), Date.parse(value), field(f, 'reason'));
      } catch (error) {
        if (!(error instanceof AppError) || error.status !== 422) throw error;
        const row = term(store, domain),
          tr = t(c);
        check(Number(field(f, 'version')) === row.version, 409);
        return c.html(
          page(
            c,
            'admin',
            tr('Review the trial correction', 'Deneme düzeltmesini inceleyin'),
            '<p role="alert" tabindex="-1" autofocus>' +
              tr(
                'Enter a future UTC time through the original maximum using YYYY-MM-DDTHH:mm:ss.sssZ and a reason of 5–240 characters.',
                'İlk üst sınırı geçmeyen ileri bir UTC zamanını YYYY-MM-DDTHH:mm:ss.sssZ biçiminde ve 5–240 karakterlik bir neden girin.'
              ) +
              '</p><h2>' +
              esc(row.domain) +
              '</h2>' +
              instant(c, row.hardEnd, zone) +
              approvals(c, store, user, row, zone, f),
            user
          ),
          422
        );
      }
    return c.redirect(url(c, path + '?domain=' + encodeURIComponent(domain) + '&zone=' + zone), 303);
  });
}
