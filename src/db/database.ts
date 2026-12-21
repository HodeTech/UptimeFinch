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
}

export class Database {
  readonly path: string;
  readonly raw: DatabaseSync;
  private closed = false;
  private transactionDepth = 0;
  private savepointCounter = 0;

  constructor(filePath: string, migrations: readonly Migration[], clock: Clock, verifyExisting?: (db: Database) => void) {
    this.path = filePath;
    let existing = false;
    if (filePath !== ':memory:') {
      const directory = path.dirname(filePath);
      fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
      const info = fs.lstatSync(filePath, { throwIfNoEntry: false });
      existing = !!info;
      if (info) {
        if (!info.isFile() || info.size < 100) throw new Error('invalid existing SQLite file');
        if (info.mode & 0o077) fs.chmodSync(filePath, 0o600);
      } else {
        fs.closeSync(fs.openSync(filePath, 'wx', 0o600));
      }
    }
    this.raw = new DatabaseSync(filePath);
    try {
      this.raw.function('uptimefinch_now', () => Math.floor(clock() / 1000));
      this.raw.exec('PRAGMA foreign_keys = ON;');
      this.raw.exec('PRAGMA busy_timeout = 5000;');
      if (existing && migrations.length) {
        const version = this.get<{ name: string }>('SELECT name FROM schema_migrations WHERE version=1');
        if (version?.name !== migrations[0]?.name) throw new Error('unexpected SQLite schema');
        verifyExisting?.(this);
      }
      if (filePath !== ':memory:') this.raw.exec('PRAGMA journal_mode = WAL;');
      runMigrations(this, migrations, clock);
    } catch (error) {
      this.raw.close();
      throw error;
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
      if (result && typeof (result as { then?: unknown }).then === 'function') throw new TypeError('transactions must be synchronous');
      return result;
    };
    if (this.transactionDepth > 0) {
      const savepoint = `sp_${++this.savepointCounter}`;
      this.raw.exec(`SAVEPOINT ${savepoint}`);
      this.transactionDepth += 1;
      try {
        const result = execute();
        this.raw.exec(`RELEASE ${savepoint}`);
        return result;
      } catch (error) {
        this.raw.exec(`ROLLBACK TO ${savepoint}`);
        this.raw.exec(`RELEASE ${savepoint}`);
        throw error;
      } finally {
        this.transactionDepth -= 1;
      }
    }
    if (!waitForWriter) this.raw.exec('PRAGMA busy_timeout = 0;');
    try { this.raw.exec('BEGIN IMMEDIATE'); }
    finally { if (!waitForWriter) this.raw.exec('PRAGMA busy_timeout = 5000;'); }
    this.transactionDepth = 1;
    try {
      const result = execute();
      this.raw.exec('COMMIT');
      return result;
    } catch (error) {
      try {
        this.raw.exec('ROLLBACK');
      } catch {
        // Preserve the original failure.
      }
      throw error;
    } finally {
      this.transactionDepth = 0;
    }
  }

  close(): void {
    if (this.closed) return;
    this.raw.close();
    this.closed = true;
  }
}

function runMigrations(db: Database, migrations: readonly Migration[], clock: Clock): void {
  db.exec(
    `CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );`,
  );
  for (const migration of [...migrations].sort((a, b) => a.version - b.version)) {
    if (db.get('SELECT version FROM schema_migrations WHERE version = ?', [migration.version])) continue;
    db.transaction(() => {
      if (db.get('SELECT version FROM schema_migrations WHERE version = ?', [migration.version])) return;
      db.exec(migration.sql);
      db.run('INSERT INTO schema_migrations(version, name, applied_at) VALUES (?, ?, ?)', [
        migration.version,
        migration.name,
        formatUtc(Math.floor(clock() / 1000) * 1000),
      ]);
    });
  }
}
