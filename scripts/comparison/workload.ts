import assert from 'node:assert/strict';
import { trialMs } from '../../src/journey/applications.ts';
import type { Batch, Stores, Statement } from './stores.ts';

const tenants = ['north', 'south'] as const;
type Tenant = (typeof tenants)[number];
const registry = [
  `CREATE TABLE applications (tenant TEXT PRIMARY KEY, operation TEXT UNIQUE NOT NULL, revision INTEGER NOT NULL,
    state TEXT NOT NULL, valid_until BIGINT NOT NULL, reviewer TEXT NOT NULL, approver TEXT NOT NULL, CHECK (reviewer <> approver))`,
  `CREATE TABLE terms (tenant TEXT NOT NULL, operation TEXT PRIMARY KEY, lineage TEXT UNIQUE NOT NULL,
    started BIGINT NOT NULL, deadline BIGINT NOT NULL, UNIQUE(tenant,operation), CHECK (deadline = started + ${trialMs}))`,
  'CREATE TABLE members (tenant TEXT NOT NULL, operation TEXT PRIMARY KEY, FOREIGN KEY(tenant,operation) REFERENCES terms(tenant,operation))',
  'CREATE TABLE audit (tenant TEXT NOT NULL, operation TEXT PRIMARY KEY, FOREIGN KEY(tenant,operation) REFERENCES terms(tenant,operation))',
  `CREATE TABLE jobs (tenant TEXT NOT NULL, operation TEXT PRIMARY KEY,
    fence INTEGER NOT NULL DEFAULT 0, leased BIGINT NOT NULL DEFAULT 0, sent INTEGER NOT NULL DEFAULT 0, FOREIGN KEY(tenant,operation) REFERENCES terms(tenant,operation))`,
];
const history = [
  `CREATE TABLE claims (tenant TEXT NOT NULL, lineage TEXT PRIMARY KEY, operation TEXT UNIQUE NOT NULL,
  revision INTEGER NOT NULL, started BIGINT)`,
  'CREATE TABLE accepted (tenant TEXT NOT NULL, operation TEXT PRIMARY KEY, fence INTEGER NOT NULL)',
];
const environment = [
  `CREATE TABLE editions (tenant TEXT NOT NULL, page TEXT NOT NULL, revision INTEGER NOT NULL,
  PRIMARY KEY (tenant,page,revision))`,
];
const now = Date.UTC(2026, 11, 21);
const receipt = `SELECT started,deadline FROM terms
  JOIN applications USING (tenant,operation)
  JOIN members USING (tenant,operation)
  JOIN audit USING (tenant,operation)
  JOIN jobs USING (tenant,operation)
  WHERE tenant=? AND operation=? AND lineage=? AND revision=1 AND state='ready'`;

// Model a frozen, already verified organization, product lineage and application revision.
// The rehearsal has no public binding, credentials, real accounts or external effects.
export async function initialize(s: Stores) {
  await s.migrate('registry', registry);
  await s.migrate('history', history);
  for (const tenant of tenants) {
    await s.migrate(tenant, [
      environment[0]!.replace('tenant TEXT NOT NULL', `tenant TEXT NOT NULL CHECK (tenant='${tenant}')`),
    ]);
    const batch = s.db(tenant);
    const other = tenant === 'north' ? 'south' : 'north';
    await assert.rejects(batch([['SELECT * FROM editions']], other), /binding/u);
    await assert.rejects(
      batch([['INSERT INTO editions VALUES (?,?,?)', other, 'main', 1]], tenant),
      /constraint|row-level/iu
    );
    await s.db('registry')(
      [
        [
          'INSERT INTO applications VALUES (?,?,1,?,?,?,?)',
          tenant,
          'op-' + tenant,
          'approved',
          now + 60_000,
          'reviewer',
          'approver',
        ],
      ],
      tenant
    );
  }
  await s.migrate('restore', environment);
}

async function reserve(s: Stores, tenant: Tenant, operation: string, lineage: string) {
  const [, claims] = await s.db('history')(
    [
      [
        'INSERT INTO claims (tenant,lineage,operation,revision) VALUES (?,?,?,1) ON CONFLICT DO NOTHING',
        tenant,
        lineage,
        operation,
      ],
      ['SELECT operation,started FROM claims WHERE tenant=? AND lineage=? AND revision=1', tenant, lineage],
    ],
    tenant
  );
  assert.equal(claims?.[0]?.operation, operation, 'lineage held for reconciliation');
  return claims![0]!.started;
}

async function activate(s: Stores, tenant: Tenant, at: number, fault?: 'placement' | 'commit' | 'response') {
  const operation = 'op-' + tenant;
  const lineage = 'product-' + tenant;
  if (s.recovering) {
    const [claims] = await s.db('history')(
      [['SELECT started FROM claims WHERE tenant=? AND lineage=? AND operation=?', tenant, lineage, operation]],
      tenant
    );
    assert.ok(claims?.[0]?.started != null, 'pending history requires reconciliation');
    const [accepted] = await s.db('history')(
      [['SELECT fence FROM accepted WHERE tenant=? AND operation=?', tenant, operation]],
      tenant
    );
    const [job] = await s.db('registry')(
      [['SELECT fence FROM jobs WHERE tenant=? AND operation=? AND sent=1', tenant, operation]],
      tenant
    );
    assert.ok(accepted?.length === 1 && job?.[0]?.fence === accepted[0]!.fence, 'delivery needs reconciliation');
  }
  const started = await reserve(s, tenant, operation, lineage);
  const reg = s.db('registry');
  if (started != null) {
    const rows = (await reg([[receipt, tenant, operation, lineage]], tenant))[0]!;
    assert.equal(Number(rows[0]?.started), Number(started), 'restored term needs reconciliation');
    return rows[0]!;
  }
  if (fault === 'placement') throw new Error('unavailable');
  const [, staged] = await s.db(tenant)(
    [
      ['INSERT INTO editions VALUES (?,?,1) ON CONFLICT DO NOTHING', tenant, 'main'],
      ['SELECT revision FROM editions WHERE tenant=? AND page=? AND revision=1', tenant, 'main'],
    ],
    tenant
  );
  assert.equal(staged?.[0]?.revision, 1);
  const effects: Statement[] = ['members', 'audit', 'jobs'].map((table) => [
    `INSERT INTO ${table} (tenant,operation) SELECT tenant,operation FROM terms
      WHERE tenant=? AND operation=? ON CONFLICT DO NOTHING`,
    tenant,
    operation,
  ]);
  const result = await reg(
    [
      [
        `INSERT INTO terms SELECT tenant,operation,?,?,? FROM applications
      WHERE tenant=? AND operation=? AND revision=1 AND state='approved' AND valid_until>?
      ON CONFLICT DO NOTHING`,
        lineage,
        at,
        at + trialMs,
        tenant,
        operation,
        at,
      ],
      ...effects,
      [
        `UPDATE applications SET state='ready' WHERE tenant=? AND operation=? AND state='approved'
        AND EXISTS (SELECT 1 FROM terms WHERE tenant=? AND operation=?)`,
        tenant,
        operation,
        tenant,
        operation,
      ],
      ...(fault === 'commit' ? [['INSERT INTO terms SELECT * FROM terms WHERE tenant=?', tenant] as Statement] : []),
      [receipt, tenant, operation, lineage],
    ],
    tenant
  );
  const row = result.at(-1)?.[0];
  assert.ok(row, 'no eligible approval');
  if (fault === 'response') throw new Error('lost response');
  await s.db('history')(
    [
      [
        'UPDATE claims SET started=? WHERE tenant=? AND operation=? AND started IS NULL',
        Number(row.started),
        tenant,
        operation,
      ],
    ],
    tenant
  );
  return row;
}

async function lease(registryDb: Batch, tenant: Tenant) {
  const claim = (at: number) =>
    registryDb(
      [
        [
          `UPDATE jobs SET fence=fence+1,leased=?
    WHERE tenant=? AND sent=0 AND leased<=? RETURNING fence`,
          at + 1000,
          tenant,
          at,
        ],
      ],
      tenant
    );
  const finish = (at: number, fence: number) =>
    registryDb(
      [
        [
          `UPDATE jobs SET sent=1
    WHERE tenant=? AND sent=0 AND leased>? AND fence=? RETURNING fence`,
          tenant,
          at,
          fence,
        ],
      ],
      tenant
    );
  const competing = await Promise.all([claim(now), claim(now)]);
  assert.deepEqual(competing.flat(2), [{ fence: 1 }]);
  assert.deepEqual(await finish(now + 1000, 1), [[]]);
  assert.deepEqual(await claim(now + 1000), [[{ fence: 2 }]]);
  assert.deepEqual(await finish(now + 1001, 1), [[]]);
  assert.deepEqual(await finish(now + 1002, 2), [[{ fence: 2 }]]);
  assert.deepEqual(await claim(now + 2000), [[]]);
}

export async function activationCases(s: Stores) {
  const reg = s.db('registry');
  await s.migrate('restore', registry);
  const restored: Stores = { ...s, recovering: true, db: (name) => s.db(name === 'registry' ? 'restore' : name) };
  await assert.rejects(activate(s, 'north', now, 'placement'), /unavailable/u);
  await assert.rejects(activate(s, 'north', now, 'commit'), /unique|duplicate/iu);
  await assert.rejects(activate(s, 'north', now + 60_000), /eligible/u);
  for (const table of ['terms', 'jobs', 'members', 'audit']) {
    assert.deepEqual(await reg([[`SELECT * FROM ${table} WHERE tenant=?`, 'north']], 'north'), [[]]);
  }
  for (const tenant of tenants) {
    if (tenant === 'south') {
      await s.db('restore')(
        [
          [
            'INSERT INTO applications VALUES (?,?,1,?,?,?,?)',
            tenant,
            'op-south',
            'approved',
            now + 60_000,
            'reviewer',
            'approver',
          ],
        ],
        tenant
      );
      await assert.rejects(activate(s, tenant, now + 1, 'response'), /lost response/u);
      await assert.rejects(activate(restored, tenant, now + 2), /pending history/u);
      assert.deepEqual(await s.db('restore')([['SELECT * FROM terms'], ['SELECT * FROM jobs']], tenant), [[], []]);
    }
    const receipts = await Promise.all(Array.from({ length: 8 }, (_, i) => activate(s, tenant, now + 1 + i)));
    const original = receipts[0]!;
    if (tenant === 'south') assert.equal(Number(original.started), now + 1);
    assert.ok(Number(original.started) > now && Number(original.started) <= now + 8);
    assert.equal(Number(original.deadline) - Number(original.started), trialMs);
    assert.deepEqual(await activate(s, tenant, now + trialMs), original);
    for (const row of receipts) assert.deepEqual(row, original);
    for (const table of ['terms', 'jobs', 'members', 'audit']) {
      assert.deepEqual(await reg([[`SELECT operation FROM ${table} WHERE tenant=?`, tenant]], tenant), [
        [{ operation: 'op-' + tenant }],
      ]);
    }
    await lease(reg, tenant);
    const [jobs] = await reg([['SELECT fence FROM jobs WHERE tenant=? AND sent=1', tenant]], tenant);
    await s.db('history')(
      [['INSERT INTO accepted VALUES (?,?,?)', tenant, 'op-' + tenant, Number(jobs?.[0]?.fence)]],
      tenant
    );
  }
  // Simulate an incomplete restore with the original term but without its job.
  const restore = s.db('restore');
  await restore(
    [
      ["UPDATE applications SET state='ready' WHERE tenant=?", 'south'],
      ['INSERT INTO terms VALUES (?,?,?,?,?)', 'south', 'op-south', 'product-south', now + 1, now + 1 + trialMs],
      ['INSERT INTO members VALUES (?,?)', 'south', 'op-south'],
      ['INSERT INTO audit VALUES (?,?)', 'south', 'op-south'],
    ],
    'south'
  );
  await assert.rejects(
    restore([['INSERT INTO jobs (tenant,operation) VALUES (?,?)', 'north', 'op-south']], 'north'),
    /foreign key/iu
  );
  await assert.rejects(activate(restored, 'south', now + 3), /reconciliation/u);
  await restore([['INSERT INTO jobs (tenant,operation) VALUES (?,?)', 'south', 'op-south']], 'south');
  await assert.rejects(activate(restored, 'south', now + 4), /delivery needs reconciliation/u);
  const [accepted] = await s.db('history')(
    [['SELECT fence FROM accepted WHERE tenant=? AND operation=?', 'south', 'op-south']],
    'south'
  );
  await restore(
    [['UPDATE jobs SET sent=1,fence=? WHERE operation=?', Number(accepted![0]!.fence), 'op-south']],
    'south'
  );
  assert.equal(Number((await activate(restored, 'south', now + 4)).started), now + 1);
  assert.deepEqual(
    await restore([['UPDATE jobs SET fence=fence+1 WHERE tenant=? AND sent=0 RETURNING fence', 'south']], 'south'),
    [[]]
  );
  await assert.rejects(reserve(s, 'south', 'new-login', 'product-north'), /lineage held/u);
  // A restored, empty registry cannot award a trial already consumed in recovery history.
  await assert.rejects(activate(restored, 'north', now + trialMs), /reconciliation/u);
}

export async function publish(s: Stores, tenant: Tenant, revision: number) {
  const start = performance.now();
  const [, latest] = await s.db(tenant)(
    [
      ['INSERT INTO editions VALUES (?,?,?) ON CONFLICT DO NOTHING', tenant, 'main', revision],
      ['SELECT revision FROM editions WHERE tenant=? AND page=? ORDER BY revision DESC LIMIT 1', tenant, 'main'],
    ],
    tenant
  );
  assert.ok(Number(latest?.[0]?.revision) >= revision);
  return performance.now() - start;
}

export async function recovery(s: Stores) {
  const snapshot: Statement = [
    'SELECT revision FROM editions WHERE tenant=? AND page=? ORDER BY revision',
    'north',
    'main',
  ];
  const [editions] = await s.db('north')([snapshot], 'north');
  assert.ok(editions?.length);
  const copy: Statement[] = editions.map((r) => [
    'INSERT INTO editions VALUES (?,?,?)',
    'north',
    'main',
    Number(r.revision),
  ]);
  const restore = s.db('restore');
  await assert.rejects(restore([...copy, copy[0]!], 'north'), /unique|duplicate/iu);
  assert.deepEqual(await restore([snapshot], 'north'), [[]]);
  await restore(copy, 'north');
  assert.deepEqual(await restore([snapshot], 'north'), [editions]);
  const count = await s.db('south')([[snapshot[0], 'south', 'main']], 'south');
  assert.deepEqual(
    count[0]?.map((row) => row.revision),
    Array.from({ length: 22 }, (_, i) => i + 1)
  );
  return editions.length;
}
