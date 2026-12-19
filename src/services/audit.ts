import type { Clock } from '../config.ts';
import type { StoreManager } from '../db/stores.ts';
import { formatUtc } from '../domain/time.ts';
import { randomToken } from '../lib/crypto.ts';

export interface AuditScope {
  orgId?: string | null;
  productId?: string | null;
  envId?: string | null;
  pageId?: string | null;
}

export type AuditActorType = 'staff' | 'workload' | 'visitor' | 'subscriber' | 'system' | 'bootstrap';

export interface AuditActor {
  type: AuditActorType;
  id: string;
}

export interface AuditEventInput {
  scope: AuditScope;
  actor: AuditActor;
  action: string;
  targetType: string;
  targetId: string;
  outcome: 'allowed' | 'denied';
  detail?: Record<string, unknown>;
}

export interface AuditEventRecord {
  id: string;
  orgId: string | null;
  productId: string | null;
  envId: string | null;
  pageId: string | null;
  actorType: string;
  actorId: string;
  action: string;
  targetType: string;
  targetId: string;
  outcome: 'allowed' | 'denied';
  detail: Record<string, unknown>;
  at: string;
}

interface AuditRow {
  id: string;
  org_id: string | null;
  product_id: string | null;
  env_id: string | null;
  page_id: string | null;
  actor_type: string;
  actor_id: string;
  action: string;
  target_type: string;
  target_id: string;
  outcome: 'allowed' | 'denied';
  detail_json: string;
  at: string;
}

const SENSITIVE_KEY = /(secret|token|password|passcode|credential|address|email|body|cookie|totp)/iu;

function redact(value: unknown, depth = 0): unknown {
  if (depth > 4) return '[truncated]';
  if (value === null || typeof value === 'number' || typeof value === 'boolean') return value;
  if (typeof value === 'string') return value.length > 200 ? value.slice(0, 197) + '...' : value;
  if (Array.isArray(value)) return value.slice(0, 20).map((item) => redact(item, depth + 1));
  if (typeof value === 'object') {
    const output: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      output[key] = SENSITIVE_KEY.test(key) ? '[redacted]' : redact(entry, depth + 1);
    }
    return output;
  }
  return null;
}

function mapAuditRow(row: AuditRow): AuditEventRecord {
  let detail: Record<string, unknown> = {};
  try {
    detail = JSON.parse(row.detail_json) as Record<string, unknown>;
  } catch {
    detail = {};
  }
  return {
    id: row.id,
    orgId: row.org_id,
    productId: row.product_id,
    envId: row.env_id,
    pageId: row.page_id,
    actorType: row.actor_type,
    actorId: row.actor_id,
    action: row.action,
    targetType: row.target_type,
    targetId: row.target_id,
    outcome: row.outcome,
    detail,
    at: row.at,
  };
}

export class AuditService {
  private readonly stores: StoreManager;
  private readonly clock: Clock;

  constructor(stores: StoreManager, clock: Clock) {
    this.stores = stores;
    this.clock = clock;
  }

  record(input: AuditEventInput, location: 'registry' | 'environment' = 'environment'): string {
    const { scope, actor, action, targetType, targetId, outcome } = input;
    const database = location === 'environment' && scope.envId
      ? this.stores.environment(scope.envId)
      : this.stores.registry;
    const id = `audit-${randomToken(16)}`;
    database.run(`INSERT INTO audit_events (
      id, org_id, product_id, env_id, page_id, actor_type, actor_id, action,
      target_type, target_id, outcome, detail_json, at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [
      id, scope.orgId ?? null, scope.productId ?? null, scope.envId ?? null, scope.pageId ?? null,
      actor.type, actor.id, action, targetType, targetId, outcome, JSON.stringify(redact(input.detail ?? {})),
      formatUtc(Math.floor(this.clock() / 1_000) * 1_000),
    ]);
    return id;
  }

  forPage(envId: string, pageId: string): AuditEventRecord[] {
    return this.stores.environment(envId).all<AuditRow>(`
      SELECT * FROM audit_events WHERE env_id = ? AND page_id = ? ORDER BY at DESC, rowid DESC LIMIT 100
    `, [envId, pageId]).map(mapAuditRow);
  }
}
