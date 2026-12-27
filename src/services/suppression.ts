import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import { Database, schemaObjectsSql } from '../db/database.ts';
import type { StoreManager } from '../db/stores.ts';
import { DAY_MS } from '../domain/time.ts';
import { deriveKey, hmacSha256Hex } from '../lib/crypto.ts';
import { AppError } from '../lib/errors.ts';
import type { LocalFeedback } from './delivery.ts';
import { addressIdentity } from './mail.ts';

const migrations = [
  { version: 1, name: 'restricted-suppression', sql: `
    CREATE TABLE suppression (digest TEXT PRIMARY KEY, cause TEXT NOT NULL, suppressed_at INTEGER NOT NULL);
    CREATE TABLE soft_bounces (event_id TEXT PRIMARY KEY,digest TEXT NOT NULL,received INTEGER NOT NULL);
    CREATE INDEX soft_bounces_recent ON soft_bounces(digest,received);
  ` },
  { version: 2, name: 'identity', sql: `
    CREATE TABLE suppression_identity (id INTEGER PRIMARY KEY CHECK (id=1), nonce TEXT NOT NULL, revision INTEGER NOT NULL);
  ` },
];

type Anchor = { state: 'new' | 'existing' | 'ready' | 'restore'; identity: string | null; sender_id: string | null };

function anchor(stores: StoreManager): Anchor {
  const value = stores.registry.get<Anchor>('SELECT state,identity,sender_id FROM suppression_anchor WHERE id=1');
  if (!value) throw unavailable();
  return value;
}

function unavailable() {
  return new AppError(503, 'unavailable', 'suppression reconciliation required');
}

/** Restricted to one sending identity. Call checks and feedback under the registry writer lock. */
export class Suppression {
  private database?: Database;
  private inode?: string;
  private readonly key: Buffer;

  constructor(private readonly stores: StoreManager) {
    this.key = deriveKey(stores.config.secret, 'uptimefinch/delivery-suppression');
  }

  private fingerprint(db: Database, stable = false) {
    const row = db.get<{ nonce: string; revision: number }>('SELECT nonce,revision FROM suppression_identity WHERE id=1');
    if (!row) throw unavailable();
    return hmacSha256Hex(this.key, JSON.stringify(stable ? ['sender', row.nonce] : ['identity', row.nonce, row.revision]));
  }

  private seal(db: Database) {
    this.stores.registry.run("UPDATE suppression_anchor SET state='ready',identity=?,sender_id=? WHERE id=1",
      [this.fingerprint(db), this.fingerprint(db, true)]);
  }

  private verifiedDatabase(): Database {
    const { suppressionDbPath: file, clock } = this.stores.config;
    const expected = anchor(this.stores);
    if (expected.state === 'restore') throw unavailable();
    const stat = fs.lstatSync(file, { throwIfNoEntry: false });
    if (stat && (!stat.isFile() || stat.size < 100)) throw unavailable();
    if (!stat && expected.state !== 'new') throw unavailable();
    if (!this.database) {
      const db = new Database(file, migrations, clock, (existing) => {
        const applied = existing.all<{ version: number }>('SELECT version FROM schema_migrations ORDER BY version');
        const reference = new Database(':memory:', migrations.slice(0, applied.length), clock);
        try {
          if (
            JSON.stringify(existing.all(schemaObjectsSql)) !==
            JSON.stringify(reference.all(schemaObjectsSql))
          )
            throw unavailable();
        } finally {
          reference.close();
        }
      });
      try {
        if (db.get<{ quick_check: string }>('PRAGMA quick_check')?.quick_check !== 'ok') throw unavailable();
        db.get('SELECT digest FROM suppression LIMIT 1');
        db.get('SELECT digest FROM soft_bounces LIMIT 1');
        if (expected.state !== 'ready') {
          // Only a fresh installation or a verified pre-marker store can bind this registry.
          db.run('INSERT OR IGNORE INTO suppression_identity VALUES (1,?,0)', [randomUUID()]);
          this.seal(db);
        }
        const opened = fs.lstatSync(file);
        this.inode = `${opened.dev}:${opened.ino}`;
        this.database = db;
      } catch (error) {
        db.close();
        throw error;
      }
    } else if (!stat || this.inode !== `${stat.dev}:${stat.ino}`) throw unavailable();
    if (this.fingerprint(this.database) !== anchor(this.stores).identity) throw unavailable();
    return this.database;
  }

  assertReady(envId: string): void {
    // An isolated DB can commit just before its registry. Require positive evidence of reconciliation.
    if (this.stores.environment(envId).get('SELECT 1 FROM restore_public_holds LIMIT 1') &&
        !this.stores.registry.get("SELECT 1 FROM suppression_anchor WHERE state='ready' AND reconciled_env=?", [envId])) {
      throw unavailable();
    }
    this.verifiedDatabase();
  }

  /** Pin a checkpoint to the sender that can provide subsequent complaints and bounces. */
  senderId(): string {
    return this.stores.registry.transaction(() => this.fingerprint(this.verifiedDatabase(), true));
  }

  digest(address: string) { return hmacSha256Hex(this.key, JSON.stringify(['local-sink', addressIdentity(address)])); }

  blocked(digest: string): boolean { return Boolean(this.verifiedDatabase().get('SELECT 1 FROM suppression WHERE digest=?', [digest])); }

  allows(envId: string, address: string): boolean {
    this.assertReady(envId);
    return !this.blocked(this.digest(address));
  }

  record(digest: string, kind: LocalFeedback['kind'], eventId: string, now: number): boolean {
    const db = this.verifiedDatabase();
    return db.transaction(() => {
      if (kind === 'soft-bounce') {
        db.run('INSERT OR IGNORE INTO soft_bounces VALUES (?,?,?)', [eventId, digest, now]);
        const count = db.get<{ n: number }>('SELECT COUNT(*) AS n FROM soft_bounces WHERE digest=? AND received>?', [digest, now - 7 * DAY_MS])!.n;
        if (count >= 3) db.run('INSERT OR IGNORE INTO suppression VALUES (?,?,?)', [digest, kind, now]);
      }
      if (kind === 'hard-bounce' || kind === 'complaint') db.run('INSERT OR IGNORE INTO suppression VALUES (?,?,?)', [digest, kind, now]);
      if (kind !== 'delivered') {
        db.run('UPDATE suppression_identity SET revision=revision+1 WHERE id=1');
        this.seal(db);
      }
      return this.blocked(digest);
    });
  }

  /** The source must be the currently verified service, never an archived environment snapshot. */
  reconcileRestore(target: StoreManager, envId: string): void {
    this.stores.registry.transaction(() => target.registry.transaction(() => {
      const destination = anchor(target);
      if (destination.state !== 'restore' || !destination.sender_id || anchor(this.stores).state !== 'ready' ||
          target.config.secret !== this.stores.config.secret || fs.existsSync(target.config.suppressionDbPath)) throw unavailable();
      const source = this.verifiedDatabase();
      if (destination.sender_id !== this.fingerprint(source, true)) throw unavailable();
      const copy = new Database(target.config.suppressionDbPath, migrations, target.config.clock);
      try {
        copy.transaction(() => {
          for (const entry of source.all<{ digest: string; cause: string; suppressed_at: number }>('SELECT * FROM suppression')) {
            copy.run('INSERT INTO suppression VALUES (?,?,?)', [entry.digest, entry.cause, entry.suppressed_at]);
          }
          for (const event of source.all<{ event_id: string; digest: string; received: number }>('SELECT * FROM soft_bounces')) {
            copy.run('INSERT INTO soft_bounces VALUES (?,?,?)', [event.event_id, event.digest, event.received]);
          }
          copy.run('INSERT INTO suppression_identity VALUES (1,?,0)', [randomUUID()]);
        });
        if (copy.get<{ quick_check: string }>('PRAGMA quick_check')?.quick_check !== 'ok') throw unavailable();
        target.registry.run("UPDATE suppression_anchor SET state='ready',identity=?,sender_id=?,reconciled_env=? WHERE id=1",
          [this.fingerprint(copy), this.fingerprint(copy, true), envId]);
      } finally { copy.close(); }
    }));
  }

  close(): void { this.database?.close(); this.database = undefined; }
}
