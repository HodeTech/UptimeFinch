import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import assert from 'node:assert/strict';
import test from 'node:test';
import { sha256Hex } from '../src/lib/crypto.ts';
import { migrationsForRelease } from '../src/release/core.ts';
import { journalMigrations } from '../src/release/subscribers/journal.ts';
import { pollUpdates } from '../src/release/reader-data/api-client.ts';
import { parseDraft } from '../src/release/monitoring/sources-policy.ts';
test('platform and journal upgrade baselines are append-only', () => {
  for (const [migrations, start, expected] of [
    [
      migrationsForRelease,
      6,
      [
        '9798e1bd5d6a9fca17adaf32861132b11b2ddda813a317a873a772391e90847a',
        '65b381311a60ef5123b7496775251db47cf6667dbf36d9ebbb603343a7ee5ed5',
        '0bfb30dbfebf04ccd1c81c8a9ce8ec794958c53142467163220aa3ff6a20ed74',
        '3ac58f7efc8dbc363e4722613a91c04e2aed58f5e2c0b0d5fd86005d3aa09688',
        '63130a15487fa93d897ab66b7cfcb2524adac4557132e166f454820bc9143a0c',
        'bfe8ba3323d04fcc9ce7297131c8fecd4be57f778e74148b1dde41f0e96fbe04',
        'fcf26da9e908a4079d42d0180000819cbe07236e2beede52d2eead5fd8e203bc',
        '3d44fb25c68abf899d9c6f6bce401cf7df75cbee501287ab52237de8fc97b3ea',
        'a55b66e63540baecf5fe12a3204c306e3a04325129ac59fcec41ac1e4aafa210',
        '73a71bfab55ac2d8226732986636ab3092ba72aedaac53fd6e9c6b8aa47f5b1f',
        '96b68151cd68d597a104c411244ca3b0aeb66bf16703b52f61dbbe2e3acfd3df',
        '0bc79ebcbcb42c23471804d0811a030d2887b3cdcd53fee576d24985faff0a57',
        '4bcda2e32a8a04c74587b6955af43a7c03bcafa3859b02f82051b2877b831c14',
        '338467f1029b5f226da6d44d289c51e2351f8f468b454ca0a9d45be702a50fbc',
        '60f5e820d3f3b560dcdabf0881c41d995024cb556f5908ca04f9de1d9a5fe390',
        'ea7d0583570a1fee49ff7c6032ad7797ac5ec35dfc6f4c6cc722444aa270c750',
        '403c77cc052d0bc176e570a25b2212a49a46c97bbf87db13870d5ccf6c1600e3',
        '77796ba64bf525ef313322f340e2bea37b9f1ffbf8df2142e615e1680b439ca9',
        '115356417934f9a418e0bdad036f7a55b8fed5e7a08f4134a53384f4d5fcbfa4',
        '6dbbbeeeb0f98d472229bd9001b496ea385ae4fb382b75cec214fa970c136bd1',
        '12f2e0cb2eb90ea759d7e39bffaa78d4962b133e4dd914b2cda3691d91a53a79',
      ],
    ],
    [
      journalMigrations,
      2,
      [
        '8e22fa54aa342c793f5281172ec8f7dbab724167c6c909b5a59815d8ebe20f9a',
        '8c9bfde5593b165d960e7973ebf7264d15f9f35f221884dddf0bb00db951775a',
        '49e182a79014a1c8e6276b6996925e52e4e79de641b260b45d2e12e052e0b033',
      ],
    ],
  ] as const) {
    assert.equal(migrations.length, start + expected.length - 1);
    expected.forEach((digest, offset) =>
      assert.equal(sha256Hex(JSON.stringify(migrations.slice(0, start + offset))), digest)
    );
  }
});
test('the onboarding draft and six wire examples work across both resumption paths', async () => {
  const examples = (path: string) =>
    [...readFileSync('docs/reference/' + path + '.md', 'utf8').matchAll(/```json\n([\s\S]*?)\n```/gu)].map(
      (m) => m[1]!
    );
  const [source] = examples('onboarding-manifest');
  assert.deepEqual(parseDraft(source!), JSON.parse(source!));
  const [first, initial, empty, correct, remove, error] = examples('public-updates').map((x) => JSON.parse(x));
  for (const missed of [true, false]) {
    const db = new DatabaseSync(':memory:');
    const read = (payload: unknown, status = 200) =>
      pollUpdates(db, 'https://status.example.com', 'tr', async () => Response.json(payload, { status }));
    const ready = async (payload: unknown) => {
      const result = await read(payload);
      assert.equal(result.state, 'ready');
      return result;
    };
    assert.equal((await read(first)).state, 'loading');
    assert.equal((await ready(initial)).reports.length, 1);
    assert.equal((await ready(empty)).through, 40);
    if (!missed) assert.equal((await ready(correct)).reports[0]!.revision, 2);
    const result = await ready(remove);
    assert.equal(result.through, 42);
    assert.deepEqual(result.reports, []);
    assert.equal((await read(error, 410)).state, 'resync');
    assert.equal(db.prepare('SELECT checkpoint FROM polling').get()!.checkpoint, 'null');
    db.close();
  }
});
