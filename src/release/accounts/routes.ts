import type { Context, Hono } from 'hono';
import { setCookie } from 'hono/cookie';
import { date } from '../setup.ts';
import { totpStep } from '../../lib/crypto.ts';
import { escapeHtml } from '../../web/html.ts';
import {
  account,
  body,
  button,
  confirmAction,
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
  type Actor,
  type Store,
} from '../core.ts';
import { staffLink } from './enterprise.ts';
import { sso } from './sso.ts';
import { issuerRoutes } from './issuer.ts';
import { passkeyRoutes } from './passkeys.ts';
import { backupCode, custody, individual } from './recovery.ts';
import { endSessions, freshActor, issue, linked, locked, principal, sessionState } from './sessions.ts';

function passkeyPanel(c: Context, store: Store, actor: Actor, recent: boolean) {
  const tr = t(c);
  const keys = store.db.all<{ id: string; created: number }>(
    'SELECT id,created FROM account_passkey WHERE principal=? ORDER BY created,id LIMIT 4',
    [actor.id]
  );
  return (
    '<section class="work-panel"><h2>' +
    tr('Passkeys', 'Geçiş anahtarları') +
    '</h2><p>' +
    tr(
      'Use a passkey on your device to verify your identity.',
      'Kimliğinizi doğrulamak için cihazınızdaki geçiş anahtarını kullanın.'
    ) +
    ' · ' +
    keys.length +
    '/4</p>' +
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
    (recent
      ? ''
      : '<p>' + tr(
          'Verify again to add or remove a passkey.',
          'Geçiş anahtarı eklemek veya kaldırmak için yeniden doğrulama yapın.'
        ) + '</p>') +
    keys
      .map((key, index) => {
        const label = tr('Passkey ', 'Geçiş anahtarı ') + (index + 1) + ' · ' + date(key.created);
        if (!recent) return '<p>' + label + '</p>';
        return form(
          c,
          '/account',
          hidden('key', key.id) + label +
            confirmAction(c, tr('Remove passkey', 'Geçiş anahtarını kaldır'), 'remove', true),
          actor
        );
      })
      .join('') +
    (recent && individual(store, principal(store, actor.id)!)
      ? form(
          c,
          '/account',
          button(tr('Create applicant recovery code', 'Başvuru kurtarma kodu oluştur'), 'backup'),
          actor
        )
      : '') +
    '</section>'
  );
}

export function accountRoutes(management: Hono, admin: Hono, store: Store) {
  sso(management, store);
  for (const realm of ['management', 'admin'] as const) {
    const app = realm === 'admin' ? admin : management;
    issuerRoutes(app, store, realm);
    passkeyRoutes(app, store, realm);
    app.get('/account', (c) => {
      const actor = account(c, store, realm);
      const tr = t(c);
      const transfer = realm === 'admin' ? (c.req.query('transfer') ?? '') : '';
      const returnTarget = /^a[0-9a-f]{32}$/u.test(transfer) ? hidden('transfer', transfer) : '';
      const migrated = linked(store, actor.id);
      const active = sessionState(store, actor.id, actor.sessionId!)!;
      const recent = active.issued > store.now - 5 * minute;
      const enterprise = migrated && staffLink(store, actor.id, migrated.revision);
      const verify = migrated
        ? link(
            c,
            enterprise ? '/sso/start?domain=' + enterprise.domain : '/identity/start',
            tr('Sign in with your organization', 'Kuruluşunuzla giriş yapın')
          )
        : form(
            c,
            '/account',
            returnTarget +
              input(
                'code',
                tr('New six-digit authenticator code', 'Yeni altı haneli doğrulama kodu'),
                '',
                'autocomplete="one-time-code" inputmode="numeric" pattern="[0-9]{6}" required'
              ) +
              button(tr('Verify again', 'Yeniden doğrula'), 'verify'),
            actor
          );
      const custodians = actor.roles.includes('custody')
        ? '<details class="work-more"><summary>' +
          tr('Identity custody', 'Kimlik yönetimi') +
          '</summary><p>' +
          tr(
            'For recovery, reinstatement or a verified issuer switch, two custodians enter the same reviewed details within five minutes.',
            'Kurtarma, yeniden etkinleştirme veya doğrulanmış kimlik sağlayıcısı değişikliği için iki yetkili aynı inceleme bilgilerini beş dakika içinde girmelidir.'
          ) +
          '</p>' +
          form(
            c,
            '/account/custody',
            input('target', tr('Verified account reference', 'Doğrulanmış hesap referansı')) +
              input('evidence', tr('Evidence digest (SHA-256)', 'Kanıt özeti (SHA-256)'), '', 'maxlength="64" required') +
              input(
                'subject',
                tr('Issuer subject for migration only', 'Yalnızca geçiş için sağlayıcı kimliği'),
                '',
                'maxlength="255" autocomplete="off"'
              ) +
              (store.config.enterprise
                ? input(
                    'organization',
                    tr(
                      'Scale SAML domain for staff migration only',
                      'Yalnızca ekip geçişi için Scale SAML alan adı'
                    ),
                    '',
                    'maxlength="238"'
                  )
                : '') +
              confirmAction(c, tr('Terminate sessions', 'Oturumları kapat'), 'terminate') +
              confirmAction(c, tr('Suspend', 'Askıya al'), 'suspend') +
              confirmAction(c, tr('Recover factors', 'Doğrulayıcıları kurtar'), 'recover') +
              confirmAction(c, tr('Reinstate', 'Yeniden etkinleştir'), 'reinstate') +
              confirmAction(c, tr('Link issuer', 'Sağlayıcıyı bağla'), 'migrate'),
            actor
          ) +
          '</details>'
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
          (realm === 'management' ? link(c, '/settings', tr('All settings', 'Tüm ayarlar')) : '') +
          (feedback ? '<p role="status">' + feedback + '</p>' : '') +
            (latest
              ? '<p role="alert">' +
                tr('Factors replaced', 'Doğrulayıcılar değiştirildi') +
                ' · ' +
                date(latest.at) +
                '</p>'
              : '') +
            '<section class="work-panel"><h2>' +
            tr('Session and verification', 'Oturum ve doğrulama') +
            '</h2><p class="work-notice">' +
            (recent
              ? tr(
                  'Recently verified. Sensitive actions are available.',
                  'Kimliğiniz doğrulandı. Hassas işlemleri yapabilirsiniz.'
                )
              : tr(
                  'Verify again before making sensitive changes.',
                  'Hassas işlemler için kimliğinizi yeniden doğrulayın.'
                )) +
            '</p><p>' +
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
            date(active.issued) +
            '</p>' +
            verify +
            form(
              c,
              '/account',
              confirmAction(c, tr('Terminate all sessions', 'Tüm oturumları kapat'), 'terminate', true),
              actor
            ) +
            '</section>' +
            (migrated ? '' : passkeyPanel(c, store, actor, recent)) +
            custodians,
          actor
        )
      );
    });
    app.post('/account', async (c) => {
      account(c, store, realm);
      const f = await body(c, 4096);
      const actor = account(c, store, realm, f);
      const action = field(f, 'action');
      const tr = t(c);
      store.limit('account-action', actor.id, 15);
      const response = store.db.transaction(() => {
        if (action === 'terminate') {
          endSessions(store, actor.id);
          store.event(actor.id, 'account_terminate', actor.id, 'account');
          return () => {
            setCookie(c, cookie, '', { ...locked, maxAge: 0 });
            return c.redirect(url(c, '/signin'), 303);
          };
        }
        if (action === 'backup') {
          const code = backupCode(store, actor);
          return () => c.html(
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
            store.db.run('DELETE FROM account_passkey WHERE principal=? AND id=?', [actor.id, field(f, 'key')]).changes,
            409
          );
          store.event(actor.id, 'passkey_removed', actor.id, 'account');
        } else {
          check(action === 'verify' && !linked(store, actor.id), 403);
          const p = principal(store, actor.id)!;
          const key = realm === 'admin' ? store.person(p.email)!.factor : store.open('factor/' + actor.id, p.factor);
          const step = totpStep(key, field(f, 'code'), store.now);
          check(
            step !== null &&
              store.db.run('UPDATE principals SET counter=? WHERE id=? AND counter<?', [step, actor.id, step]).changes,
            401
          );
          const session = sessionState(store, actor.id, actor.sessionId!);
          check(session, 401);
          issue(c, store, actor.id, actor.plan, store.now, session.started);
          store.event(actor.id, 'account_verified', actor.id, 'account');
          const transfer = field(f, 'transfer');
          if (realm === 'admin' && /^a[0-9a-f]{32}$/u.test(transfer))
            return () => c.redirect(url(c, '/applications?transfer=' + transfer), 303);
        }
        return () => c.redirect(url(c, '/account'), 303);
      });
      return response();
    });
  }
  admin.post('/account/custody', async (c) => {
    account(c, store, 'admin');
    const f = await body(c, 2048);
    const actor = account(c, store, 'admin', f);
    store.limit('custody', actor.id, 20);
    const result = store.db.transaction(() =>
      custody(
        store,
        actor,
        field(f, 'target'),
        field(f, 'action'),
        field(f, 'evidence'),
        field(f, 'subject'),
        field(f, 'organization')
      )
    );
    return c.redirect(url(c, '/account?result=' + result), 303);
  });
}
