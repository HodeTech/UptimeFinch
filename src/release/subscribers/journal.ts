import { lstatSync } from 'node:fs';
import { Database } from '../../db/database.ts';
import { randomToken, sha256Hex } from '../../lib/crypto.ts';
import { checkSchema, check, day, type Store } from '../core.ts';
import { reconcileArchive } from '../reader-data/archive-restrictions.ts';

const schema = {
  version: 1,
  name: 'withdrawal-journal',
  sql: `
CREATE TABLE marker(id TEXT PRIMARY KEY);
CREATE TABLE landing(session TEXT PRIMARY KEY,digest TEXT NOT NULL,action TEXT NOT NULL,expires INTEGER NOT NULL);
CREATE INDEX landing_expiry ON landing(expires);
CREATE TABLE capability(digest TEXT PRIMARY KEY,generation TEXT NOT NULL,action TEXT NOT NULL);
CREATE INDEX generation_proofs ON capability(generation);
CREATE TABLE revocation(seq INTEGER PRIMARY KEY,receipt TEXT UNIQUE NOT NULL,generation TEXT NOT NULL,action TEXT NOT NULL,at INTEGER NOT NULL,UNIQUE(generation,action));
CREATE TABLE suppression(target TEXT PRIMARY KEY,reason TEXT NOT NULL,at INTEGER NOT NULL);
CREATE TABLE bounce(target TEXT,receipt TEXT,at INTEGER,PRIMARY KEY(target,receipt));
CREATE TABLE progress(token TEXT UNIQUE NOT NULL);
CREATE TRIGGER witness_removal AFTER INSERT ON revocation BEGIN INSERT INTO progress VALUES(lower(hex(randomblob(32)))); END;
CREATE TRIGGER witness_suppression AFTER INSERT ON suppression BEGIN INSERT INTO progress VALUES(lower(hex(randomblob(32)))); END;
CREATE TRIGGER witness_bounce AFTER INSERT ON bounce BEGIN INSERT INTO progress VALUES(lower(hex(randomblob(32)))); END;
CREATE TRIGGER witness_access AFTER INSERT ON capability BEGIN INSERT INTO progress VALUES(lower(hex(randomblob(32)))); END;
CREATE TABLE last_handoff(id INTEGER PRIMARY KEY CHECK(id=1),token TEXT NOT NULL);
CREATE TABLE pace(token TEXT PRIMARY KEY,at INTEGER);
CREATE INDEX pace_window ON pace(at);
`,
};
const hardening = {
  version: 2,
  name: 'journal-continuity',
  sql: `
CREATE INDEX landing_digest ON landing(digest,action,expires);
CREATE TABLE registration(generation TEXT PRIMARY KEY,domain TEXT,page TEXT,retired INTEGER);
CREATE INDEX retirement ON registration(retired);
INSERT INTO registration(generation) SELECT DISTINCT generation FROM capability;
CREATE INDEX unmapped_registration ON registration(generation) WHERE page IS NULL AND retired IS NULL;
CREATE TABLE suppression_namespace(id INTEGER PRIMARY KEY CHECK(id=1),scope TEXT NOT NULL);
CREATE TABLE withdrawal_scope(generation TEXT PRIMARY KEY,domain TEXT NOT NULL,page TEXT NOT NULL);
CREATE TRIGGER scope_withdrawal AFTER INSERT ON revocation BEGIN
 INSERT OR IGNORE INTO withdrawal_scope SELECT generation,domain,page FROM registration WHERE generation=NEW.generation AND domain IS NOT NULL;
END;
CREATE TABLE progress_time(token TEXT PRIMARY KEY REFERENCES progress(token) ON DELETE CASCADE,at INTEGER);
CREATE INDEX progress_expiry ON progress_time(at);
INSERT INTO progress_time SELECT token,uptimefinch_now()*1000 FROM progress;
CREATE TRIGGER date_progress AFTER INSERT ON progress BEGIN INSERT INTO progress_time VALUES(NEW.token,uptimefinch_now()*1000); END;
CREATE TABLE handoffs(token TEXT PRIMARY KEY,previous TEXT,intent TEXT,domain TEXT,sender TEXT,started INTEGER,outcome TEXT,receipt TEXT,accepted INTEGER,target TEXT NOT NULL);
CREATE UNIQUE INDEX handoff_order ON handoffs(previous);
CREATE UNIQUE INDEX handoff_origin ON handoffs((1)) WHERE previous IS NULL;
CREATE INDEX handoff_expiry ON handoffs(started);
CREATE TRIGGER witness_handoff AFTER INSERT ON handoffs BEGIN INSERT INTO progress VALUES(lower(hex(randomblob(32)))); END;
CREATE INDEX review_suppression ON suppression(at);
CREATE INDEX review_withdrawal ON revocation(at);
`,
};
const editorial = {
  version: 3,
  name: 'editorial-withdrawals',
  sql: `
CREATE TABLE editorial_withdrawal(
 seq INTEGER PRIMARY KEY,token TEXT UNIQUE NOT NULL DEFAULT (lower(hex(randomblob(32)))),
 page TEXT NOT NULL,binding INTEGER NOT NULL,notice INTEGER NOT NULL,report TEXT NOT NULL,
 revision INTEGER NOT NULL,sequence INTEGER NOT NULL,at INTEGER NOT NULL,
 actor TEXT NOT NULL,operation TEXT NOT NULL,digest TEXT NOT NULL,
 UNIQUE(page,binding,report),UNIQUE(page,actor,operation));
CREATE TRIGGER immutable_restriction BEFORE UPDATE ON editorial_withdrawal BEGIN SELECT RAISE(ABORT,'immutable withdrawal'); END;
CREATE TRIGGER retain_restriction BEFORE DELETE ON editorial_withdrawal BEGIN SELECT RAISE(ABORT,'immutable withdrawal'); END;
CREATE TRIGGER witness_restriction AFTER INSERT ON editorial_withdrawal BEGIN INSERT INTO progress VALUES(NEW.token); END;
`,
};
// A checkpoint may contain a reviewed draft but predate its public anchor.
// Journal v3 and simple manual notices have no private report identity.
const workflows = {
  version: 4,
  name: 'withdrawn-workflows',
  sql: `
ALTER TABLE editorial_withdrawal ADD COLUMN workflow TEXT
 CHECK(workflow IS NULL OR (length(workflow) BETWEEN 1 AND 64 AND workflow GLOB '[a-z]*'
 AND workflow NOT GLOB '*[^a-z0-9-]*'));
CREATE UNIQUE INDEX withdrawn_workflow ON editorial_withdrawal(page,binding,workflow) WHERE workflow IS NOT NULL;
`,
};
export const journalMigrations = [schema, hardening, editorial, workflows];
export const journalFingerprint = sha256Hex(JSON.stringify(journalMigrations));
export type Removal = 'unsubscribe' | 'deletion' | 'one-click';
export function proof(store: Store, action: Removal | 'preferences' | 'confirm', id: string) {
  return store.hash('subscriber/' + action, id);
}
export interface Withdrawal {
  seq: number;
  generation: string;
  action: string;
  receipt: string;
  at: number;
}

export class Journal {
  readonly db: Database;
  private readonly inode: bigint | undefined;
  readonly anchor: string;
  constructor(
    file: string,
    readonly clock: () => number,
    initialize = false
  ) {
    const initial = file === ':memory:' ? undefined : lstatSync(file, { bigint: true, throwIfNoEntry: false });
    check(initialize || initial?.isFile(), 503);
    const migrations = journalMigrations;
    this.db = new Database(
      file,
      migrations,
      clock,
      (db) => {
        checkSchema(db, migrations.slice(0, db.all('SELECT version FROM schema_migrations').length));
        check(
          db.get<{ quick_check: string }>('PRAGMA quick_check(1)')?.quick_check === 'ok' &&
            !db.get('PRAGMA foreign_key_check') &&
            db.all('SELECT id FROM marker').length === 1,
          503
        );
      },
      (db) => db.run('INSERT INTO marker VALUES(?)', [randomToken()]),
      !initialize
    );
    try {
      this.db.exec('PRAGMA synchronous=FULL;PRAGMA busy_timeout=300;PRAGMA secure_delete=ON');
      const info = file === ':memory:' ? undefined : lstatSync(file, { bigint: true });
      check(!initial || (info?.ino === initial.ino && info.dev === initial.dev), 503);
      this.inode = info?.ino;
      this.device = info?.dev;
      this.anchor = this.db.get<{ id: string }>('SELECT id FROM marker')!.id;
      check(/^[A-Za-z0-9_-]{43}$/u.test(this.anchor), 503);
    } catch (error) {
      this.db.close();
      throw error;
    }
  }
  private readonly device: bigint | undefined;
  current() {
    if (this.inode !== undefined) {
      const info = lstatSync(this.db.path, { bigint: true });
      check(info.isFile() && info.ino === this.inode && info.dev === this.device, 503);
    }
    check(this.db.get('SELECT 1 FROM marker WHERE id=?', [this.anchor]), 503);
  }
  cleanup() {
    this.current();
    this.db.run('DELETE FROM landing WHERE session IN (SELECT session FROM landing WHERE expires<=? LIMIT 500)', [
      this.clock(),
    ]);
  }
  register(store: Store, generation: string, domain: string, page: string) {
    this.db.run('INSERT OR IGNORE INTO registration(generation,domain,page) VALUES(?,?,?)', [generation, domain, page]);
    for (const action of ['unsubscribe', 'deletion', 'one-click'] as const)
      this.db.run('INSERT OR IGNORE INTO capability VALUES(?,?,?)', [
        sha256Hex(proof(store, action, generation)),
        generation,
        action,
      ]);
  }
  removable(store: Store, generation: string) {
    return (
      (['unsubscribe', 'deletion', 'one-click'] as const).every(
        (action) => this.lookup(action, sha256Hex(proof(store, action, generation))) === generation
      ) && !this.db.get('SELECT 1 FROM revocation WHERE generation=?', [generation])
    );
  }
  lookup(action: Removal, digest: string) {
    this.current();
    return this.db.get<{ generation: string }>('SELECT generation FROM capability WHERE digest=? AND action=?', [
      digest,
      action,
    ])?.generation;
  }
  revoke(action: Removal, digest: string) {
    return this.db.transaction(() => {
      const generation = this.lookup(action, digest);
      check(generation, 404);
      const write = this.db.run(
        `INSERT INTO revocation(receipt,generation,action,at) VALUES(?,?,?,?)
         ON CONFLICT(generation,action) DO NOTHING`,
        [randomToken(18), generation, action, this.clock()]
      );
      const receipt = this.db.get<Withdrawal>('SELECT * FROM revocation WHERE generation=? AND action=?', [
        generation,
        action,
      ]);
      check(receipt, 503);
      return { ...receipt, repeated: !write.changes };
    });
  }
  blocked(target: string) {
    this.current();
    return !!this.db.get('SELECT 1 FROM suppression WHERE target=?', [target]);
  }
  suppress(target: string, kind: string, message: string, at: number) {
    this.current();
    if (kind === 'soft') {
      this.db.run('INSERT OR IGNORE INTO bounce VALUES(?,?,?)', [target, message, at]);
      if (
        !this.db.get(
          `SELECT 1 FROM bounce b WHERE b.target=? AND (SELECT count(*) FROM bounce x WHERE x.target=b.target AND x.at BETWEEN b.at-? AND b.at)>=3`,
          [target, 7 * day]
        )
      )
        return;
    }
    this.db.run(
      "INSERT INTO suppression VALUES(?,?,?) ON CONFLICT(target) DO UPDATE SET reason=excluded.reason,at=excluded.at WHERE suppression.reason='soft'",
      [target, kind, at]
    );
  }
}
export function cancel(store: Store, where: 'generation' | 'challenge', id: string, reason: string) {
  store.db.run(
    `UPDATE delivery_intent SET canceled=?,state=CASE WHEN state IN ('pending','leased','held') THEN 'withheld' ELSE state END,
 reason=CASE WHEN started IS NULL THEN ? ELSE 'after-handoff' END WHERE ${where}=? AND canceled IS NULL AND state NOT IN ('withheld','failed','abandoned')`,
    [store.now, reason, id]
  );
}
function apply(store: Store, journal: Journal, item: Withdrawal) {
  const { db, now } = store;
  const row = db.get<{ lookup: string; page: string; binding: number }>(
    'SELECT * FROM enrollment WHERE generation=? AND withdrawn IS NULL',
    [item.generation]
  );
  if (row) {
    const pending = db.get<{ id: string }>(
      'DELETE FROM challenge WHERE page=? AND lookup=? AND binding=? RETURNING id',
      [row.page, row.lookup, row.binding]
    );
    if (pending) cancel(store, 'challenge', pending.id, 'withdrawal');
    db.run('UPDATE enrollment SET lookup=NULL,manage=NULL,withdrawn=? WHERE generation=?', [item.at, item.generation]);
    db.run('DELETE FROM destination WHERE generation=?', [item.generation]);
    cancel(store, 'generation', item.generation, 'withdrawal');
  }
  const scope =
    journal.db.get<{ domain: string; page: string }>(
      'SELECT domain,page FROM registration WHERE generation=? AND page IS NOT NULL',
      [item.generation]
    ) ??
    db.get<{ domain: string; page: string }>(
      'SELECT p.domain,m.page FROM enrollment m JOIN pages p ON p.id=m.page WHERE m.generation=?',
      [item.generation]
    );
  db.run('INSERT OR IGNORE INTO removal(receipt,generation,action,at,applied,domain,page) VALUES(?,?,?,?,?,?,?)', [
    item.receipt,
    item.generation,
    item.action,
    item.at,
    now,
    scope?.domain ?? null,
    scope?.page ?? null,
  ]);
  db.run('DELETE FROM report_consent WHERE generation=?', [item.generation]);
}
export function applyRemoval(store: Store, journal: Journal, item: Withdrawal) {
  // Process this receipt immediately even when older batches are draining. Only
  // sequential replay advances the durable cursor.
  if (!reconcile(store, journal)) store.db.transaction(() => apply(store, journal, item));
}
export function senderIdentity(store: Store) {
  const s = store.config.subscribers!;
  return [s.account, s.region, s.from].join('/');
}
export function senderMatches(store: Store) {
  const state = store.db.get<{ sender: string | null; accounting: number }>(
    'SELECT sender,accounting FROM sender_control'
  );
  return !state?.accounting && (!store.config.subscribers || !state?.sender || state.sender === senderIdentity(store));
}
type Control = {
  suppression_scope: string;
  anchor: string;
  cursor: number;
  witness: string | null;
  handoff: string | null;
  sender: string | null;
  paused: string | null;
  accounting: number;
};
export function continuity(store: Store, journal: Journal) {
  journal.current();
  const state = store.db.get<Control>('SELECT * FROM sender_control WHERE id=1');
  check(state?.anchor === store.hash('subscriber-journal', journal.anchor), 503);
  check(journal.db.get('SELECT 1 FROM suppression_namespace WHERE scope=?', [state.suppression_scope]), 503);
  if (state.witness) check(journal.db.get('SELECT 1 FROM progress WHERE token=?', [state.witness]), 503);
  const head = journal.db.get<{ seq: number }>('SELECT coalesce(max(seq),0) seq FROM revocation')!.seq;
  check(state.cursor === head, 503);
  const latest = journal.db.get<{ token: string }>('SELECT token FROM last_handoff')?.token ?? null;
  return { state, latest };
}
export function available(store: Store) {
  if (!store.config.subscribers || store.config.subscribers.paused || store.onHold() || !store.registry) return false;
  try {
    const { state, latest } = continuity(store, store.registry);
    return (
      !state.accounting && state.paused === null && latest === state.handoff && state.sender === senderIdentity(store)
    );
  } catch {
    return false;
  }
}
export function witness(store: Store, journal: Journal) {
  const last = journal.db.get<{ token: string }>('SELECT token FROM progress ORDER BY rowid DESC LIMIT 1');
  const prior = store.db.get<{ witness: string | null }>('SELECT witness FROM sender_control')?.witness;
  if (prior && last && prior !== last.token)
    journal.db.run('UPDATE progress_time SET at=? WHERE token=?', [store.now, prior]);
  if (last) store.db.run('UPDATE sender_control SET witness=? WHERE witness IS NOT ?', [last.token, last.token]);
}
// The checkpoint may include the start but precede the outcome of any outstanding handoff.
export function settledReservations(store: Store, journal: Journal) {
  const tokens: string[] = [];
  for (const row of store.db.raw
    .prepare(
      `SELECT d.token FROM delivery_intent d LEFT JOIN usage_entry u ON d.id=u.intent
   WHERE d.accepted IS NULL AND u.accepted IS NULL AND d.state IN ('abandoned','uncertain') ORDER BY d.id`
    )
    .iterate()) {
    const token = String(row.token);
    if (journal.db.get('SELECT 1 FROM handoffs WHERE token=? AND outcome IS NOT NULL', [token])) tokens.push(token);
    if (tokens.length === 100) break;
  }
  return tokens;
}
// A revocation commits independently before reconciliation. One bounded batch per turn.
export function reconcile(store: Store, journal: Journal) {
  const complete = journal.db.transaction(() => {
    journal.current();
    const { db } = store;
    const anchor = store.hash('subscriber-journal', journal.anchor);
    const state = db.get<{ anchor: string; cursor: number; witness: string | null; handoff: string | null }>(
      'SELECT * FROM sender_control'
    );
    if (!state) db.run('INSERT INTO sender_control(id,anchor) VALUES(1,?)', [anchor]);
    else check(state.anchor === anchor, 503);
    const namespace = db.get<{ suppression_scope: string }>(
      'SELECT suppression_scope FROM sender_control'
    )!.suppression_scope;
    journal.db.run('INSERT OR IGNORE INTO suppression_namespace VALUES(1,?)', [namespace]);
    check(journal.db.get('SELECT 1 FROM suppression_namespace WHERE scope=?', [namespace]), 503);
    if (state?.witness) check(journal.db.get('SELECT 1 FROM progress WHERE token=?', [state.witness]), 503);
    if (store.config.subscribers)
      db.run('UPDATE sender_control SET sender=? WHERE sender IS NULL', [senderIdentity(store)]);
    // v1 capabilities had no scope. Recover it while the original platform rows exist.
    const legacy = journal.db.all<{ generation: string }>(
      'SELECT generation FROM registration WHERE page IS NULL AND retired IS NULL LIMIT 100'
    );
    for (const { generation } of legacy) {
      const scope = db.get<{ domain: string; page: string; withdrawn: number | null }>(
        'SELECT p.domain,m.page,m.withdrawn FROM enrollment m JOIN pages p ON p.id=m.page WHERE m.generation=?',
        [generation]
      );
      if (scope) {
        journal.db.run('UPDATE registration SET domain=?,page=?,retired=? WHERE generation=?', [
          scope.domain,
          scope.page,
          scope.withdrawn,
          generation,
        ]);
        journal.db.run(
          'INSERT OR IGNORE INTO withdrawal_scope SELECT generation,?,? FROM revocation WHERE generation=?',
          [scope.domain, scope.page, generation]
        );
      } else journal.db.run('UPDATE registration SET retired=? WHERE generation=?', [store.now, generation]);
    }
    // A newer handoff outside this checkpoint requires offline accounting.
    const latest = journal.db.get<{ token: string }>('SELECT token FROM last_handoff')?.token;
    if ((state?.handoff ?? undefined) !== latest || settledReservations(store, journal).length)
      db.run("UPDATE sender_control SET accounting=1,paused=coalesce(paused,'gap-'||lower(hex(randomblob(16))))");
    const cursor = state?.cursor ?? 0;
    const head = journal.db.get<{ seq: number }>('SELECT coalesce(max(seq),0) seq FROM revocation')!.seq;
    check(head >= cursor, 503);
    const batch = journal.db.all<Withdrawal>('SELECT * FROM revocation WHERE seq>? ORDER BY seq LIMIT 100', [cursor]);
    const archived = db.transaction(() => {
      witness(store, journal);
      for (const [index, row] of batch.entries()) {
        check(row.seq === cursor + index + 1, 503);
        apply(store, journal, row);
        db.run('UPDATE sender_control SET cursor=?', [row.seq]);
      }
      return reconcileArchive(store, journal);
    });
    return archived && cursor + batch.length === head;
  });
  store.registry = journal;
  return complete;
}
// Journal changes (including removal capabilities and pacing) commit first. The
// independent process never takes a platform lock. No provider I/O in either transaction.
export function guarded<T>(
  store: Store,
  journal: Journal,
  fn: () => T,
  purpose: 'send' | 'evidence' | 'preferences' = 'send'
) {
  const complete = reconcile(store, journal);
  const evidence = purpose === 'evidence';
  check(evidence || (complete && (purpose === 'preferences' || senderMatches(store))), 503);
  return store.db.transaction(() =>
    journal.db.transaction(() => {
      journal.current();
      const cursor = store.db.get<{ cursor: number }>('SELECT cursor FROM sender_control')!.cursor;
      check(evidence || !journal.db.get('SELECT 1 FROM revocation WHERE seq>?', [cursor]), 503);
      const result = fn();
      witness(store, journal);
      return result;
    })
  );
}
