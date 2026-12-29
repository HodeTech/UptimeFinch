import type { Context } from 'hono';
import { escapeHtml as esc } from '../../web/html.ts';
import { button, check, hidden, input, link, lang, t, type Actor } from '../core.ts';
import { command, labels, roleHelp, teamPath } from './controls.ts';
import { identity, protectedDuty, scopeLabel, type Directory, type Person } from './directory.ts';
import { roles, pageRoles, type Role } from './schema.ts';

const platformOnly = roles.filter((role) => !pageRoles.includes(role));

function codeInput(c: Context, draft?: URLSearchParams, hint = 'code-help') {
  const tr = t(c);
  const value = draft?.get('target')?.trim() ?? '';
  return (
    input(
      'target',
      tr('Teammate’s account code', 'Ekip arkadaşınızın hesap kodu'),
      /^[\w-]{1,128}$/u.test(value) ? value : '',
      'required autocomplete="off" spellcheck="false" autocapitalize="none" maxlength="128" aria-describedby="' +
        hint +
        '"'
    ) +
    `<small id="${hint}">${tr(
      'Ask them to open Team access with their verified account and copy My account code. Invitations appear in the portal.',
      'Ekip arkadaşınız kendi hesabıyla Ekip erişimi ekranını açıp Hesap kodum bölümünden kodunu kopyalayabilir. Davet panelde görünür.'
    )}</small>`
  );
}

export function invite(
  c: Context,
  user: Actor,
  team: Directory,
  scope: string,
  emailEnabled: boolean,
  member?: Person,
  draft?: URLSearchParams
) {
  const tr = t(c),
    names = labels(c),
    help = roleHelp(c);
  const { p } = team;
  check(member?.id !== user.id, 403);
  const add = member ? tr('Add roles', 'Rol ekle') : tr('Invite a teammate', 'Üye davet et');
  const colleagues = [...team.people.values()].filter((person) => person.id !== user.id && person.active);
  const choose =
    member || !colleagues.length || team.expired
      ? ''
      : `<details class="account-info"><summary>${tr('Assign roles to an existing member', 'Mevcut üyeye rol ekle')}</summary>
 <form action="/team" method="get" class="team-filter">
 ${hidden('domain', p.domain) + hidden('view', 'invite') + hidden('scope', scope) + hidden('lang', lang(c))}
 <label>${tr('Team member', 'Ekip üyesi')}<select name="person" required><option value="">${tr('Select a member', 'Üye seçin')}</option>
 ${colleagues.map((person) => `<option value="${esc(person.key)}">${esc(person.email)}</option>`).join('')}</select></label>
 <button class="secondary">${tr('Choose roles', 'Rolleri seç')}</button></form></details>`;
  const who = member ? identity(c, member, user, team) + hidden('target', member.id) : codeInput(c, draft);
  const held = (page: string) => [
    ...new Set([...(member?.grants.get(page) ?? []), ...(!page && member?.id === p.owner ? ['admin'] : [])]),
  ];
  const option = (id: string) =>
    `<option value="${esc(id)}" data-held="${held(id).join(' ')}"${scope === id ? ' selected' : ''}>${esc(scopeLabel(c, team, id))}</option>`;
  const picker = `<label>${tr('Where should these roles apply?', 'Bu roller nerede geçerli olsun?')}
 <select name="page" aria-describedby="scope-help">${option('')}${team.pages.map((x) => option(x.id)).join('')}</select></label>
 <small id="scope-help">${tr('Platform roles apply across the platform, including future pages. A page role applies only to the selected address.', 'Platform düzeyindeki roller sonradan eklenen sayfalarda da geçerlidir. Bir sayfa seçerseniz yetki yalnızca o adresle sınırlı kalır.')}</small>`;
  const cards = (
    group: readonly Role[],
    wide = false
  ) => `<fieldset class="role-set"${wide ? ' data-platform-only' + (scope ? ' hidden' : '') : ''}>
 <legend>${wide ? tr('Platform duties', 'Platform görevleri') : tr('Page access', 'Sayfa rolleri')}</legend><div class="role-grid">${group
   .map((role) => {
     const assigned = held(scope).includes(role);
     const inherited = scope && held('').includes(role);
     return `<label class="role-option"><input type="checkbox" name="role" value="${role}"${assigned || (wide && scope) ? ' disabled' : draft?.getAll('role').includes(role) ? ' checked' : ''}>
   <span><strong>${names[role]}</strong><small>${help[role]}</small><em data-role-state${!assigned && !inherited ? ' hidden' : ''}>${assigned ? tr('Already assigned', 'Zaten atanmış') : inherited ? tr('Also assigned on the platform', 'Platformda da atanmış') : ''}</em></span></label>`;
   })
   .join('')}</div></fieldset>`;
  const details = `<div class="team-entry">${who}${picker}</div>
 <noscript>${hidden('shownScope', scope)}<p>${tr('Refresh roles after changing the scope.', 'Kapsamı değiştirdiğinizde rolleri yenileyin.')}</p>${button(tr('Refresh roles', 'Rolleri yenile'), 'scope', true)}</noscript>
 <p class="role-help">${tr('Select one or more roles. Assign only the access needed.', 'Bir veya daha fazla rol seçin. Yalnızca ihtiyaç duyulan yetkileri verin.')}</p>
 ${cards(pageRoles)}${cards(platformOnly, true)}
 <p data-complete hidden role="status">${tr('All roles in this scope are already assigned. Choose another scope.', 'Bu kapsamdaki tüm roller zaten atanmış. Farklı bir kapsam seçin.')}</p>
 <div class="team-note"><strong data-review-scope>${esc(scopeLabel(c, team, scope))}</strong>
 <small>${tr(
   'An independent administrator or two operations reviewers must approve. The recipient must then accept in the portal.',
   'Önce bağımsız bir yönetici veya iki operasyon görevlisi onaylar. Ardından ekip arkadaşınız panelden kabul eder.'
 )} ${emailEnabled
   ? tr('The recipient may receive an invitation email after approval.', 'Onaydan sonra alıcıya davet e-postası gönderilebilir.')
   : tr('No invitation email is scheduled. Delivery settings are checked again at approval.', 'Davet e-postası planlanmaz. Gönderim ayarları onay sırasında tekrar kontrol edilir.')
 }</small></div>`;
  return `<section class="team-editor"><h2>${add}</h2>${choose}
 ${!member && !team.expired ? `<small>${Math.max(0, team.count.limit - team.count.used - team.count.reserved)} ${tr('seats available. Existing members can take more roles without a new seat.', 'boş yer var. Mevcut üyelere ek rol vermek için yeni yer gerekmez.')}</small>` : ''}
 ${team.expired ? tr('Renew the platform term to add roles.', 'Rol eklemek için hizmet süresini yenileyin.') : command(c, user, p.domain, p.version, ['invite'], details)}
 </section>`;
}

export function memberView(
  c: Context,
  user: Actor,
  team: Directory,
  person: Person,
  scope: string,
  draft?: URLSearchParams
) {
  const tr = t(c),
    names = labels(c),
    help = roleHelp(c);
  const self = user.id === person.id;
  const { p } = team;
  const groups = scope ? [scope] : [...person.grants.keys()];
  if (!scope && person.id === p.owner && !groups.includes('')) groups.unshift('');
  const add = (id: string) =>
    self || team.expired || !person.active
      ? ''
      : link(c, teamPath(p.domain, 'invite', id, person.key), tr('Add roles', 'Rol ekle'), true);
  const details = groups
    .map((id) => {
      const assigned = person.grants.get(id) ?? [];
      const inactive = !!id && !team.pages.some((x) => x.id === id);
      const own = person.id === p.owner && !id;
      const fromPlatform = scope ? (person.grants.get('') ?? []).filter((role) => pageRoles.includes(role)) : [];
      const all = [...new Set<Role>([...(own ? ['admin' as const] : []), ...assigned, ...fromPlatform])];
      const removable = assigned.filter((role) => !self && !inactive && (id || !protectedDuty(team, person, role)));
      const checked = draft?.get('page') === id ? draft.getAll('role') : [];
      const list = all
        .map((role) => {
          const blocked = !id && protectedDuty(team, person, role);
          const inherited = id && person.grants.get('')?.includes(role);
          const reason =
            own && role === 'admin'
              ? tr('Included with ownership', 'Sahiplikten gelir')
              : blocked
                ? tr('Assign a replacement first', 'Önce başka birine bu görevi verin')
                : inherited
                  ? assigned.includes(role)
                    ? tr('Also granted on the platform', 'Platformdan da geliyor')
                    : tr('Inherited from the platform', 'Platformdan geliyor')
                  : '';
          return `<div class="role-line"><div><strong>${names[role]}</strong><small>${help[role]}</small></div>${reason ? '<small>' + reason + '</small>' : ''}</div>`;
        })
        .join('');
      const remove = removable.length
        ? `<details class="role-removal"${draft?.get('page') === id ? ' open' : ''}><summary>${tr('Remove roles', 'Rol kaldır')}</summary>
   ${command(
     c,
     user,
     p.domain,
     p.version,
     ['remove'],
     hidden('target', person.id) +
       hidden('page', id) +
       `<fieldset><legend>${tr('Select roles to remove', 'Kaldırılacak rolleri seçin')}</legend>${removable.map((role) => `<label><input type="checkbox" name="role" value="${role}"${checked.includes(role) ? ' checked' : ''}> ${names[role]}</label>`).join('')}</fieldset>
    <p>${tr(
      'Approval signs this person out and cancels related pending requests. Other scopes stay in place. Removing the final role ends membership unless this person owns the platform.',
      'Onaydan sonra kişinin oturumları kapanır ve ilgili bekleyen istekler iptal edilir. Diğer kapsamlardaki roller korunur. Platform sahibi dışındaki bir kişinin son rolü kaldırıldığında üyeliği sona erer.'
    )}</p>`
   )}
    </details>`
        : '';
      return `<section class="role-group"><h3>${esc(scopeLabel(c, team, id))}</h3>${list || '<p>' + tr('No page roles assigned.', 'Sayfa rolü atanmamış.') + '</p>'}${remove}</section>`;
    })
    .join('');
  return `<section><div class="team-split">${identity(c, person, user, team)}${add(scope)}</div>
 ${self ? '<p>' + tr('Ask another administrator to change your roles.', 'Rollerinizi değiştirmek için başka bir yöneticiden yardım isteyin.') + '</p>' : ''}
 <details class="account-info"><summary>${tr('Account code', 'Hesap kodu')}</summary><code>${esc(person.id)}</code></details></section>
 <h2>${tr('Assigned roles', 'Atanmış roller')}</h2>
 ${
   scope
     ? `<p>${tr('Here you can remove only roles assigned directly to this page.', 'Buradan yalnızca bu sayfaya doğrudan atanan rolleri kaldırabilirsiniz.')} ${link(c, teamPath(p.domain, 'member', '', person.key), tr('See all roles', 'Tüm rolleri gör'))}</p>`
     : self
       ? ''
       : `<p>${tr('To replace a role without interrupting access, wait until the member accepts the new role before removing the old one.', 'Rol değiştirirken erişimin kesilmemesi için üye yeni rolü kabul ettikten sonra eski rolü kaldırın.')}</p>`
 }${details}`;
}

export function advanced(c: Context, user: Actor, team: Directory, draft?: URLSearchParams) {
  const tr = t(c),
    names = labels(c),
    { p } = team;
  const current = Array.from(team.people.values()).filter((m) => team.status.custodians.has(m.id));
  const submitted = draft?.get('replaces') ?? '';
  const previous = /^[\w-]{1,128}$/u.test(submitted) ? submitted : '';
  const replacing = current.find((m) => m.id === previous);
  const select = `<label>${tr('Current custodian', 'Mevcut kurtarma sorumlusu')}<select name="replaces" required>
 <option value="">${tr('Choose a custodian', 'Sorumlu seçin')}</option>${current.map((m) => `<option value="${esc(m.id)}"${replacing === m ? ' selected' : ''}>${esc(m.email)}</option>`).join('')}</select></label>`;
  const prior =
    previous && !replacing
      ? `<label>${tr('Previous selection is no longer available', 'Önceki seçim artık kullanılamıyor')}<input name="replaces" value="${esc(previous)}" disabled></label>`
      : '';
  const replacement =
    prior +
    (current.length
      ? command(
          c,
          user,
          p.domain,
          p.version,
          ['custody'],
          select + codeInput(c, draft?.get('action') === 'custody' ? draft : undefined) + hidden('role', 'custodian')
        )
      : tr(
          'Assign a recovery custodian through the members list first.',
          'Önce üyeler bölümünden kurtarma sorumlusu atayın.'
        ));
  const transfer =
    p.owner === user.id
      ? `<section><h2>${names.transfer}</h2>
 <p>${tr(
   'After two reviews and acceptance, existing roles are cleared, subscribers are withdrawn and monitoring stops. The new owner must rebuild the team and verify the addresses again.',
   'İki onay ve kabulden sonra mevcut roller kaldırılır, abonelikler sonlandırılır ve izleme durur. Yeni sahip ekibi yeniden kurmalı ve adresleri tekrar doğrulamalıdır.'
 )}</p>
 ${command(c, user, p.domain, p.version, ['transfer'], codeInput(c, draft?.get('action') === 'transfer' ? draft : undefined, 'transfer-help'))}</section>`
      : '';
  return `<section><h2>${names.custody}</h2>
 <p>${tr(
   'After independent review and acceptance, the new custodian replaces the previous one. Their other roles remain in place.',
   'Bağımsız inceleme ve kabulden sonra kurtarma görevi yeni kişiye geçer. Önceki sorumlunun diğer rolleri korunur.'
 )}</p>${replacement}</section>${transfer}`;
}
