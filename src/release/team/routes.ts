import type { Context, Hono } from 'hono';
import { randomToken } from '../../lib/crypto.ts';
import { AppError } from '../../lib/errors.ts';
import { escapeHtml as esc } from '../../web/html.ts';
import { issue, sessionState } from '../accounts/sessions.ts';
import {
  account,
  body,
  button,
  confirmAction,
  check,
  field,
  form,
  hidden,
  input,
  link,
  page,
  t,
  url,
  type Actor,
  type Store,
} from '../core.ts';
import { platform, roster, seats, teamRole } from './authority.ts';
import { teamAction, type Action, type Command, type Request } from './commands.ts';
import { roles, type Role } from './schema.ts';

export { staffed, teamRole, applyPageRoles } from './authority.ts';

function labels(c: Context) {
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
    invite: tr('Invite', 'Davet et'),
    remove: tr('Revoke role', 'Rolü kaldır'),
    transfer: tr('Transfer ownership', 'Sahipliği devret'),
    custody: tr('Reassign custodian', 'Kurtarma sorumlusunu değiştir'),
    approve: tr('Approve', 'Onayla'),
    accept: tr('Accept', 'Kabul et'),
    decline: tr('Decline', 'Reddet'),
    expire: tr('Release expired seat', 'Süresi dolan koltuğu serbest bırak'),
    cancel: tr('Cancel request', 'İsteği iptal et'),
    resend: tr('Resend for review', 'İncelemeye yeniden gönder'),
  };
}

function command(c: Context, u: Actor, domain: string, version: number, actions: Action[], fields = '') {
  const names = labels(c);
  return form(
    c,
    '/team',
    hidden('domain', domain) +
      hidden('version', version) +
      hidden('operation', randomToken(18)) +
      fields +
      actions
        .map((action, i) =>
          ['remove', 'transfer', 'custody'].includes(action)
            ? confirmAction(c, names[action], action, i > 0)
            : button(names[action], action, i > 0)
        )
        .join(''),
    u
  );
}

function describe(c: Context, r: Request) {
  const tr = t(c),
    names = labels(c);
  const duties = (JSON.parse(r.roles) as Role[]).map((x) => names[x]).join(', ');
  return `<h3>${esc(r.domain)} · ${names[r.purpose]}</h3><p>${esc(r.page || tr('All pages', 'Tüm sayfalar'))} · ${duties}</p>
    <p>${tr('Requested by', 'İsteyen')} <code>${esc(r.issuer)}</code> · ${tr('For', 'Alıcı')} <code>${esc(r.target)}</code>
    ${r.replaces ? tr('Replacing', 'Önceki sorumlu') + ' ' + esc(r.replaces) : ''}</p>
    <small>${esc(r.id)} · v${r.generation} · ${tr('Expires', 'Bitiş')} ${new Date(r.expires).toISOString()}</small>`;
}

function queue(c: Context, store: Store, user: Actor, domain?: string) {
  const { db, now } = store;
  const staff = user.portal === 'admin';
  const params = staff ? [user.id] : [domain ?? user.id];
  const filter = staff
    ? `r.state='review' AND r.witness=1 AND NOT EXISTS(
   SELECT 1 FROM team_vote v WHERE v.request=r.id AND v.generation=r.generation AND v.actor=?)`
    : domain
      ? "r.domain=? AND r.state IN('review','pending')"
      : "r.target=? AND r.state='pending'";
  const after = c.req.query('after') ?? '';
  const rows = db.all<Request>(
    `SELECT r.* FROM team_request r JOIN platform_term t USING(domain)
   WHERE t.retired IS NULL AND ${filter} AND r.expires>? AND (r.expires,r.id)>(?,?)
   ORDER BY r.expires,r.id LIMIT 26`,
    [...params, domain ? 0 : now, Number(after.split('.')[0]), after.split('.')[1] ?? '']
  );
  const items = rows
    .slice(0, 25)
    .map((r) => {
      const actions: Action[] = [];
      if (staff) actions.push('approve');
      else if (!domain) actions.push('accept', 'decline');
      else if (r.expires <= now) actions.push('expire');
      else {
        if (!r.witness && r.state === 'review' && r.issuer !== user.id && r.target !== user.id) actions.push('approve');
        if (r.issuer === user.id) actions.push('resend');
        actions.push('cancel');
      }
      const tr = t(c);
      const state =
        r.state === 'pending'
          ? tr('Awaiting acceptance', 'Kabul bekliyor')
          : r.witness
            ? tr('Two staff reviews required', 'İki görevli incelemesi gerekiyor')
            : tr('Administrator review', 'Yönetici incelemesi');
      return (
        '<section>' +
        describe(c, r) +
        '<p>' +
        state +
        '</p>' +
        command(c, user, r.domain, r.version, actions, hidden('request', r.id)) +
        '</section>'
      );
    })
    .join('');
  const edge = rows[24];
  const more =
    edge && rows.length > 25
      ? link(
          c,
          '/team?' +
            (domain ? 'domain=' + encodeURIComponent(domain) + '&' : '') +
            'after=' +
            edge.expires +
            '.' +
            edge.id,
          t(c)('Next', 'Sonraki')
        )
      : '';
  const empty = staff || domain
    ? t(c)('No pending access requests here.', 'Bu görünümde bekleyen erişim talebi yok.')
    : t(c)('You have no pending invitations.', 'Bekleyen ekip davetiniz yok.');
  return (items || '<p class="empty-panel">' + empty + '</p>') + more;
}

function manage(c: Context, store: Store, user: Actor, domain: string, draft?: URLSearchParams) {
  const tr = t(c),
    names = labels(c);
  check(teamRole(store, domain, user.id, 'admin'), 403);
  const p = platform(store, domain);
  const count = seats(store, domain);
  const status = roster(store, domain);
  const pages = store.db.all<{ id: string; host: string }>(
    "SELECT id,host FROM pages WHERE domain=? AND state='active' ORDER BY host LIMIT 10",
    [domain]
  );
  const cursor = c.req.query('grant') ?? '';
  check(!cursor || /^[\w-]{1,128}\.[\w-]{0,128}\.\w{1,12}$/u.test(cursor));
  const grantRows = store.db.all<{ principal: string; page: string; role: Role }>(
    'SELECT principal,page,role FROM team_grant WHERE domain=? AND (principal,page,role)>(?,?,?) ORDER BY principal,page,role LIMIT 26',
    [domain, ...(cursor ? cursor.split('.') : ['', '', ''])]
  );
  const next = grantRows[24];
  const memberList = grantRows
    .slice(0, 25)
    .map((row) => {
      const fields = hidden('target', row.principal) + hidden('page', row.page) + hidden('role', row.role);
      const action = row.principal === user.id ? '' : command(c, user, domain, p.version, ['remove'], fields);
      return `<li><code>${esc(row.principal)}</code> · ${names[row.role]} · ${esc(row.page || domain)}${action}</li>`;
    })
    .join('');
  const who = input(
    'target',
    tr('Verified account reference', 'Doğrulanmış hesap referansı'),
    draft?.get('target')?.slice(0, 128) ?? '',
    'required maxlength="128"'
  );
  const invitation =
    who +
    '<label>' +
    tr('Scope', 'Kapsam') +
    '<select name="page"><option value="">' +
    tr('Platform and all pages', 'Platform ve tüm sayfalar') +
    '</option>' +
    pages
      .map(
        (x) => `<option value="${esc(x.id)}"${draft?.get('page') === x.id ? ' selected' : ''}>${esc(x.host)}</option>`
      )
      .join('') +
    '</select></label><fieldset><legend>' +
    tr('Requested roles', 'İstenen roller') +
    '</legend>' +
    roles
      .map(
        (role) =>
          `<label><input type="checkbox" name="role" value="${role}"${draft?.getAll('role').includes(role) ? ' checked' : ''}> ${names[role]}</label>`
      )
      .join('') +
    '</fieldset>';
  const transfer =
    p.owner === user.id
      ? `<details><summary>${names.transfer}</summary><p>${tr(
          'This removes existing roles and public access. The new owner must rebuild the team and prove the host again.',
          'Mevcut roller ve genel erişim kaldırılır. Yeni sahip ekibi kurmalı ve adresi yeniden doğrulamalıdır.'
        )}</p>
    ${command(c, user, domain, p.version, ['transfer'], who)}</details>`
      : '';
  return (
    link(c, '/team', tr('All teams', 'Tüm ekipler')) +
    `<section><h2>${esc(domain)}</h2><p>${tr('Owner', 'Sahip')} <code>${esc(p.owner)}</code></p>
    <p>${tr('Seats used', 'Kullanılan koltuk')} ${count.used} / ${count.limit} · ${tr('Reserved', 'Ayrılan')} ${count.reserved}</p>
    <p>${tr('Administrators', 'Yöneticiler')} ${status.admins.size}/2 · ${tr('Custodians', 'Kurtarma sorumluları')} ${status.custodians.size}/2 ·
     ${status.publishers ? tr('Both publisher duties covered', 'İki yayıncı da hazır') : tr('Assign distinct primary and backup publishers', 'Ayrı asıl ve yedek yayıncılar atayın')}</p>
    <ul>${memberList}</ul>${
      next && grantRows.length > 25
        ? link(
            c,
            '/team?domain=' + encodeURIComponent(domain) + '&grant=' + [next.principal, next.page, next.role].join('.'),
            tr('More roles', 'Diğer roller')
          )
        : ''
    }</section>
    <section><h2>${tr('Invite a teammate', 'Ekip üyesi davet et')}</h2><p>${tr(
      'Ask for their account reference from Team. Page roles include publishers, responder, viewer and support. Invitations appear here after review.',
      'Ekip ekranındaki hesap referansını isteyin. Sayfa rolleri yayıncılar, müdahale sorumlusu, izleyici ve destektir. Davetler incelemeden sonra burada görünür.'
    )}</p>
    ${command(c, user, domain, p.version, ['invite'], invitation)}
    <details><summary>${names.custody}</summary>
    ${command(c, user, domain, p.version, ['custody'], who + input('replaces', tr('Previous custodian reference', 'Önceki sorumlu referansı'), draft?.get('replaces')?.slice(0, 128) ?? '') + hidden('role', 'custodian'))}</details>
    ${transfer}</section><h2>${tr('Access requests', 'Erişim istekleri')}</h2>` +
    queue(c, store, user, domain)
  );
}

function render(c: Context, store: Store, user: Actor, draft?: URLSearchParams) {
  const tr = t(c);
  if (user.portal === 'admin') {
    check(user.roles.includes('review'), 403);
    return queue(c, store, user);
  }
  const domain = c.req.query('domain') ?? draft?.get('domain');
  if (domain && (!draft || teamRole(store, domain, user.id, 'admin'))) return manage(c, store, user, domain, draft);
  const teams = store.db.all<{ domain: string }>(
    `SELECT p.domain FROM platforms p JOIN platform_term t USING(domain)
    WHERE p.domain>? AND t.retired IS NULL AND (p.owner=? OR EXISTS (SELECT 1 FROM team_grant g WHERE g.domain=p.domain AND g.principal=? AND g.role='admin'))
    ORDER BY p.domain LIMIT 26`,
    [c.req.query('from') ?? '', user.id, user.id]
  );
  return (
    '<p>' +
    tr('Your account reference', 'Hesap referansınız') +
    ' <code>' +
    esc(user.id) +
    '</code></p>' +
    (teams.length
      ? '<h2>' + tr('Choose a platform to manage access', 'Erişimi yönetmek için platform seçin') + '</h2><ul class="destinations">' +
        teams.slice(0, 25).map((row) => '<li>' + link(c, '/team?domain=' + encodeURIComponent(row.domain), row.domain) + '</li>').join('') +
        '</ul>'
      : '<p>' + tr('To join a team, share your account reference with its administrator. Accept the invitation below.',
        'Bir ekibe katılmak için hesap referansınızı ekip yöneticisiyle paylaşın. Gelen daveti aşağıdan kabul edebilirsiniz.') + '</p>') +
    (teams.length > 25
      ? link(c, '/team?from=' + encodeURIComponent(teams[24]!.domain), tr('More teams', 'Diğer ekipler'))
      : '') +
    '<h2>' +
    tr('Invitations', 'Davetler') +
    '</h2>' +
    queue(c, store, user)
  );
}

function decode(fields: URLSearchParams) {
  const action = field(fields, 'action') as Action;
  const open = ['invite', 'remove', 'transfer', 'custody'].includes(action);
  const expected = open ? ['page', 'role', 'target', 'replaces'] : ['request'];
  for (const name of fields.keys())
    check(['action', 'operation', 'csrf', 'domain', 'version', ...expected].includes(name), 400);
  const command: Command = {
    action,
    operation: field(fields, 'operation'),
    domain: field(fields, 'domain'),
    version: Number(field(fields, 'version')),
  };
  if (open) {
    command.target = field(fields, 'target').trim();
    command.roles = fields.getAll('role') as Role[];
    command.page = field(fields, 'page');
    command.replaces = field(fields, 'replaces') || undefined;
  } else {
    command.request = field(fields, 'request');
    check(command.request);
  }
  return command;
}

export function teamRoutes(management: Hono, admin: Hono, store: Store) {
  for (const portal of ['management', 'admin'] as const) {
    const app = portal === 'management' ? management : admin;
    app.get('/team', (c) => {
      const user = account(c, store, portal);
      check(user.operations, 403);
      const after = c.req.query('after');
      check(after === undefined || /^\d{1,15}\.[\w-]{24}$/u.test(after));
      const receipt = c.req.query('receipt');
      const notice =
        receipt && store.db.get('SELECT 1 FROM team_receipt WHERE actor=? AND request=?', [user.id, receipt])
          ? '<p role="status">' + t(c)('Recorded', 'Kaydedildi') + ' <code>' + esc(receipt) + '</code></p>'
          : '';
      return c.html(page(c, portal, t(c)('Team access', 'Ekip erişimi'), notice + render(c, store, user), user));
    });
    app.post('/team', async (c) => {
      const fields = await body(c, 4096),
        user = account(c, store, portal, fields);
      check(user.operations && (portal === 'management' || user.roles.includes('review')), 403);
      store.limit('team', user.id, 90);
      try {
        const command = decode(fields);
        const id = store.db.transaction(() => {
          const result = teamAction(store, user, command);
          if (command.action === 'accept' && !result.replay) {
            const session = sessionState(store, user.id, user.sessionId!);
            check(session, 401);
            issue(c, store, user.id, user.plan, session.issued, session.started, session.revision, session.expires);
          }
          return result.id;
        });
        const domain =
          portal === 'management' && teamRole(store, command.domain, user.id, 'admin')
            ? '&domain=' + encodeURIComponent(command.domain)
            : '';
        return c.redirect(url(c, '/team?receipt=' + id + domain), 303);
      } catch (e) {
        if (!(e instanceof AppError) || ![422, 409].includes(e.status)) throw e;
        const tr = t(c);
        const alert =
          e.status === 409
            ? tr(
                'Check the current seats, duties and request version. Refresh before trying again.',
                'Güncel koltukları, görevleri ve istek sürümünü kontrol edin. Yenileyip tekrar deneyin.'
              )
            : tr(
                'Check the account reference, scope and roles.',
                'Hesap referansını, kapsamı ve rolleri kontrol edin.'
              );
        return c.html(
          page(
            c,
            portal,
            tr('Team access', 'Ekip erişimi'),
            '<p role="alert" tabindex="-1" autofocus>' + alert + '</p>' + render(c, store, user, fields),
            user
          ),
          e.status as 409
        );
      }
    });
  }
}
