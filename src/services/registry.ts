import { randomUUID } from 'node:crypto';
import type { StoreManager, EnvironmentInfo } from '../db/stores.ts';
import { isContractId } from '../domain/contracts.ts';
import { canonicalizeHostname } from '../domain/domains.ts';
import { formatUtc } from '../domain/time.ts';
import { AppError } from '../lib/errors.ts';
import type { AuditService } from './audit.ts';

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

export class Registry {
  constructor(readonly stores: StoreManager, private readonly audit: AuditService) {}

  /** Offline initialization of owned synthetic data. Domain qualification uses a separate lifecycle. */
  seedPage(input: SyntheticPage): PageScope {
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
    if (!hostname.endsWith('.localhost') || hostname.endsWith('-bulletin.localhost') || !fallbackHost.endsWith('-bulletin.localhost')) {
      throw new AppError(422, 'invalid', 'local page requires distinct synthetic hosts');
    }
    const db = this.stores.registry;
    const at = utcNow(this.stores.config.clock);
    const pageId = `page-${randomUUID()}`;
    const scope = { orgId, productId, envId, pageId };
    db.transaction(() => {
      if (db.get('SELECT id FROM host_bindings WHERE hostname = ?', [hostname])) {
        throw new AppError(409, 'conflict', 'host already reserved');
      }
      if (db.all<{ fallback_url: string }>('SELECT DISTINCT fallback_url FROM host_bindings WHERE fallback_url IS NOT NULL')
        .some((entry) => new URL(entry.fallback_url).hostname === fallbackHost)) {
        throw new AppError(409, 'conflict', 'independent bulletin already reserved');
      }
      db.run('INSERT OR IGNORE INTO organizations VALUES (?, ?, ?)', [orgId, orgId, at]);
      db.run('INSERT OR IGNORE INTO products VALUES (?, ?, ?, ?)', [productId, orgId, input.productName, at]);
      db.run('INSERT OR IGNORE INTO environments VALUES (?, ?, ?, 0, ?)', [envId, productId, input.environmentName, at]);
      const environment = this.stores.getActiveEnvironmentInfo(envId);
      if (environment?.productId !== productId || environment.orgId !== orgId) {
        throw new AppError(409, 'conflict', 'scope identifiers already registered');
      }
      const store = this.stores.environment(envId);
      store.transaction(() => {
        store.run(`INSERT INTO pages (id, env_id, key, title_en, title_tr, brand_name, fallback_url, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, [pageId, envId, key, input.titles.en, input.titles.tr, input.productName, fallback, at]);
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
      db.run(`INSERT INTO host_bindings (id, env_id, page_id, hostname, generation, state, public_key, fallback_url, created_at, activated_at)
        VALUES (?, ?, ?, ?, 1, 'active', ?, ?, ?, ?)`, [`binding-${randomUUID()}`, envId, pageId, hostname, key, fallback, at, at]);
    });
    return scope;
  }
}

export function requestProjection(stores: StoreManager, scope: PageScope, reason: string): void {
  stores.environment(scope.envId).run(`INSERT INTO projection_requests (id, env_id, page_id, reason, requested_at)
    VALUES (?, ?, ?, ?, ?)`, [`request-${randomUUID()}`, scope.envId, scope.pageId, reason, utcNow(stores.config.clock)]);
}
