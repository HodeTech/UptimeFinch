import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Clock } from '../config.ts';
import { formatUtc } from '../domain/time.ts';

export type SqlValue = string | number | null | Uint8Array | bigint;

export interface Migration {
  version: number;
  name: string;
  sql: string;
  afterApply?: (db: Database) => void;
}

// SQLite reserves the literal prefix `sqlite_` (case-insensitive). GLOB is
// case-sensitive, so a LIKE pattern would treat `_` as a wildcard and hide
// attacker-named objects such as `sqliteXhidden`.
export const schemaObjectsSql =
  "SELECT type,name,sql FROM sqlite_schema WHERE name NOT GLOB 'sqlite_*' ORDER BY type,name";

function preparePath(filePath:string){
    const memory = filePath === ':memory:';
    const info = memory ? undefined : fs.lstatSync(filePath, { throwIfNoEntry: false });
    if (info && (!info.isFile() || info.size < 100)) throw new Error('invalid existing SQLite file');
    if (info && info.mode & 0o077) fs.chmodSync(filePath, 0o600);
    if (!memory && !info) fs.mkdirSync(path.dirname(filePath), { recursive: true, mode: 0o700 });
  return {memory,info};
}
export class Database {
  readonly path: string;
  readonly raw: DatabaseSync;
  private closed = false;
  // Optional independent durability check for the outermost transaction.
  // A successful check may provide a fail-closed handler for a lost commit.
  beforeCommit?: () => ((rolledBack: boolean) => void) | undefined;
  private readonly committed: Array<() => void> = [];
  afterCommit(publish: () => void) {
    if (this.transactionDepth) this.committed.push(publish);
    else publish();
  }
  private readonly recovery = new Set<() => void>();
  afterRollback(rebuild: () => void) {
    if (this.transactionDepth) this.recovery.add(rebuild);
  }
  private transactionDepth = 0;
  private savepointCounter = 0;

  constructor(
    filePath: string,
    migrations: readonly Migration[],
    clock: Clock,
    verifyExisting?: (db: Database) => void,
    initialize?: (db: Database) => void,
    requireExisting = false
  ) {
    this.path = filePath;
    const {memory,info}=preparePath(filePath);
    if(requireExisting && !info) throw new Error("Existing SQLite file required");
    // Publish only a closed, complete rollback-journal database. Never replace a competing initializer.
    const staging = !memory && !info ? fs.mkdtempSync(path.join(path.dirname(filePath), '.init-')) : undefined;
    const target = staging ? path.join(staging, 'store.sqlite') : filePath;
    const connect = (file: string) => {
      const raw = new DatabaseSync(file);
      raw.function('uptimefinch_sha256', { deterministic: true, directOnly: true }, (input) => {
        if (typeof input !== 'string') throw new Error('Expected a canonical string');
        return createHash('sha256').update(input).digest('hex');
      });
      raw.function('uptimefinch_now', () => Math.floor(clock() / 1000));
      raw.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
      return raw;
    };
    try {
      this.raw = connect(target);
      try {
        if (info) {
          const opened = fs.lstatSync(filePath);
          if (!opened.isFile() || info.dev!==opened.dev || info.ino!==opened.ino) throw new Error("SQLite file changed");
        }
        this.transaction(() => {
          if (info && migrations.length) {
            verifyMigrations(this.raw, migrations);
            verifyExisting?.(this);
          }
          runMigrations(this, migrations, clock);
          if (!info) initialize?.(this);
        });
        if (staging) {
          this.raw.close();
          fs.chmodSync(target, 0o600);
          fs.linkSync(target, filePath);
          this.raw = connect(filePath);
        }
        if (!memory) this.raw.exec('PRAGMA journal_mode=WAL;');
      } catch (error) {
        if (this.raw.isOpen) this.raw.close();
        throw error;
      }
    } finally {
      if (staging) fs.rmSync(staging, { recursive: true, force: true });
    }
  }

  exec(sql: string): void {
    this.raw.exec(sql);
  }

  run(sql: string, params: readonly SqlValue[] = []): { changes: number; lastInsertRowid: number | bigint } {
    const result = this.raw.prepare(sql).run(...params);
    return { changes: Number(result.changes), lastInsertRowid: result.lastInsertRowid };
  }

  get<T>(sql: string, params: readonly SqlValue[] = []): T | undefined {
    const row = this.raw.prepare(sql).get(...params);
    return row === undefined ? undefined : (row as T);
  }

  all<T>(sql: string, params: readonly SqlValue[] = []): T[] {
    return this.raw.prepare(sql).all(...params) as T[];
  }

  transaction<T>(fn: () => T, waitForWriter = true): T {
    if (fn.constructor.name === 'AsyncFunction') throw new TypeError('transactions must be synchronous');
    const execute = () => {
      const result = fn();
      if (result && typeof (result as { then?: unknown }).then === 'function')
        throw new TypeError('transactions must be synchronous');
      return result;
    };
    if (this.transactionDepth > 0) {
      const savepoint = `sp_${++this.savepointCounter}`;
      this.raw.exec(`SAVEPOINT ${savepoint}`);
      const prior = this.committed.length;
      this.transactionDepth += 1;
      try {
        const result = execute();
        this.raw.exec(`RELEASE ${savepoint}`);
        return result;
      } catch (error) {
        this.committed.length = prior;
        this.raw.exec(`ROLLBACK TO ${savepoint}`);
        this.raw.exec(`RELEASE ${savepoint}`);
        throw error;
      } finally {
        this.transactionDepth -= 1;
      }
    }
    if (!waitForWriter) this.raw.exec('PRAGMA busy_timeout = 0;');
    try {
      this.raw.exec('BEGIN IMMEDIATE');
    } finally {
      if (!waitForWriter) this.raw.exec('PRAGMA busy_timeout = 5000;');
    }
    this.transactionDepth = 1;
    let interrupted: ((rolledBack: boolean) => void) | undefined;
    let result: T;
    try {
      result = execute();
      interrupted = this.beforeCommit?.();
      this.raw.exec('COMMIT');
    } catch (error) {
      this.committed.length = 0;
      let rolledBack = false;
      try {
        this.raw.exec('ROLLBACK');
        rolledBack = true;
      } catch {
        // Preserve the original failure.
      }
      try {
        interrupted?.(rolledBack);
      } catch {
        // A failed witness write must not mask the transaction error or prevent repairs.
      }
      if (rolledBack) {
        for (const rebuild of this.recovery) {
          try {
            rebuild();
          } catch {
            // Repairs are independent. Continue and report the original transaction error.
          }
        }
      }
      throw error;
    } finally {
      this.recovery.clear();
      this.transactionDepth = 0;
    }
    // Once committed, a response error must never trigger a rollback or invalidate a durable fence.
    if (this.committed.length) for (const publish of this.committed.splice(0)) publish();
    return result;
  }

  close(): void {
    if (this.closed) return;
    this.raw.close();
    this.closed = true;
  }
}

function checksum(migration: Migration) {
  return createHash('sha256').update(migration.sql).digest('hex');
}
export function verifyMigrations(raw: DatabaseSync, migrations: readonly Migration[], complete = false) {
  const rows = raw.prepare('SELECT version,name,checksum FROM schema_migrations ORDER BY version').all();
  if (!rows.length || (complete && rows.length !== migrations.length)) throw new Error('unexpected SQLite schema');
  rows.forEach((row, index) => {
    const expected = migrations[index];
    if (
      !expected ||
      row.version !== expected.version ||
      row.name !== expected.name ||
      row.checksum !== checksum(expected)
    )
      throw new Error('unexpected SQLite schema');
  });
}

function runMigrations(db: Database, migrations: readonly Migration[], clock: Clock): void {
  db.exec(
    'CREATE TABLE IF NOT EXISTS schema_migrations(version INTEGER PRIMARY KEY,name TEXT NOT NULL,applied_at TEXT NOT NULL,checksum TEXT NOT NULL)'
  );
  for (const migration of migrations) {
    if (db.get('SELECT version FROM schema_migrations WHERE version = ?', [migration.version])) continue;
    db.exec(migration.sql);
    migration.afterApply?.(db);
    db.run('INSERT INTO schema_migrations VALUES (?,?,?,?)', [
      migration.version,
      migration.name,
      formatUtc(Math.floor(clock() / 1000) * 1000),
      checksum(migration),
    ]);
  }
}
