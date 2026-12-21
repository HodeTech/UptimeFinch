import { DAY_MS } from '../domain/time.ts';
import { PLAN_CATALOG, PLANS, type Plan } from '../services/commercial.ts';
import { sha256Hex } from '../lib/crypto.ts';
import { ensure, minute, ref, label } from './identity.ts';
import type { Applications, Term } from './applications.ts';

export interface Correction {
  request: string;
  id: string;
  version: number;
  before_ms: number;
  after_ms: number;
  actor: string;
  reason: string;
  expires: number;
  applied: number | null;
}
interface Order {
  invoice: string;
  id: string;
  catalog: string;
  plan: Plan;
  amount: number;
  currency: string;
  issued: number;
  expires: number;
  accepted: number | null;
  status: 'quoted' | 'pending' | 'paid' | 'failed' | 'cancelled';
  period_start: number;
  period_end: number;
  version: number;
  refunded: number;
  settlement: string | null;
}
export interface ProviderEvent {
  event: string;
  invoice: string;
  merchant: 'fixture';
  mode: 'test';
  customer: string;
  version: number;
  currency: 'USD';
  amount: number;
  kind: 'settled' | 'failed' | 'refunded' | 'disputed' | 'cancelled';
  transaction: string;
}
export interface CheckoutAdapter {
  checkout(intent: Readonly<Order>): Promise<string>;
  customerSession(customer: string): Promise<string>;
  fetch(invoice: string): Promise<ProviderEvent>;
  cancel(invoice: string, version: number): Promise<ProviderEvent>;
  authenticate(body: Uint8Array, signature: string): ProviderEvent;
  settlements(after: number): Promise<ProviderEvent[]>;
}
export type State = 'trial' | 'expired' | 'active' | 'grace' | 'ending' | 'closed' | 'sponsored';
interface Agreement {
  id: string;
  state: State;
  until: number;
  grace: number | null;
  plan: Plan;
  source: string;
}
export const remaining = (t: Term, now: number) => Math.max(0, t.deadline - now);
export const price = (plan: Plan) => PLANS[plan].monthlyCents;

function matchesOrder(e: ProviderEvent, o: Order) {
  return (
    !!o.accepted &&
    o.id === e.customer &&
    e.mode === 'test' &&
    e.merchant === 'fixture' &&
    e.currency === o.currency &&
    Number.isSafeInteger(e.version) &&
    Number.isSafeInteger(e.amount) &&
    e.amount > 0 &&
    ['settled', 'failed', 'disputed', 'refunded', 'cancelled'].includes(e.kind) &&
    (e.kind === 'refunded' || e.amount === o.amount)
  );
}

export class Billing {
  readonly db;
  constructor(
    readonly apps: Applications,
    private readonly fits: (id: string, plan: Plan) => boolean
  ) {
    this.db = apps.db;
    apps.retired = (id) => !!this.db.get("SELECT 1 FROM contracts WHERE id=? AND state='closed'", [id]);
    apps.existingAgreement = (party) =>
      !!this.db.get(
        `SELECT 1 FROM terms t LEFT JOIN contracts c ON c.id=t.id
        WHERE t.party=? AND (c.id IS NOT NULL OR EXISTS(SELECT 1 FROM orders o WHERE o.id=t.id
          AND o.status IN ('pending','failed')))`,
        [party]
      );
    apps.extension = (party, plan) => {
      const rows = this.db.all<Agreement>(
        "SELECT c.* FROM contracts c JOIN terms t USING(id) WHERE t.party=? AND c.state<>'closed' ORDER BY c.id",
        [party]
      );
      const first = rows[0];
      if (!first || rows.some((r) => r.plan !== plan || r.until <= this.now ||
        !['active', 'sponsored'].includes(r.state) || r.source !== first.source || r.until !== first.until)) return;
      if (this.db.get(`SELECT 1 FROM orders o JOIN terms t USING(id) WHERE t.party=?
          AND (o.status IN ('pending','failed') OR (o.status='quoted' AND o.expires>?))`, [party, this.now])) return;
      return { id: first.id, source: first.source, until: first.until };
    };
    apps.inherit = (id, from) => {
      ensure(this.db.run(`INSERT INTO contracts SELECT ?,state,until,grace,plan,source
        FROM contracts WHERE id=? AND state IN ('active','sponsored') AND until>?`, [id, from, this.now]).changes, 409);
      this.db.run(`INSERT INTO invoice_accounts SELECT ?,source FROM contracts WHERE id=? AND state='active'`, [id, from]);
    };
    apps.accounts.noticeCurrent = (id, kind) => {
      if (kind === 'billing-update') {
        const [, key, subject] = id.split(':');
        return !!(
          key &&
          subject &&
          !apps.retired?.(key) &&
          this.db.get("SELECT 1 FROM memberships WHERE id=? AND subject=? AND role='billing'", [key, subject])
        );
      }
      if (!/^trial-[137]$/u.test(kind)) return true;
      const reference = id.split('-reminder-')[0]!;
      if (this.state(reference).state !== 'trial') return false;
      const current = [1, 3, 7].find((days) => remaining(this.apps.term(reference), this.now) <= days * DAY_MS);
      return kind === 'trial-' + current;
    };
    this.db.exec(`CREATE TABLE IF NOT EXISTS term_changes(request TEXT PRIMARY KEY,id TEXT,version INTEGER,before_ms INTEGER,
      after_ms INTEGER,actor TEXT,reason TEXT,expires INTEGER,applied INTEGER,approver TEXT);
      CREATE TABLE IF NOT EXISTS contracts(id TEXT PRIMARY KEY,state TEXT,until INTEGER,grace INTEGER,plan TEXT,source TEXT);
      CREATE TABLE IF NOT EXISTS orders(invoice TEXT PRIMARY KEY,id TEXT,catalog TEXT,plan TEXT,amount INTEGER,currency TEXT,
        issued INTEGER,expires INTEGER,accepted INTEGER,status TEXT,period_start INTEGER,period_end INTEGER,version INTEGER,
        refunded INTEGER,settlement TEXT UNIQUE);
      CREATE INDEX IF NOT EXISTS customer_orders ON orders(id,issued);
      CREATE UNIQUE INDEX IF NOT EXISTS open_checkout ON orders(id) WHERE status IN ('pending','failed');
      CREATE TABLE IF NOT EXISTS provider_events(event TEXT PRIMARY KEY,invoice TEXT,digest TEXT,at INTEGER,result TEXT);
      CREATE TABLE IF NOT EXISTS journal(seq INTEGER PRIMARY KEY,invoice TEXT,id TEXT,at INTEGER,kind TEXT,
        transaction_id TEXT UNIQUE,amount INTEGER,currency TEXT,version INTEGER);
      CREATE INDEX IF NOT EXISTS journal_invoice ON journal(invoice,seq);
      CREATE INDEX IF NOT EXISTS journal_customer ON journal(id,seq);
      CREATE TABLE IF NOT EXISTS checkout_scope(invoice TEXT PRIMARY KEY,accounts TEXT,actor TEXT);
      CREATE TABLE IF NOT EXISTS invoice_accounts(id TEXT,invoice TEXT,PRIMARY KEY(id,invoice));
      CREATE INDEX IF NOT EXISTS invoice_members ON invoice_accounts(invoice,id);
      CREATE TRIGGER IF NOT EXISTS invoice_origin AFTER INSERT ON orders BEGIN
        INSERT INTO invoice_accounts VALUES(NEW.id,NEW.invoice);
      END;
      INSERT OR IGNORE INTO invoice_accounts SELECT id,invoice FROM orders;
      INSERT OR IGNORE INTO invoice_accounts SELECT account.value,s.invoice
        FROM checkout_scope s,json_each(s.accounts) account;
      CREATE TABLE IF NOT EXISTS sponsorships(id TEXT PRIMARY KEY,reference TEXT UNIQUE,owner TEXT,reviewer TEXT,starts INTEGER,until INTEGER);
      CREATE TABLE IF NOT EXISTS discrepancies(digest TEXT PRIMARY KEY,at INTEGER,reason TEXT);
      CREATE INDEX IF NOT EXISTS discrepancy_time ON discrepancies(at DESC,digest);
      CREATE INDEX IF NOT EXISTS provider_digest ON provider_events(digest,result);`);
  }
  get now() {
    return this.apps.now;
  }
  state(id: string): Agreement {
    const t = this.apps.term(id);
    const paid = this.db.get<Agreement>('SELECT * FROM contracts WHERE id=?', [id]);
    if (paid?.state === 'active' && this.now >= paid.until && paid.grace !== null) {
      return { ...paid, state: this.now < paid.grace ? 'grace' : 'expired' };
    }
    if (!paid)
      return {
        id,
        state: t.start <= this.now && this.now < t.deadline ? 'trial' : 'expired',
        until: t.deadline,
        plan: this.apps.get(id).plan,
        source: 'trial',
        grace: null,
      };
    if (paid.state === 'active' && this.now < paid.until) return { ...paid, grace: null };
    if (paid.state !== 'closed' && this.now >= (paid.grace ?? paid.until)) return { ...paid, state: 'expired' };
    return paid;
  }
  active(id: string) {
    return ['trial', 'active', 'sponsored', 'ending', 'grace'].includes(this.state(id).state);
  }
  propose(id: string, version: number, after: number, actor: string, reason: string) {
    return this.db.transaction(() => {
      const t = this.apps.term(id);
      ensure(
        this.state(id).state === 'trial' &&
          t.version === version &&
          Number.isSafeInteger(after) &&
          after !== t.deadline &&
          this.now < after &&
          after <= t.hard_end,
        409
      );
      const request = ref();
      this.db.run('INSERT INTO term_changes VALUES(?,?,?,?,?,?,?,?,NULL,NULL)', [
        request,
        id,
        version,
        t.deadline,
        after,
        actor,
        label(reason, 400),
        this.now + 15 * minute,
      ]);
      this.apps.accounts.event(actor, 'term.proposed', request);
      return request;
    });
  }
  confirm(request: string, actor: string, eligible: (id: string) => boolean) {
    this.db.transaction(() => {
      const c = this.db.get<Correction>('SELECT * FROM term_changes WHERE request=?', [request]);
      ensure(
        c &&
          !c.applied &&
          c.actor !== actor &&
          eligible(c.actor) &&
          eligible(actor) &&
          c.expires > this.now &&
          this.state(c.id).state === 'trial' &&
          c.after_ms > this.now,
        403
      );
      ensure(
        this.db.run(
          `UPDATE terms SET deadline=?,version=version+1 WHERE id=? AND version=? AND deadline=?
        AND hard_end>=? AND deadline>?`,
          [c.after_ms, c.id, c.version, c.before_ms, c.after_ms, this.now]
        ).changes,
        409
      );
      this.db.run('UPDATE term_changes SET applied=?,approver=? WHERE request=?', [this.now, actor, request]);
      this.apps.accounts.event(actor, 'term.approved', request);
      this.apps.accounts.notify(request, this.apps.get(c.id).owner, 'trial-corrected');
    });
  }
  reminders() {
    const rows = this.db.all<Term>(
      `SELECT t.* FROM terms t WHERE t.deadline>? AND t.deadline<=?
      AND NOT EXISTS(SELECT 1 FROM contracts c WHERE c.id=t.id)`,
      [this.now, this.now + 7 * DAY_MS]
    );
    for (const term of rows) {
      const days = [1, 3, 7].find((d) => remaining(term, this.now) <= d * DAY_MS);
      if (days) this.apps.accounts.notify(term.id + '-reminder-' + days, this.apps.get(term.id).owner, 'trial-' + days);
    }
  }
  usagePeriod(id: string) {
    const term = this.state(id);
    // Expired accounts retain a bounded verification allowance for existing subscribers.
    if (term.state === 'expired') return new Date(this.now).toISOString().slice(0, 7);
    if (term.source === 'trial') return 'trial';
    const grant = this.db.get<{ starts: number }>('SELECT starts FROM sponsorships WHERE reference=?', [term.source]);
    const length = 30 * DAY_MS;
    const start = grant
      ? grant.starts + Math.floor((this.now - grant.starts) / length) * length
      : term.until - Math.max(1, Math.ceil((term.until - this.now) / length)) * length;
    return 'period-' + start;
  }
  scope(id: string) {
    const party = this.apps.term(id).party;
    return this.db
      .all<{ id: string }>(
        `SELECT r.id FROM reservations r JOIN terms t ON r.id=t.id LEFT JOIN contracts c ON c.id=r.id
      WHERE r.party=? AND COALESCE(c.state,'')<>'closed' ORDER BY r.id`,
        [party]
      )
      .map((s) => s.id);
  }
  private scoped(id: string, actor: string) {
    const ids = this.scope(id);
    ensure(ids.includes(id) && ids.every((key) => this.apps.get(key).state === 'ready'), 409);
    if (ids.length > 1)
      ensure(
        ids.every((key) =>
          this.db.get("SELECT 1 FROM memberships WHERE id=? AND subject=? AND role='billing'", [key, actor])
        ),
        403
      );
    return ids;
  }
  events(invoice: string) {
    return this.db.all<{ kind: string; amount: number; at: number }>(
      'SELECT kind,amount,at FROM journal WHERE invoice=? ORDER BY seq DESC LIMIT 25',
      [invoice]
    );
  }
  history(id: string, offset = 0) {
    return this.db.all<Order>(`SELECT o.* FROM invoice_accounts a JOIN orders o USING(invoice)
      WHERE a.id=? ORDER BY o.issued DESC,o.rowid DESC LIMIT 26 OFFSET ?`, [
      id,
      offset,
    ]);
  }
  previewOrder(id: string) {
    return this.unsettled(id) ?? this.history(id)[0];
  }
  unsettled(id: string) {
    return this.db.get<Order>(`SELECT o.* FROM invoice_accounts a JOIN orders o USING(invoice)
      WHERE a.id=? AND o.status IN ('pending','failed')`, [id]);
  }
  cancellable(id: string) {
    const agreement = this.state(id);
    if (agreement.state !== 'active' || this.scope(id).some((key) => this.unsettled(key))) return;
    return this.db.get<Order>(`SELECT o.* FROM invoice_accounts a JOIN orders o USING(invoice)
      WHERE a.id=? AND o.invoice=? AND o.status='paid'`, [id, agreement.source]);
  }
  cancelRenewal(id: string, invoice: string, version: number, actor: string) {
    this.db.transaction(() => {
      this.scoped(id, actor);
      const order = this.cancellable(id);
      ensure(order?.invoice === invoice && order.version === version, 409);
      ensure(this.simulate(id, invoice, 'cancelled', version + 1) === 'applied', 409);
      this.apps.accounts.event(actor, 'renewal.cancel', invoice);
    });
  }
  order(id: string, invoice: string) {
    const row = this.db.get<Order>(`SELECT o.* FROM invoice_accounts a JOIN orders o USING(invoice)
      WHERE a.id=? AND o.invoice=?`, [id, invoice]);
    ensure(row, 403);
    return row;
  }
  sponsor(id: string, reference: string, owner: string, reviewer: string, until: number) {
    this.db.transaction(() => {
      const current = this.state(id);
      ensure(
        this.scope(id).length===1 &&
          current.source === 'trial' &&
          current.plan === 'scale' &&
          Number.isSafeInteger(until) &&
          until > this.now &&
          owner !== reviewer &&
          [reference, owner, reviewer].every((v) => /^fixture-[a-z0-9-]{1,60}$/u.test(v)) &&
          !this.db.get('SELECT 1 FROM invoice_accounts a JOIN orders o USING(invoice) WHERE a.id=? AND o.accepted IS NOT NULL', [id]),
        409
      );
      this.db.run('INSERT INTO sponsorships VALUES(?,?,?,?,?,?)', [id, reference, owner, reviewer, this.now, until]);
      this.db.run("INSERT INTO contracts VALUES(?,'sponsored',?,NULL,'scale',?)", [id, until, reference]);
      this.db.run("UPDATE orders SET status='cancelled' WHERE invoice IN (SELECT invoice FROM invoice_accounts WHERE id=?) AND status='quoted'", [id]);
      this.apps.accounts.event(reviewer, 'fixture.sponsored', reference);
    });
  }
  private allowedOffer(id: string, plan: Plan) {
    const current = this.state(id);
    return (
      !['sponsored', 'ending', 'closed'].includes(current.state) &&
      this.fits(id, plan) &&
      (plan === current.plan || (['expired', 'trial'].includes(current.state) && this.scope(id).length === 1))
    );
  }
  quote(id: string, actor: string, requested?: Plan) {
    return this.db.transaction(() => {
      const agreement = this.state(id);
      const ids = this.scoped(id, actor);
      const plan = requested ?? agreement.plan;
      for (const key of ids) {
        if (key === id) continue;
        const other = this.state(key);
        ensure(
          !this.unsettled(key) &&
            !this.db.get("SELECT 1 FROM orders WHERE id=? AND status='quoted' AND expires>?", [key, this.now]) &&
            other.plan === agreement.plan &&
            other.state !== 'sponsored' &&
            other.source === agreement.source,
          409
        );
      }
      ensure(this.allowedOffer(id, plan), 409);
      const current = this.db.get<Order>(
        "SELECT * FROM orders WHERE id=? AND (status IN ('pending','failed') OR (status='quoted' AND expires>?)) ORDER BY rowid DESC LIMIT 1",
        [id, this.now]
      );
      if (current) {
        ensure(current.plan === plan, 409);
        return current;
      }
      const invoice = ref();
      const from = agreement.state === 'active' ? agreement.until : this.now;
      this.db.run(`INSERT INTO orders VALUES(?,?,?,?,?,'USD',?,?,NULL,'quoted',?,?,0,0,NULL)`, [
        invoice,
        id,
        PLAN_CATALOG,
        plan,
        price(plan),
        this.now,
        this.now + 15 * minute,
        from,
        from + 30 * DAY_MS,
      ]);
      this.db.run('INSERT INTO checkout_scope VALUES(?,?,?)', [invoice, JSON.stringify(ids), actor]);
      for (const key of ids) {
        if (key !== id) this.db.run('INSERT INTO invoice_accounts VALUES(?,?)', [key, invoice]);
      }
      this.apps.accounts.event(actor, 'quote.created', invoice);
      return this.order(id, invoice);
    });
  }
  accept(id: string, invoice: string, actor: string) {
    this.db.transaction(() => {
      const o = this.order(id, invoice);
      if (o.accepted) return;
      const ids = this.scoped(id, actor);
      ensure(
        this.db.get('SELECT 1 FROM checkout_scope WHERE invoice=? AND accounts=? AND actor=?', [
          invoice,
          JSON.stringify(ids),
          actor,
        ]),
        409
      );
      ensure(
        this.allowedOffer(id, o.plan) &&
          o.catalog === PLAN_CATALOG &&
          o.status === 'quoted' &&
          o.expires > this.now &&
          o.amount === price(o.plan),
        409
      );
      this.db.run("UPDATE orders SET accepted=?,status='pending' WHERE invoice=?", [this.now, invoice]);
      this.apps.accounts.event(actor, 'checkout.accepted', invoice);
    });
  }
  private settleOrder(e: ProviderEvent, o: Order, current: Agreement): Order | string {
    const scope = this.db.get<{ actor: string; accounts: string }>('SELECT * FROM checkout_scope WHERE invoice=?', [
      o.invoice,
    ]);
    const ids = this.scope(o.id);
    if (
      scope?.accounts !== JSON.stringify(ids) ||
      (ids.length > 1 &&
        ids.some(
          (key) =>
            !this.db.get("SELECT 1 FROM memberships WHERE id=? AND subject=? AND role='billing'", [key, scope.actor]) ||
            this.state(key).source !== current.source
        ))
    )
      return 'scope-changed';
    if (
      o.settlement ||
      !this.allowedOffer(o.id, o.plan) ||
      o.period_start > Math.max(this.now, current.until) ||
      o.period_end <= this.now
    )
      return 'settlement';
    for (const key of ids)
      this.db.run("INSERT OR REPLACE INTO contracts VALUES(?,'active',?,NULL,?,?)", [
        key,
        o.period_end,
        o.plan,
        o.invoice,
      ]);
    return { ...o, status: 'paid', settlement: e.transaction };
  }
  private cancelOrder(o: Order, current: Agreement): Order | string {
    if (o.settlement) {
      const ids = this.scope(o.id);
      if (ids.some((key) => this.unsettled(key))) return 'pending-successor';
      if (current.source !== o.invoice) return 'superseded-term';
      for (const key of ids)
        this.db.run("UPDATE orders SET status='cancelled' WHERE id=? AND status='quoted'", [key]);
      this.db.run("UPDATE contracts SET state='ending',grace=NULL WHERE source=? AND state<>'closed'", [o.invoice]);
    } else {
      this.db.run(`UPDATE contracts SET grace=NULL WHERE state='active' AND until=?
        AND id IN (SELECT id FROM invoice_accounts WHERE invoice=?)`, [o.period_start,o.invoice]);
    }
    return { ...o, status: 'cancelled' };
  }
  private adjustSettlement(e: ProviderEvent, o: Order): Order | string {
    if (!o.settlement) return 'missing-settlement';
    const refunded = e.kind === 'refunded' ? o.refunded + e.amount : o.refunded;
    if (refunded > o.amount) return 'excess-refund';
    return { ...o, refunded };
  }
  private applyEvent(e: ProviderEvent, o: Order): Order | string {
    const adjustment = e.kind === 'disputed' || e.kind === 'refunded';
    if (o.version + 1 !== e.version || (o.status === 'cancelled' && !adjustment))
      return 'reconcile-order';
    const survivor = o.settlement && e.kind === 'cancelled'
      ? this.db.get<{ id: string }>("SELECT id FROM contracts WHERE source=? AND state='active'", [o.invoice])
      : undefined;
    const current = this.state(survivor?.id ?? o.id);
    if (
      current.state === 'sponsored' ||
      (['closed', 'ending'].includes(current.state) &&
        !adjustment &&
        !(e.kind === 'cancelled' && !o.settlement))
    )
      return 'term-closed';
    switch (e.kind) {
      case 'settled':
        return this.settleOrder(e, o, current);
      case 'failed':
        if (o.settlement) return 'late-failure';
        if (current.source !== 'trial' && current.until === o.period_start) {
          this.db.run("UPDATE contracts SET grace=until+? WHERE source=? AND state='active'", [3 * DAY_MS, current.source]);
        }
        return { ...o, status: 'failed' };
      case 'cancelled':
        return this.cancelOrder(o, current);
      case 'disputed':
      case 'refunded':
        return this.adjustSettlement(e, o);
    }
  }
  private recordOrder(e: ProviderEvent, o: Order) {
    this.db.run('INSERT INTO journal(invoice,id,at,kind,transaction_id,amount,currency,version) VALUES(?,?,?,?,?,?,?,?)', [
      o.invoice,
      o.id,
      this.now,
      e.kind,
      e.transaction,
      e.amount,
      o.currency,
      e.version,
    ]);
    this.db.run('UPDATE orders SET version=?,status=?,settlement=?,refunded=? WHERE invoice=?', [
      e.version,
      o.status,
      o.settlement,
      o.refunded,
      o.invoice,
    ]);
    this.apps.accounts.event('fixture-provider', 'billing.' + e.kind, o.invoice);
    for (const row of this.db.all<{ id: string; subject: string }>(
      `SELECT m.id,m.subject FROM invoice_accounts a JOIN memberships m USING(id)
        WHERE a.invoice=? AND m.role='billing'`, [o.invoice]
    )) {
      this.apps.accounts.notify(
        'invoice-' + o.invoice + '-' + e.version + ':' + row.id + ':' + row.subject,
        row.subject,
        'billing-update'
      );
    }
  }
  // Adapter boundary for verified normalized facts only. No callback or browser consumes provider data in this build.
  reconcile(e: ProviderEvent) {
    const digest = sha256Hex(
      JSON.stringify([
        e.event,
        e.invoice,
        e.merchant,
        e.mode,
        e.customer,
        e.version,
        e.currency,
        e.amount,
        e.kind,
        e.transaction,
      ])
    );
    return this.db.transaction(() => {
      const hold = (reason: string) => {
        this.db.run('INSERT OR IGNORE INTO discrepancies VALUES(?,?,?)', [digest, this.now, reason]);
        return 'held';
      };
      if (![e.event, e.transaction].every((v) => typeof v === 'string' && /^[A-Za-z0-9_-]{1,160}$/u.test(v)))
        return hold('invalid-reference');
      const prior = this.db.get<{ digest: string; result: string }>(
        'SELECT digest,result FROM provider_events WHERE event=?',
        [e.event]
      );
      if (prior && prior.digest !== digest) return hold('event-conflict');
      if (prior && prior.result !== 'held') return prior.result;
      if (!prior)
        this.db.run('INSERT INTO provider_events VALUES(?,?,?,?,?)', [e.event, e.invoice, digest, this.now, 'held']);
      const record = (result: string) => {
        this.db.run('UPDATE provider_events SET result=? WHERE event=?', [result, e.event]);
        return result;
      };
      const o = this.db.get<Order>('SELECT * FROM orders WHERE invoice=?', [e.invoice]);
      if (!o || !matchesOrder(e, o)) return hold('identity-or-amount');
      const effect = this.db.get<{ invoice: string; kind: string; amount: number }>(
        'SELECT * FROM journal WHERE transaction_id=?',
        [e.transaction]
      );
      if (effect)
        return effect.invoice === o.invoice && effect.kind === e.kind && effect.amount === e.amount
          ? record('duplicate')
          : hold('effect-conflict');
      const updated = this.applyEvent(e, o);
      if (typeof updated === 'string') return hold(updated);
      record('applied');
      this.recordOrder(e, updated);
      return 'applied';
    });
  }
  simulate(id: string, invoice: string, kind: 'settled' | 'failed' | 'cancelled', version: number) {
    const o = this.order(id, invoice);
    return this.reconcile({
      customer: o.id,
      invoice,
      merchant: 'fixture',
      mode: 'test',
      version,
      kind,
      currency: 'USD',
      amount: o.amount,
      transaction: invoice + '-' + version + '-' + kind,
      event: invoice + '-' + version + '-' + kind,
    });
  }
}
