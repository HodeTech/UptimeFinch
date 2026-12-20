import fs from 'node:fs';
import path from 'node:path';
import { loadConfigFromEnv } from '../src/config.ts';
import { MINUTE_MS, minuteStartOf } from '../src/domain/time.ts';
import { syntheticLearnStack } from '../src/integrations/learnstack.ts';
import { syntheticRelavium } from '../src/integrations/relavium.ts';
import { BulletinPublisher } from '../src/services/bulletin.ts';
import { createRuntime } from '../src/runtime.ts';

const config = loadConfigFromEnv();
const fixture = process.argv[2] ?? 'reference';
if (!['reference', 'education'].includes(fixture)) throw new Error('usage: npm run seed -- [reference|education]');
if (fs.existsSync(config.dataDir) && fs.readdirSync(config.dataDir).length > 0) {
  throw new Error('seed requires a new synthetic data directory');
}
const runtime = createRuntime(config);
const { stores, registry, staff, audit } = runtime;
const fixtureFile = path.join(config.dataDir, 'enrollment');
function enrollmentFile(name: string, contents: unknown) {
  fs.writeFileSync(path.join(fixtureFile, name), JSON.stringify(contents, null, 2), { mode: 0o600, flag: 'wx' });
}
try {
  fs.mkdirSync(fixtureFile, { mode: 0o700 });
  const starts = () => minuteStartOf(config.clock()) + 2 * MINUTE_MS;
  const scopes = fixture === 'education' ? [syntheticLearnStack(registry, runtime.intake, starts(), config.port).scope,
    syntheticRelavium(registry, runtime.intake, starts(), config.port).scope] : ['alpha', 'beta'].map((key) => registry.seedPage({
    orgId: 'local-review', productId: key, envId: `${key}-review`, productName: key === 'alpha' ? 'Alpha' : 'Beta',
    environmentName: 'Synthetic review', key: 'status',
    titles: { en: `${key === 'alpha' ? 'Alpha' : 'Beta'} service status`, tr: `${key === 'alpha' ? 'Alpha' : 'Beta'} hizmet durumu` },
    hostname: `${key}.localhost`, fallbackUrl: `http://${key}-bulletin.localhost:${config.port}/`,
    items: [
      { key: 'entry', labels: { en: 'Service entry', tr: 'Hizmet girişi' }, kind: 'measured' },
      { key: 'support', labels: { en: 'Support', tr: 'Destek' }, kind: 'manual' },
    ],
  }));
  const first = scopes[0]!;
  const orgId = first.orgId;
  const accounts = await staff.bootstrapLocalCustody(orgId, [
    { email: 'review-admin-one@example.test', displayName: 'Review administrator one' },
    { email: 'review-admin-two@example.test', displayName: 'Review administrator two' },
    { email: 'review-publisher@example.test', displayName: 'Review communications owner' },
  ], true, (identities, custody) => {
    identities.forEach((identity, index) => enrollmentFile(`account-${index + 1}.json`, identity));
    for (const item of custody) enrollmentFile(`custody-${item.accountId}-${item.custodianId}.json`, item);
  });
  const publisher = accounts[2]!;
  stores.registry.transaction(() => {
    const expires = Math.floor(config.clock() / 1_000) * 1_000 + 24 * 60 * 60_000;
    const grantId = staff.insertGrant(publisher.id, 'communications_owner', first, 'local-seed', 'local-seed', 'bootstrap', expires);
    audit.record({ scope: first, actor: { type: 'bootstrap', id: 'local-seed' }, action: 'staff.fixture-grant',
      targetType: 'staff', targetId: publisher.id, outcome: 'allowed', detail: { grantId } }, 'registry');
  });
  const bulletin = new BulletinPublisher(config.bulletinDir, config.clock);
  try {
    for (const scope of scopes) {
      runtime.projector.publish(scope);
      const host = `${scope.productId}-bulletin.localhost`;
      const main = fixture === 'education' ? `${scope.envId}.localhost` : `${scope.productId}.localhost`;
      const publisher = `custodian-${scope.productId}`;
      const token = bulletin.provision(host, publisher, `${scope.productId} independent bulletin`, `http://${main}:${config.port}/`);
      enrollmentFile(`bulletin-${scope.productId}.json`, { host, publisher, token, revision: 1 });
    }
  } finally { bulletin.close(); }
  process.stdout.write(`Synthetic enrollment and separate custody files created at ${fixtureFile}.\n`);
  const main = fixture === 'education' ? `${first.envId}.localhost` : `${first.productId}.localhost`;
  process.stdout.write(`Reader http://${main}:${config.port}/\nStaff ${config.staffOrigin}/staff/login\n`);
} finally {
  try { runtime.delivery.close(); } finally { stores.close(); }
}
