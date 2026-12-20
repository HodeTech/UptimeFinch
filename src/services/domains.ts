import { randomUUID } from 'node:crypto';
import path from 'node:path';
import type { StoreManager } from '../db/stores.ts';
import { canonicalizeHostname } from '../domain/domains.ts';
import { validatePublicStatusV1 } from '../domain/contracts.ts';
import { DAY_MS, formatUtc, parseUtc } from '../domain/time.ts';
import { randomToken, safeEqualText, sha256Hex } from '../lib/crypto.ts';
import { AppError } from '../lib/errors.ts';
import type { AuditService } from './audit.ts';
import { PublishedBindings } from './bindings.ts';
import { BulletinReader } from './bulletin.ts';
import { admitHostname } from './commercial.ts';
import type { Change, Controls } from './controls.ts';
import { isReservedServiceHost, pageFor, utcNow, type PageScope } from './registry.ts';
import type { Projector } from './snapshots.ts';
import type { StaffAccess, StaffSession } from './staff.ts';

interface HostRow {
  id: string;
  env_id: string;
  page_id: string;
  hostname: string;
  generation: number;
  state: string;
  proof_token_hash: string | null;
  proof_expires_at: string | null;
  proof_verified_at: string | null;
  cert_expires_at: string | null;
  fallback_url: string | null;
  activated_at: string | null;
}

export interface SyntheticProof {
  a: string;
  b: string;
}

export class Domains {
  private readonly directory: PublishedBindings;

  constructor(private readonly stores: StoreManager, private readonly staff: StaffAccess, private readonly controls: Controls,
    private readonly audit: AuditService, private readonly projector: Projector) {
    this.directory = new PublishedBindings(stores.config.publicBindingsDir, stores.config.clock);
  }

  private get registry() { return this.stores.registry; }
  private get now() { return Math.floor(this.stores.config.clock() / 1_000) * 1_000; }

  private row(scope: PageScope, id: string): HostRow {
    const page = pageFor(this.stores, scope.envId, scope.pageId);
    if (!page || page.scope.orgId !== scope.orgId || page.scope.productId !== scope.productId) throw new AppError(403, 'scope', 'page unavailable');
    const row = this.registry.get<HostRow>('SELECT * FROM host_bindings WHERE id=? AND env_id=? AND page_id=?', [id, scope.envId, scope.pageId]);
    if (!row) throw new AppError(404, 'missing', 'host unavailable');
    return row;
  }

  reserve(session: StaffSession, scope: PageScope, name: string) {
    const hostname = canonicalizeHostname(name);
    if (!hostname.endsWith('.localhost') || hostname.endsWith('-bulletin.localhost') || isReservedServiceHost(this.stores, hostname)) {
      throw new AppError(422, 'invalid', 'a reserved synthetic hostname is required');
    }
    return this.registry.transaction(() => {
      const page = pageFor(this.stores, scope.envId, scope.pageId);
      if (!page || page.scope.orgId !== scope.orgId || page.scope.productId !== scope.productId) throw new AppError(403, 'scope', 'page unavailable');
      this.staff.requireFresh(session);
      this.staff.requireGrant(session, scope, ['org_admin']);
      admitHostname(this.stores, scope.orgId);
      if (new URL(page.page.fallback_url).hostname === hostname) throw new AppError(409, 'conflict', 'bulletin host is reserved separately');
      const previous = this.registry.get<{ state: string; generation: number; retired_at: string | null; pending_withdrawal: number }>(
        `SELECT h.state,h.generation,h.retired_at,(e.env_id IS NOT NULL AND e.fenced_at IS NULL) AS pending_withdrawal FROM host_bindings h
         LEFT JOIN environment_retirements e ON e.env_id=h.env_id WHERE h.hostname=? ORDER BY h.generation DESC LIMIT 1`, [hostname]);
      if (previous && (previous.state !== 'retired' || previous.pending_withdrawal || !previous.retired_at ||
          this.now < parseUtc(previous.retired_at) + DAY_MS)) {
        throw new AppError(409, 'conflict', 'host unavailable or cooling down');
      }
      const id = `binding-${randomUUID()}`;
      const generation = (previous?.generation ?? 0) + 1;
      const challenge = randomToken();
      const expiresAt = formatUtc(this.now + this.stores.config.hostProofTtlMs);
      this.registry.run(`INSERT INTO host_bindings (id,env_id,page_id,hostname,generation,state,proof_token_hash,proof_expires_at,created_at,public_key,fallback_url)
        VALUES (?,?,?,?,?,'reserved',?,?,?,?,?)`, [id, scope.envId, scope.pageId, hostname, generation,
        sha256Hex(challenge), expiresAt, utcNow(this.stores.config.clock), page.page.key, page.page.fallback_url]);
      this.record(session, scope, id, 'reserve');
      return { id, generation, hostname, challenge, expiresAt };
    });
  }

  prove(session: StaffSession, scope: PageScope, id: string, proof: SyntheticProof): void {
    this.registry.transaction(() => {
      const row = this.row(scope, id);
      this.staff.requireFresh(session);
      this.staff.requireGrant(session, scope, ['org_admin']);
      if (row.state !== 'reserved' || !row.proof_token_hash || !row.proof_expires_at || this.now >= parseUtc(row.proof_expires_at) ||
          ![proof.a, proof.b].every((text) => safeEqualText(sha256Hex(text), row.proof_token_hash!))) {
        throw new AppError(422, 'invalid', 'both current synthetic TXT observations are required');
      }
      this.registry.run(`UPDATE host_bindings SET state='proved',proof_verified_at=?,proof_resolvers_json=? WHERE id=?`,
        [formatUtc(this.now), JSON.stringify(['fixture-resolver-a','fixture-resolver-b']), id]);
      this.record(session, scope, id, 'prove');
    });
  }

  renewChallenge(session: StaffSession, scope: PageScope, id: string) {
    return this.registry.transaction(() => {
      const row = this.row(scope, id);
      this.staff.requireFresh(session);
      this.staff.requireGrant(session, scope, ['org_admin']);
      if (!['reserved', 'proved', 'prepared', 'suspended'].includes(row.state)) {
        throw new AppError(409, 'conflict', 'withdraw the live host before renewing proof');
      }
      const challenge = randomToken();
      const expiresAt = formatUtc(this.now + this.stores.config.hostProofTtlMs);
      this.registry.run(`UPDATE host_bindings SET state='reserved',proof_token_hash=?,proof_expires_at=?,
        proof_verified_at=NULL,proof_resolvers_json=NULL,zone_controlled=0,cert_expires_at=NULL WHERE id=?`, [sha256Hex(challenge), expiresAt, id]);
      this.record(session, scope, id, 'renew-proof');
      return { id, generation: row.generation, hostname: row.hostname, challenge, expiresAt };
    });
  }

  prepare(session: StaffSession, scope: PageScope, id: string, result: { zoneControlled: boolean; hostname: string; expiresAt: string }): void {
    this.registry.transaction(() => {
      const row = this.row(scope, id);
      this.staff.requireFresh(session);
      this.staff.requireGrant(session, scope, ['org_admin']);
      if (row.state !== 'proved' || !row.proof_verified_at || !result.zoneControlled || result.hostname !== row.hostname ||
          parseUtc(result.expiresAt) <= this.now || this.now >= parseUtc(row.proof_verified_at) + this.stores.config.hostReproveMs) {
        throw new AppError(422, 'invalid', 'local certificate and zone proof unavailable');
      }
      this.registry.run("UPDATE host_bindings SET state='prepared',zone_controlled=1,cert_expires_at=? WHERE id=?", [result.expiresAt, id]);
      this.record(session, scope, id, 'prepare');
    });
  }

  change(scope: PageScope, id: string, action: 'activate' | 'retire'): Change {
    const row = this.row(scope, id);
    return { action: `domain.${action}`, targetType: 'host', targetId: id, scope, version: String(row.generation),
      payload: [row.hostname, row.state, row.proof_verified_at, row.cert_expires_at, row.proof_token_hash] };
  }

  activate(session: StaffSession, scope: PageScope, id: string, approval: string): void {
    const change = this.change(scope, id, 'activate');
    this.controls.execute(session, approval, change, () => {
      const row = this.row(scope, id);
      if (row.state !== 'prepared' || !row.cert_expires_at || parseUtc(row.cert_expires_at) <= this.now ||
          !row.proof_verified_at || this.now >= parseUtc(row.proof_verified_at) + this.stores.config.hostReproveMs ||
          JSON.stringify(this.change(scope, id, 'activate').payload) !== JSON.stringify(change.payload)) {
        throw new AppError(412, 'version', 'host proof changed');
      }
      this.requireRoutingOwnership(row);
      if (!row.activated_at) admitHostname(this.stores, scope.orgId, true);
      if (this.registry.get(`SELECT 1 FROM local_provisioning p WHERE p.env_id=? AND NOT EXISTS
        (SELECT 1 FROM host_bindings h WHERE h.env_id=p.env_id AND h.activated_at IS NOT NULL)`, [scope.envId])) {
        const fallback = row.fallback_url ? new URL(row.fallback_url) : undefined;
        const bulletins = new BulletinReader(path.join(this.stores.config.bulletinDir, 'public'), this.stores.config.clock);
        const copy = fallback && fallback.pathname === '/' ? bulletins.copy(fallback.hostname) : undefined;
        if (!copy || copy.withdrawn || parseUtc(copy.nextCheck) <= this.now || new URL(copy.main).hostname !== row.hostname) {
          throw new AppError(409, 'conflict', 'Verify a current independent bulletin for this hostname before publication.');
        }
      }
      try {
        this.registry.run("UPDATE api_credentials SET active=0,generation=generation+1,revoked_at=? WHERE env_id=? AND purpose='fixture' AND active=1",
          [formatUtc(this.now), scope.envId]);
        this.registry.run("UPDATE host_bindings SET state='active',activated_at=? WHERE id=?", [formatUtc(this.now), id]);
        this.projector.publish(scope);
      } catch (error) {
        if (this.directory.owns(row.hostname, { envId: scope.envId, id: row.id, generation: row.generation })) {
          this.directory.withdraw(row.hostname);
        }
        throw error;
      }
    });
  }

  suspend(session: StaffSession, scope: PageScope, id: string): void {
    this.registry.transaction(() => {
      this.staff.requireFresh(session);
      this.staff.requireGrant(session, scope, ['org_admin']);
      const row = this.row(scope, id);
      if (row.state !== 'active') throw new AppError(409, 'conflict', 'only an active host can be suspended');
      this.requireRoutingOwnership(row);
      this.directory.withdraw(row.hostname);
      this.registry.run("UPDATE host_bindings SET state='suspended' WHERE id=?", [id]);
      this.record(session, scope, id, 'suspend');
    });
  }

  retire(session: StaffSession, scope: PageScope, id: string, approval: string): void {
    const change = this.change(scope, id, 'retire');
    this.controls.execute(session, approval, change, () => {
      const row = this.row(scope, id);
      if (row.state !== 'suspended' || JSON.stringify(this.change(scope, id, 'retire').payload) !== JSON.stringify(change.payload)) {
        throw new AppError(412, 'version', 'withdraw host before retirement');
      }
      this.requireRoutingOwnership(row);
      this.directory.withdraw(row.hostname);
      this.registry.run("UPDATE host_bindings SET state='retired',retired_at=?,proof_token_hash=NULL WHERE id=?", [formatUtc(this.now), id]);
    });
  }

  private requireRoutingOwnership(row: HostRow): void {
    if (isReservedServiceHost(this.stores, row.hostname)) throw new AppError(409, 'conflict', 'hostname belongs to a service portal');
    if (!this.directory.owns(row.hostname, { envId: row.env_id, id: row.id, generation: row.generation })) {
      throw new AppError(409, 'conflict', 'published host ownership changed');
    }
  }

  private record(session: StaffSession, scope: PageScope, id: string, action: string): void {
    this.audit.record({ scope, actor: { type: 'staff', id: session.userId }, action: `domain.${action}`,
      targetType: 'host', targetId: id, outcome: 'allowed' }, 'registry');
  }
}

export interface WatchdogResult { vantage: 'a' | 'b'; main: 'fresh' | 'uncertain' | 'unavailable'; fallback: 'readable' | 'unavailable' }

export async function outsideReadback(input: {
  mainHost: string; fallbackHost: string; page: string;
  binding: string;
  clock: () => number;
  a: (host: string, path: string, signal: AbortSignal) => Promise<Response>;
  b: (host: string, path: string, signal: AbortSignal) => Promise<Response>;
}): Promise<WatchdogResult[]> {
  async function bounded<T>(receive: (signal: AbortSignal) => Promise<T>): Promise<T> {
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const controller = new AbortController();
    try {
      return await Promise.race([receive(controller.signal), new Promise<never>((_done, reject) => {
        timeout = setTimeout(() => { controller.abort(); reject(new Error('outside read deadline')); }, 2_000);
      })]);
    } finally { if (timeout) clearTimeout(timeout); }
  }
  async function statusBody(response: Response, signal: AbortSignal): Promise<unknown> {
    const reader = response.body?.getReader();
    if (!reader) throw new Error('outside read has no JSON body');
    const bytes = Buffer.alloc(64 * 1024);
    let size = 0;
    const cancel = () => { void reader.cancel().catch(() => undefined); };
    signal.addEventListener('abort', cancel, { once: true });
    try {
      while (!signal.aborted) {
        const result = await reader.read();
        if (result.done) return JSON.parse(bytes.subarray(0, size).toString('utf8')) as unknown;
        if (size + result.value.length > bytes.length) throw new Error('outside read body exceeds limit');
        bytes.set(result.value, size);
        size += result.value.length;
      }
      throw new Error('outside read aborted');
    } finally {
      signal.removeEventListener('abort', cancel);
      cancel();
      reader.releaseLock();
    }
  }
  return Promise.all((['a','b'] as const).map(async (vantage) => {
    const read = input[vantage];
    const [main, fallback] = await Promise.allSettled([
      bounded((signal) => read(input.mainHost, '/v1/status', signal).then(async (response) => {
        if (!response.ok || response.headers.get('x-uptimefinch-binding') !== input.binding) {
          void response.body?.cancel().catch(() => undefined);
          return 'unavailable' as const;
        }
        const body = validatePublicStatusV1(await statusBody(response, signal));
        if (body.page !== input.page) return 'unavailable' as const;
        return body.stale || body.state === 'unknown' || !body.expires || parseUtc(body.expires) <= input.clock() ? 'uncertain' as const : 'fresh' as const;
      })),
      bounded((signal) => read(input.fallbackHost, '/', signal).then((response) => {
        void response.body?.cancel().catch(() => undefined);
        return response.ok && response.headers.get('x-uptimefinch-bulletin') === input.fallbackHost &&
          response.headers.get('x-uptimefinch-main') === input.mainHost ? 'readable' as const : 'unavailable' as const;
      })),
    ]);
    return { vantage, main: main.status === 'fulfilled' ? main.value : 'unavailable',
      fallback: fallback.status === 'fulfilled' ? fallback.value : 'unavailable' };
  }));
}
