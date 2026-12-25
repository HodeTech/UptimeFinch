import type { Context } from 'hono';
import { escapeHtml as esc } from '../../web/html.ts';
import { check, input, hidden, link, t, day, minute, type Actor, type Store } from '../core.ts';
import { command, labels, roleHelp, teamPath } from './controls.ts';
import { canCancel, reviewAvailable, type Request, type Action } from './commands.ts';
import type { Directory } from './directory.ts';
import type { Role } from './schema.ts';

export function inboxCount(store: Store, id: string) {
  return store.db.get<{ n: number }>(
    `SELECT count(*) n FROM team_request r JOIN platform_term t USING(domain)
  WHERE t.retired IS NULL AND r.target=? AND r.state='pending' AND r.expires>?`,
    [id, store.now]
  )!.n;
}

type Row = Request & { host: string | null; votes: number; first: number | null };
const deadline = (n: number) =>
  `<time datetime="${new Date(n).toISOString()}">${new Date(n).toISOString().slice(0, 16).replace('T', ' ')} UTC</time>`;

function requestCard(c: Context, store: Store, user: Actor, r: Row, team?: Directory) {
  const tr = t(c),
    names = labels(c),
    help = roleHelp(c);
  const staff = user.portal === 'admin';
  const mine = r.issuer === user.id;
  const expired = r.expires <= store.now;
  const blocked = !expired && !reviewAvailable(store, r);
  const pending = r.state === 'pending';
  const actions: Action[] = [];
  if (staff) {
    if (!blocked) actions.push('approve');
  } else if (!team) {
    if (!blocked) actions.push('accept');
    actions.push('decline');
  } else if (expired) actions.push('expire');
  else {
    if (!blocked && !r.witness && !pending && !mine && r.target !== user.id) actions.push('approve');
    if (mine && !team.expired) actions.push('resend');
    if (canCancel(r, user.id)) actions.push('cancel');
  }
  const title = {
    invite: tr('Role invitation', 'Rol daveti'),
    remove: tr('Role removal', 'Rol kaldırma'),
    custody: tr('Custodian change', 'Kurtarma sorumlusu değişikliği'),
    transfer: tr('Ownership transfer', 'Sahiplik devri'),
  }[r.purpose];
  const state = expired
    ? tr('Expired', 'Süresi doldu')
    : blocked
      ? tr('Needs new review', 'Yeniden inceleme gerekli')
      : pending
        ? tr('Awaiting acceptance', 'Kabul bekliyor')
        : r.witness
          ? tr('Operations review', 'Operasyon onayı') + ' · ' + r.votes + '/2'
          : tr('Administrator review', 'Yönetici onayı');
  const contact = (id: string) => (id === user.id ? tr('You', 'Siz') : esc(team?.people.get(id)?.email ?? id));
  const note = blocked
    ? tr(
        'The original session, review or scope is no longer valid. The requester needs to restart review or create a new request.',
        'İlk oturum, onay veya kapsam artık geçerli değil. İsteği oluşturan kişi incelemeyi yenilemeli veya yeni bir istek oluşturmalı.'
      )
    : r.purpose === 'transfer'
      ? tr(
          'Acceptance clears roles, withdraws subscriptions and pauses monitoring. The new owner must verify addresses again.',
          'Kabul edildiğinde roller kaldırılır, abonelikler sonlandırılır ve izleme durur. Yeni sahip adresleri yeniden doğrulamalıdır.'
        )
      : r.purpose === 'remove'
        ? tr(
            'Final approval removes the listed roles immediately and ends the member’s sessions.',
            'Son onayla birlikte seçili roller kaldırılır ve üyenin oturumları kapanır.'
          )
        : pending
          ? tr(
              'Only the intended recipient can accept in Team access.',
              'Daveti yalnızca alıcı Ekip erişimi ekranından kabul edebilir.'
            )
          : tr(
              'After approval, the recipient must accept in the portal.',
              'Onaydan sonra alıcının panelden kabul etmesi gerekir.'
            );
  const limit = r.first === null ? r.expires : Math.min(r.expires, r.first + 15 * minute);
  return `<section class="team-request">
 <div class="team-split"><h3>${title}</h3><span class="team-chip">${state}</span></div>
 <p><strong>${esc(r.domain)}</strong> · ${r.page ? esc(r.host || tr('Unavailable page', 'Sayfa kullanılamıyor')) : tr('Entire platform', 'Tüm platform')}</p>
 <dl><div><dt>${tr('Requested by', 'İsteyen')}</dt><dd>${contact(r.issuer)}</dd></div>
 <div><dt>${tr('Recipient', 'Alıcı')}</dt><dd>${contact(r.target)}</dd></div>
 ${r.replaces ? '<div><dt>' + tr('Previous custodian', 'Önceki sorumlu') + '</dt><dd>' + contact(r.replaces) + '</dd></div>' : ''}</dl>
 ${(JSON.parse(r.roles) as Role[]).map((role) => `<div class="role-line"><strong>${names[role]}</strong><small>${help[role]}</small></div>`).join('')}
 <p>${expired ? tr('The reservation has been released. Close this record to clear the list.', 'Ayrılan yer serbest bırakıldı. Listeden çıkarmak için kaydı kapatın.') : note}</p>
 <small>${r.first === null || expired ? tr('Request expiry', 'İstek sonu') : tr('Approval window ends', 'Onay süresi sonu')} · ${deadline(expired ? r.expires : limit)}</small>
 <details class="account-info"><summary>${tr('Request details', 'İstek bilgileri')}</summary><code>${esc(r.id)}</code> · v${r.generation}
 <p>${tr('Request expiry', 'İstek sonu')} · ${deadline(r.expires)}</p></details>
 ${actions.length ? command(c, user, r.domain, r.version, actions, hidden('request', r.id), r.purpose !== 'invite') : ''}</section>`;
}

export function queue(c: Context, store: Store, user: Actor, team?: Directory) {
  const { db, now } = store;
  const staff = user.portal === 'admin';
  const search = staff ? (c.req.query('platform')?.trim().toLowerCase() ?? '') : '';
  check(search.length <= 238);
  const filter = staff
    ? `r.state='review' AND r.witness=1 AND NOT EXISTS(
   SELECT 1 FROM team_vote v WHERE v.request=r.id AND v.generation=r.generation AND v.actor=?)`
    : team
      ? "r.domain=? AND r.state IN('review','pending')"
      : "r.target=? AND r.state='pending'";
  const [time, last] = (c.req.query('after') ?? '').split('.');
  // Open requests precede expired records, including when many old invitations have accumulated.
  const expired = !!team && c.req.query('closed') === '1';
  const rows = db.all<Row>(
    `SELECT r.*,p.host,
  (SELECT count(*) FROM team_vote v WHERE v.request=r.id AND v.generation=r.generation) votes,
  (SELECT min(at) FROM team_vote v WHERE v.request=r.id AND v.generation=r.generation) first
  FROM team_request r JOIN platform_term t USING(domain)
  LEFT JOIN pages p ON p.id=r.page AND p.domain=r.domain AND p.state='active'
  WHERE t.retired IS NULL AND ${filter} AND instr(r.domain,?)>0 AND r.expires${expired ? '<=' : '>'}? AND r.expires>? AND (r.expires,r.id)>(?,?)
  ORDER BY r.expires,r.id LIMIT 26`,
    [team?.p.domain ?? user.id, search, now, now - 90 * day, Number(time), last ?? '']
  );
  const tr = t(c);
  const start = team ? teamPath(team.p.domain, 'requests') : staff ? '/team?view=review' : '/team?view=mine';
  const root = start + (expired ? '&closed=1' : '') + (search ? '&platform=' + encodeURIComponent(search) : '');
  const controls = staff
    ? `<form method="get" class="work-filter">${hidden('lang', tr('en', 'tr'))}
    ${input('platform', tr('Filter by platform domain', 'Platform alan adına göre filtrele'), search, 'maxlength="238"')}
    <button>${tr('Search', 'Ara')}</button>${search ? link(c, start, tr('Reset', 'Sıfırla')) : ''}</form>
    <h2>${tr('Awaiting your approval', 'Onayınızı bekleyenler')}</h2>`
    : '';
  const edge = rows[24];
  const more =
    edge && rows.length > 25
      ? link(c, root + '&after=' + edge.expires + '.' + edge.id, tr('Next requests', 'Sonraki istekler'))
      : '';
  const items = rows
    .slice(0, 25)
    .map((r) => requestCard(c, store, user, r, team))
    .join('');
  const empty = expired
    ? tr('No expired requests.', 'Süresi dolan istek yok.')
    : staff || team
      ? tr('No pending access requests.', 'Bekleyen erişim isteği yok.')
      : tr('You have no pending invitations.', 'Bekleyen ekip davetiniz yok.');
  const alternate = team
    ? expired
      ? link(c, start, tr('Active requests', 'Etkin istekler'))
      : link(c, start + '&closed=1', tr('Expired requests', 'Süresi dolan istekler'))
    : '';
  return (
    controls +
    (items || '<p class="empty-panel">' + empty + '</p>') +
    `<div class="team-links">${time ? link(c, root, tr('First page', 'İlk sayfa')) : ''}${more}${alternate}</div>`
  );
}

export function receipt(c: Context, store: Store, user: Actor) {
  const id = c.req.query('receipt');
  if (!id) return '';
  const saved = store.db.get<{ action: Action }>(
    `SELECT action FROM team_receipt WHERE actor=? AND request=? ORDER BY at DESC,rowid DESC LIMIT 1`,
    [user.id, id]
  );
  if (!saved) return '';
  const tr = t(c);
  const msg = {
    invite: tr(
      'Request submitted. The roles take effect after review and acceptance.',
      'İstek gönderildi. Roller onay ve kabulden sonra etkinleşir.'
    ),
    remove: tr('Role removal submitted for approval.', 'Rol kaldırma isteği onaya gönderildi.'),
    approve: tr('Your approval was recorded.', 'Onayınız kaydedildi.'),
    accept: tr('Invitation accepted. Your access has been updated.', 'Davet kabul edildi. Erişiminiz güncellendi.'),
    decline: tr('Invitation declined.', 'Davet reddedildi.'),
    cancel: tr('Request cancelled.', 'İstek iptal edildi.'),
    resend: tr(
      'A new review has started. Previous approvals have expired.',
      'İnceleme yeniden başladı. Önceki onaylar geçersiz.'
    ),
    custody: tr('Custodian change submitted for review.', 'Kurtarma sorumlusu değişikliği incelemeye gönderildi.'),
    transfer: tr('Ownership transfer submitted for review.', 'Sahiplik devri incelemeye gönderildi.'),
    expire: tr('Expired request closed.', 'Süresi dolan istek kapatıldı.'),
  }[saved.action];
  return `<div class="team-note" role="status">${msg}<small>${tr('Reference', 'İşlem no')} · ${esc(id)}</small></div>`;
}
