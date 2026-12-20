import type { AppConfig } from './config.ts';
import { StoreManager } from './db/stores.ts';
import { AuditService } from './services/audit.ts';
import { Controls } from './services/controls.ts';
import { Archives } from './services/archive.ts';
import { Delivery } from './services/delivery.ts';
import { Domains } from './services/domains.ts';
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
  const consent = new Consent(stores, audit, mail);
  const numeric = new NumericApproval(stores, controls, snapshots, audit);
  const delivery = new Delivery(stores, consent, controls, audit, mail);
  const domains = new Domains(stores, staff, controls, audit, projector);
  const archives = new Archives(stores);
  const retirement = new Retirement(stores, staff, controls, audit, consent, delivery, archives, mail);

  function flushProjections(): void {
    retirement.finishPending();
    for (const envId of stores.listActiveEnvironmentIds()) {
      try {
        const environment = stores.getEnvironmentInfo(envId);
        if (!environment) continue;
        const db = stores.environment(envId);
        try { consent.flushVerification(envId); } catch { /* Local verification remains pending when its sink is unavailable. */ }
        try { maintenance.run(envId); }
        catch {
          audit.record({ scope: { envId }, actor: { type: 'system', id: 'maintenance' }, action: 'maintenance.environment-failed',
            targetType: 'environment', targetId: envId, outcome: 'denied' }, 'registry');
        }
        try { evaluator.run(envId); }
        catch {
          audit.record({ scope: { envId }, actor: { type: 'system', id: 'evaluator' }, action: 'evaluation.environment-failed',
            targetType: 'environment', targetId: envId, outcome: 'denied' }, 'registry');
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
          }
        }
        try {
          delivery.plan(envId);
          delivery.dispatch(envId);
        } catch {
          audit.record({ scope: { envId }, actor: { type: 'system', id: 'delivery' }, action: 'delivery.environment-failed',
            targetType: 'environment', targetId: envId, outcome: 'denied' }, 'registry');
        }
      } catch {
        audit.record({ scope: { envId }, actor: { type: 'system', id: 'projector' }, action: 'projection.environment-failed',
          targetType: 'environment', targetId: envId, outcome: 'denied' }, 'registry');
      }
    }
  }

  return { stores, audit, staff, controls, registry, editorial, intake, evaluator, snapshots, projector, maintenance, mail, consent, numeric,
    delivery, domains, archives, retirement, flushProjections };
}
