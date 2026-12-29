import type { Context } from 'hono';
import { escapeHtml as esc } from '../../web/html.ts';
import { PLANS, type Plan } from '../../domain/plans.ts';
import { hidden, link, lang, t, url, check, type Actor, type Store } from '../core.ts';
import { currentSession } from '../accounts/sessions.ts';
import { operationsMailEnabled } from '../hodeconnect/operations.ts';
import { directory, identity, scopeLabel, effective, chips, type Directory } from './directory.ts';
import { teamRole } from './authority.ts';
import { labels, teamPath } from './controls.ts';
import { roles, type Role } from './schema.ts';
import { inboxCount, queue } from './requests.ts';
import { invite, advanced, memberView } from './editor.ts';

function accountBar(c: Context, user: Actor, pending: number) {
  const tr = t(c);
  return `<div class="team-account">
 <details class="account-code"><summary>${tr('My account code', 'Hesap kodum')}</summary>
 <div><p>${tr('Share this code only with a team manager to receive an invitation.', 'Davet almak için bu kodu yalnızca ekip yöneticinizle paylaşın.')}</p>
 <code>${esc(user.id)}</code><button hidden type="button" class="secondary" data-copy>${tr('Copy code', 'Kodu kopyala')}</button><small role="status"></small></div></details>
 ${link(c, '/team?view=mine', tr('My invitations', 'Davetlerim') + (pending ? ' (' + pending + ')' : ''))}</div>`;
}

function platforms(c: Context, store: Store, user: Actor, view: string) {
  const tr = t(c);
  const after = c.req.query('from') ?? '';
  const rows = store.db.all<{ domain: string; owner: string; plan: Plan; manager: number }>(
    `SELECT p.domain,p.owner,p.plan,p.owner=? OR EXISTS(
 SELECT 1 FROM team_grant WHERE principal=? AND domain=p.domain AND role='admin' AND page='') manager
 FROM platforms p JOIN platform_term t USING(domain)
 WHERE t.retired IS NULL AND p.domain>? AND (p.owner=? OR EXISTS (
 SELECT 1 FROM team_grant g WHERE g.principal=? AND g.domain=p.domain))
 ORDER BY p.domain LIMIT 26`,
    [user.id, user.id, after, user.id, user.id]
  );
  if (!view && !after && rows.length === 1 && rows[0]!.manager) return manage(c, store, user, rows[0]!.domain);
  const visible = rows.slice(0, 25);
  const domains = visible.filter((row) => !row.manager).map((row) => row.domain);
  const own = domains.length
    ? store.db.all<{ domain: string; role: Role; page: string; host: string | null }>(
        `SELECT g.domain,g.role,g.page,p.host FROM team_grant g
         LEFT JOIN pages p ON g.page=p.id AND g.domain=p.domain AND p.state='active'
         WHERE g.principal=? AND g.domain IN (SELECT value FROM json_each(?))
         ORDER BY g.domain,g.page,g.role`,
        [user.id, JSON.stringify(domains)]
      )
    : [];
  const cards = visible
    .map((row) => {
      const label =
        row.owner === user.id
          ? tr('Platform owner', 'Platform sahibi')
          : row.manager
            ? tr('Administrator', 'Yönetici')
            : tr('Member', 'Üye');
      const header = `<div class="team-split"><div><h3>${esc(row.domain)}</h3><small>${label}</small></div>`;
      if (row.manager)
        return `<section>${header}${link(c, teamPath(row.domain), tr('Manage team', 'Ekibi yönet'), true)}</div></section>`;
      const groups = new Map<string, Role[]>();
      for (const g of own) {
        if (g.domain !== row.domain) continue;
        const scope = g.page
          ? (g.host ?? tr('Inactive page', 'Etkin olmayan sayfa'))
          : tr('Entire platform', 'Tüm platform');
        groups.set(scope, [...(groups.get(scope) ?? []), g.role]);
      }
      return `<section>${header}</div>${[...groups].map(([scope, list]) => `<div class="role-line"><strong>${esc(scope)}</strong><div class="team-badges">${chips(c, list)}</div></div>`).join('')}</section>`;
    })
    .join('');
  const more =
    rows.length > 25
      ? link(
          c,
          '/team?view=platforms&from=' + encodeURIComponent(rows[24]!.domain),
          tr('More platforms', 'Diğer platformlar')
        )
      : '';
  return `<h2>${tr('My platforms', 'Platformlarım')}</h2>${
    cards ||
    '<p class="empty-panel">' +
      tr(
        'No platforms here. To join a team, share your account code with its administrator. After review, open My invitations to accept.',
        'Bu listede platform yok. Bir ekibe katılmak için hesap kodunuzu yöneticiyle paylaşın. Onaydan sonra Davetlerim bölümünden kabul edebilirsiniz.'
      ) +
      '</p>'
  }
 <div class="team-links">${after ? link(c, '/team?view=platforms', tr('First page', 'İlk sayfa')) : ''}${more}</div>`;
}

function people(c: Context, user: Actor, team: Directory, scope: string) {
  const tr = t(c),
    names = labels(c);
  const filter = c.req.query('role') ?? '';
  const domain = team.p.domain;
  const list = [...team.people.values()].flatMap((person) => {
    const assigned = effective(person, scope, team.p.owner);
    if ((scope && person.id !== team.p.owner && !assigned.length) || (filter && !assigned.includes(filter as Role)))
      return [];
    const local = person.grants.get(scope) ?? [];
    const wide = person.grants.get('') ?? [];
    const inherited = scope ? assigned.filter((role) => wide.includes(role)) : [];
    const platform: Role[] = person.id === team.p.owner && !wide.includes('admin') ? ['admin', ...wide] : wide;
    const details: [string, Role[]][] = scope
      ? [
          [tr('This page', 'Bu sayfa'), local],
          [tr('From platform', 'Platformdan'), inherited],
        ]
      : [
          [scopeLabel(c, team, ''), platform],
          ...[...person.grants]
            .filter(([id]) => id)
            .map(([id, values]): [string, Role[]] => [scopeLabel(c, team, id), values]),
        ];
    const badges = details
      .filter(([, values]) => values.length)
      .map(
        ([label, values]) =>
          `<div class="team-assignment"><small>${esc(label)}</small><div class="team-badges">${chips(c, values)}</div></div>`
      )
      .join('');
    return [
      `<li class="team-person">
     ${identity(c, person, user, team)}
     <div>${badges || '<small>' + tr('Page settings through ownership', 'Sahiplikten gelen sayfa ayarları') + '</small>'}</div>
     ${link(c, teamPath(domain, 'member', scope, person.key), person.id === user.id ? tr('Details', 'Ayrıntılar') : tr('Manage', 'Yönet'))}
   </li>`,
    ];
  });
  return `<section class="team-list"><div class="team-split"><h2>${tr('Members', 'Üyeler')} <small data-members aria-live="polite" aria-atomic="true">${list.length}</small></h2>
 <label hidden class="team-search"><input type="search" aria-controls="team-members" aria-label="${tr('Find a member', 'Üye ara')}" autocomplete="off" placeholder="${tr('Search by email', 'E-postayla ara')}"></label></div>
 <details class="team-filters"${scope || filter ? ' open' : ''}><summary>${scope ? esc(scopeLabel(c, team, scope)) : tr('Filter by page or role', 'Sayfa veya role göre filtrele')}</summary>
 <form method="get" action="/team" class="team-filter">${hidden('domain', domain) + hidden('lang', lang(c))}
 <label>${tr('Access scope', 'Erişim kapsamı')}<select name="scope">
 <option value="">${tr('All assignments', 'Tüm atamalar')}</option>
 ${team.pages.map((page) => `<option value="${esc(page.id)}"${scope === page.id ? ' selected' : ''}>${esc(page.host)}</option>`).join('')}</select></label>
 <label>${tr('Role', 'Rol')}<select name="role"><option value="">${tr('All roles', 'Tüm roller')}</option>
 ${roles.map((role) => `<option value="${role}"${filter === role ? ' selected' : ''}>${names[role]}</option>`).join('')}</select></label>
 <button class="secondary">${tr('Filter', 'Filtrele')}</button>
 ${scope || filter ? link(c, teamPath(domain), tr('Reset', 'Temizle')) : ''}</form>
 ${scope ? '<small>' + tr('Includes roles inherited from the platform.', 'Platformdan gelen sayfa rolleri de gösterilir.') + '</small>' : ''}</details>
 <ul id="team-members">${list.join('')}</ul><p class="team-empty" role="status"${list.length ? ' hidden' : ''}>${tr('No members match your search.', 'Aramanızla eşleşen üye yok.')}</p>
 ${team.people.size === 1 ? '<p>' + tr('Invite a teammate to share duties. One person can have several roles and uses one seat.', 'Görevleri paylaşmak için bir ekip arkadaşınızı davet edin. Aynı kişiye birden fazla rol verebilirsiniz. Her kişi tek yer kullanır.') + '</p>' : ''}
 </section>`;
}

function duties(c: Context, team: Directory) {
  const tr = t(c),
    names = labels(c);
  const { admins, custodians, primary, backup, publishers } = team.status;
  const rows = (
    [
      ['admin', admins, 2],
      ['custodian', custodians, 2],
      ['publisher', primary, 1],
      ['backup', backup, 1],
    ] as const
  )
    .map(([role, set, n]) => {
      const members = [...set].map((id) => esc(team.people.get(id)?.email ?? id));
      return `<div class="role-line"><div><strong>${names[role]}</strong><small>${members.join(' · ') || tr('Unassigned', 'Atanmadı')}</small></div>
 <strong>${set.size >= n ? tr('Assigned', 'Atandı') : tr('Needed', 'Eksik') + ' · ' + (n - set.size)}</strong></div>`;
    })
    .join('');
  return `<section><h2>${tr('Team requirements for publication', 'Yayın için gereken ekip')}</h2>
 <p>${tr(
   'The owner counts as an administrator. Two administrators and two recovery custodians are required. Different people must cover primary and backup publishing. Only platform assignments count.',
   'Platform sahibi yönetici sayılır. İki yönetici ve iki kurtarma sorumlusu gerekir. Asıl ve yedek yayıncı farklı kişiler olmalıdır. Yalnızca platform düzeyindeki atamalar sayılır.'
 )}</p>
 ${rows}${primary.size && backup.size && !publishers ? '<p class="team-note">' + tr('Assign a second person to one of the publishing duties.', 'Yayıncı rollerinden birini ikinci bir kişiye verin.') + '</p>' : ''}
 <p>${tr('Select a member to add roles or invite another teammate. New roles require review and acceptance.', 'Rol eklemek için üyeyi seçin veya yeni bir üye davet edin. Yeni roller onay ve kabul gerektirir.')}</p>
 ${link(c, teamPath(team.p.domain), tr('Choose a member', 'Üye seç'))}</section>`;
}

function manage(c: Context, store: Store, user: Actor, domain: string, draft?: URLSearchParams) {
  const team = directory(store, user, domain);
  const tr = t(c),
    { p, count, status } = team;
  const action = draft?.get('action');
  const member = draft
    ? team.people.get(draft.get('target')?.trim() ?? '')
    : [...team.people.values()].find((x) => x.key === c.req.query('person'));
  let view = c.req.query('view') ?? '';
  if (action) {
    if (action === 'invite' || action === 'scope') view = 'invite';
    else if (action === 'custody' || action === 'transfer') view = 'advanced';
    else if (action === 'remove' && member) view = 'member';
    else view = 'requests';
  }
  const page = draft?.get('page') ?? c.req.query('scope') ?? '';
  const scope = team.pages.some((x) => x.id === page) ? page : '';
  if (draft && page && !scope)
    return `<p role="alert">${tr('This page is no longer available. Choose another scope from the member list.', 'Bu sayfa artık kullanılamıyor. Üye listesinden yeni bir kapsam seçin.')}</p>${link(c, teamPath(domain), tr('Members', 'Üyeler'))}`;
  if (!draft) {
    check(!page || scope, 403);
    check(!c.req.query('person') || member, 403);
  }
  const ready = status.admins.size >= 2 && status.custodians.size >= 2 && status.publishers;
  const adding = view === 'invite' || view === 'member';
  const head = `<div class="team-head"><div><div class="team-caption">${PLANS[p.plan].name} · ${link(c, '/team?view=platforms', tr('My platforms', 'Platformlarım'))}</div>
 <h2>${esc(domain)}</h2></div>${adding ? link(c, teamPath(domain, '', scope), tr('Back to members', 'Üyelere dön')) : team.expired ? '' : link(c, teamPath(domain, 'invite', scope), '+ ' + tr('Invite member', 'Üye davet et'), true)}</div>`;
  const stats = `<div class="team-stats"><div><small>${tr('Seats in use', 'Kullanılan yer')}</small>
 <strong>${count.used} / ${count.limit}</strong>${count.reserved ? ' · ' + count.reserved + ' ' + tr('reserved', 'davet için ayrıldı') : ''}
 <progress max="${count.limit}" value="${Math.min(count.limit, count.used + count.reserved)}" aria-label="${tr('Used and reserved seats', 'Kullanılan ve ayrılan yerler')}"></progress></div>
 <div><small>${tr('Available', 'Boş yer')}</small><strong>${Math.max(0, count.limit - count.used - count.reserved)}</strong></div>
 <div><small>${tr('Publishing duties', 'Yayın görevleri')}</small>${link(c, teamPath(domain, 'duties'), ready ? tr('Covered', 'Tamamlandı') : tr('Check missing roles', 'Eksik rolleri gör'))}</div></div>`;
  const tabs = [
    ['', tr('Members', 'Üyeler')],
    ['requests', tr('Requests', 'İstekler') + ' (' + team.pending + ')'],
    ['duties', tr('Duties', 'Görevler')],
    ['advanced', tr('Recovery & ownership', 'Kurtarma ve sahiplik')],
  ];
  const nav = `<nav class="team-tabs" aria-label="${tr('Team management', 'Ekip yönetimi')}">${tabs.map(([key, text]) => `<a href="${esc(url(c, teamPath(domain, key)))}"${key === (adding ? '' : view) ? ' aria-current="page"' : ''}>${text}</a>`).join('')}</nav>`;
  let panel;
  switch (view) {
    case 'requests':
      panel = `<h2>${tr('Access requests', 'Erişim istekleri')}</h2>` + queue(c, store, user, team);
      break;
    case 'duties':
      panel = duties(c, team);
      break;
    case 'advanced':
      panel = advanced(c, user, team, draft);
      break;
    case 'invite':
      c.set('teamInvite', !team.expired);
      panel = invite(c, user, team, scope, operationsMailEnabled(store), member, draft);
      break;
    case 'member':
      check(member, 403);
      panel = memberView(c, user, team, member, scope, draft);
      break;
    default:
      panel = people(c, user, team, scope);
  }
  const hint = p.pool.startsWith('org/')
    ? `<p class="team-pool">${tr('Seats are shared across the organization. Each person counts once.', 'Kapasite kuruluş genelinde paylaşılır. Her üye bir kez sayılır.')}</p>`
    : '';
  if (adding) return head + panel;
  if (view) return head + nav + panel;
  return (
    head +
    nav +
    (!ready
      ? `<div class="team-note">${link(c, teamPath(domain, 'duties'), tr('Complete the required platform roles', 'Eksik platform görevlerini tamamla'))}</div>`
      : '') +
    panel +
    stats +
    hint
  );
}

export function render(c: Context, store: Store, user: Actor, draft?: URLSearchParams) {
  const tr = t(c);
  const stale = !currentSession(store, user.id, user.sessionId, true)
    ? `<div class="team-note">${tr('Sign in again before changing access. Changes require a session less than five minutes old.', 'Erişimi değiştirmeden önce yeniden giriş yapın. İşlem için oturumunuz beş dakikadan yeni olmalıdır.')} ${link(c, '/signin', tr('Sign in again', 'Yeniden giriş yap'))}</div>`
    : '';
  if (user.portal === 'admin') {
    check(user.roles.includes('review'), 403);
    return (
      stale +
      `<p class="lead">${tr('Check the requested access, recipient and platform. Two independent approvals are required. Once you vote, the request leaves your queue.', 'Platformu, alıcıyı ve istenen rolleri kontrol edin. İki farklı yetkili onay vermelidir. Onayladığınız istek listenizden çıkar.')}</p>` +
      queue(c, store, user)
    );
  }
  const domain = draft?.get('domain') || c.req.query('domain');
  const view = c.req.query('view') ?? '';
  const pending = inboxCount(store, user.id);
  const account = accountBar(c, user, pending);
  if (domain && (!draft || teamRole(store, domain, user.id, 'admin')))
    return account + stale + manage(c, store, user, domain, draft);
  if (view === 'mine' || (!view && pending) || draft)
    return (
      account +
      stale +
      `<h2>${tr('My invitations', 'Davetlerim')}</h2>` +
      queue(c, store, user) +
      platforms(c, store, user, 'platforms')
    );
  return account + stale + platforms(c, store, user, view);
}
