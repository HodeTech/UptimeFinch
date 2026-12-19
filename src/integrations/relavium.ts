import { Hono } from 'hono';
import { isContractId } from '../domain/contracts.ts';
import { emptyTrafficCounts, summarizeSamples, type TrafficCounterKey, type TrafficPerformance } from '../domain/m1/index.ts';
import { formatUtc, isMinuteAligned, minuteStartOf, MINUTE_MS } from '../domain/time.ts';
import { sha256Hex } from '../lib/crypto.ts';
import type { Intake, Registration } from '../services/intake.ts';
import { requestProjection, type Registry, type PageScope } from '../services/registry.ts';
import { SnapshotFiles } from '../services/snapshots.ts';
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
  streaming: ['Reference stream journey', 'Referans akış işlemi'],
  'image-jobs': ['Image jobs', 'Görsel işleri'],
  'family-a': ['Family A', 'A Ailesi'],
  'family-b': ['Family B', 'B Ailesi'],
} as const;

export function syntheticRelavium(registry: Registry, intake: Intake, activeFrom: number, port = 8787) {
  if (!isMinuteAligned(activeFrom) || activeFrom <= minuteStartOf(registry.stores.config.clock())) {
    throw new RangeError('Relavium fixture requires a future UTC activation minute');
  }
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

export const RELAVIUM_REVISED_MAP = 'review-map-two';

export function withdrawRelaviumFamilyB(registry: Registry, intake: Intake, setup: ReturnType<typeof syntheticRelavium>, activeFrom: number): void {
  const { scope } = setup;
  const db = registry.stores.environment(scope.envId);
  db.transaction(() => {
    intake.retireSeries(scope, ACTIVE_ROUTES['fixture-route-b'].series, activeFrom);
    const remaining = setup.registrations.filter((item) => item.series !== ACTIVE_ROUTES['fixture-route-b'].series);
    intake.registerSet(scope, remaining.map((item) => ({ ...item, map: RELAVIUM_REVISED_MAP, activeFrom })));
    const gateway = remaining.find((item) => item.series === 'gateway-readiness')!;
    intake.setDependencies(scope, activeFrom, remaining.filter((item) => item.kind === 'traffic')
      .map((item) => ({ componentId: item.componentId, requiresId: gateway.componentId })));
    if (db.run('UPDATE page_items SET visible_until = ? WHERE env_id = ? AND page_id = ? AND public_key = ? AND visible_until IS NULL',
      [activeFrom, scope.envId, scope.pageId, 'family-b']).changes !== 1) throw new Error('withdrawal already scheduled');
    requestProjection(registry.stores, scope, 'map-withdrawal');
    const { snapshotDir, clock } = registry.stores.config;
    new SnapshotFiles(snapshotDir, clock).scheduleWithdrawal(scope, 'family-b', activeFrom);
  });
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
  private readonly buckets = new Map<number, Map<string, Outcome>>();
  private readonly seen = new Map<string, Outcome>();
  private readonly collectorActiveFrom: number;
  private prunedThrough: number | undefined;
  readonly diagnostics = { acceptedTerminalAttempts: 0, incompleteSlots: 0, withheldAttempts: 0 };
  private latestClosed: number | null = null;
  private readonly incomplete = new Set<number>();

  constructor(private readonly scope: Pick<PageScope, 'envId'>, private readonly clock: () => number, capacity = 1_800,
    private readonly map: typeof RELAVIUM_MAP | typeof RELAVIUM_REVISED_MAP = RELAVIUM_MAP) {
    this.buffer = new ExportBuffer(clock, capacity, () => 0);
    const started = clock();
    this.collectorActiveFrom = isMinuteAligned(started) ? started : minuteStartOf(started) + MINUTE_MS;
  }

  observe(input: Outcome): boolean {
    this.prune();
    const route = ACTIVE_ROUTES[input.route as keyof typeof ACTIVE_ROUTES];
    if (!route || !Object.hasOwn(ACTIVE_ROUTES, input.route) || route.operation !== input.operation ||
        (this.map === RELAVIUM_REVISED_MAP && input.route === 'fixture-route-b') ||
        !isContractId(input.attempt) || !Number.isFinite(input.terminalAt) || input.terminalAt > this.clock() ||
        !Object.hasOwn(emptyTrafficCounts(), input.result)) return false;
    const slot = minuteStartOf(input.terminalAt);
    const prior = this.seen.get(input.attempt);
    const order: readonly TrafficCounterKey[] = ['ok', 'interrupted', 'timeout', 'throttle', 'supplier', 'service',
      'uncertain', 'cancel', 'limit', 'balance', 'invalid'];
    if ((this.latestClosed !== null && slot <= this.latestClosed) || slot < minuteStartOf(this.clock()) - 15 * MINUTE_MS ||
        (prior && (prior.route !== input.route || prior.operation !== input.operation ||
         (this.latestClosed !== null && minuteStartOf(prior.terminalAt) <= this.latestClosed) || input.terminalAt > prior.terminalAt ||
         (input.terminalAt === prior.terminalAt && order.indexOf(input.result) >= order.indexOf(prior.result))))) return false;
    const bucket = this.buckets.get(slot) ?? new Map<string, Outcome>();
    if ((!bucket.has(input.attempt) && bucket.size >= 30_000) || (!prior && this.seen.size >= 100_000)) {
      if (!this.incomplete.has(slot)) this.diagnostics.incompleteSlots += 1;
      this.incomplete.add(slot);
      this.diagnostics.withheldAttempts += 1;
      return false;
    }
    if (prior) this.buckets.get(minuteStartOf(prior.terminalAt))?.delete(input.attempt);
    else this.diagnostics.acceptedTerminalAttempts += 1;
    const simultaneous = prior?.terminalAt === input.terminalAt ? prior : undefined;
    const firstMs = input.firstMs ?? simultaneous?.firstMs;
    const outcome = {
      attempt: input.attempt, route: input.route, operation: input.operation, terminalAt: input.terminalAt,
      result: input.result, queueMs: input.queueMs ?? simultaneous?.queueMs,
      firstMs: input.finishMs !== undefined && firstMs !== undefined && firstMs > input.finishMs ? undefined : firstMs,
      finishMs: input.finishMs, rate: input.rate,
    };
    this.seen.set(input.attempt, outcome);
    bucket.set(input.attempt, outcome);
    this.buckets.set(slot, bucket);
    return true;
  }

  private prune(): void {
    const oldest = minuteStartOf(this.clock()) - 15 * MINUTE_MS;
    if (this.prunedThrough !== undefined && this.prunedThrough >= oldest) return;
    this.prunedThrough = oldest;
    for (const slot of this.buckets.keys()) if (slot < oldest) this.buckets.delete(slot);
    for (const slot of this.incomplete) if (slot < oldest) this.incomplete.delete(slot);
    for (const [id, sample] of this.seen) if (sample.terminalAt < oldest) this.seen.delete(id);
  }

  close(slot: number, complete: boolean): void {
    if (!isMinuteAligned(slot) || this.clock() < slot + MINUTE_MS || (this.latestClosed !== null && slot <= this.latestClosed)) {
      throw new RangeError('export requires a closed UTC minute in order');
    }
    this.prune();
    this.latestClosed = slot;
    const valid = complete && slot >= this.collectorActiveFrom && !this.incomplete.has(slot);
    const logged = valid ? [...(this.buckets.get(slot)?.values() ?? [])] : [];
    for (const [key, route] of Object.entries(ACTIVE_ROUTES)) {
      if (this.map === RELAVIUM_REVISED_MAP && key === 'fixture-route-b') continue;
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
        producer: 'portal-review-export', series: route.series, map: this.map, release: RELAVIUM_RELEASE,
        start: formatUtc(slot), observed: formatUtc(slot + MINUTE_MS), revision: 1, kind: 'traffic', region: 'all',
        complete: valid, counts, ...(Object.keys(performance).length ? { performance } : {}),
      });
    }
    for (const start of this.buckets.keys()) if (start <= slot) this.buckets.delete(start);
    for (const start of this.incomplete) if (start <= slot) this.incomplete.delete(start);
  }
}
