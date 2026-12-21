import type { AppConfig } from './config.ts';
import { StoreManager } from './db/stores.ts';
import { AuditService } from './services/audit.ts';
import { Controls } from './services/controls.ts';
import { Archives } from './services/archive.ts';
import { Delivery } from './services/delivery.ts';
import { Domains } from './services/domains.ts';
import { Suppression } from './services/suppression.ts';
import { Consent } from './services/consent.ts';
import { MaintenanceClock } from './services/history.ts';
import { LocalMailSink } from './services/mail.ts';
import { NumericApproval } from './services/numeric.ts';
import { Evaluator } from './services/evaluator.ts';
import { Intake } from './services/intake.ts';
import { Editorial } from './services/editorial.ts';
import { pageScope, Registry } from './services/registry.ts';
import { Projector, SnapshotFiles } from './services/snapshots.ts';
import { Retirement } from './services/retirement.ts';
import { StaffAccess } from './services/staff.ts';

export function createRuntime(config: AppConfig) {
  const stores = new StoreManager(config);
  const audit = new AuditService(stores, config.clock);
  const staff = new StaffAccess(stores, audit);
  const controls = new Controls(stores, staff, audit);
  const registry = new Registry(stores, audit);
  const snapshots = new SnapshotFiles(config.snapshotDir, config.clock);
  const editorial = new Editorial(stores, staff, audit, snapshots);
  const intake = new Intake(stores, audit);
  const evaluator = new Evaluator(stores, staff, audit);
  const projector = new Projector(stores, snapshots);
  const maintenance = new MaintenanceClock(stores, audit);
  const mail = new LocalMailSink(config.mailDir);
  const suppression = new Suppression(stores);
  const consent = new Consent(stores, audit, mail, suppression);
  const numeric = new NumericApproval(stores, controls, snapshots, audit);
  const delivery = new Delivery(stores, consent, controls, audit, mail, suppression);
  const domains = new Domains(stores, staff, controls, audit, projector);
  const archives = new Archives(stores);
  const retirement = new Retirement(stores, staff, controls, audit, consent, delivery, archives, mail);

  let nextCleanup = 0;
  let nextRetention = 0;
  const failures = new Map<string, number>();
  function failure(envId: string, id: string, action: string, pageId?: string) {
    const key = `${envId}:${id}:${pageId ?? ''}`;
    if (config.clock() < (failures.get(key) ?? 0)) return;
    const environmentType=envId?'environment':'registry';
    failures.set(key, config.clock() + 60_000);
    audit.record({ scope: envId ? { envId, pageId } : {}, actor: { type: 'system', id }, action,
      targetType: pageId ? 'page' : environmentType, targetId: pageId || envId || 'registry', outcome: 'denied' }, 'registry');
  }
  function flushProjections(): void {
    const now = config.clock();
    if (now >= nextCleanup) {
      nextCleanup = now + 60_000;
      try { retirement.finishPending(); } catch { failure('', 'retirement', 'cleanup.unavailable'); }
    }
    const retention = now >= nextRetention;
    if (retention) {
      nextRetention = now + 3_600_000;
      try { audit.retain(); archives.retainRetired(); } catch { failure('', 'retention', 'retention.unavailable'); }
    }
    for (const envId of stores.listActiveEnvironmentIds()) {
      try {
        const environment = stores.getEnvironmentInfo(envId);
        if (!environment) continue;
        const db = stores.environment(envId);
        if (retention) {
          try { archives.maintain(envId, false); } catch { failure(envId, 'archive', 'archive.maintenance-failed'); }
        }
        try { consent.flushVerification(envId); } catch { /* Local verification remains pending when its sink is unavailable. */ }
        try { maintenance.run(envId); }
        catch {
          failure(envId, 'maintenance', 'maintenance.environment-failed');
        }
        try { evaluator.run(envId); }
        catch {
          failure(envId, 'evaluator', 'evaluation.environment-failed');
        }
        const activePages = stores.registry.all<{ page_id: string }>(`SELECT DISTINCT page_id FROM host_bindings
          WHERE env_id=? AND state='active'`, [envId]).map(({ page_id }) => page_id);
        const pending = activePages.length ? db.all<{ page_id: string }>(`SELECT page_id FROM projection_requests
          WHERE env_id=? AND status='pending' AND page_id IN (${activePages.map(() => '?').join(',')})
          GROUP BY page_id ORDER BY MAX(attempts), MIN(requested_at), page_id LIMIT 20`, [envId, ...activePages]) : [];
        for (const item of pending) {
          try {
            projector.publish(pageScope(environment, item.page_id));
          } catch {
            db.run(`UPDATE projection_requests SET attempts = attempts + 1, last_error = 'unavailable'
              WHERE env_id = ? AND page_id = ? AND status = 'pending'`, [envId, item.page_id]);
            failure(envId, 'projector', 'projection.publication-failed', item.page_id);
          }
        }
        try {
          delivery.plan(envId);
          delivery.dispatch(envId);
        } catch {
          failure(envId, 'delivery', 'delivery.environment-failed');
        }
      } catch {
        failure(envId, 'projector', 'projection.environment-failed');
      }
    }
  }

  return { stores, audit, suppression, staff, controls, registry, editorial, intake, evaluator, snapshots, projector, maintenance, mail, consent, numeric,
    delivery, domains, archives, retirement, flushProjections };
}
