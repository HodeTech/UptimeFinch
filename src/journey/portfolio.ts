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
import { get, input, submit, view, select, type View } from './view.ts';
import { conversation, deadline, invoices, status } from './workspace.ts';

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
export function navigation(desk: Desk, s: StaffSession, ui: View, current?: Area) {
  return Object.entries(names(ui))
    .filter(([k]) => allowed(desk, s, k))
    .map(([k, name]) =>
      current === k ? `<span class="tag" aria-current="page">${name}</span>` : ui.link('/office?tab=' + k, name)
    )
    .join(' ');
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
function finances(ops: Operations, id: string, ui: View, send: Send) {
  const orders = ops.billing.history(id),
    { t } = ui;
  return (
    invoices(orders, ui) +
    orders
      .filter((o) => ['pending', 'failed'].includes(o.status))
      .map((o) =>
        send(
          'settle',
          t('Reconcile fixture', 'Test ödemesini işle'),
          hidden('id', id) +
            hidden('invoice', o.invoice) +
            hidden('version', o.version) +
            select('kind', o.invoice, { settled: t('Paid', 'Ödendi'), failed: t('Failed', 'Başarısız') })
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
  query: string,
  filter: string,
  after: string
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
    ...Object.fromEntries([1, 3, 7, 30].map((n) => [n, n + t(' days', ' gün')])),
  };
  const filters = area === 'finance' ? { ...options, failed: t('Payment failed', 'Ödeme hatası') } : options;
  ensure(Object.hasOwn(filters, filter));
  const window = Number(filter);
  const rows = ops.db.all<{ id: string; company: string; domain: string }>(
    `WITH scopes AS (
    SELECT a.id,a.domain,u.company,COALESCE(c.grace,c.until,t.deadline) until_ms,
      CASE WHEN c.state='closed' THEN 'closed' WHEN COALESCE(c.grace,c.until,t.deadline)<=? THEN 'expired'
        ELSE COALESCE(c.state,'trial') END state
    FROM applications a JOIN applicants u ON a.owner=u.id JOIN terms t ON t.id=a.id LEFT JOIN contracts c ON c.id=a.id
    WHERE a.id>? AND instr(lower(a.id||' '||a.domain||' '||u.company),?)>0)
    SELECT id,company,domain FROM scopes WHERE ?='all' OR state=? OR
      (?>0 AND state<>'closed' AND until_ms>? AND until_ms<=?) OR
      (?='failed' AND EXISTS(SELECT 1 FROM orders o WHERE o.id=scopes.id AND o.status='failed'))
    ORDER BY id LIMIT 26`,
    [ops.now, after, query.toLowerCase(), filter, filter, window || 0, ops.now, ops.now + (window || 0) * 86400000, filter]
  );
  const more = rows[24];
  const results = rows
    .slice(0, 25)
    .map((r) => {
      const term = ops.billing.state(r.id);
      return `<section><h2>${esc(r.company)} · ${esc(r.domain)}</h2><small>${r.id}</small>
      <p><span class="tag">${esc(term.plan)} · ${status(ui, term.state)}</span> ${deadline(ui, term.grace ?? term.until, ops.now)}</p>
      ${area === 'trial' ? terms(ops, r.id, s.userId, ui, send) : ''}${area === 'finance' ? finances(ops, r.id, ui, send) : ''}</section>`;
    })
    .join('');
  return `<form action="/office" method="get">${hidden('tab', area)}${hidden('lang', lang)}<div class="grid">
     ${input('q', t('Name, domain or reference', 'Ad, alan adı veya referans'), query, 'maxlength="100"')}${select('filter', t('Status or time remaining', 'Durum veya kalan süre'), filters, filter)}</div>
     ${submit(t('Filter', 'Filtrele'))}</form>${results || `<p>${t('No matching customers.', 'Eşleşen müşteri yok.')}</p>`}
     ${rows.length > 25 && more ? link('/office?tab=' + area + '&q=' + encodeURIComponent(query) + '&filter=' + filter + '&after=' + more.id, t('Next page', 'Sonraki sayfa')) : ''}`;
}
function support(ops: Operations, s: StaffSession, ui: View, send: Send) {
  const { t } = ui;
  const queue = ops.db.all<Pick<Ticket, 'ticket' | 'priority' | 'category' | 'agent' | 'access_until' | 'changed'>>(
    `SELECT ticket,priority,category,agent,access_until,changed FROM cases
    WHERE agent IS NULL OR agent=? OR access_until<=? ORDER BY state='closed',priority='urgent' DESC,changed LIMIT 25`,
    [s.userId, ops.now]
  );
  return queue
    .map((q) =>
      q.agent === s.userId && q.access_until > ops.now
        ? conversation(ops.ticket(q.ticket, s.userId, true), ui, true, send)
        : `<section><h2>${esc(q.category)} · ${esc(q.priority)}</h2>${ui.time(q.changed)}${send('claim', t('Claim for 30 minutes', '30 dakika üstlen'), hidden('ticket', q.ticket))}</section>`
    )
    .join('');
}
export function portfolio(ops: Operations, desk: Desk) {
  desk.db.exec('CREATE TABLE IF NOT EXISTS seat_reviews(request TEXT PRIMARY KEY,actor TEXT,grant_id TEXT,expires INTEGER)');
  return {
    mount(app: Hono, user: (c: Context) => StaffSession) {
      app.get('/office', (c) => {
        const s = user(c),
          ui = view(c, s.csrf, true),
          { t, link, form, page } = ui;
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
        let html;
        if (tab === 'support') html = support(ops, s, ui, send);
        else if (tab === 'audit')
          html = ops.db
            .all<{ action: string; at: number; actor: string; target: string }>(
              'SELECT * FROM journey_audit ORDER BY seq DESC LIMIT 50'
            )
            .map(
              (a) =>
                `<article>${ui.time(a.at)} · ${esc(a.action)}<br><small>${esc(a.actor)} → ${esc(a.target)}</small></article>`
            )
            .join('');
        else if (tab === 'operations')
          html = ops.db
            .all<{ id: string; state: string; submitted: number }>(
              "SELECT id,state,submitted FROM applications WHERE state IN ('submitted','placing') ORDER BY submitted LIMIT 25"
            )
            .map((r) => `<article>${r.id} · ${esc(r.state)} · ${ui.time(r.submitted)}</article>`)
            .join('');
        else if (tab === 'seats')
          html = ops.db
            .all<Invitation>(
              "SELECT * FROM team_requests WHERE state='pending' AND approver IS NULL AND expires>? ORDER BY expires LIMIT 25",
              [ops.now]
            )
            .map((r) => {
              const prior = desk.db.get<{ actor: string }>('SELECT actor FROM seat_reviews WHERE request=? AND expires>?', [
                r.request,
                desk.now,
              ]);
              const button = prior
                ? desk.has(s.userId, 'approve') && prior.actor !== s.userId
                  ? send('seat-confirm', t('Approve', 'Onayla'), hidden('request', r.request))
                  : ''
                : desk.has(s.userId, 'review')
                  ? send('seat-propose', t('Recommend', 'Öner'), hidden('request', r.request))
                  : '';
              return `<section><h2>${esc(ops.apps.get(r.id).domain)} · ${esc(r.role)}</h2><p>${esc(r.email)} · ${ui.time(r.expires)}</p>${button}</section>`;
            })
            .join('');
        else
          html = directory(
            ops,
            tab,
            s,
            ui,
            send,
            (c.req.query('q') ?? '').slice(0, 100),
            c.req.query('filter') ?? 'all',
            c.req.query('after') ?? ''
          );
        return c.html(
          page(
            names(ui)[tab],
            `<nav>${link('/staff', t('Applications', 'Başvurular'))}${navigation(desk, s, ui, tab)}</nav><p>${ui.time(ops.now)}</p>${html || t('No work in this queue.', 'Kuyrukta görev yok.')}`
          )
        );
      });
      app.post('/office', async (c) => {
        const f = get(await readForm(c, 8192)),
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
          ops.pending(request);
          if (action === 'seat-propose')
            desk.db.run('INSERT OR REPLACE INTO seat_reviews VALUES(?,?,?,?)', [
              request,
              actor,
              grant.id,
              desk.now + 15 * minute,
            ]);
          else {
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
            ops.witness(request, r.actor, actor);
          }
        } else if (tab === 'trial' && action === 'adjust') {
          ensure(f('deadline').endsWith('Z'));
          ops.billing.propose(f('id'), version, Date.parse(f('deadline')), actor, f('reason'));
        } else if (tab === 'trial' && action === 'confirm')
          ops.billing.confirm(request, actor, (subject) => authorized(desk, subject, 'trial'));
        else if (tab === 'support' && action === 'claim') ops.claim(f('ticket'), actor);
        else if (tab === 'support' && action === 'reply') ops.reply(f('ticket'), version, actor, true, f('kind'), f('body'));
        else if (tab === 'finance' && action === 'settle') {
          const kind = f('kind');
          ensure(kind === 'settled' || kind === 'failed');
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
