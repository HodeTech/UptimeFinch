import { readdirSync, lstatSync, unlinkSync, mkdirSync, existsSync, readFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { createAdaptorServer } from '@hono/node-server';
import { createConfig } from '../src/config.ts';
import { Database } from '../src/db/database.ts';
import { createRuntime } from '../src/runtime.ts';
import { createPlatformRuntime, PLATFORM_SCOPE } from '../src/platform-runtime.ts';
import { randomToken } from '../src/lib/crypto.ts';
import { atomicFile } from '../src/lib/atomic-file.ts';
import { Identity, ensure } from '../src/journey/identity.ts';
import { Applications } from '../src/journey/applications.ts';
import { Desk, reviewChannel, workforce } from '../src/journey/review.ts';
import { Pages } from '../src/journey/pages.ts';
import { Operations } from '../src/journey/operations.ts';
import { portfolio } from '../src/journey/portfolio.ts';
import { activateFixtureBinding } from './fixture-binding.ts';
import { createPublicApp } from '../src/web/public.ts';
import { addConsentRoutes } from '../src/web/consent.ts';
import { management } from '../src/journey/management.ts';
import { utcNow } from '../src/services/registry.ts';

// The staging bundle must never open TCP listeners on a shared host.
const isolated = import.meta.privateJourney === true;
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
    port: 8899,
  })
);
const history = new Database(join(root, 'custody.sqlite'), [], Date.now);
const accounts = new Identity(runtime.stores, (id, email, code, expires) =>
  atomicFile(join(inbox, id + '.json'), JSON.stringify({ email, code, expires }))
);
const apps = new Applications(accounts, runtime.registry, history);
const [action, id, version, domain, party, lineage, result] = process.argv.slice(2);
if (action === 'sponsor') {
  ensure(id && version && domain && party && lineage && !result);
  new Operations(apps).billing.sponsor(id, version, domain, party, Date.parse(lineage));
  console.log('Recorded a zero-charge Scale fixture.');
  runtime.stores.close();
  history.close();
} else if (action === 'attest') {
  ensure(
    process.argv.length === 9 &&
      id &&
      domain &&
      party &&
      lineage &&
      (result === 'pass' || result === 'failed' || result === 'pending')
  );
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
          ['approve', 'trial', 'finance', 'operations', 'audit', 'support'],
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
  const ops = new Operations(apps);
  const pages = new Pages(ops, runtime, (scope) => activateFixtureBinding(runtime.stores, scope));
  const customer = management(apps, pages),
    operators = workforce(desk, portfolio(ops, desk));
  const reader = createPublicApp(runtime.stores.config, pages.directory, pages.consent, pages.readLocale);
  addConsentRoutes(reader, runtime.stores.config, pages.consent);
  const endpoints = (
    [
      [8899, 'reader', reader.fetch],
      [8897, 'management', customer.fetch],
      [8898, 'workforce', operators.fetch],
    ] as const
  ).map(([port, name, fetch]) => {
    const server = createAdaptorServer({ fetch });
    if (isolated) server.listen('/run/uptimefinch-journey/' + name + '.sock');
    else server.listen(port, '127.0.0.1');
    return server;
  });
  let nextPurge = 0;
  let nextTick = 0;
  const worker = setInterval(() => {
    try {
      desk.sync();
    } catch {
      console.error('Review queue sync held.');
    }
    try {
      if (Date.now() >= nextTick) {
        nextTick = Date.now() + 15000;
        ops.reconcileWitnesses();
        pages.tick();
        ops.billing.reminders();
        runtime.retirement.finishPending();
        if (Date.now() >= nextPurge) {
          nextPurge = Date.now() + 60000;
          ops.purge();
          desk.purge();
          for (const item of readdirSync(inbox, { withFileTypes: true })) {
            if (!item.isFile() || !item.name.endsWith('.json')) continue;
            const file = join(inbox, item.name);
            const age = Date.now() - lstatSync(file).mtimeMs;
            if (age > 600000 && (age > 30 * 86400000 || Object.hasOwn(JSON.parse(readFileSync(file, 'utf8')), 'code')))
              unlinkSync(file);
          }
        }
      }
    } catch {
      console.error('Pending local projection, reminder or withdrawal.');
    }
    try {
      accounts.flush((id, to, kind) => atomicFile(join(inbox, id + '.json'), JSON.stringify({ to, kind })));
    } catch {
      console.error('Local journey job held. Reconcile pending work before retrying.');
    }
  }, 2000);
  if (!isolated)
    console.log(
      'Open artifacts/journey-site/tr.html · http://localhost:8897/signup · http://127.0.0.1:8898/staff/login'
    );
  const close = () => {
    clearInterval(worker);
    let pending = endpoints.length;
    for (const endpoint of endpoints)
      endpoint.close(() => {
        if (--pending !== 0) return;
        history.close();
        platform.close();
        runtime.delivery.close();
        runtime.stores.close();
      });
  };
  process.once('SIGINT', close);
  process.once('SIGTERM', close);
}
