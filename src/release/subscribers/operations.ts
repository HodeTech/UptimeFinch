import type { Context, Hono } from 'hono';
import { escapeHtml as esc } from '../../web/html.ts';
import {
  account,
  body,
  button,
  check,
  field,
  form,
  hidden,
  day,
  minute,
  t,
  url,
  type Store,
  type Actor,
} from '../core.ts';
import type { Contract } from '../publication.ts';
import { identity } from '../identity.ts';
import { usage } from './ledger.ts';

const stamp = (at: number) => new Date(at).toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
export function deliveryReport(c: Context, store: Store, page: string, contract: Contract, owner: boolean) {
  const { db, now } = store,
    tr = t(c);
  const { binding } = identity(store, page);
  const labels: Record<string, string> = {
    projected: tr('Projected', 'Yayında'),
    queued: tr('Queued', 'Sırada'),
    submitted: tr('Accepted by sender', 'Gönderici kabul etti'),
    confirmed: tr('Delivered', 'Teslim edildi'),
    withheld: tr('Withheld', 'Durduruldu'),
    failed: tr('Failed', 'Başarısız'),
    uncertain: tr('Uncertain', 'Belirsiz'),
  };
  const reports = db.all<{
    eventId: number;
    revision: number;
    seq: number;
    approvedAt: number;
    at: number | null;
    notify: number;
    finished: number | null;
  }>(
    `SELECT e.eventId,e.revision,e.seq,e.approvedAt,r.at,e.notify,f.finished FROM publication_event e
 LEFT JOIN publication_receipt r USING(page,seq) LEFT JOIN fanout f USING(page,seq)
 WHERE e.page=? AND e.binding=? ORDER BY e.seq DESC LIMIT 30`,
    [page, binding]
  );
  const stats = db.all<{ seq: number; state: string; reason: string; n: number }>(
    `SELECT seq,CASE WHEN state='abandoned' AND accepted IS NOT NULL THEN CASE WHEN reason IN ('hard','soft','complaint') THEN 'failed' WHEN delivered IS NOT NULL THEN 'confirmed' ELSE 'submitted' END ELSE state END state,reason,count(*) n FROM delivery_intent WHERE page=? AND seq>=? GROUP BY 1,2,3`,
    [page, reports.at(-1)?.seq ?? 0]
  );
  const remedy: Record<string, string> = {
    late: tr(
      'Late acceptance after permanent cancellation. Never resend.',
      'Kalıcı iptalden sonra kabul bildirildi. Yeniden göndermeyin.'
    ),
    translation: tr('Review the missing language before expiry.', 'Süre dolmadan eksik çeviriyi inceleyin.'),
    capacity: tr(
      'Monthly limit reached. Review the plan with the owner.',
      'Aylık sınır doldu. Hesap sahibiyle paketi inceleyin.'
    ),
    projection: tr('Waiting for public readback.', 'Yayının doğrulanması bekleniyor.'),
    reconcile: tr(
      'Ask operations to reconcile the receipt. Do not resend.',
      'Operasyon ekibinden makbuzu incelemesini isteyin. Tekrar göndermeyin.'
    ),
    paused: tr('Sending paused. Contact operations.', 'Gönderim duraklatıldı. Operasyon ekibiyle görüşün.'),
    'after-handoff': tr(
      'Withdrawal after submission. Recall is unavailable.',
      'İletimden sonra iptal edildi. Geri alınamaz.'
    ),
  };
  for (const reason of ['authority', 'binding', 'retired', 'superseded'])
    remedy[reason] = tr(
      'Check the current publication and its authority.',
      'Güncel yayını ve yayın yetkisini kontrol edin.'
    );
  for (const reason of ['withdrawal', 'preferences', 'suppressed', 'qualification'])
    remedy[reason] = tr('Recipient permissions prevent delivery.', 'Alıcı izinleri gönderimi engelliyor.');
  for (const reason of ['refused', 'temporary', 'soft', 'hard', 'complaint'])
    remedy[reason] = tr(
      'Review delivery with operations before any further action.',
      'İşlem yapmadan önce operasyon ekibiyle teslimatı inceleyin.'
    );
  remedy.expired = tr('Expired after two hours.', 'İki saat sonra süresi doldu.');
  remedy.permanent = tr('Permanently canceled.', 'Kalıcı olarak iptal edildi.');
  remedy.adjusted = remedy.permanent!;
  remedy.rate = tr('Waiting for sending capacity.', 'Gönderim kapasitesi bekleniyor.');
  const timeline = reports
    .map((e) => {
      const rows = stats.filter((x) => x.seq === e.seq);
      const counts: Record<string, number> = {};
      for (const row of rows) {
        const state = ['pending', 'leased', 'submitting'].includes(row.state)
          ? 'queued'
          : ['held', 'abandoned'].includes(row.state)
            ? 'withheld'
            : row.state;
        counts[state] = (counts[state] ?? 0) + row.n;
      }
      const state = !e.at
        ? tr('Waiting for projection or superseded', 'Yayın bekliyor veya yerini yeni sürüm aldı')
        : labels.projected;
      const reason = [...new Set(rows.map((x) => remedy[x.reason]).filter(Boolean))].join(' ');
      const result = !e.notify
        ? tr('Page only', 'Yalnızca sayfa')
        : !e.at
          ? ''
          : !e.finished
            ? tr('Selecting recipients', 'Alıcılar belirleniyor')
            : !rows.length && e.at < now - 30 * day
              ? tr('Delivery detail retention ended.', 'Gönderim ayrıntılarının saklama süresi doldu.')
              : !rows.length
                ? tr('No matching subscriptions', 'Eşleşen abonelik yok')
                : '';
      return `<article><h3>#${e.eventId} · v${e.revision} · ${state}</h3><small>${stamp(e.at ?? e.approvedAt)}</small><p>${result} ${Object.entries(
        counts
      )
        .map(([k, v]) => labels[k] + ' ' + v)
        .join(' · ')}</p>${reason ? `<p>${reason}</p>` : ''}</article>`;
    })
    .join('');
  let plan = '';
  if (owner) {
    const u = usage(store, contract.domain, contract.plan);
    const { members, oldest } = db.get<{ members: number; oldest: number | null }>(
      `SELECT (SELECT count(*) FROM enrollment m JOIN page_identity i ON i.page=m.page AND i.binding=m.binding JOIN pages p ON m.page=p.id WHERE p.state='active' AND p.domain=? AND m.withdrawn IS NULL) members,
   (SELECT min(created) FROM delivery_intent WHERE domain=? AND state IN ('pending','held','leased','submitting','uncertain')) oldest`,
      [contract.domain, contract.domain]
    )!;
    plan = `<section><h2>${tr('Platform usage', 'Platform kullanımı')}</h2><p>${tr('Verified subscriptions', 'Doğrulanmış abonelikler')} ${members} / ${PLANS[contract.plan].subscribers}</p>
    <p>${tr('Emails accepted', 'Kabul edilen e-posta')} ${u.accepted} / ${u.limit} · ${tr('Reserved', 'Ayrılan')} ${u.reserved} · ${tr('Remaining', 'Kalan')} ${u.remaining}</p>
    <p>${tr('Monthly reset', 'Aylık yenileme')} · ${stamp(u.reset)}</p>
    <p>${tr('Oldest pending job (minutes)', 'En eski bekleyen iş (dakika)')} · ${oldest ? Math.max(0, Math.floor((now - oldest) / minute)) : '—'}</p>
    <small>${tr('At capacity, check pending receipts and plan limits. Withdrawals stay open.', 'Kota dolduğunda bekleyen makbuzları ve paket sınırlarını kontrol edin. Abonelikten çıkış açık kalır.')}</small></section>`;
  }
  return `${plan}<section><h2>${tr('Last 30 publication decisions', 'Son 30 yayın kararı')}</h2>${timeline || tr('No publications yet.', 'Henüz yayın yok.')}</section>`;
}
import { PLANS } from '../../domain/plans.ts';
function vote(store: Store, user: Actor, action: string, item: string) {
  const { db, now } = store;
  const staff = store.person(user.email)!;
  const identity = staff.identity ?? user.id;
  const first = db.get<{ identity: string; principal: string; credential: string; at: number }>(
    'SELECT * FROM sender_vote WHERE action=? AND item=?',
    [action, item]
  );
  if (first) {
    const peer = store.config.staff.find((x) => store.credential(x) === first.credential);
    if (peer?.roles.includes('operations') && first.at > now - 5 * minute) {
      check(first.identity !== identity && first.principal !== user.id, 409);
      db.run('DELETE FROM sender_vote WHERE action=? AND item=?', [action, item]);
      store.event(user.id, 'sender_' + action, item);
      return true;
    }
    db.run('DELETE FROM sender_vote WHERE action=? AND item=?', [action, item]);
  }
  db.run('INSERT INTO sender_vote VALUES(?,?,?,?,?,?)', [
    action,
    item,
    identity,
    user.id,
    store.credential(staff),
    now,
  ]);
  store.event(user.id, 'request_' + action, item);
  return false;
}
export function decisions(admin: Hono, store: Store) {
  admin.post('/sender', async (c) => {
    const f = await body(c, 2048),
      user = account(c, store, 'admin', f);
    const { db, now } = store;
    check(user.roles.includes('operations') && user.issued > now - 5 * minute, 403);
    const item = field(f, 'item'),
      action = field(f, 'action');
    db.transaction(() => {
      if (action === 'erased') {
        check(
          db.run(
            "UPDATE removal SET reviewer=?,reviewed=? WHERE receipt=? AND action='deletion' AND reviewed IS NULL",
            [user.id, now, item]
          ).changes,
          409
        );
        store.event(user.id, 'backup_reconciled', item);
        return;
      }
      if (action === 'adjust') {
        check(
          db.get(
            "SELECT 1 FROM delivery_intent d JOIN usage_entry u ON u.intent=d.id WHERE d.id=? AND d.state='abandoned' AND u.accepted IS NULL",
            [item]
          ),
          409
        );
        if (vote(store, user, action, item)) {
          db.run('DELETE FROM usage_entry WHERE intent=? AND accepted IS NULL', [item]);
          db.run("UPDATE delivery_intent SET reason='adjusted' WHERE id=?", [item]);
        }
        return;
      }
      if (action === 'abandon') {
        check(db.get("SELECT 1 FROM delivery_intent WHERE id=? AND state='uncertain'", [item]), 409);
        if (vote(store, user, action, item)) {
          db.run("UPDATE delivery_intent SET state='abandoned',reason='permanent',canceled=? WHERE id=?", [now, item]);
          db.run('UPDATE sender_control SET paused=?', [item]);
        }
      } else {
        check(
          action === 'resume' &&
            db.get('SELECT 1 FROM sender_control WHERE paused=? AND accounting=0', [item]) &&
            !db.get("SELECT 1 FROM delivery_intent WHERE state='uncertain'"),
          409
        );
        if (vote(store, user, action, item)) db.run('UPDATE sender_control SET paused=NULL');
      }
    });
    return c.redirect(url(c, '/diagnostics'), 303);
  });
}
export function controls(c: Context, store: Store, user: Actor) {
  const { db } = store,
    tr = t(c);
  const control = db.get<{ paused: string | null; accounting: number }>('SELECT paused,accounting FROM sender_control');
  const paused = control?.paused;
  const gap = control?.accounting;
  const pending = db.all<{ id: string; started: number }>(
    "SELECT id,started FROM delivery_intent WHERE state='uncertain' ORDER BY started,id LIMIT 25"
  );
  const adjustments = db.all<{ id: string; started: number }>(
    "SELECT id,started FROM delivery_intent d JOIN usage_entry u ON u.intent=d.id WHERE d.state='abandoned' AND u.accepted IS NULL ORDER BY started,id LIMIT 25"
  );
  const privacy = db.all<{ receipt: string; at: number }>(
    "SELECT receipt,at FROM removal WHERE action='deletion' AND reviewed IS NULL ORDER BY at,receipt LIMIT 25"
  );
  const votes = db.all<{ item: string; action: string }>('SELECT item,action FROM sender_vote WHERE at>?', [
    store.now - 5 * minute,
  ]);
  const action = (item: string, key: string, label: string) =>
    form(
      c,
      '/sender',
      hidden('item', item) +
        `<code>${esc(item)}</code> ${votes.some((x) => x.item === item && x.action === key) ? tr('Second operator required', 'İkinci operatör gerekli') : ''}` +
        button(label, key, true),
      user
    );
  if (!gap && !pending.length && !paused && !privacy.length && !adjustments.length) return '';
  return `<section><h2>${tr('Subscriber decisions', 'Abone işlemleri')}</h2><p>${tr('Sign in within five minutes. Two operators must independently approve permanent cancellation and then separately restore sending. Unresolved usage remains reserved.', 'Son beş dakika içinde giriş yapın. İki operatör kalıcı iptali ve ardından gönderimin yeniden açılmasını ayrı ayrı onaylamalıdır. Belirsiz kullanım kotadan ayrılır.')}</p>
 ${pending.map((x) => stamp(x.started) + action(x.id, 'abandon', tr('Cancel permanently without resend', 'Tekrar göndermeden kalıcı olarak iptal et'))).join('')}
 ${gap ? tr('Reconcile post-checkpoint usage offline before restoring sending.', 'Gönderimi açmadan önce yedek sonrasındaki kullanımı çevrimdışı doğrulayın.') : paused && !pending.length ? action(paused, 'resume', tr('Restore sending', 'Gönderimi yeniden aç')) : ''}
 ${adjustments.map((x) => stamp(x.started) + action(x.id, 'adjust', tr('Confirm documented non-acceptance and release reservation', 'Belgelenmiş reddi onayla ve kotayı serbest bırak'))).join('')}
 ${privacy.map((x) => stamp(x.at) + action(x.receipt, 'erased', tr('Live data deleted · confirm backup reconciliation', 'Canlı veri silindi · yedek mutabakatını doğrula'))).join('')}</section>`;
}
