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
const runtime = createRuntime(config);
const { stores, registry, staff, audit } = runtime;
const fixtureFile = path.join(config.dataDir, 'enrollment');
if (stores.listEnvironmentIds().length > 0) {
  stores.close();
  throw new Error('seed requires a new synthetic data directory');
}
fs.mkdirSync(fixtureFile, { mode: 0o700 });
function enrollmentFile(name: string, contents: unknown) {
  fs.writeFileSync(path.join(fixtureFile, name), JSON.stringify(contents, null, 2), { mode: 0o600, flag: 'wx' });
}
try {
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
  const administrators = await staff.bootstrap(orgId, [
    { email: 'review-admin-one@example.test', displayName: 'Review administrator one' },
    { email: 'review-admin-two@example.test', displayName: 'Review administrator two' },
  ]);
  const firstAdmin = administrators[0]!;
  const secondAdmin = administrators[1]!;
  const challenge = await staff.beginLogin(firstAdmin.email, firstAdmin.password);
  const { totpCode } = await import('../src/lib/crypto.ts');
  const now = Math.floor(config.clock() / 1_000) * 1_000;
  const login = staff.finishLogin(challenge.challenge, challenge.csrf, totpCode(firstAdmin.totpSecret, now - 30_000));
  staff.reverify(login.session, totpCode(firstAdmin.totpSecret, now));
  const publisher = await staff.invite(login.session, orgId, 'review-publisher@example.test', 'Review communications owner');
  stores.registry.transaction(() => {
    const expires = Math.floor(config.clock() / 1_000) * 1_000 + 24 * 60 * 60_000;
    const grantId = staff.insertGrant(publisher.id, 'communications_owner', first, 'local-seed', 'local-seed', 'bootstrap', expires);
    audit.record({ scope: first, actor: { type: 'bootstrap', id: 'local-seed' }, action: 'staff.fixture-grant',
      targetType: 'staff', targetId: publisher.id, outcome: 'allowed', detail: { grantId } }, 'registry');
  });
  const accounts = [firstAdmin, secondAdmin, publisher];
  for (const [index, account] of accounts.entries()) {
    const [first, second] = accounts.filter((person) => person.id !== account.id);
    if (!first || !second) throw new Error('missing synthetic custodians');
    enrollmentFile(`account-${index + 1}.json`, account);
    const recovery = stores.registry.transaction(() => staff.setRecoveryCodes(account.id, [first.id, second.id]));
    for (const item of recovery) enrollmentFile(`custody-${account.id}-${item.custodianId}.json`, item);
  }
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
  runtime.delivery.close();
  stores.close();
}
