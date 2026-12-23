import type { Context, Hono } from 'hono';
import { AppError } from '../../lib/errors.ts';
import { account, body, field, page, t, url, type Actor, type Store } from '../core.ts';
import { ticket } from './model.ts';
import { supportAction } from './commands.ts';
import { detail, queue } from './views.ts';

export function supportRoutes(management: Hono, admin: Hono, store: Store) {
  for (const [app, portal] of [
    [management, 'management'],
    [admin, 'admin'],
  ] as const) {
    app.get('/support', (c) => {
      const user = account(c, store, portal);
      const id = c.req.query('id');
      const content = id ? detail(c, store, user, id) : queue(c, store, user);
      return c.html(page(c, portal, t(c)('Support cases', 'Destek talepleri'), content, user));
    });
    app.post('/support', async (c) => {
      const fields = await body(c, 40000),
        user = account(c, store, portal, fields);
      try {
        store.limit('support', user.id, 90);
        if (field(fields, 'action') === 'open') store.limit('support-open', user.id, 10);
        const { id, data, exportAfter } = supportAction(store, user, fields);
        if (data) {
          c.header('Content-Disposition', 'attachment; filename="' + data.filename + '"');
          c.header('Content-Type', 'application/json; charset=utf-8');
          return c.body(data.content);
        }
        const reply = ['reply', 'reopen'].includes(field(fields, 'action'));
        const count = reply && id ? ticket(store, user, id).publicVersion : undefined;
        const part =
          exportAfter !== undefined
            ? '&exportAfter=' + exportAfter + '#transcript'
            : count && count > 25
              ? '&after=' + (count - 25)
              : '';
        return c.redirect(url(c, '/support' + (id ? '?id=' + id : '')) + part, 303);
      } catch (error) {
        return failure(c, store, user, fields, error);
      }
    });
  }
}

function failure(c: Context, store: Store, user: Actor, fields: URLSearchParams, error: unknown) {
  const { portal } = user;
  if (!(error instanceof AppError)) throw error;
  const tr = t(c);
  const action = field(fields, 'action');
  if (error.status === 403 && portal === 'management' && action === 'open') {
    const warning =
      '<p role="alert" tabindex="-1" autofocus>' +
      tr(
        'Check the platform, topic and any inquiry receipt. Choose an available topic and re-enter any linking code.',
        'Platformu, konuyu ve varsa ileti referansını kontrol edin. Geçerli bir konu seçin ve varsa bağlantı kodunu yeniden girin.'
      ) +
      '</p>';
    return c.html(
      page(c, portal, tr('Check your case', 'Talebinizi kontrol edin'), warning + queue(c, store, user, fields), user),
      403
    );
  }
  if ((error.status === 409 || error.status === 403) && portal === 'admin' && user.roles.includes('support')) {
    const warning =
      '<p role="alert" tabindex="-1" autofocus>' +
      tr(
        'The case or assignment changed. Open it from the updated queue and review the latest reply.',
        'Talep veya atama değişti. Güncel listeden açıp son yanıtı inceleyin.'
      ) +
      '</p>';
    return c.html(
      page(c, portal, tr('Review the case', 'Talebi inceleyin'), warning + queue(c, store, user), user),
      error.status
    );
  }
  const conflict =
    error.status === 409 &&
    portal === 'management' &&
    ['reply', 'reopen', 'export', 'download', 'revoke'].includes(action);
  const throttled = error.status === 429 && portal === 'management' && ['open', 'reply', 'reopen'].includes(action);
  if (!conflict && !throttled && error.status !== 422) throw error;
  const id = field(fields, 'id');
  const message = throttled
    ? tr(
        'Please wait before trying again. Review the draft below.',
        'Tekrar denemeden önce bekleyin. Aşağıdaki taslağı gözden geçirin.'
      )
    : conflict && !['reply', 'reopen'].includes(action)
      ? tr(
          'Check the current transcript and request a new file if needed.',
          'Güncel yazışmayı kontrol edin ve gerekirse yeni bir dosya isteyin.'
        )
      : conflict
        ? tr(
            'The thread changed. Review the latest messages before sending your reply again.',
            'Yazışma değişti. Yanıtınızı yeniden göndermeden önce son mesajları inceleyin.'
          )
        : tr(
            'Check your selections. Use 1–3000 characters without control characters. Re-enter any confirmation code.',
            'Seçimlerinizi kontrol edin. Kontrol karakterleri olmadan 1–3000 karakter yazın. Varsa doğrulama kodunu yeniden girin.'
          );
  const warning = `<p role="alert" tabindex="-1" autofocus>${message}</p>`;
  const content = id ? detail(c, store, user, id, fields) : queue(c, store, user, fields);
  return c.html(
    page(c, portal, tr('Check your case', 'Talebinizi kontrol edin'), warning + content, user),
    error.status as 409 | 422 | 429
  );
}
