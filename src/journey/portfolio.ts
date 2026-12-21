import type { Context, Hono } from 'hono';
import { PLATFORM_SCOPE } from '../platform-runtime.ts';
import type { StaffSession } from '../services/staff.ts';
import { escapeHtml as esc } from '../web/html.ts';
import { readForm } from '../web/http.ts';
import { hidden } from '../web/staff-session.ts';
import type { Desk, Capability } from './review.ts';
import type { Correction } from './billing.ts';
import { ensure, minute } from './identity.ts';
import { type Operations, type Ticket, type Invitation } from './operations.ts';
import { pagination, pageLinks, get, input, submit, view, select, type View } from './view.ts';
import { conversation, deadline, invoices, status, localState, roleNames } from './workspace.ts';

type Area = 'portfolio' | 'trial' | 'finance' | 'support' | 'audit' | 'operations' | 'seats';
const areaRole: Record<Area, Capability> = {
  portfolio: 'portfolio',
  trial: 'trial',
  finance: 'finance',
  support: 'support',
  audit: 'audit',
  operations: 'operations',
  seats: 'review',
};
function names({ t }: View) {
  return {
    portfolio: t('Customers', 'Müşteriler'),
    trial: t('Trials and licenses', 'Deneme ve lisanslar'),
    finance: t('Finance', 'Finans'),
    support: t('Support', 'Destek'),
    audit: t('Activity', 'Hareketler'),
    operations: t('Operations', 'Operasyon'),
    seats: t('Team reviews', 'Ekip incelemesi'),
  };
}
function allowed(desk: Desk, s: StaffSession, tab: string): tab is Area {
  if (!Object.hasOwn(areaRole, tab)) return false;
  if (tab === 'seats') return desk.has(s.userId, 'review') || desk.has(s.userId, 'approve');
  return desk.has(s.userId, areaRole[tab as Area]);
}
export function searchKey(value: string) {
  // Keep display text intact. Match both Turkish I variants in mixed-language names.
  return value.normalize('NFC').toLowerCase().replaceAll('i\u0307', 'i').replaceAll('ı', 'i');
}
export function landing(desk: Desk, s: StaffSession) {
  if (allowed(desk, s, 'seats')) return '/staff';
  const tab = Object.keys(areaRole).find((key) => allowed(desk, s, key));
  return tab ? '/office?tab=' + tab : '/staff/custody/claim';
}
export function navigation(desk: Desk, s: StaffSession, ui: View, current?: Area, managed = false) {
  return (
    (allowed(desk, s, 'seats')
      ? ui.destination('applications', '/staff', ui.t('Applications', 'Başvurular'), !current)
      : '') +
    Object.entries(names(ui))
      .filter(([k]) => allowed(desk, s, k))
      .map(([k, name]) => ui.destination(k, '/office?tab=' + k, name, k === current))
      .join('') +
    (managed
      ? ''
      : ui.destination('custody', '/staff/custody/claim', ui.t('Recovery assignments', 'Kurtarma görevleri')))
  );
}
function authorized(desk: Desk, actor: string, role: Capability) {
  return (
    desk.has(actor, role) &&
    desk.access.grants(actor).some((g) => g.orgId === PLATFORM_SCOPE.orgId && g.role === 'org_admin' && !g.productId)
  );
}
type Send = (action: string, title: string, body?: string) => string;
function terms(ops: Operations, id: string, actor: string, ui: View, send: Send) {
  const { t } = ui;
  if (ops.billing.state(id).state !== 'trial') return '';
  const term = ops.apps.term(id);
  const pending = ops.db.all<Correction>(
    'SELECT * FROM term_changes WHERE id=? AND version=? AND expires>? AND applied IS NULL',
    [id, term.version, ops.now]
  );
  return `<details><summary>${t('Adjust within original window', 'İlk süre içinde düzenle')}</summary>
    <p>${t('Maximum', 'Üst sınır')} · ${ui.time(term.hard_end)}</p>
    ${send(
      'adjust',
      t('Request independent approval', 'Bağımsız onay iste'),
      hidden('id', id) +
        hidden('version', term.version) +
        input('deadline', t('New end · UTC', 'Yeni bitiş · UTC'), new Date(term.deadline).toISOString()) +
        input('reason', t('Reason', 'Gerekçe'))
    )}</details>
    ${pending
      .map(
        (p) =>
          `<p>${ui.time(p.before_ms)} → ${ui.time(p.after_ms)} · ${esc(p.reason)}</p>${
            p.actor !== actor
              ? send('confirm', t('Confirm change', 'Değişikliği onayla'), hidden('request', p.request))
              : t('Awaiting approval', 'Onay bekliyor')
          }`
      )
      .join('')}`;
}
function financeDirectory(q = '', filter = 'all', after = '') {
  const params = new URLSearchParams({ tab: 'finance' });
  if (q) params.set('q', q.slice(0, 100));
  if (/^(?:trial|active|closed|expired|ending|grace|sponsored|failed|1|3|7|30)$/u.test(filter))
    params.set('filter', filter);
  if (/^[a-z0-9-]{1,100}$/u.test(after)) params.set('after', after);
  return '/office?' + params;
}
function finances(ops: Operations, id: string, ui: View, send: Send, back: string) {
  const open = ops.billing.previewOrder(id);
  const orders = open ? [open] : [];
  const { t } = ui;
  return (
    ui.link(back + '&id=' + id, t('Invoice history', 'Fatura geçmişi')) +
    invoices(orders, ui, ops.billing) +
    orders
      .filter((o) => ['pending', 'failed'].includes(o.status))
      .map((o) =>
        send(
          'settle',
          t('Reconcile fixture', 'Test ödemesini işle'),
          hidden('id', id) +
            hidden('invoice', o.invoice) +
            hidden('version', o.version) +
            select('kind', t('Test payment outcome', 'Test ödeme sonucu') + ' · ' + o.invoice, {
              '': t('Select outcome', 'Sonuç seçin'),
              settled: t('Paid', 'Ödendi'),
              failed: t('Failed', 'Başarısız'),
              cancelled: t('Confirmed void', 'İptal teyit edildi'),
            })
        )
      )
      .join('')
  );
}
function directory(
  ops: Operations,
  area: Area,
  s: StaffSession,
  ui: View,
  send: Send,
  { query, filter, after }: { query: string; filter: string; after: string }
) {
  const { t, link, lang } = ui;
  const options = {
    all: t('All', 'Tümü'),
    trial: t('Trial', 'Deneme'),
    active: t('Active', 'Etkin'),
    closed: t('Closed', 'Kapalı'),
    expired: t('Expired', 'Süresi doldu'),
    ending: t('Ending', 'Yenilenmeyecek'),
    grace: t('Grace', 'Ek süre'),
    sponsored: t('Sponsored', 'Sponsorlu'),
    ...Object.fromEntries([1, 3, 7, 30].map((n) => [n, n + t(n === 1 ? ' day' : ' days', ' gün')])),
  };
  const filters = area === 'finance' ? { ...options, failed: t('Payment failed', 'Ödeme hatası') } : options;
  ensure(Object.hasOwn(filters, filter));
  const window = Number(filter);
  const rows = ops.db.all<{ id: string; company: string; domain: string }>(
    `WITH scopes AS (
    SELECT a.id,a.domain,u.company,CASE WHEN c.state='active' AND c.until>? THEN c.until ELSE COALESCE(c.grace,c.until,t.deadline) END until_ms,
      CASE WHEN c.state='closed' THEN 'closed' WHEN COALESCE(c.grace,c.until,t.deadline)<=? THEN 'expired'
        WHEN c.state='active' AND c.grace IS NOT NULL AND c.until<=? THEN 'grace'
        ELSE COALESCE(c.state,'trial') END state
    FROM applications a JOIN applicants u ON a.owner=u.id JOIN terms t ON t.id=a.id LEFT JOIN contracts c ON c.id=a.id
    WHERE a.id>? AND (?='' OR instr(uf_search(a.id||' '||a.domain||' '||u.company),?)>0))
    SELECT id,company,domain FROM scopes WHERE ?='all' OR state=? OR
      (?>0 AND state<>'closed' AND until_ms>? AND until_ms<=?) OR
      (?='failed' AND EXISTS(SELECT 1 FROM invoice_accounts ia JOIN orders o USING(invoice)
        WHERE ia.id=scopes.id AND o.status='failed'))
    ORDER BY id LIMIT 26`,
    [
      ops.now,
      ops.now,
      ops.now,
      after,
      query,
      searchKey(query),
      filter,
      filter,
      window || 0,
      ops.now,
      ops.now + (window || 0) * 86400000,
      filter,
    ]
  );
  const more = rows[24];
  const results = rows
    .slice(0, 25)
    .map((r) => {
      const term = ops.billing.state(r.id);
      return `<section class="customer"><div class="record"><div><h2>${esc(r.company)}</h2>${esc(r.domain)}</div>
      <span class="tag">${esc(term.plan[0]!.toUpperCase() + term.plan.slice(1))} · ${status(ui, term.state)}</span></div>
      <p>${t('Term end', 'Dönem sonu')} · ${term.state === 'closed' ? ui.time(term.until) : deadline(ui, term.grace ?? term.until, ops.now)}</p>
      <details><summary>${t('Customer reference', 'Müşteri referansı')}</summary><code>${r.id}</code></details>
      ${area === 'trial' ? terms(ops, r.id, s.userId, ui, send) : ''}${area === 'finance' ? finances(ops, r.id, ui, send, financeDirectory(query, filter, after)) : ''}</section>`;
    })
    .join('');
  return `<form class="search" action="/office" method="get">${hidden('tab', area)}${hidden('lang', lang)}<div class="grid">
     ${input('q', t('Name, domain or reference', 'Ad, alan adı veya referans'), query, 'maxlength="100"')}${select('filter', t('Status or time remaining', 'Durum veya kalan süre'), filters, filter)}</div>
     ${submit(t('Filter', 'Filtrele'))}${query || filter !== 'all' || after ? link('/office?tab=' + area, t('Clear', 'Temizle')) : ''}</form>${results || `<p>${t('No matching customers.', 'Eşleşen müşteri yok.')}</p>`}
     ${after ? link('/office?tab=' + area + '&q=' + encodeURIComponent(query) + '&filter=' + filter, t('First page', 'İlk sayfa')) : ''}
     ${rows.length > 25 && more ? link('/office?tab=' + area + '&q=' + encodeURIComponent(query) + '&filter=' + filter + '&after=' + more.id, t('Next page', 'Sonraki sayfa')) : ''}`;
}
function support(ops: Operations, s: StaffSession, ui: View, send: Send, offset: number) {
  const { t } = ui;
  const queue = ops.db.all<Pick<Ticket, 'ticket' | 'priority' | 'category' | 'agent' | 'access_until' | 'changed'>>(
    `SELECT ticket,priority,category,agent,access_until,changed FROM cases
    WHERE state<>'closed' AND (agent IS NULL OR agent=? OR access_until<=?) AND (category<>'billing' OR ?)
    ORDER BY priority='urgent' DESC,changed,ticket LIMIT 26 OFFSET ?`,
    [s.userId, ops.now, Number(ops.financialSupport?.(s.userId) ?? false), offset]
  );
  return (
    queue
      .slice(0, 25)
      .map((q) =>
        q.agent === s.userId && q.access_until > ops.now
          ? conversation(ops.ticket(q.ticket, s.userId, true), ui, true, send)
          : `<section><h2>${esc(localState(q.category, ui))} · ${esc(localState(q.priority, ui))}</h2>${ui.time(q.changed)}${send('claim', t('Claim for 30 minutes', '30 dakika üstlen'), hidden('ticket', q.ticket))}</section>`
      )
      .join('') + pageLinks(ui, '/office?tab=support', offset, queue.length > 25)
  );
}
function reviewSeat(desk: Desk, ops: Operations, request: string, action: string, actor: string, grantId: string) {
  const pending = ops.pending(request);
  ensure(!pending.approver && ops.needsWitness(pending), 403);
  if (action === 'seat-propose') {
    ensure(desk.db.run(`INSERT INTO seat_reviews VALUES(?,?,?,?)
      ON CONFLICT(request) DO UPDATE SET actor=excluded.actor,grant_id=excluded.grant_id,expires=excluded.expires
      WHERE expires<=?`, [
      request,
      actor,
      grantId,
      desk.now + 15 * minute,
      desk.now,
    ]).changes, 409);
    return;
  }
  const r = desk.db.get<{ actor: string; grant_id: string }>(
    'SELECT * FROM seat_reviews WHERE request=? AND expires>?',
    [request, desk.now]
  );
  ensure(
    action === 'seat-confirm' &&
      r &&
      desk.has(r.actor, 'review') &&
      desk.access.matchesGrant(r.actor, r.grant_id, PLATFORM_SCOPE, 'org_admin'),
    403
  );
  // The witness grant references and invitation decision commit in the same registry.
  ops.db.transaction(() => {
    ops.witness(request, r.actor, actor);
    ops.db.run('INSERT INTO witnessed_seats VALUES(?,?,?,?,?)', [request, r.actor, r.grant_id, actor, grantId]);
  });
  desk.db.run('DELETE FROM seat_reviews WHERE request=?', [request]);
}

export function portfolio(ops: Operations, desk: Desk) {
  ops.db.raw.function('uf_search', { deterministic: true }, (value) => searchKey(String(value)));
  ops.financialSupport = (actor) => authorized(desk, actor, 'support') && authorized(desk, actor, 'finance');
  ops.verifyWitness = (request, reviewer, approver) => {
    const pair = ops.db.get<{ first_grant: string; second_grant: string }>(
      'SELECT * FROM witnessed_seats WHERE request=? AND reviewer=? AND approver=?',
      [request, reviewer, approver]
    );
    return (
      !!pair &&
      desk.has(reviewer, 'review') &&
      desk.has(approver, 'approve') &&
      desk.access.matchesGrant(reviewer, pair.first_grant, PLATFORM_SCOPE, 'org_admin') &&
      desk.access.matchesGrant(approver, pair.second_grant, PLATFORM_SCOPE, 'org_admin')
    );
  };
  return {
    mount(app: Hono, user: (c: Context) => StaffSession, managed = false) {
      app.get('/office', (c) => {
        const s = user(c),
          ui = view(c, s.csrf, true),
          { t, form, page } = ui;
        desk.access.requireGrant(s, PLATFORM_SCOPE, ['org_admin']);
        const tab = c.req.query('tab') ?? 'portfolio';
        ensure(allowed(desk, s, tab), 403);
        const send: Send = (action, title, body = '') =>
          form(
            '/office',
            hidden('tab', tab) +
              body +
              input(
                'code',
                t('New authenticator code', 'Yeni doğrulama kodu'),
                '',
                'required inputmode="numeric" pattern="[0-9]{6}"'
              ) +
              submit(title, action)
          );
        const offset = pagination(c);
        let more = false;
        function chunk<T>(rows: T[]) {
          more = rows.length > 25;
          return rows.slice(0, 25);
        }
        let html;
        if (tab === 'support') html = support(ops, s, ui, send, offset);
        else if (tab === 'audit')
          html = chunk(
            ops.db.all<{ action: string; at: number; actor: string; target: string }>(
              'SELECT * FROM journey_audit ORDER BY seq DESC LIMIT 26 OFFSET ?',
              [offset]
            )
          )
            .map(
              (a) =>
                `<article><strong>${esc(a.action)}</strong> · ${ui.time(a.at)}<details><summary>${t('Event details', 'İşlem ayrıntıları')}</summary><small>${t('Actor', 'İşlemi yapan')} · ${esc(a.actor)}<br>${t('Target', 'Hedef')} · ${esc(a.target)}</small></details></article>`
            )
            .join('');
        else if (tab === 'operations')
          html = chunk(
            ops.db.all<{ id: string; state: string; submitted: number }>(
              "SELECT id,state,submitted FROM applications WHERE state IN ('submitted','placing') ORDER BY submitted,id LIMIT 26 OFFSET ?",
              [offset]
            )
          )
            .map((r) => `<article>${r.id} · ${esc(localState(r.state, ui))} · ${ui.time(r.submitted)}</article>`)
            .join('');
        else if (tab === 'seats')
          html = chunk(
            ops.db.all<Invitation>(
              `SELECT r.* FROM team_requests r WHERE r.state='pending' AND r.approver IS NULL AND r.expires>?
              AND NOT EXISTS(SELECT 1 FROM memberships m JOIN applicants a ON m.subject=a.id WHERE m.id=r.id AND
                m.subject<>r.issuer AND a.email<>r.email AND m.role IN ('admin','owner'))
              ORDER BY r.expires,r.request LIMIT 26 OFFSET ?`,
              [ops.now, offset]
            )
          )
            .map((r) => {
              const prior = desk.db.get<{ actor: string }>(
                'SELECT actor FROM seat_reviews WHERE request=? AND expires>?',
                [r.request, desk.now]
              );
              let button = '';
              if (prior && desk.has(s.userId, 'approve') && prior.actor !== s.userId)
                button = send('seat-confirm', t('Approve', 'Onayla'), hidden('request', r.request));
              else if (!prior && desk.has(s.userId, 'review'))
                button = send('seat-propose', t('Recommend', 'Öner'), hidden('request', r.request));
              return `<section><h2>${esc(ops.apps.get(r.id).domain)} · ${roleNames(ui)[r.role]}</h2><p>${esc(r.email)} · ${ui.time(r.expires)}</p>${button}</section>`;
            })
            .join('');
        else if (tab === 'finance' && c.req.query('id')) {
          const account = ops.apps.get(c.req.query('id')!);
          ensure(account.state === 'ready', 403);
          const back = financeDirectory(c.req.query('q'), c.req.query('filter'), c.req.query('after'));
          const path = back + '&id=' + account.id;
          const history = ops.billing.history(account.id, offset);
          html =
            ui.link(back, t('Back to finance', 'Finansa dön')) +
            `<section><h2>${esc(account.domain)} · ${t('Invoice history', 'Fatura geçmişi')}</h2>` +
            (invoices(history.slice(0, 25), ui, ops.billing) ||
              t('No invoices on this page.', 'Bu sayfada fatura yok.')) +
            pageLinks(ui, path, offset, history.length > 25) +
            '</section>';
        } else
          html = directory(ops, tab, s, ui, send, {
            query: (c.req.query('q') ?? '').slice(0, 100),
            filter: c.req.query('filter') ?? 'all',
            after: c.req.query('after') ?? '',
          });
        if (tab === 'finance' && !c.req.query('id')) {
          const issues = ops.db.all<{ at: number; reason: string; digest: string }>(
            `SELECT d.* FROM discrepancies d WHERE NOT EXISTS
             (SELECT 1 FROM provider_events p WHERE p.digest=d.digest AND p.result IS NOT NULL AND p.result<>'held')
             ORDER BY d.at DESC,d.digest LIMIT 26 OFFSET ?`,
            [offset]
          );
          if (issues.length || offset) {
            const path = financeDirectory(c.req.query('q'), c.req.query('filter'), c.req.query('after'));
            const list = issues
              .slice(0, 25)
              .map((i) => `<article>${ui.time(i.at)} · ${esc(i.reason)} · ${esc(i.digest.slice(0, 12))}</article>`)
              .join('');
            html =
              `<details${offset ? ' open' : ''}><summary>${t('Reconciliation holds', 'Bekleyen mutabakatlar')}</summary>${list}${pageLinks(ui, path, offset, issues.length > 25)}</details>` +
              html;
          }
        }
        if (['audit', 'operations', 'seats'].includes(tab)) {
          html += pageLinks(ui, '/office?tab=' + tab, offset, more);
        }
        return c.html(
          page(
            names(ui)[tab],
            html || `<section class="empty">${t('No work in this queue.', 'Kuyrukta görev yok.')}</section>`,
            { nav: navigation(desk, s, ui, tab, managed), meta: ui.time(ops.now) }
          )
        );
      });
      app.post('/office', async (c) => {
        const f = get(await readForm(c, 16 * 1024)),
          s = user(c),
          tab = f('tab'),
          action = f('action'),
          actor = s.userId;
        desk.access.checkMutation(s, c.req.header('origin'), f('csrf'));
        ensure(allowed(desk, s, tab), 403);
        desk.access.reverify(s, f('code'));
        const grant = desk.allow(s, tab === 'seats' && action === 'seat-confirm' ? 'approve' : areaRole[tab], true);
        const request = f('request'),
          version = Number(f('version'));
        if (tab === 'seats') {
          reviewSeat(desk, ops, request, action, actor, grant.id);
        } else if (tab === 'trial' && action === 'adjust') {
          ensure(f('deadline').endsWith('Z'));
          ops.billing.propose(f('id'), version, Date.parse(f('deadline')), actor, f('reason'));
        } else if (tab === 'trial' && action === 'confirm')
          ops.billing.confirm(request, actor, (subject) => authorized(desk, subject, 'trial'));
        else if (tab === 'support' && action === 'claim') ops.claim(f('ticket'), actor);
        else if (tab === 'support' && action === 'reply')
          ops.reply(f('ticket'), version, actor, true, f('kind'), f('body'));
        else if (tab === 'finance' && action === 'settle') {
          const kind = f('kind');
          ensure(kind === 'settled' || kind === 'failed' || kind === 'cancelled');
          ensure(ops.billing.simulate(f('id'), f('invoice'), kind, version + 1) === 'applied', 409);
          ops.apps.accounts.event(actor, 'fixture.reconcile', f('invoice'));
        } else ensure(false, 403);
        return c.redirect(uiRedirect(tab, c), 303);
      });
    },
  };
}
function uiRedirect(tab: Area, c: Context) {
  return view(c).url('/office?tab=' + tab);
}
