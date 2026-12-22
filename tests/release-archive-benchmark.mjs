import { readFileSync } from 'node:fs';
import { release } from './support/release.ts';
import { seedMonitor } from './support/monitors.ts';
import { messages } from '../src/release/publication.ts';
import { approvePublication } from '../src/release/identity.ts';
import assert from 'node:assert/strict';
import test from 'node:test';
test('rebinding with 10000 prior incidents across 50 services', async (t) => {
  const { store, signIn } = release(t),
    { db } = store;
  const { principal } = await signIn('management', 'owner@one.test');
  const { page, keys } = seedMonitor(store, principal, {
    plan: 'scale',
    services: Array.from({ length: 50 }, (_, i) => 'Item ' + i),
  });
  const sql = readFileSync('src/release/publication.ts', 'utf8').match(/`(WITH latest AS MATERIALIZED[^`]+)`/u)[1];
  console.log(
    db
      .all('EXPLAIN QUERY PLAN ' + sql, Array.from({ length: sql.split('?').length - 1 }, () => page))
      .map((x) => x.detail)
      .filter((x) => /archive|notice|scope/.test(x))
      .join('\n')
  );
  db.transaction(() => {
    const add = db.raw.prepare(
      "INSERT INTO notices(page,service,kind,translations,at,edited) VALUES(?,'Item 0','incident',?,?,?)"
    );
    for (let i = 0; i < 10000; i++) {
      const id = add.run(page, '{"en":"message","tr":"ileti"}', store.now, store.now).lastInsertRowid;
      approvePublication(store, page, Number(id), principal, false, keys);
    }
  });
  const lookup = (expected) => {
    const ms = [];
    for (let i = 0; i < 30; i++) {
      const started = performance.now();
      const results = messages(store, page);
      ms.push(performance.now() - started);
      assert.equal(results.length, expected);
    }
    return ms.toSorted((a, b) => a - b)[15].toFixed(3);
  };
  console.log('prior binding median ms', lookup(30));
  db.run("UPDATE pages SET proof='new'");
  console.log('new binding median ms', lookup(0));
});
