import { day, type Store } from '../../src/release/core.ts';
import { identity, services } from '../../src/release/identity.ts';
import type { Registration } from '../../src/release/monitoring/types.ts';
import { insertRegistration } from '../../src/release/monitoring/sources.ts';
import type { Plan } from '../../src/domain/plans.ts';
import { minuteStartOf } from '../../src/domain/time.ts';
import { randomToken } from '../../src/lib/crypto.ts';

export function seedMonitor(
  store: Store,
  ownerPrincipal: string,
  options: { domain?: string; page?: string; plan?: Plan; services?: string[] } = {}
) {
  const { domain = 'example.com', page = 'p', plan = 'team' } = options;
  const host = (page === 'p' ? 'status' : 'status-' + page.toLowerCase()) + '.' + domain;
  const settings = {
    host,
    title: 'Example',
    plan,
    primary: 'en',
    languages: ['en', 'tr'],
    version: 1,
    services: options.services ?? ['Web', 'API'],
    color: 'forest',
  };
  const { db, config, now } = store;
  const invitation = config.customers!.find((x) => x.access === 'owner' && x.domain === domain)!;
  const lineage = store.hash('trial-lineage', JSON.stringify([invitation.customer, invitation.platform]));
  db.run('INSERT OR IGNORE INTO trial_history VALUES(?,?,?)', [lineage, domain, now]);
  db.run('INSERT OR IGNORE INTO platforms VALUES(?,?,?,?,?)', [
    domain,
    ownerPrincipal,
    plan,
    now + 15 * day,
    now + 15 * day,
  ]);
  db.run(
    `INSERT INTO pages(id,owner,domain,host,settings,state,proof,verified,updated,dirty)
    VALUES(?,?,?,?,?,'active','proof',?,?,1)`,
    [page, ownerPrincipal, domain, host, JSON.stringify(settings), now, now]
  );
  (config.hosts ??= []).push(host);
  config.monitoring ??= { targets: [], grants: [] };
  const { binding } = identity(store, page);
  const keys = services(store, page).map((x) => x.publicKey);
  function register(source: Registration['source'], overrides: Partial<Registration> = {}) {
    const record: Registration = {
      page,
      binding,
      key: keys[0]!,
      source,
      map: 'map-seven',
      release: 'build-nine',
      marker: 'ready',
      owner: 'operator',
      dependsOn: [],
      from: minuteStartOf(store.now),
      to: null,
      revision: randomToken(18),
      ...overrides,
    };
    config.monitoring!.targets.push({
      page,
      binding,
      key: record.key,
      source: record.source,
      map: record.map,
      release: record.release,
      owner: record.owner,
      marker: record.marker,
      expires: store.now + 15 * day,
    });
    db.transaction(() => insertRegistration(store, record));
    return record;
  }
  return { page, binding, keys, register };
}
