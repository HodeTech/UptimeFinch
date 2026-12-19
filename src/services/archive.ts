import fs from 'node:fs';
import path from 'node:path';
import { gzipSync, gunzipSync } from 'node:zlib';
import type { Database, SqlValue } from '../db/database.ts';
import type { StoreManager } from '../db/stores.ts';
import { envDatabasePath } from '../config.ts';
import { ensureDirectory, safeDataPath } from '../db/stores.ts';
import { DAY_MS } from '../domain/time.ts';
import { atomicFile, fsyncDirectory } from '../lib/atomic-file.ts';
import { decryptText, encryptText, sha256Hex } from '../lib/crypto.ts';
import { AppError } from '../lib/errors.ts';
import { LocalMailSink } from './mail.ts';
import { isContractId } from '../domain/contracts.ts';
import type { Change, Controls } from './controls.ts';
import { pageFor, requestProjection, type PageScope } from './registry.ts';
import type { StaffSession } from './staff.ts';

type Data = Record<string, SqlValue>;
type Tables = Record<string, string>;

interface ArchiveEntry {
  format: 'statustide-env-1' | 'statustide-env-2';
  environment: string;
  organization: string;
  product: string;
  schema: number;
  revision: number;
  capturedAt: number;
  parent: string | null;
  tables: Record<string, string | Data[]>;
}

interface Materialized {
  revision: number;
  capturedAt: number;
  schema: number;
  digest: string;
  entry: ArchiveEntry;
  tables: Tables;
  depth: number;
}

const ARCHIVE_LIMIT = 96 * 1024 * 1024;
const TABLE_LIMIT = 256 * 1024 * 1024;

function pack(rows: Data[]): string {
  const json = JSON.stringify(rows);
  if (Buffer.byteLength(json) > TABLE_LIMIT) throw new Error('archive table exceeds local capacity');
  return gzipSync(json, { level: 3 }).toString('base64');
}

function unpack(packed: string): Data[] {
  const rows = JSON.parse(gunzipSync(Buffer.from(packed, 'base64'), { maxOutputLength: TABLE_LIMIT }).toString('utf8')) as Data[];
  if (!Array.isArray(rows)) throw new Error('invalid archived table');
  return rows;
}

function packEntry(entry: ArchiveEntry): Tables {
  return Object.fromEntries(Object.entries(entry.tables).map(([name, rows]) => [name, typeof rows === 'string' ? rows : pack(rows)]));
}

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
    rows !== previous[name]));
}

export class Archives {
  constructor(private readonly source: StoreManager) {}

  private directory(envId: string) { return safeDataPath(this.source.config.archiveDir, envId); }
  private label(envId: string) { return `statustide/archive/${envId}`; }

  private retirementFile(envId: string) { return path.join(this.directory(envId), 'retired'); }

  fenceRetirement(envId: string): void {
    ensureDirectory(this.directory(envId));
    atomicFile(this.retirementFile(envId), 'retired\n');
  }

  undoRetirementFence(envId: string): void {
    fs.rmSync(this.retirementFile(envId), { force: true });
    if (fs.existsSync(this.directory(envId))) fsyncDirectory(this.directory(envId));
  }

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
      const tables = Object.fromEntries(tableNames(db).map((key) => [key, pack(db.all<Data>(`SELECT * FROM ${identifier(key)} ORDER BY rowid`))]));
      const segment = !!previous && !forceCheckpoint && previous.depth < 23 && previous.schema === schema &&
        Math.floor(previous.capturedAt / DAY_MS) === Math.floor(now / DAY_MS);
      const revision = (previous?.revision ?? 0) + 1;
      const entry: ArchiveEntry = {
        format: 'statustide-env-2', environment: envId, organization: environment.orgId, product: environment.productId,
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
    if ((entry.format !== 'statustide-env-1' && entry.format !== 'statustide-env-2') || entry.environment !== envId || entry.revision !== revision ||
        !Number.isSafeInteger(entry.capturedAt) || !Number.isSafeInteger(entry.schema)) throw new Error('archive identity mismatch');
    return { entry, digest: sha256Hex(json) };
  }

  read(envId: string, selectedRevision?: number): Materialized | undefined {
    let pointer: { revision: number; digest: string };
    try {
      if (selectedRevision !== undefined) {
        if (!Number.isSafeInteger(selectedRevision) || selectedRevision < 1) throw new RangeError('invalid archive revision');
        pointer = { revision: selectedRevision, digest: this.decode(envId, selectedRevision).digest };
      } else pointer = JSON.parse(fs.readFileSync(path.join(this.directory(envId), 'latest.json'), 'utf8')) as typeof pointer;
    }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
      throw error;
    }
    if (!Number.isSafeInteger(pointer.revision) || pointer.revision < 1 || !/^[a-f0-9]{64}$/u.test(pointer.digest)) throw new Error('archive pointer invalid');
    let current = this.decode(envId, pointer.revision);
    if (current.digest !== pointer.digest) throw new Error('archive digest mismatch');
    const latest = current;
    const tables = packEntry(current.entry);
    let depth = 0;
    while (current.entry.parent) {
      depth += 1;
      if (depth > 48 || current.entry.revision <= 1) throw new Error('archive chain exceeds local bound');
      const prior = this.decode(envId, current.entry.revision - 1);
      if (prior.digest !== current.entry.parent || prior.entry.schema !== current.entry.schema ||
          prior.entry.organization !== latest.entry.organization || prior.entry.product !== latest.entry.product ||
          prior.entry.capturedAt > current.entry.capturedAt) throw new Error('archive chain integrity mismatch');
      for (const [name, rows] of Object.entries(packEntry(prior.entry))) if (!Object.hasOwn(tables, name)) tables[name] = rows;
      current = prior;
    }
    return { revision: latest.entry.revision, capturedAt: latest.entry.capturedAt, schema: latest.entry.schema,
      digest: latest.digest, entry: latest.entry, tables, depth };
  }

  restore(envId: string, target: StoreManager, expectedThrough: number, selectedRevision?: number): {
    revision: number; checkpointGapMs: number; contactsHeld: number; restoredWatermark: number | null;
  } {
    if (this.source.registry.get('SELECT 1 FROM environment_retirements WHERE env_id=?', [envId]) ||
        fs.statSync(this.retirementFile(envId), { throwIfNoEntry: false }) || !target.getActiveEnvironmentInfo(envId)) {
      throw new AppError(403, 'scope', 'retired or invalid restore scope');
    }
    const src = envDatabasePath(this.source.config, envId);
    const dest = envDatabasePath(target.config, envId);
    const sourceFile = fs.statSync(src, { throwIfNoEntry: false });
    const targetFile = fs.statSync(dest, { throwIfNoEntry: false });
    if (fs.realpathSync(this.source.config.dataDir) === fs.realpathSync(target.config.dataDir) ||
        (sourceFile && targetFile && sourceFile.dev === targetFile.dev && sourceFile.ino === targetFile.ino)) {
      throw new AppError(403, 'scope', 'restoration requires an isolated data directory');
    }
    const archive = this.read(envId, selectedRevision);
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
      if (names.length !== Object.keys(archive.tables).length || !names.every((name) => typeof archive.tables[name] === 'string')) {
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
        for (const row of unpack(archive.tables[name]!)) {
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
      db.run(`INSERT INTO restore_public_holds SELECT id,?,NULL FROM pages WHERE active=1
        ON CONFLICT(page_id) DO UPDATE SET archive_revision=excluded.archive_revision,reviewed_at=NULL`, [archive.revision]);
      if (db.get('PRAGMA foreign_key_check')) throw new Error('restored environment relations did not verify');
      const cursor = db.get<{ last_slot: number }>('SELECT last_slot FROM evaluator_state WHERE id=1');
      return { revision: archive.revision, checkpointGapMs: expectedThrough - archive.capturedAt, contactsHeld,
        restoredWatermark: cursor ? cursor.last_slot + 60_000 : null };
    });
  }

  audienceChange(scope: PageScope, visibleKeys: readonly string[], revisions: readonly string[]): Change {
    const page = pageFor(this.source, scope.envId, scope.pageId);
    if (!page || page.scope.orgId !== scope.orgId || page.scope.productId !== scope.productId ||
        visibleKeys.length > 50 || !visibleKeys.every(isContractId) || revisions.length > 300 ||
        !revisions.every((entry) => /^[a-z][a-z0-9-]{0,63}:[1-9]\d{0,9}$/u.test(entry))) {
      throw new AppError(422, 'invalid', 'valid restored scope and reviewed disclosure list required');
    }
    const hold = this.source.environment(scope.envId).get<{ archive_revision: number }>(
      'SELECT archive_revision FROM restore_public_holds WHERE page_id=? AND reviewed_at IS NULL', [scope.pageId]);
    if (!hold) throw new AppError(409, 'conflict', 'page has no pending restored audience');
    return { action: 'restore.audience', targetType: 'page', targetId: scope.pageId, scope, version: String(hold.archive_revision),
      payload: [JSON.stringify([...new Set(visibleKeys)].sort()), JSON.stringify([...new Set(revisions)].sort())] };
  }

  reviewAudience(controls: Controls, actor: StaffSession, scope: PageScope, approval: string, keys: readonly string[], revisions: readonly string[]): void {
    const change = this.audienceChange(scope, keys, revisions);
    controls.execute(actor, approval, change, () => {
      const db = this.source.environment(scope.envId);
      db.transaction(() => {
        const approvedKeys = new Set(keys);
        const approvedRevisions = new Set(revisions);
        const now = this.source.config.clock();
        if (db.run(`UPDATE restore_public_holds SET reviewed_at=? WHERE page_id=? AND archive_revision=? AND reviewed_at IS NULL`,
          [now, scope.pageId, Number(change.version)]).changes !== 1) throw new AppError(412, 'version', 'archive review changed');
        for (const item of db.all<{ id: string; public_key: string }>('SELECT id,public_key FROM page_items WHERE page_id=? AND active=1', [scope.pageId])) {
          if (!approvedKeys.has(item.public_key)) db.run('UPDATE page_items SET active=0 WHERE id=?', [item.id]);
        }
        for (const entry of db.all<{ id: string; label: string }>(`SELECT u.id, r.key || ':' || (CASE WHEN u.action='translate' THEN u.source_revision ELSE u.revision END) AS label
          FROM updates u JOIN reports r ON r.id=u.report_id WHERE u.page_id=? AND u.public_visible=1 AND u.masked_at IS NULL`, [scope.pageId])) {
          if (!approvedRevisions.has(entry.label)) db.run('UPDATE updates SET masked_at=created_at WHERE id=?', [entry.id]);
        }
        db.run('UPDATE pages SET numeric_public_approved=0,numeric_granularity=NULL,numeric_approval_version=numeric_approval_version+1 WHERE id=?', [scope.pageId]);
        requestProjection(this.source, scope, 'restored-audience-reviewed');
      });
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
      const mail = new LocalMailSink(this.source.config.mailDir);
      for (const row of db.all<{ id: string }>("SELECT id FROM delivery_intents WHERE updated_at<? AND state IN ('dispatching','uncertain')", [now - 30 * DAY_MS])) {
        mail.minimize(row.id);
      }
      for (const row of db.all<{ id: string }>("SELECT id FROM delivery_intents WHERE updated_at<? AND state NOT IN ('dispatching','uncertain')", [now - 30 * DAY_MS])) {
        mail.remove(row.id);
      }
      const delivery = db.run("DELETE FROM delivery_intents WHERE updated_at<? AND state NOT IN ('dispatching','uncertain')", [now - 30 * DAY_MS]).changes;
      db.run("DELETE FROM case_evidence WHERE case_id IN (SELECT id FROM cases WHERE state='closed' AND closed_at<?)", [now - 90 * DAY_MS]);
      db.run('DELETE FROM audit_events WHERE at<?', [new Date(now - 400 * DAY_MS).toISOString().replace(/\.\d{3}Z$/u, 'Z')]);
      db.run('DELETE FROM day_rollups WHERE day<?', [new Date(now - 400 * DAY_MS).toISOString().slice(0, 10)]);
      this.pruneArchives(envId, archived.revision);
      return { observations, minutes, delivery };
    });
  }

  private pruneArchives(envId: string, head: number): void {
    const directory = this.directory(envId);
    const files = fs.readdirSync(directory).flatMap((name) => {
      const parts = /^archive-(\d+)\.enc$/u.exec(name);
      return parts ? [{ name, revision: Number(parts[1]) }] : [];
    }).filter((entry) => entry.revision <= head).sort((a, b) => b.revision - a.revision);
    const days = new Set<number>();
    let cutoff = 0;
    for (const file of files) {
      const entry = this.decode(envId, file.revision).entry;
      if (entry.parent !== null) continue;
      days.add(Math.floor(entry.capturedAt / DAY_MS));
      if (days.size > 7) break;
      if (days.size === 7) cutoff = file.revision;
    }
    if (cutoff) for (const file of files) {
      if (file.revision < cutoff) fs.rmSync(path.join(directory, file.name));
    }
  }
}
