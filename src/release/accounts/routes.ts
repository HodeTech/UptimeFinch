import type { Hono } from 'hono';
import { setCookie } from 'hono/cookie';
import { totpStep } from '../../lib/crypto.ts';
import { escapeHtml } from '../../web/html.ts';
import {
  account,
  body,
  button,
  check,
  cookie,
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
} from '../core.ts';
import { issuerRoutes } from './issuer.ts';
import { passkeyRoutes } from './passkeys.ts';
import { backupCode, custody, individual } from './recovery.ts';
import { freshActor, invalidate, issue, linked, locked, principal, sessionState } from './sessions.ts';

export function accountRoutes(management: Hono, admin: Hono, store: Store) {
  for (const realm of ['management', 'admin'] as const) {
    const app = realm === 'admin' ? admin : management;
    issuerRoutes(app, store, realm);
    passkeyRoutes(app, store, realm);
    app.get('/recover', (c) => {
      const tr = t(c);
      return c.html(
        page(
          c,
          realm,
          tr('Recover access', 'Erişimi kurtar'),
          '<p>' +
            tr(
              'Verify your email. Use a recovery code or ask two custodians to confirm your identity. Staff need a replacement device and authenticator.',
              'E-postanızı doğrulayın. Kurtarma kodunuzu kullanın veya iki yetkiliden kimliğinizi doğrulamasını isteyin. Personel yeni cihaz ve doğrulayıcı kullanmalıdır.'
            ) +
            '</p>' +
            form(
              c,
              '/access',
              hidden('recover', '1') +
                input('email', tr('Work email', 'İş e-postası'), '', 'type="email" required maxlength="254"') +
                button(tr('Continue', 'Devam edin'))
            ) +
            link(c, '/signin', tr('Sign in', 'Giriş yapın'))
        )
      );
    });
    app.get('/account', (c) => {
      const actor = account(c, store, realm);
      const tr = t(c);
      const migrated = linked(store, actor.id);
      const keys = store.db.all<{ id: string; created: number }>(
        'SELECT id,created FROM account_passkey WHERE principal=? ORDER BY created,id LIMIT 4',
        [actor.id]
      );
      const active = sessionState(store, actor.id, actor.sessionId!)!;
      const recent = active.issued > store.now - 5 * minute;
      const verify = migrated
        ? link(c, '/identity/start', tr('Sign in with your organization', 'Kuruluşunuzla giriş yapın'))
        : form(
            c,
            '/account',
            input(
              'code',
              tr('New six-digit authenticator code', 'Yeni altı haneli doğrulama kodu'),
              '',
              'autocomplete="one-time-code" inputmode="numeric" pattern="[0-9]{6}" required'
            ) + button(tr('Verify again', 'Yeniden doğrula'), 'verify'),
            actor
          );
      const custodians = actor.roles.includes('custody')
        ? '<h2>' +
          tr('Identity custody', 'Kimlik yönetimi') +
          '</h2><p>' +
          tr(
            'For recovery, reinstatement or a verified issuer switch, two custodians enter the same reviewed details within five minutes.',
            'Kurtarma, yeniden etkinleştirme veya doğrulanmış kimlik sağlayıcısı değişikliği için iki yetkili aynı inceleme bilgilerini beş dakika içinde girmelidir.'
          ) +
          '</p>' +
          form(
            c,
            '/account/custody',
            input('target', tr('Verified account reference', 'Doğrulanmış hesap referansı')) +
              input('evidence', tr('Evidence digest (SHA-256)', 'Kanıt özeti (SHA-256)'), '', 'maxlength="64"') +
              input(
                'subject',
                tr('Issuer subject for migration only', 'Yalnızca geçiş için sağlayıcı kimliği'),
                '',
                'maxlength="255" autocomplete="off"'
              ) +
              button(tr('Terminate sessions', 'Oturumları kapat'), 'terminate') +
              button(tr('Suspend', 'Askıya al'), 'suspend') +
              button(tr('Recover factors', 'Doğrulayıcıları kurtar'), 'recover') +
              button(tr('Reinstate', 'Yeniden etkinleştir'), 'reinstate') +
              button(tr('Link issuer', 'Sağlayıcıyı bağla'), 'migrate'),
            actor
          )
        : '';
      const receipt = c.req.query('result');
      const feedback =
        receipt === 'pending'
          ? tr('A second custodian must confirm.', 'İkinci yetkilinin onayı gerekiyor.')
          : receipt === 'applied'
            ? tr('Decision recorded.', 'Karar kaydedildi.')
            : '';
      const latest = store.db.get<{ at: number }>(
        "SELECT at FROM events WHERE entity=? AND action='recovery_completed' ORDER BY seq DESC LIMIT 1",
        [actor.id]
      );
      return c.html(
        page(
          c,
          realm,
          tr('Account security', 'Hesap güvenliği'),
          (feedback ? '<p role="status">' + feedback + '</p>' : '') +
            (latest
              ? '<p role="alert">' +
                tr('Factors replaced', 'Doğrulayıcılar değiştirildi') +
                ' · ' +
                new Date(latest.at).toISOString() +
                '</p>'
              : '') +
            '<p>' +
            tr('Account reference', 'Hesap referansı') +
            ' <code>' +
            escapeHtml(actor.id) +
            '</code></p>' +
            '<p>' +
            tr(
              'Sessions end after 15 minutes of inactivity or eight hours. Sensitive changes require verification within five minutes.',
              'Oturum 15 dakika işlem yapılmadığında veya sekiz saat sonunda kapanır. Hassas değişiklikler için son beş dakikada doğrulama gerekir.'
            ) +
            '</p>' +
            '<p>' +
            tr('Last verification', 'Son doğrulama') +
            ' · ' +
            new Date(active.issued).toISOString() +
            '</p>' +
            verify +
            form(
              c,
              '/account',
              button(tr('Terminate all sessions', 'Tüm oturumları kapat'), 'terminate', true),
              actor
            ) +
            '<h2>' +
            tr('Passkeys', 'Geçiş anahtarları') +
            '</h2>' +
            (keys.length
              ? form(
                  c,
                  '/account/passkey',
                  button(tr('Verify with passkey', 'Geçiş anahtarıyla doğrula'), 'verify'),
                  actor
                )
              : '') +
            (recent && keys.length < 4
              ? form(c, '/account/passkey', button(tr('Add a passkey', 'Geçiş anahtarı ekle'), 'register'), actor)
              : '') +
            keys
              .map((key) =>
                form(
                  c,
                  '/account',
                  hidden('key', key.id) +
                    new Date(key.created).toISOString() +
                    button(tr('Remove passkey', 'Geçiş anahtarını kaldır'), 'remove', true),
                  actor
                )
              )
              .join('') +
            (!migrated && recent && individual(store, principal(store, actor.id)!)
              ? form(
                  c,
                  '/account',
                  button(tr('Create applicant recovery code', 'Başvuru kurtarma kodu oluştur'), 'backup'),
                  actor
                )
              : '') +
            custodians,
          actor
        )
      );
    });
    app.post('/account', async (c) => {
      const f = await body(c, 4096);
      const actor = account(c, store, realm, f);
      const action = field(f, 'action');
      const tr = t(c);
      store.limit('account-action', actor.id, 15);
      return store.db.transaction(() => {
        if (action === 'terminate') {
          invalidate(store, actor.id, 'active');
          store.event(actor.id, 'account_terminate', actor.id);
          setCookie(c, cookie, '', { ...locked, maxAge: 0 });
          return c.redirect(url(c, '/signin'), 303);
        }
        if (action === 'backup') {
          const code = backupCode(store, actor);
          return c.html(
            page(
              c,
              realm,
              tr('Store this code privately', 'Bu kodu güvenli bir yerde saklayın'),
              '<p>' +
                tr(
                  'One use within 30 days. A new code replaces the old one.',
                  '30 gün içinde tek kullanımlıktır. Yeni kod eski kodu geçersiz kılar.'
                ) +
                '</p><code>' +
                code +
                '</code><p>' +
                link(c, '/account', tr('Done', 'Tamam')) +
                '</p>',
              actor
            )
          );
        }
        if (action === 'remove') {
          freshActor(store, actor);
          check(
            store.db.run('DELETE FROM account_passkey WHERE principal=? AND id=?', [actor.id, field(f, 'key')])
              .changes,
            409
          );
          store.event(actor.id, 'passkey_removed', actor.id);
        } else {
          check(action === 'verify' && !linked(store, actor.id), 403);
          const p = principal(store, actor.id)!;
          const key =
            realm === 'admin' ? store.person(p.email)!.factor : store.open('factor/' + actor.id, p.factor);
          const step = totpStep(key, field(f, 'code'), store.now);
          check(
            step !== null &&
              store.db.run('UPDATE principals SET counter=? WHERE id=? AND counter<?', [step, actor.id, step])
                .changes,
            401
          );
          const session = sessionState(store, actor.id, actor.sessionId!);
          check(session, 401);
          issue(c, store, actor.id, actor.plan, store.now, session.started);
          store.event(actor.id, 'account_verified', actor.id);
        }
        return c.redirect(url(c, '/account'), 303);
      });
    });
  }
  admin.post('/account/custody', async (c) => {
    const f = await body(c, 2048);
    const actor = account(c, store, 'admin', f);
    store.limit('custody', actor.id, 20);
    const result = store.db.transaction(() =>
      custody(store, actor, field(f, 'target'), field(f, 'action'), field(f, 'evidence'), field(f, 'subject'))
    );
    return c.redirect(url(c, '/account?result=' + result), 303);
  });
}
