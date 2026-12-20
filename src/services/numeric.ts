import type { StoreManager } from '../db/stores.ts';
import { AppError } from '../lib/errors.ts';
import type { AuditService } from './audit.ts';
import type { Change, Controls } from './controls.ts';
import { pageFor, requestProjection, utcNow, type PageScope } from './registry.ts';
import type { SnapshotFiles } from './snapshots.ts';
import type { StaffSession } from './staff.ts';

export interface NumericChoice {
  approved: boolean;
  granularity: 'day' | 'month' | null;
  reason: string;
}

export class NumericApproval {
  constructor(private readonly stores: StoreManager, private readonly controls: Controls, private readonly files: SnapshotFiles,
    private readonly audit: AuditService) {}

  change(scope: PageScope, input: NumericChoice): Change {
    const reason = input.reason.trim();
    const target = pageFor(this.stores, scope.envId, scope.pageId);
    if (!target || target.scope.orgId !== scope.orgId || target.scope.productId !== scope.productId) {
      throw new AppError(403, 'scope', 'page unavailable');
    }
    if (reason.length < 1 || reason.length > 240 ||
        (input.approved ? input.granularity !== 'day' && input.granularity !== 'month' : input.granularity !== null)) {
      throw new AppError(422, 'invalid', 'approval requires a reason and a supported granularity');
    }
    return { action: 'page.numeric', targetType: 'page', targetId: scope.pageId, scope,
      version: String(target.page.numeric_approval_version), payload: [input.approved, input.granularity, reason] };
  }

  apply(actor: StaffSession, scope: PageScope, approval: string, input: NumericChoice): number {
    const change = this.change(scope, input);
    const expected = Number(change.version);
    return this.controls.execute(actor, approval, change, (reviewer) => {
      const db = this.stores.environment(scope.envId);
      return db.transaction(() => {
        if (db.run(`UPDATE pages SET numeric_public_approved=?,numeric_approval_version=numeric_approval_version+1,
          numeric_granularity=COALESCE(?,numeric_granularity),numeric_approved_by=?,numeric_approved_at=?,numeric_approval_reason=?
          WHERE env_id=? AND id=? AND numeric_approval_version=? AND active=1`,
        [Number(input.approved), input.granularity, reviewer, utcNow(this.stores.config.clock), input.reason.trim(),
          scope.envId, scope.pageId, expected]).changes !== 1) throw new AppError(412, 'version', 'page approval changed');
        requestProjection(this.stores, scope, 'numeric-approval');
        this.audit.record({ scope, actor: { type: 'staff', id: actor.userId }, action: 'page.numeric-approval',
          targetType: 'page', targetId: scope.pageId, outcome: 'allowed', detail: { version: expected + 1, approval, reviewer } });
        this.files.setNumericGate(scope, expected + 1, input.approved);
        return expected + 1;
      });
    });
  }
}
