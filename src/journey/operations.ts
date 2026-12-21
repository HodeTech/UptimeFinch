import { parseOnboardingManifest } from '../integrations/onboarding.ts';
import type { Plan } from '../services/commercial.ts';
import type { Applications } from './applications.ts';
import { address, ensure, label, minute, ref } from './identity.ts';
import { Billing } from './billing.ts';
import { PLANS } from '../services/commercial.ts';
import { DAY_MS } from '../domain/time.ts';

export const roles = ['admin', 'operator', 'publisher', 'responder', 'billing', 'privacy', 'viewer'] as const;
export type Role = (typeof roles)[number] | 'owner';
export interface Invitation {
  request: string;
  id: string;
  email: string;
  role: Role;
  issuer: string;
  approver: string | null;
  expires: number;
  state: string;
}
export type Ticket = {
  ticket: string;
  id: string;
  customer: string;
  subject: string;
  category: string;
  priority: string;
  lang: string;
  state: string;
  agent: string | null;
  access_until: number;
  changed: number;
  version: number;
};
export type Reply = { at: number; author: string; body: string; internal: number };
function replyState(kind: string, current: string, staff: boolean) {
  switch (kind) {
    case 'note':
      return current;
    case 'close':
      return 'closed';
    case 'resolve':
      return 'resolved';
    case 'escalate':
      return 'open';
    default:
      return staff ? 'waiting' : 'open';
  }
}
function message(body: string) {
  const normalized = body.replaceAll('\r\n', '\n');
  label(normalized.replaceAll('\n',' '), 1500);
  return normalized.trim();
}
export class Operations {
  readonly db;
  readonly billing;
  verifyWitness?: (request: string, reviewer: string, approver: string) => boolean;
  financialSupport?: (actor: string) => boolean;
  onRevocation?: (id: string, target: string) => void;
  constructor(readonly apps: Applications) {
    this.db = apps.db;
    this.billing = new Billing(apps, (id, plan) => this.fits(id, plan));
    apps.currentOffer = (id) =>
      this.db.get<{ plan: Plan }>('SELECT plan FROM contracts WHERE id=?', [id])?.plan ?? apps.get(id).plan;
    this.db.exec(`CREATE TABLE IF NOT EXISTS team_requests(request TEXT PRIMARY KEY,id TEXT,email TEXT,role TEXT,issuer TEXT,
        approver TEXT,expires INTEGER,state TEXT);
      CREATE INDEX IF NOT EXISTS pending_seats ON team_requests(id,state,expires);
      CREATE TABLE IF NOT EXISTS witnessed_seats(request TEXT PRIMARY KEY REFERENCES team_requests(request) ON DELETE CASCADE,
        reviewer TEXT,first_grant TEXT,approver TEXT,second_grant TEXT);
      CREATE TABLE IF NOT EXISTS removal_requests(request TEXT PRIMARY KEY,id TEXT,target TEXT,role TEXT,issuer TEXT,expires INTEGER);
      CREATE TABLE IF NOT EXISTS cases(ticket TEXT PRIMARY KEY,id TEXT,customer TEXT,subject TEXT,category TEXT,priority TEXT,lang TEXT,
        state TEXT,agent TEXT,access_until INTEGER,changed INTEGER,version INTEGER);
      CREATE INDEX IF NOT EXISTS cases_owner ON cases(id,customer,changed);
      CREATE INDEX IF NOT EXISTS support_priority ON cases((state='closed'),(priority='urgent') DESC,changed,ticket);
      CREATE INDEX IF NOT EXISTS seats_due ON team_requests(expires,request) WHERE state='pending' AND approver IS NULL;
      CREATE TABLE IF NOT EXISTS conversations(seq INTEGER PRIMARY KEY,ticket TEXT,at INTEGER,author TEXT,body TEXT,internal INTEGER);
      CREATE INDEX IF NOT EXISTS case_history ON conversations(ticket,seq);`);
  }
  get now() {
    return this.apps.now;
  }
  // Fixture retention. Keep identifiers, anchors, decisions and consumed terms for reconciliation.
  purge() {
    const now = this.now, month = now - 30 * DAY_MS, quarter = now - 90 * DAY_MS;
    this.db.transaction(() => {
      this.db.run('DELETE FROM entry_sessions WHERE expires<=?', [now]);
      this.db.run('DELETE FROM entry_budget WHERE until_ms<=?', [now]);
      this.db.run('DELETE FROM challenges WHERE issued<=?', [now - 10 * minute]);
      this.db.run('DELETE FROM removal_requests WHERE expires<=?', [now]);
      this.db.run('DELETE FROM team_requests WHERE expires<=?', [now - 7 * DAY_MS]);
      this.db.run(`DELETE FROM cases WHERE (state='closed' AND changed<=?)
        OR id IN (SELECT id FROM contracts WHERE state='closed' AND until<=?)`, [quarter, quarter]);
      this.db.run('DELETE FROM conversations WHERE NOT EXISTS(SELECT 1 FROM cases WHERE cases.ticket=conversations.ticket)');
      this.db.run(`DELETE FROM submissions WHERE at<=? AND ack IS NOT NULL AND id IN
        (SELECT id FROM applications WHERE state IN ('ready','declined','draft','changes'))`, [month]);
      this.db.run(`DELETE FROM application_versions WHERE NOT EXISTS (SELECT 1 FROM submissions s
        WHERE s.id=application_versions.id AND s.version=application_versions.version)`);
      this.db.run(`DELETE FROM proofs WHERE expires<=? AND NOT EXISTS
        (SELECT 1 FROM applications a WHERE a.id=proofs.id AND a.state='placing')`, [now]);
      this.db.run(`DELETE FROM applications WHERE state IN ('declined','draft','changes') AND touched<=?
        AND NOT EXISTS(SELECT 1 FROM submissions s WHERE s.id=applications.id)
        AND NOT EXISTS(SELECT 1 FROM reservations r WHERE r.id=applications.id)`, [quarter]);
      this.db.run(`UPDATE applications SET nominee='',reason='',manifest='',host=id||'.invalid'
        WHERE id IN (SELECT id FROM contracts WHERE state='closed' AND until<=?) AND manifest<>''`, [month]);
      this.db.run(`DELETE FROM memberships WHERE role NOT IN ('owner','privacy')
        AND id IN (SELECT id FROM contracts WHERE state='closed' AND until<=?)`, [month]);
      this.db.run(`DELETE FROM applicants WHERE ((verified=0 AND created<=?) OR created<=?)
        AND NOT EXISTS (SELECT 1 FROM memberships m WHERE m.subject=applicants.id)
        AND NOT EXISTS (SELECT 1 FROM applications a WHERE a.owner=applicants.id)
        AND NOT EXISTS (SELECT 1 FROM entry_sessions s WHERE s.subject=applicants.id)
        AND NOT EXISTS (SELECT 1 FROM journey_audit j WHERE j.actor=applicants.id AND j.at>?)`, [now - DAY_MS, quarter, quarter]);
      // The owner foreign key remains usable for custody checks. Remove credentials and contacts
      // only when no other application, privacy duty or live workspace still needs them.
      this.db.run(`UPDATE applicants SET (name,company,email,password,factor,zone)=('','',NULL,NULL,NULL,'UTC')
        WHERE email IS NOT NULL AND id IN (SELECT a.owner FROM applications a JOIN contracts c USING(id)
          WHERE c.state='closed' AND c.until<=?)
        AND NOT EXISTS (SELECT 1 FROM applications a LEFT JOIN contracts c USING(id)
          WHERE a.owner=applicants.id AND (c.state IS NOT 'closed' OR c.until>?))
        AND NOT EXISTS (SELECT 1 FROM memberships m LEFT JOIN contracts c USING(id)
          WHERE m.subject=applicants.id AND (m.role='privacy' OR c.state IS NOT 'closed'))`, [month, month]);
      this.db.run('DELETE FROM entry_sessions WHERE subject IN (SELECT id FROM applicants WHERE email IS NULL)');
      this.db.run('DELETE FROM recovery_keys WHERE subject IN (SELECT id FROM applicants WHERE email IS NULL)');
      this.db.run(`DELETE FROM account_mail WHERE at<=? OR NOT EXISTS
        (SELECT 1 FROM applicants a WHERE a.id=account_mail.subject AND a.email IS NOT NULL)`, [month]);
      this.db.run('DELETE FROM account_retry WHERE NOT EXISTS(SELECT 1 FROM account_mail WHERE account_mail.id=account_retry.id)');
      this.db.run('DELETE FROM journey_audit WHERE at<=?', [now - 400 * DAY_MS]);
    });
  }
  grants(id: string, subject: string) {
    const a = this.apps.get(id);
    ensure(a.state === 'ready' && a.page && this.billing.state(id).state !== 'closed', 403);
    const assigned = this.db
      .all<{ role: Role }>('SELECT role FROM memberships WHERE id=? AND subject=?', [id, subject])
      .map((r) => r.role);
    ensure(assigned.length, 403);
    return assigned;
  }
  require(id: string, actor: string, allowed: Role[], growth = true) {
    const grants = this.grants(id, actor);
    ensure(grants.some((role) => allowed.includes(role)) && (!growth || this.billing.active(id)), 403);
  }
  seats(id: string) {
    const { party } = this.apps.term(id);
    return this.db.get<{ n: number }>(
      `SELECT COUNT(*) n FROM (
      SELECT a.email FROM memberships m JOIN applicants a ON a.id=m.subject JOIN terms t ON t.id=m.id WHERE t.party=? AND NOT EXISTS(SELECT 1 FROM contracts c WHERE c.id=m.id AND c.state='closed')
      UNION SELECT r.email FROM team_requests r JOIN terms t ON r.id=t.id WHERE t.party=? AND r.state='pending' AND r.expires>?)`,
      [party, party, this.now]
    )!.n;
  }
  mailUsed(id: string) {
    const party = this.apps.term(id).party;
    const period = this.billing.usagePeriod(id);
    return this.db.get<{ n: number }>(
      `SELECT COUNT(*) n FROM mail_reservations m JOIN terms t ON 'org-'||t.id=m.org_id
      WHERE t.party=? AND m.period=?`,
      [party, period]
    )!.n;
  }
  reserveMail(org: string, key: string, existingSubscriber = false) {
    return this.db.transaction(() => {
      const row = this.db.get<{ id: string }>("SELECT id FROM terms WHERE 'org-'||id=?", [org]);
      if (!row) return false;
      const term = this.billing.state(row.id);
      if (!this.billing.active(row.id) && !(existingSubscriber && term.state === 'expired')) return false;
      if (this.db.get('SELECT 1 FROM mail_reservations WHERE message_id=? AND org_id=?', [key, org])) return true;
      if (this.mailUsed(row.id) >= PLANS[term.plan].email) return false;
      this.db.run('INSERT INTO mail_reservations VALUES(?,?,?)', [key, org, this.billing.usagePeriod(row.id)]);
      return true;
    });
  }
  usage(id: string) {
    const party = this.apps.term(id).party;
    const rows = this.db
      .all<{ id: string; manifest: string; page: string | null }>(
        'SELECT a.id,a.manifest,a.page FROM applications a JOIN reservations r ON a.id=r.id WHERE r.party=?',
        [party]
      )
      .filter((row) => !this.apps.retired?.(row.id));
    const services = rows.map((a) => parseOnboardingManifest(a.manifest).components);
    let subscribers = 0;
    for (const row of rows) {
      if (!row.page || this.billing.state(row.id).state === 'closed') continue;
      subscribers += this.apps.accounts.stores
        .environment('env-' + row.id)
        .get<{ n: number }>('SELECT COUNT(*) n FROM subscriptions WHERE page_id=? AND active=1', [row.page])!.n;
    }
    return {
      staff: this.seats(id),
      pages: rows.length,
      hostnames: rows.length,
      components: Math.max(0, ...services.map((s) => s.length)),
      checks: services.flat().filter((c) => c.source.kind === 'probe').length,
      series: services.flat().filter((c) => c.source.kind === 'traffic').length,
      subscribers,
      email: this.mailUsed(id),
    };
  }
  fits(id: string, plan: Plan) {
    const use = this.usage(id);
    return (Object.keys(use) as (keyof typeof use)[]).every((k) => use[k] <= PLANS[plan][k]);
  }
  private capacity(id: string) {
    ensure(this.seats(id) <= PLANS[this.billing.state(id).plan].staff, 409);
  }
  roster(id: string) {
    return this.db.all<{ subject: string; email: string; role: Role }>(
      `SELECT m.subject,u.email,m.role FROM memberships m JOIN applicants u ON m.subject=u.id
      WHERE m.id=? ORDER BY u.email,m.role`,
      [id]
    );
  }
  coverage(id: string) {
    const list = this.roster(id);
    return (
      new Set(list.filter((m) => ['owner', 'admin'].includes(m.role)).map((m) => m.subject)).size >= 2 &&
      list.filter((m) => m.role === 'publisher').length >= 2 &&
      list.some((m) => m.role === 'responder')
    );
  }
  invite(id: string, actor: string, email: string, role: string) {
    return this.db.transaction(() => {
      this.require(id, actor, ['owner', 'admin'], role !== 'billing');
      const to = address(email);
      ensure(
        (roles as readonly string[]).includes(role) &&
          to !== this.apps.accounts.account(actor).email &&
          !this.roster(id).some((m) => m.email === to && m.role === role)
      );
      const request = ref();
      this.db.run("UPDATE team_requests SET state='replaced' WHERE id=? AND email=? AND role=? AND state='pending'", [
        id,
        to,
        role,
      ]);
      this.db.run("INSERT INTO team_requests VALUES(?,?,?,?,?,?,?,'pending')", [
        request,
        id,
        to,
        role,
        actor,
        null,
        this.now + DAY_MS,
      ]);
      this.capacity(id);
      this.apps.accounts.event(actor, 'seat.request', request);
      return request;
    });
  }
  reconcileWitnesses(scope?: string) {
    if (!this.verifyWitness) return;
    for (const r of this.db.all<Invitation>(
      `SELECT * FROM team_requests WHERE state='pending' AND approver LIKE 'witness:%'
      AND expires>? AND (? IS NULL OR id=?)`,
      [this.now, scope ?? null, scope ?? null]
    )) {
      const [, first, second] = r.approver!.split(':');
      if (first && second && this.needsWitness(r) && this.verifyWitness(r.request, first, second)) continue;
      this.db.transaction(() => {
        if (!this.db.run("UPDATE team_requests SET approver=NULL WHERE request=? AND state='pending' AND approver=?",
          [r.request, r.approver]).changes) return;
        this.db.run('DELETE FROM witnessed_seats WHERE request=?', [r.request]);
        this.apps.accounts.event('scheduler', 'seat.needs-review', r.request);
      });
    }
  }
  pending(request: string) {
    const r = this.db.get<Invitation>("SELECT * FROM team_requests WHERE request=? AND state='pending' AND expires>?", [
      request,
      this.now,
    ]);
    ensure(r, 409);
    return r;
  }
  reviewSeat(request: string, actor: string, mode: 'approve' | 'cancel') {
    this.db.transaction(() => {
      const r = this.pending(request);
      this.require(r.id, actor, ['owner', 'admin'], mode === 'approve' && r.role !== 'billing');
      if (mode === 'approve') {
        ensure(!r.approver && actor !== r.issuer && this.apps.accounts.account(actor).email !== r.email, 403);
        this.require(r.id, r.issuer, ['owner', 'admin'], r.role !== 'billing');
        this.db.run('UPDATE team_requests SET approver=? WHERE request=?', [actor, request]);
      } else this.db.run("UPDATE team_requests SET state='cancelled' WHERE request=?", [request]);
      this.apps.accounts.event(actor, 'seat.' + mode, request);
    });
  }
  // A separately witnessed staff decision can supply missing quorum in a small organization.
  needsWitness(r: Invitation) {
    return !this.roster(r.id).some(
      (m) => m.subject !== r.issuer && m.email !== r.email && ['owner', 'admin'].includes(m.role)
    );
  }
  witness(request: string, reviewer: string, approver: string) {
    const r = this.pending(request);
    ensure(
      this.needsWitness(r) && reviewer !== approver && !r.approver && r.issuer !== reviewer && r.issuer !== approver,
      403
    );
    this.require(r.id, r.issuer, ['owner', 'admin'], r.role !== 'billing');
    this.db.transaction(() => {
      ensure(this.db.run(`UPDATE team_requests SET approver=?
        WHERE request=? AND approver IS NULL AND state='pending' AND expires>?`,
        ['witness:' + reviewer + ':' + approver, request, this.now]).changes, 409);
      this.apps.accounts.event(approver, 'seat.witness', request);
    });
  }
  accept(request: string, subject: string) {
    this.db.transaction(() => {
      const r = this.pending(request),
        a = this.apps.accounts.account(subject);
      ensure(
        a.factor && a.verified && a.email === r.email && r.approver && r.approver !== subject && r.issuer !== subject,
        403
      );
      this.require(r.id, r.issuer, ['owner', 'admin'], r.role !== 'billing');
      if (r.approver.startsWith('witness:')) {
        const [, first, second] = r.approver.split(':');
        ensure(first && second && this.needsWitness(r) && this.verifyWitness?.(request, first, second), 403);
      } else this.require(r.id, r.approver, ['owner', 'admin'], r.role !== 'billing');
      this.capacity(r.id);
      this.db.run('INSERT INTO memberships VALUES(?,?,?)', [r.id, subject, r.role]);
      this.db.run("UPDATE team_requests SET state='accepted' WHERE request=?", [request]);
      this.db.run('UPDATE applicants SET elevated=1 WHERE id=?', [subject]);
      this.db.run('DELETE FROM recovery_keys WHERE subject=?', [subject]);
      this.db.run('DELETE FROM entry_sessions WHERE subject=?', [subject]);
      this.apps.accounts.event(subject, 'seat.accept', request);
      if (r.role === 'admin') this.reconcileWitnesses(r.id);
    });
  }
  remove(id: string, actor: string, target: string, role: string) {
    this.require(id, actor, ['owner', 'admin'], false);
    ensure(
      actor !== target && role !== 'owner' && this.roster(id).some((m) => m.subject === target && m.role === role),
      403
    );
    const code = ref();
    this.db.run('INSERT INTO removal_requests VALUES(?,?,?,?,?,?)', [code, id, target, role, actor, this.now + 15 * minute]);
    this.apps.accounts.event(actor, 'seat.removal-requested', code);
    return code;
  }
  revoke(code: string, actor: string) {
    this.db.transaction(() => {
      const r = this.db.get<{ id: string; target: string; role: string; issuer: string }>(
        'SELECT * FROM removal_requests WHERE request=? AND expires>?',
        [code, this.now]
      );
      ensure(r && actor !== r.target && actor !== r.issuer, 403);
      this.require(r.id, actor, ['admin', 'owner'], false);
      this.require(r.id, r.issuer, ['admin', 'owner'], false);
      const count = (role: string) => this.roster(r.id).filter((m) => m.role === role).length;
      ensure(
        this.db.run('DELETE FROM memberships WHERE id=? AND subject=? AND role=?', [r.id, r.target, r.role]).changes,
        409
      );
      ensure(
        (r.role !== 'admin' || count('admin') >= 1) &&
          (r.role !== 'publisher' || count('publisher') >= 2) &&
          (r.role !== 'responder' || count('responder') >= 1),
        409
      );
      this.db.run("UPDATE team_requests SET state='cancelled' WHERE id=? AND (issuer=? OR approver=?) AND state='pending'", [
        r.id,
        r.target,
        r.target,
      ]);
      this.db.run('DELETE FROM removal_requests WHERE id=? AND (target=? OR issuer=?)', [r.id, r.target, r.target]);
      this.onRevocation?.(r.id, r.target);
      this.db.run('DELETE FROM entry_sessions WHERE subject=?', [r.target]);
      this.apps.accounts.event(actor, 'seat.revoked', code);
    });
  }
  open(id: string, customer: string, subject: string, category: string, priority: string, lang: string, body: string) {
    const granted = this.grants(id, customer);
    if (category === 'billing') ensure(granted.includes('billing'), 403);
    ensure(
      ['billing', 'service', 'access'].includes(category) &&
        ['normal', 'urgent'].includes(priority) &&
        ['en', 'tr'].includes(lang)
    );
    return this.db.transaction(() => {
      this.apps.accounts.supportBudget(customer, 'open');
      const ticket = ref();
      this.db.run("INSERT INTO cases VALUES(?,?,?,?,?,?,?,'open',NULL,0,?,1)", [
        ticket,
        id,
        customer,
        label(subject),
        category,
        priority,
        lang,
        this.now,
      ]);
      this.db.run('INSERT INTO conversations(ticket,at,author,body,internal) VALUES(?,?,?,?,0)', [
        ticket,
        this.now,
        'customer',
        message(body),
      ]);
      this.apps.accounts.event(customer, 'case.open', ticket);
      return ticket;
    });
  }
  ticket(ticket: string, actor: string, staff = false) {
    const item = this.db.get<Ticket>('SELECT * FROM cases WHERE ticket=?', [ticket]);
    ensure(item, 403);
    if (staff && item.category === 'billing') ensure(this.financialSupport?.(actor), 403);
    if (staff) ensure(item.agent === actor && item.access_until > this.now, 403);
    else {
      ensure(item.customer === actor, 403);
      const granted = this.grants(item.id, actor);
      if (item.category === 'billing') ensure(granted.includes('billing'), 403);
      item.version = this.db.get<{ n: number }>('SELECT COUNT(*) n FROM conversations WHERE ticket=? AND internal=0', [
        ticket,
      ])!.n;
    }
    const messages = this.db.all<Reply>(
      'SELECT at,author,body,internal FROM conversations WHERE ticket=? AND (internal=0 OR ?) ORDER BY seq',
      [ticket, Number(staff)]
    );
    return { item, messages };
  }
  claim(ticket: string, agent: string) {
    if (this.db.get("SELECT 1 FROM cases WHERE ticket=? AND category='billing'", [ticket]))
      ensure(this.financialSupport?.(agent), 403);
    ensure(
      this.db.run(
        `UPDATE cases SET agent=?,access_until=?,version=version+1 WHERE ticket=? AND state<>'closed' AND (agent=? OR access_until<=?)`,
        [agent, this.now + 30 * minute, ticket, agent, this.now]
      ).changes,
      409
    );
    this.apps.accounts.event(agent, 'case.claim', ticket);
  }
  reply(ticket: string, version: number, actor: string, staff: boolean, kind: string, body: string) {
    this.db.transaction(() => {
      const { item } = this.ticket(ticket, actor, staff);
      ensure(
        item.version === version &&
          (staff ? ['note', 'reply', 'escalate', 'resolve', 'close'] : ['reply', 'reopen']).includes(kind),
        409
      );
      ensure(
        ['closed', 'resolved'].includes(item.state)
          ? ['reopen', 'close', 'note'].includes(kind)
          : !['reopen', 'close'].includes(kind),
        409
      );
      ensure(item.state !== 'closed' || kind === 'reopen', 409);
      this.apps.accounts.supportBudget(actor, 'reply');
      const internal = kind === 'note' || kind === 'escalate';
      const state = replyState(kind, item.state, staff);
      this.db.run('INSERT INTO conversations(ticket,at,author,body,internal) VALUES(?,?,?,?,?)', [
        ticket,
        this.now,
        staff ? 'support' : 'customer',
        message(body),
        Number(internal),
      ]);
      this.db.run('UPDATE cases SET state=?,priority=?,changed=?,version=version+1 WHERE ticket=?', [
        state,
        kind === 'escalate' ? 'urgent' : item.priority,
        internal ? item.changed : this.now,
        ticket,
      ]);
      this.apps.accounts.event(actor, 'case.' + kind, ticket);
      if (staff && !internal) this.apps.accounts.notify(ticket + '-' + version, item.customer, 'support-reply');
    });
  }
}
