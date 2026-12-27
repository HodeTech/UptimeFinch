import { endorse, endorsedBy } from '../operations/endorsement.ts';
import { inspect, rebind, restoreUnits } from './recovery.ts';
import { continuity, senderMatches } from './journal.ts';
import { PLANS } from '../../domain/plans.ts';
import { sha256Hex } from '../../lib/crypto.ts';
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
  const before = Number(c.req.query('before') ?? Number.MAX_SAFE_INTEGER);
  check(Number.isSafeInteger(before) && before > 0);
  const reports = db.all<{
    eventId: number;
    revision: number;
    seq: number;
    approvedAt: number;
    at: number | null;
    notify: number;
    finished: number | null;
    skipped: string | null;
  }>(
    `SELECT e.eventId,e.revision,e.seq,e.approvedAt,r.at,e.notify,f.finished,k.reason skipped FROM publication_event e
 LEFT JOIN publication_skip k USING(page,seq) LEFT JOIN publication_receipt r USING(page,seq) LEFT JOIN fanout f USING(page,seq)
 WHERE e.page=? AND e.binding=? AND e.seq<? ORDER BY e.seq DESC LIMIT 31`,
    [page, binding, before]
  );
  const more = reports.length > 30;
  if (more) reports.pop();
  const stats = db.all<{ seq: number; state: string; reason: string; n: number }>(
    `SELECT seq,CASE WHEN state='abandoned' AND accepted IS NOT NULL THEN CASE WHEN reason IN ('hard','soft','complaint') THEN 'failed' WHEN delivered IS NOT NULL THEN 'confirmed' ELSE 'submitted' END ELSE state END state,reason,count(*) n FROM delivery_intent WHERE page=? AND seq>=? AND seq<? GROUP BY 1,2,3`,
    [page, reports.at(-1)?.seq ?? before, before]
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
      const state = e.skipped
        ? tr('Superseded before publication · delivery withheld', 'Yayımdan önce değişti · gönderim yapılmadı')
        : !e.at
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
  return `${plan}<section><h2>${tr('Publication decisions', 'Yayın kararları')}</h2>${timeline || tr('No publications yet.', 'Henüz yayın yok.')}${more ? `<a href="${esc(url(c, '/page?id=' + page + '&tab=delivery&before=' + reports.at(-1)!.seq))}">${tr('Earlier decisions', 'Önceki kararlar')}</a>` : ''}</section>`;
}
function vote(store: Store, user: Actor, action: string, item: string, domain?: string) {
  const { db, now } = store;
  const staff = store.person(user.email)!;
  const identity = staff.identity ?? user.id;
  const credential=endorse(store,user);
  const first = db.get<{ identity: string; principal: string; credential: string; at: number }>(
    'SELECT * FROM sender_vote WHERE action=? AND item=?',
    [action, item]
  );
  if (first) {
    const peer = store.config.staff.find((x) => endorsedBy(store,first.principal,x,first.credential));
    if (
      peer?.roles.includes('operations') &&
      (!domain || (peer.roles.includes('privacy') && peer.privacyDomains?.includes(domain))) &&
      first.at > now - 5 * minute
    ) {
      check(first.identity !== identity && first.principal !== user.id, 409);
      db.run('DELETE FROM sender_vote WHERE action=? AND item=?', [action, item]);
      store.event(user.id, 'sender_' + action, item, 'subscriber');
      return true;
    }
    db.run('DELETE FROM sender_vote WHERE action=? AND item=?', [action, item]);
  }
  db.run('INSERT INTO sender_vote VALUES(?,?,?,?,?,?)', [
    action,
    item,
    identity,
    user.id,
    credential,
    now,
  ]);
  store.event(user.id, 'request_' + action, item, 'subscriber');
  return false;
}
function privacyScopes(store: Store, user: Actor) {
  const staff = store.person(user.email);
  return staff?.roles.includes('privacy') && staff.roles.includes('operations') ? (staff.privacyDomains ?? []) : [];
}
function evidenceDigest(f: URLSearchParams) {
  const evidence = field(f, 'evidence');
  check(/^[a-f0-9]{64}$/u.test(evidence), 403);
  return evidence;
}
function restricted(store: Store, user: Actor, offset: number) {
  const j = store.registry;
  if (!j) return [];
  j.current();
  const cutoff = store.now - 90 * day;
  return j.db
    .all<{ kind: string; reference: string; at: number }>(
      `SELECT 'suppression' kind,target reference,at FROM suppression WHERE ? AND at<=?
 UNION ALL SELECT 'withdrawal',receipt,at FROM revocation JOIN withdrawal_scope USING(generation) WHERE domain IN (SELECT value FROM json_each(?)) AND at<=? ORDER BY at,reference LIMIT 26 OFFSET ?`,
      [Number(user.roles.includes('suppression')), cutoff, JSON.stringify(privacyScopes(store, user)), cutoff, offset]
    )
    .map((row) => {
      const reference = store.hash('restricted/' + row.kind, row.reference);
      return {
        kind: row.kind,
        reference,
        at: row.at,
        reviewed: !!store.db.get('SELECT 1 FROM restricted_review WHERE kind=? AND reference=? AND at>?', [
          row.kind,
          reference,
          cutoff,
        ]),
      };
    });
}
export function decisions(admin: Hono, store: Store) {
  admin.post('/sender', async (c) => {
    account(c, store, 'admin');
    const f = await body(c, 2048),
      user = account(c, store, 'admin', f);
    const { db, now } = store;
    check(user.roles.includes('operations') && user.issued > now - 5 * minute, 403);
    store.limit('sender-action', user.id, 120, minute);
    const item = field(f, 'item'),
      action = field(f, 'action');
    db.transaction(() => {
      if (action === 'erased') {
        const evidence = evidenceDigest(f),
          purpose = field(f, 'purpose');
        const pending = db.get<{ domain: string; page: string }>(
          "SELECT domain,page FROM removal WHERE receipt=? AND action='deletion' AND reviewed IS NULL",
          [item]
        );
        check(
          pending?.domain &&
            pending.page &&
            privacyScopes(store, user).includes(pending.domain) &&
            purpose === 'backup-erasure',
          403
        );
        const registry = store.registry;
        check(registry, 503);
        registry.current();
        check(
          registry.db.get(
            "SELECT 1 FROM revocation JOIN withdrawal_scope USING(generation) WHERE receipt=? AND action='deletion' AND domain=? AND page=?",
            [item, pending.domain, pending.page]
          ),
          403
        );
        const proposal = item + '.' + sha256Hex(JSON.stringify([pending.domain, pending.page, purpose, evidence]));
        if (vote(store, user, action, proposal, pending.domain)) {
          check(
            db.run(
              'UPDATE removal SET purpose=?,evidence=?,reviewer=?,reviewed=? WHERE receipt=? AND reviewed IS NULL',
              [purpose, evidence, user.id, now, item]
            ).changes,
            409
          );
          store.event(user.id, 'backup_reconciled', item, 'subscriber');
        }
        return;
      }
      if (action === 'retain') {
        const evidence = evidenceDigest(f);
        check(privacyScopes(store, user).length || user.roles.includes('suppression'), 403);
        const offset = Number(field(f, 'offset'));
        check(Number.isSafeInteger(offset) && offset >= 0);
        const due = restricted(store, user, offset).find((row) => row.reference === item && !row.reviewed);
        check(due, 409);
        db.run("INSERT OR REPLACE INTO restricted_review VALUES(?,?,?,?,'retain-protection',?)", [
          due.kind,
          item,
          now,
          user.id,
          evidence,
        ]);
        store.event(user.id, 'retain_protection', item, 'subscriber');
        return;
      }
      if (action === 'accounting' || action === 'rotate') {
        const j = store.registry;
        check(j, 503);
        const evidence = evidenceDigest(f),
          resolution = field(f, 'resolution');
        j.db.transaction(() => {
          const plan = inspect(store, j);
          check(plan.digest === item, 409);
          const key = item + '.' + sha256Hex(JSON.stringify([evidence, resolution]));
          if (vote(store, user, action, key)) {
            if (action === 'rotate') rebind(store, plan);
            else restoreUnits(store, plan, evidence, resolution);
            store.event(user.id, 'evidence_' + action, evidence, 'subscriber');
          }
        });
        return;
      }
      check(!db.get('SELECT 1 FROM sender_control WHERE accounting=1'), 409);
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
        const registry = store.registry;
        check(registry && senderMatches(store), 409);
        registry.db.transaction(() => {
          const { state, latest } = continuity(store, registry);
          check(state.handoff === latest, 409);
          const snapshot = item.startsWith('rotation-') ? evidenceDigest(f) : null;
          if (vote(store, user, action, snapshot ? item + '.' + snapshot : item)) {
            if (snapshot) store.event(user.id, 'rotation_checkpoint', snapshot, 'subscriber');
            db.run('UPDATE sender_control SET paused=NULL');
          }
        });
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
  const privacy = db.all<{ receipt: string; at: number; domain: string; page: string }>(
    "SELECT receipt,at,domain,page FROM removal WHERE action='deletion' AND domain IN (SELECT value FROM json_each(?)) AND page IS NOT NULL AND reviewed IS NULL ORDER BY at,receipt LIMIT 25",
    [JSON.stringify(privacyScopes(store, user))]
  );
  const votes = db.all<{ item: string; action: string }>('SELECT item,action FROM sender_vote WHERE at>?', [
    store.now - 5 * minute,
  ]);
  const evidence = `<label>${tr('Evidence SHA-256', 'Kanıt SHA-256')}<input name="evidence" required pattern="[a-f0-9]{64}" maxlength="64"></label>`;
  const action = (item: string, key: string, label: string, fields = '') =>
    form(
      c,
      '/sender',
      hidden('item', item) +
        `<code>${esc(item)}</code> ${votes.some((x) => (x.item === item || x.item.startsWith(item + '.')) && x.action === key) ? tr('Second operator required', 'İkinci operatör gerekli') : ''}` +
        fields +
        button(label, key, true),
      user
    );
  if (!control) return '';
  const offset = Number(c.req.query('offset') ?? 0);
  check(Number.isSafeInteger(offset) && offset >= 0);
  let audit = '';
  if (store.registry)
    try {
      const review = inspect(store, store.registry);
      const { state, configured, latest, rows } = review;
      const short = (x: string | null) => (x ? sha256Hex(x).slice(0, 12) : '—');
      audit = `<h3>${tr('Journal continuity', 'Günlük tutarlılığı')}</h3><p>${tr('Anchor · witness · cursor · checkpoint · latest', 'Kök · tanık · sıra · yedek · son')} <code>${short(state.anchor)} · ${short(state.witness)} · ${state.cursor} · ${short(state.handoff)} · ${short(latest)}</code></p>`;
      if (gap) {
        const input = rows[0]?.outcome
          ? ''
          : `<label>${tr('Independent result, refused or UTC milliseconds/receipt SHA-256', 'Bağımsız sonuç, refused veya UTC milisaniye/makbuz SHA-256')}<input required name="resolution"></label>`;
        audit +=
          rows
            .map(
              (x) =>
                `<p>${esc(x.domain)} · ${stamp(x.started)} · ${short(x.intent)} · ${esc(x.outcome ?? '?')} · ${short(x.receipt)}</p>`
            )
            .join('') +
          action(
            review.digest,
            'accounting',
            tr('Reconcile this batch and keep paused', 'Bu grubu doğrula ve duraklatmayı sürdür'),
            input + evidence
          );
      } else if (configured && state.sender && configured !== state.sender) {
        audit +=
          `<p>${esc(state.sender)} → ${esc(configured)}</p>` +
          action(
            review.digest,
            'rotate',
            tr('Approve sender change under pause', 'Duraklatılmış gönderici değişimini onayla'),
            evidence
          );
      }
      if (privacyScopes(store, user).length || user.roles.includes('suppression')) {
        const due = restricted(store, user, offset);
        audit += due
          .slice(0, 25)
          .filter((x) => !x.reviewed)
          .map(
            (x) =>
              stamp(x.at) +
              ' · ' +
              esc(x.kind) +
              action(
                x.reference,
                'retain',
                tr('Retain protection for review in 90 days', 'Korumayı sürdür ve 90 gün sonra incele'),
                hidden('offset', offset) + evidence
              )
          )
          .join('');
        if (due.length > 25)
          audit += `<a href="${esc(url(c, '/diagnostics?offset=' + (offset + 25)))}">${tr('More protected records', 'Diğer korunan kayıtlar')}</a>`;
      }
    } catch {
      audit = tr(
        'Journal or accounting evidence incomplete. Keep sending on hold.',
        'Günlük veya kullanım kanıtı eksik. Gönderimi kapalı tutun.'
      );
    }
  const after = Number(c.req.query('history') ?? 0);
  check(Number.isSafeInteger(after) && after >= 0);
  const history = db.all<{ id: string; state: string; reason: string; at: number }>(
    `SELECT id,state,reason,created at FROM delivery_intent WHERE state IN ('withheld','failed','uncertain')
  UNION ALL SELECT event,'quarantine',kind,received FROM feedback WHERE matched=0 ORDER BY at DESC,id LIMIT 26 OFFSET ?`,
    [after]
  );
  if (history.length)
    audit +=
      `<h3>${tr('Delivery exceptions · do not resend', 'Gönderim istisnaları · tekrar göndermeyin')}</h3>` +
      history
        .slice(0, 25)
        .map((x) => `<p>${stamp(x.at)} · ${esc(x.state)} · ${esc(x.reason ?? '—')} · <code>${esc(x.id)}</code></p>`)
        .join('');
  if (history.length > 25)
    audit += `<a href="${esc(url(c, '/diagnostics?history=' + (after + 25)))}">${tr('Earlier exceptions', 'Önceki istisnalar')}</a>`;
  return `<section><h2>${tr('Subscriber decisions', 'Abone işlemleri')}</h2><p>${tr('Sign in within five minutes. Two operators must independently approve permanent cancellation and then separately restore sending. Unresolved usage remains reserved.', 'Son beş dakika içinde giriş yapın. İki operatör kalıcı iptali ve ardından gönderimin yeniden açılmasını ayrı ayrı onaylamalıdır. Belirsiz kullanım kotadan ayrılır.')}</p>
 ${pending.map((x) => stamp(x.started) + action(x.id, 'abandon', tr('Cancel permanently without resend', 'Tekrar göndermeden kalıcı olarak iptal et'))).join('')}
 ${gap ? tr('Reconcile post-checkpoint usage offline before restoring sending.', 'Gönderimi açmadan önce yedek sonrasındaki kullanımı çevrimdışı doğrulayın.') : paused && !pending.length ? action(paused, 'resume', tr('Restore sending', 'Gönderimi yeniden aç'), paused.startsWith('rotation-') ? tr('Verified post-rotation checkpoint', 'Değişiklik sonrası doğrulanan yedek') + evidence : '') : ''}
 ${adjustments.map((x) => stamp(x.started) + action(x.id, 'adjust', tr('Confirm documented non-acceptance and release reservation', 'Belgelenmiş reddi onayla ve kotayı serbest bırak'))).join('')}
 ${privacy.map((x) => stamp(x.at) + ' · ' + esc(x.domain) + ' · ' + esc(x.page) + action(x.receipt, 'erased', tr('Confirm backup erasure with another reviewer', 'Yedek silme işlemini ikinci inceleyen ile doğrula'), `<label><input type="checkbox" required name="purpose" value="backup-erasure">${tr('Purpose · backup erasure', 'Amaç · yedek silme')}</label>` + evidence)).join('')}${audit}</section>`;
}
