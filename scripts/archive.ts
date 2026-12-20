import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createConfig, loadConfigFromEnv } from '../src/config.ts';
import { StoreManager } from '../src/db/stores.ts';
import { isContractId } from '../src/domain/contracts.ts';
import { StaffAccess } from '../src/services/staff.ts';
import { AuditService } from '../src/services/audit.ts';
import { Archives } from '../src/services/archive.ts';

const [action, env, revision] = process.argv.slice(2);
if (!isContractId(env) || !['capture','checkpoint','restore','retain','reconcile-suppression'].includes(action ?? '')) {
  throw new Error('usage: npm run archive -- capture|checkpoint|restore|retain|reconcile-suppression ENVIRONMENT_ID [RESTORE_REVISION or RESTORE_DATA_DIR]');
}
const config = loadConfigFromEnv();
const stores = new StoreManager(config);
const archives = new Archives(stores);
try {
  if (action === 'capture' || action === 'checkpoint') {
    console.log(JSON.stringify(archives.capture(env, action === 'checkpoint')));
  } else if (action === 'retain') {
    console.log(JSON.stringify(archives.retain(env)));
  } else if (action === 'reconcile-suppression') {
    if (!revision?.trim() || !fs.statSync(path.join(revision, 'registry.sqlite')).isFile()) throw new Error('provide the isolated restore directory');
    const target = new StoreManager(createConfig({ dataDir: revision, secret: config.secret }));
    try {
      archives.reconcileSuppression(env, target);
      console.log(JSON.stringify({ suppression: 'reconciled', sendAuthority: 'held' }));
    } finally { target.close(); }
  } else {
    const selectedRevision = revision === undefined ? undefined : Number(revision);
    const archived = archives.read(env, selectedRevision);
    if (!archived) throw new Error('no verified archive');
    const isolation = fs.mkdtempSync(path.join(os.tmpdir(), 'uptimefinch-isolated-restore-'));
    const target = new StoreManager(createConfig({ dataDir: isolation, secret: config.secret }));
    try {
      const { organization, product } = archived.entry;
      if (!isContractId(organization) || !isContractId(product)) throw new Error('invalid archive scope');
      const at = new Date(archived.capturedAt).toISOString().replace(/\.\d{3}Z$/u, 'Z');
      target.registry.run('INSERT INTO organizations VALUES (?,?,?)', [organization,'Isolated archive',at]);
      target.registry.run('INSERT INTO products VALUES (?,?,?,?)', [product,organization,'Isolated archive',at]);
      target.registry.run('INSERT INTO environments VALUES (?,?,?,0,?)', [env,product,'Isolated archive',at]);
      const restored = archives.restore(env, target, config.clock(), selectedRevision);
      const issuer = new StaffAccess(target, new AuditService(target, target.config.clock));
      const admins = await issuer.bootstrap(organization, [
        { email: 'restore-reviewer-one@example.test', displayName: 'Restore reviewer one' },
        { email: 'restore-reviewer-two@example.test', displayName: 'Restore reviewer two' },
      ]);
      for (const [index, admin] of admins.entries()) {
        fs.writeFileSync(path.join(isolation, `reviewer-${index+1}.json`), JSON.stringify(admin), { mode: 0o600, flag: 'wx' });
      }
      console.log(JSON.stringify({ directory: isolation, suppression: 'held', ...restored }));
    } finally { target.close(); }
  }
} finally { stores.close(); }
