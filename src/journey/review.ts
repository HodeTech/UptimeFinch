import { Hono, type Context } from 'hono';
import { PLANS } from '../services/commercial.ts';
import { PLATFORM_SCOPE } from '../platform-runtime.ts';
import type { StaffAccess, StaffSession } from '../services/staff.ts';
import { escapeHtml as esc } from '../web/html.ts';
import { mountStaffSession, hidden } from '../web/staff-session.ts';
import { readForm } from '../web/http.ts';
import { parseOnboardingManifest } from '../integrations/onboarding.ts';
import { type Applications } from './applications.ts';
import { ensure, minute } from './identity.ts';
import { failure, get, input, submit, view, type View } from './view.ts';
import { comparison, preview } from './wizard.ts';
import { navigation, landing, searchKey, type portfolio } from './portfolio.ts';

export function reviewChannel(apps: Applications) {
  return {
    active: (after: string) =>
      apps.db.all<{ id: string; version: number; digest: string; at: number }>(
        `SELECT id,version,digest,submitted at FROM applications
        WHERE state IN ('placing','submitted') AND id>? ORDER BY id LIMIT 25`,
        [after]
      ),
    reservation: (id: string) =>
      apps.db.get<{ reviewer: string; approver: string; at: number }>(
        'SELECT reviewer,approver,at FROM reservations WHERE id=?',
        [id]
      ),
    pending: () =>
      apps.db.all<{ id: string; version: number; digest: string; at: number }>(
        'SELECT id,version,digest,at FROM submissions WHERE ack IS NULL ORDER BY at LIMIT 50'
      ),
    ack: (id: string, version: number) =>
      apps.db.run('UPDATE submissions SET ack=? WHERE id=? AND version=?', [apps.now, id, version]),
    summary(id: string) {
      const a = apps.get(id);
      return {
        id,
        state: a.state,
        version: a.version,
        plan: a.plan,
        domain: a.domain,
        company: apps.accounts.account(a.owner).company,
      };
    },
    detail(id: string, version: number) {
      const a = apps.get(id, undefined, version);
      const previous = apps.db.get<{ domain: string; host: string; locale: string; plan: string; changed: number }>(
        `SELECT p.domain,p.host,p.locale,p.plan,p.nomination<>n.nomination changed FROM application_versions p JOIN application_versions n ON n.id=p.id
        WHERE p.id=? AND p.version<? AND n.version=? ORDER BY p.version DESC LIMIT 1`,
        [id, version, version]
      );
      const before = apps.db.get<{ manifest: string }>(
        'SELECT manifest FROM submissions WHERE id=? AND version<? ORDER BY version DESC LIMIT 1',
        [id, version]
      );
      return {
        digest: a.digest,
        manifest: a.manifest,
        prior: before?.manifest,
        previous,
        host: a.host,
        nomination: !!a.nominee,
        proof: apps.evidence(a),
        state: a.state,
        plan: a.plan,
        domain: a.domain,
        locale: a.locale,
      };
    },
    reserved: apps.reserved.bind(apps),
    reopen: apps.reopen.bind(apps),
    respond: apps.respond.bind(apps),
    approve: apps.approve.bind(apps),
    place: apps.place.bind(apps),
  };
}
export type Capability = 'review' | 'approve' | 'portfolio' | 'trial' | 'finance' | 'support' | 'audit' | 'operations';
interface Task {
  id: string;
  version: number;
  digest: string;
  at: number;
  assigned: string | null;
  claimed: number | null;
  reviewed: number | null;
  proof: string | null;
  grant_id: string | null;
  approved: string | null;
}
export class Desk {
  readonly db: StaffAccess['stores']['registry'];
  constructor(
    readonly access: StaffAccess,
    readonly channel: ReturnType<typeof reviewChannel>
  ) {
    this.db = access.stores.registry;
    this.db
      .exec(`CREATE TABLE IF NOT EXISTS capabilities(subject TEXT,role TEXT,expires INTEGER,PRIMARY KEY(subject,role));
      CREATE TABLE IF NOT EXISTS inbox(id TEXT,version INTEGER,digest TEXT,at INTEGER,assigned TEXT,reviewed INTEGER,
        proof TEXT,grant_id TEXT,approved TEXT,closed INTEGER,PRIMARY KEY(id,version));
      CREATE TABLE IF NOT EXISTS seat_reviews(request TEXT PRIMARY KEY,actor TEXT,grant_id TEXT,expires INTEGER);
      CREATE TABLE IF NOT EXISTS task_search(id TEXT,version INTEGER,keywords TEXT,PRIMARY KEY(id,version));
      CREATE INDEX IF NOT EXISTS oldest ON inbox(closed,at,id);`);
    if (!this.db.get("SELECT 1 FROM pragma_table_info('inbox') WHERE name='claimed'"))
      this.db.exec('ALTER TABLE inbox ADD COLUMN claimed INTEGER');
  }
  get now() {
    return this.access.stores.config.clock();
  }
  purge() {
    this.db.transaction(() => {
      this.db.run('DELETE FROM inbox WHERE closed<=?', [this.now - 30 * 1440 * minute]);
      this.db.run('DELETE FROM seat_reviews WHERE expires<=?', [this.now]);
      this.db.run('DELETE FROM task_search WHERE NOT EXISTS (SELECT 1 FROM inbox i WHERE i.id=task_search.id AND i.version=task_search.version AND i.closed IS NULL)');
    });
  }
  private cursor = '';
  sync() {
    const page = this.channel.active(this.cursor);
    const pending = this.channel.pending();
    for (const row of [...pending, ...page]) {
      this.db.transaction(() => {
        const summary = this.channel.summary(row.id);
        if (summary.version !== row.version || !['placing', 'submitted'].includes(summary.state)) {
          this.db.run('UPDATE inbox SET closed=? WHERE id=? AND version<=? AND closed IS NULL', [this.now, row.id, row.version]);
          this.db.run('DELETE FROM task_search WHERE id=? AND version<=?', [row.id, row.version]);
          return;
        }
        this.db.run('INSERT OR REPLACE INTO task_search VALUES(?,?,?)', [
          row.id,
          row.version,
          searchKey([row.id, summary.plan, summary.company, summary.domain].join(' ')),
        ]);
        this.db.run('UPDATE inbox SET closed=? WHERE id=? AND version<? AND closed IS NULL', [this.now, row.id, row.version]);
        this.db.run('INSERT OR IGNORE INTO inbox(id,version,digest,at) VALUES(?,?,?,?)', [
          row.id,
          row.version,
          row.digest,
          row.at,
        ]);
        {
          const current = this.db.get<Task>('SELECT * FROM inbox WHERE id=? AND version=?', [row.id, row.version])!;
          this.db.run('UPDATE inbox SET closed=NULL WHERE id=? AND version=? AND closed IS NOT NULL', [
            row.id,
            row.version,
          ]);
          if (summary.state === 'placing') {
            const placement = this.channel.reservation(row.id);
            ensure(placement, 409);
            if (!current.approved)
              this.db.run('UPDATE inbox SET assigned=?,approved=?,reviewed=? WHERE id=? AND version=?', [
                placement.reviewer,
                placement.approver,
                placement.at,
                row.id,
                row.version,
              ]);
          } else if (
            current.assigned &&
            (!this.has(current.assigned, 'review') ||
              !current.grant_id ||
              !this.access.matchesGrant(current.assigned, current.grant_id, PLATFORM_SCOPE, 'org_admin') ||
              current.approved ||
              !current.claimed || (current.reviewed ?? current.claimed) + 15 * minute <= this.now)
          ) {
            this.db.run(
              'UPDATE inbox SET assigned=NULL,approved=NULL,reviewed=NULL,grant_id=NULL,proof=NULL WHERE id=? AND version=?',
              [row.id, row.version]
            );
          }
        }
        ensure(
          this.db.get('SELECT 1 FROM inbox WHERE id=? AND version=? AND digest=?', [row.id, row.version, row.digest]),
          409
        );
      });
      if (pending.includes(row)) this.channel.ack(row.id, row.version);
    }
    this.cursor = page.length < 25 ? '' : page.at(-1)!.id;
  }
  has(subject: string, role: Capability) {
    return !!this.db.get('SELECT 1 FROM capabilities WHERE subject=? AND role=? AND expires>?', [
      subject,
      role,
      this.now,
    ]);
  }
  allow(s: StaffSession, role: Capability, fresh = false) {
    if (fresh) this.access.requireFresh(s);
    const grant = this.access.requireGrant(s, PLATFORM_SCOPE, ['org_admin']);
    ensure(this.has(s.userId, role), 403);
    return grant;
  }
  task(s: StaffSession, id: string, version: number) {
    const task = this.db.get<Task>('SELECT * FROM inbox WHERE id=? AND version=? AND closed IS NULL', [id, version]);
    ensure(task, 409);
    const mine = task.assigned === s.userId;
    const grant = this.allow(s, task.reviewed && !mine ? 'approve' : 'review');
    ensure(!task.assigned || mine || task.reviewed, 403);
    const current = this.channel.detail(id, version);
    ensure(task.digest === current.digest && ['submitted', 'placing'].includes(current.state), 409);
    if (mine && current.state === 'submitted')
      ensure(task.grant_id === grant.id && task.claimed && (task.reviewed ?? task.claimed) + 15 * minute > this.now, 403);
    return { task, current, mine };
  }
  act(s: StaffSession, id: string, version: number, action: string, reason: string, expected: string) {
    const { task, current, mine } = this.task(s, id, version);
    const actor = s.userId;
    const close = () => this.db.run('UPDATE inbox SET closed=? WHERE id=? AND version=?', [this.now, id, version]);
    if (current.state === 'placing') {
      this.allow(s, 'approve', true);
      ensure(action === 'retry' && !mine, 403);
      if (
        task.approved !== actor ||
          !task.proof ||
          task.proof !== current.proof ||
          !task.reviewed ||
          task.reviewed + 15 * minute <= this.now ||
          !task.grant_id ||
          !task.assigned ||
          !this.has(task.assigned, 'review') ||
          !this.access.matchesGrant(task.assigned, task.grant_id, PLATFORM_SCOPE, 'org_admin')
      ) {
        this.channel.reopen(id, version, actor);
        this.db.run(
          'UPDATE inbox SET assigned=NULL,reviewed=NULL,proof=NULL,grant_id=NULL,approved=NULL WHERE id=? AND version=?',
          [id, version]
        );
        return;
      }
      this.channel.place(id, actor);
      close();
      return;
    }
    if (action === 'claim') {
      const grant = this.allow(s, 'review');
      ensure(
        this.db.run('UPDATE inbox SET assigned=?,grant_id=?,claimed=? WHERE id=? AND version=? AND assigned IS NULL AND closed IS NULL', [
          actor,
          grant.id,
          this.now,
          id,
          version,
        ]).changes,
        409
      );
      return;
    }
    if (action === 'changes' || action === 'declined') {
      this.allow(s, 'review', true);
      ensure(mine, 403);
      this.channel.respond(id, version, actor, action, reason);
      close();
      return;
    }
    ensure(current.proof && current.proof === expected, 409);
    if (action === 'recommend') {
      const grant = this.allow(s, 'review', true);
      ensure(mine && grant.id === task.grant_id, 403);
      ensure(this.db.run(`UPDATE inbox SET reviewed=?,proof=? WHERE id=? AND version=?
        AND assigned=? AND grant_id=? AND closed IS NULL`, [
        this.now,
        current.proof,
        id,
        version,
        actor,
        grant.id,
      ]).changes, 409);
      return;
    }
    this.allow(s, 'approve', true);
    ensure(
      action === 'approve' &&
        !mine &&
        task.assigned &&
        task.reviewed &&
        task.grant_id &&
        task.proof === current.proof &&
        task.reviewed + 15 * minute > this.now &&
        this.has(task.assigned, 'review') &&
        this.access.matchesGrant(task.assigned, task.grant_id, PLATFORM_SCOPE, 'org_admin'),
      403
    );
    this.channel.approve(id, version, task.digest, current.proof, task.assigned, actor);
    this.db.run('UPDATE inbox SET approved=? WHERE id=? AND version=?', [actor, id, version]);
    this.channel.place(id, actor);
    close();
  }
}

function taskLabel(state: string, task: Task, t: View['t']) {
  if (state === 'placing') return t('Resume placement', 'Kuruluma devam et');
  if (task.reviewed) return t('Second decision', 'İkinci onay');
  return task.assigned ? t('Assigned to you', 'Size atandı') : t('Unassigned', 'Atama bekliyor');
}

function taskCard(desk: Desk, s: StaffSession, r: Task, term: string, ui: View) {
  const { t, time, form, link } = ui;
  const a = desk.channel.summary(r.id);
  if (a.version !== r.version || !['submitted', 'placing'].includes(a.state)) return '';
  if (r.assigned && r.assigned !== s.userId && !r.reviewed) return '';
  if (!desk.has(s.userId, r.reviewed && r.assigned !== s.userId ? 'approve' : 'review')) return '';
  if (![a.company, r.id, a.domain, a.plan].some((field) => searchKey(field).includes(term))) return '';
  const state = taskLabel(a.state, r, t);
  return `<article class="record"><div><h2>${esc(a.company)} · ${esc(a.domain)}</h2>
    <small>${PLANS[a.plan].name} · ${time(r.at)} · #${r.version}</small></div><span class="tag">${esc(state)}</span>${
      r.assigned
        ? link('/decision?id=' + r.id, t('Review', 'İncele'))
        : form(
            '/decision',
            hidden('id', r.id) +
              hidden('version', r.version) +
              submit(t('Claim review', 'İncelemeyi üstlen'), 'claim')
          )
    }</article>`;
}

function reviewQueue(desk: Desk, s: StaffSession, c: Context, ui: View) {
  const { t, link, lang } = ui;
  const q = (c.req.query('q') ?? '').slice(0, 100);
  const term = searchKey(q);
  const cursor = Number(c.req.query('at') ?? 0);
  const after = c.req.query('after') ?? '';
  ensure(Number.isSafeInteger(cursor) && cursor >= 0);
  const rows = desk.db.all<Task>(
    `SELECT i.* FROM inbox i JOIN task_search s USING(id,version)
    WHERE closed IS NULL AND (at,id)>(?,?) AND instr(s.keywords,?)>0 AND
    ((? AND (assigned IS NULL OR assigned=?)) OR (? AND reviewed IS NOT NULL AND assigned<>?))
    ORDER BY at,id LIMIT 26`,
    [
      cursor,
      after,
      term,
      Number(desk.has(s.userId, 'review')),
      s.userId,
      Number(desk.has(s.userId, 'approve')),
      s.userId,
    ]
  );
  const last = rows[24];
  const first = after ? link('/staff?q=' + encodeURIComponent(q), t('First page', 'İlk sayfa')) : '';
  const more =
    rows.length > 25 && last
      ? link(
          '/staff?at=' + last.at + '&after=' + last.id + '&q=' + encodeURIComponent(q),
          t('Next page', 'Sonraki sayfa')
        )
      : '';
  const cards = rows.slice(0, 25).map((r) => taskCard(desk, s, r, term, ui));
  return `<form method="get" class="search">${hidden('lang', lang)}${input('q', t('Company, domain, plan or reference', 'Kuruluş, alan adı, paket veya referans'), q, 'maxlength="100"')}${submit(t('Search', 'Ara'))}${q || after ? link('/staff', t('Clear', 'Temizle')) : ''}</form>
        <section>${cards.join('') || t('No matching tasks.', 'Eşleşen görev yok.')}${first} ${more}</section>`;
}

function decisionAction(placing: boolean, mine: boolean, t: View['t']) {
  if (placing) return submit(t('Retry placement', 'Kurulumu yeniden dene'), 'retry');
  if (mine) return submit(t('Recommend approval', 'Onay öner'), 'recommend');
  return submit(t('Approve private workspace', 'Özel kurulumu onayla'), 'approve');
}

export function workforce(
  desk: Desk,
  extension?: ReturnType<typeof portfolio>,
  issuer?: import('./federation.ts').PortalLogin
) {
  const app = new Hono();
  const { access } = desk;
  const { user } = mountStaffSession(app, access, 'finch-desk', issuer);
  extension?.mount(app, user, !!issuer);
  app.onError((e, c) => failure(e, c, true));
  app.get('/', (c) => c.redirect(view(c).url('/staff/login'), 303));
  app.get('/staff', (c) => {
    const s = user(c),
      ui = view(c, s.csrf, true),
      { t, page, time } = ui;
    if (
      issuer &&
      (!access
        .grants(s.userId)
        .some((g) => g.orgId === PLATFORM_SCOPE.orgId && g.role === 'org_admin' && !g.productId) ||
        landing(desk, s) === '/staff/custody/claim')
    ) {
      return c.html(
        page(
          t('Access pending', 'Erişim bekleniyor'),
          '<p>' +
            t(
              'Ask your workforce administrator to assign the required permissions.',
              'Gerekli yetkileri tanımlaması için ekip yöneticinizle iletişime geçin.'
            ) +
            '</p>',
          true
        ),
        403
      );
    }
    if (s.recoveryRequired) return c.redirect(view(c).url('/staff/rotate'), 303);
    if (!access.grants(s.userId).some((g) => g.orgId === PLATFORM_SCOPE.orgId && g.role === 'org_admin'))
      return c.redirect(view(c).url('/staff/custody/claim'), 303);
    access.requireGrant(s, PLATFORM_SCOPE, ['org_admin']);
    const start = extension ? landing(desk, s) : '/staff';
    if (start !== '/staff') return c.redirect(view(c).url(start), 303);
    desk.sync();
    const queue = reviewQueue(desk, s, c, ui);
    let nav = '';
    if (extension) nav = navigation(desk, s, ui, undefined, !!issuer);
    else if (!issuer) nav = ui.link('/staff/custody/claim', t('Recovery assignments', 'Kurtarma görevleri'));
    return c.html(page(t('Applications', 'Başvurular'), queue, { nav, meta: time(desk.now) }));
  });
  app.get('/decision', (c) => {
    const s = user(c),
      ui = view(c, s.csrf, true);
    const { t, page, form, link } = ui;
    const id = c.req.query('id') ?? '';
    const version = desk.db.get<{ version: number }>('SELECT version FROM inbox WHERE id=? AND closed IS NULL', [
      id,
    ])?.version;
    ensure(version, 409);
    const { task, current, mine } = desk.task(s, id, version);
    ensure(task.assigned, 403);
    const m = parseOnboardingManifest(current.manifest);
    const keys =
      hidden('id', id) +
      hidden('version', version) +
      hidden('proof', current.proof ?? '') +
      input(
        'code',
        t('Fresh authenticator code', 'Yeni doğrulama kodu'),
        '',
        'pattern="[0-9]{6}" inputmode="numeric" autocomplete="one-time-code" required'
      );
    const placing = current.state === 'placing';
    const action = decisionAction(placing, mine, t);
    const canAct = placing ? !mine : !!current.proof;
    const nomineeChange = current.previous?.changed ? t('Nominee changed', 'Aday değişti') : '';
    return c.html(
      page(
        m.page.productName,
        `<div class="context">${link('/staff', t('Queue', 'Kuyruk'))} · ${PLANS[current.plan].name} · #${version} <details><summary>${t('Application reference', 'Başvuru numarası')}</summary><small>${esc(id)}</small></details></div>
      <section><h2>${esc(current.domain)} → ${esc(current.host)}</h2>
      <p class="notice">${
        current.proof
          ? t(
              'Test ownership, eligibility and source checks passed.',
              'Test sahipliği, uygunluk ve kaynak kontrolleri geçti.'
            )
          : t(
              'Hold for ownership, eligibility or recent source evidence.',
              'Sahiplik, uygunluk veya güncel kaynak kanıtı bekleniyor.'
            )
      }</p>
      <p>${current.nomination ? t('Second administrator nominated.', 'İkinci yönetici adayı var.') : t('No second administrator yet.', 'İkinci yönetici henüz yok.')}</p>
      ${current.previous ? `<p>${t('Previous', 'Önceki')} · ${esc(current.previous.domain)} → ${esc(current.previous.host)} · ${esc(current.previous.locale)} · ${esc(current.previous.plan)} ${nomineeChange}</p>` : ''}
      <p>${t('Page language', 'Sayfa dili')} · ${current.locale === 'tr' ? 'Türkçe' : 'English'}</p>
      ${comparison(current.prior ?? current.manifest, current.manifest, ui)}${preview(m, ui)}
      <p>${t('Private only. No DNS, sending or charge.', 'Yalnızca özel erişim. DNS, gönderim veya tahsilat yok.')}</p>
      ${canAct ? form('/decision', keys + action) : ''}</section>
      ${
        mine && current.state === 'submitted' && !desk.channel.reserved(id)
          ? `<section>${form(
              '/decision',
              keys +
                input('reason', t('Public reply to applicant', 'Başvuru sahibine yanıt')) +
                `<div class="row">${submit(t('Request changes', 'Düzeltme iste'), 'changes')}${submit(t('Decline', 'Reddet'), 'declined', true)}</div>`
            )}</section>`
          : ''
      }`
      )
    );
  });
  app.post('/decision', async (c) => {
    const f = get(await readForm(c, 4096)),
      s = user(c);
    access.checkMutation(s, c.req.header('origin'), f('csrf'));
    if (f('action') !== 'claim') access.reverify(s, f('code'));
    desk.act(s, f('id'), Number(f('version')), f('action'), f('reason'), f('proof'));
    return c.redirect(view(c).url(f('action') === 'claim' ? '/decision?id=' + f('id') : '/staff'), 303);
  });
  return app;
}
