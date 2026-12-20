import { randomUUID } from 'node:crypto';
import { statSync } from 'node:fs';
import { environmentStoreExists, safeDataPath, type StoreManager, type EnvironmentInfo } from '../db/stores.ts';
import { isContractId } from '../domain/contracts.ts';
import { canonicalizeHostname } from '../domain/domains.ts';
import { formatUtc } from '../domain/time.ts';
import { AppError } from '../lib/errors.ts';
import { sha256Hex } from '../lib/crypto.ts';
import type { AuditService } from './audit.ts';
import { PublishedBindings } from './bindings.ts';
import { admitInitialPage } from './commercial.ts';

export interface Scope {
  orgId: string;
  productId?: string;
  envId?: string;
  pageId?: string;
}

export interface PageScope extends Scope {
  productId: string;
  envId: string;
  pageId: string;
}

export interface PageRow {
  id: string;
  env_id: string;
  key: string;
  title_en: string;
  title_tr: string;
  brand_name: string;
  fallback_url: string;
  editorial_version: number;
  projection_revision: number;
  last_published_revision: number;
  numeric_public_approved: number;
  numeric_approval_version: number;
  numeric_granularity: 'day' | 'month' | null;
}

export interface Binding {
  trial?: string;
  id: string;
  envId: string;
  pageId: string;
  hostname: string;
  generation: number;
  publicKey: string;
  fallbackUrl: string;
  expiresAt?: string | null;
}

export interface BindingRow {
  id: string;
  env_id: string;
  page_id: string;
  hostname: string;
  generation: number;
  public_key: string;
  fallback_url: string;
  cert_expires_at?: string | null;
}

export function bindingFromRow(row: BindingRow): Binding {
  return {
    id: row.id, envId: row.env_id, pageId: row.page_id, hostname: row.hostname,
    generation: row.generation, publicKey: row.public_key, fallbackUrl: row.fallback_url, expiresAt: row.cert_expires_at,
  };
}

export function utcNow(clock: () => number): string {
  return formatUtc(Math.floor(clock() / 1000) * 1000);
}

export function pageScope(environment: EnvironmentInfo, pageId: string): PageScope {
  return { orgId: environment.orgId, productId: environment.productId, envId: environment.id, pageId };
}

export function covers(grant: Scope, target: Scope): boolean {
  return grant.orgId === target.orgId &&
    (grant.productId === undefined || grant.productId === target.productId) &&
    (grant.envId === undefined || grant.envId === target.envId) &&
    (grant.pageId === undefined || grant.pageId === target.pageId);
}

export function pageFor(stores: StoreManager, envId: string, pageId: string): { scope: PageScope; page: PageRow } | undefined {
  const environment = stores.getActiveEnvironmentInfo(envId);
  if (!environment) return undefined;
  const page = stores.environment(envId).get<PageRow>(
    'SELECT * FROM pages WHERE env_id = ? AND id = ? AND active = 1', [envId, pageId],
  );
  return page ? { scope: pageScope(environment, page.id), page } : undefined;
}

export interface SyntheticPage {
  orgId: string;
  productId: string;
  envId: string;
  productName: string;
  environmentName: string;
  key: string;
  titles: { en: string; tr: string };
  hostname: string;
  fallbackUrl: string;
  items: readonly {
    key: string;
    labels: { en: string; tr: string };
    kind: 'measured' | 'manual';
  }[];
}

export function localFallback(value: string): string {
  const url = new URL(value);
  if (!['http:', 'https:'].includes(url.protocol) || !url.hostname.endsWith('.localhost') ||
      url.username || url.password || url.search || url.hash) {
    throw new RangeError('fallback must use a synthetic loopback host');
  }
  return url.href;
}

function label(value: string): boolean {
  return value.trim().length > 0 && value.length <= 240;
}

export function isReservedServiceHost(stores: StoreManager, hostname: string): boolean {
  const config = stores.config;
  return [config.serviceHost, new URL(config.staffOrigin).hostname, config.platformHostname].includes(hostname);
}

export function unpublishedFixturePage(stores: StoreManager, envId: string): string | undefined {
  const db = stores.registry;
  const result = db.get<{ page_id: string }>(`SELECT h.page_id FROM local_provisioning p JOIN host_bindings h ON h.id=p.binding_id AND h.env_id=p.env_id
    JOIN environments e ON e.id=p.env_id WHERE p.env_id=? AND e.is_production=0 AND p.ready_at IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM environment_retirements r WHERE r.env_id=p.env_id)
    AND NOT EXISTS (SELECT 1 FROM host_bindings b WHERE b.env_id=p.env_id
      AND (b.activated_at IS NOT NULL OR b.state IN ('active','retired')))`, [envId]);
  const bindings = new PublishedBindings(stores.config.publicBindingsDir, stores.config.clock);
  if (!result || bindings.environmentClosed(envId) || db.all<{ hostname: string }>('SELECT hostname FROM host_bindings WHERE env_id=?', [envId])
    .some(({ hostname }) => bindings.hasArtifact(hostname))) return undefined;
  return result.page_id;
}

interface ProvisioningRow {
  request_id: string;
  slot_id: string;
  config_digest: string;
  ready_at: string | null;
  page_id: string;
  binding_id: string;
}

export class Registry {
  private readonly published: PublishedBindings;

  constructor(readonly stores: StoreManager, private readonly audit: AuditService) {
    this.published = new PublishedBindings(stores.config.publicBindingsDir, stores.config.clock);
  }

  /** Offline initialization of owned synthetic data. Domain qualification uses a separate lifecycle. */
  seedPage(input: SyntheticPage): PageScope {
    const page = this.normalize(input);
    const { orgId, productId, envId } = page;
    const db = this.stores.registry;
    const at = utcNow(this.stores.config.clock);
    const scope = { orgId, productId, envId, pageId: `page-${randomUUID()}` };
    db.transaction(() => {
      this.requireUnreservedHosts(page);
      this.registerScope(page, at);
      if (!this.stores.getActiveEnvironmentInfo(envId)) throw new AppError(409, 'conflict', 'environment unavailable');
      this.initializePage(scope, page, at);
      this.insertBinding(`binding-${randomUUID()}`, scope, page, at, 'active');
    });
    return scope;
  }

  /** Capacity is prepared by the local platform operator, separately from a tenant request. */
  addPlacementSlot(slotId: string): void {
    if (!isContractId(slotId)) throw new AppError(422, 'invalid', 'invalid placement slot');
    this.stores.registry.run('INSERT OR IGNORE INTO local_placement_slots (id) VALUES (?)', [slotId]);
  }

  placementState(orgId: string, envId: string): 'pending' | 'ready' | 'retired' | 'unavailable' {
    const db = this.stores.registry;
    const row = db.get<{ page_id: string; ready_at: string | null }>(`SELECT h.page_id,r.ready_at FROM local_provisioning r
      JOIN host_bindings h ON h.id=r.binding_id AND h.env_id=r.env_id JOIN environments e ON e.id=r.env_id
      JOIN products p ON p.id=e.product_id WHERE r.env_id=? AND p.org_id=?`, [envId, orgId]);
    if (!row) return 'unavailable';
    if (db.get('SELECT 1 FROM environment_retirements WHERE env_id=?', [envId])) return 'retired';
    try {
      if (this.published.environmentClosed(envId)) return 'retired';
      if (!row.ready_at) return 'pending';
      if (environmentStoreExists(this.stores.config, envId) && pageFor(this.stores, envId, row.page_id)) return 'ready';
    } catch { /* Recovery must verify the private store before it can be used. */ }
    return 'unavailable';
  }

  /** Trusted offline synthetic operation. Callers must validate their manifest and own this scope. */
  provisionPage(requestId: string, input: SyntheticPage, manifestDigest: string): { scope: PageScope; slotId: string } {
    const page = this.normalize(input);
    if (!isContractId(requestId) || !/^[a-f0-9]{64}$/u.test(manifestDigest)) {
      throw new AppError(422, 'invalid', 'invalid provisioning request');
    }
    const { orgId, productId, envId } = page;
    const db = this.stores.registry;
    const at = utcNow(this.stores.config.clock);
    const digest = sha256Hex(JSON.stringify([page, manifestDigest]));
    const operation = db.transaction(() => {
      if (this.published.environmentClosed(envId)) throw new AppError(409, 'conflict', 'environment has a public retirement fence');
      const row = db.get<ProvisioningRow>(`SELECT p.*,h.page_id FROM local_provisioning p
        JOIN host_bindings h ON h.id=p.binding_id AND h.env_id=p.env_id WHERE p.env_id=?`, [envId]);
      const occupied = this.stores.getEnvironmentInfo(envId);
      if (row) {
        if (occupied?.orgId !== orgId || occupied.productId !== productId || row.request_id !== requestId ||
            row.config_digest !== digest || db.get('SELECT 1 FROM environment_retirements WHERE env_id=?', [envId])) {
          throw new AppError(409, 'conflict', 'provisioning request conflicts with an existing placement');
        }
        return row;
      }
      if (occupied || environmentStoreExists(this.stores.config, envId)) {
        throw new AppError(409, 'conflict', 'environment already assigned');
      }
      admitInitialPage(this.stores, orgId, page.items.length);
      this.requireUnreservedHosts(page);
      const slot = db.get<{ id: string }>(`SELECT s.id FROM local_placement_slots s
        WHERE NOT EXISTS (SELECT 1 FROM local_provisioning p WHERE p.slot_id=s.id) ORDER BY s.id LIMIT 1`);
      if (!slot) throw new AppError(503, 'unavailable', 'no local placement capacity');
      const pageId = `page-${randomUUID()}`;
      const bindingId = `binding-${randomUUID()}`;
      const fallback = new URL(page.fallbackUrl);
      if (!this.published.owns(page.hostname, { envId, id: bindingId, generation: 1 }) ||
          statSync(safeDataPath(this.stores.config.bulletinDir, 'public', `${fallback.hostname}.json`), { throwIfNoEntry: false })) {
        throw new AppError(409, 'conflict', 'independent hostname already assigned');
      }
      this.registerScope(page, at);
      const scope = { orgId, productId, envId, pageId };
      this.insertBinding(bindingId, scope, page, at, 'reserved');
      db.run('INSERT INTO local_provisioning (env_id,request_id,slot_id,binding_id,config_digest) VALUES (?,?,?,?,?)',
        [envId, requestId, slot.id, bindingId, digest]);
      this.recordProvisioning(scope, requestId, 'provision.reserve', slot.id);
      return { request_id: requestId, slot_id: slot.id, config_digest: digest, ready_at: null, page_id: pageId, binding_id: bindingId };
    });

    const scope = { orgId, productId, envId, pageId: operation.page_id };
    if (operation.ready_at) {
      if (!environmentStoreExists(this.stores.config, envId) || !pageFor(this.stores, envId, scope.pageId)) {
        throw new AppError(503, 'unavailable', 'placed workspace is unavailable; review its recovery record');
      }
      return { scope, slotId: operation.slot_id };
    }
    this.initializePage(scope, page, at);
    db.transaction(() => {
      const current = db.get<{ ready_at: string | null }>('SELECT ready_at FROM local_provisioning WHERE env_id=?', [envId]);
      if (db.get('SELECT 1 FROM environment_retirements WHERE env_id=?', [envId]) || this.published.environmentClosed(envId)) {
        throw new AppError(409, 'conflict', 'environment retired during provisioning');
      }
      if (current?.ready_at) return;
      admitInitialPage(this.stores, orgId, page.items.length, true);
      if (!db.get("SELECT id FROM host_bindings WHERE id=? AND state='reserved'", [operation.binding_id])) {
        throw new AppError(409, 'conflict', 'hostname reservation changed');
      }
      db.run('UPDATE local_provisioning SET ready_at=? WHERE env_id=?', [at, envId]);
      this.recordProvisioning(scope, requestId, 'provision.ready', operation.slot_id);
    });
    return { scope, slotId: operation.slot_id };
  }

  /** Offline readback rehearsal only. Browser activation uses Domains and its proof workflow. */
  activateFixtureBinding(scope: PageScope): void {
    const db = this.stores.registry;
    db.transaction(() => {
      const page = pageFor(this.stores, scope.envId, scope.pageId);
      const binding = db.get<{ id: string; hostname: string; generation: number }>(`SELECT h.id,h.hostname,h.generation
        FROM host_bindings h JOIN local_provisioning p ON h.id=p.binding_id AND h.env_id=p.env_id
        WHERE p.env_id=? AND h.page_id=? AND p.ready_at IS NOT NULL AND h.state='reserved' AND h.proof_token_hash IS NULL`,
      [scope.envId, scope.pageId]);
      if (!page || page.scope.orgId !== scope.orgId || page.scope.productId !== scope.productId ||
          !binding || this.published.environmentClosed(scope.envId) || !this.published.owns(binding.hostname, { envId: scope.envId, ...binding })) {
        throw new AppError(409, 'conflict', 'no pending fixture binding');
      }
      db.run("UPDATE host_bindings SET state='active',activated_at=? WHERE id=?", [utcNow(this.stores.config.clock), binding.id]);
    });
  }

  private recordProvisioning(scope: PageScope, requestId: string, action: string, slotId: string): void {
    this.audit.record({ scope, actor: { type: 'bootstrap', id: 'local-placement' }, action,
      targetType: 'placement-request', targetId: requestId, outcome: 'allowed', detail: { slotId } }, 'registry');
  }

  private normalize(input: SyntheticPage): SyntheticPage {
    const { orgId, productId, envId, key } = input;
    if (![orgId, productId, envId, key, ...input.items.map((item) => item.key)].every(isContractId) ||
        envId.length > 51 || input.items.length > 50 ||
        new Set(input.items.map((item) => item.key)).size !== input.items.length ||
        ![input.productName, input.environmentName, ...Object.values(input.titles),
          ...input.items.flatMap((item) => Object.values(item.labels))].every(label)) {
      throw new AppError(422, 'invalid', 'invalid synthetic page definition');
    }
    const hostname = canonicalizeHostname(input.hostname);
    const fallback = localFallback(input.fallbackUrl);
    const fallbackHost = new URL(fallback).hostname;
    if (!hostname.endsWith('.localhost') || hostname.endsWith('-bulletin.localhost') || !fallbackHost.endsWith('-bulletin.localhost') ||
        [hostname, fallbackHost].some((host) => isReservedServiceHost(this.stores, host))) {
      throw new AppError(422, 'invalid', 'local page requires distinct synthetic hosts');
    }
    return { orgId, productId, envId, key, productName: input.productName, environmentName: input.environmentName,
      titles: { en: input.titles.en, tr: input.titles.tr }, hostname, fallbackUrl: fallback,
      items: input.items.map(({ key: itemKey, kind, labels }) => ({ key: itemKey, kind, labels: { en: labels.en, tr: labels.tr } })) };
  }

  private requireUnreservedHosts(page: SyntheticPage): void {
    const db = this.stores.registry;
    if (db.get('SELECT id FROM host_bindings WHERE hostname = ?', [page.hostname])) {
      throw new AppError(409, 'conflict', 'host already reserved');
    }
    const fallbackHost = new URL(page.fallbackUrl).hostname;
    if (db.all<{ fallback_url: string }>('SELECT DISTINCT fallback_url FROM host_bindings WHERE fallback_url IS NOT NULL')
      .some((entry) => new URL(entry.fallback_url).hostname === fallbackHost)) {
      throw new AppError(409, 'conflict', 'independent bulletin already reserved');
    }
  }

  private registerScope(input: SyntheticPage, at: string): void {
    const { orgId, productId, envId } = input;
    const db = this.stores.registry;
    db.run('INSERT OR IGNORE INTO organizations VALUES (?, ?, ?)', [orgId, orgId, at]);
    db.run('INSERT OR IGNORE INTO products VALUES (?, ?, ?, ?)', [productId, orgId, input.productName, at]);
    db.run('INSERT OR IGNORE INTO environments VALUES (?, ?, ?, 0, ?)', [envId, productId, input.environmentName, at]);
    const environment = this.stores.getEnvironmentInfo(envId);
    if (environment?.productId !== productId || environment.orgId !== orgId) {
      throw new AppError(409, 'conflict', 'scope identifiers already registered');
    }
  }

  private initializePage(scope: PageScope, input: SyntheticPage, at: string): void {
    const { envId, pageId } = scope;
    const store = this.stores.environment(envId);
    store.transaction(() => {
      // The page ID belongs to the durable reservation and the entire private setup uses one transaction.
      if (store.get('SELECT 1 FROM pages WHERE id=? AND env_id=?', [pageId, envId])) return;
      store.run(`INSERT INTO pages (id, env_id, key, title_en, title_tr, brand_name, fallback_url, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, [pageId, envId, input.key, input.titles.en, input.titles.tr, input.productName, input.fallbackUrl, at]);
      for (const [i, item] of input.items.entries()) {
        const componentId = `component-${randomUUID()}`;
        store.run('INSERT INTO components (id, env_id, key, name, kind, created_at) VALUES (?, ?, ?, ?, ?, ?)',
          [componentId, envId, item.key, item.labels.en, item.kind, at]);
        store.run(`INSERT INTO page_items
          (id, env_id, page_id, component_id, public_key, label_en, label_tr, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [`item-${randomUUID()}`, envId, pageId, componentId, item.key, item.labels.en, item.labels.tr, i]);
      }
      requestProjection(this.stores, scope, 'initial-page');
      this.audit.record({ scope, actor: { type: 'bootstrap', id: 'local-seed' }, action: 'page.seed',
        targetType: 'page', targetId: pageId, outcome: 'allowed' });
    });
  }

  private insertBinding(id: string, scope: PageScope, page: SyntheticPage, at: string, state: 'active' | 'reserved'): void {
    this.stores.registry.run(`INSERT INTO host_bindings (id, env_id, page_id, hostname, generation, state, public_key, fallback_url, created_at, activated_at)
      VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?, ?)`, [id, scope.envId, scope.pageId, page.hostname, state, page.key, page.fallbackUrl, at,
      state === 'active' ? at : null]);
  }
}

export function requestProjection(stores: StoreManager, scope: PageScope, reason: string): void {
  stores.environment(scope.envId).run(`INSERT INTO projection_requests (id, env_id, page_id, reason, requested_at)
    VALUES (?, ?, ?, ?, ?)`, [`request-${randomUUID()}`, scope.envId, scope.pageId, reason, utcNow(stores.config.clock)]);
}
