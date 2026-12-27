// The transient CI unit has no provider configuration and no external network.
import assert from 'node:assert/strict';
import { loadIdentities, rights } from '../src/release/hodeconnect/client.ts';

assert.notEqual(process.getuid(), 0);
assert.equal(process.env.CREDENTIALS_DIRECTORY, '/run/credentials/uf-writer.service');
const identities = loadIdentities('accounts');
for (const right of rights) {
  const grant = identities[right];
  assert.ok(grant, 'Missing synthetic grant for ' + right);
  assert.ok(grant.token === 'synthetic');
  assert.equal(grant.bindingEnd, Date.UTC(2030, 0, 1));
  for (const file of [grant.key, grant.cert, grant.ca]) assert.ok(file.equals(Buffer.from('synthetic')));
}
console.log('All four synthetic LoadCredential grants passed as the unprivileged writer.');
