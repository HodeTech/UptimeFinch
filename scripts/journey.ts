import { mkdirSync, existsSync, readFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { serve } from '@hono/node-server';
import { createConfig } from '../src/config.ts';
import { Database } from '../src/db/database.ts';
import { createRuntime } from '../src/runtime.ts';
import { createPlatformRuntime, PLATFORM_SCOPE } from '../src/platform-runtime.ts';
import { randomToken } from '../src/lib/crypto.ts';
import { atomicFile } from '../src/lib/atomic-file.ts';
import { Identity, ensure } from '../src/journey/identity.ts';
import { Applications } from '../src/journey/applications.ts';
import { Desk, reviewChannel, workforce } from '../src/journey/review.ts';
import { management } from '../src/journey/management.ts';
import { utcNow } from '../src/services/registry.ts';

process.umask(0o077);
const root = resolve('data/journey');
const inbox = join(root, 'test-inbox');
mkdirSync(inbox, { recursive: true, mode: 0o700 });
function privateKey(name: string) {
  const file = join(root, name + '.key');
  if (!existsSync(file)) {
    ensure(!existsSync(join(root, name, 'registry.sqlite')), 503);
    atomicFile(file, randomToken());
  }
  return readFileSync(file, 'utf8');
}
const runtime = createRuntime(
  createConfig({
    dataDir: join(root, 'customer'),
    secret: privateKey('customer'),
    staffOrigin: 'http://localhost:8897',
    port: 8897,
  })
);
const history = new Database(join(root, 'custody.sqlite'), [], Date.now);
const accounts = new Identity(runtime.stores, (id, email, code, expires) =>
  atomicFile(join(inbox, id + '.json'), JSON.stringify({ email, code, expires }))
);
const apps = new Applications(accounts, runtime.registry, history);
const [action, id, version, domain, party, lineage, result] = process.argv.slice(2);
if (action === 'attest') {
  ensure(id && domain && party && lineage && (result === 'pass' || result === 'failed' || result === 'pending'));
  apps.attest(id, Number(version), domain, party, lineage, result);
  console.log('Recorded synthetic evidence for the named revision.');
  runtime.stores.close();
  history.close();
} else {
  ensure(!action);
  const platform = createPlatformRuntime(
    {
      UPTIMEFINCH_PLATFORM_ORIGIN: 'http://127.0.0.1:8898',
      UPTIMEFINCH_PLATFORM_DATA_DIR: join(root, 'workforce'),
      UPTIMEFINCH_PLATFORM_SECRET: privateKey('workforce'),
    },
    Date.now,
    async () => {
      throw new Error('Operator-created placement is disabled');
    }
  );
  const desk = new Desk(platform.access, reviewChannel(apps));
  if (!desk.db.get('SELECT 1 FROM staff_users LIMIT 1')) {
    const org = PLATFORM_SCOPE.orgId;
    desk.db.run('INSERT OR IGNORE INTO organizations VALUES(?,?,?)', [org, 'Fixture workforce', utcNow(Date.now)]);
    const person = (i: number) => ({ email: 'operator' + i + '@finch.test', displayName: 'Test ' + i });
    await platform.access.bootstrapLocalCustody(org, [person(1), person(2), person(3)], true, (records, custody) => {
      records.forEach((r, i) => {
        atomicFile(join(root, 'operator-' + (i + 1) + '.json'), JSON.stringify(r));
        const roles = [
          ['review', 'portfolio', 'trial', 'support'],
          ['approve', 'trial', 'finance', 'operations', 'audit'],
          [],
        ][i]!;
        for (const role of roles)
          desk.db.run('INSERT INTO capabilities VALUES(?,?,?)', [r.id, role, Date.now() + 30 * 86400000]);
      });
      custody.forEach((item) =>
        atomicFile(join(root, 'custody-' + item.accountId + '-' + item.custodianId + '.json'), JSON.stringify(item))
      );
    });
  }
  for (let i = 0; i < 10; i++) runtime.registry.addPlacementSlot('candidate-' + i);
  const customer = management(apps),
    operators = workforce(desk);
  const endpoints = [
    serve({ hostname: '127.0.0.1', port: 8897, fetch: customer.fetch }),
    serve({ hostname: '127.0.0.1', port: 8898, fetch: operators.fetch }),
  ];
  const worker = setInterval(() => {
    try {
      desk.sync();
      for (const item of apps.db.all<{ id: string; subject: string; kind: string }>(
        'SELECT * FROM account_mail WHERE sent IS NULL ORDER BY at LIMIT 25'
      )) {
        atomicFile(
          join(inbox, item.id + '.json'),
          JSON.stringify({ to: accounts.account(item.subject).email, kind: item.kind })
        );
        apps.db.run('UPDATE account_mail SET sent=? WHERE id=?', [Date.now(), item.id]);
      }
    } catch {
      console.error('Local journey job held. Reconcile pending work before retrying.');
    }
  }, 2000);
  console.log('Open artifacts/journey-site/tr.html · http://localhost:8897/signup · http://127.0.0.1:8898/staff/login');
  function close() {
    clearInterval(worker);
    for (const endpoint of endpoints) endpoint.close();
    history.close();
    platform.close();
    runtime.delivery.close();
    runtime.stores.close();
  }
  process.once('SIGINT', close);
  process.once('SIGTERM', close);
}
