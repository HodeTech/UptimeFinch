import { isContractId } from '../domain/contracts.ts';
import { PROBE_MAX_DURATION_MS, PROBE_START_WINDOW_MS } from '../domain/m1/slot.ts';
import { PROBE_RESULTS, type ProbeResult, type Region } from '../domain/m1/types.ts';
import { formatUtc, isMinuteAligned } from '../domain/time.ts';
import { sha256Hex } from '../lib/crypto.ts';

export interface RunnerRegistration {
  producer: string;
  series: string;
  region: Region;
  map: string;
  release: string;
}

export interface RunnerSample {
  observedAt: number;
  result: ProbeResult;
  durationMs: number;
  clockOffsetMs: number;
  selfTest: boolean;
}

/** Local only. Receives a synthetic observation from the caller and never opens a network socket. */
export class LocalRunner {
  private lastSlot: number | null = null;

  constructor(private readonly registration: RunnerRegistration) {
    if (![registration.producer, registration.series, registration.map, registration.release].every(isContractId)) {
      throw new RangeError('invalid runner identifiers');
    }
  }

  sample(slot: number, sample: RunnerSample) {
    if (!isMinuteAligned(slot) || (this.lastSlot !== null && slot <= this.lastSlot)) return null;
    if (!PROBE_RESULTS.includes(sample.result) || !Number.isSafeInteger(sample.observedAt) || sample.observedAt < slot || sample.observedAt > slot + PROBE_START_WINDOW_MS) return null;
    const healthy = sample.selfTest && Number.isFinite(sample.clockOffsetMs) && Math.abs(sample.clockOffsetMs) <= 5_000;
    if (healthy && (!Number.isSafeInteger(sample.durationMs) || sample.durationMs < 0 || sample.durationMs > PROBE_MAX_DURATION_MS)) return null;
    this.lastSlot = slot;
    const observed = Math.floor(sample.observedAt / 1_000) * 1_000;
    const { producer, series, region, map, release } = this.registration;
    return {
      producer, series, region, map, release,
      schema: '1.0', id: `probe-${sha256Hex(JSON.stringify([producer, series, region, map, release, slot])).slice(0, 32)}`,
      kind: 'probe', start: formatUtc(slot), observed: formatUtc(observed), revision: 1,
      result: healthy ? sample.result : 'runner', durationMs: healthy ? sample.durationMs : 0,
    } as const;
  }
}
