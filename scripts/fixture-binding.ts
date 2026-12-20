import { pageFor, type PageScope } from '../src/services/registry.ts';
import type { StoreManager } from '../src/db/stores.ts';
import { AppError } from '../src/lib/errors.ts';
import { PublishedBindings } from '../src/services/bindings.ts';
import { AuditService } from '../src/services/audit.ts';
import { utcNow } from '../src/services/registry.ts';

/** Disposable offline fixture only. Excluded from both portal bundles. */
export function activateFixtureBinding(stores: StoreManager, scope: PageScope): void {
  const published = new PublishedBindings(stores.config.publicBindingsDir, stores.config.clock);
  const db = stores.registry;
  db.transaction(() => {
    const page = pageFor(stores, scope.envId, scope.pageId);
    const binding = db.get<{ id: string; hostname: string; generation: number }>(`SELECT h.id,h.hostname,h.generation
      FROM host_bindings h JOIN local_provisioning p ON h.id=p.binding_id AND h.env_id=p.env_id
      WHERE p.env_id=? AND h.page_id=? AND p.ready_at IS NOT NULL AND h.state='reserved' AND h.proof_token_hash IS NULL`,
    [scope.envId, scope.pageId]);
    if (!page || page.scope.orgId !== scope.orgId || page.scope.productId !== scope.productId ||
        !binding || published.environmentClosed(scope.envId) || !published.owns(binding.hostname, { envId: scope.envId, ...binding })) {
      throw new AppError(409, 'conflict', 'no pending fixture binding');
    }
    new AuditService(stores, stores.config.clock).record({ scope, actor: { type: 'bootstrap', id: 'offline-fixture' },
      action: 'fixture.activate', targetType: 'host', targetId: binding.id, outcome: 'allowed' }, 'registry');
    db.run("UPDATE host_bindings SET state='active',activated_at=? WHERE id=?", [utcNow(stores.config.clock), binding.id]);
  });
}
