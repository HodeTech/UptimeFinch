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
  function text(key: string, label: string, limit: number, hint: string, attrs = '') {
    return (
      input(key, label, retained(key, limit), `required maxlength="${limit}" aria-describedby="hint-${key}" ${attrs}`) +
      `<small id="hint-${key}">${esc(hint)}</small>`
    );
  }
  function area(key: string, label: string, hint: string) {
    return `<label>${esc(label)}<textarea name="${key}" maxlength="16000" required rows="4" aria-describedby="hint-${key}">${esc(retained(key, 16000))}</textarea></label>
     <small id="hint-${key}">${esc(hint)}</small>`;
  }
  let html = admin
    ? ''
    : `<p class="lead">${tr(
        'Restricted access lets invited viewers sign in through your organization’s SAML provider. This page is separate from your public status page.',
        'Kısıtlı erişim ile yalnızca yetki verdiğiniz kişiler kurumunuzun SAML hesabıyla giriş yapar. Özel sayfa, herkese açık durum sayfanızdan ayrıdır.'
      )}</p>`;
  if (draft)
    html += `<p role="alert" tabindex="-1" autofocus>${tr(
      'No changes saved. Check the selected platform, certificate and review reference. Check for a pending request before trying again.',
      'Değişiklik kaydedilmedi. Seçili platformu, sertifikayı ve inceleme referansını kontrol edin. Tekrar göndermeden önce bekleyen talep olup olmadığına bakın.'
    )}</p>`;
  const platforms = admin
    ? []
    : store.db.all<{ domain: string; busy: number; replacement: number }>(
        `SELECT p.domain,EXISTS(SELECT 1 FROM restricted_binding b WHERE b.pool=t.pool
      AND ((b.state='pending' AND b.expires>?) OR (b.state='active' AND (b.domain<>p.domain OR b.owner<>p.owner)))) busy,
      EXISTS(SELECT 1 FROM restricted_binding b WHERE b.domain=p.domain AND b.owner=p.owner AND b.state='active') replacement
     FROM platforms p JOIN platform_term t USING(domain)
     WHERE p.owner=? AND p.plan='scale' AND p.until>? AND t.originT<=? AND t.retired IS NULL ORDER BY p.domain`,
        [store.now, a.id, store.now, store.now]
      );
  const eligible = platforms.filter((p) => !p.busy);
  const instructions = tr(
    'Changes require a sign-in less than five minutes old. Coordinate with the reviewer before you submit.',
    'Değişiklik yapmak için son beş dakika içinde giriş yapmış olmalısınız. Göndermeden önce incelemeyi yapacak kişiyle zamanlamayı netleştirin.'
  );
  if (!admin && !platforms.length)
    html += `<section class="work-panel"><h2>${tr('Scale owner access required', 'Scale platform sahipliği gerekiyor')}</h2>
    <p>${tr('Only the owner of an active Scale platform can set up a private page.', 'Özel sayfayı yalnızca etkin bir Scale platformunun sahibi oluşturabilir.')}</p>
    ${link(c, '/billing', tr('Check your plan', 'Paketinizi kontrol edin'))}</section>`;
  else if (!admin && !eligible.length)
    html += `<p class="work-notice">${tr(
      'One private page is available per organization. It is already in use or waiting for approval.',
      'Kuruluş başına bir özel sayfa kullanılabilir. Bu hak kullanımda veya onay bekliyor.'
    )}</p>`;
  const proposal = () => {
    const options = eligible
      .map(
        (p) =>
          `<option value="${esc(p.domain)}"${p.domain === draft?.get('domain') ? ' selected' : ''}>${esc(p.domain)}${p.replacement ? tr(' · Replace current page', ' · Mevcut sayfayı değiştir') : ''}</option>`
      )
      .join('');
    const endpoint = 'type="url" autocomplete="off" autocapitalize="none" spellcheck="false"';
    const content = `<fieldset><legend>${tr('Platform and access', 'Platform ve erişim')}</legend>
     <label>${tr('Platform', 'Platform')}<select name="domain" required><option value="">${tr('Choose a platform', 'Platform seçin')}</option>${options}</select></label>
     ${text('title', tr('Page title', 'Özel sayfanın başlığı'), 140, tr('Visible to authorized viewers after sign-in.', 'Giriş yapan yetkili kişilere gösterilir.'))}</fieldset>
     <fieldset><legend>${tr('Identity provider', 'Kimlik sağlayıcı')}</legend>
     <p>${tr(
       'Use synthetic test metadata only. Never submit a private key, a password or real personal data.',
       'Yalnızca test için oluşturulmuş bilgiler kullanın. Özel anahtar, parola veya gerçek kişisel veri girmeyin.'
     )}</p>
     ${text('issuer', tr('SAML issuer URL', 'SAML sağlayıcısının kimlik adresi'), 300, tr('Use the entity ID in the metadata, e.g. https://idp.invalid/entity', 'Üst verideki entity ID adresi. Örnek https://idp.invalid/entity'), endpoint)}
     ${text('entry', tr('Sign-in URL', 'Oturum açma adresi'), 300, tr('Use the SSO endpoint, e.g. https://idp.invalid/login', 'SSO hizmetinin adresi. Örnek https://idp.invalid/login'), endpoint)}
     ${area('certificate', tr('Public signing certificate (PEM)', 'İmza doğrulama sertifikası (PEM)'), tr('Paste the public certificate with its BEGIN and END CERTIFICATE lines.', 'Genel sertifikayı BEGIN ve END CERTIFICATE satırlarıyla birlikte yapıştırın.'))}
     ${text('evidence', tr('Review digest (SHA-256)', 'İnceleme özeti (SHA-256)'), 64, tr('Use the 64 lowercase hexadecimal characters from the privacy and metadata review.', 'Gizlilik ve üst veri incelemesinde üretilen 64 karakteri girin. Yalnızca 0–9 ve a–f kullanın.'), 'pattern="[a-f0-9]{64}" spellcheck="false"')}</fieldset>
     <fieldset><legend>${tr('Private content', 'Özel içerik')}</legend>
     ${area('report', tr('Report text', 'Rapor metni'), tr('Describe the service condition for authorized viewers.', 'Yetkili okuyucular için hizmetin durumunu açıklayın.'))}
     ${area('attachment', tr('Attachment text', 'Ek dosyanın metni'), tr('Authorized viewers can download this plain text directly. Only the single-use JSON export needs separate approval.', 'Yetkili okuyucular bu düz metni doğrudan indirebilir. Yalnızca tek kullanımlık JSON dışa aktarımı ayrı onay gerektirir.'))}</fieldset>`;
    return `<details class="work-more private-setup"${draft ? ' open' : ''}><summary>${tr('Set up or replace a private page', 'Özel sayfa oluştur veya değiştir')}</summary>
    <p>${instructions}</p>
    ${
      eligible.some((p) => p.replacement)
        ? `<p class="work-notice">${tr(
            'Replacing a page ends its existing access on approval. Grant access again to each viewer.',
            'Sayfayı değiştirirseniz onayla birlikte eski erişimler sona erer. Her okuyucuya yeniden izin vermeniz gerekir.'
          )}</p>`
        : ''
    }
    ${control(content, tr('Submit for review', 'İncelemeye gönder'), 'propose')}</details>`;
  };
  const cursor = c.req.query('after');
  check(!cursor || /^(pending|active)\/\d{1,15}\/[a-zA-Z0-9_-]{24}$/u.test(cursor));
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
  if (rows.length) html += `<p class="work-notice">${instructions}</p>`;
  if (admin && !rows.length)
    html +=
      '<p class="empty-panel">' +
      tr('No active or pending private pages in this view.', 'Bu görünümde etkin veya onay bekleyen özel sayfa yok.') +
      '</p>';
  for (const b of rows.slice(0, 10)) {
    const pending = b.state === 'pending';
    html +=
      '<section><h2>' +
      esc(b.domain) +
      ' · ' +
      (pending ? tr('Review', 'İnceleme') : tr('Active', 'Etkin')) +
      '</h2><details><summary>' +
      tr('Identity provider and verification details', 'Kimlik sağlayıcı ve doğrulama ayrıntıları') +
      '</summary><p>' +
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
      '</code></p></details>';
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
        '<h3>' +
          tr('Grant access', 'Erişim ver') +
          '</h3><p>' +
          tr(
            'Use the persistent NameID from the identity provider. Choose 1–90 days within the platform term.',
            'Kimlik sağlayıcının verdiği kalıcı NameID değerini kullanın. Platform süresi içinde 1–90 gün seçin.'
          ) +
          '</p>' +
          input('subject', tr('Persistent NameID', 'Kalıcı NameID')) +
          input('days', tr('Days of access', 'Erişim günü'), '1', 'type="number" min="1" max="90" required') +
          '<label>' +
          tr('Access role', 'Erişim rolü') +
          ' (ufRole)<select name="role"><option value="viewer">' +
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
  if (cursor) html += link(c, path, tr('First page', 'İlk sayfa'));
  const stale = draft && platforms.find((p) => p.busy && p.domain === draft.get('domain'));
  if (stale) {
    html += `<section class="work-panel"><h2>${tr('Your unsent draft', 'Gönderilmemiş taslağınız')} · ${esc(stale.domain)}</h2>
    <p>${tr('Review the pending change before trying again. Copy any text you want to keep.', 'Tekrar denemeden önce bekleyen değişikliği inceleyin. Saklamak istediğiniz metni kopyalayın.')}</p>
    <label>${tr('Draft details', 'Taslak bilgileri')}<textarea readonly rows="10">${esc(['title', 'issuer', 'entry', 'certificate', 'evidence', 'report', 'attachment'].map((k) => retained(k, 16000)).join('\n'))}</textarea></label></section>`;
  } else if (eligible.length) {
    if (!rows.length && !cursor)
      html += `<p class="work-notice">${tr('No private pages yet. Prepare the test SAML metadata and review digest before you begin.', 'Henüz özel sayfa yok. Başlamadan önce test ortamının SAML bilgilerini ve inceleme özetini hazırlayın.')}</p>`;
    html += proposal();
  }
  return page(
    c,
    a.portal,
    admin ? tr('Restricted access', 'Kısıtlı erişim') : tr('Private pages', 'Özel sayfalar'),
    html,
    a
  );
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
      const f = await body(c, portal === 'management' ? 448 * 1024 : 128 * 1024);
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
