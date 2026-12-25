import type { Context } from 'hono';
import { randomToken } from '../../lib/crypto.ts';
import { button, confirmAction, hidden, url, t, type Actor } from '../core.ts';
import type { Action } from './commands.ts';
import type { Role } from './schema.ts';

export function labels(c: Context) {
  const tr = t(c);
  return {
    admin: tr('Administrator', 'Yönetici'),
    publisher: tr('Primary publisher', 'Asıl yayıncı'),
    backup: tr('Backup publisher', 'Yedek yayıncı'),
    custodian: tr('Recovery custodian', 'Kurtarma sorumlusu'),
    viewer: tr('Viewer', 'İzleyici'),
    responder: tr('Responder', 'Müdahale sorumlusu'),
    billing: tr('Billing', 'Faturalama'),
    support: tr('Support', 'Destek'),
    privacy: tr('Privacy', 'Gizlilik'),
    invite: tr('Request access', 'Onaya gönder'),
    remove: tr('Request removal', 'Kaldırma isteği oluştur'),
    transfer: tr('Transfer ownership', 'Sahipliği devret'),
    custody: tr('Reassign custodian', 'Kurtarma sorumlusunu değiştir'),
    approve: tr('Approve', 'Onayla'),
    accept: tr('Accept', 'Kabul et'),
    decline: tr('Decline', 'Reddet'),
    expire: tr('Close expired request', 'Kaydı kapat'),
    cancel: tr('Cancel request', 'İsteği iptal et'),
    resend: tr('Restart review', 'İncelemeyi yenile'),
  };
}

export function command(
  c: Context,
  u: Actor,
  domain: string,
  version: number,
  actions: Action[],
  fields = '',
  confirm = false
) {
  const names = labels(c);
  return (
    `<form method="post" action="${url(c, '/team')}"${actions[0] === 'invite' ? ' id="team-invite"' : ''}>` +
    hidden('csrf', u.csrf) +
    hidden('domain', domain) +
    hidden('version', version) +
    hidden('operation', randomToken(18)) +
    fields +
    actions
      .map((action, i) =>
        (confirm && ['accept', 'approve'].includes(action)) ||
        ['remove', 'transfer', 'custody', 'cancel', 'resend', 'decline'].includes(action)
          ? confirmAction(c, names[action], action, i > 0)
          : button(names[action], action, i > 0)
      )
      .join('') +
    '</form>'
  );
}

export function roleHelp(c: Context): Record<Role, string> {
  const tr = t(c);
  return {
    admin: tr(
      'Reviews access and manages team roles. Publishing requires its own role.',
      'Ekibi yönetir ve erişim taleplerini inceler. Yayın için ayrıca rol gerekir.'
    ),
    publisher: tr('Publishes updates under the plan’s review rules.', 'Paketin onay kurallarına göre duyuru yayımlar.'),
    backup: tr(
      'Can publish when the primary publisher is unavailable.',
      'Asıl yayıncıya ulaşılamadığında duyuru yayımlayabilir.'
    ),
    responder: tr('Prepares incident drafts for a publisher.', 'Olaylar için yayıncıya iletilecek taslaklar hazırlar.'),
    viewer: tr('Reads the page workspace without editing it.', 'Sayfa çalışma alanını görüntüler. Düzenleme yapamaz.'),
    support: tr('Can open support requests in this scope.', 'Seçilen kapsamda destek talebi açabilir.'),
    billing: tr(
      'Accesses the plan, term and billing information.',
      'Paketi, kullanım süresini ve faturalama bilgilerini görür.'
    ),
    custodian: tr(
      'Helps verify account recovery with another custodian.',
      'Başka bir sorumluyla birlikte hesap kurtarma işlemlerini doğrular.'
    ),
    privacy: tr(
      'Reviews requests involving private data and exports.',
      'Özel veriler ve dışa aktarma ile ilgili talepleri inceler.'
    ),
  };
}

export const teamPath = (domain: string, view = '', scope = '', person = '') => {
  const query = new URLSearchParams({ domain });
  if (view) query.set('view', view);
  if (scope) query.set('scope', scope);
  if (person) query.set('person', person);
  return '/team?' + query;
};
