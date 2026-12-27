import { history, receipt, money, queueAttention } from './statements.ts';
import { costHistory, resources } from './resources.ts';
import { quoteView, rights } from './quotes.ts';
import type { Context, Hono } from 'hono';
import { freshActor } from '../accounts/sessions.ts';
import {
  preserveZone,
  views,
  destinationRow,
  instant,
  localDeadline,
  remaining,
  termZone,
} from '../management-ui.ts';
import { PLANS, type Plan } from '../../domain/plans.ts';
import { randomToken } from '../../lib/crypto.ts';
import { AppError } from '../../lib/errors.ts';
import { escapeHtml as esc } from '../../web/html.ts';
import {
  account,
  body,
  button,
  check,
  confirmAction,
  day,
  field,
  form,
  hidden,
  input,
  ip,
  link,
  minute,
  page,
  t,
  url,
  type Actor,
  type Store,
} from '../core.ts';
import { access, active, authorityStamp, financeDomains, pending, sponsor, type Access } from './sponsor.ts';
const path = '/billing';

const destination = (domain: string) => path + '?domain=' + encodeURIComponent(domain);
const utc = (at: number) => new Date(at).toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
function list(c: Context, store: Store, user: Actor) {
  const tr = t(c),
    after = c.req.query('after') ?? '';
  check(/^[a-z0-9.-]{0,238}$/u.test(after));
  const admin = user.portal === 'admin';
  if (admin) check(user.roles.includes('finance'), 403);
  const queue = c.req.query('queue') ?? 'all';
  check(queue === 'all' || (admin && ['review', 'terms'].includes(queue)), 403);
  const menu = admin
    ? views(c, tr('Billing queues', 'Faturalama listeleri'), [
        [path, tr('All platforms', 'Tüm platformlar'), queue === 'all'],
        [path + '?queue=review', tr('Finance review', 'Finans incelemesi'), queue === 'review'],
        [
          path + '?queue=terms',
          tr('Due within 14 days or expired', '14 gün içinde bitecek veya süresi dolmuş'),
          queue === 'terms',
        ],
        ['/applications', tr('Transfer approvals', 'Havale onayları'), false],
      ])
    : '';
  const rows = store.db.all<{ domain: string; plan: Plan; attention: number; until: number; retired: number | null }>(
    `WITH scope AS (${
      admin
        ? 'SELECT DISTINCT value domain FROM json_each(?)'
        : "SELECT domain FROM platforms WHERE owner=? UNION SELECT domain FROM team_grant WHERE principal=? AND role='billing' AND page=''"
    })
 SELECT s.domain,p.plan,p.until,t.retired,${admin ? queueAttention : '0'} attention FROM scope s JOIN platform_term t USING(domain) JOIN platforms p USING(domain)
 WHERE s.domain>? ${admin ? '' : 'AND t.retired IS NULL'} ${queue === 'review' ? 'AND attention' : queue === 'terms' ? 'AND t.retired IS NULL AND p.until<=?' : ''} ORDER BY s.domain LIMIT 26`,
    admin
      ? [JSON.stringify(financeDomains(store, user)), after, ...(queue === 'terms' ? [store.now + 14 * day] : [])]
      : [user.id, user.id, after]
  );
  function termLabel(row: (typeof rows)[number]) {
    if (row.retired !== null) return tr('Retired', 'Kapatıldı');
    if (row.until > store.now + 14 * day) return '';
    return tr('Term review', 'Dönem incelemesi') + ' · ' + utc(row.until);
  }
  if (!rows.length) {
    if (after) return menu + link(c, path + '?queue=' + queue, tr('Back to first page', 'İlk sayfaya dön'));
    if (admin)
      return menu + '<p class="empty-panel">' + tr('No platforms in this view.', 'Bu görünümde platform yok.') + '</p>';
    return (
      '<section><h2>' +
      tr('When will my plan appear?', 'Paketim ne zaman görünür?') +
      '</h2><p>' +
      tr(
        'Plans appear when a workspace is ready. Only the owner and team members with billing access can view them.',
        'Çalışma alanı hazır olduğunda paketi hesap sahibi ve faturalama yetkisi olan ekip üyeleri görebilir.'
      ) +
      '</p>' +
      link(c, '/applications', tr('View applications', 'Başvuruları aç')) +
      '</section>'
    );
  }
  if (!admin)
    return `<p class="lead">${tr('Choose a platform to view usage and any free access options. No payment will be taken.', 'Kullanımı ve varsa ücretsiz erişim seçeneklerini görmek için platform seçin. Ödeme alınmaz.')}</p>
    <ul class="work-list">${rows
      .slice(0, 25)
      .map((r) =>
        destinationRow(
          c,
          destination(r.domain) + '&zone=' + termZone(c),
          r.domain,
          PLANS[r.plan].name +
            ' · ' +
            remaining(c, r.until, store.now) +
            ' · ' +
            localDeadline(c, r.until, termZone(c)) +
            ' · ' +
            termZone(c),
          tr('View plan', 'Paketi incele')
        )
      )
      .join('')}</ul>
    ${rows.length > 25 ? link(c, path + '?zone=' + termZone(c) + '&after=' + rows[24]!.domain, tr('Next', 'Sonraki')) : ''}`;
  return (
    menu +
    '<p class="lead">' +
    tr(
      'Select a platform to review its plan, free access and statements.',
      'Paket, ücretsiz kullanım ve hesap özetini incelemek için bir platform seçin.'
    ) +
    '</p><ul class="work-list">' +
    rows
      .slice(0, 25)
      .map((r) => {
        const info = [PLANS[r.plan].name, r.attention && tr('Review required', 'İnceleme gerekiyor'), termLabel(r)]
          .filter(Boolean)
          .join(' · ');
        return destinationRow(c, destination(r.domain), r.domain, info, tr('View plan', 'Paketi incele'));
      })
      .join('') +
    '</ul>' +
    (rows.length > 25
      ? link(c, path + '?queue=' + queue + '&after=' + rows[24]!.domain, tr('Next', 'Sonraki'))
      : '')
  );
}
function controls(c: Context, store: Store, user: Actor, scope: Access, draft?: URLSearchParams) {
  const tr = t(c),
    { row, owner, finance } = scope,
    domain = row.domain;
  if (row.retired !== null)
    return (
      '<h2>' +
      esc(domain) +
      ' · ' +
      tr('Retired', 'Kapatıldı') +
      '</h2>' +
      costHistory(c, store, scope, user) +
      history(c, store, user, scope, draft)
    );
  const submit = (fields: string) => form(c, preserveZone(c, path), hidden('domain', domain) + fields, user);
  const current = active(store, domain);
  const first = store.db.get<{ total: number; reference: string; owner: string; confirmed: number | null }>(
    `SELECT o.total,o.reference,o.owner,s.confirmed FROM admission_period p JOIN admission_order o USING(application)
       LEFT JOIN admission_settlement s USING(application) WHERE p.domain=?`,
    [domain]
  );
  const awaiting = first && first.total > 0 && first.confirmed === null;
  const pendingLabel = tr('Awaiting transfer confirmation', 'Havale onayı bekleniyor');
  let termKind = row.benefit ? tr('Campaign', 'Kampanya') : tr('Trial', 'Deneme');
  if (first) termKind = awaiting ? pendingLabel : tr('First month covered', 'İlk ay karşılandı');
  if (current) termKind = tr('Sponsored', 'Sponsorlu') + ' · ' + money(c, 0);
  let result =
    (finance
      ? ''
      : `<div class="work-toolbar">${link(c, path + '?zone=' + termZone(c), tr('← All platforms', '← Tüm platformlar'))}
     ${link(c, '/portfolio?domain=' + domain + '&zone=' + termZone(c), tr('Platform overview', 'Platform özeti'))}</div>`) +
    '<section class="work-panel plan-heading"><h2>' +
    esc(domain) +
    ' · ' +
    PLANS[row.plan].name +
    '</h2><p>' +
    termKind +
    ' · ' +
    (row.until <= store.now ? tr('Expired', 'Süresi doldu') : tr('Until', 'Bitiş')) +
    ' ' +
    (finance ? utc(row.until) : localDeadline(c, row.until, termZone(c)) + ' · ' + termZone(c)) +
    '</p><p class="work-notice">' +
    tr('No payment scheduled. No automatic renewal.', 'Planlanmış ödeme yok. Otomatik yenileme yok.') +
    '</p>';
  if (first && (finance || (owner && user.id === first.owner))) {
    const confirmed =
      first.total === 0 ? tr('100% coupon', '%100 indirim') : tr('Transfer confirmed', 'Havale onaylandı');
    result += `<p>${awaiting ? pendingLabel : confirmed} · ${money(c, first.total)} · <code>${esc(first.reference)}</code></p>`;
  }
  if (!current)
    result +=
      '<p>' +
      tr('Estimated monthly price before tax', 'Vergi hariç aylık fiyat tahmini') +
      ' · ' +
      (row.plan === 'scale' ? tr('From ', 'En az ') : '') +
      money(c, PLANS[row.plan].monthlyCents) +
      '</p>';
  if (row.until <= store.now)
    result +=
      '<p>' +
      tr('Contact support to review your next term.', 'Yeni dönem için destek ekibiyle görüşün.') +
      '</p>' +
      (finance ? '' : link(c, '/support?for=' + domain, tr('Get support', 'Destek al')));
  if (current) {
    result +=
      '<p>' +
      tr('Review', 'Gözden geçirme') +
      ' · ' +
      (finance ? utc(current.review) : instant(c, current.review, termZone(c))) +
      '</p>';
    if (current.stopped !== null)
      result += '<p>' + tr('End at expiry confirmed.', 'Dönem sonunda bitiş onaylandı.') + '</p>';
    else if (owner && row.until > store.now)
      result += submit(
        '<p>' +
          tr(
            'This cancels unused extension codes. Current access continues until the date above.',
            'Bu işlem kullanılmamış uzatma kodlarını iptal eder. Erişim yukarıdaki tarihe kadar sürer.'
          ) +
          '</p>' +
          hidden('offer', current.id) +
          confirmAction(c, tr('End at expiry', 'Dönem sonunda bitir'), 'stop', true)
      );
  }
  result += '</section>';
  const stamp = finance ? authorityStamp(store, user, row) : '';
  const details =
    quoteView(c, store, user, scope, stamp, draft) +
    resources(c, store, user, scope, draft) +
    history(c, store, user, scope, draft);
  if (row.plan !== 'scale' || (!owner && !finance)) return result + details;
  const campaign = !!store.db.get('SELECT 1 FROM grants WHERE domain=?', [domain]);
  result +=
    '<section class="work-panel"><h2>' +
    tr('Free Scale access', 'Ücretsiz Scale erişimi') +
    '</h2><p>' +
    (owner && !campaign
      ? tr(
          'Review the code issued for this platform. Access changes only when you confirm the new end date.',
          'Bu platform için verilen kodu girip yeni bitiş tarihini inceleyin. Değişiklik ancak onayınızla uygulanır.'
        ) + ' '
      : '') +
    tr('Sign in again if five minutes have passed.', 'Girişinizden itibaren beş dakika geçtiyse tekrar giriş yapın.') +
    '</p>';

  if (campaign)
    result +=
      '<p>' +
      tr('An existing campaign prevents sponsored access.', 'Mevcut kampanya sponsorlu erişimi engelliyor.') +
      '</p>';
  if (owner && !campaign)
    result += submit(
      input(
        'code',
        tr('Private coupon code', 'Özel kupon kodu'),
        '',
        'type="password" autocomplete="off" required maxlength="64"'
      ) + button(tr('Review coupon', 'Kuponu incele'), 'preview')
    );
  if (finance) {
    const minDays = Math.max(30, Math.floor((row.until - store.now) / day) + 1);
    const item = pending(store, domain);
    if (item)
      result +=
        '<p>' +
        esc(item.funding) +
        ' · ' +
        tr('Redeem by', 'Son kullanım') +
        ' ' +
        utc(item.expires) +
        ' · ' +
        tr('Current end', 'Mevcut bitiş') +
        ' ' +
        utc(item.previous) +
        ' · ' +
        tr('New end', 'Yeni bitiş') +
        ' ' +
        utc(item.deadline) +
        ' · ' +
        tr('Review', 'Gözden geçirme') +
        ' ' +
        utc(item.review) +
        '</p>' +
        submit(
          hidden('offer', item.id) +
            confirmAction(c, tr('Revoke unused coupon', 'Kullanılmamış kuponu iptal et'), 'revoke', true)
        );
    else if (campaign) return result + '</section>' + details;
    else if (minDays > 730)
      result += '<p>' + tr('Review closer to the end of this term.', 'Dönem sonuna yakın tekrar inceleyin.') + '</p>';
    else
      result +=
        '<p>' +
        tr(
          'The code expires in seven days. Service starts on confirmation and must extend the current end. Review 14 days before expiry.',
          'Kod yedi gün geçerlidir. Hizmet onayla başlar ve mevcut süreyi uzatmalıdır. Bitişten 14 gün önce gözden geçirin.'
        ) +
        '</p>' +
        submit(
          hidden('authority', stamp) +
            hidden('operation', randomToken(18)) +
            input(
              'funding',
              tr('Funding owner and budget reference', 'Bütçe sorumlusu ve referansı'),
              draft?.get('funding')?.slice(0, 100),
              'required minlength="3" maxlength="100"'
            ) +
            input(
              'days',
              tr('Days from issue', 'Düzenleme tarihinden itibaren gün'),
              draft?.get('days')?.slice(0, 3) ??
                String(Math.min(730, 365 + Math.max(0, Math.ceil((row.until - store.now) / day)))),
              `type="number" min="${minDays}" max="730" required`
            ) +
            button(tr('Issue one coupon', 'Tek kullanımlık kupon oluştur'), 'issue')
        );
  }
  return result + '</section>' + details;
}
function guidance(c: Context, action: string, status: number) {
  const tr = t(c);
  if (action === 'quote' || action === 'agree')
    return tr(
      'Check the latest estimate and the minimum price, then try again.',
      'Son tahmini ve alt fiyat sınırını kontrol edip yeniden deneyin.'
    );
  if (action === 'request')
    return tr(
      'Review current usage and term dates before requesting a change.',
      'Değişiklik istemeden önce kullanımı ve dönem tarihlerini gözden geçirin.'
    );
  if (action === 'issue' && status === 409)
    return tr(
      'Review the current term and any unused code. Revoke a lost code before replacing it.',
      'Mevcut süreyi ve kullanılmamış kodu kontrol edin. Kayıp kodu yenilemeden önce iptal edin.'
    );
  if (action === 'review' || action === 'resolve')
    return status === 409
      ? tr('This review has changed. Check the current record.', 'İnceleme değişti. Güncel kaydı kontrol edin.')
      : tr('Check the internal reference format.', 'Dahili referans biçimini kontrol edin.');
  if (action === 'cost')
    return tr(
      'Check the amounts and the latest estimate before submitting again.',
      'Yeniden göndermeden önce tutarları ve son tahmini kontrol edin.'
    );
  return status === 409
    ? tr(
        'The offer has changed or expired. Review your plan before retrying.',
        'Teklif değişti veya süresi doldu. Yeniden denemeden önce paketi inceleyin.'
      )
    : tr('Check the coupon, platform or funding details.', 'Kuponu, platformu veya bütçe bilgilerini kontrol edin.');
}
const fields: Record<string, string[]> = {
  quote: ['authority', 'operation', 'version', 'cents'],
  agree: ['quote'],
  issue: ['authority', 'funding', 'days', 'operation'],
  preview: ['code'],
  accept: ['offer', 'at', 'stamp'],
  revoke: ['offer'],
  stop: ['offer'],
  review: ['quote', 'version', 'note', 'assignment', 'issue'],
  resolve: ['quote', 'version', 'note', 'assignment', 'issue'],
  cost: ['stamp', 'request', 'hosting', 'supplier', 'target', 'storage', 'staff', 'support'],
  request: ['stamp', 'request', 'requested'],
};
export function billingRoutes(management: Hono, admin: Hono, store: Store) {
  for (const portal of ['admin', 'management'] as const) {
    const app = portal === 'admin' ? admin : management;
    app.get('/billing/statement', (c) => {
      const user = account(c, store, portal);
      const detail = access(store, user, c.req.query('domain') ?? '');
      const doc = receipt(store, detail, c.req.query('id') ?? '');
      if (detail.finance) freshActor(store, user);
      store.limit('statement', user.id, 20, 15 * minute);
      store.event(user.id, 'statement_download', doc.reference, 'commerce');
      c.header('Content-Disposition', 'attachment; filename="statement.json"');
      c.header('Cache-Control', 'private, no-store');
      return c.json(doc);
    });
    app.get(path, (c) => {
      const user = account(c, store, portal),
        tr = t(c),
        domain = c.req.query('domain');
      const content = domain
        ? controls(c, store, user, access(store, user, domain)) +
          (portal === 'admin' ? link(c, preserveZone(c, path), tr('All platforms', 'Tüm platformlar')) : '')
        : list(c, store, user);
      return c.html(page(c, portal, tr('Plans and billing', 'Paket ve faturalama'), content, user));
    });
    app.post(path, async (c) => {
      account(c, store, portal);
      const f = await body(c, 2048),
        user = account(c, store, portal, f),
        tr = t(c),
        domain = field(f, 'domain'),
        action = field(f, 'action');
      check(
        Object.hasOwn(fields, action) &&
          [...f.keys()].every((k) => ['action', 'csrf', 'domain', ...fields[action]!].includes(k)),
        400
      );
      store.limit('coupon', user.id, 20);
      store.limit('coupon-ip', ip(c), 80);
      const plan = preserveZone(c, destination(domain));
      const back = link(c, plan, tr('Back to plan', 'Pakete dön'));
      try {
        const result = sponsor(store, user, f);
        if (!result) return c.redirect(url(c, plan), 303);
        if (result.kind === 'issued')
          return c.html(
            page(
              c,
              portal,
              tr('Save this code now', 'Kodu şimdi kaydedin'),
              '<section><p>' +
                esc(domain) +
                ' · ' +
                esc(result.funding) +
                '</p><p>' +
                tr('Redeem by', 'Son kullanım') +
                ' · ' +
                utc(result.expires) +
                '</p><p>' +
                tr('Service through', 'Hizmet bitişi') +
                ' · ' +
                utc(result.deadline) +
                '</p><code>' +
                esc(result.code) +
                '</code><p>' +
                tr(
                  'Shown once. Share privately with the current owner. If lost, revoke it before issuing another.',
                  'Yalnızca bir kez gösterilir. Mevcut sahiple güvenli şekilde paylaşın. Kaybolursa yenisini oluşturmadan önce iptal edin.'
                ) +
                '</p></section>' +
                back,
              user
            ),
            201
          );
        const { o, at, stamp } = result;
        const dates = [
          [tr('Current end', 'Mevcut bitiş'), o.previous],
          [tr('New end of free access', 'Ücretsiz erişimin yeni bitişi'), o.deadline],
          [tr('Funding review', 'Bütçe incelemesi'), o.review],
          [tr('Confirm before', 'Son onay zamanı'), Math.min(o.expires, at + 5 * minute, user.issued + 5 * minute)],
        ] as const;
        const preview =
          `<section class="work-panel"><h2>${esc(domain)} · Scale · ${money(c, 0)}</h2>
          <p class="work-notice">${tr('No payment scheduled. No automatic renewal.', 'Planlanmış ödeme yok. Otomatik yenileme yok.')}</p>
          <dl class="work-facts">${dates.map(([label, time]) => `<div><dt>${label}</dt><dd>${instant(c, time, termZone(c))}</dd></div>`).join('')}</dl>
          <p>${tr('Free access starts when you confirm.', 'Ücretsiz erişim onayınızla başlar.')}</p>` +
          rights(c, JSON.parse(o.terms)) +
          form(
            c,
            preserveZone(c, path),
            hidden('domain', domain) +
              hidden('at', at) +
              hidden('offer', o.id) +
              hidden('stamp', stamp) +
              button(tr('Activate free access', 'Ücretsiz erişimi etkinleştir'), 'accept'),
            user
          ) +
          '</section>';
        return c.html(page(c, portal, tr('Confirm coupon', 'Kuponu onaylayın'), preview + back, user));
      } catch (e) {
        if (!(e instanceof AppError) || (e.status !== 422 && e.status !== 409)) throw e;
        const reason = guidance(c, action, e.status);
        return c.html(
          page(
            c,
            portal,
            tr('Review your plan', 'Paketi inceleyin'),
            '<p role="alert" tabindex="-1" autofocus>' +
              reason +
              '</p>' +
              controls(c, store, user, access(store, user, domain), f),
            user
          ),
          e.status
        );
      }
    });
  }
}
