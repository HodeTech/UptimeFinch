import path from 'node:path';
import { createConfig, type AppConfig } from './config.ts';
import { StoreManager } from './db/stores.ts';
import { AuditService } from './services/audit.ts';
import { PublishedBindings } from './services/bindings.ts';
import { Registry } from './services/registry.ts';
import { StaffAccess } from './services/staff.ts';

export const PLATFORM_SCOPE = { orgId: 'platform-operations' };

/** Local workstation adapter with different identity storage and credentials from the customer portal. */
export function createPlatformRuntime(customerConfig: AppConfig, env: NodeJS.ProcessEnv = process.env) {
  const staffOrigin = env.STATUSTIDE_PLATFORM_ORIGIN ?? 'http://admin.statustide.localhost:8788';
  const origin = new URL(staffOrigin);
  if (!origin.hostname.endsWith('.localhost') || !origin.port || origin.hostname.endsWith('-bulletin.localhost') ||
      origin.hostname === new URL(customerConfig.staffOrigin).hostname || origin.hostname === customerConfig.serviceHost) {
    throw new Error('platform requires a distinct synthetic hostname and explicit port');
  }
  if (origin.hostname !== customerConfig.platformHostname) throw new Error('the customer runtime must reserve the back-office hostname');
  const secret = env.STATUSTIDE_PLATFORM_SECRET;
  if (secret === customerConfig.secret) throw new Error('platform and customer credentials must be distinct');
  const config = createConfig({ staffOrigin, port: Number(origin.port), secret, clock: customerConfig.clock,
    dataDir: path.join(customerConfig.dataDir, 'platform-private') });
  const customerStores = new StoreManager(customerConfig);
  const publicBindings = new PublishedBindings(customerConfig.publicBindingsDir, customerConfig.clock);
  if (publicBindings.hasArtifact(origin.hostname) ||
      customerStores.registry.get("SELECT 1 FROM host_bindings WHERE hostname=? AND state<>'retired'", [origin.hostname])) {
    customerStores.close();
    throw new Error('back-office hostname is already assigned to a status page');
  }
  const stores = new StoreManager(config);
  const audit = new AuditService(stores, config.clock);
  const access = new StaffAccess(stores, audit);
  const registry = new Registry(customerStores, new AuditService(customerStores, customerConfig.clock));
  return { access, audit, registry, close: () => { customerStores.close(); stores.close(); } };
}
