import { AppError } from '../../lib/errors.ts';
import type { Hono, Context } from 'hono';
import { PLANS } from '../../domain/plans.ts';
import { escapeHtml as esc } from '../../web/html.ts';
import {
  account,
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
import { teamRole, seats } from '../team/authority.ts';
import { confirmTerm, propose, selection, term, type Proposal, type Term } from './deadlines.ts';

export function instant(c: Context, at: number, zone: string) {
  const local = new Intl.DateTimeFormat(t(c)('en-GB', 'tr-TR'), {
    dateStyle: 'medium',
    timeStyle: 'long',
    timeZone: zone,
  }).format(at);
  const iso = new Date(at).toISOString();
  return '<time datetime="' + iso + '">' + esc(local) + ' · ' + esc(zone) + '</time> <small class="utc-reference">' + iso + ' · UTC</small>';
}
const zones = ['Europe/Istanbul', 'Europe/London', 'America/New_York', 'Asia/Tokyo', 'UTC'];
function authority(user: Actor) {
  const manager = user.portal === 'admin' && user.roles.includes('terms');
  check(manager || user.portal === 'management' || user.roles.includes('operations'), 403);
  return manager;
}
function allowed(store: Store, user: Actor, row: Term) {
  return user.portal === 'admin' || user.id === row.owner || teamRole(store, row.domain, user.id, 'billing');
}
const path = '/portfolio';
function summary(c: Context, row: Term, now: number, zone: string) {
  const tr = t(c);
  let state = tr('Trial', 'Deneme');
  if (row.benefit === 'sponsor') state = tr('Sponsored', 'Sponsorlu');
  if (row.benefit === 'days') state = tr('Campaign days', 'Kampanya günleri');
  if (row.retired !== null) state = tr('Closed', 'Kapalı');
  else if (row.until <= now) state = tr('Expired', 'Süresi doldu');
  const hours = row.retired === null ? Math.max(0, Math.ceil((row.until - now) / 3600000)) : 0;
  return (
    '<p>' +
    PLANS[row.plan].name +
    ' · ' +
    state +
    ' · ' +
    hours +
    ' ' +
    tr('hours remaining', 'saat kaldı') +
    '</p>' +
    instant(c, row.until, zone)
  );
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
  const restriction = customer
    ? `AND p.domain IN (SELECT domain FROM platforms WHERE owner=? UNION SELECT g.domain FROM team_grant g JOIN platform_term scoped USING(domain) WHERE g.role='billing' AND g.principal=? AND g.page='' AND scoped.retired IS NULL)`
    : '';
  const now = store.now;
  const params = filter === 'soon' ? [now, now + 7 * day] : filter === 'active' || filter === 'expired' ? [now] : [];
  const rows = store.db.all<Term>(
    selection +
      ` WHERE (p.until,p.domain)>(?,?) ${restriction} AND ${conditions[filter as keyof typeof conditions]}
 ORDER BY p.until,p.domain LIMIT 26`,
    [Number(deadline), domain!, ...(customer ? [user.id, user.id] : []), ...params]
  );
  const address = path + '?zone=' + zone + '&filter=';
  const controls =
    '<form method="get" class="portfolio-controls">' +
    hidden('lang', tr('en', 'tr')) +
    '<label>' +
    tr('Show', 'Göster') +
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
    .map(
      (row) =>
        '<section><h2>' +
        link(c, path + '?domain=' + row.domain + '&zone=' + zone, row.domain) +
        '</h2>' +
        summary(c, row, now, zone) +
        '</section>'
    )
    .join('');
  const next =
    rows.length > 25
      ? link(c, address + filter + '&after=' + rows[24]!.until + '/' + rows[24]!.domain, tr('Next', 'Sonraki'))
      : '';
  if (content) return controls + content + next;
  const reset = filter !== 'all' || !!domain || Number(deadline) > 0;
  const action = reset
    ? link(c, address + 'all', tr('Show all platforms', 'Tüm platformları göster'))
    : customer ? link(c, '/team', tr('Check team access', 'Ekip erişimini kontrol et')) : '';
  return controls + '<div class="empty-panel">' + tr('No matching platforms.', 'Eşleşen platform yok.') + ' ' + action + '</div>';
}

function approvals(c: Context, store: Store, user: Actor, row: Term, zone: string, draft?: URLSearchParams) {
  const tr = t(c);
  if (row.benefit || row.retired !== null || row.until <= store.now) return '';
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
  let html =
    link(c, path + '?zone=' + zone, tr('All platforms', 'Tüm platformlar')) +
    '<section><h2>' +
    esc(row.domain) +
    '</h2>' +
    summary(c, row, now, zone) +
    '<p>' +
    tr('Trial started', 'Deneme başlangıcı') +
    '</p>' +
    instant(c, row.originT, zone) +
    '<p>' +
    tr('Original maximum', 'İlk üst sınır') +
    '</p>' +
    instant(c, row.hardEnd, zone) +
    '<p>' +
    tr('Trial deadline', 'Deneme bitişi') +
    ' · v' +
    row.version +
    '</p>' +
    instant(c, row.effectiveEnd, zone) +
    '<p>' +
    tr('Campaign', 'Kampanya') +
    ' · ' +
    (row.benefit === 'percent'
      ? tr('Discount quote', 'İndirim teklifi')
      : row.benefit === 'sponsor'
        ? tr('Sponsored', 'Sponsorlu')
        : row.benefit
          ? tr('Extra service days', 'Ek hizmet günleri')
          : '—') +
    '</p>' +
    '<p>' +
    (row.retired === null && user.portal === 'management'
      ? link(
          c,
          '/billing?domain=' + row.domain,
          row.plan === 'scale' && row.owner === user.id
            ? tr('Plans and free access codes', 'Paketler ve ücretsiz kullanım kodları')
            : tr('Plan and billing', 'Paket ve faturalama')
        )
      : tr('No payment scheduled.', 'Planlanmış ödeme yok.')) +
    '</p>' +
    (row.retired === null && user.portal === 'management' && teamRole(store, row.domain, user.id, 'admin')
      ? link(c, '/team?domain=' + encodeURIComponent(row.domain), tr('Manage team', 'Ekibi yönet'))
      : '') +
    '</section>';
  if (audit && (manager || user.portal === 'management'))
    html +=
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
      html +=
        '<section><h2>' +
        tr('Trial reminders', 'Deneme hatırlatmaları') +
        '</h2>' +
        reminders
          .map(
            (r) =>
              '<p>' +
              esc(r.reference.slice(5)) +
              ' ' +
              tr('days before expiry', 'gün kala') +
              ' · ' +
              instant(c, r.at, zone) +
              '</p>'
          )
          .join('') +
        '</section>';
  }
  if (row.retired !== null)
    return (
      html +
      (user.id === row.owner || user.roles.includes('review')
        ? link(c, '/retirement?domain=' + row.domain, tr('Closure receipt', 'Kapanış makbuzu'))
        : '')
    );
  const usage = seats(store, row.domain);
  const totals = db.get<{ subscriptions: number; sources: number }>(
    `WITH live AS MATERIALIZED(
  SELECT p.id page,i.binding FROM pages p JOIN page_identity i ON p.id=i.page WHERE p.domain=? AND p.state='active')
  SELECT (SELECT count(*) FROM live JOIN enrollment USING(page,binding) WHERE withdrawn IS NULL) subscriptions,
  (SELECT count(*) FROM live JOIN source_registration r USING(page,binding) JOIN service s ON s.page=r.page AND s.publicKey=r.key
  WHERE s.retiredAt IS NULL AND r.suspended=0 AND r.starts<=? AND (r.ends IS NULL OR r.ends>?)) sources`,
    [row.domain, now, now]
  )!;
  const pages = db.all<{ host: string; verified: number; dirty: number }>(
    `SELECT host,verified,dirty FROM pages WHERE domain=? AND state='active' ORDER BY host LIMIT 10`,
    [row.domain]
  );
  html +=
    '<section><h2>' +
    tr('Capacity and publication', 'Kapasite ve yayın') +
    '</h2><p>' +
    tr('Shared seats in use', 'Kullanılan ortak koltuklar') +
    ' · ' +
    usage.used +
    ' / ' +
    usage.limit +
    ' · ' +
    usage.reserved +
    ' ' +
    tr('reserved', 'ayrıldı') +
    '</p><p>' +
    tr('Subscribers on this platform', 'Bu platformdaki aboneler') +
    ' · ' +
    totals.subscriptions +
    ' / ' +
    PLANS[row.plan].subscribers +
    '</p><p>' +
    tr('Current source registrations', 'Güncel kaynak kayıtları') +
    ' · ' +
    totals.sources +
    '</p>' +
    pages
      .map(
        (p) =>
          '<p>' +
          esc(p.host) +
          ' · ' +
          (!store.config.hosts?.includes(p.host) ||
          p.verified > now ||
          p.verified + day <= now ||
          now >= row.until + day
            ? tr('Proof required or publication ended', 'Doğrulama gerekli veya yayın sona erdi')
            : p.dirty
              ? tr('Publication pending', 'Yayın bekliyor')
              : tr('Verified', 'Doğrulandı')) +
          '</p>'
      )
      .join('') +
    '</section>';
  if (row.until <= now)
    html +=
      '<p>' +
      tr(
        'Contact support about renewal. Existing public pages depend on current proof for at most 24 further hours.',
        'Yenileme için destekle iletişime geçin. Mevcut açık sayfalar geçerli kanıtla en fazla 24 saat daha yayınlanır.'
      ) +
      '</p>';
  if (manager) html += approvals(c, store, user, row, zone);
  if (user.id === row.owner)
    html +=
      '<div class="row">' +
      link(c, '/support', tr('Get help', 'Destek al')) +
      link(c, '/migration', tr('Export data', 'Veri aktar')) +
      link(c, '/retirement?domain=' + row.domain, tr('Review closure', 'Kapanışı incele')) +
      '</div>';
  return html;
}
export function portfolioRoutes(management: Hono, admin: Hono, store: Store) {
  for (const portal of ['management', 'admin'] as const) {
    const app = portal === 'admin' ? admin : management;
    app.get(path, (c) => {
      const user = account(c, store, portal),
        manager = authority(user),
        zone = c.req.query('zone') ?? 'Europe/Istanbul';
      check(zones.includes(zone));
      const domain = c.req.query('domain');
      const main = domain ? detail(c, store, user, term(store, domain), zone, manager) : list(c, store, user, zone);
      return c.html(page(c, portal, t(c)('Platform portfolio', 'Platform portföyü'), main, user));
    });
  }
  admin.post(path, async (c) => {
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
