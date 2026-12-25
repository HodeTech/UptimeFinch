import { validateObservationV1 } from '../domain/contracts.ts';
import { formatUtc, minuteStartOf } from '../domain/time.ts';
import { TRAFFIC_COUNTER_KEYS, type TrafficCounterKey, type Region, type TrafficCounts } from '../domain/m1/types.ts';
import { sha256Hex } from '../lib/crypto.ts';
import { LocalRunner } from '../services/local-runner.ts';
import type { TargetPolicy } from '../release/monitoring/types.ts';
import { fingerprint } from './target.ts';
import { approvedEndpoint, healthCheck } from './http.ts';
import { TransientDeliveryError, type Channel } from './channel.ts';

async function deliver(channel: Channel, body: { id: string }, until?: number) {
  const submit = () => channel.submit('/v1/observations', body, until);
  const receipt = await submit().catch(async (error) => {
    if (!(error instanceof TransientDeliveryError) || error.retryMs > 5000) throw error;
    await new Promise((resolve) => setTimeout(resolve, error.retryMs));
    return submit();
  });
  if (receipt.id !== body.id || !['stored', 'duplicate'].includes(String(receipt.state)))
    throw new Error('Unacknowledged observation');
  return receipt.state;
}

// During a recheck the same sample can serve two independent purposes.
// A stale job must never swallow an active receipt, or make an exporter
// retry an already acknowledged bucket.
async function report(channel: Channel, diagnostic: object | undefined, observation?: { id: string }, until?: number) {
  const verify = async () => {
    if (!diagnostic) return 'inactive';
    const reply = await channel.submit('/v1/checks', diagnostic);
    if (reply.received !== true) throw new Error('Unacknowledged diagnostic');
    return 'diagnostic';
  };
  if (!observation) return verify();
  if (!diagnostic) return deliver(channel, observation, until);
  const [receipt] = await Promise.allSettled([deliver(channel, observation, until), verify()]);
  if (receipt.status === 'rejected') throw receipt.reason;
  return receipt.value;
}

function writerClock(now: unknown, sent: number, received: number): now is number {
  return (
    typeof now === 'number' &&
    Number.isSafeInteger(now) &&
    received >= sent &&
    now >= received - 5000 &&
    now <= sent + 5000
  );
}
export async function collect(
  target: TargetPolicy,
  region: Region,
  address: string,
  channel: Channel,
  check = healthCheck,
  clock = Date.now
) {
  const s = target.source;
  if (s.kind !== 'probe' || s.producers[region] !== channel.producer || !Number.isSafeInteger(target.expires))
    throw new Error('Mismatched region');
  approvedEndpoint(target, address);
  let before = clock();
  if (before >= target.expires || before - minuteStartOf(before) > 10000) return 'idle';
  const scope = { target: fingerprint(target), region };
  const slot = minuteStartOf(before);
  let auth = await channel.submit('/v1/checks', scope);
  let observedAt = clock();
  if (!writerClock(auth.now, before, observedAt)) return 'missed';
  // Only repeat the authorization, never the HTTP probe. No earlier slot can
  // be granted this close to its end.
  if (auth.now < slot && !auth.start) {
    await new Promise((resolve) => setTimeout(resolve, slot - Number(auth.now)));
    before = clock();
    if (before < observedAt || before > slot + 10000 || before >= target.expires) return 'missed';
    auth = await channel.submit('/v1/checks', scope);
    observedAt = clock();
  }
  if (
    !writerClock(auth.now, before, observedAt) ||
    minuteStartOf(auth.now) !== slot ||
    auth.now > slot + 10000 ||
    observedAt > slot + 10000 ||
    observedAt >= target.expires
  )
    return 'missed';
  if (auth.start !== true) return 'idle';
  const sample = await check(target, address, clock);
  const diagnostic =
    typeof auth.job === 'string'
      ? {
          ...scope,
          job: auth.job,
          result: sample.result,
          passed: sample.result === 'pass',
          duration: sample.durationMs,
        }
      : undefined;
  if (auth.enabled !== true) return report(channel, diagnostic);
  const event = new LocalRunner({
    producer: channel.producer,
    region,
    series: s.series,
    map: target.map,
    release: target.release,
  }).sample(slot, {
    observedAt,
    clockOffsetMs: auth.now - observedAt,
    selfTest: sample.result !== 'runner',
    result: sample.result,
    durationMs: sample.durationMs,
  });
  if (!event) return 'missed';
  return report(channel, diagnostic, event, sample.until);
}

// One application-owned counter per series and UTC minute. Count each terminal
// outcome once, outside of the network path. No request bodies or account IDs.
export class TrafficMinute {
  private closed = false;
  private readonly counts = Object.fromEntries(TRAFFIC_COUNTER_KEYS.map((k) => [k, 0])) as unknown as TrafficCounts;
  constructor(
    private readonly target: TargetPolicy,
    readonly start: number
  ) {
    if (target.source.kind !== 'traffic' || !Number.isSafeInteger(start) || start !== minuteStartOf(start))
      throw new Error('Invalid traffic minute');
  }
  record(outcome: TrafficCounterKey, terminal = Date.now()) {
    if (
      this.closed ||
      !Number.isSafeInteger(terminal) ||
      !TRAFFIC_COUNTER_KEYS.includes(outcome) ||
      minuteStartOf(terminal) !== this.start ||
      this.counts[outcome] >= 1000000
    )
      throw new RangeError('Invalid traffic outcome');
    this.counts[outcome]++;
  }
  close(complete: boolean, now = Date.now()) {
    const s = this.target.source;
    if (this.closed || !Number.isSafeInteger(now) || s.kind !== 'traffic' || now < this.start + 60000)
      throw new Error('Open traffic minute');
    const counts = { ...this.counts };
    if (!complete) for (const key of TRAFFIC_COUNTER_KEYS) counts[key] = 0;
    const event = {
      schema: '1.0',
      kind: 'traffic',
      revision: 1,
      producer: s.producer,
      series: s.series,
      map: this.target.map,
      release: this.target.release,
      region: s.region,
      start: formatUtc(this.start),
      observed: formatUtc(this.start + 60000),
      complete,
      counts,
      id: 'traffic-' + sha256Hex(JSON.stringify([fingerprint(this.target), this.start])).slice(0, 32),
    };
    validateObservationV1(event);
    this.closed = true;
    return event;
  }
}

export async function exportTraffic(target: TargetPolicy, body: unknown, channel: Channel, now = Date.now()) {
  const s = target.source;
  const e = validateObservationV1(body);
  if (
    s.kind !== 'traffic' ||
    e.kind !== 'traffic' ||
    e.region !== s.region ||
    e.map !== target.map ||
    e.release !== target.release ||
    e.series !== s.series ||
    e.producer !== s.producer ||
    channel.producer !== e.producer ||
    e.observedAt > now ||
    target.expires <= now
  )
    throw new Error('Invalid export scope or time');
  const scope = { target: fingerprint(target), region: e.region };
  const auth = await channel.submit('/v1/checks', { ...scope, start: e.startAt });
  const diagnostic =
    typeof auth.job === 'string' && e.complete && now - e.observedAt <= 60000
      ? { ...scope, job: auth.job, passed: true, duration: 0 }
      : undefined;
  return report(channel, diagnostic, auth.enabled === true ? (body as { id: string }) : undefined);
}
