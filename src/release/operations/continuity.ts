import { Database } from '../../db/database.ts';
import { randomToken } from '../../lib/crypto.ts';
import { check, checkSchema, day, type Store } from '../core.ts';
import { staffFactors } from '../accounts/recovery.ts';
import { reminders } from './deadlines.ts';

export const ledgerSchema = [
  {
    version: 1,
    name: 'independent-customer-exit',
    sql: `
 CREATE TABLE anchor(id INTEGER PRIMARY KEY CHECK(id=1),nonce TEXT NOT NULL,revision INTEGER NOT NULL);
 CREATE TABLE consumed(lineage TEXT PRIMARY KEY,domain TEXT NOT NULL UNIQUE,started INTEGER NOT NULL);
 CREATE TABLE retirement(domain TEXT PRIMARY KEY REFERENCES consumed(domain),reference TEXT NOT NULL,at INTEGER NOT NULL,
  hosts TEXT NOT NULL,digest TEXT NOT NULL);
 CREATE TRIGGER preserve_claim BEFORE DELETE ON consumed BEGIN SELECT RAISE(ABORT,'Consumed'); END;
 CREATE TRIGGER preserve_exit BEFORE DELETE ON retirement BEGIN SELECT RAISE(ABORT,'Retired'); END;
`,
  },
  {
    version: 2,
    name: 'witness-private-placement',
    sql: `
 CREATE TABLE activation(lineage TEXT PRIMARY KEY REFERENCES consumed,product TEXT NOT NULL UNIQUE,receipt TEXT NOT NULL UNIQUE);
 CREATE TRIGGER fixed_claim BEFORE UPDATE ON consumed BEGIN SELECT RAISE(ABORT,'Consumed'); END;
 CREATE TRIGGER fixed_activation BEFORE UPDATE ON activation BEGIN SELECT RAISE(ABORT,'Activated'); END;
 CREATE TRIGGER preserve_activation BEFORE DELETE ON activation BEGIN SELECT RAISE(ABORT,'Activated'); END;
`,
  },
  {
    version: 3,
    name: 'confirmed-rollbacks-and-approval-epochs',
    sql: `
 CREATE TABLE staff_baseline(principal TEXT NOT NULL,credential TEXT NOT NULL,previous TEXT NOT NULL,stamp TEXT NOT NULL,PRIMARY KEY(principal,credential));
 CREATE TABLE aborted(revision INTEGER PRIMARY KEY,prior INTEGER NOT NULL CHECK(prior<revision),proof TEXT NOT NULL);
 CREATE TABLE approval(receipt TEXT PRIMARY KEY,authority TEXT NOT NULL);
 CREATE TABLE exit_actor(reference TEXT PRIMARY KEY,actor TEXT NOT NULL);
 CREATE TABLE private_floor(id INTEGER PRIMARY KEY CHECK(id=1),seq INTEGER NOT NULL,stamp TEXT NOT NULL);
`,
  },
];
type Claim = { domain: string; lineage: string; started: number };
type Placement = { product: string; receipt: string; authority?: string };
type Fence = { domain: string; reference: string; hosts: string; at: number; digest: string };
function anchor(store: Store) {
  return store.db.get<{ stamp: string; revision: number }>('SELECT * FROM continuity_anchor WHERE id=1');
}
export function exitScope(store: Store, domain: string) {
  const rows = store.db.all(
    `SELECT p.id,p.host,i.binding,p.version FROM pages p JOIN page_identity i ON i.page=p.id
   WHERE p.domain=? AND p.state='active' ORDER BY p.id`,
    [domain]
  );
  const term = store.db.get(
    `SELECT p.owner,p.until,t.version,t.retired,coalesce(s.version,0) team
   FROM platforms p JOIN platform_term t USING(domain) LEFT JOIN team_scope s USING(domain) WHERE p.domain=?`,
    [domain]
  );
  const privatePage = store.db.get("SELECT id FROM restricted_binding WHERE domain=? AND state='active'", [domain]);
  return store.hash('exit-scope', JSON.stringify([domain, term, rows, privatePage]));
}

// The live ledger is independent of platform restore. Its backup is reconciliation
// evidence only. A durable fence precedes any destructive effects.
export class Continuity {
  readonly db: Database;
  readonly stamp: string;
  private readonly pending = new Set<string>();
  private uncertain = false;
  get paused() {
    return this.uncertain || this.pending.size > 0;
  }
  retry() {
    const domain = this.pending.values().next().value;
    if (!domain) return 'idle';
    const fence = this.db.get<Fence>('SELECT * FROM retirement WHERE domain=?', [domain]);
    check(fence, 503);
    this.apply(fence);
    this.pending.delete(domain);
    return 'reconciled';
  }
  constructor(
    readonly store: Store,
    file: string,
    initialize = false
  ) {
    check(store.config.operations && !store.continuity, 503);
    const local = anchor(store);
    this.db = new Database(
      file,
      ledgerSchema,
      store.clock,
      (db) => {
        const applied = db.all<{ version: number }>('SELECT version FROM schema_migrations ORDER BY version');
        checkSchema(db, ledgerSchema.slice(0, applied.length));
      },
      (db) => {
        check(!local && initialize, 503);
        db.run('INSERT INTO anchor VALUES(1,?,0)', [randomToken()]);
      }
    );
    try {
      this.db.exec('PRAGMA synchronous=FULL; PRAGMA secure_delete=ON');
      const row = this.db.get<{ nonce: string; revision: number }>('SELECT * FROM anchor WHERE id=1');
      check(row, 503);
      this.stamp = store.hash('exit-ledger', row.nonce);
      check(local ? local.stamp === this.stamp : initialize && row.revision === 0, 503);
      if (!local) store.db.run('INSERT INTO continuity_anchor(id,stamp) VALUES(1,?)', [this.stamp]);
      this.recoverRollback();
      // An offline approval cannot write the live ledger. Consume the reviewed
      // digest once under the normal commit fence, before serving any request.
      const approval = store.db.get<{ entity: string }>(
        `SELECT entity FROM events WHERE action='restore-approved' AND actor='operator' ORDER BY seq DESC LIMIT 1`
      );
      if (approval && !store.db.get('SELECT 1 FROM commercial_restore WHERE digest=?', [approval.entity])) {
        check(/^[a-f0-9]{64}$/u.test(approval.entity), 503);
        store.db.beforeCommit = () => this.checkpoint();
        try {
          store.db.transaction(() =>
            store.db.run('INSERT INTO commercial_restore SELECT ?,coalesce(max(seq),0),? FROM finance_assignment', [
              approval.entity,
              store.now,
            ])
          );
        } finally {
          store.db.beforeCommit = undefined;
        }
      }
      this.reconcile();
      this.db.transaction(() => {
        for (const staff of store.config.staff) {
          const p = store.db.get<{ id: string; factor: string }>(
            "SELECT id,factor FROM principals WHERE email=? AND portal='admin'",
            [staff.email]
          );
          if (p) this.rememberStaff(p.id, staff.email, p.factor);
        }
      });
      store.continuity = this;
      store.db.beforeCommit = () => this.checkpoint();
    } catch (error) {
      this.db.close();
      throw error;
    }
  }
  // Record only the factors already bound to this principal. Configuration changes
  // cannot create a baseline for a previously unseen credential.
  rememberStaff(id: string, email: string, credential: string) {
    const person = this.store.person(email);
    const factors = staffFactors(this.store, { email });
    if (!person || !factors || this.store.credential(person) !== credential) return;
    const previous = JSON.stringify(factors);
    const stamp = this.store.hash('staff-baseline', JSON.stringify([id, credential, previous]));
    this.db.run('INSERT OR IGNORE INTO staff_baseline VALUES(?,?,?,?)', [id, credential, previous, stamp]);
  }
  staffBaseline(id: string, credential: string) {
    const row = this.db.get<{ previous: string; stamp: string }>(
      'SELECT previous,stamp FROM staff_baseline WHERE principal=? AND credential=?',
      [id, credential]
    );
    if (!row) return;
    const expected = this.store.hash('staff-baseline', JSON.stringify([id, credential, row.previous]));
    if (row.stamp === expected) return row.previous;
  }
  // Only a positively acknowledged SQLite rollback can close a skipped revision.
  // A crash with an unknown COMMIT outcome still requires a matching checkpoint.
  private recoverRollback() {
    const local = anchor(this.store)!;
    const { revision } = this.db.get<{ revision: number }>('SELECT revision FROM anchor WHERE id=1')!;
    check(revision >= local.revision, 503);
    if (revision === local.revision) return;
    const proof = this.rollbackProof(local.revision, revision);
    check(
      this.db.get('SELECT 1 FROM aborted WHERE revision=? AND prior=? AND proof=?', [revision, local.revision, proof]),
      503
    );
    this.store.db.transaction(() => {
      check(
        this.store.db.run('UPDATE continuity_anchor SET revision=? WHERE id=1 AND stamp=? AND revision=?', [
          revision,
          this.stamp,
          local.revision,
        ]).changes === 1,
        503
      );
      this.store.event('writer', 'rollback_reconciled', String(revision), 'operations');
    });
  }
  private rollbackProof(prior: number, revision: number) {
    return this.store.hash('confirmed-rollback', JSON.stringify([this.stamp, prior, revision]));
  }
  blocked(domain: string, lineage: string, product?: string) {
    return !!(
      this.db.get('SELECT 1 FROM consumed WHERE domain=? OR lineage=?', [domain, lineage]) ||
      (product && this.db.get('SELECT 1 FROM activation WHERE product=?', [this.store.hash('trial-product', product)]))
    );
  }
  // The signed placement binds the exact reservation, candidate, owner, lineage and reviewers.
  // Only that placement can finish an interrupted commit, using its original trial clock.
  resume(domain: string, lineage: string, product: string, receipt: string, authority?: string) {
    if (!this.blocked(domain, lineage, product)) return;
    const prior = this.db.get<{ started: number }>(
      `SELECT c.started FROM consumed c JOIN activation a USING(lineage)
       WHERE c.domain=? AND c.lineage=? AND a.product=? AND a.receipt=?
         AND NOT EXISTS(SELECT 1 FROM retirement WHERE domain=c.domain)`,
      [domain, lineage, this.store.hash('trial-product', product), receipt]
    );
    check(prior && prior.started <= this.store.now, 409);
    if (authority !== undefined)
      check(this.db.get('SELECT 1 FROM approval WHERE receipt=? AND authority=?', [receipt, authority]), 403);
    return prior.started;
  }
  consume(claim: Claim, placement?: Placement) {
    this.db.transaction(() => {
      this.db.run('INSERT OR IGNORE INTO consumed VALUES(?,?,?)', [claim.lineage, claim.domain, claim.started]);
      check(
        this.db.get('SELECT 1 FROM consumed WHERE lineage=? AND domain=? AND started=?', [
          claim.lineage,
          claim.domain,
          claim.started,
        ]),
        503
      );
      if (!placement) return;
      if (placement.authority) {
        this.db.run('INSERT OR IGNORE INTO approval VALUES(?,?)', [placement.receipt, placement.authority]);
        check(
          this.db.get('SELECT 1 FROM approval WHERE receipt=? AND authority=?', [
            placement.receipt,
            placement.authority,
          ]),
          503
        );
      }
      const values = [claim.lineage, this.store.hash('trial-product', placement.product), placement.receipt];
      this.db.run('INSERT OR IGNORE INTO activation VALUES(?,?,?)', values);
      check(this.db.get('SELECT 1 FROM activation WHERE lineage=? AND product=? AND receipt=?', values), 503);
    });
  }
  checkpoint() {
    check(!this.uncertain, 503);
    const local = anchor(this.store);
    check(local?.stamp === this.stamp, 503);
    const record = this.db.get<{ revision: number }>('SELECT revision FROM anchor WHERE id=1');
    check(record && record.revision <= local.revision, 503);
    if (record.revision === local.revision) return;
    // The independent revision must be durable before visibility. If COMMIT
    // then fails, do not allow another transaction to reuse that revision.
    check(
      this.db.run('UPDATE anchor SET revision=? WHERE id=1 AND revision=?', [local.revision, record.revision])
        .changes === 1,
      503
    );
    return (rolledBack: boolean) => {
      this.uncertain = true;
      if (rolledBack)
        this.db.run('INSERT INTO aborted VALUES(?,?,?)', [
          local.revision,
          record.revision,
          this.rollbackProof(record.revision, local.revision),
        ]);
    };
  }
  reconcile() {
    const { store } = this;
    for (const item of this.db.raw.prepare('SELECT * FROM retirement').iterate()) this.apply(item as unknown as Fence);
    this.checkpoint();
    store.db.transaction(() =>
      this.db.transaction(() => {
        for (const claim of store.db.raw.prepare('SELECT * FROM trial_history').iterate()) {
          const domain = String(claim.domain);
          const placement = store.db.get<Placement>(
            `SELECT t.product,w.receipt FROM admission_workspace w JOIN admission_task t
         ON t.application=w.application AND t.state='ready' WHERE w.domain=?`,
            [domain]
          );
          this.consume(claim as unknown as Claim, placement);
          const receipt = store.db.get<{ digest: string }>('SELECT digest FROM exit_receipt WHERE domain=?', [domain]);
          if (receipt)
            check(this.db.get('SELECT 1 FROM retirement WHERE domain=? AND digest=?', [domain, receipt.digest]), 503);
          if (!receipt && store.db.get('SELECT 1 FROM platform_term WHERE domain=?', [domain]))
            reminders(store, domain);
        }
      })
    );
  }
  retire(domain: string, reference: string, actor: string) {
    const { store } = this;
    const claim = store.db.get<Claim>('SELECT * FROM trial_history WHERE domain=?', [domain]);
    check(claim, 409);
    this.consume(claim);
    const hosts = JSON.stringify(
      store.db
        .all<{ host: string }>("SELECT host FROM pages WHERE domain=? AND state='active' ORDER BY host", [domain])
        .map((x) => x.host)
    );
    const at = store.now;
    const digest = store.hash('retirement', JSON.stringify([domain, reference, hosts, at]));
    this.db.transaction(() => {
      this.db.run('INSERT OR IGNORE INTO retirement VALUES(?,?,?,?,?)', [domain, reference, at, hosts, digest]);
      check(this.db.get('SELECT 1 FROM retirement WHERE domain=? AND reference=?', [domain, reference]), 409);
      this.db.run('INSERT OR IGNORE INTO exit_actor VALUES(?,?)', [reference, actor]);
    });
    const record = this.db.get<Fence>('SELECT * FROM retirement WHERE domain=?', [domain])!;
    check(record.reference === reference, 409);
    this.pending.add(domain);
    this.apply(record);
    this.pending.delete(domain);
  }
  private apply(f: Fence) {
    const { domain, at, reference, hosts, digest } = f;
    const { store } = this,
      { db } = store;
    check(digest === store.hash('retirement', JSON.stringify([domain, reference, hosts, at])), 503);
    for (const host of JSON.parse(hosts) as string[]) {
      check(store.invalidateProjection, 503);
      store.invalidateProjection(host);
    }
    if (!db.get('SELECT 1 FROM platforms WHERE domain=?', [domain])) return;
    const existing = db.get<{ digest: string }>('SELECT digest FROM exit_receipt WHERE domain=?', [domain]);
    if (existing) {
      check(existing.digest === digest, 503);
      return;
    }
    db.transaction(() => {
      check(db.run('UPDATE platform_term SET retired=? WHERE domain=? AND retired IS NULL', [at, domain]).changes, 409);
      withdraw(store, domain, at);
      db.run('INSERT INTO exit_receipt VALUES(?,?,?,?,?)', [domain, reference, at, at + 30 * day, digest]);
      const reviewer = this.db.get<{ actor: string }>('SELECT actor FROM exit_actor WHERE reference=?', [reference]);
      if (reviewer) store.event(reviewer.actor, 'approve_retirement', reference, 'operations');
      store.event('writer', 'exit_reconciled', reference, 'operations');
    });
  }
}

function withdraw(store: Store, domain: string, at: number) {
  const { db } = store;
  const pages = 'SELECT id FROM pages WHERE domain=?';
  db.run(
    `DELETE FROM sessions WHERE principal IN (SELECT principal FROM team_grant WHERE domain=?
   UNION SELECT principal FROM members WHERE page IN (${pages}) UNION SELECT owner FROM platforms WHERE domain=?)
   AND principal NOT IN (
     SELECT p.owner FROM platforms p JOIN platform_term t USING(domain) WHERE p.domain<>? AND t.retired IS NULL
     UNION SELECT principal FROM team_grant JOIN platform_term t USING(domain) WHERE domain<>? AND t.retired IS NULL
     UNION SELECT m.principal FROM members m JOIN pages p ON p.id=m.page JOIN platform_term t USING(domain)
       WHERE p.domain<>? AND t.retired IS NULL)`,
    [domain, domain, domain, domain, domain, domain]
  );
  db.run("UPDATE team_request SET state='cancelled' WHERE domain=? AND state IN ('review','pending')", [domain]);
  db.run('DELETE FROM team_grant WHERE domain=?', [domain]);
  db.run(`DELETE FROM members WHERE page IN (${pages})`, [domain]);
  db.run(
    "UPDATE delivery_intent SET state='withheld',canceled=?,reason='binding' WHERE domain=? AND state IN ('held','pending','leased')",
    [at, domain]
  );
  db.run(`UPDATE fanout SET finished=? WHERE finished IS NULL AND page IN (${pages})`, [at, domain]);
  db.run(`DELETE FROM challenge WHERE page IN (${pages})`, [domain]);
  for (const table of ['destination', 'report_consent'])
    db.run(
      `DELETE FROM ${table} WHERE generation IN
   (SELECT generation FROM enrollment WHERE page IN (${pages}))`,
      [domain]
    );
  db.run(`UPDATE enrollment SET withdrawn=coalesce(withdrawn,?),lookup=NULL,manage=NULL WHERE page IN (${pages})`, [
    at,
    domain,
  ]);
  db.run(`UPDATE source_draft SET state='held' WHERE state IN ('approved','passed','queued') AND page IN (${pages})`, [
    domain,
  ]);
  db.run(`DELETE FROM monitor_request WHERE page IN (${pages})`, [domain]);
  db.run(`UPDATE source_registration SET suspended=1 WHERE page IN (${pages})`, [domain]);
  db.run(`UPDATE staff_signal SET held=1 WHERE delivered IS NULL AND page IN (${pages})`, [domain]);
  db.run(`UPDATE m1_cursor SET due=NULL WHERE page IN (${pages})`, [domain]);
  db.run(`DELETE FROM observation_queue WHERE page IN (${pages})`, [domain]);
  db.run(`DELETE FROM projection_switch WHERE page IN (${pages})`, [domain]);
  db.run('DELETE FROM term_reminder WHERE domain=?', [domain]);
  db.run("UPDATE pages SET verified=0,checked=0,proof=?,retry=0,updated=? WHERE domain=? AND state='active'", [
    randomToken(),
    at,
    domain,
  ]);
  check(!db.get('SELECT 1 FROM pages WHERE domain=? AND verified<>0', [domain]), 503);
}
