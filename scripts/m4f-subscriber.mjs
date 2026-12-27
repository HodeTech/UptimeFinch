// Synthetic only. The caller supplies the isolated HodeConnect sink, never an outbound transport.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { generateTotpSecret, randomToken } from '../src/lib/crypto.ts';
import { Store } from '../src/release/core.ts';
import { oneClickUrl } from '../src/release/subscribers/consent.ts';
import { Journal } from '../src/release/subscribers/journal.ts';
import { removals } from '../src/release/subscribers/routes.ts';

export async function subscriberExercise(deliver) {
  const store = new Store(':memory:', {
    secret: randomToken(),
    from: 'app@example.org',
    staff: [
      {
        name: 'Operator',
        email: 'operator@example.org',
        roles: ['operations', 'sales', 'support', 'integrations'],
        factor: generateTotpSecret(),
      },
    ],
  });
  const journal = new Journal(':memory:', store.clock, true);
  try {
    const generation = randomToken();
    journal.register(store, generation, 'example.invalid', 'a');
    const url = oneClickUrl(store, generation, 'tr', 'p' + randomBytes(16).toString('hex'));
    const delivered = await deliver(url);
    assert.ok(delivered === url, 'Synthetic unsubscribe link did not round-trip');
    // Exercise the independent withdrawal endpoint in process with no network requests.
    const app = removals(() => journal);
    const scan = await app.request(delivered);
    assert.equal(scan.status, 410);
    assert.equal(scan.headers.get('set-cookie'), null);
    assert.ok(journal.removable(store, generation));
    for (const body of [new URLSearchParams(), new FormData()]) {
      body.append('List-Unsubscribe', 'One-Click');
      const response = await app.request(delivered, { method: 'POST', body });
      assert.equal(response.status, 204);
      assert.equal(response.headers.get('location'), null);
      assert.equal(response.headers.get('set-cookie'), null);
      assert.ok(!journal.removable(store, generation));
    }
    assert.equal(journal.db.all('SELECT seq FROM revocation').length, 1);
  } finally {
    journal.db.close();
    store.db.close();
  }
}
