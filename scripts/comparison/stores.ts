import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { accessSync, constants, statSync, mkdtempSync, rmSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import { Miniflare } from 'miniflare';
import { Kysely, PostgresDialect } from 'kysely';
import { Pool, type PoolConfig } from 'pg';

export const databases = ['registry', 'history', 'north', 'south', 'restore'] as const;
type Name = (typeof databases)[number];
export type Statement = [string, ...(string | number)[]];
type Row = Record<string, unknown>;
export type Batch = (sql: Statement[], scope?: string) => Promise<Row[][]>;
function scoped(name: Name, run: Batch): Batch {
  return async (sql, scope) => {
    if (name === 'north' || name === 'south') assert.equal(scope, name, 'incorrect database binding');
    return run(sql, scope);
  };
}
export interface Stores {
  recovering?: true;
  db: (name: Name) => Batch;
  // Schema changes only. Never supply fixture identities as schema input.
  migrate: (name: Name, statements: string[]) => Promise<void>;
  isolation: () => Promise<void>;
  close: () => Promise<void>;
}

// Same protocol and logical scopes as the emulator. One local writer per SQLite file.
export function sqlite(): Stores {
  const root = mkdtempSync(tmpdir() + '/uf-comparison-');
  const open = new Map<Name, DatabaseSync>();
  const db =
    (name: Name): Batch =>
    async (statements) => {
      let connection = open.get(name);
      if (!connection) {
        connection = new DatabaseSync(root + '/' + name + '.sqlite');
        open.set(name, connection);
        connection.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON');
      }
      const writer = connection;
      writer.exec('BEGIN IMMEDIATE');
      try {
        const result = statements.map(([query, ...args]) =>
          writer
            .prepare(query)
            .all(...args)
            .map((row) => ({ ...row }))
        );
        writer.exec('COMMIT');
        return result;
      } catch (error) {
        writer.exec('ROLLBACK');
        throw error;
      }
    };
  return {
    db: (name) => scoped(name, db(name)),
    migrate: async (name, sql) => {
      await db(name)(sql.map((s) => [s]));
    },
    isolation: async () => {
      assert.deepEqual(await db('north')([['SELECT * FROM editions WHERE tenant = ?', 'south']]), [[]]);
    },
    close: async () => {
      for (const connection of open.values()) connection.close();
      rmSync(root, { recursive: true, force: true });
    },
  };
}

export function edge(): Stores {
  const worker = new Miniflare({
    host: '127.0.0.1',
    port: 0,
    enableDevRegistry: false,
    telemetry: { enabled: false },
    workers: [
      {
        config: {
          name: 'comparison',
          compatibilityDate: '2026-10-01',
          manifest: {
            mainModule: 'index.mjs',
            modules: {
              'index.mjs': {
                type: 'esm',
                contents: 'export default { fetch(){ return new Response(null,{status:404}) } }',
              },
            },
          },
          env: Object.fromEntries(databases.map((id) => [id, { type: 'd1' as const, id }])),
        },
      },
    ],
  });
  const stores = new Map<Name, ReturnType<Miniflare['getD1Database']>>();
  const db =
    (name: Name): Batch =>
    async (statements) => {
      if (!stores.has(name)) stores.set(name, worker.getD1Database(name, 'comparison'));
      const store = await stores.get(name)!;
      const queries = statements.map(([sql, ...args]) => {
        const q = store.prepare(sql);
        return args.length ? q.bind(...args) : q;
      });
      return (await store.batch<Row>(queries)).map((r) => r.results);
    };
  return {
    db: (name) => scoped(name, db(name)),
    migrate: async (name, sql) => {
      await db(name)(sql.map((s) => [s]));
    },
    isolation: async () => {
      // D1 has no RLS. Tenant filters belong to the adapter, physical bindings to operating stores.
      const [rows] = await db('north')([['SELECT * FROM editions WHERE tenant = ?', 'south']]);
      assert.deepEqual(rows, []);
    },
    close: () => worker.dispose(),
  };
}

function dockerExecutable() {
  const locations =
    process.platform === 'darwin'
      ? ['/usr/local/bin/docker', '/opt/homebrew/bin/docker', '/Applications/Docker.app/Contents/Resources/bin/docker']
      : ['/usr/bin/docker', '/usr/local/bin/docker', '/snap/bin/docker'];
  for (const location of locations) {
    try {
      accessSync(location, constants.X_OK);
      if (statSync(location).isFile()) return location;
    } catch {
      // Continue through the fixed installation paths without consulting PATH.
    }
  }
  throw new Error('Docker CLI not found. See docs/runbooks/production-comparison.md');
}

// Reject remote daemons and pin the endpoint for launch, port lookup and cleanup.
function localDocker(password: string) {
  const docker = dockerExecutable();
  const socket =
    process.env.DOCKER_HOST ||
    execFileSync(docker, ['context', 'inspect', '--format', '{{.Endpoints.docker.Host}}'], {
      encoding: 'utf8',
    }).trim();
  assert.ok(socket.startsWith('unix:///'), 'a local Docker socket is required');
  const env: NodeJS.ProcessEnv = { ...process.env, POSTGRES_PASSWORD: password };
  delete env.DOCKER_CONTEXT;
  return (...args: string[]) =>
    execFileSync(docker, ['--host', socket, ...args], { encoding: 'utf8', timeout: 90000, env }).trim();
}

export async function postgres(): Promise<Stores> {
  const password = randomBytes(24).toString('hex');
  const docker = localDocker(password);
  const id = 'uptimefinch-compare-' + randomBytes(10).toString('hex');
  let launched = false;
  const stop = () => {
    if (!launched) return;
    docker('rm', '-f', id);
  };
  const interrupted = () => {
    try {
      stop();
    } finally {
      process.exit(1);
    }
  };
  const pools: Pool[] = [];
  const close = async () => {
    try {
      await Promise.all(pools.map((p) => p.end()));
    } finally {
      process.off('SIGTERM', interrupted);
      process.off('SIGINT', interrupted);
      stop();
    }
  };
  process.once('SIGTERM', interrupted);
  process.once('SIGINT', interrupted);
  try {
    docker(
      'run',
      '--name',
      id,
      '--rm',
      '-d',
      '--publish',
      '127.0.0.1::5432',
      '--env',
      'POSTGRES_PASSWORD',
      'postgres:18.6@sha256:4ef4dbc939d61acea57712655ddb4b4ab27419c913f94cca0cd57cb3ea3c2280'
    );
    launched = true;
    const config: PoolConfig = {
      host: '127.0.0.1',
      port: Number(docker('port', id, '5432/tcp').split(':')[1]),
      user: 'postgres',
      password,
      database: 'postgres',
      max: 1,
      connectionTimeoutMillis: 5000,
      statement_timeout: 5000,
      ssl: false,
    };
    const pool = (options: PoolConfig) => {
      const p = new Pool({ ...config, ...options });
      pools.push(p);
      return p;
    };
    const root = pool({});
    for (let n = 0; ; n++) {
      try {
        await root.query('SELECT 1');
        break;
      } catch (e) {
        if (n > 80) throw e;
        await wait(250);
      }
    }
    const writers = new Map<Name, Pool>();
    const owners = new Map<Name, Pool>();
    for (const name of databases) {
      // Identifiers are the fixed list above. Passwords contain only hex digits.
      const key = randomBytes(24).toString('hex');
      await root.query(`CREATE DATABASE uf_${name}`);
      await root.query(`CREATE ROLE app_${name} LOGIN PASSWORD '${key}'`);
      await root.query(`REVOKE CONNECT ON DATABASE uf_${name} FROM PUBLIC`);
      await root.query(`GRANT CONNECT ON DATABASE uf_${name} TO app_${name}`);
      owners.set(name, pool({ database: 'uf_' + name }));
      writers.set(
        name,
        pool({ database: 'uf_' + name, user: 'app_' + name, password: key, max: name === 'registry' ? 4 : 1 })
      );
    }
    const run =
      (p: Pool): Batch =>
      async (statements, tenant = '') => {
        const conn = await p.connect();
        let discard = false;
        try {
          await conn.query('BEGIN');
          await conn.query("SELECT set_config('uf.tenant', $1, true)", [tenant]);
          const result: Row[][] = [];
          for (const [sql, ...args] of statements) {
            let n = 0;
            const res = await conn.query<Row>(
              sql.replaceAll('?', () => '$' + ++n),
              args
            );
            result.push(res.rows);
          }
          await conn.query('COMMIT');
          return result;
        } catch (err) {
          try {
            await conn.query('ROLLBACK');
          } catch {
            discard = true;
          }
          throw err;
        } finally {
          conn.release(discard);
        }
      };
    const db = (name: Name) => run(writers.get(name)!);
    return {
      db: (name) => scoped(name, db(name)),
      close,
      migrate: async (name, sql) => {
        const owner = run(owners.get(name)!);
        const scope: Statement[] = [];
        for (const statement of sql) {
          const table = /^CREATE TABLE ([a-z_]+)/u.exec(statement)?.[1];
          if (!table) continue;
          scope.push(
            [`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY`],
            [
              `CREATE POLICY scoped ON ${table} USING (tenant = current_setting('uf.tenant', true))
              WITH CHECK (tenant = current_setting('uf.tenant', true))`,
            ],
            [
              `GRANT SELECT, INSERT${['jobs', 'claims', 'applications'].includes(table) ? ', UPDATE' : ''} ON ${table} TO app_${name}`,
            ]
          );
        }
        await owner([...sql.map((s): Statement => [s]), ...scope]);
      },
      isolation: async () => {
        const batch = db('north'); // A one-connection pool forces reuse.
        assert.equal((await batch([['SELECT * FROM editions']], 'north'))[0]!.length > 0, true);
        await assert.rejects(batch([['INSERT INTO editions VALUES (?, ?, ?)', 'south', 'page', 1]], 'north'), {
          code: '42501',
        });
        for (const scope of ['south', 'north']) {
          assert.deepEqual(await db('registry')([['SELECT tenant FROM applications']], scope), [[{ tenant: scope }]]);
        }
        for (const scope of ['south', '']) assert.deepEqual(await batch([['SELECT * FROM editions']], scope), [[]]);
        assert.deepEqual(
          await batch([["SELECT has_database_privilege(current_user, 'uf_south', 'connect') AS access"]]),
          [[{ access: false }]]
        );
        // Compare generated SQL against a hand-written historical read and claim update.
        const typed = new Kysely<{
          editions: { tenant: string; page: string; revision: number };
          applications: { tenant: string; operation: string; state: string };
        }>({ dialect: new PostgresDialect({ pool: writers.get('north')! }) });
        const generated = typed
          .selectFrom('editions')
          .select('revision')
          .where('tenant', '=', 'north')
          .where('page', '=', 'main')
          .orderBy('revision', 'desc')
          .limit(10)
          .compile();
        const direct = await batch(
          [
            [
              'SELECT revision FROM editions WHERE tenant=? AND page=? ORDER BY revision DESC LIMIT 10',
              'north',
              'main',
            ],
          ],
          'north'
        );
        assert.deepEqual(
          await batch([[generated.sql, ...(generated.parameters as (string | number)[])]], 'north'),
          direct
        );
        const claim = typed
          .updateTable('applications')
          .set({ state: 'ready' })
          .where('operation', '=', 'op-north')
          .where('tenant', '=', 'north')
          .where('state', '=', 'approved')
          .returning('operation')
          .compile();
        const apply: Statement = [claim.sql, ...(claim.parameters as string[])];
        assert.deepEqual(await db('registry')([apply], 'north'), [[]]);
        // The isolated restore database has no north application. Exercise both successful updates there.
        const probe = db('restore');
        const directChange: Statement = [
          "UPDATE applications SET state='ready' WHERE operation=? AND tenant=? AND state='approved' RETURNING operation",
          'op-north',
          'north',
        ];
        const read: Statement = ['SELECT state FROM applications WHERE tenant=?', 'north'];
        const result = await probe(
          [
            ["INSERT INTO applications VALUES (?, ?,1,'approved',1,'one','two')", 'north', 'op-north'],
            directChange,
            read,
            ["UPDATE applications SET state='approved' WHERE tenant=?", 'north'],
            apply,
            read,
            apply,
          ],
          'north'
        );
        assert.deepEqual(result[1], [{ operation: 'op-north' }]);
        assert.deepEqual(result[1], result[4]);
        assert.deepEqual(result[2], result[5]);
        assert.deepEqual(result[6], []);
      },
    };
  } catch (err) {
    await close();
    throw err;
  }
}
