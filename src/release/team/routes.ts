import type { Context, Hono } from 'hono';
import { AppError } from '../../lib/errors.ts';
import { issue, sessionState } from '../accounts/sessions.ts';
import { account, body, check, field, page, t, url, type Actor, type Store } from '../core.ts';
import { teamRole } from './authority.ts';
import { teamAction, type Command, type Action } from './commands.ts';
import type { Role } from './schema.ts';
import { render } from './views.ts';
import { receipt } from './requests.ts';

export { staffed, teamRole, applyPageRoles } from './authority.ts';

function screen(c: Context, store: Store, user: Actor, notice = '', draft?: URLSearchParams) {
  const tr = t(c);
  const title = user.portal === 'admin' ? tr('Access reviews', 'Erişim onayları') : tr('Team access', 'Ekip erişimi');
  const content = render(c, store, user, draft);
  const alternate = c.get('teamInvite')
    ? `<button type="submit" form="team-invite" hidden disabled></button>
      <button class="secondary" type="submit" form="team-invite" name="action" value="scope"
        lang="${tr('tr', 'en')}" formaction="/team?lang=${tr('tr', 'en')}" formnovalidate>${tr('Türkçe', 'English')}</button>`
    : undefined;
  return page(
    c,
    user.portal,
    title,
    '<div class="team-space">' + notice + content + '</div><script src="/ui/team.js" defer></script>',
    user,
    false,
    alternate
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
      return c.html(screen(c, store, user, receipt(c, store, user)));
    });
    app.post('/team', async (c) => {
      account(c, store, portal);
      const fields = await body(c, 4096),
        user = account(c, store, portal, fields);
      check(user.operations && (portal === 'management' || user.roles.includes('review')), 403);
      store.limit('team', user.id, 90);
      try {
        const action = field(fields, 'action');
        let scopeChanged = false;
        if (action === 'invite' && fields.has('shownScope')) {
          scopeChanged = field(fields, 'shownScope') !== field(fields, 'page');
          if (scopeChanged) fields.set('action', 'scope');
          fields.delete('shownScope');
        }
        if (field(fields, 'action') === 'scope') {
          check(portal === 'management' && teamRole(store, field(fields, 'domain'), user.id, 'admin'), 403);
          const message = scopeChanged
            ? `<p class="team-note" role="status">${t(c)(
                'Scope updated. Check the roles and submit again. No request has been sent.',
                'Kapsam güncellendi. Rolleri kontrol edip tekrar gönderin. Henüz istek oluşturulmadı.'
              )}</p>`
            : '';
          return c.html(screen(c, store, user, message, fields));
        }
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
            ? '&domain=' +
              encodeURIComponent(command.domain) +
              (['accept', 'decline', 'expire'].includes(command.action) ? '' : '&view=requests')
            : '';
        return c.redirect(url(c, '/team?receipt=' + id + domain), 303);
      } catch (e) {
        if (!(e instanceof AppError) || ![422, 409].includes(e.status)) throw e;
        const tr = t(c);
        const request = field(fields, 'action');
        const alert =
          e.status === 409
            ? tr(
                'Access, available seats or the request may have changed. Check the current assignments and pending requests before trying again.',
                'Roller, boş yerler veya istek değişmiş olabilir. Mevcut atamaları ve bekleyen istekleri kontrol edip yeniden deneyin.'
              )
            : (request === 'invite' || request === 'remove') && !fields.getAll('role').length
              ? tr('Select at least one role.', 'En az bir rol seçin.')
              : tr(
                  'Check the account code, scope and roles. Use the code from Team access on a verified account.',
                  'Hesap kodunu, kapsamı ve rolleri kontrol edin. Doğrulanmış hesabın Ekip erişimi ekranındaki kodu kullanın.'
                );
        return c.html(
          screen(c, store, user, '<p role="alert" tabindex="-1" autofocus>' + alert + '</p>', fields),
          e.status as 409 | 422
        );
      }
    });
  }
}
