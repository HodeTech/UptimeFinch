import { mkdirSync, mkdtempSync } from 'node:fs';
import path from 'node:path';
import { loadConfigFromEnv } from '../src/config.ts';
import { StoreManager } from '../src/db/stores.ts';
import { isContractId } from '../src/domain/contracts.ts';
import { atomicFile, fsyncDirectory } from '../src/lib/atomic-file.ts';
import { createPlatformRuntime, PLATFORM_SCOPE } from '../src/platform-runtime.ts';
import { AuditService } from '../src/services/audit.ts';
import { Registry, utcNow } from '../src/services/registry.ts';
import { StaffAccess } from '../src/services/staff.ts';

const [action, ...args] = process.argv.slice(2);
const config = loadConfigFromEnv();

async function enroll(access: StaffAccess, orgId: string, workforce: boolean): Promise<void> {
  const identity = (number: number) => ({
    email: `operator-${number}@${orgId}.example`, displayName: `${workforce ? 'Workforce' : 'Customer'} operator ${number}`,
  });
  const directory = path.join(access.stores.config.dataDir, 'enrollment');
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const output = mkdtempSync(path.join(directory, `${orgId}-`));
  await access.bootstrapLocalCustody(orgId, [identity(1), identity(2), identity(3)], workforce, (accounts, custody) => {
    accounts.forEach((record, i) => atomicFile(path.join(output, `account-${i + 1}.json`), JSON.stringify(record, null, 2)));
    custody.forEach((record) => atomicFile(path.join(output, `custody-${record.accountId}-${record.custodianId}.json`), JSON.stringify(record, null, 2)));
    fsyncDirectory(directory);
  });
  process.stdout.write(`Synthetic enrollment files saved in ${output}.\n`);
}

if (action === 'platform' && args.length === 0) {
  const platform = createPlatformRuntime(config);
  try {
    const db = platform.access.stores.registry;
    db.run('INSERT OR IGNORE INTO organizations VALUES (?,?,?)', [PLATFORM_SCOPE.orgId, 'Platform operations', utcNow(config.clock)]);
    await enroll(platform.access, PLATFORM_SCOPE.orgId, true);
  } finally { platform.close(); }
} else if ((action === 'capacity' && args.length && args.every(isContractId)) ||
           (action === 'customer' && args.length === 1 && isContractId(args[0]) && args[0] !== PLATFORM_SCOPE.orgId)) {
  const stores = new StoreManager(config);
  const audit = new AuditService(stores, config.clock);
  try {
    if (action === 'capacity') {
      const registry = new Registry(stores, audit);
      stores.registry.transaction(() => args.forEach((id) => registry.addPlacementSlot(id)));
      process.stdout.write('Synthetic capacity registered.\n');
    } else {
      const orgId = args[0]!;
      const hasWorkspace = stores.registry.get(`SELECT 1 FROM local_provisioning p JOIN environments e ON e.id=p.env_id
        JOIN products product ON product.id=e.product_id WHERE product.org_id=? AND p.ready_at IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM environment_retirements r WHERE r.env_id=p.env_id)`, [orgId]);
      if (!hasWorkspace) throw new Error('prepare a private workspace before issuing local accounts');
      await enroll(new StaffAccess(stores, audit), orgId, false);
    }
  } finally { stores.close(); }
} else {
  process.stderr.write('Usage: node --import tsx scripts/commercial-enrollment.ts platform | capacity SLOT [...] | customer ORGANIZATION\n');
  process.exitCode = 1;
}
