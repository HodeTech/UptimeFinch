import type { TestContext } from 'node:test';
import { release } from './support/release.ts';
import { seedMonitor } from './support/monitors.ts';
import { randomToken, sha256Hex } from '../src/lib/crypto.ts';
import { observations } from '../src/release/monitoring/intake.ts';
import type { MachineGrant } from '../src/release/monitoring/types.ts';
import { formatUtc } from '../src/domain/time.ts';

export const startAt = Date.parse('2026-12-01T10:00:00Z');
export const origin = 'https://ingest.uptimefinch.com';
export const ready = {
  kind: 'probe',
  series: 'gateway-entry',
  targetRevision: 'target-one',
  url: 'https://gateway.example.com/health/ready',
  producers: { a: 'west', b: 'east' },
} as const;
export const probe = {
  schema: '1.0',
  id: 'evt-a-1000',
  producer: 'west',
  series: 'gateway-entry',
  map: 'map-seven',
  release: 'build-nine',
  start: formatUtc(startAt),
  revision: 1,
  kind: 'probe',
  region: 'a',
  observed: formatUtc(startAt + 4000),
  durationMs: 212,
  result: 'pass',
};
export function issue(page: string, binding: number, producer = 'west', series = 'gateway-entry', from = startAt) {
  const bearer = randomToken();
  const grant: MachineGrant = {
    page,
    binding,
    producer,
    series: [series],
    certificate: sha256Hex(randomToken()),
    digest: sha256Hex(bearer),
    from,
    expires: from + 900000,
    audience: 'ingest.uptimefinch.com',
  };
  return {
    bearer,
    grant,
    headers: {
      host: 'ingest.uptimefinch.com',
      'content-type': 'application/json',
      'x-uptimefinch-writer': producer,
      'x-uf-client': grant.certificate,
      authorization: 'Bearer ' + bearer,
    },
  };
}

export async function intakeFixture(t: TestContext) {
  const { store, advance, signIn } = release(t);
  advance(startAt - store.now);
  const user = await signIn('management', 'owner@one.test');
  const scope = seedMonitor(store, user.principal);
  const registration = scope.register(ready);
  const west = issue(scope.page, scope.binding);
  const east = issue(scope.page, scope.binding, 'east');
  const settings = store.config.monitoring!;
  settings.grants.push(west.grant, east.grant);
  const app = observations(store);
  const send = (body: object | string = probe, headers: Record<string, string> = {}) =>
    app.request(origin + '/v1/observations', {
      method: 'POST',
      headers: { ...west.headers, 'idempotency-key': (body as { id?: string }).id ?? probe.id, ...headers },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });
  const count = (table: string) => store.db.get<{ n: number }>(`SELECT count(*) AS n FROM ${table}`)!.n;
  return { store, advance, scope, user, west, east, settings, send, count, registration };
}
