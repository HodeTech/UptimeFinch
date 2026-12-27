import { destinationRow, views } from '../management-ui.ts';
import type { Context, Hono } from 'hono';
import { randomToken } from '../../lib/crypto.ts';
import { escapeHtml as esc } from '../../web/html.ts';
import {
  reviewDomains,
  account,
  body,
  button,
  check,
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
import { currentSession, freshActor } from '../accounts/sessions.ts';
import { exitScope } from './continuity.ts';
import { term } from './deadlines.ts';

const path = '/retirement';
interface Request {
  id: string;
  domain: string;
  owner: string;
  session: string;
  version: number;
  scope: string;
  at: number;
}
function eligible(store: Store, user: Actor, domain: string) {
  const current = term(store, domain);
  check(
    user.portal === 'management' ? current.owner === user.id : reviewDomains(store, user.email).includes(domain),
    403
  );
  return current;
}
function active(store: Store, domain: string) {
  const row = store.db.get<Request>(
    'SELECT * FROM exit_request WHERE domain=? AND at>? ORDER BY at DESC,rowid DESC LIMIT 1',
    [domain, store.now - 5 * minute]
  );
  if (row?.scope === exitScope(store, domain) && currentSession(store, row.owner, row.session, true)) return row;
}
export function retirement(store: Store, user: Actor, domain: string, scope: string, reference: string) {
  freshActor(store, user);
  const row = eligible(store, user, domain);
  check(store.continuity && !store.onHold(), 503);
  check(row.retired === null && scope === exitScope(store, domain), 409);
  const prior = active(store, domain);
  if (user.portal === 'management') {
    if (prior) return prior.id;
    const id = randomToken(18);
    store.db.transaction(() => {
      store.db.run('INSERT INTO exit_request VALUES(?,?,?,?,?,?,?)', [
        id,
        domain,
        user.id,
        user.sessionId!,
        row.version,
        scope,
        store.now,
      ]);
      store.event(user.id, 'request_retirement', id, 'operations', { domain });
    });
    return id;
  }
  check(
    prior?.owner === row.owner &&
      prior.id === reference &&
      row.version === prior.version &&
      prior.at <= store.now,
    409
  );
  check(prior.owner !== user.id, 403);
  const receipt = store.hash('exit-decision', JSON.stringify([prior.id, prior.scope, user.id]));
  store.continuity.retire(domain, receipt, user.id);
  return receipt;
}
function closureQueue(c: Context, store: Store, user: Actor) {
  const tr = t(c);
  check(user.portal === 'admin' && user.roles.includes('review'), 403);
  const after = c.req.query('after') ?? '';
  check(/^[a-z0-9.-]{0,238}$/u.test(after));
  const queue = c.req.query('queue') ?? 'all';
  check(['all', 'pending', 'retained'].includes(queue));
  const filter = { pending: ' AND e.reviewAt IS NULL', retained: ' AND e.reviewAt IS NOT NULL' }[queue] ?? '';
  const rows = store.db.all<{ domain: string; reviewAt: number | null }>(
    `SELECT x.domain,e.reviewAt FROM platform_term x LEFT JOIN exit_receipt e USING(domain)
     WHERE x.domain IN (SELECT value FROM json_each(?)) AND x.domain>? AND (e.reviewAt IS NOT NULL OR
     (x.retired IS NULL AND EXISTS(SELECT 1 FROM exit_request r WHERE r.domain=x.domain AND r.at>?)))
     ${filter} ORDER BY x.domain LIMIT 26`,
    [JSON.stringify(reviewDomains(store, user.email)), after, store.now - 5 * minute]
  );
  const items = rows
    .slice(0, 25)
    .map((x) => {
      const request = x.reviewAt === null ? active(store, x.domain) : undefined;
      if (!request && x.reviewAt === null) return '';
      const deadline = x.reviewAt ?? request!.at + 5 * minute;
      const retention =
        deadline <= store.now
          ? tr('Retention review due', 'Saklama incelemesi gerekli')
          : tr('Retention review', 'Saklama incelemesi');
      const status = request ? tr('Confirm before', 'Son onay zamanı') : retention;
      return destinationRow(
        c,
        path + '?domain=' + x.domain,
        x.domain,
        status + ' · ' + new Date(deadline).toISOString(),
        request ? tr('Review closure', 'Kapanışı incele') : tr('View receipt', 'Makbuzu görüntüle')
      );
    })
    .join('');
  return (
    '<p class="lead">' +
    tr(
      'Confirm a closure within five minutes of the owner’s request. Review retention dates on closed platforms.',
      'Sahibin talebinden itibaren beş dakika içinde kapanışı onaylayın. Kapanan platformların saklama tarihlerini takip edin.'
    ) +
    '</p>' +
    views(c, tr('Closure filters', 'Kapanış filtreleri'), [
      [path, tr('All', 'Tümü'), queue === 'all'],
      [path + '?queue=pending', tr('Awaiting approval', 'Onay bekleyenler'), queue === 'pending'],
      [path + '?queue=retained', tr('Closure receipts', 'Kapanış makbuzları'), queue === 'retained'],
    ]) +
    (items
      ? '<ul class="work-list">' + items + '</ul>'
      : '<p class="empty-panel">' + tr('No closure requests.', 'Kapanış talebi yok.') + '</p>') +
    (rows.length > 25
      ? link(c, path + '?after=' + rows[24]!.domain + '&queue=' + queue, tr('Next', 'Sonraki'))
      : '') +
    (after ? link(c, path + '?queue=' + queue, tr('First page', 'İlk sayfa')) : '')
  );
}
function screen(c: Context, store: Store, user: Actor, domain: string) {
  if (!domain) return closureQueue(c, store, user);
  const tr = t(c);
  const row = eligible(store, user, domain);
  if (row.retired !== null) {
    const done = store.db.get<{ reference: string; reviewAt: number }>('SELECT * FROM exit_receipt WHERE domain=?', [
      domain,
    ]);
    check(done, 503);
    return (
      '<section><h2>' +
      esc(domain) +
      '</h2><p>' +
      tr('Access withdrawn. Keep this receipt.', 'Erişim kaldırıldı. Bu makbuzu saklayın.') +
      '</p><code>' +
      esc(done.reference) +
      '</code><p>' +
      (done.reviewAt <= store.now
        ? tr('Retention review due', 'Saklama incelemesi gerekli')
        : tr('Retention review', 'Saklama incelemesi tarihi')) +
      ' · ' +
      new Date(done.reviewAt).toISOString() +
      '</p></section>'
    );
  }
  const owner = user.portal === 'management';
  const pending = active(store, domain);
  check(owner || pending, 403);
  const controls =
    (owner || pending) && store.continuity
      ? form(
          c,
          path,
          hidden('domain', domain) +
            hidden('scope', exitScope(store, domain)) +
            hidden('reference', pending?.id ?? '') +
            input(
              'confirm',
              tr('Type the domain to confirm', 'Onaylamak için alan adını yazın'),
              '',
              'required autocomplete="off"'
            ) +
            button(
              owner ? tr('Request closure', 'Kapanış iste') : tr('Confirm withdrawal', 'Erişimi sonlandır'),
              owner ? 'request' : 'confirm'
            ),
          user
        )
      : '';
  return (
    '<section><h2>' +
    esc(domain) +
    '</h2><p>' +
    tr(
      'This permanently closes the platform, removes public and private pages and ends access for everyone. Export first. Unsubscribe and suppression records and the used trial are retained.',
      'Bu işlem platformu kalıcı olarak kapatır, açık ve özel sayfaları kaldırır ve herkesin erişimini sonlandırır. Önce verilerinizi indirin. Abonelikten çıkış, gönderim engeli ve kullanılan deneme kayıtları korunur.'
    ) +
    '</p>' +
    (owner ? link(c, '/migration', tr('Review exports', 'Dışa aktarımları incele')) : '') +
    '<p>' +
    tr(
      'A separate reviewer must confirm within five minutes. Signing out cancels a pending request.',
      'Beş dakika içinde farklı bir yetkili onaylamalıdır. Oturumu kapatmak bekleyen talebi iptal eder.'
    ) +
    '</p>' +
    (pending && owner
      ? '<p role="status">' + tr('Awaiting approval', 'Onay bekleniyor') + ' · ' + esc(pending.id) + '</p>'
      : controls ||
        '<p>' +
          tr(
            'Closure unavailable. Refresh the request or check the independent records.',
            'Kapanış kullanılamıyor. Talebi yenileyin veya bağımsız kayıtları kontrol edin.'
          ) +
          '</p>') +
    '</section>'
  );
}

export function retirementRoutes(management: Hono, admin: Hono, store: Store) {
  for (const portal of ['management', 'admin'] as const) {
    const app = portal === 'management' ? management : admin;
    app.get(path, (c) => {
      const user = account(c, store, portal);
      return c.html(
        page(
          c,
          portal,
          t(c)('Platform closure', 'Platform kapanışı'),
          (portal === 'admin' && c.req.query('domain')
            ? link(c, path, t(c)('← Closure requests', '← Kapanış talepleri'))
            : '') + screen(c, store, user, c.req.query('domain') ?? ''),
          user
        )
      );
    });
    app.post(path, async (c) => {
      account(c, store, portal);
      const f = await body(c),
        user = account(c, store, portal, f);
      store.limit('retirement', user.id, 12, minute);
      const domain = field(f, 'domain');
      check(
        domain &&
          domain === field(f, 'confirm') &&
          field(f, 'action') === (portal === 'management' ? 'request' : 'confirm')
      );
      retirement(store, user, domain, field(f, 'scope'), field(f, 'reference'));
      return c.redirect(url(c, path + '?domain=' + encodeURIComponent(domain)), 303);
    });
  }
}
