import path from 'node:path';
import type { StoreManager } from '../db/stores.ts';
import { formatUtc } from '../domain/time.ts';
import { AppError } from '../lib/errors.ts';
import type { Archives } from './archive.ts';
import type { LocalMailSink } from './mail.ts';
import type { AuditService } from './audit.ts';
import { PublishedBindings } from './bindings.ts';
import { BulletinReader } from './bulletin.ts';
import type { Change, Controls } from './controls.ts';
import type { Consent } from './consent.ts';
import type { Delivery } from './delivery.ts';
import type { StaffAccess, StaffSession } from './staff.ts';

interface RetirementRow { env_id: string; approval_id: string; retired_at: number; fenced_at: number | null; cleaned_at: number | null; notice_cursor: string | null }
interface Host { hostname: string; id: string; page_id: string; generation: number; state: string; activated_at: string | null; fallback_url: string | null }
interface EnvironmentScope { orgId: string; productId: string; envId: string }

export class Retirement {
  private readonly bindings: PublishedBindings;
  private readonly bulletins: BulletinReader;

  constructor(private readonly stores: StoreManager, private readonly staff: Pick<StaffAccess, 'requireGrant' | 'requireFresh'>, private readonly controls: Pick<Controls, 'execute'>,
    private readonly audit: AuditService, private readonly consent: Consent, private readonly delivery: Delivery,
    private readonly archives: Archives, private readonly mail: LocalMailSink) {
    this.bindings = new PublishedBindings(stores.config.publicBindingsDir, stores.config.clock);
    this.bulletins = new BulletinReader(path.join(stores.config.bulletinDir, 'public'), stores.config.clock);
  }

  private hosts(envId: string): Host[] {
    return this.stores.registry.all<Host>(`SELECT hostname,id,page_id,generation,state,fallback_url,activated_at FROM host_bindings
      WHERE env_id=? ORDER BY hostname,generation`, [envId]);
  }

  private record(envId: string) {
    return this.stores.registry.get<RetirementRow>('SELECT * FROM environment_retirements WHERE env_id=?', [envId]);
  }

  private scope(envId: string): EnvironmentScope {
    const info = this.stores.getEnvironmentInfo(envId);
    if (!info || info.isProduction) throw new AppError(403, 'scope', 'synthetic environment unavailable');
    return { orgId: info.orgId, productId: info.productId, envId };
  }

  inspect(session: StaffSession, envId: string) {
    const scope = this.scope(envId);
    this.staff.requireGrant(session, { orgId: scope.orgId }, ['org_admin']);
    const retirement = this.record(envId);
    return { scope, hosts: this.hosts(envId).filter((host) => host.state !== 'retired'), retiredAt: retirement?.retired_at ?? null,
      publicationWithdrawn: retirement?.fenced_at != null, cleanupComplete: retirement?.cleaned_at != null };
  }

  privacyRequests(session: StaffSession, envId: string) {
    const scope = this.privacyScope(session, envId);
    return this.stores.environment(envId).all<{ id: string; requested_at: number; title_en: string }>(`SELECT r.id,r.requested_at,p.title_en
      FROM privacy_requests r JOIN pages p ON p.id=r.page_id WHERE p.env_id=? AND r.reviewed_at IS NULL
      ORDER BY r.requested_at,r.id LIMIT 30`, [scope.envId]);
  }

  reviewDeletion(session: StaffSession, envId: string, requestId: string, purpose: string): void {
    if (purpose !== 'erasure' && purpose !== 'retention') throw new AppError(422, 'invalid', 'select a review purpose');
    this.stores.registry.transaction(() => {
      const scope = this.privacyScope(session, envId);
      this.staff.requireFresh(session);
      const environment = this.stores.environment(envId);
      environment.transaction(() => {
        const request = environment.get<{ page_id: string }>(`UPDATE privacy_requests SET reviewed_at=?,reviewer_id=?
        WHERE id=? AND reviewed_at IS NULL RETURNING page_id`, [this.stores.config.clock(), session.userId, requestId]);
        if (!request) throw new AppError(404, 'missing', 'deletion request unavailable');
        this.audit.record({ scope: { ...scope, pageId: request.page_id }, actor: { type: 'staff', id: session.userId },
          action: 'retirement.deletion-reviewed', targetType: 'privacy-request', targetId: requestId,
          outcome: 'allowed', detail: { purpose } });
      });
    });
  }

  private privacyScope(session: StaffSession, envId: string): EnvironmentScope {
    const scope = this.scope(envId);
    if (!this.record(envId)) throw new AppError(404, 'missing', 'retirement unavailable');
    this.staff.requireGrant(session, scope, ['privacy_reviewer']);
    return scope;
  }

  change(session: StaffSession, envId: string): Change {
    const { scope, hosts, retiredAt } = this.inspect(session, envId);
    if (retiredAt !== null) throw new AppError(409, 'conflict', 'environment already retired');
    if (!this.stores.getActiveEnvironmentInfo(envId)) throw new AppError(409, 'conflict', 'environment setup is pending');
    const pages = this.stores.environment(envId).all<{ id: string }>('SELECT id FROM pages ORDER BY id');
    return { action: 'environment.retire', targetType: 'environment', targetId: envId, scope, version: 'local-v1',
      payload: [JSON.stringify(pages.map(({ id }) => id)), JSON.stringify(hosts)] };
  }

  apply(session: StaffSession, envId: string, approval: string) {
    const { scope } = this.inspect(session, envId);
    this.staff.requireFresh(session);
    const prior = this.record(envId);
    if (prior && prior.approval_id !== approval) throw new AppError(409, 'conflict', 'environment already retired');
    if (!prior) this.fence(session, scope, approval);
    this.attemptCleanup(envId);
    const state = this.record(envId)!;
    return { retiredAt: state.retired_at, publicationWithdrawn: state.fenced_at !== null, cleanupComplete: state.cleaned_at !== null };
  }

  private fence(session: StaffSession, scope: EnvironmentScope, approval: string): void {
    const { envId } = scope;
    const change = this.change(session, envId);
    this.controls.execute(session, approval, change, () => {
      if (JSON.stringify(this.change(session, envId).payload) !== JSON.stringify(change.payload)) {
        throw new AppError(412, 'version', 'Retirement scope changed. Request approval for the current inventory.');
      }
      const registry = this.stores.registry;
      const db = this.stores.environment(envId);
      const now = Math.floor(this.stores.config.clock() / 1_000) * 1_000;
      const at = formatUtc(now);
      if (db.get("SELECT id FROM delivery_intents WHERE state='dispatching' LIMIT 1")) {
        throw new AppError(409, 'conflict', 'Wait for the current local delivery handoff to finish, then apply this approval again.');
      }
      this.verifyWithdrawal(envId);
      registry.run('INSERT INTO environment_retirements (env_id,approval_id,retired_at) VALUES (?,?,?)', [envId, approval, now]);
      registry.run(`UPDATE host_bindings SET state='retired',retired_at=?,proof_token_hash=NULL,proof_expires_at=NULL,
        proof_verified_at=NULL,proof_resolvers_json=NULL,zone_controlled=0,cert_expires_at=NULL WHERE env_id=? AND state<>'retired'`, [at, envId]);
      registry.run('UPDATE api_credentials SET active=0,generation=generation+1,revoked_at=? WHERE env_id=? AND active=1', [at, envId]);
      registry.run('DELETE FROM customer_manifest_drafts WHERE env_id=?', [envId]);
      registry.run('DELETE FROM local_fixture_receipts WHERE env_id=?', [envId]);
      registry.run('UPDATE role_grants SET active=0,revoked_at=? WHERE org_id=? AND product_id=? AND env_id=? AND active=1',
        [at, scope.orgId, scope.productId, envId]);
      const contacts = db.all<{ id: string; page_id: string; generation: number }>(
        'SELECT id,page_id,generation FROM subscriptions WHERE active=1 OR contact_cipher IS NOT NULL');
      for (const contact of contacts) {
        registry.run('INSERT OR IGNORE INTO consent_removals VALUES (?,?,?,?,?)', [envId, contact.page_id, contact.id, contact.generation, now]);
      }
    });
  }

  private verifyWithdrawal(envId: string): void {
    const hosts = this.hosts(envId);
    for (const host of hosts) {
      if (host.state !== 'retired' && !this.bindings.owns(host.hostname, { ...host, envId })) {
        throw new AppError(409, 'conflict', 'Published host ownership changed. Inspect the active binding before retrying.');
      }
      if (!host.activated_at) continue;
      const fallback = host.fallback_url && new URL(host.fallback_url);
      const copy = fallback && fallback.pathname === '/' && this.bulletins.copy(fallback.hostname);
      if (!copy || !copy.withdrawn || !hosts.some((peer) => peer.page_id === host.page_id && peer.hostname === new URL(copy.main).hostname)) {
        throw new AppError(409, 'conflict', 'Verify the independent withdrawal bulletin for every previously activated page.');
      }
    }
  }

  finishPending(): void {
    const pending = this.stores.registry.all<{ env_id: string }>(`SELECT env_id FROM environment_retirements WHERE cleaned_at IS NULL
      ORDER BY cleanup_attempts,retired_at,env_id LIMIT 10`);
    for (const { env_id } of pending) this.attemptCleanup(env_id);
  }

  private attemptCleanup(envId: string): void {
    try {
      this.stores.registry.run('UPDATE environment_retirements SET cleanup_attempts=cleanup_attempts+1 WHERE env_id=? AND cleaned_at IS NULL', [envId]);
      this.stores.registry.transaction(() => {
        const state = this.record(envId);
        if (!state || state.fenced_at !== null) return;
        this.bindings.closeEnvironment(envId);
        this.archives.fenceRetirement(envId);
        this.stores.registry.run('UPDATE environment_retirements SET fenced_at=? WHERE env_id=? AND fenced_at IS NULL',
          [this.stores.config.clock(), envId]);
      });
      this.stores.registry.transaction(() => this.clean(envId));
    } catch {
      this.audit.record({ scope: { envId }, actor: { type: 'system', id: 'retirement-cleanup' }, action: 'retirement.cleanup-pending',
        targetType: 'environment', targetId: envId, outcome: 'denied' }, 'registry');
    }
  }

  private clean(envId: string): void {
    const state = this.record(envId);
    if (!state || state.fenced_at === null || state.cleaned_at !== null) return;
    const now = this.stores.config.clock();
    const db = this.stores.environment(envId);
    for (const host of this.hosts(envId)) {
      const successor = this.stores.registry.get('SELECT id FROM host_bindings WHERE hostname=? AND generation>? AND state<>?',
        [host.hostname, host.generation, 'retired']);
      if (!successor && this.bindings.owns(host.hostname, { ...host, envId })) this.bindings.withdraw(host.hostname);
    }
    db.transaction(() => {
      this.delivery.hold(envId, 'retired');
      db.run("UPDATE delivery_intents SET state='cancelled',reason='environment-retired',updated_at=? WHERE state='pending'", [now]);
      db.run("UPDATE projection_requests SET status='failed',last_error='environment-retired' WHERE status='pending'");
      db.run('UPDATE pages SET active=0,numeric_public_approved=0 WHERE active=1');
      db.run(`UPDATE consent_generations SET revoked_at=? WHERE revoked_at IS NULL AND subscription_id IN
        (SELECT id FROM subscriptions WHERE active=1 OR contact_cipher IS NOT NULL)`, [state.retired_at]);
      db.run(`UPDATE subscriptions SET active=0,revoked_at=COALESCE(revoked_at,?),purge_at=?,contact_cipher=NULL
        WHERE active=1 OR contact_cipher IS NOT NULL`, [state.retired_at, now]);
      db.run('INSERT OR IGNORE INTO verification_cleanup SELECT id FROM verification_challenges');
      db.run('DELETE FROM verification_challenges');
    });
    this.consent.flushVerification(envId);
    const notices = db.all<{ id: string }>('SELECT id FROM delivery_intents WHERE id>? ORDER BY id LIMIT 100', [state.notice_cursor ?? '']);
    for (const { id } of notices) this.mail.minimize(id);
    if (notices.length) {
      this.stores.registry.run('UPDATE environment_retirements SET notice_cursor=? WHERE env_id=?', [notices.at(-1)!.id, envId]);
    }
    if (notices.length === 100 || db.get('SELECT id FROM verification_cleanup LIMIT 1')) return;
    this.stores.registry.run('UPDATE environment_retirements SET cleaned_at=? WHERE env_id=? AND cleaned_at IS NULL', [now, envId]);
  }
}
