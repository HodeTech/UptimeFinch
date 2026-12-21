import { lstatSync } from 'node:fs';
import { Database } from '../../db/database.ts';
import { randomToken, sha256Hex } from '../../lib/crypto.ts';
import { check, day, type Store } from '../core.ts';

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
    if (!initialize) check(lstatSync(file).isFile(), 503);
    this.db = new Database(file, [schema], clock, undefined, (db) =>
      db.run('INSERT INTO marker VALUES(?)', [randomToken()])
    );
    this.db.exec('PRAGMA synchronous=FULL;PRAGMA busy_timeout=300;PRAGMA secure_delete=ON');
    this.inode = file === ':memory:' ? undefined : lstatSync(file, { bigint: true }).ino;
    this.anchor = this.db.get<{ id: string }>('SELECT id FROM marker')!.id;
  }
  current() {
    if (this.inode !== undefined) check(lstatSync(this.db.path, { bigint: true }).ino === this.inode, 503);
    check(this.db.get('SELECT 1 FROM marker WHERE id=?', [this.anchor]), 503);
  }
  register(store: Store, generation: string) {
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
      const kind = action === 'deletion' ? action : 'unsubscribe';
      this.db.run('INSERT OR IGNORE INTO revocation(receipt,generation,action,at) VALUES(?,?,?,?)', [
        randomToken(18),
        generation,
        kind,
        this.clock(),
      ]);
      return this.db.get<Withdrawal>('SELECT * FROM revocation WHERE generation=? AND action=?', [generation, kind])!;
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
function apply(store: Store, item: Withdrawal) {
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
  db.run('INSERT OR IGNORE INTO removal(receipt,generation,action,at,applied) VALUES(?,?,?,?,?)', [
    item.receipt,
    item.generation,
    item.action,
    item.at,
    now,
  ]);
  db.run('DELETE FROM report_consent WHERE generation=?', [item.generation]);
}
export function applyRemoval(store: Store, journal: Journal, item: Withdrawal) {
  // Process this receipt immediately even when older batches are draining. Only
  // sequential replay advances the durable cursor.
  if (!reconcile(store, journal)) store.db.transaction(() => apply(store, item));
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
function witness(store: Store, journal: Journal) {
  const last = journal.db.get<{ token: string }>('SELECT token FROM progress ORDER BY rowid DESC LIMIT 1');
  if (last) store.db.run('UPDATE sender_control SET witness=? WHERE witness IS NOT ?', [last.token, last.token]);
}
// A revocation commits independently before reconciliation. One bounded batch per turn.
export function reconcile(store: Store, journal: Journal) {
  return journal.db.transaction(() => {
    journal.current();
    const { db } = store;
    const anchor = store.hash('subscriber-journal', journal.anchor);
    const state = db.get<{ anchor: string; cursor: number; witness: string | null; handoff: string | null }>(
      'SELECT * FROM sender_control'
    );
    if (!state) db.run('INSERT INTO sender_control(id,anchor) VALUES(1,?)', [anchor]);
    else check(state.anchor === anchor, 503);
    if (state?.witness) check(journal.db.get('SELECT 1 FROM progress WHERE token=?', [state.witness]), 503);
    if (store.config.subscribers)
      db.run('UPDATE sender_control SET sender=? WHERE sender IS NULL', [senderIdentity(store)]);
    // A newer handoff outside this checkpoint requires offline accounting.
    const latest = journal.db.get<{ token: string }>('SELECT token FROM last_handoff')?.token;
    if ((state?.handoff ?? undefined) !== latest) db.run('UPDATE sender_control SET accounting=1');
    const cursor = state?.cursor ?? 0;
    const head = journal.db.get<{ seq: number }>('SELECT coalesce(max(seq),0) seq FROM revocation')!.seq;
    check(head >= cursor, 503);
    const batch = journal.db.all<Withdrawal>('SELECT * FROM revocation WHERE seq>? ORDER BY seq LIMIT 100', [cursor]);
    db.transaction(() => {
      witness(store, journal);
      for (const [index, row] of batch.entries()) {
        check(row.seq === cursor + index + 1, 503);
        apply(store, row);
        db.run('UPDATE sender_control SET cursor=?', [row.seq]);
      }
    });
    return cursor + batch.length === head;
  });
}
// Journal changes (including removal capabilities and pacing) commit first. The
// independent process never takes a platform lock. No provider I/O in either transaction.
export function guarded<T>(store: Store, journal: Journal, fn: () => T) {
  check(reconcile(store, journal) && senderMatches(store), 503);
  return store.db.transaction(() =>
    journal.db.transaction(() => {
      journal.current();
      const cursor = store.db.get<{ cursor: number }>('SELECT cursor FROM sender_control')!.cursor;
      check(!journal.db.get('SELECT 1 FROM revocation WHERE seq>?', [cursor]), 503);
      const result = fn();
      witness(store, journal);
      return result;
    })
  );
}
