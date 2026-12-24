import type { Hono, Context } from 'hono';
import { X509Certificate } from 'node:crypto';
import { AppError } from '../../lib/errors.ts';
import { randomToken } from '../../lib/crypto.ts';
import { escapeHtml as esc } from '../../web/html.ts';
import {
  account,
  body,
  button,
  confirmAction,
  reviewDomains,
  check,
  form,
  hidden,
  input,
  link,
  page,
  t,
  url,
  type Store,
  type Actor,
} from '../core.ts';
import { origin, acs, entity } from './federation.ts';
import { command } from './commands.ts';
import type { Binding, Download, Member } from './policy.ts';
export { restrictedReader } from './reader.ts';

const path = '/restricted';
function screen(c: Context, store: Store, a: Actor, draft?: URLSearchParams) {
  const admin = a.portal === 'admin',
    tr = t(c);
  function control(content: string, label: string, action: string, row?: { id: string; digest: string }) {
    return form(
      c,
      path,
      hidden('operation', randomToken(18)) +
        (row ? hidden('id', row.id) + hidden('digest', row.digest) : '') +
        content +
        (['revoke', 'hold', 'allow', 'approve'].includes(action)
          ? confirmAction(c, label, action)
          : button(label, action)),
      a
    );
  }
  const retained = (key: string, limit: number) => draft?.get(key)?.slice(0, limit) ?? '';
  function text(key: string, label: string, limit: number) {
    return input(key, label, retained(key, limit), 'required maxlength="' + limit + '"');
  }
  function area(key: string, label: string) {
    return (
      '<label>' +
      esc(label) +
      '<textarea name="' +
      key +
      '" required rows="4">' +
      esc(retained(key, 16000)) +
      '</textarea></label>'
    );
  }
  let html =
    '<p>' +
    tr(
      'Sign in again before a change. Reviews expire after five minutes.',
      'Değişiklikten önce yeniden giriş yapın. İnceleme süresi beş dakikadır.'
    ) +
    '</p>';
  if (draft)
    html =
      '<p role="alert" tabindex="-1" autofocus>' +
      tr(
        'Review your domain, metadata and content before submitting again. No changes were saved.',
        'Yeniden göndermeden önce alan adını, üst verileri ve içeriği kontrol edin. Değişiklikler kaydedilmedi.'
      ) +
      '</p>' +
      html;
  const entitled =
    !admin &&
    store.db.get(
      "SELECT 1 FROM platforms JOIN platform_term USING(domain) WHERE owner=? AND plan='scale' AND until>? AND retired IS NULL",
      [a.id, store.now]
    );
  if (!admin && !entitled)
    html +=
      '<p>' +
      tr(
        'An active Scale platform is required to create a restricted page.',
        'Kısıtlı sayfa oluşturmak için etkin bir Scale platformu gerekir.'
      ) +
      '</p>';
  if (entitled)
    html +=
      '<h2>' +
      tr('New or replacement Scale page', 'Yeni veya yenilenen Scale sayfası') +
      '</h2><p>' +
      tr(
        'Approval replaces existing access. Reissue every grant after a change. Use synthetic records only.',
        'Onay eski erişimi sonlandırır. İzinleri yeniden verin. Yalnızca sentetik kayıt kullanın.'
      ) +
      '</p>' +
      control(
        text('domain', tr('Verified domain', 'Doğrulanmış alan adı'), 238) +
          text('issuer', tr('SAML issuer URL (.invalid)', 'SAML sağlayıcı adresi (.invalid)'), 300) +
          text('entry', tr('Sign-in URL (.invalid)', 'Giriş adresi (.invalid)'), 300) +
          area('certificate', tr('Signing certificate (PEM)', 'İmza sertifikası (PEM)')) +
          text('evidence', tr('Privacy and metadata review SHA-256', 'Gizlilik ve üst veri incelemesi SHA-256'), 64) +
          text('title', tr('Private title', 'Özel başlık'), 140) +
          area('report', tr('Report', 'Rapor')) +
          area('attachment', tr('Plain text attachment', 'Düz metin eki')),
        tr('Submit for review', 'İncelemeye gönder'),
        'propose'
      );
  const cursor = c.req.query('after');
  check(!cursor || /^(pending|active)\/[0-9]{1,15}\/[a-zA-Z0-9_-]{24}$/u.test(cursor));
  const [state, at, key] = cursor?.split('/') ?? ['pending', '999999999999999', ''];
  const rows = store.db.all<Binding>(
    `SELECT b.* FROM restricted_binding b JOIN platforms p USING(domain,owner) JOIN platform_term t USING(domain,pool)
 WHERE (state='active' OR (state='pending' AND b.expires>?)) AND retired IS NULL AND until>? AND ((?=1 AND b.domain IN (SELECT value FROM json_each(?))) OR b.owner=?)
    AND (b.state,b.proposed,b.id)<(?,?,?) ORDER BY b.state DESC,b.proposed DESC,b.id DESC LIMIT 11`,
    [
      store.now,
      store.now,
      Number(admin),
      JSON.stringify(admin ? reviewDomains(store, a.email) : []),
      a.id,
      state!,
      Number(at),
      key!,
    ]
  );
  if (admin && !rows.length)
    html += '<p class="empty-panel">' +
      tr('No active or pending private pages in this view.', 'Bu görünümde etkin veya onay bekleyen özel sayfa yok.') +
      '</p>';
  for (const b of rows.slice(0, 10)) {
    const pending = b.state === 'pending';
    html +=
      '<section><h2>' +
      esc(b.domain) +
      ' · ' +
      (pending ? tr('Review', 'İnceleme') : tr('Active', 'Etkin')) +
      '</h2><p>' +
      esc(b.issuer) +
      ' · ' +
      esc(b.entry) +
      '</p><p>SHA-256 <code>' +
      new X509Certificate(b.certificate).fingerprint256 +
      '</code></p><p>' +
      tr('Evidence', 'Kanıt') +
      ' <code>' +
      esc(b.evidence) +
      '</code></p><p>SP <code>' +
      entity(b.id) +
      '</code> ACS <code>' +
      acs +
      '</code></p>';
    if (pending) {
      html +=
        '<p>' +
        tr('Verify control', 'Sahipliği doğrula') +
        ' · status.' +
        esc(b.domain) +
        ' <code>' +
        esc(b.proof) +
        '</code> · ' +
        new Date(b.expires).toISOString() +
        '</p>';
      if (admin && b.expires > store.now)
        html += control('', tr('Verify and approve', 'Doğrula ve onayla'), 'approve', b);
    } else if (!admin) {
      html +=
        '<p>' + tr('Audience sign-in', 'İzleyici girişi') + ' <code>' + origin + '/signin/' + b.id + '</code></p>';
      html += control(
        input('subject', tr('Persistent NameID', 'Kalıcı NameID')) +
          input('days', tr('Days of access', 'Erişim günü'), '1', 'type="number" min="1" max="90" required') +
          '<label>ufRole<select name="role"><option value="viewer">' +
          tr('Viewer', 'İzleyici') +
          '</option><option value="custodian">' +
          tr('Owner emergency hold only', 'Yalnızca sahip için acil durdurma') +
          '</option></select></label>',
        tr('Grant access', 'Erişim ver'),
        'grant',
        b
      );
      const grants = store.db.all<Member>(
        'SELECT * FROM restricted_grant WHERE binding=? AND revoked IS NULL AND expires>? LIMIT 100',
        [b.id, store.now]
      );
      for (const g of grants) {
        const ref = hidden('member', g.id);
        const tail = Array.from(store.open('restricted-member/' + g.id, g.reference))
          .slice(-4)
          .join('');
        html +=
          '<h3>' +
          (g.role === 'viewer' ? tr('Viewer', 'İzleyici') : tr('Emergency hold', 'Acil durdurma')) +
          ' · …' +
          esc(tail) +
          '</h3><p>' +
          esc(g.id) +
          ' · ' +
          new Date(g.expires).toISOString() +
          '</p>';
        if (g.role === 'viewer')
          html += control(
            ref + input('purpose', tr('Export purpose', 'Dışa aktarma amacı')),
            tr('Request one download', 'Tek indirme iste'),
            'request',
            b
          );
        html += control(ref, tr('Revoke access', 'Erişimi kaldır'), 'revoke', b);
      }
    } else {
      const exports = store.db.all<Download>(
        `SELECT e.* FROM restricted_export e JOIN restricted_grant g ON g.id=e.member WHERE g.binding=? AND e.reviewer IS NULL AND e.expires>? LIMIT 100`,
        [b.id, store.now]
      );
      for (const e of exports)
        html += control(
          '<p>' + esc(e.member) + ' · ' + esc(e.purpose) + ' · ' + new Date(e.expires).toISOString() + '</p>',
          tr('Allow one download', 'Tek indirmeye izin ver'),
          'allow',
          e
        );
    }
    html += control('', tr('Withdraw binding and access', 'Bağlantıyı ve erişimi geri çek'), 'hold', b) + '</section>';
  }
  if (rows.length > 10) {
    const last = rows[9]!;
    html += link(c, path + '?after=' + [last.state, last.proposed, last.id].join('/'), tr('Next', 'Sonraki'));
  }
  return page(c, a.portal, tr('Restricted access', 'Kısıtlı erişim'), html, a);
}
export function restrictedRoutes(management: Hono, admin: Hono, store: Store) {
  if (!store.config.operations) return;
  for (const portal of ['management', 'admin'] as const) {
    const app = portal === 'management' ? management : admin;
    function user(c: Context, f?: URLSearchParams) {
      const a = account(c, store, portal, f);
      check(store.config.operations && !store.onHold() && (portal === 'management' || a.roles.includes('review')), 403);
      return a;
    }
    app.get(path, (c) => c.html(screen(c, store, user(c))));
    app.post(path, async (c) => {
      user(c);
      const f = await body(c, 128 * 1024);
      const actor = user(c, f);
      try {
        await command(store, actor, f);
      } catch (error) {
        if (
          !(error instanceof AppError) ||
          portal !== 'management' ||
          f.get('action') !== 'propose' ||
          ![409, 422, 429].includes(error.status)
        )
          throw error;
        return c.html(screen(c, store, user(c, f), f), error.status as 422);
      }
      return c.redirect(url(c, path), 303);
    });
  }
}
