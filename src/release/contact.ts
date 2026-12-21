import type { Hono } from 'hono';
import { escapeHtml as esc } from '../web/html.ts';
import {
  account,
  body,
  button,
  check,
  clean,
  day,
  email,
  field,
  form,
  hidden,
  ip,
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
export function receive(site: Hono, store: Store) {
  site.post('/contact', async (c) => {
    store.limit('contact-ip', ip(c), 5);
    const data = await body(c, 40000);
    const keys = ['subject', 'plan', 'email', 'website', 'message'];
    check(data.size === keys.length && keys.every((k) => data.getAll(k).length === 1) && !field(data, 'website'), 400);
    const to = email(field(data, 'email')),
      topic = field(data, 'subject') as Ticket['topic'],
      offer = field(data, 'plan');
    check(Object.hasOwn(topics, topic) && ['', 'launch', 'team', 'scale', 'custom'].includes(offer));
    const message = clean(field(data, 'message'), 3000, 10);
    const [role] = topics[topic];
    store.limit('contact-mail', to, 4, 60 * minute);
    store.limit('contact-all', '', 120, 60 * minute);
    const id = store
      .hash('inquiry', JSON.stringify([to, topic, offer, message, Math.floor(store.now / day)]))
      .slice(0, 24);
    store.db.transaction(() => {
      const payload = store.seal('contact/' + id, JSON.stringify({ to, message }));
      if (
        !store.db.run(
          "INSERT OR IGNORE INTO contacts(id,topic,role,plan,body,opened,state,updated) VALUES(?,?,?,?,?,?,'new',?)",
          [id, topic, role, offer, payload, store.now, store.now]
        ).changes
      )
        return;
      store.event('visitor', 'contact', id);
      for (const staff of store.config.staff.filter((s) => s.roles.includes(role))) {
        store.enqueue(
          'contact',
          staff.email,
          id,
          'UptimeFinch · ' + topics[topic][1],
          `New inquiry · ${topics[topic][1]}\n${origins.admin}/inbox?id=${id}`
        );
      }
    });
    const tr = t(c);
    return c.html(
      page(
        c,
        'site',
        tr('Message received', 'Mesajınız alındı'),
        `<section>${tr('Our team will reply by email. Your reference', 'Ekibimiz e-postayla yanıt verecek. Takip numaranız')} <code>${id}</code></section>${link(c, lang(c) === 'tr' ? '/tr.html' : '/', tr('Home', 'Ana sayfa'), true)}`
      ),
      201
    );
  });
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
export function inbox(app: Hono, store: Store) {
  const { db } = store;
  function ticket(id: string, roles: Duty[]) {
    const row = db.get<Ticket>('SELECT * FROM contacts WHERE id=?', [id]);
    check(row && roles.includes(row.role), 403);
    return row;
  }
  app.get('/inbox', (c) => {
    const user = account(c, store, 'admin'),
      tr = t(c),
      index = lang(c) === 'en' ? 0 : 1;
    const label = (r: Ticket) => topics[r.topic][index + 1]!;
    const owner = (r: Ticket) => esc(store.person(r.assignee ?? '')?.name ?? tr('Unassigned', 'Atanmadı'));
    const state = (r: Ticket) => states[r.state][index];
    const stamp = (r: Ticket) =>
      `<small>${new Date(r.opened).toISOString().slice(0, 16).replace('T', ' ')} UTC · ${tr('Elapsed', 'Geçen süre')} ${age((r.closed ?? store.now) - r.opened, index === 1)}</small>`;
    const id = c.req.query('id');
    if (id) {
      const r = ticket(id, user.roles);
      const { message, to } = JSON.parse(store.open('contact/' + r.id, r.body));
      const recipients = db.all<{ state: string; n: number }>(
        'SELECT state,count(*) n FROM letters WHERE reference=? GROUP BY state',
        [id]
      );
      const log = db.all<{ name: string; action: string; at: number }>(
        'SELECT p.email name,e.action,e.at FROM events e LEFT JOIN principals p ON e.actor=p.id WHERE entity=? ORDER BY seq DESC LIMIT 40',
        [id]
      );
      const assigned = r.assignee === user.email;
      const choices = assigned
        ? r.state === 'closed'
          ? button(tr('Reopen', 'Yeniden aç'), 'working')
          : button(tr('Await reply', 'Yanıt bekle'), 'waiting', true) +
            button(tr('Close', 'Kapat'), 'closed') +
            button(tr('Release', 'Atamayı kaldır'), 'release', true)
        : button(tr('Assign to me', 'Üstlen'), 'claim');
      return c.html(
        page(
          c,
          'admin',
          label(r),
          link(c, '/inbox', tr('All inquiries', 'Tüm mesajlar')) +
            `<section>${stamp(r)}<p>${esc(to)} · ${esc(r.plan)}</p><p class="verbatim">${esc(message)}</p><p>${owner(r)} · ${state(r)}</p>${form(c, '/inbox', hidden('id', id) + hidden('version', r.version) + choices, user)}</section>
 <section><h2>${tr('Activity', 'İşlem geçmişi')}</h2><p>${tr('Email notifications', 'E-posta bildirimleri')} · ${recipients.map((x) => esc(x.state) + ' ' + x.n).join(' · ')}</p>${log.map((e) => `<p>${esc(store.person(e.name)?.name ?? '—')} · ${esc(e.action)} · ${new Date(e.at).toISOString().slice(0, 16)} UTC</p>`).join('')}</section>`,
          user
        )
      );
    }
    const closed = c.req.query('closed') === '1',
      offset = Number(c.req.query('offset') ?? 0);
    check(Number.isSafeInteger(offset) && offset >= 0 && offset < 100000);
    const rows = db.all<Ticket>(
      `SELECT * FROM contacts WHERE role IN (${user.roles.map(() => '?')}) AND closed IS ${closed ? 'NOT' : ''} NULL ORDER BY opened DESC,id LIMIT 26 OFFSET ?`,
      [...user.roles, offset]
    );
    const base = '/inbox?closed=' + Number(closed);
    return c.html(
      page(
        c,
        'admin',
        tr('Inquiries', 'İletişim kutusu'),
        `<nav class="row">${link(c, '/inbox', tr('Open', 'Açık'), !closed)} ${link(c, '/inbox?closed=1', tr('Closed', 'Kapalı'), closed)}</nav>` +
          (rows
            .slice(0, 25)
            .map(
              (r) =>
                `<section class="record"><div>${link(c, '/inbox?id=' + r.id, label(r) + ' · ' + r.id.slice(-6))}<p>${stamp(r)}</p></div><span>${owner(r)} · ${state(r)}</span></section>`
            )
            .join('') || `<p>${tr('No inquiries in this view.', 'Bu görünümde mesaj yok.')}</p>`) +
          (offset ? link(c, base + '&offset=' + (offset - 25), tr('Previous', 'Önceki')) : '') +
          (rows.length > 25 ? link(c, base + '&offset=' + (offset + 25), tr('Next', 'Sonraki')) : ''),
        user
      )
    );
  });
  app.post('/inbox', async (c) => {
    const f = await body(c, 1024),
      user = account(c, store, 'admin', f);
    const id = field(f, 'id'),
      action = field(f, 'action');
    db.transaction(() => {
      const r = ticket(id, user.roles);
      check(String(r.version) === field(f, 'version'), 409);
      const claim = action === 'claim',
        release = action === 'release';
      check(claim || r.assignee === user.email, 403);
      check(claim || release || ['waiting', 'working', 'closed'].includes(action));
      check(r.state !== 'closed' || action === 'working' || claim, 409);
      const target = claim ? (r.state === 'closed' ? 'closed' : 'working') : release ? 'new' : action;
      db.run('UPDATE contacts SET assignee=?,state=?,updated=?,closed=?,version=version+1 WHERE id=?', [
        release ? null : user.email,
        target,
        store.now,
        target === 'closed' ? (r.closed ?? store.now) : null,
        id,
      ]);
      store.event(user.id, action, id);
    });
    return c.redirect(url(c, '/inbox?id=' + id), 303);
  });
}
