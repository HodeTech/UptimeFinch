import { randomUUID } from 'node:crypto';
import type { StoreManager } from '../db/stores.ts';
import { isContractId } from '../domain/contracts.ts';
import { formatUtc } from '../domain/time.ts';
import { sha256Hex } from '../lib/crypto.ts';
import { AppError } from '../lib/errors.ts';
import type { AuditService } from './audit.ts';
import { pageFor, type Scope } from './registry.ts';
import type { Role, StaffAccess, StaffSession } from './staff.ts';

export interface Change {
  action: string;
  targetType: string;
  targetId: string;
  scope: Scope;
  version: string | null;
  payload: readonly (string | boolean | number | null)[];
}

interface RequestRow {
  id: string;
  action: string;
  target_type: string;
  target_id: string;
  scope_json: string;
  resource_version: string | null;
  payload_digest: string;
  requested_by: string;
  requester_grant_id: string;
  expires_at: string;
}

interface ApprovalRow extends RequestRow {
  approved_by: string;
  reviewer_grant_id: string;
  status: string;
}

function scopeJson(scope: Scope): string {
  return JSON.stringify({ orgId: scope.orgId, productId: scope.productId, envId: scope.envId, pageId: scope.pageId });
}

export class Controls {
  constructor(private readonly stores: StoreManager, private readonly staff: StaffAccess, private readonly audit: AuditService) {}

  private get db() { return this.stores.registry; }
  private get now() { return Math.floor(this.stores.config.clock() / 1000) * 1000; }

  roleGrantChange(userId: string, role: Role, scope: Scope, expiresAt: number): Change {
    const target = this.db.get<{ authority_version: number }>(
      'SELECT authority_version FROM staff_users WHERE id=? AND home_org_id=?', [userId, scope.orgId]);
    return { action: 'staff.grant', targetType: 'staff', targetId: userId, scope,
      version: target ? String(target.authority_version) : null, payload: [role, expiresAt] };
  }

  custodyChange(userId: string, custodians: readonly [string, string]): Change {
    const target = this.db.get<{ home_org_id: string | null; custody_version: number }>(
      'SELECT home_org_id,custody_version FROM staff_users WHERE id = ? AND status = ?', [userId, 'active']);
    if (!target?.home_org_id) throw new AppError(404, 'missing', 'staff custody scope unavailable');
    return {
      action: 'staff.assign-custody', targetType: 'staff', targetId: userId, scope: { orgId: target.home_org_id },
      version: String(target.custody_version), payload: [...custodians],
    };
  }

  assignCustody(actor: StaffSession, id: string, userId: string, custodians: readonly [string, string]) {
    return this.execute(actor, id, this.custodyChange(userId, custodians), () => {
      this.staff.revokeSessions(userId);
      this.staff.assignRecovery(userId, custodians);
      this.audit.record({ scope: this.custodyChange(userId, custodians).scope, actor: { type: 'staff', id: actor.userId },
        action: 'staff.custody-assigned', targetType: 'staff', targetId: userId, outcome: 'allowed', detail: { custodians } }, 'registry');
    });
  }

  request(actor: StaffSession, change: Change): string {
    return this.checked(actor, change, () => {
      this.staff.requireFresh(actor);
      const grant = this.staff.requireGrant(actor, change.scope, ['org_admin']);
      if (actor.userId === change.targetId) throw new AppError(403, 'scope', 'self-targeted action denied');
      const id = `approval-${randomUUID()}`;
      this.db.run(`INSERT INTO control_requests (id,action,target_type,target_id,scope_json,resource_version,payload_digest,
        requested_by,requester_grant_id,created_at,expires_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      [id, change.action, change.targetType, change.targetId, scopeJson(change.scope), change.version, sha256Hex(JSON.stringify(change.payload)),
        actor.userId, grant.id, formatUtc(this.now), formatUtc(this.now + this.stores.config.approvalTtlMs)]);
      this.audit.record({ scope: change.scope, actor: { type: 'staff', id: actor.userId }, action: 'control.request',
        targetType: change.targetType, targetId: change.targetId, outcome: 'allowed', detail: { approval: id, action: change.action } }, 'registry');
      return id;
    });
  }

  approve(actor: StaffSession, id: string, change: Change): void {
    this.checked(actor, change, () => {
      this.staff.requireFresh(actor);
      const grant = this.staff.requireGrant(actor, change.scope, ['org_admin']);
      const request = this.db.get<RequestRow>('SELECT * FROM control_requests WHERE id = ?', [id]);
      if (!this.match(request, change) || actor.userId === request.requested_by || actor.userId === request.target_id ||
          !this.staff.matchesGrant(request.requested_by, request.requester_grant_id, change.scope, 'org_admin') ||
          this.db.get('SELECT id FROM control_approvals WHERE id = ?', [id])) {
        throw new AppError(403, 'scope', 'approval does not match an active independent request');
      }
      const at = formatUtc(this.now);
      this.db.run(`INSERT INTO control_approvals (id,action,target_type,target_id,scope_json,resource_version,payload_digest,
        requested_by,approved_by,created_at,approved_at,expires_at,status,requester_grant_id,reviewer_grant_id)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,'approved',?,?)`,
      [id, request.action, request.target_type, request.target_id, request.scope_json, request.resource_version,
        request.payload_digest, request.requested_by, actor.userId, at, at, request.expires_at, request.requester_grant_id, grant.id]);
      this.audit.record({ scope: change.scope, actor: { type: 'staff', id: actor.userId }, action: 'control.approve',
        targetType: change.targetType, targetId: change.targetId, outcome: 'allowed', detail: { approval: id, action: change.action } },
      'registry');
    });
  }

  execute<T>(actor: StaffSession, id: string, change: Change, apply: (reviewerId: string) => T): T {
    return this.checked(actor, change, () => {
      this.staff.requireFresh(actor);
      const versions = change.targetType === 'staff' && this.db.get<{ authority_version: number; custody_version: number }>(
        'SELECT authority_version,custody_version FROM staff_users WHERE id = ?', [change.targetId],
      );
      const currentVersion = versions && (change.action === 'staff.assign-custody' ? versions.custody_version : versions.authority_version);
      if (typeof currentVersion === 'number' && String(currentVersion) !== change.version) {
        throw new AppError(412, 'version', 'staff authority changed since approval');
      }
      const approval = this.db.get<ApprovalRow>('SELECT * FROM control_approvals WHERE id = ?', [id]);
      if (!this.match(approval, change) || approval.status !== 'approved' || approval.requested_by !== actor.userId ||
          !this.staff.matchesGrant(actor.userId, approval.requester_grant_id, change.scope, 'org_admin') ||
          !this.staff.matchesGrant(approval.approved_by, approval.reviewer_grant_id, change.scope, 'org_admin')) {
        throw new AppError(403, 'scope', 'valid approval required');
      }
      if (this.db.run(`UPDATE control_approvals SET status = 'used', used_at = ? WHERE id = ? AND status = 'approved'`,
        [formatUtc(this.now), id]).changes !== 1) {
        throw new AppError(409, 'conflict', 'approval already consumed');
      }
      this.audit.record({ scope: change.scope, actor: { type: 'staff', id: actor.userId }, action: change.action,
        targetType: change.targetType, targetId: change.targetId, outcome: 'allowed',
        detail: { approval: id, reviewer: approval.approved_by } }, 'registry');
      return apply(approval.approved_by);
    });
  }

  grant(actor: StaffSession, id: string, userId: string, role: Role, scope: Scope, expiresAt: number): string {
    return this.execute(actor, id, this.roleGrantChange(userId, role, scope, expiresAt), (reviewer) =>
      this.staff.insertGrant(userId, role, scope, actor.userId, reviewer, id, expiresAt));
  }

  revokeChange(grantId: string, userId: string): Change {
    const target = this.staff.grants(userId).find((grant) => grant.id === grantId);
    if (!target) throw new AppError(404, 'missing', 'grant unavailable');
    const authority = this.roleGrantChange(userId, target.role, target, 0);
    return { ...authority, action: 'staff.revoke', payload: [grantId, target.role] };
  }

  private requireQuorum(orgId: string) {
    if (this.staff.activeAdmins(orgId).length < 2) throw new AppError(409, 'conflict', 'two active organization administrators must remain');
  }

  revokeGrant(actor: StaffSession, grantId: string, userId: string, approval = ''): void {
    const change = this.revokeChange(grantId, userId);
    const target = change.scope;
    const revoke = () => {
      this.staff.requireFresh(actor);
      this.staff.requireGrant(actor, target, ['org_admin']);
      if (userId === actor.userId) throw new AppError(403, 'scope', 'self-revocation denied');
      if (this.db.run('UPDATE role_grants SET active = 0, revoked_at = ? WHERE id = ? AND user_id = ? AND active=1',
        [formatUtc(this.now), grantId, userId]).changes !== 1) throw new AppError(409, 'conflict', 'grant already revoked');
      if (change.payload[1] === 'org_admin') this.requireQuorum(target.orgId);
      this.db.run('UPDATE staff_users SET authority_version = authority_version + 1 WHERE id = ?', [userId]);
      this.staff.revokeSessions(userId);
      this.audit.record({ scope: target, actor: { type: 'staff', id: actor.userId }, action: 'staff.grant-revoked',
        targetType: 'staff', targetId: userId, outcome: 'allowed', detail: { grantId } }, 'registry');
    };
    if (change.payload[1] === 'org_admin') this.execute(actor, approval, change, revoke);
    else this.checked(actor, change, revoke);
  }

  statusChange(orgId: string, userId: string, state: 'suspended' | 'removed'): Change {
    const target = this.db.get<{ authority_version: number }>(
      'SELECT authority_version FROM staff_users WHERE id=? AND home_org_id=?', [userId, orgId]);
    return { action: 'staff.status', targetType: 'staff', targetId: userId, scope: { orgId },
      version: target ? String(target.authority_version) : null, payload: [state] };
  }

  disable(actor: StaffSession, approval: string, orgId: string, userId: string, state: 'suspended' | 'removed') {
    this.execute(actor, approval, this.statusChange(orgId, userId, state), () => {
      const at = formatUtc(this.now);
      if (this.db.get(`SELECT 1 FROM custody_handoffs WHERE custodian_user_id=?
        UNION ALL SELECT 1 FROM recovery_codes WHERE custodian_user_id=? AND used_at IS NULL LIMIT 1`, [userId, userId])) {
        throw new AppError(409, 'conflict', 'reassign recovery duties before disabling a custodian');
      }
      if (this.db.run(`UPDATE staff_users SET status=?, authority_version=authority_version+1, custody_version=custody_version+1,
        updated_at=? WHERE id=? AND status<>? AND status<>'removed'`, [state, at, userId, state]).changes !== 1) {
        throw new AppError(409, 'conflict', 'account status already changed');
      }
      this.requireQuorum(orgId);
      this.staff.revokeSessions(userId);
      this.db.run('UPDATE role_grants SET active=0,revoked_at=? WHERE user_id=? AND active=1', [at, userId]);
      this.db.run('DELETE FROM recovery_codes WHERE (user_id=? OR custodian_user_id=?) AND used_at IS NULL', [userId, userId]);
      this.db.run('DELETE FROM custody_handoffs WHERE user_id=? OR custodian_user_id=?', [userId, userId]);
      this.db.run('DELETE FROM appearance_reviews WHERE requested_by=?', [userId]);
    });
  }

  private match<T extends RequestRow>(record: T | undefined, change: Change): record is T {
    return record !== undefined && record.expires_at > formatUtc(this.now) &&
      record.action === change.action && record.target_type === change.targetType && record.target_id === change.targetId &&
      record.scope_json === scopeJson(change.scope) && record.resource_version === change.version &&
      record.payload_digest === sha256Hex(JSON.stringify(change.payload));
  }

  private checked<T>(actor: StaffSession, change: Change, action: () => T): T {
    try {
      return this.db.transaction(() => {
        if (!this.validScope(change.scope) || !isContractId(change.targetId)) throw new AppError(403, 'scope', 'invalid control scope');
        if (change.targetType === 'staff' && !this.db.get(`SELECT 1 FROM staff_users WHERE id=? AND home_org_id=?
          AND (status='active' OR (status='suspended' AND ?='staff.status'))`, [change.targetId, change.scope.orgId, change.action])) {
          throw new AppError(403, 'scope', 'staff account unavailable in this organization');
        }
        return action();
      });
    } catch (error) {
      const scope = this.validScope(change.scope) ? change.scope : {};
      const targetId = isContractId(change.targetId) && (change.targetType !== 'staff' ||
        this.db.get('SELECT 1 FROM staff_users WHERE id=? AND home_org_id=?', [change.targetId, change.scope.orgId])) ? change.targetId : 'unresolved';
      this.audit.record({ scope, actor: { type: 'staff', id: actor.userId }, action: change.action,
        targetType: change.targetType, targetId, outcome: 'denied' }, 'registry');
      throw error;
    }
  }

  private validScope(scope: Scope): boolean {
    if (!isContractId(scope.orgId) || !this.db.get('SELECT id FROM organizations WHERE id = ?', [scope.orgId])) return false;
    if (scope.productId === undefined) return scope.envId === undefined && scope.pageId === undefined;
    if (!isContractId(scope.productId) || !this.db.get('SELECT id FROM products WHERE id = ? AND org_id = ?', [scope.productId, scope.orgId])) return false;
    if (scope.envId === undefined) return scope.pageId === undefined;
    const environment = this.stores.getActiveEnvironmentInfo(scope.envId);
    if (environment?.orgId !== scope.orgId || environment.productId !== scope.productId) return false;
    return scope.pageId === undefined || (isContractId(scope.pageId) && pageFor(this.stores, scope.envId, scope.pageId) !== undefined);
  }
}
