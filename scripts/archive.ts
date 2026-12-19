import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createConfig, loadConfigFromEnv } from '../src/config.ts';
import { StoreManager } from '../src/db/stores.ts';
import { isContractId } from '../src/domain/contracts.ts';
import { Archives } from '../src/services/archive.ts';

const [action, env] = process.argv.slice(2);
if (!isContractId(env) || !['capture','checkpoint','restore','retain'].includes(action ?? '')) {
  throw new Error('usage: npm run archive -- capture|checkpoint|restore|retain ENVIRONMENT_ID');
}
const config = loadConfigFromEnv();
const stores = new StoreManager(config);
const archives = new Archives(stores);
try {
  if (action === 'capture' || action === 'checkpoint') {
    console.log(JSON.stringify(archives.capture(env, action === 'checkpoint')));
  } else if (action === 'retain') {
    console.log(JSON.stringify(archives.retain(env)));
  } else {
    const archived = archives.read(env);
    if (!archived) throw new Error('no verified archive');
    const isolation = fs.mkdtempSync(path.join(os.tmpdir(), 'statustide-isolated-restore-'));
    const target = new StoreManager(createConfig({ dataDir: isolation, secret: config.secret }));
    try {
      const { organization, product } = archived.entry;
      if (!isContractId(organization) || !isContractId(product)) throw new Error('invalid archive scope');
      const at = new Date(archived.capturedAt).toISOString().replace(/\.\d{3}Z$/u, 'Z');
      target.registry.run('INSERT INTO organizations VALUES (?,?,?)', [organization,'Isolated archive',at]);
      target.registry.run('INSERT INTO products VALUES (?,?,?,?)', [product,organization,'Isolated archive',at]);
      target.registry.run('INSERT INTO environments VALUES (?,?,?,0,?)', [env,product,'Isolated archive',at]);
      console.log(JSON.stringify({ directory: isolation, ...archives.restore(env, target, config.clock()) }));
    } finally { target.close(); }
  }
} finally { stores.close(); }
