import path from 'node:path';
import type { StoreManager } from '../db/stores.ts';
import { DAY_MS, formatUtc } from '../domain/time.ts';
import { AppError } from '../lib/errors.ts';
import type { AuditService } from './audit.ts';
import { PublishedBindings } from './bindings.ts';
import { BulletinReader } from './bulletin.ts';
import type { Change, Controls } from './controls.ts';
import type { Consent } from './consent.ts';
import type { Delivery } from './delivery.ts';
import type { StaffAccess, StaffSession } from './staff.ts';

interface RetirementRow { env_id: string; approval_id: string; retired_at: number; cleaned_at: number | null }
interface Host { hostname: string; id: string; page_id: string; generation: number; state: string; fallback_url: string | null }
interface EnvironmentScope { orgId: string; productId: string; envId: string }

export class Retirement {
  private readonly bindings: PublishedBindings;
  private readonly bulletins: BulletinReader;

  constructor(private readonly stores: StoreManager, private readonly staff: StaffAccess, private readonly controls: Controls,
    private readonly audit: AuditService, private readonly consent: Consent, private readonly delivery: Delivery) {
    this.bindings = new PublishedBindings(stores.config.publicBindingsDir, stores.config.clock);
    this.bulletins = new BulletinReader(path.join(stores.config.bulletinDir, 'public'), stores.config.clock);
  }

  private hosts(envId: string): Host[] {
    return this.stores.registry.all<Host>(`SELECT hostname,id,page_id,generation,state,fallback_url FROM host_bindings
      WHERE env_id=? AND state<>'retired' ORDER BY hostname,generation`, [envId]);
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
    return { scope, hosts: this.hosts(envId), retiredAt: this.record(envId)?.retired_at ?? null };
  }

  change(session: StaffSession, envId: string): Change {
    const { scope, hosts, retiredAt } = this.inspect(session, envId);
    if (retiredAt !== null) throw new AppError(409, 'conflict', 'environment already retired');
    const pages = this.stores.environment(envId).all<{ id: string }>('SELECT id FROM pages ORDER BY id');
    return { action: 'environment.retire', targetType: 'environment', targetId: envId, scope, version: 'local-v1',
      payload: [JSON.stringify(pages.map(({ id }) => id)), JSON.stringify(hosts)] };
  }

  apply(session: StaffSession, envId: string, approval: string) {
    const { scope } = this.inspect(session, envId);
    this.staff.requireFresh(session);
    const prior = this.record(envId);
    if (prior && prior.approval_id !== approval) throw new AppError(409, 'conflict', 'environment already retired');
    if (!prior) {
      const change = this.change(session, envId);
      this.controls.execute(session, approval, change, () => {
        if (JSON.stringify(this.change(session, envId).payload) !== JSON.stringify(change.payload)) {
          throw new AppError(412, 'version', 'retirement scope changed');
        }
        const registry = this.stores.registry;
        const db = this.stores.environment(envId);
        const now = Math.floor(this.stores.config.clock() / 1_000) * 1_000;
        const at = formatUtc(now);
        if (db.get("SELECT id FROM delivery_intents WHERE state IN ('dispatching','uncertain') LIMIT 1")) {
          throw new AppError(409, 'conflict', 'reconcile outstanding delivery handoffs before retirement');
        }
        const hosts = this.hosts(envId);
        for (const host of hosts) {
          const published = this.bindings.find(host.hostname);
          if (published && (published.envId !== envId || published.id !== host.id || published.generation !== host.generation)) {
            throw new AppError(409, 'conflict', 'published host ownership changed');
          }
          if (host.state === 'active' && published) {
            const fallback = host.fallback_url && new URL(host.fallback_url);
            const copy = fallback && fallback.pathname === '/' && this.bulletins.copy(fallback.hostname);
            if (!copy || !copy.withdrawn || !hosts.some((peer) => peer.page_id === host.page_id && peer.hostname === new URL(copy.main).hostname)) {
              throw new AppError(409, 'conflict', 'verify the independent withdrawal bulletin for each published page');
            }
          }
        }
        for (const host of hosts) this.bindings.withdraw(host.hostname);
        registry.run('INSERT INTO environment_retirements (env_id,approval_id,retired_at) VALUES (?,?,?)', [envId, approval, now]);
        registry.run(`UPDATE host_bindings SET state='retired',retired_at=?,proof_token_hash=NULL,proof_expires_at=NULL,
          proof_verified_at=NULL,proof_resolvers_json=NULL,zone_controlled=0,cert_expires_at=NULL WHERE env_id=? AND state<>'retired'`, [at, envId]);
        registry.run('UPDATE api_credentials SET active=0,generation=generation+1,revoked_at=? WHERE env_id=? AND active=1', [at, envId]);
        registry.run('UPDATE role_grants SET active=0,revoked_at=? WHERE org_id=? AND product_id=? AND env_id=? AND active=1',
          [at, scope.orgId, scope.productId, envId]);
        const contacts = db.all<{ id: string; page_id: string; generation: number }>(
          'SELECT id,page_id,generation FROM subscriptions WHERE active=1 OR contact_cipher IS NOT NULL');
        for (const contact of contacts) {
          registry.run('INSERT OR IGNORE INTO consent_removals VALUES (?,?,?,?,?)', [envId, contact.page_id, contact.id, contact.generation, now]);
        }
      });
    }
    this.finish(envId);
    const state = this.record(envId)!;
    return { retiredAt: state.retired_at, earliestHostReuseAt: state.retired_at + DAY_MS, cleanupComplete: state.cleaned_at !== null };
  }

  finishPending(): void {
    const pending = this.stores.registry.all<{ env_id: string }>('SELECT env_id FROM environment_retirements WHERE cleaned_at IS NULL ORDER BY retired_at LIMIT 10');
    for (const { env_id } of pending) {
      try { this.finish(env_id); }
      catch {
        this.audit.record({ scope: { envId: env_id }, actor: { type: 'system', id: 'retirement-cleanup' }, action: 'retirement.cleanup-pending',
          targetType: 'environment', targetId: env_id, outcome: 'denied' }, 'registry');
      }
    }
  }

  private finish(envId: string): void {
    const state = this.record(envId);
    if (!state || state.cleaned_at !== null) return;
    const now = this.stores.config.clock();
    const db = this.stores.environment(envId);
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
    if (db.get('SELECT id FROM verification_cleanup LIMIT 1')) return;
    this.stores.registry.run('UPDATE environment_retirements SET cleaned_at=? WHERE env_id=? AND cleaned_at IS NULL', [now, envId]);
  }
}
