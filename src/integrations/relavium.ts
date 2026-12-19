import { Hono } from 'hono';
import { isContractId } from '../domain/contracts.ts';
import { emptyTrafficCounts, summarizeSamples, type TrafficCounterKey, type TrafficPerformance } from '../domain/m1/index.ts';
import { formatUtc, isMinuteAligned, minuteStartOf, MINUTE_MS } from '../domain/time.ts';
import { sha256Hex } from '../lib/crypto.ts';
import type { Intake, Registration } from '../services/intake.ts';
import type { Registry, PageScope } from '../services/registry.ts';
import { ExportBuffer } from './export-buffer.ts';

export const RELAVIUM_MAP = 'review-map-one';
export const RELAVIUM_RELEASE = 'review-portal-one';
const ACTIVE_ROUTES = {
  'fixture-route-a': { series: 'family-a-stream', key: 'family-a', operation: 'stream' },
  'fixture-route-b': { series: 'family-b-stream', key: 'family-b', operation: 'stream' },
  'fixture-stream': { series: 'streaming', key: 'streaming', operation: 'stream' },
  'fixture-images': { series: 'image-jobs', key: 'image-jobs', operation: 'image' },
} as const;
const PROBES = [
  ['portal', 'portal-marker'],
  ['sign-in', 'sign-in-marker'],
  ['account-api', 'account-readiness'],
  ['catalog', 'catalog-marker'],
  ['gateway', 'gateway-readiness'],
] as const;
const COPY = {
  website: ['Website', 'Web sitesi'],
  portal: ['Portal entry', 'Portal girişi'],
  'sign-in': ['Sign-in entry', 'Oturum açma girişi'],
  'account-api': ['Account API reachability', 'Hesap API erişimi'],
  catalog: ['Catalog reachability', 'Katalog erişimi'],
  billing: ['Billing', 'Faturalandırma'],
  gateway: ['Managed gateway readiness', 'Yönetilen ağ geçidi hazırlığı'],
  streaming: ['Managed streaming', 'Yönetilen akış'],
  'image-jobs': ['Image jobs', 'Görsel işleri'],
  'family-a': ['Family A', 'A Ailesi'],
  'family-b': ['Family B', 'B Ailesi'],
} as const;

export function syntheticRelavium(registry: Registry, intake: Intake, activeFrom: number, port = 8787) {
  const scope = registry.seedPage({
    orgId: 'review', productId: 'relavium', envId: 'relavium-review', productName: 'Relavium',
    environmentName: 'Synthetic Relavium', key: 'status', hostname: 'relavium-review.localhost',
    titles: { en: 'Relavium service status', tr: 'Relavium hizmet durumu' },
    fallbackUrl: `http://relavium-bulletin.localhost:${port}/`,
    items: Object.entries(COPY).map(([key, [en, tr]]) => ({
      key, labels: { en, tr }, kind: key === 'website' || key === 'billing' ? 'manual' : 'measured',
    })),
  });
  const lookup = new Map(registry.stores.environment(scope.envId).all<{ id: string; key: string }>('SELECT id,key FROM components')
    .map(({ key, id }) => [key, id]));
  const registrations: Registration[] = PROBES.flatMap(([key, series]) => (['a', 'b'] as const).map((region) => ({
    componentId: lookup.get(key)!, series, kind: 'probe', region, producer: `outside-${region}`,
    map: RELAVIUM_MAP, release: RELAVIUM_RELEASE, targetRevision: 'review-targets-one', activeFrom,
  })));
  for (const route of Object.values(ACTIVE_ROUTES)) registrations.push({
    componentId: lookup.get(route.key)!, series: route.series, kind: 'traffic', region: 'all', producer: 'portal-review-export',
    map: RELAVIUM_MAP, release: RELAVIUM_RELEASE, targetRevision: 'review-routes-one', activeFrom,
  });
  intake.registerSet(scope, registrations);
  intake.setDependencies(scope, activeFrom,
    Object.values(ACTIVE_ROUTES).map((route) => ({ componentId: lookup.get(route.key)!, requiresId: lookup.get('gateway')! })));
  const credentials = {
    a: intake.credential(scope, { producer: 'outside-a', kind: 'runner', series: PROBES.map(([, series]) => series) }),
    b: intake.credential(scope, { producer: 'outside-b', kind: 'runner', series: PROBES.map(([, series]) => series) }),
    exporter: intake.credential(scope, { producer: 'portal-review-export', kind: 'exporter', series: Object.values(ACTIVE_ROUTES).map((route) => route.series) }),
  };
  return { scope, registrations, credentials };
}

export class GatewayReadiness {
  private sample: { ready: boolean; measuredAt: number } | undefined;
  constructor(private readonly clock: () => number) {}

  refresh(ready: boolean): void {
    const measuredAt = this.clock();
    if (!this.sample || measuredAt >= this.sample.measuredAt) this.sample = { ready, measuredAt };
  }

  ready(): boolean {
    const now = this.clock();
    return Boolean(this.sample?.ready && now >= this.sample.measuredAt && now - this.sample.measuredAt < 15_000);
  }
}

export function relaviumReadinessApp(readiness: GatewayReadiness) {
  const app = new Hono();
  app.get('/health/ready', (c) => {
    const ready = readiness.ready();
    return c.json({ ready }, ready ? 200 : 503, { 'Cache-Control': 'no-store' });
  });
  return app;
}

interface Outcome {
  attempt: string;
  route: string;
  operation: 'stream' | 'image' | 'video';
  terminalAt: number;
  result: TrafficCounterKey;
  queueMs?: number;
  firstMs?: number;
  finishMs?: number;
  rate?: number;
}

export class RelaviumExporter {
  readonly buffer: ExportBuffer;
  private readonly buckets = new Map<number, Outcome[]>();
  private readonly seen = new Map<string, number>();
  private latestClosed: number | null = null;
  private readonly incomplete = new Set<number>();

  constructor(private readonly scope: Pick<PageScope, 'envId'>, private readonly clock: () => number, capacity = 1_800) {
    this.buffer = new ExportBuffer(clock, capacity, () => 0);
  }

  observe(input: Outcome): boolean {
    const route = ACTIVE_ROUTES[input.route as keyof typeof ACTIVE_ROUTES];
    if (!route || !Object.hasOwn(ACTIVE_ROUTES, input.route) || route.operation !== input.operation ||
        !isContractId(input.attempt) || !Number.isFinite(input.terminalAt) || input.terminalAt > this.clock() ||
        !Object.hasOwn(emptyTrafficCounts(), input.result) || this.seen.has(input.attempt)) return false;
    const slot = minuteStartOf(input.terminalAt);
    if ((this.latestClosed !== null && slot <= this.latestClosed) || slot < minuteStartOf(this.clock()) - 15 * MINUTE_MS) return false;
    const bucket = this.buckets.get(slot) ?? [];
    if (bucket.length >= 30_000 || this.seen.size >= 100_000) {
      this.incomplete.add(slot);
      return false;
    }
    this.seen.set(input.attempt, slot);
    bucket.push({
      attempt: input.attempt, route: input.route, operation: input.operation, terminalAt: input.terminalAt,
      result: input.result, queueMs: input.queueMs, firstMs: input.firstMs, finishMs: input.finishMs, rate: input.rate,
    });
    this.buckets.set(slot, bucket);
    return true;
  }

  close(slot: number, complete = true): void {
    if (!isMinuteAligned(slot) || this.clock() < slot + MINUTE_MS || (this.latestClosed !== null && slot <= this.latestClosed)) {
      throw new RangeError('export requires a closed UTC minute in order');
    }
    this.latestClosed = slot;
    const valid = complete && !this.incomplete.has(slot);
    const logged = valid ? this.buckets.get(slot) ?? [] : [];
    for (const [key, route] of Object.entries(ACTIVE_ROUTES)) {
      const attempts = logged.filter((item) => item.route === key);
      const counts = emptyTrafficCounts();
      const samples = { queueMs: [] as number[], firstMs: [] as number[], finishMs: [] as number[], rateTenths: [] as number[] };
      function sample(metric: keyof typeof samples, value: number | undefined) {
        if (value !== undefined && Number.isFinite(value) && value >= 0 && value <= 2_147_483_647) samples[metric].push(value);
      }
      for (const attempt of attempts) {
        counts[attempt.result] += 1;
        sample('queueMs', attempt.queueMs);
        if (!['limit', 'balance', 'invalid'].includes(attempt.result)) sample('firstMs', attempt.firstMs);
        if (attempt.result === 'ok') {
          sample('finishMs', attempt.finishMs);
          if (attempt.operation === 'stream') sample('rateTenths', attempt.rate === undefined ? undefined : attempt.rate * 10);
        }
      }
      const performance: TrafficPerformance = {};
      for (const metric of ['queueMs', 'firstMs', 'finishMs', 'rateTenths'] as const) {
        const stats = summarizeSamples(samples[metric]);
        if (stats) performance[metric] = stats;
      }
      this.buffer.offer({
        schema: '1.0', id: `bucket-${sha256Hex(JSON.stringify([this.scope.envId, route.series, slot])).slice(0, 40)}`,
        producer: 'portal-review-export', series: route.series, map: RELAVIUM_MAP, release: RELAVIUM_RELEASE,
        start: formatUtc(slot), observed: formatUtc(slot + MINUTE_MS), revision: 1, kind: 'traffic', region: 'all',
        complete: valid, counts, ...(Object.keys(performance).length ? { performance } : {}),
      });
    }
    for (const start of this.buckets.keys()) if (start <= slot) this.buckets.delete(start);
    for (const start of this.incomplete) if (start <= slot) this.incomplete.delete(start);
    for (const [attempt, start] of this.seen) if (slot - start >= 15 * MINUTE_MS) this.seen.delete(attempt);
  }
}
