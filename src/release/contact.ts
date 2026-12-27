import { inquiry } from './hodeconnect/operations.ts';
import { PLANS } from '../domain/plans.ts';
import { intakePlans } from './admissions/entry.ts';
import { select } from './setup.ts';
import { views } from './management-ui.ts';
import { randomToken } from '../lib/crypto.ts';
import { AppError } from '../lib/errors.ts';
import type { Hono, Context } from 'hono';
import { escapeHtml as esc } from '../web/html.ts';
import {
  account,
  body,
  button,
  check,
  clean,
  email,
  field,
  form,
  hidden,
  ip,
  input,
  lang,
  link,
  minute,
  origins,
  page,
  t,
  url,
  type Store,
  type Duty,
} from './core.ts';

const topics = {
  pilot: ['sales', 'Getting started', 'Başlangıç'],
  plans: ['sales', 'Pricing', 'Fiyatlar'],
  migration: ['integrations', 'Migration', 'Taşıma'],
  integration: ['integrations', 'Integration', 'Entegrasyon'],
  general: ['support', 'General', 'Genel'],
} as const;
const states = {
  new: ['New', 'Yeni'],
  working: ['In progress', 'İşlemde'],
  waiting: ['Waiting', 'Yanıt bekleniyor'],
  closed: ['Closed', 'Kapandı'],
} as const;
type Ticket = {
  id: string;
  fingerprint: string;
  topic: keyof typeof topics;
  role: Duty;
  plan: string;
  body: string;
  opened: number;
  updated: number;
  closed: number | null;
  assignee: string | null;
  version: number;
  state: keyof typeof states;
};
export function notifyStaff(store: Store, id: string) {
  const row = store.db.get<Ticket>('SELECT role,topic FROM contacts WHERE id=? AND closed IS NULL', [id]);
  if (!row) return;
  for (const staff of store.config.staff.filter((s) => s.roles.includes(row.role))) {
    if (
      store.db.get("SELECT 1 FROM letters WHERE reference=? AND recipient=? AND (state<>'canceled' OR attempts>1)", [
        id,
        store.hash('recipient', staff.email),
      ])
    )
      continue;
    if (store.config.hodeConnect?.operations) {
      inquiry(store, id, staff.email);
      continue;
    }
    store.enqueue(
      'contact',
      staff.email,
      id,
      'UptimeFinch · ' + topics[row.topic][1],
      `New inquiry · ${topics[row.topic][1]}\n${origins.admin}/inbox?id=${id}`
    );
  }
}
function pausedSelection(available: readonly string[], topic: string, offer: string) {
  if (!available.length) return topic === 'pilot' || !!offer;
  return !!offer && offer !== 'custom' && !available.includes(offer);
}
function validateContactFields(data: URLSearchParams) {
  const keys = ['subject', 'plan', 'email', 'website', 'message'];
  check(
    data.size === keys.length && keys.every((k) => data.getAll(k).length === 1) && !field(data, 'website'),
    400
  );
}
export function receive(site: Hono, store: Store) {
  site.post('/contact', async (c) => {
    const network = ip(c);
    store.limit('contact-ip', network, 5);
    const data = await body(c, 40000);
    let issue = 'email';
    try {
      validateContactFields(data);
      const to = email(field(data, 'email')),
        topic = field(data, 'subject') as Ticket['topic'],
        offer = field(data, 'plan');
      issue = 'subject';
      check(Object.hasOwn(topics, topic) && (!offer || offer === 'custom' || Object.hasOwn(PLANS, offer)));
      const available = intakePlans(store);
      if (pausedSelection(available, topic, offer))
        return contactDraft(c, store, data, 409, available.length ? 'plan' : 'subject');
      issue = 'message';
      const message = clean(field(data, 'message').replaceAll('\r\n', '\n'), 3000, 10);
      const [role] = topics[topic];
      store.limit('contact-mail', to, 4, 60 * minute);
      store.limit('contact-all', '', 120, 60 * minute);
      const fingerprint = store.hash('inquiry', JSON.stringify([to, topic, offer, message]));
      let proof = '';
      const id = store.db.transaction(() => {
        const active = store.db.get<{ id: string }>('SELECT id FROM contacts WHERE fingerprint=? AND closed IS NULL', [
          fingerprint,
        ]);
        if (active) return active.id;
        const id = randomToken(18);
        const payload = store.seal('contact/' + id, JSON.stringify({ to, message }));
        store.db.run(
          "INSERT INTO contacts(id,fingerprint,topic,role,plan,body,opened,state,updated) VALUES(?,?,?,?,?,?,?,'new',?)",
          [id, fingerprint, topic, role, offer, payload, store.now, store.now]
        );
        store.event('visitor', 'contact', id, 'contact');
        if (store.config.operations) {
          // Only the original response carries this proof. Duplicate submissions
          // return the same reference without a means to claim it.
          proof = randomToken(24);
          store.db.run('INSERT INTO support_link(contact,proof,expires) VALUES(?,?,?)', [
            id,
            store.hash('support-link/' + id, proof),
            store.now + 30 * minute,
          ]);
        }
        notifyStaff(store, id);
        return id;
      });
      const tr = t(c);
      const handoff = proof
        ? `<p>${tr(
            'To link this inquiry, sign in with the same address. In Support, enter the reference and this single-use code within 30 minutes.',
            'Bu iletiyi bağlamak için aynı adresle giriş yapın. Destek ekranında 30 dakika içinde referansı ve bu tek kullanımlık kodu girin.'
          )} <code>${esc(proof)}</code></p>`
        : '';
      return c.html(
        page(
          c,
          'site',
          tr('Message received', 'Mesajınız alındı'),
          `<section>${store.config.operations ? tr('Your reference', 'Takip numaranız') : tr('Our team will reply by email. Your reference', 'Ekibimiz e-postayla yanıt verecek. Takip numaranız')} <code>${esc(id)}</code>${handoff}</section>${link(c, lang(c) === 'tr' ? '/tr.html' : '/', tr('Home', 'Ana sayfa'), true)}`
        ),
        201
      );
    } catch (error) {
      if (!(error instanceof AppError) || ![422, 429].includes(error.status)) throw error;
      return contactDraft(c, store, data, error.status === 429 ? 429 : 422, issue);
    }
  });
}
function contactDraft(c: Context, store: Store, data: URLSearchParams, status: 409 | 422 | 429, issue?: string) {
  const limited = status === 429;
  const available = intakePlans(store);
  const attrs = (key: string) => (!limited && issue === key ? ' aria-invalid="true" aria-describedby="problem"' : '');
  const tr = t(c);
  if (limited) c.header('Retry-After', '3600');
  let note = tr(
    'Check your email and write 10–3000 characters. Avoid tabs and control characters.',
    'E-postanızı kontrol edin ve 10–3000 karakter yazın. Sekme ve kontrol karakterleri kullanmayın.'
  );
  if (limited)
    note = tr('Please try again in one hour. Copy the draft before leaving.',
      'Bir saat sonra tekrar deneyin. Ayrılmadan önce taslağınızı kopyalayın.');
  else if (status === 409)
    note = available.length
      ? tr('This plan is paused. Choose an available plan or send a general inquiry.',
          'Bu paket için başvurular duraklatıldı. Açık bir paket seçin veya genel bir soru gönderin.')
      : tr('New applications are paused. Choose a topic for your existing service.',
          'Yeni başvurular duraklatıldı. Mevcut hizmetiniz için bir konu seçin.');
  else if (issue === 'subject') note = tr('Choose a listed topic.', 'Listeden bir konu seçin.');
  const options = Object.entries(topics)
    .filter(([key]) => key !== 'pilot' || available.length)
    .map(
      ([key, row]) =>
        `<option value="${key}" ${data.get('subject') === key ? 'selected' : ''}>${tr(row[1], row[2])}</option>`
    )
    .join('');
  const plans = {
    '': tr('No plan selected', 'Paket seçilmedi'),
    ...Object.fromEntries(available.map((id) => [id, PLANS[id].name])),
    ...(available.length ? { custom: tr('Custom capacity', 'Özel kapasite') } : {}),
  };
  const content =
    `<p id="problem" role="alert" tabindex="-1" autofocus>${note}</p>` +
    form(
      c,
      '/contact',
      hidden('website', '') +
        (available.length
          ? select('plan', tr('Plan', 'Paket'), plans, data.get('plan') ?? '', attrs('plan'))
          : hidden('plan', '')) +
        input(
          'email',
          tr('Email', 'E-posta'),
          data.get('email')?.slice(0, 254),
          'type="email" maxlength="254" required' + attrs('email')
        ) +
        `<label>${tr('Topic', 'Konu')}<select name="subject"${attrs('subject')}>${options}</select></label><label>${tr('Message', 'Mesaj')}<textarea required minlength="10" maxlength="3000" rows="8" name="message"${attrs('message')}>${esc(data.get('message')?.replaceAll('\r\n', '\n').slice(0, 3000) ?? '')}</textarea></label><button>${tr('Send message', 'Gönder')}</button>`
    );
  return c.html(page(c, 'site', tr('Check your message', 'Mesajınızı kontrol edin'), content), status);
}
function age(ms: number, tr: boolean) {
  const minutes = Math.floor(ms / minute);
  return (
    Math.floor(minutes / 1440) +
    (tr ? 'g ' : 'd ') +
    Math.floor((minutes / 60) % 24) +
    (tr ? 'sa ' : 'h ') +
    (minutes % 60) +
    (tr ? 'dk' : 'm')
  );
}
function ticketActions(r: Ticket, email: string, available: boolean, tr: ReturnType<typeof t>) {
  if (r.assignee !== email) return available ? button(tr('Assign to me', 'Üstlen'), 'claim') : '';
  if (r.state === 'closed') return button(tr('Reopen', 'Yeniden aç'), 'working');
  const toggle =
    r.state === 'waiting'
      ? button(tr('Resume', 'Devam et'), 'working', true)
      : button(tr('Await reply', 'Yanıt bekle'), 'waiting', true);
  return toggle + button(tr('Close', 'Kapat'), 'closed') + button(tr('Release', 'Atamayı kaldır'), 'release', true);
}
export function inbox(app: Hono, store: Store) {
  const { db } = store;
  const available = (r: Ticket) => !r.assignee || !store.person(r.assignee)?.roles.includes(r.role);
  function ticket(id: string, roles: Duty[]) {
    const row = db.get<Ticket>('SELECT * FROM contacts WHERE id=?', [id]);
    check(row && roles.includes(row.role), 403);
    return row;
  }
  app.get('/inbox', (c) => {
    const user = account(c, store, 'admin'),
      tr = t(c),
      index = lang(c) === 'en' ? 0 : 1;
    check(
      user.roles.some((role) => ['sales', 'support', 'integrations'].includes(role)),
      403
    );
    const label = (r: Ticket) => topics[r.topic][index + 1]!;
    const owner = (r: Ticket) =>
      esc((!available(r) ? store.person(r.assignee ?? '')?.name : undefined) ?? tr('Unassigned', 'Atanmadı'));
    const state = (r: Ticket) => states[r.state][index];
    const stamp = (r: Ticket) =>
      `<small>${new Date(r.opened).toISOString().slice(0, 16).replace('T', ' ')} UTC · ${tr('Elapsed', 'Geçen süre')} ${age((r.closed ?? store.now) - r.opened, index === 1)}</small>`;
    const id = c.req.query('id');
    if (id) {
      const r = ticket(id, user.roles);
      const { message, to } = JSON.parse(store.open('contact/' + r.id, r.body));
      const recipients = db.all<{ state: string; n: number }>(
        `SELECT state,count(*) n FROM (
          SELECT state FROM letters WHERE reference=?
          UNION ALL SELECT CASE
            WHEN reason LIKE 'reconcile_%' OR state='review' THEN 'review'
            WHEN state='stopped' AND reason IN ('prior_api','restore','review_closed','prior_closed') THEN 'stopped'
            WHEN uncertain AND NOT cancel THEN 'unknown'
            WHEN reason='classification' AND NOT cancel THEN 'held'
            WHEN state IN ('unknown','failed','bounced','suppressed','complained') THEN state
            WHEN state='cancelled' THEN 'canceled'
            WHEN deliveredAt IS NOT NULL OR state='delivered' THEN 'delivered'
            WHEN cancel AND (uncertain OR state IN ('pending','queued','scheduled','dispatching','retry_wait')) THEN 'cancelling'
            WHEN providerAcceptedAt IS NOT NULL OR state IN ('submitted','delayed') THEN 'accepted'
            WHEN admitted IS NOT NULL AND state IN ('queued','dispatching','retry_wait') THEN 'admitted'
            WHEN state='expired' OR (state='stopped' AND reason='expired') THEN 'expired'
            WHEN state='scheduled' THEN state
            WHEN state='stopped' AND reason NOT IN ('ineligible','barrier') THEN 'failed'
            WHEN state IN ('cancelled','stopped') THEN 'canceled'
            WHEN state IN ('pending','queued','retry_wait','dispatching') THEN 'queued'
            ELSE 'held' END FROM hc_outbox j LEFT JOIN
              (SELECT job,providerAcceptedAt,deliveredAt FROM hc_proof) p ON p.job=j.id WHERE related=?
        ) GROUP BY state`,
        [id,store.hash('hc-inquiry',id)]
      );
      const log = db.all<{ name: string; action: string; at: number }>(
        `SELECT p.email name,e.action,e.at FROM events e LEFT JOIN principals p ON e.actor=p.id
         WHERE entity=? AND (e.scope='contact' OR (e.scope='legacy' AND e.action IN
           ('contact','claim','release','waiting','working','closed'))) ORDER BY seq DESC LIMIT 40`,
        [id]
      );
      const choices = ticketActions(r, user.email, available(r), tr);
      const labels: Record<string, string> = {
        queued: tr('Queued', 'Kuyrukta'),
        scheduled: tr('Scheduled', 'Planlandı'),
        review: tr('Needs review', 'İnceleme gerekiyor'),
        stopped: tr('Stopped', 'Durduruldu'),
        held: tr('On hold', 'Bekletildi'),
        expired: tr('Expired', 'Süresi doldu'),
        failed: tr('Delivery failed', 'Gönderilemedi'),
        bounced: tr('Returned by mail server', 'Posta sunucusu geri çevirdi'),
        complained: tr('Complaint received', 'Şikâyet bildirildi'),
        suppressed: tr('Blocked for this recipient', 'Alıcı için engellendi'),
        unknown: tr('Outcome unknown', 'Sonuç belirsiz'),
        delivered: tr('Delivered to mail server', 'Posta sunucusuna iletildi'),
        admitted: tr('Accepted by HodeConnect', 'HodeConnect kabul etti'),
        cancelling: tr('Cancellation requested', 'İptal istendi'),
        accepted: tr('Accepted by provider', 'Sağlayıcı kabul etti'),
        canceled: tr('Cancelled', 'İptal'),
        claim: tr('Claimed', 'Üstlendi'),
        working: tr('In progress', 'İşlemde'),
        release: tr('Assignment released', 'Atama kaldırıldı'),
        closed: tr('Closed', 'Kapandı'),
        contact: tr('Contact request', 'Başvuru'),
        waiting: tr('Awaiting reply', 'Yanıt bekleniyor'),
      };
      const describe = (s: string) => esc(labels[s] ?? s);
      const activity = log
        .map(
          (e) =>
            `<p>${esc(store.person(e.name)?.name ?? e.name ?? tr('Visitor', 'Ziyaretçi'))} · ${describe(e.action)} · ${new Date(e.at).toISOString().slice(0, 16).replace('T', ' ')} UTC</p>`
        )
        .join('');
      return c.html(
        page(
          c,
          'admin',
          label(r),
          link(
            c,
            r.closed ? '/inbox?closed=1' : '/inbox',
            r.closed ? tr('Closed inquiries', 'Kapalı mesajlar') : tr('All inquiries', 'Tüm mesajlar')
          ) +
            `<section class="ticket">${stamp(r)}<p>${esc(to)}${r.plan ? ' · ' + esc(r.plan) : ''}</p><p class="verbatim">${esc(message)}</p><p>${owner(r)} · ${state(r)}</p>${form(c, '/inbox?id=' + id, hidden('id', id) + hidden('version', r.version) + choices, user)}</section>
 <section><h2>${tr('Activity', 'İşlem geçmişi')}</h2><p>${tr('Email notifications', 'E-posta bildirimleri')} · ${recipients.map((x) => describe(x.state) + ' ' + x.n).join(' · ') || '0'}</p>${activity}</section>`,
          user
        )
      );
    }
    const closed = c.req.query('closed') === '1',
      cursor = c.req.query('before') ?? c.req.query('after'),
      back = !!c.req.query('after');
    check(!cursor || /^\d{13}\.[\w-]{24}$/u.test(cursor));
    const mine = !closed && c.req.query('mine') === '1';
    const comparison = back ? '>' : '<';
    const boundary = cursor ? ' AND (opened,id) ' + comparison + ' (?,?)' : '';
    const order = back ? 'ASC' : 'DESC';
    const rows = db.all<Ticket>(
      `SELECT id,role,topic,opened,assignee,state,closed FROM contacts WHERE role IN (${user.roles.map(() => '?')}) AND closed IS ${closed ? 'NOT' : ''} NULL ${mine ? 'AND assignee=?' : ''} ${boundary} ORDER BY opened ${order},id ${order} LIMIT 26`,
      [
        ...user.roles,
        ...(mine ? [user.email] : []),
        ...(cursor ? [Number(cursor.slice(0, 13)), cursor.slice(14)] : []),
      ]
    );
    const more = rows.length > 25;
    if (more) rows.pop();
    if (back) rows.reverse();
    const previous = back ? more : !!cursor;
    const next = back ? !!cursor : more;
    const base = '/inbox?closed=' + Number(closed) + (mine ? '&mine=1' : '');
    const jump = (r: Ticket, direction: string, label: string) =>
      link(c, base + '&' + direction + '=' + r.opened + '.' + r.id, label);
    return c.html(
      page(
        c,
        'admin',
        tr('Inquiries', 'İletişim kutusu'),
        '<p class="lead">' +
          tr(
            'Website inquiries for your teams. Claim a message before following up.',
            'Ekiplerinize web sitesinden gelen mesajları yanıtlamadan önce üstlenin.'
          ) +
          '</p>' +
          views(c, tr('Status', 'Durum'), [
            ['/inbox', tr('Open', 'Açık'), !closed && !mine],
            ['/inbox?mine=1', tr('Assigned to me', 'Bana atananlar'), mine],
            ['/inbox?closed=1', tr('Closed', 'Kapalı'), closed],
          ]) +
          (rows
            .slice(0, 25)
            .map(
              (r) =>
                `<section class="record request"><div>${link(c, '/inbox?id=' + r.id, label(r) + ' · ' + r.id.slice(-6))}<p>${stamp(r)}</p></div><span class="tag">${owner(r)} · ${state(r)}</span></section>`
            )
            .join('') || `<p>${tr('No inquiries in this view.', 'Bu görünümde mesaj yok.')}</p>`) +
          `<nav class="pager" aria-label="${tr('Pages', 'Sayfalar')}">` +
          (rows.length && previous ? jump(rows[0]!, 'after', tr('Previous', 'Önceki')) : '') +
          (rows.length && next ? jump(rows.at(-1)!, 'before', tr('Next', 'Sonraki')) : '') +
          '</nav>',
        user
      )
    );
  });
  app.post('/inbox', async (c) => {
    account(c, store, 'admin');
    const f = await body(c, 1024),
      user = account(c, store, 'admin', f);
    store.limit('inbox-action', user.id, 120, 60000);
    const id = field(f, 'id'),
      action = field(f, 'action');
    db.transaction(() => {
      const r = ticket(id, user.roles);
      check(String(r.version) === field(f, 'version'), 409);
      const claim = action === 'claim',
        release = action === 'release';
      check(claim ? available(r) : r.assignee === user.email, 403);
      if (r.state === 'closed' && action === 'working')
        check(!db.get('SELECT 1 FROM contacts WHERE fingerprint=? AND closed IS NULL', [r.fingerprint]), 409);
      check(claim || release || ['waiting', 'working', 'closed'].includes(action));
      check(r.state !== 'closed' || action === 'working' || claim, 409);
      const claimedState = r.state === 'closed' ? 'closed' : 'working';
      const transition = release ? 'new' : action;
      const target = claim ? claimedState : transition;
      db.run('UPDATE contacts SET assignee=?,state=?,updated=?,closed=?,version=version+1 WHERE id=?', [
        release ? null : user.email,
        target,
        store.now,
        target === 'closed' ? (r.closed ?? store.now) : null,
        id,
      ]);
      store.event(user.id, action, id, 'contact');
    });
    return c.redirect(url(c, '/inbox?id=' + id), 303);
  });
}
