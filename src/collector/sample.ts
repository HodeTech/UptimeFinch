import type { ProbeResult } from '../domain/m1/types.ts';
import { PROBE_MAX_DURATION_MS } from '../domain/m1/slot.ts';
import { parseStrictJson } from '../lib/strict-json.ts';

export interface Sample {
  status: number;
  body: string;
  durationMs: number;
  failure?: 'dns' | 'tls' | 'connect' | 'timeout';
}

export function classify(sample: Sample, marker: string): ProbeResult {
  if (sample.durationMs > PROBE_MAX_DURATION_MS) return 'timeout';
  if (sample.failure) return sample.failure;
  // No redirect is followed. A readiness response contains just the predicate.
  if (sample.status !== 200 || typeof sample.body !== 'string' || Buffer.byteLength(sample.body) >= 1024)
    return 'response';
  if (marker !== 'ready') return sample.body === marker ? 'pass' : 'response';
  try {
    const result = parseStrictJson(sample.body, 1024, 2) as { ready: boolean };
    return result?.ready === true && Object.keys(result).length === 1 ? 'pass' : 'response';
  } catch {
    return 'response';
  }
}
