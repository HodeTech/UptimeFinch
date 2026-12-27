import { lstatSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import type { Clock } from '../config.ts';
import type { StoreManager } from '../db/stores.ts';
import { DAY_MS, formatUtc } from '../domain/time.ts';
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

const AUDIT_FIELDS = new Set([
  'action', 'activeFrom', 'activeUntil', 'approval', 'change', 'code', 'custodians', 'disposition', 'generation', 'grantId',
  'intent', 'kind', 'lang', 'notify', 'policy', 'purpose', 'reason', 'reference', 'reviewer', 'revision', 'slotId', 'stage', 'state', 'version',
]);

function minimize(detail: Record<string, unknown>): Record<string, unknown> {
  const fields: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(detail)) {
    if (!AUDIT_FIELDS.has(key)) continue;
    if (typeof value === 'number' || typeof value === 'boolean' || value === null) fields[key] = value;
    else if (key === 'custodians' && Array.isArray(value) && value.length === 2 &&
        value.every((entry) => typeof entry === 'string' && /^staff-[\da-f-]{36}$/u.test(entry))) fields[key] = value;
    else if (typeof value === 'string' && /^[a-z0-9][a-z0-9._:-]{0,127}$/iu.test(value)) fields[key] = value;
  }
  return fields;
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
      actor.type, actor.id, action, targetType, targetId, outcome, JSON.stringify(minimize(input.detail ?? {})),
      formatUtc(Math.floor(this.clock() / 1_000) * 1_000),
    ]);
    return id;
  }

  retain(): void {
    const now = Math.floor(this.clock() / 1_000) * 1_000;
    const cutoff = formatUtc(now - 400 * DAY_MS);
    const db = this.stores.registry;
    db.transaction(() => {
      db.run('DELETE FROM audit_events WHERE at < ?', [cutoff]);
      db.run('DELETE FROM role_grants WHERE expires_at < ? OR revoked_at < ?', [cutoff, cutoff]);
      db.run('DELETE FROM sessions WHERE absolute_expires_at < ? OR revoked_at < ?', [cutoff, cutoff]);
      db.run('DELETE FROM control_requests WHERE expires_at < ?', [cutoff]);
      db.run(`DELETE FROM control_approvals WHERE expires_at < ?
        AND id NOT IN (SELECT approval_id FROM environment_retirements)`, [cutoff]);
      // Removal evidence outlives the recovery horizon. Restores always require fresh consent.
      db.run('DELETE FROM consent_removals WHERE removed_at<=?', [now - 90 * DAY_MS]);
      db.run("DELETE FROM mail_reservations WHERE period GLOB '????-??' AND period<?",
        [new Date(now - 31 * DAY_MS).toISOString().slice(0, 7)]);
      // Journey periods use epoch milliseconds. Preserve the 30-day allowance through a 3-day grace period.
      db.run("DELETE FROM mail_reservations WHERE period GLOB 'period-[0-9]*' AND CAST(substr(period,8) AS INTEGER)<=?",
        [now - 33 * DAY_MS]);
      if (db.get("SELECT 1 FROM sqlite_master WHERE type='table' AND name='terms'"))
        db.run(`DELETE FROM mail_reservations WHERE period='trial' AND org_id IN
          (SELECT 'org-'||id FROM terms WHERE hard_end<=?)`, [now]);
      db.run('DELETE FROM staff_invitations WHERE expires_at<=?', [formatUtc(now)]);
      db.run('DELETE FROM appearance_reviews WHERE expires_at<=?', [now]);
      const directory = path.join(this.stores.config.dataDir, 'staff-invitations');
      let names: string[];
      try { names = readdirSync(directory); }
      catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
        throw error;
      }
      for (const file of names) {
        if (/^\.snapshot-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u.test(file)) {
          const target = path.join(directory, file);
          const entry = lstatSync(target, { throwIfNoEntry: false });
          if (entry?.isFile() && entry.nlink === 1 && entry.mtimeMs < now - DAY_MS)
            rmSync(target, { force: true });
        }
        if (/^staff-[a-f0-9-]{36}\.json$/u.test(file) && !db.get('SELECT 1 FROM staff_invitations WHERE id=?', [file.slice(0,-5)])) {
          rmSync(path.join(directory, file), { force: true });
        }
      }
    });
  }

  forPage(envId: string, pageId: string): AuditEventRecord[] {
    return this.stores.environment(envId).all<AuditRow>(`
      SELECT * FROM audit_events WHERE env_id = ? AND page_id = ? ORDER BY at DESC, rowid DESC LIMIT 100
    `, [envId, pageId]).map(mapAuditRow);
  }
}
