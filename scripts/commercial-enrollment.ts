import { mkdirSync, mkdtempSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { loadConfigFromEnv } from '../src/config.ts';
import type { Database } from '../src/db/database.ts';
import { safeDataPath, StoreManager } from '../src/db/stores.ts';
import { isContractId } from '../src/domain/contracts.ts';
import { atomicFile, fsyncDirectory } from '../src/lib/atomic-file.ts';
import { createPlatformRuntime, PLATFORM_SCOPE } from '../src/platform-runtime.ts';
import { AuditService } from '../src/services/audit.ts';
import { BulletinPublisher } from '../src/services/bulletin.ts';
import { Registry, utcNow } from '../src/services/registry.ts';
import { StaffAccess } from '../src/services/staff.ts';

const [action, ...args] = process.argv.slice(2);


function verifyStore(db: Database) {
  if (db.get<{ quick_check: string }>('PRAGMA quick_check')?.quick_check !== 'ok' || db.get('PRAGMA foreign_key_check')) {
    throw new Error('private store did not pass integrity checks');
  }
}

async function enroll(access: StaffAccess, orgId: string, workforce: boolean, requireReady?: () => void): Promise<void> {
  const identity = (number: number) => ({
    email: `operator-${number}@${orgId}.example`, displayName: `${workforce ? 'Workforce' : 'Customer'} operator ${number}`,
  });
  const db = access.stores.registry;
  const directory = path.join(access.stores.config.dataDir, 'enrollment');
  const batch = db.get<{ directory: string }>('SELECT directory FROM local_enrollment_batches WHERE org_id=?', [orgId]);
  if (batch) {
    const existing = safeDataPath(directory, batch.directory);
    const files = readdirSync(existing, { withFileTypes: true }).filter((file) => file.isFile());
    if (files.filter((file) => /^account-[123]\.json$/u.test(file.name)).length !== 3 ||
        files.filter((file) => file.name.startsWith('custody-') && file.name.endsWith('.json')).length !== 6) {
      throw new Error('enrollment files are incomplete; inspect the local recovery record');
    }
    process.stdout.write(`Existing synthetic enrollment files are in ${existing}.\n`);
    return;
  }
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  fsyncDirectory(access.stores.config.dataDir);
  let output = '';
  await access.bootstrapLocalCustody(orgId, [identity(1), identity(2), identity(3)], workforce, (accounts, custody) => {
    requireReady?.();
    output = mkdtempSync(path.join(directory, `${orgId}-`));
    accounts.forEach((record, i) => atomicFile(path.join(output, `account-${i + 1}.json`), JSON.stringify(record, null, 2)));
    custody.forEach((record) => atomicFile(path.join(output, `custody-${record.accountId}-${record.custodianId}.json`), JSON.stringify(record, null, 2)));
    fsyncDirectory(directory);
    db.run('INSERT INTO local_enrollment_batches VALUES (?,?)', [orgId, path.basename(output)]);
  });
  process.stdout.write(`Synthetic enrollment files saved in ${output}.\n`);
}

if ((action === 'platform' || action === 'verify-platform') && args.length === 0) {
  const platform = createPlatformRuntime();
  try {
    const db = platform.access.stores.registry;
    verifyStore(db);
    if (action === 'verify-platform') {
      const admins = db.get<{ total: number }>(`SELECT COUNT(DISTINCT u.id) AS total FROM staff_users u
        JOIN role_grants g ON g.user_id=u.id JOIN local_enrollment_batches b ON b.org_id=g.org_id
        WHERE u.home_org_id=? AND g.org_id=u.home_org_id AND u.status='active' AND u.recovery_pending=0
        AND g.role='org_admin' AND g.active=1 AND g.expires_at>? AND g.product_id IS NULL AND g.env_id IS NULL AND g.page_id IS NULL`,
      [PLATFORM_SCOPE.orgId, utcNow(platform.access.stores.config.clock)]);
      if (!admins || admins.total < 2) throw new Error('restore workforce quorum before upgrading');
    } else {
      db.run('INSERT OR IGNORE INTO organizations VALUES (?,?,?)', [PLATFORM_SCOPE.orgId, 'Platform operations', utcNow(platform.access.stores.config.clock)]);
      await enroll(platform.access, PLATFORM_SCOPE.orgId, true);
    }
  } finally { platform.close(); }
} else if (action === 'bulletin' && args.length === 1 && isContractId(args[0])) {
  const config = loadConfigFromEnv();
  const stores = new StoreManager(config);
  try {
    const envId = args[0]!;
    const environment = stores.getActiveEnvironmentInfo(envId);
    const registry = new Registry(stores, new AuditService(stores, config.clock));
    if (!environment || registry.placementState(environment.orgId, envId) !== 'ready') throw new Error('workspace is unavailable');
    const binding = stores.registry.get<{ hostname: string; fallback_url: string; page_id: string }>(`SELECT h.hostname,h.fallback_url,h.page_id
      FROM local_provisioning p JOIN host_bindings h ON h.id=p.binding_id AND h.env_id=p.env_id
      WHERE p.env_id=? AND h.state<>'retired'`, [envId]);
    const page = binding && stores.environment(envId).get<{ title_en: string }>('SELECT title_en FROM pages WHERE env_id=? AND id=? AND active=1', [envId, binding.page_id]);
    if (!binding || !page) throw new Error('workspace needs an active page and a reserved hostname');
    const publisher = 'local-bulletin-custodian';
    const directory = path.join(config.bulletinDir, 'custody');
    const file = safeDataPath(directory, `${envId}-enrollment.json`);
    const host = new URL(binding.fallback_url).hostname;
    const bulletins = new BulletinPublisher(config.bulletinDir, config.clock);
    try {
      bulletins.provision(host, publisher, page.title_en, `http://${binding.hostname}:${config.port}/`,
        (token) => atomicFile(file, JSON.stringify({ host, publisher, token, revision: 1 })));
      process.stdout.write(`Independent synthetic bulletin ready. Separate custody file saved at ${file}.\n`);
    } finally { bulletins.close(); }
  } finally { stores.close(); }
} else if ((action === 'capacity' && args.length && args.every(isContractId)) ||
           (action === 'customer' && args.length === 1 && isContractId(args[0]) && args[0] !== PLATFORM_SCOPE.orgId)) {
  const config = loadConfigFromEnv();
  const stores = new StoreManager(config);
  const audit = new AuditService(stores, config.clock);
  try {
    if (action === 'capacity') {
      const registry = new Registry(stores, audit);
      verifyStore(stores.registry);
      for (const envId of stores.listActiveEnvironmentIds()) {
        const environment = stores.getActiveEnvironmentInfo(envId);
        if (!environment || registry.placementState(environment.orgId, envId) !== 'ready') {
          throw new Error('an existing private workspace is unavailable');
        }
        verifyStore(stores.environment(envId));
      }
      stores.registry.transaction(() => args.forEach((id) => registry.addPlacementSlot(id)));
      process.stdout.write('Synthetic capacity registered.\n');
    } else {
      const orgId = args[0]!;
      const registry = new Registry(stores, audit);
      const placements = stores.registry.all<{ env_id: string }>(`SELECT e.id AS env_id FROM local_provisioning p JOIN environments e ON e.id=p.env_id
        JOIN products product ON product.id=e.product_id WHERE product.org_id=? AND p.ready_at IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM environment_retirements r WHERE r.env_id=p.env_id)`, [orgId]);
      const requireReady = () => {
        if (!placements.some(({ env_id }) => registry.placementState(orgId, env_id) === 'ready')) {
          throw new Error('verify a prepared private workspace before issuing local accounts');
        }
      };
      requireReady();
      await enroll(new StaffAccess(stores, audit), orgId, false, requireReady);
    }
  } finally { stores.close(); }
} else {
  process.stderr.write('Usage: node --import tsx scripts/commercial-enrollment.ts platform | verify-platform | capacity SLOT [...] | customer ORGANIZATION | bulletin ENVIRONMENT\n');
  process.exitCode = 1;
}
