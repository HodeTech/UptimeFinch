import fs from 'node:fs';
import path from 'node:path';
import { gzipSync, gunzipSync } from 'node:zlib';
import type { Database, SqlValue } from '../db/database.ts';
import type { StoreManager } from '../db/stores.ts';
import { ensureDirectory, safeDataPath } from '../db/stores.ts';
import { DAY_MS } from '../domain/time.ts';
import { atomicFile } from '../lib/atomic-file.ts';
import { decryptText, encryptText, sha256Hex } from '../lib/crypto.ts';
import { AppError } from '../lib/errors.ts';

type Data = Record<string, SqlValue>;
type Tables = Record<string, Data[]>;

interface ArchiveEntry {
  format: 'statustide-env-1';
  environment: string;
  organization: string;
  product: string;
  schema: number;
  revision: number;
  capturedAt: number;
  parent: string | null;
  tables: Tables;
}

interface Materialized {
  revision: number;
  capturedAt: number;
  schema: number;
  digest: string;
  entry: ArchiveEntry;
  tables: Tables;
}

const ARCHIVE_LIMIT = 96 * 1024 * 1024;

function identifier(key: string): string {
  if (!/^[a-z][a-z0-9_]*$/u.test(key)) throw new Error('invalid schema identifier');
  return `"${key}"`;
}

function tableNames(db: Database): string[] {
  return db.all<{ name: string }>("SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name <> 'schema_migrations' ORDER BY name")
    .map((row) => row.name);
}

function version(db: Database): number {
  return db.get<{ schema: number }>('SELECT MAX(version) AS schema FROM schema_migrations')?.schema ?? 0;
}

function changes(current: Tables, previous: Tables): Tables {
  return Object.fromEntries(Object.entries(current).filter(([name, rows]) =>
    JSON.stringify(rows) !== JSON.stringify(previous[name])));
}

export class Archives {
  constructor(private readonly source: StoreManager) {}

  private directory(envId: string) { return safeDataPath(this.source.config.archiveDir, envId); }
  private label(envId: string) { return `statustide/archive/${envId}`; }

  capture(envId: string, forceCheckpoint = false): { revision: number; capturedAt: number; bytes: number; segment: boolean } {
    const environment = this.source.getEnvironmentInfo(envId);
    if (!environment) throw new AppError(404, 'missing', 'archive environment unavailable');
    const directory = this.directory(envId);
    ensureDirectory(directory);
    const db = this.source.environment(envId);
    return db.transaction(() => {
      const previous = this.read(envId);
      const now = this.source.config.clock();
      if (!Number.isSafeInteger(now) || (previous && now < previous.capturedAt)) throw new Error('archive clock moved backward');
      const schema = version(db);
      const tables = Object.fromEntries(tableNames(db).map((key) => [key, db.all<Data>(`SELECT * FROM ${identifier(key)} ORDER BY rowid`)]));
      const segment = !!previous && !forceCheckpoint && previous.schema === schema &&
        Math.floor(previous.capturedAt / DAY_MS) === Math.floor(now / DAY_MS);
      const revision = (previous?.revision ?? 0) + 1;
      const entry: ArchiveEntry = {
        format: 'statustide-env-1', environment: envId, organization: environment.orgId, product: environment.productId,
        schema, revision, capturedAt: now, parent: segment ? previous.digest : null,
        tables: segment ? changes(tables, previous.tables) : tables,
      };
      const json = JSON.stringify(entry);
      if (Buffer.byteLength(json) > ARCHIVE_LIMIT) throw new Error('archive exceeds local capacity');
      const compressed = gzipSync(json).toString('base64');
      const cipher = encryptText(this.source.config.secret, this.label(envId), compressed);
      const digest = sha256Hex(json);
      atomicFile(path.join(directory, `archive-${revision}.enc`), cipher);
      this.decode(envId, revision);
      atomicFile(path.join(directory, 'latest.json'), JSON.stringify({ revision, digest }));
      return { revision, capturedAt: now, bytes: Buffer.byteLength(cipher), segment };
    });
  }

  private decode(envId: string, revision: number) {
    const file = path.join(this.directory(envId), `archive-${revision}.enc`);
    if (fs.statSync(file).size > ARCHIVE_LIMIT * 2) throw new Error('archive exceeds local capacity');
    const payload = decryptText(this.source.config.secret, this.label(envId), fs.readFileSync(file, 'utf8'));
    const json = gunzipSync(Buffer.from(payload, 'base64'), { maxOutputLength: ARCHIVE_LIMIT }).toString('utf8');
    const entry = JSON.parse(json) as ArchiveEntry;
    if (entry.format !== 'statustide-env-1' || entry.environment !== envId || entry.revision !== revision ||
        !Number.isSafeInteger(entry.capturedAt) || !Number.isSafeInteger(entry.schema)) throw new Error('archive identity mismatch');
    return { entry, digest: sha256Hex(json) };
  }

  read(envId: string): Materialized | undefined {
    let pointer: { revision: number; digest: string };
    try { pointer = JSON.parse(fs.readFileSync(path.join(this.directory(envId), 'latest.json'), 'utf8')) as typeof pointer; }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
      throw error;
    }
    if (!Number.isSafeInteger(pointer.revision) || pointer.revision < 1 || !/^[a-f0-9]{64}$/u.test(pointer.digest)) throw new Error('archive pointer invalid');
    let current = this.decode(envId, pointer.revision);
    if (current.digest !== pointer.digest) throw new Error('archive digest mismatch');
    const latest = current;
    const tables = { ...current.entry.tables };
    for (let segments = 0; current.entry.parent; segments += 1) {
      if (segments >= 48 || current.entry.revision <= 1) throw new Error('archive chain exceeds local bound');
      const prior = this.decode(envId, current.entry.revision - 1);
      if (prior.digest !== current.entry.parent || prior.entry.schema !== current.entry.schema ||
          prior.entry.organization !== latest.entry.organization || prior.entry.product !== latest.entry.product ||
          prior.entry.capturedAt > current.entry.capturedAt) throw new Error('archive chain integrity mismatch');
      for (const [name, rows] of Object.entries(prior.entry.tables)) if (!Object.hasOwn(tables, name)) tables[name] = rows;
      current = prior;
    }
    return { revision: latest.entry.revision, capturedAt: latest.entry.capturedAt, schema: latest.entry.schema,
      digest: latest.digest, entry: latest.entry, tables };
  }

  restore(envId: string, target: StoreManager, expectedThrough: number): { revision: number; missingMs: number; contactsHeld: number } {
    if (this.source.config.dataDir === target.config.dataDir) throw new AppError(403, 'scope', 'restoration requires an isolated data directory');
    const archive = this.read(envId);
    const targetScope = target.getEnvironmentInfo(envId);
    if (!archive || !targetScope || targetScope.isProduction ||
        archive.entry.organization !== targetScope.orgId || archive.entry.product !== targetScope.productId) {
      throw new AppError(403, 'scope', 'restore scope mismatch');
    }
    if (!Number.isSafeInteger(expectedThrough) || expectedThrough < archive.capturedAt) throw new AppError(422, 'invalid', 'invalid restore boundary');
    const db = target.environment(envId);
    if (version(db) !== archive.schema) throw new AppError(409, 'version', 'archive schema must match isolated target');
    return db.transaction(() => {
      if (db.get('SELECT id FROM pages LIMIT 1')) throw new AppError(409, 'conflict', 'isolated target is not empty');
      const names = tableNames(db);
      if (names.length !== Object.keys(archive.tables).length || !names.every((name) => Array.isArray(archive.tables[name]))) {
        throw new Error('archive schema inventory mismatch');
      }
      db.exec('PRAGMA defer_foreign_keys=ON');
      const triggers = db.all<{ name: string; sql: string }>("SELECT name,sql FROM sqlite_schema WHERE type='trigger'");
      for (const trigger of triggers) db.exec(`DROP TRIGGER ${identifier(trigger.name)}`);
      for (const name of names) {
        const table = identifier(name);
        db.run(`DELETE FROM ${table}`);
        const fields = db.all<{ name: string }>(`PRAGMA table_info(${table})`).map((item) => item.name);
        const sql = `INSERT INTO ${table} (${fields.map(identifier).join(',')}) VALUES (${fields.map(() => '?').join(',')})`;
        for (const row of archive.tables[name]!) {
          if (fields.some((field) => !Object.hasOwn(row, field))) throw new Error('archive columns mismatch');
          db.run(sql, fields.map((field) => row[field] ?? null));
        }
      }
      for (const trigger of triggers) db.exec(trigger.sql);
      const now = target.config.clock();
      const contactsHeld = db.run('UPDATE subscriptions SET active=0,contact_cipher=NULL,revoked_at=?,purge_at=? WHERE active=1 OR contact_cipher IS NOT NULL', [now, now]).changes;
      db.run('UPDATE consent_generations SET revoked_at=? WHERE revoked_at IS NULL', [now]);
      db.run('DELETE FROM verification_challenges');
      db.run("UPDATE send_authority SET enabled=0,version=version+1,hold_reason='restore',updated_at=? WHERE id=1", [now]);
      db.run("UPDATE delivery_intents SET state='uncertain',reason='restored-handoff' WHERE state='dispatching'");
      db.run("UPDATE delivery_intents SET state='cancelled',reason='reverify-consent' WHERE state='pending'");
      if (db.get('PRAGMA foreign_key_check')) throw new Error('restored environment relations did not verify');
      return { revision: archive.revision, missingMs: expectedThrough - archive.capturedAt, contactsHeld };
    });
  }

  retain(envId: string): { observations: number; minutes: number; delivery: number } {
    const db = this.source.environment(envId);
    const now = this.source.config.clock();
    const rawCutoff = now - 7 * DAY_MS;
    return db.transaction(() => {
      const archived = this.read(envId);
      if (!archived || archived.capturedAt < now - DAY_MS) throw new AppError(409, 'conflict', 'a recent verified archive is required');
      const observations = db.run('DELETE FROM observation_receipts WHERE received<? AND slot<?', [rawCutoff, rawCutoff]).changes;
      const minutes = db.run('DELETE FROM minute_history WHERE slot<?', [rawCutoff]).changes;
      db.run('DELETE FROM evaluated_graphs WHERE slot<?', [rawCutoff]);
      db.run('DELETE FROM revised_dirty WHERE slot<?', [rawCutoff]);
      db.run('DELETE FROM delivery_feedback WHERE received_at<?', [now - 30 * DAY_MS]);
      const delivery = db.run("DELETE FROM delivery_intents WHERE updated_at<? AND state NOT IN ('dispatching','uncertain')", [now - 30 * DAY_MS]).changes;
      db.run('DELETE FROM day_rollups WHERE day<?', [new Date(now - 400 * DAY_MS).toISOString().slice(0, 10)]);
      return { observations, minutes, delivery };
    });
  }
}
