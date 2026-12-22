import type { TestContext } from 'node:test';
import { validateObservationV1 } from '../src/domain/contracts.ts';
import { emptyTrafficCounts, type ProbeResult } from '../src/domain/m1/index.ts';
import { formatUtc } from '../src/domain/time.ts';
import { sha256Hex } from '../src/lib/crypto.ts';
import { minute, type Store } from '../src/release/core.ts';
import { dirtySlot, evaluateOne, liveDisplay, dailyHistory, type Edition } from '../src/release/monitoring/evaluate.ts';
import type { Registration } from '../src/release/monitoring/types.ts';
import { issue } from './release-intake-fixture.ts';
import { release } from './support/release.ts';
import { seedMonitor } from './support/monitors.ts';

export const gateway = {
  kind: 'probe',
  series: 'entry',
  targetRevision: 'target-one',
  url: 'https://api.example.com/ready',
  producers: { a: 'runner-a', b: 'runner-b' },
} as const;
export const traffic = (series = 'route') =>
  ({ kind: 'traffic', series, targetRevision: 'map-v1', region: 'all', producer: 'exporter' }) as const;

export async function arrangement(t: TestContext, services?: string[], at?: number) {
  const env = release(t);
  const { store } = env;
  if (at !== undefined) env.advance(at - store.now);
  const owner = await env.signIn('management', 'owner@one.test');
  const { principal } = owner;
  const monitor = seedMonitor(store, principal, { services });
  const { page, binding } = monitor;
  const start = store.now;
  return {
    ...env,
    ...monitor,
    start,
    principal,
    owner,
    db: store.db,
    register: (source: Registration['source'], options?: Partial<Registration>) => {
      const record = monitor.register(source, options);
      const producers = source.kind === 'traffic' ? [source.producer] : Object.values(source.producers);
      for (const producer of producers)
        store.config.monitoring!.grants.push(issue(page, binding, producer, source.series, record.from).grant);
      return record;
    },
    run: (at: number) => {
      env.advance(at - store.now);
      return evaluateOne(store);
    },
    current: () => liveDisplay(store, page, binding),
    totals: (key: string, edition: Edition = 'revised', day = start) =>
      dailyHistory(store, page, binding, day, 1, edition).find((row) => row.key === key)!,
  };
}

interface Receipt {
  reg: Registration;
  slot: number;
  payload: { region: 'a' | 'b'; result: ProbeResult } | { ok: number; failed: number; complete: boolean };
  received: number;
  revision: number;
}
export function vote(
  reg: Registration,
  slot: number,
  region: 'a' | 'b',
  result: ProbeResult = 'pass',
  delay = 5000,
  revision = 1
): Receipt {
  return { reg, slot, payload: { region, result }, received: slot + delay, revision };
}
export function bucket(
  reg: Registration,
  slot: number,
  ok: number,
  failed = 0,
  delay = minute,
  revision = 1,
  complete = true
): Receipt {
  return { reg, slot, payload: { ok, failed, complete }, received: slot + delay, revision };
}

// Reproduce original receipt times even when the physical replay order changes.
export function load(store: Store, receipts: Receipt[]) {
  const insert = store.db.raw.prepare('INSERT INTO observation VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)');
  store.db.transaction(() => {
    for (const { reg, slot, payload, received, revision } of receipts) {
      const { source, page, binding } = reg;
      const probe = 'result' in payload;
      const sample =
        probe && source.kind === 'probe'
          ? {
              kind: 'probe',
              producer: source.producers[payload.region],
              region: payload.region,
              observed: formatUtc(slot + 4000),
              result: payload.result,
              durationMs: 200,
            }
          : !probe && source.kind === 'traffic'
            ? {
                kind: 'traffic',
                producer: source.producer,
                region: source.region,
                observed: formatUtc(slot + minute),
                complete: payload.complete,
                counts: { ...emptyTrafficCounts(), ok: payload.ok, supplier: payload.failed },
              }
            : undefined;
      if (!sample) throw new Error('Fixture registration mismatch');
      const prefix = 'event-' + source.series + '-' + sample.region + '-' + slot + '-';
      const event = validateObservationV1(
        {
          schema: '1.0',
          start: formatUtc(slot),
          series: source.series,
          map: reg.map,
          release: reg.release,
          id: prefix + revision,
          revision,
          ...(revision > 1 ? { replaces: prefix + (revision - 1) } : {}),
          ...sample,
        },
        { nowMs: received }
      );
      const body = JSON.stringify(event);
      insert.run(
        page,
        binding,
        event.producer,
        event.id,
        event.series,
        event.region,
        slot,
        revision,
        reg.revision,
        received,
        sha256Hex(body),
        body,
        received <= slot + 2 * minute ? 'observed' : 'revised'
      );
      dirtySlot(store, page, binding, slot);
    }
  });
}
