import { history, receipt } from './statements.ts';
import { costHistory, resources } from './resources.ts';
import { quoteView, rights } from './quotes.ts';
import type { Context, Hono } from 'hono';
import { PLANS } from '../../domain/plans.ts';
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
  const rows = store.db.all<{ domain: string }>(
    `WITH scope AS (${
      admin
        ? 'SELECT DISTINCT value domain FROM json_each(?)'
        : "SELECT domain FROM platforms WHERE owner=? UNION SELECT domain FROM team_grant WHERE principal=? AND role='billing' AND page=''"
    })
 SELECT domain FROM scope s WHERE domain>? AND EXISTS(SELECT 1 FROM platform_term t
 WHERE t.domain=s.domain ${admin ? '' : 'AND t.retired IS NULL'}) ORDER BY domain LIMIT 26`,
    admin ? [JSON.stringify(financeDomains(store, user)), after] : [user.id, user.id, after]
  );
  if (!rows.length) return '<p>' + tr('No platforms in this view.', 'Bu görünümde platform yok.') + '</p>';
  return (
    rows
      .slice(0, 25)
      .map((r) => '<p>' + link(c, destination(r.domain), r.domain) + '</p>')
      .join('') + (rows.length > 25 ? link(c, path + '?after=' + rows[24]!.domain, tr('Next', 'Sonraki')) : '')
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
  const submit = (fields: string) => form(c, path, hidden('domain', domain) + fields, user);
  const current = active(store, domain);
  let result =
    '<section><h2>' +
    esc(domain) +
    ' · ' +
    PLANS[row.plan].name +
    '</h2><p>' +
    (current ? tr('Sponsored · USD 0.00', 'Sponsorlu · 0,00 USD') : tr('Service term', 'Hizmet süresi')) +
    ' · ' +
    (row.until <= store.now ? tr('Expired', 'Süresi doldu') : tr('Until', 'Bitiş')) +
    ' ' +
    utc(row.until) +
    '</p><p>' +
    tr('No payment scheduled. No automatic renewal.', 'Planlanmış ödeme yok. Otomatik yenileme yok.') +
    '</p>';
  if (current) {
    result += '<p>' + tr('Review', 'Gözden geçirme') + ' · ' + utc(current.review) + '</p>';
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
  result +=
    '<section><h2>' +
    tr('Free Scale access', 'Ücretsiz Scale erişimi') +
    '</h2><p>' +
    tr('Sign in again if five minutes have passed.', 'Girişinizden itibaren beş dakika geçtiyse tekrar giriş yapın.') +
    '</p>';
  if (owner)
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
        '</p>' +
        submit(
          hidden('offer', item.id) +
            confirmAction(c, tr('Revoke unused coupon', 'Kullanılmamış kuponu iptal et'), 'revoke', true)
        );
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
              draft?.get('days')?.slice(0, 3) ?? String(Math.max(365, minDays)),
              `type="number" min="${minDays}" max="730" required`
            ) +
            button(tr('Issue one coupon', 'Tek kullanımlık kupon oluştur'), 'issue')
        );
  }
  return result + '</section>' + details;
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
      c.header('Content-Disposition', 'attachment; filename="statement.json"');
      c.header('Cache-Control', 'private, no-store');
      return c.json(doc);
    });
    app.get(path, (c) => {
      const user = account(c, store, portal),
        tr = t(c),
        domain = c.req.query('domain');
      const content = domain
        ? controls(c, store, user, access(store, user, domain)) + link(c, path, tr('All platforms', 'Tüm platformlar'))
        : list(c, store, user);
      return c.html(page(c, portal, tr('Plans and billing', 'Paket ve faturalama'), content, user));
    });
    app.post(path, async (c) => {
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
      const back = link(c, destination(domain), tr('Back to plan', 'Pakete dön'));
      try {
        const result = sponsor(store, user, f);
        if (!result) return c.redirect(url(c, destination(domain)), 303);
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
                result.code +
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
        const preview =
          '<section><h2>' +
          esc(domain) +
          ' · Scale · ' +
          tr('USD 0.00', '0,00 USD') +
          '</h2>' +
          rights(c, JSON.parse(o.terms)) +
          '<p>' +
          tr('Free from confirmation through', 'Onaydan itibaren ücretsiz kullanım bitişi') +
          ' ' +
          utc(o.deadline) +
          '</p><p>' +
          tr('No payment scheduled. No automatic renewal.', 'Planlanmış ödeme yok. Otomatik yenileme yok.') +
          '</p><p>' +
          tr('Confirm before', 'Son onay zamanı') +
          ' ' +
          utc(Math.min(o.expires, at + 5 * minute, user.issued + 5 * minute)) +
          '</p>' +
          form(
            c,
            path,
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
        const reason =
          action === 'review' || action === 'resolve'
            ? e.status === 409
              ? tr('This review has changed. Check the current record.', 'İnceleme değişti. Güncel kaydı kontrol edin.')
              : tr('Check the internal reference format.', 'Dahili referans biçimini kontrol edin.')
            : action === 'cost'
              ? tr(
                  'Check the amounts and the latest estimate before submitting again.',
                  'Yeniden göndermeden önce tutarları ve son tahmini kontrol edin.'
                )
              : e.status === 409
                ? tr(
                    'The offer has changed or expired. Review your plan before retrying.',
                    'Teklif değişti veya süresi doldu. Yeniden denemeden önce paketi inceleyin.'
                  )
                : tr(
                    'Check the coupon, platform or funding details.',
                    'Kuponu, platformu veya bütçe bilgilerini kontrol edin.'
                  );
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
