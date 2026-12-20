import { isAbsolute } from 'node:path';
import { createConfig, type Clock } from './config.ts';
import { StoreManager } from './db/stores.ts';
import { AuditService } from './services/audit.ts';
import { placementClient, type Placement } from './services/placement.ts';
import { StaffAccess } from './services/staff.ts';

export const PLATFORM_SCOPE = { orgId: 'platform-operations' };

/** This process never loads customer configuration, secrets or database files. */
export function createPlatformRuntime(env: NodeJS.ProcessEnv = process.env, clock: Clock = Date.now, adapter?: Placement) {
  const staffOrigin = env.UPTIMEFINCH_PLATFORM_ORIGIN ?? 'http://127.0.0.1:8788';
  const origin = new URL(staffOrigin);
  const proxyPort = env.UPTIMEFINCH_PLATFORM_PROXY_PORT;
  const dataDir = env.UPTIMEFINCH_PLATFORM_DATA_DIR;
  const secret = env.UPTIMEFINCH_PLATFORM_SECRET;
  if (!dataDir || !isAbsolute(dataDir) || env.UPTIMEFINCH_SECRET !== undefined || env.UPTIMEFINCH_DATA_DIR !== undefined) {
    throw new Error('workforce requires a private absolute data directory and no customer credentials');
  }
  if (proxyPort === undefined ? origin.hostname !== '127.0.0.1' || !origin.port :
    origin.protocol !== 'https:' || origin.port || !/^\d+$/u.test(proxyPort)) {
    throw new Error('use a distinct loopback origin or HTTPS with a loopback proxy port');
  }
  const placement = adapter ?? placementClient(env.UPTIMEFINCH_PLACEMENT_SOCKET ?? '');
  const config = createConfig({ staffOrigin, port: Number(proxyPort ?? origin.port), trustedProxy: proxyPort !== undefined,
    secret, clock, dataDir });
  const stores = new StoreManager(config);
  try {
    const audit = new AuditService(stores, config.clock);
    const access = new StaffAccess(stores, audit);
    return { access, audit, placement, close: () => stores.close() };
  } catch (error) {
    stores.close();
    throw error;
  }
}
