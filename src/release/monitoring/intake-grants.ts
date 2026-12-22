import { isContractId } from '../../domain/contracts.ts';
import { MINUTE_MS } from '../../domain/time.ts';
import type { Store } from '../core.ts';
import type { MachineGrant, TargetPolicy, Registration } from './types.ts';

export const audience = 'ingest.uptimefinch.com';
const hex = /^[a-f0-9]{64}$/u;

function valid(g: MachineGrant) {
  return (
    !!g &&
    g.audience === audience &&
    typeof g.page === 'string' &&
    g.page.length > 0 &&
    g.page.length <= 128 &&
    Number.isSafeInteger(g.binding) &&
    g.binding > 0 &&
    isContractId(g.producer) &&
    Array.isArray(g.series) &&
    g.series.length > 0 &&
    g.series.length <= 100 &&
    g.series.every(isContractId) &&
    new Set(g.series).size === g.series.length &&
    typeof g.certificate === 'string' &&
    hex.test(g.certificate) &&
    typeof g.digest === 'string' &&
    hex.test(g.digest) &&
    Number.isSafeInteger(g.from) &&
    Number.isSafeInteger(g.expires) &&
    g.from >= 0 &&
    g.expires > g.from &&
    g.expires - g.from <= 15 * MINUTE_MS &&
    (g.revoked === undefined || Number.isSafeInteger(g.revoked))
  );
}

// A credential identifies exactly one scope. Two keys may overlap during a
// rotation, but a certificate may never identify two distinct principals.
export function validateGrants(grants: readonly MachineGrant[]) {
  if (!Array.isArray(grants) || grants.length > 1000) throw new Error('Invalid grant count');
  const identities = new Map<string, string>();
  const digests = new Set<string>();
  for (const g of grants) {
    if (!valid(g) || digests.has(g.digest)) throw new Error('Invalid or repeated workload grant');
    const identity = JSON.stringify([g.page, g.binding, g.producer]);
    const prior = identities.get(g.certificate);
    if (prior && prior !== identity) throw new Error('Ambiguous producer identity');
    identities.set(g.certificate, identity);
    digests.add(g.digest);
  }
}

export function active(g: MachineGrant, at: number) {
  return valid(g) && g.from <= at && at < g.expires && (g.revoked === undefined || at < g.revoked);
}

export function granted(store: Store, registration: Registration | TargetPolicy, at = store.now): boolean {
  const { source, page, binding } = registration;
  const writers = source.kind === 'probe' ? [source.producers.a, source.producers.b] : [source.producer];
  return (
    new Set(writers).size === writers.length &&
    writers.every((producer) =>
      store.config.monitoring?.grants.some(
        (g) =>
          g.page === page &&
          g.binding === binding &&
          g.producer === producer &&
          g.series.includes(source.series) &&
          active(g, at)
      )
    )
  );
}
