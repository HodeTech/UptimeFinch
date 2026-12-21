import fs from 'node:fs';
import path from 'node:path';
import { gzipSync, gunzipSync } from 'node:zlib';
import type { Database, SqlValue } from '../db/database.ts';
import type { StoreManager } from '../db/stores.ts';
import { envDatabasePath } from '../config.ts';
import { ensureDirectory, safeDataPath } from '../db/stores.ts';
import { DAY_MS, HOUR_MS, MINUTE_MS, formatUtc } from '../domain/time.ts';
import { atomicFile } from '../lib/atomic-file.ts';
import { decryptText, encryptText, sha256Hex } from '../lib/crypto.ts';
import { AppError } from '../lib/errors.ts';
import { AuditService } from './audit.ts';
import { retainConsent } from './consent.ts';
import { closeMaskedMaintenance } from './editorial.ts';
import { SnapshotFiles } from './snapshots.ts';
import { Suppression } from './suppression.ts';
import { cleanNotices, LocalMailSink } from './mail.ts';
import { compareIdentifiers } from '../domain/identifiers.ts';
import { isContractId } from '../domain/contracts.ts';
import type { Change, Controls } from './controls.ts';
import { pageFor, requestProjection, type PageScope } from './registry.ts';
import type { StaffSession } from './staff.ts';

type Data = Record<string, SqlValue>;
type Tables = Record<string, string>;

interface ArchiveEntry {
  format: 'uptimefinch-env-1' | 'uptimefinch-env-2';
  environment: string;
  organization: string;
  product: string;
  schema: number;
  revision: number;
  capturedAt: number;
  parent: string | null;
  senderId?: string;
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

function assertEmptyTarget(target: StoreManager, envId: string, db: Database): void {
  const reject = () => { throw new AppError(409, 'conflict', 'isolated target is not empty'); };
  if (target.listEnvironmentIds().some((id) => id !== envId) || target.registry.get('SELECT 1 FROM host_bindings LIMIT 1') ||
      !target.registry.get("SELECT 1 FROM suppression_anchor WHERE id=1 AND state='new'") ||
      fs.lstatSync(target.config.suppressionDbPath, { throwIfNoEntry: false })) reject();
  const { publicBindingsDir, snapshotDir, mailDir, archiveDir } = target.config;
  for (const directory of [publicBindingsDir, snapshotDir, mailDir, archiveDir]) {
    const stat = fs.lstatSync(directory, { throwIfNoEntry: false });
    if (stat && (!stat.isDirectory() || fs.readdirSync(directory).length)) reject();
  }
  for (const name of tableNames(db)) {
    // Migrations create exactly two default rows.
    if (name === 'send_authority') {
      if (!db.get(`SELECT 1 FROM send_authority WHERE id=1 AND enabled=0 AND version=0
        AND hold_reason='unqualified' AND updated_at=0`)) reject();
    } else if (name === 'dependency_revisions') {
      if (!db.get(`SELECT 1 FROM dependency_revisions WHERE effective_slot=-8640000000000000 AND edges_json='[]'
        AND (SELECT COUNT(*) FROM dependency_revisions)=1`)) reject();
    } else if (db.get(`SELECT 1 FROM ${identifier(name)} LIMIT 1`)) reject();
  }
}

function retainDelivery(db: Database, now: number) {
  db.run('DELETE FROM delivery_feedback WHERE received_at<?', [now - 30 * DAY_MS]);
  db.run(`INSERT INTO notice_cleanup SELECT id,state NOT IN ('dispatching','uncertain') FROM delivery_intents
    WHERE updated_at<? ON CONFLICT(id) DO UPDATE SET remove=MAX(remove,excluded.remove)`, [now - 30 * DAY_MS]);
  return db.run("DELETE FROM delivery_intents WHERE updated_at<? AND state NOT IN ('dispatching','uncertain')", [now - 30 * DAY_MS]).changes;
}

export class Archives {
  constructor(private readonly source: StoreManager) {}

  private directory(envId: string) { return safeDataPath(this.source.config.archiveDir, envId); }
  private label(envId: string) { return `uptimefinch/archive/${envId}`; }

  private retirementFile(envId: string) { return path.join(this.directory(envId), 'retired'); }

  fenceRetirement(envId: string): void {
    ensureDirectory(this.directory(envId));
    const file = this.retirementFile(envId);
    if (!fs.statSync(file, { throwIfNoEntry: false })?.isFile()) atomicFile(file, 'retired\n');
  }

  capture(envId: string, forceCheckpoint = false): { revision: number; capturedAt: number; bytes: number; segment: boolean } {
    const environment = this.source.getEnvironmentInfo(envId);
    if (!environment) throw new AppError(404, 'missing', 'archive environment unavailable');
    const directory = this.directory(envId);
    ensureDirectory(directory);
    const db = this.source.environment(envId);
    const suppression = new Suppression(this.source);
    let senderId: string | undefined;
    try { senderId = suppression.senderId(); }
    catch { /* Capture history during an outage without authorizing later sending. */ }
    finally { suppression.close(); }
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
        format: 'uptimefinch-env-2', environment: envId, organization: environment.orgId, product: environment.productId,
        schema, revision, capturedAt: now, senderId, parent: segment ? previous.digest : null,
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
    if ((entry.format !== 'uptimefinch-env-1' && entry.format !== 'uptimefinch-env-2') || entry.environment !== envId || entry.revision !== revision ||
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
    if (target.config.secret !== this.source.config.secret) throw new AppError(403, 'scope', 'restore identity mismatch');
    return target.registry.transaction(() => db.transaction(() => {
      assertEmptyTarget(target, envId, db);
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
      // A post-checkpoint proof from the source must never name a new enrollment at the target.
      db.run("UPDATE subscriptions SET address_digest='retired:'||id,management_digest=NULL,withdrawal_digest=NULL");
      db.run('UPDATE consent_generations SET revoked_at=? WHERE revoked_at IS NULL', [now]);
      db.run('DELETE FROM verification_challenges');
      db.run('DELETE FROM verification_cleanup');
      db.run('DELETE FROM notice_cleanup');
      target.registry.run("UPDATE suppression_anchor SET state='restore',identity=NULL,sender_id=? WHERE id=1", [archive.entry.senderId ?? null]);
      db.run("UPDATE send_authority SET enabled=0,version=version+1,hold_reason='restore',updated_at=? WHERE id=1", [now]);
      db.run("UPDATE delivery_intents SET state='uncertain',reason='restored-handoff' WHERE state='dispatching'");
      db.run("UPDATE delivery_intents SET state='cancelled',reason='reverify-consent' WHERE state='pending'");
      db.run(`INSERT INTO restore_public_holds SELECT id,?,NULL FROM pages WHERE active=1
        ON CONFLICT(page_id) DO UPDATE SET archive_revision=excluded.archive_revision,reviewed_at=NULL`, [archive.revision]);
      if (db.get('PRAGMA foreign_key_check')) throw new Error('restored environment relations did not verify');
      for (const page of db.all<{ id: string }>('SELECT id FROM pages WHERE active=1')) {
        const directory = safeDataPath(target.config.snapshotDir, envId, page.id);
        ensureDirectory(directory);
        // Only the first successful, reviewed projection can lift this independent reader fence.
        atomicFile(path.join(directory, 'restore-hold'), 'review required\n');
      }
      const cursor = db.get<{ last_slot: number }>('SELECT last_slot FROM evaluator_state WHERE id=1');
      return { revision: archive.revision, checkpointGapMs: expectedThrough - archive.capturedAt, contactsHeld,
        restoredWatermark: cursor ? cursor.last_slot + 60_000 : null };
    }));
  }

  reconcileSuppression(envId: string, target: StoreManager): void {
    const source = this.source.getActiveEnvironmentInfo(envId);
    const restored = target.getActiveEnvironmentInfo(envId);
    if (!source || !restored || restored.isProduction || restored.orgId !== source.orgId || restored.productId !== source.productId ||
        !target.environment(envId).get('SELECT 1 FROM restore_public_holds LIMIT 1')) {
      throw new AppError(403, 'scope', 'restore scope mismatch');
    }
    const suppression = new Suppression(this.source);
    try {
      suppression.reconcileRestore(target, envId);
      new AuditService(target, target.config.clock).record({ scope: { envId }, actor: { type: 'system', id: 'archive' },
        action: 'restore.suppression-reconciled', targetType: 'environment', targetId: envId, outcome: 'allowed' }, 'registry');
    } finally { suppression.close(); }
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
      payload: [JSON.stringify([...new Set(visibleKeys)].sort(compareIdentifiers)), JSON.stringify([...new Set(revisions)].sort(compareIdentifiers))] };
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
        const files = new SnapshotFiles(this.source.config.snapshotDir, this.source.config.clock);
        const entries = db.all<{ id: string; key: string; revision: number; masked_at: string | null; source_revision: number | null }>(
          `SELECT u.id,r.key,u.revision,u.masked_at,u.source_revision FROM updates u JOIN reports r ON r.id=u.report_id
            WHERE u.page_id=? AND u.public_visible=1 ORDER BY u.report_id,u.revision`, [scope.pageId]);
        const accepted = new Set<string>();
        // A pristine restore has no older audience to revoke. Never copy a lifetime of historical
        // masks into the reader's bounded file. Only the filtered first projection can lift its fence.
        files.resetRestoredMasks(scope);
        for (const entry of entries) {
          const label = `${entry.key}:${entry.revision}`;
          if (entry.masked_at === null && approvedRevisions.has(label) &&
              (entry.source_revision === null || accepted.has(`${entry.key}:${entry.source_revision}`))) {
            accepted.add(label);
          } else {
            db.run('UPDATE updates SET masked_at=COALESCE(masked_at,created_at) WHERE id=?', [entry.id]);
          }
        }
        closeMaskedMaintenance(db, scope.pageId, formatUtc(Math.floor(now / 1000) * 1000));
        const gate = db.get<{ numeric_approval_version: number }>(`UPDATE pages SET numeric_public_approved=0,
          numeric_approval_version=numeric_approval_version+1 WHERE id=? RETURNING numeric_approval_version`, [scope.pageId]);
        if (!gate) throw new AppError(409, 'conflict', 'restored page unavailable');
        files.setNumericGate(scope, gate.numeric_approval_version, false);
        requestProjection(this.source, scope, 'restored-audience-reviewed');
      });
    });
  }

  // Retired environments no longer receive scheduled archive captures or active-workspace ticks.
  retainRetired(): void {
    const now = this.source.config.clock();
    for (const { env_id,cleaned_at } of this.source.registry.all<{ env_id: string;cleaned_at:number }>(
      'SELECT env_id,cleaned_at FROM environment_retirements WHERE cleaned_at IS NOT NULL')) {
      if(cleaned_at<=now-7*DAY_MS){
        this.fenceRetirement(env_id);
        const dir=this.directory(env_id);
        fs.rmSync(path.join(dir,'latest.json'),{force:true});
        for(const name of fs.readdirSync(dir)){
          if(/^archive-[0-9]+\.enc$/u.test(name))fs.rmSync(path.join(dir,name),{force:true});
        }
      }
      const db = this.source.environment(env_id);
      db.transaction(() => {
        retainDelivery(db, now);
        retainConsent(db, now);
      });
      cleanNotices(db, new LocalMailSink(this.source.config.mailDir));
    }
  }

  maintain(envId: string, includeRegistry = true): void {
    const now = this.source.config.clock();
    const current = this.read(envId);
    if (!current || now - current.capturedAt >= HOUR_MS) this.capture(envId);
    this.retain(envId, includeRegistry);
  }

  retain(envId: string, includeRegistry = true): { observations: number; minutes: number; delivery: number } {
    const db = this.source.environment(envId);
    const now = this.source.config.clock();
    const rawCutoff = now - 7 * DAY_MS;
    const result = db.transaction(() => {
      const archived = this.read(envId);
      if (!archived || archived.capturedAt < now - DAY_MS) throw new AppError(409, 'conflict', 'a recent verified archive is required');
      const observations = db.run('DELETE FROM observation_receipts WHERE received<? AND slot<?', [rawCutoff, rawCutoff]).changes;
      const minutes = db.run('DELETE FROM minute_history WHERE slot<?', [rawCutoff]).changes;
      db.run('DELETE FROM evaluated_graphs WHERE slot<?', [rawCutoff]);
      db.run('DELETE FROM revised_dirty WHERE slot<?', [rawCutoff]);
      const delivery = retainDelivery(db, now);
      db.run("DELETE FROM case_evidence WHERE case_id IN (SELECT id FROM cases WHERE state='closed' AND closed_at<?)", [now - 90 * DAY_MS]);
      db.run('DELETE FROM audit_events WHERE at<?', [new Date(now - 400 * DAY_MS).toISOString().replace(/\.\d{3}Z$/u, 'Z')]);
      db.run('DELETE FROM day_rollups WHERE day<?', [new Date(now - 400 * DAY_MS).toISOString().slice(0, 10)]);
      const cutoff = new Date(now - 400 * DAY_MS).toISOString().replace(/\.\d{3}Z$/u, 'Z');
      const expiredReports = `SELECT r.id FROM reports r WHERE r.status='closed' AND r.closed_at<?
        AND NOT EXISTS (SELECT 1 FROM updates u WHERE u.report_id=r.id AND u.created_at>=?)
        AND NOT EXISTS (SELECT 1 FROM delivery_intents i WHERE i.report_id=r.id)`;
      db.run(`DELETE FROM recovery_verifications WHERE report_id IN (${expiredReports})`, [cutoff, cutoff]);
      db.run(`DELETE FROM updates WHERE report_id IN (${expiredReports})`, [cutoff, cutoff]);
      db.run(`DELETE FROM reports WHERE id IN (${expiredReports})`, [cutoff, cutoff]);
      db.run('DELETE FROM editorial_commands WHERE created_at<?', [cutoff]);
      db.run('DELETE FROM editorial_attempts WHERE attempted_at<=?', [now - MINUTE_MS]);
      db.run('DELETE FROM dismissal_requests WHERE expires_at<=?', [now]);
      retainConsent(db, now);
      const obsolete = this.obsoleteArchives(envId, archived.revision);
      return { observations, minutes, delivery, obsolete };
    });
    // Decode and validate the full pruning decision before touching files. All removals are retryable.
    for (const file of result.obsolete) fs.rmSync(file, { force: true });
    cleanNotices(db, new LocalMailSink(this.source.config.mailDir));
    if (includeRegistry) new AuditService(this.source, this.source.config.clock).retain();
    return { observations: result.observations, minutes: result.minutes, delivery: result.delivery };
  }

  private obsoleteArchives(envId: string, head: number): string[] {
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
    return files.filter((file) => file.revision < cutoff).map((file) => path.join(directory, file.name));
  }
}
