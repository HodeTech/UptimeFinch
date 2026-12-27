import type { Profile, Route } from '../../src/release/hodeconnect/catalog.ts';
import type { Store } from '../../src/release/core.ts';
import type { Job } from '../../src/release/hodeconnect/intent.ts';

export function mailRoute(p: Profile = 'accounts'): Route {
  return {
    mode: 'send',
    origin: 'https://127.0.0.1:3100',
    scope: 'hodetech/uptimefinch/' + p + '/development',
    policyRevision: 1,
    address: p + '@example.org',
    perMinute: 600,
    perHour: 50,
  };
}

export function operationsMail(store: Store) {
  store.config.hodeConnect = { operations: mailRoute('operations') };
  return () => store.db.all<Job & { edition: string }>(
    "SELECT * FROM hc_outbox WHERE purpose='operations' ORDER BY rowid"
  );
}
