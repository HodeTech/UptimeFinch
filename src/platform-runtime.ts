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
  const staffOrigin = env.UPTIMEFINCH_PLATFORM_ORIGIN ?? 'http://admin.uptimefinch.localhost:8788';
  const origin = new URL(staffOrigin);
  const proxyPort = env.UPTIMEFINCH_PLATFORM_PROXY_PORT;
  const localOrigin = origin.hostname.endsWith('.localhost') && !!origin.port;
  const proxiedOrigin = origin.protocol === 'https:' && !origin.port && proxyPort !== undefined && /^\d+$/u.test(proxyPort);
  if (!(proxyPort === undefined ? localOrigin : proxiedOrigin) || origin.hostname.endsWith('-bulletin.localhost') ||
      origin.hostname === new URL(customerConfig.staffOrigin).hostname || origin.hostname === customerConfig.serviceHost) {
    throw new Error('platform requires a distinct loopback origin or an HTTPS origin with an explicit loopback proxy port');
  }
  if (origin.hostname !== customerConfig.platformHostname) throw new Error('the customer runtime must reserve the back-office hostname');
  const secret = env.UPTIMEFINCH_PLATFORM_SECRET;
  if (secret === customerConfig.secret) throw new Error('platform and customer credentials must be distinct');
  const dataDir = path.resolve(env.UPTIMEFINCH_PLATFORM_DATA_DIR ?? path.join(customerConfig.dataDir, 'platform-private'));
  if (dataDir === customerConfig.dataDir) throw new Error('workforce and customer identity stores must be distinct');
  const config = createConfig({ staffOrigin, port: Number(proxyPort ?? origin.port), secret, clock: customerConfig.clock, dataDir });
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
