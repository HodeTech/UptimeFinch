import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { AppConfig } from '../config.ts';
import { envDatabasePath } from '../config.ts';
import { Database, type Migration, type SqlValue } from './database.ts';
import { ENVIRONMENT_MIGRATIONS, REGISTRY_MIGRATIONS } from './migrations.ts';

import { localExtensions } from './local-extensions.ts';

function installedExtensions(db: Database) {
  const tables = new Set(
    db.all<{ name: string }>("SELECT name FROM sqlite_schema WHERE type='table'").map((row) => row.name)
  );
  const scripts = Object.entries(localExtensions)
    .filter(([name]) => tables.has(name))
    .map(([, sql]) => sql);
  if (tables.has('applications') && db.get("SELECT 1 FROM pragma_table_info('applications') WHERE name='touched'"))
    scripts.push('ALTER TABLE applications ADD COLUMN touched INTEGER');
  if (tables.has('inbox') && db.get("SELECT 1 FROM pragma_table_info('inbox') WHERE name='claimed'"))
    scripts.push('ALTER TABLE inbox ADD COLUMN claimed INTEGER');
  return scripts;
}
function localSchema(migrations: readonly Migration[]) {
  const references = new Map<string, string>();
  const schema = (db: Database) =>
    JSON.stringify(
      db.all("SELECT type,name,sql FROM sqlite_schema WHERE name NOT GLOB 'sqlite_*' ORDER BY type,name")
    );
  return (db: Database) => {
    const applied = db.all('SELECT version FROM schema_migrations').length;
    const extensions = migrations === REGISTRY_MIGRATIONS ? installedExtensions(db) : [];
    const key = JSON.stringify([applied, ...extensions]);
    if (!references.has(key)) {
      const reference = new Database(':memory:', migrations.slice(0, applied), () => 0);
      try {
        for (const sql of extensions) reference.exec(sql);
        references.set(key, schema(reference));
      } finally {
        reference.close();
      }
    }
    if (schema(db) !== references.get(key)) throw new Error('unexpected SQLite schema');
  };
}
const registrySchema = localSchema(REGISTRY_MIGRATIONS);
const environmentSchema = localSchema(ENVIRONMENT_MIGRATIONS);

export class MissingEnvironmentError extends Error {
  constructor(envId: string) {
    super(`unknown environment ${envId}`);
    this.name = 'MissingEnvironmentError';
  }
}

export interface EnvironmentInfo {
  id: string;
  productId: string;
  orgId: string;
  name: string;
  isProduction: boolean;
}

/**
 * Holds the narrow restricted registry and one isolated SQLite store per product
 * environment. No SQL crosses stores; duplicate page aliases stay separate.
 */
export class StoreManager {
  readonly config: AppConfig;
  readonly registry: Database;
  private readonly envStores = new Map<string, Database>();

  constructor(config: AppConfig) {
    this.config = config;
    fs.mkdirSync(config.dataDir, { recursive: true, mode: 0o700 });
    this.registry = new Database(config.registryDbPath, REGISTRY_MIGRATIONS, config.clock, registrySchema);
  }

  environment(envId: string): Database {
    const existing = this.envStores.get(envId);
    if (!this.getEnvironmentInfo(envId)) throw new MissingEnvironmentError(envId);
    if (existing) return existing;
    const filePath = envDatabasePath(this.config, envId);
    if (!fs.existsSync(filePath) && this.registry.get('SELECT 1 FROM local_provisioning WHERE env_id=? AND ready_at IS NOT NULL', [envId])) {
      throw new MissingEnvironmentError(envId);
    }
    const db = new Database(filePath, ENVIRONMENT_MIGRATIONS, this.config.clock, environmentSchema);
    this.envStores.set(envId, db);
    return db;
  }

  /** Read scoped capacity data without acquiring a neighboring writer or running migrations. */
  readEnvironment<T>(envId: string, query: string, params: readonly SqlValue[] = []): T[] {
    const existing = this.envStores.get(envId);
    if (existing) return existing.all<T>(query, params);
    const db = new DatabaseSync(envDatabasePath(this.config, envId), { readOnly: true });
    try { db.exec('PRAGMA busy_timeout=5000'); return db.prepare(query).all(...params) as T[]; }
    finally { db.close(); }
  }

  getEnvironmentInfo(envId: string): EnvironmentInfo | undefined {
    return this.environmentInfo(envId, false);
  }

  private environmentInfo(envId: string, activeOnly: boolean): EnvironmentInfo | undefined {
    const row = this.registry.get<{
      id: string;
      product_id: string;
      org_id: string;
      name: string;
      is_production: number;
    }>(
      `SELECT e.id, e.product_id, p.org_id, e.name, e.is_production
       FROM environments e JOIN products p ON p.id = e.product_id
       WHERE e.id = ? ${activeOnly ? `AND NOT EXISTS (SELECT 1 FROM environment_retirements WHERE env_id=e.id)
       AND NOT EXISTS (SELECT 1 FROM local_provisioning WHERE env_id=e.id AND ready_at IS NULL)` : ''}`,
      [envId],
    );
    if (!row) return undefined;
    return {
      id: row.id,
      productId: row.product_id,
      orgId: row.org_id,
      name: row.name,
      isProduction: row.is_production === 1,
    };
  }

  listEnvironmentIds(): string[] {
    return this.registry
      .all<{ id: string }>('SELECT id FROM environments ORDER BY id')
      .map((row) => row.id);
  }

  getActiveEnvironmentInfo(envId: string): EnvironmentInfo | undefined {
    return this.environmentInfo(envId, true);
  }

  listActiveEnvironmentIds(): string[] {
    return this.registry.all<{ id: string }>(`SELECT id FROM environments
      WHERE NOT EXISTS (SELECT 1 FROM environment_retirements WHERE env_id=environments.id)
        AND NOT EXISTS (SELECT 1 FROM local_provisioning WHERE env_id=environments.id AND ready_at IS NULL)
      ORDER BY id`).map(({ id }) => id);
  }

  close(): void {
    for (const store of this.envStores.values()) {
      store.close();
    }
    this.envStores.clear();
    this.registry.close();
  }
}

export function environmentStoreExists(config: AppConfig, envId: string): boolean {
  return fs.existsSync(envDatabasePath(config, envId));
}

export function ensureDirectory(directory: string): void {
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
}

export function safeDataPath(baseDir: string, ...segments: string[]): string {
  for (const segment of segments) {
    if (!/^[A-Za-z0-9._-]+$/u.test(segment) || segment === '.' || segment === '..') {
      throw new Error('unsafe path segment');
    }
  }
  return path.join(baseDir, ...segments);
}
