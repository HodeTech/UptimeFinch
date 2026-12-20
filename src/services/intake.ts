import { randomUUID } from 'node:crypto';
import { sign, verify } from 'hono/jwt';
import type { Database } from '../db/database.ts';
import type { StoreManager } from '../db/stores.ts';
import { isContractId, validateObservationV1, type ValidatedObservationV1 } from '../domain/contracts.ts';
import { revisedCutoff } from '../domain/m1/slot.ts';
import { validateGraph } from '../domain/m1/graph.ts';
import { DAY_MS, MINUTE_MS, isMinuteAligned, minuteStartOf } from '../domain/time.ts';
import { deriveKey, sha256Hex } from '../lib/crypto.ts';
import { AppError } from '../lib/errors.ts';
import type { AuditService } from './audit.ts';
import { admitEvidenceSources } from './commercial.ts';
import { unpublishedFixturePage, utcNow, type Scope } from './registry.ts';

export const OBSERVATION_RETENTION_MS = 7 * DAY_MS;
const INGEST_AUDIENCE = 'status-ingest';
const INGEST_ISSUER = 'uptimefinch-local';
const MAX_TOKEN_SECONDS = 900;

type ProducerKind = 'runner' | 'exporter' | 'aggregate';

export interface Registration {
  componentId: string;
  series: string;
  kind: 'probe' | 'traffic';
  region: 'a' | 'b' | 'all';
  producer: string;
  map: string;
  release: string;
  targetRevision: string;
  activeFrom: number;
}

export interface RegistrationRow {
  id: string;
  component_id: string;
  series: string;
  kind: 'probe' | 'traffic';
  region: 'a' | 'b' | 'all';
  producer: string;
  map_key: string;
  release_key: string;
  target_revision: string;
  from_slot: number;
  to_slot: number | null;
}

export interface DependencyEdge { componentId: string; requiresId: string }

interface Credential {
  id: string;
  env_id: string;
  producer: string;
  kind: ProducerKind;
  series_allowlist_json: string;
  origin: string | null;
  generation: number;
  purpose: 'standard' | 'fixture';
}

interface TokenPrincipal {
  id: string;
  generation: number;
  expires: number;
}

function checkedScope(stores: StoreManager, scope: Required<Pick<Scope, 'orgId' | 'productId' | 'envId'>>): void {
  const environment = stores.getActiveEnvironmentInfo(scope.envId);
  if (!environment || environment.orgId !== scope.orgId || environment.productId !== scope.productId) {
    throw new AppError(403, 'scope', 'environment mismatch');
  }
}

export class Intake {
  private readonly key: string;

  constructor(private readonly stores: StoreManager, private readonly audit: AuditService) {
    this.key = deriveKey(stores.config.secret, 'uptimefinch/workload-signature').toString('base64url');
  }

  /** Trusted synthetic fixture/operator path. Transport callers have append-only credentials. */
  register(scope: { orgId: string; productId: string; envId: string }, input: Registration): string {
    return this.registerSet(scope, [input])[0]!;
  }

  setDependencies(scope: { orgId: string; productId: string; envId: string }, activeFrom: number, edges: readonly DependencyEdge[]): void {
    checkedScope(this.stores, scope);
    if (!isMinuteAligned(activeFrom) || activeFrom <= minuteStartOf(this.stores.config.clock()) || edges.length > 2_500) {
      throw new AppError(422, 'invalid', 'dependency map requires a future minute boundary');
    }
    const store = this.stores.environment(scope.envId);
    store.transaction(() => {
      const prior = store.get<{ effective_slot: number }>('SELECT MAX(effective_slot) AS effective_slot FROM dependency_revisions');
      if (prior && activeFrom <= prior.effective_slot) throw new AppError(409, 'conflict', 'dependency revision already reserved');
      const ids = store.all<{ id: string }>("SELECT id FROM components WHERE env_id = ? AND active = 1 AND kind = 'measured'", [scope.envId]).map(({ id }) => id);
      const keys = new Set(ids);
      if (edges.some((edge) => !keys.has(edge.componentId) || !keys.has(edge.requiresId)) ||
          new Set(edges.map((edge) => JSON.stringify([edge.componentId, edge.requiresId]))).size !== edges.length) {
        throw new AppError(422, 'invalid', 'dependency map must name distinct edges within the environment');
      }
      validateGraph(ids.map((key) => ({ key, kind: 'measured', source: { type: 'none' }, dependsOn: edges.filter((edge) => edge.componentId === key).map((edge) => edge.requiresId) })));
      store.run('INSERT INTO dependency_revisions VALUES (?,?)', [activeFrom, JSON.stringify(edges)]);
      this.audit.record({ scope, actor: { type: 'system', id: 'local-registration' }, action: 'intake.dependencies',
        targetType: 'environment', targetId: scope.envId, outcome: 'allowed', detail: { activeFrom } });
    });
  }

  retireSeries(scope: { orgId: string; productId: string; envId: string }, series: string, at: number): void {
    checkedScope(this.stores, scope);
    if (!isContractId(series) || !isMinuteAligned(at) || at <= minuteStartOf(this.stores.config.clock())) {
      throw new AppError(422, 'invalid', 'retirement requires a future minute boundary');
    }
    const db = this.stores.environment(scope.envId);
    db.transaction(() => {
      if (db.get(`SELECT id FROM series_registrations WHERE series = ? AND from_slot >= ?`, [series, at]) ||
          db.get(`SELECT event_id FROM observation_receipts WHERE series = ? AND slot >= ?`, [series, at])) {
        throw new AppError(409, 'conflict', 'planned registration or admitted observations overlap retirement');
      }
      if (db.run(`UPDATE series_registrations SET to_slot = ? WHERE env_id = ? AND series = ? AND to_slot IS NULL`, [at, scope.envId, series]).changes === 0) {
        throw new AppError(404, 'missing', 'active series unavailable');
      }
      this.audit.record({ scope, actor: { type: 'system', id: 'local-registration' }, action: 'intake.retire-series',
        targetType: 'series', targetId: series, outcome: 'allowed', detail: { activeUntil: at } });
    });
  }

  registerSet(scope: { orgId: string; productId: string; envId: string }, inputs: readonly Registration[]): string[] {
    checkedScope(this.stores, scope);
    if (inputs.length === 0 || inputs.length > 100 || new Set(inputs.map(({ series, region }) => `${series}:${region}`)).size !== inputs.length) {
      throw new AppError(422, 'invalid', 'invalid registration set');
    }
    const db = this.stores.environment(scope.envId);
    return this.stores.registry.transaction(() => db.transaction(() => {
      checkedScope(this.stores, scope);
      admitEvidenceSources(this.stores, scope.orgId, scope.envId, inputs);
      for (const input of inputs) this.closePriorRegistration(db, scope.envId, input);
      return inputs.map((input) => {
        const { componentId, series, kind, region, producer, map, release, targetRevision, activeFrom } = input;
        if (kind === 'probe' && db.get(`SELECT 1 FROM series_registrations
          WHERE series = ? AND (kind <> 'probe' OR component_id <> ?)`, [series, componentId])) {
          throw new AppError(409, 'conflict', 'voting series already names a different component');
        }
        if (db.get(`SELECT id FROM series_registrations WHERE component_id = ? AND (to_slot IS NULL OR to_slot > ?)
          AND (series <> ? OR kind <> ? OR target_revision <> ? OR region = ? OR kind = 'traffic')`,
        [componentId, activeFrom, series, kind, targetRevision, region])) {
          throw new AppError(409, 'conflict', 'component already has an overlapping evidence source');
        }
        const id = `series-${randomUUID()}`;
        db.run(`INSERT INTO series_registrations (id,env_id,component_id,series,kind,region,producer,map_key,release_key,target_revision,from_slot)
          VALUES (?,?,?,?,?,?,?,?,?,?,?)`, [id, scope.envId, componentId, series, kind, region, producer, map, release, targetRevision, activeFrom]);
        this.audit.record({ scope, actor: { type: 'system', id: 'local-registration' }, action: 'intake.register',
          targetType: 'series', targetId: id, outcome: 'allowed' });
        return id;
      });
    }, false));
  }

  private closePriorRegistration(db: Database, envId: string, input: Registration): void {
    const { componentId, series, kind, region, producer, map, release, targetRevision, activeFrom } = input;
    if (![componentId, series, producer, map, release, targetRevision].every(isContractId) ||
        !isMinuteAligned(activeFrom) || activeFrom < minuteStartOf(this.stores.config.clock()) + MINUTE_MS ||
        !['a', 'b', 'all'].includes(region) ||
        !['probe', 'traffic'].includes(kind) || (kind === 'probe' && region === 'all')) {
      throw new AppError(422, 'invalid', 'invalid registration');
    }
    if (!db.get('SELECT id FROM components WHERE id = ? AND env_id = ? AND kind = ? AND active = 1',
      [componentId, envId, 'measured'])) throw new AppError(403, 'scope', 'component unavailable');
    const previous = db.get<RegistrationRow>(`SELECT * FROM series_registrations WHERE series = ? AND region = ?
      ORDER BY from_slot DESC LIMIT 1`, [series, region]);
    if (previous && (previous.from_slot >= activeFrom || previous.component_id !== componentId || previous.kind !== kind)) {
      throw new AppError(409, 'conflict', 'registration already reserved');
    }
    const evaluated = db.get<{ last_slot: number }>('SELECT last_slot FROM evaluator_state WHERE id = 1');
    if (evaluated && activeFrom <= evaluated.last_slot) throw new AppError(409, 'conflict', 'slot already finalized');
    if (previous?.to_slot === null) {
      if (db.get('SELECT 1 FROM observation_receipts WHERE registration_id = ? AND slot >= ? LIMIT 1', [previous.id, activeFrom])) {
        throw new AppError(409, 'conflict', 'registration already admitted evidence for the requested window');
      }
      db.run('UPDATE series_registrations SET to_slot = ? WHERE id = ?', [activeFrom, previous.id]);
    }
  }

  credential(scope: { orgId: string; productId: string; envId: string }, input: {
    producer: string; kind: ProducerKind; series: readonly string[]; origin?: string; purpose?: 'fixture';
  }): string {
    checkedScope(this.stores, scope);
    const { producer, kind, series, origin } = input;
    if (!isContractId(producer) || series.length === 0 || series.length > 100 || !series.every(isContractId) ||
        new Set(series).size !== series.length) throw new AppError(422, 'invalid', 'invalid workload grant');
    const db = this.stores.registry;
    return db.transaction(() => {
      checkedScope(this.stores, scope);
      if (input.purpose === 'fixture' && (origin !== undefined || !unpublishedFixturePage(this.stores, scope.envId))) {
        throw new AppError(403, 'scope', 'private fixture authority unavailable');
      }
      const id = `workload-${randomUUID()}`;
      const row = db.get<{ id: string }>(`INSERT INTO api_credentials (id,env_id,producer,kind,series_allowlist_json,origin,created_at,purpose)
        VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(env_id,producer) DO UPDATE SET kind=excluded.kind,
        series_allowlist_json=excluded.series_allowlist_json, origin=excluded.origin, active=1, revoked_at=NULL, generation=generation+1,
        purpose=excluded.purpose WHERE api_credentials.purpose=excluded.purpose OR
          (api_credentials.purpose='fixture' AND api_credentials.active=0 AND excluded.purpose='standard')
        RETURNING id`, [id, scope.envId, producer, kind, JSON.stringify(series), origin ?? null, utcNow(this.stores.config.clock), input.purpose ?? 'standard']);
      if (!row) throw new AppError(409, 'conflict', 'workload purpose conflicts with existing authority');
      this.audit.record({ scope, actor: { type: 'system', id: 'local-registration' }, action: 'intake.credential',
        targetType: 'credential', targetId: row.id, outcome: 'allowed' }, 'registry');
      return row.id;
    });
  }

  revoke(credentialId: string): void {
    const db = this.stores.registry;
    db.transaction(() => {
      const row = db.get<{ env_id: string }>('SELECT env_id FROM api_credentials WHERE id = ?', [credentialId]);
      if (!row) return;
      db.run('UPDATE api_credentials SET active = 0, generation = generation + 1, revoked_at = ? WHERE id = ?',
        [utcNow(this.stores.config.clock), credentialId]);
      this.audit.record({ scope: { envId: row.env_id }, actor: { type: 'system', id: 'local-registration' },
        action: 'intake.credential-revoked', targetType: 'credential', targetId: credentialId, outcome: 'allowed' }, 'registry');
    });
  }

  async token(id: string, ttlSeconds = MAX_TOKEN_SECONDS): Promise<string> {
    const credential = this.stores.registry.get<Credential>('SELECT * FROM api_credentials WHERE id = ? AND active = 1', [id]);
    if (!credential || !Number.isInteger(ttlSeconds) || ttlSeconds < 1 || ttlSeconds > MAX_TOKEN_SECONDS) {
      throw new AppError(403, 'scope', 'active bounded workload grant required');
    }
    const issued = Math.floor(this.stores.config.clock() / 1_000);
    return await sign({ sub: id, gen: credential.generation, iat: issued, exp: issued + ttlSeconds,
      aud: INGEST_AUDIENCE, iss: INGEST_ISSUER }, this.key, 'HS256');
  }

  async authenticate(header: string | undefined): Promise<TokenPrincipal> {
    const token = /^Bearer ([\w.-]{1,2048})$/iu.exec(header ?? '')?.[1];
    if (!token) throw new AppError(401, 'auth', 'workload authentication required');
    try {
      const claims = await verify(token, this.key, { alg: 'HS256', iss: INGEST_ISSUER, aud: INGEST_AUDIENCE,
        exp: false, iat: false, nbf: false, typ: 'JWT' });
      const { exp, iat, gen, sub } = claims;
      const now = Math.floor(this.stores.config.clock() / 1_000);
      if (claims.iss !== INGEST_ISSUER || claims.aud !== INGEST_AUDIENCE || claims.nbf !== undefined ||
          !isContractId(sub) || typeof exp !== 'number' || typeof iat !== 'number' || typeof gen !== 'number' ||
          !Number.isSafeInteger(exp) || !Number.isSafeInteger(iat) || !Number.isSafeInteger(gen) || gen < 1 ||
          iat > now || exp <= now || exp <= iat || exp - iat > MAX_TOKEN_SECONDS) throw new Error('invalid token claims');
      return { id: sub, generation: gen, expires: exp * 1_000 };
    } catch {
      throw new AppError(401, 'auth', 'workload authentication failed');
    }
  }

  async submit(principal: TokenPrincipal, intent: string | undefined, readBody: () => Promise<unknown>, origin?: string, verifiedProducer?: string): Promise<{ id: string; state: 'stored' | 'duplicate' }> {
    let auditScope: Scope | undefined;
    try {
      const credential = this.currentCredential(principal, origin, verifiedProducer);
      const info = this.stores.getEnvironmentInfo(credential.env_id);
      if (!info) throw new AppError(401, 'auth', 'workload scope unavailable');
      auditScope = { orgId: info.orgId, productId: info.productId, envId: info.id };
      const db = this.stores.environment(info.id);
      db.transaction(() => this.countAttempt(db, credential.id, this.stores.config.clock()), false);
      const raw = await readBody();
      const event = validateObservationV1(raw);
      return this.stores.registry.transaction(() => {
        const active = this.currentCredential(principal, origin, verifiedProducer);
        if (event.id !== intent) throw new AppError(422, 'invalid', 'idempotency key must match observation ID');
        if (event.producer !== active.producer ||
            (active.kind === 'runner') !== (event.kind === 'probe') ||
            !(JSON.parse(active.series_allowlist_json) as string[]).includes(event.series)) {
          throw new AppError(403, 'scope', 'observation outside workload grant');
        }
        const received = this.stores.config.clock();
        if (received >= principal.expires) throw new AppError(401, 'auth', 'workload grant expired');
        if (active.purpose === 'fixture') return this.commitFixture(db, active.env_id, event, raw, received);
        return db.transaction(() => this.commit(db, event, raw, received), false);
      });
    } catch (error) {
      this.stores.registry.transaction(() => {
        if (error instanceof AppError && error.status === 429) {
          const bucket = Math.floor(this.stores.config.clock() / 300_000);
          const key = `intake-audit:${principal.id}`;
          if (!this.stores.registry.run('INSERT OR IGNORE INTO rate_windows VALUES (?,?,1)', [key, bucket]).changes) return;
          this.stores.registry.run('DELETE FROM rate_windows WHERE scope = ? AND bucket < ?', [key, bucket - 1]);
        }
        this.audit.record({ scope: auditScope ?? {}, actor: { type: 'workload', id: principal.id }, action: 'intake.denied',
          targetType: 'observation', targetId: 'unresolved', outcome: 'denied',
          detail: { code: error instanceof AppError ? error.code : 'invalid' } }, 'registry');
      });
      throw error;
    }
  }

  private currentCredential(principal: TokenPrincipal, origin?: string, verifiedProducer?: string): Credential {
    const credential = this.stores.registry.get<Credential>(
      'SELECT * FROM api_credentials WHERE id = ? AND generation = ? AND active = 1', [principal.id, principal.generation]);
    if (!credential || this.stores.config.clock() >= principal.expires) throw new AppError(401, 'auth', 'workload grant unavailable');
    if (verifiedProducer !== undefined && verifiedProducer !== credential.producer) {
      throw new AppError(403, 'scope', 'authenticated producer mismatch');
    }
    if (credential.origin !== null && origin !== credential.origin) throw new AppError(403, 'scope', 'workload origin mismatch');
    if (credential.purpose === 'fixture' && !unpublishedFixturePage(this.stores, credential.env_id)) {
      throw new AppError(403, 'scope', 'private fixture authority unavailable');
    }
    return credential;
  }

  private commitFixture(db: Database, envId: string, event: ValidatedObservationV1, raw: unknown, received: number) {
    const pageId = unpublishedFixturePage(this.stores, envId);
    if (!pageId) throw new AppError(403, 'scope', 'private fixture authority unavailable');
    const registry = this.stores.registry;
    const digest = sha256Hex(JSON.stringify(event));
    const prior = registry.get<{ digest: string }>('SELECT digest FROM local_fixture_receipts WHERE env_id=? AND producer=? AND event_id=?',
      [envId, event.producer, event.id]);
    if (prior) {
      if (digest !== prior.digest) throw new AppError(409, 'conflict', 'fixture event ID reused with different content');
      return { id: event.id, state: 'duplicate' as const };
    }
    validateObservationV1(raw, { nowMs: received });
    const registration = this.registrationFor(db, event);
    const marker = db.get<{ active_from: number }>(`SELECT json_extract(detail_json,'$.activeFrom') AS active_from FROM audit_events
      WHERE env_id=? AND page_id=? AND action='setup.synthetic-evidence-map' LIMIT 1`, [envId, pageId]);
    if (event.revision !== 1 || event.startAt !== marker?.active_from || event.startAt !== registration.from_slot ||
        received < event.startAt + MINUTE_MS || received - event.startAt > OBSERVATION_RETENTION_MS) {
      throw new AppError(422, 'expired', 'fixture evidence must use the first registered minute');
    }
    if (!registry.run('INSERT OR IGNORE INTO local_fixture_receipts VALUES (?,?,?,?,?,?,?,?)',
      [envId, pageId, registration.id, event.producer, event.id, event.startAt, received, digest]).changes) {
      throw new AppError(409, 'conflict', 'fixture receipt already exists for this scope');
    }
    return { id: event.id, state: 'stored' as const };
  }

  private registrationFor(db: Database, event: ValidatedObservationV1): RegistrationRow {
    const registration = db.get<RegistrationRow>(`SELECT * FROM series_registrations WHERE series = ? AND region = ?
      AND from_slot <= ? AND (to_slot IS NULL OR to_slot > ?) ORDER BY from_slot DESC LIMIT 1`,
    [event.series, event.region, event.startAt, event.startAt]);
    if (!registration || event.kind !== registration.kind || event.producer !== registration.producer) {
      throw new AppError(403, 'scope', 'series registration mismatch');
    }
    if (event.map !== registration.map_key || event.release !== registration.release_key) {
      throw new AppError(422, 'map', 'mapping or release mismatch for slot');
    }
    return registration;
  }

  private countAttempt(db: Database, id: string, now: number): void {
    db.run('DELETE FROM intake_attempts WHERE credential_id = ? AND attempted_at <= ?', [id, now - 60_000]);
    const result = db.get<{ minute: number; burst: number; oldest: number | null; oldest_burst: number | null }>(`
      SELECT COUNT(*) AS minute, SUM(CASE WHEN attempted_at > ? THEN 1 ELSE 0 END) AS burst, MIN(attempted_at) AS oldest,
      MIN(CASE WHEN attempted_at > ? THEN attempted_at END) AS oldest_burst FROM intake_attempts WHERE credential_id = ?`,
    [now - 10_000, now - 10_000, id]);
    if (result && (result.minute >= 120 || result.burst >= 60)) {
      const nextMinute = result.minute >= 120 ? (result.oldest ?? now) + 60_000 : now;
      const nextBurst = result.burst >= 60 ? (result.oldest_burst ?? now) + 10_000 : now;
      throw new AppError(429, 'throttled', 'workload rate exceeded', {
        retryAfterSeconds: Math.max(1, Math.ceil((Math.max(nextMinute, nextBurst) - now) / 1_000)),
      });
    }
    db.run('INSERT INTO intake_attempts VALUES (?,?)', [id, now]);
  }

  private commit(db: Database, event: ValidatedObservationV1, raw: unknown, now: number) {
    const validatedJson = JSON.stringify(event);
    const digest = sha256Hex(validatedJson);
    const prior = db.get<{ digest: string; received: number }>('SELECT digest,received FROM observation_receipts WHERE producer = ? AND event_id = ?',
      [event.producer, event.id]);
    if (prior && now - prior.received <= OBSERVATION_RETENTION_MS) {
      if (digest !== prior.digest) throw new AppError(409, 'conflict', 'event ID reused with different content');
      return { id: event.id, state: 'duplicate' as const };
    }
    validateObservationV1(raw, { nowMs: now });
    if (now > revisedCutoff(event.startAt)) throw new AppError(422, 'expired', 'observation is too old');
    const registration = this.registrationFor(db, event);
    if (db.get('SELECT 1 FROM observation_receipts WHERE series = ? AND region = ? AND slot = ? AND revision = ?',
      [event.series, event.region, event.startAt, event.revision])) throw new AppError(409, 'conflict', 'slot revision already stored');
    if (event.revision > 1) {
      const previous = db.get<{ producer: string; event_id: string }>(`SELECT producer,event_id FROM observation_receipts
        WHERE series = ? AND region = ? AND slot = ? AND revision = ?`,
      [event.series, event.region, event.startAt, event.revision - 1]);
      if (!previous || previous.event_id !== event.replaces || previous.producer !== event.producer) {
        throw new AppError(409, 'predecessor', 'authorized predecessor must arrive first');
      }
    }
    if (prior) db.run('DELETE FROM observation_receipts WHERE producer = ? AND event_id = ?', [event.producer, event.id]);
    db.run('INSERT INTO observation_receipts VALUES (?,?,?,?,?,?,?,?,?,?)',
      [event.producer, event.id, event.series, event.region, event.startAt, event.revision, registration.id, now, digest, validatedJson]);
    db.run('INSERT OR IGNORE INTO revised_dirty VALUES (?)', [event.startAt]);
    return { id: event.id, state: 'stored' as const };
  }
}
