import { isContractId } from '../domain/contracts.ts';
import { emptyTrafficCounts, type TrafficCounterKey } from '../domain/m1/index.ts';
import { formatUtc, isMinuteAligned, minuteStartOf, MINUTE_MS } from '../domain/time.ts';
import { sha256Hex } from '../lib/crypto.ts';
import type { Intake, Registration } from '../services/intake.ts';
import type { PageScope, Registry } from '../services/registry.ts';
import { ExportBuffer, EXPORT_LIFETIME_MS } from './export-buffer.ts';

export const LEARNSTACK_MAP = 'classroom-fixture-one';
const RELEASE = 'learnstack-fixture-one';
const PRODUCER = 'classroom-fixture-export';
const TRAFFIC = {
  'join-a': ['Joining live lessons · Region A', 'Canlı derse katılım · A Bölgesi'],
  'join-b': ['Joining live lessons · Region B', 'Canlı derse katılım · B Bölgesi'],
  enrollment: ['Enrollment access', 'Derse kayıt bilgilerine erişim'],
  'lesson-content': ['Lesson content', 'Ders içeriği'],
  playback: ['Media playback', 'Medya oynatma'],
  'live-media': ['Live audio and video', 'Canlı ses ve görüntü'],
} as const;
type Series = keyof typeof TRAFFIC;
const SERIES = Object.keys(TRAFFIC) as Series[];
const JOIN_DEADLINE_MS = 30_000;
const MAX_RETAINED_TERMINALS = 30_000;

export function syntheticLearnStack(registry: Registry, intake: Intake, activeFrom: number, port = 8787) {
  if (!isMinuteAligned(activeFrom) || activeFrom <= minuteStartOf(registry.stores.config.clock())) {
    throw new RangeError('LearnStack fixture requires a future UTC activation minute');
  }
  const scope = registry.seedPage({
    orgId: 'review', productId: 'learnstack', envId: 'learnstack-review', productName: 'LearnStack',
    environmentName: 'Synthetic LearnStack', key: 'status', hostname: 'learnstack-review.localhost',
    titles: { en: 'LearnStack service status', tr: 'LearnStack hizmet durumu' },
    fallbackUrl: `http://learnstack-bulletin.localhost:${port}/`,
    items: [
      ...SERIES.map((key) => ({ key, kind: 'measured' as const, labels: { en: TRAFFIC[key][0], tr: TRAFFIC[key][1] } })),
      { key: 'sign-in', kind: 'measured', labels: { en: 'Sign-in entry', tr: 'Oturum açma girişi' } },
      { key: 'recording', kind: 'manual', labels: { en: 'Recording processing', tr: 'Ders videosu kayıtlarını işleme' } },
    ],
  });
  const components = new Map(registry.stores.environment(scope.envId)
    .all<{ id: string; key: string }>('SELECT id,key FROM components').map(({ id, key }) => [key, id]));
  const context = { map: LEARNSTACK_MAP, release: RELEASE, targetRevision: 'learnstack-fixture-targets', activeFrom };
  const probes = (['a', 'b'] as const).map((region) => ({
    ...context, componentId: components.get('sign-in')!, series: 'learnstack-sign-in', kind: 'probe' as const, region,
    producer: `learnstack-entry-${region}`,
  }));
  const registrations: Registration[] = [
    ...SERIES.map((series) => ({ ...context, componentId: components.get(series)!, series, kind: 'traffic' as const,
      region: 'all' as const, producer: PRODUCER })),
    ...probes,
  ];
  intake.registerSet(scope, registrations);
  const exporter = intake.credential(scope, { producer: PRODUCER, kind: 'exporter', series: SERIES });
  const runners = probes.map((probe) => ({
    registration: probe, credential: intake.credential(scope, { producer: probe.producer, kind: 'runner', series: [probe.series] }),
  }));
  return { scope, exporter, runners };
}

type Failure = 'cancel' | 'service' | 'throttle' | 'timeout';
interface ExampleTerminal {
  operation: string;
  contributor: string;
  startedAt: number;
  observedAt: number;
}
interface JoinAdmission {
  operation: string;
  contributor: string;
  startedAt: number;
  region: 'a' | 'b';
}
export type LearnStackTerminal = ExampleTerminal & (
  { journey: 'join'; region: 'a' | 'b'; result: 'confirmed' | Failure } |
  { journey: Exclude<Series, 'join-a' | 'join-b'>; result: 'completed' | Failure }
);
interface Terminal {
  series: Series;
  contributor: string;
  startedAt: number;
  endedAt: number;
  result: TrafficCounterKey;
}

const OUTCOME_ORDER: readonly TrafficCounterKey[] = ['cancel', 'ok', 'timeout', 'throttle', 'service'];

/** Source-side fixture. Contributor and operation keys never enter the envelope or its identity. */
export class LearnStackExporter {
  readonly buffer: ExportBuffer;
  readonly diagnostics = { qualifiedBuckets: 0, withheldBuckets: 0 };
  private readonly seen = new Map<string, Terminal>();
  private readonly admissions = new Map<string, JoinAdmission>();
  private readonly buckets = new Map<number, Map<string, Terminal>>();
  private readonly incomplete = new Set<number>();
  private readonly joinCollectionGaps = new Set<string>();
  private readonly started: number;
  private closedThrough: number;
  private prunedThrough = -Infinity;

  constructor(private readonly scope: Pick<PageScope, 'envId'>, private readonly clock: () => number, capacity = 1_800) {
    this.buffer = new ExportBuffer(clock, capacity, () => 0);
    const now = clock();
    this.started = isMinuteAligned(now) ? now : minuteStartOf(now) + MINUTE_MS;
    this.closedThrough = this.started - MINUTE_MS;
  }

  admitJoin(input: JoinAdmission): boolean {
    const now = this.clock();
    this.prune(now);
    if (!this.validOperation(input) || !['a', 'b'].includes(input.region) || input.startedAt > now) return false;
    const slot = minuteStartOf(input.startedAt);
    if (slot < this.started || slot < this.prunedThrough || slot <= this.closedThrough || this.admissions.has(input.operation) || this.seen.has(input.operation)) return false;
    if (this.admissions.size >= MAX_RETAINED_TERMINALS) {
      this.incomplete.add(slot);
      this.incomplete.add(minuteStartOf(input.startedAt + JOIN_DEADLINE_MS));
      return false;
    }
    this.admissions.set(input.operation, { operation: input.operation, contributor: input.contributor, startedAt: input.startedAt, region: input.region });
    return true;
  }

  observe(input: LearnStackTerminal): boolean {
    const now = this.clock();
    this.prune(now);
    if (!this.validOperation(input) || !Number.isSafeInteger(input.observedAt) || input.startedAt > input.observedAt || input.observedAt > now) return false;
    const join = input.journey === 'join';
    const admission = this.admissions.get(input.operation);
    if (join ? !admission || admission.region !== input.region || admission.startedAt !== input.startedAt || admission.contributor !== input.contributor
      : admission !== undefined || !['enrollment', 'lesson-content', 'playback', 'live-media'].includes(input.journey)) return false;
    const series = join ? `join-${input.region}` as const : input.journey;
    const source: string = input.result;
    if (!Object.hasOwn(TRAFFIC, series) ||
        (source !== (join ? 'confirmed' : 'completed') && !['cancel', 'service', 'throttle', 'timeout'].includes(source))) return false;
    const deadline = join ? input.startedAt + JOIN_DEADLINE_MS : Infinity;
    const endedAt = Math.min(deadline, input.observedAt);
    if (join && input.result === 'timeout' && input.observedAt < deadline) return false;
    const result: TrafficCounterKey = input.observedAt > deadline ? 'timeout' : input.result === 'confirmed' || input.result === 'completed' ? 'ok' : input.result;
    if (!OUTCOME_ORDER.includes(result)) return false;
    const slot = minuteStartOf(endedAt);
    if (slot < this.started || slot < this.prunedThrough || input.startedAt < this.prunedThrough) return false;
    const lateForClosedSlot = slot <= this.closedThrough;
    if (lateForClosedSlot && (!join || minuteStartOf(deadline) <= this.closedThrough)) return false;
    const prior = this.seen.get(input.operation);
    if (prior && (prior.series !== series || prior.contributor !== input.contributor || prior.startedAt !== input.startedAt ||
        minuteStartOf(prior.endedAt) <= this.closedThrough || prior.endedAt < endedAt ||
        (prior.endedAt === endedAt && OUTCOME_ORDER.indexOf(prior.result) <= OUTCOME_ORDER.indexOf(result)))) return false;
    if (!prior && this.seen.size >= MAX_RETAINED_TERMINALS) {
      this.incomplete.add(slot);
      return false;
    }
    const terminal = { startedAt: input.startedAt, endedAt, series, result, contributor: input.contributor };
    if (prior) this.buckets.get(minuteStartOf(prior.endedAt))?.delete(input.operation);
    this.seen.set(input.operation, terminal);
    if (lateForClosedSlot) return true;
    const bucket = this.buckets.get(slot) ?? new Map<string, Terminal>();
    bucket.set(input.operation, terminal);
    this.buckets.set(slot, bucket);
    return true;
  }

  close(slot: number, complete: boolean): void {
    const now = this.clock();
    if (!isMinuteAligned(slot) || slot <= this.closedThrough || slot + MINUTE_MS > now) {
      throw new RangeError('LearnStack export requires a closed UTC minute in order');
    }
    this.prune(now);
    const eligible = complete && slot >= this.prunedThrough && !this.incomplete.has(slot);
    const uncertainSeries = new Set<Series>();
    for (const admission of this.admissions.values()) {
      const deadline = admission.startedAt + JOIN_DEADLINE_MS;
      const startSlot = minuteStartOf(admission.startedAt);
      const deadlineSlot = minuteStartOf(deadline);
      if (deadlineSlot > slot && startSlot <= slot && !eligible) this.joinCollectionGaps.add(admission.operation);
      if (!eligible || deadlineSlot !== slot || this.seen.has(admission.operation)) continue;
      if (this.joinCollectionGaps.has(admission.operation) || (startSlot < slot && startSlot > this.closedThrough)) {
        uncertainSeries.add(`join-${admission.region}`);
        continue;
      }
      this.observe({ ...admission, journey: 'join', result: 'timeout', observedAt: deadline });
    }
    this.closedThrough = slot;
    const terminals = eligible && !this.incomplete.has(slot) ? [...(this.buckets.get(slot)?.values() ?? [])] : [];
    for (const series of SERIES) {
      const counts = emptyTrafficCounts();
      const contributors = new Map<string, number>();
      const allContributions = new Map<string, number>();
      let attempts = 0;
      let largest = 0;
      let largestOverall = 0;
      for (const terminal of terminals) {
        if (terminal.series !== series) continue;
        counts[terminal.result] += 1;
        const overall = (allContributions.get(terminal.contributor) ?? 0) + 1;
        allContributions.set(terminal.contributor, overall);
        largestOverall = Math.max(largestOverall, overall);
        if (terminal.result === 'cancel') continue;
        const contribution = (contributors.get(terminal.contributor) ?? 0) + 1;
        contributors.set(terminal.contributor, contribution);
        largest = Math.max(largest, contribution);
        attempts += 1;
      }
      if (uncertainSeries.has(series) || contributors.size < 5 || largest * 2 > attempts || largestOverall * 2 > attempts + counts.cancel) {
        this.diagnostics.withheldBuckets += 1;
        continue;
      }
      this.diagnostics.qualifiedBuckets += 1;
      this.buffer.offer({
        schema: '1.0', id: `bucket-${sha256Hex(JSON.stringify([this.scope.envId, series, slot])).slice(0, 40)}`,
        producer: PRODUCER, series, map: LEARNSTACK_MAP, release: RELEASE, start: formatUtc(slot), observed: formatUtc(slot + MINUTE_MS),
        revision: 1, kind: 'traffic', region: 'all', complete: true, counts,
      });
    }
    for (const at of this.buckets.keys()) if (at <= slot) this.buckets.delete(at);
    for (const at of this.incomplete) if (at <= slot) this.incomplete.delete(at);
  }

  private validOperation(input: Pick<ExampleTerminal, 'operation' | 'contributor' | 'startedAt'>) {
    return /^fixture-(?:school|institution)-[a-z0-9-]{1,38}$/u.test(input.contributor) && isContractId(input.operation) &&
      Number.isSafeInteger(input.startedAt);
  }

  private prune(now: number): void {
    const oldest = minuteStartOf(now - EXPORT_LIFETIME_MS);
    if (oldest <= this.prunedThrough) return;
    this.prunedThrough = oldest;
    for (const at of this.buckets.keys()) if (at < oldest) this.buckets.delete(at);
    for (const at of this.incomplete) if (at < oldest) this.incomplete.delete(at);
    for (const [operation, terminal] of this.seen) if (terminal.endedAt < oldest) this.seen.delete(operation);
    for (const [operation, admission] of this.admissions) {
      if (admission.startedAt + JOIN_DEADLINE_MS >= oldest) continue;
      this.admissions.delete(operation);
      this.joinCollectionGaps.delete(operation);
    }
  }
}
