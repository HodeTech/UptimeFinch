import { validateObservationV1, type ValidatedObservationV1 } from '../domain/contracts.ts';

export interface ObservationDelivery {
  status: number;
  receipt?: unknown;
  retryAfterMs?: number;
}

export type ObservationReceiver = (
  request: { idempotencyKey: string; body: unknown; signal: AbortSignal },
) => Promise<ObservationDelivery>;

interface Pending {
  event: ValidatedObservationV1;
  body: unknown;
  queuedAt: number;
  nextAttemptAt: number;
  attempts: number;
}

export const EXPORT_LIFETIME_MS = 15 * 60_000;
const DELAYS = [2_000, 5_000, 15_000, 30_000, 60_000];
const DELIVERY_DEADLINE_MS = 2_000;

export class ExportBuffer {
  private readonly pending = new Map<string, Pending>();
  private draining = false;
  private running = true;
  readonly counters = { accepted: 0, acknowledged: 0, retries: 0, expired: 0, dropped: 0, rejected: 0, paused: 0 };

  constructor(private readonly clock: () => number, readonly capacity = 1_800, private readonly random: () => number = Math.random) {
    if (!Number.isInteger(capacity) || capacity < 1 || capacity > 1_800) throw new RangeError('invalid exporter buffer size');
  }

  offer(body: unknown): boolean {
    if (!this.running) {
      this.counters.paused += 1;
      return false;
    }
    const event = validateObservationV1(body);
    const queued = this.pending.get(event.id);
    if (queued) {
      if (JSON.stringify(queued.event) === JSON.stringify(event)) return true;
      this.counters.rejected += 1;
      return false;
    }
    const now = this.clock();
    if (event.observedAt <= now - EXPORT_LIFETIME_MS) {
      this.counters.expired += 1;
      return false;
    }
    if (this.pending.size === this.capacity) {
      this.counters.dropped += 1;
      let oldest: Pending | undefined;
      const protectedIds = new Set([...this.pending.values()].map((item) => item.event.replaces));
      protectedIds.add(event.replaces);
      for (const item of this.pending.values()) {
        if (protectedIds.has(item.event.id)) continue;
        if (!oldest || item.event.observedAt < oldest.event.observedAt) oldest = item;
      }
      if (!oldest || event.observedAt < oldest.event.observedAt) return false;
      this.pending.delete(oldest.event.id);
    }
    this.pending.set(event.id, { event, body: structuredClone(body), queuedAt: now, nextAttemptAt: now, attempts: 0 });
    this.counters.accepted += 1;
    return true;
  }

  pause(): void { this.running = false; }
  resume(): void { this.running = true; }
  get size(): number { return this.pending.size; }

  async drain(receiver: ObservationReceiver, limit = 30): Promise<number> {
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new RangeError('invalid exporter drain limit');
    if (this.draining || !this.running) return 0;
    this.draining = true;
    let attempted = 0;
    try {
      const now = this.clock();
      for (const item of this.pending.values()) {
        if (this.deadline(item) <= now) {
          this.pending.delete(item.event.id);
          this.counters.expired += 1;
        }
      }
      const due = [...this.pending.values()].filter((item) => item.nextAttemptAt <= now).sort((a, b) => {
        // Give new minute buckets a chance ahead of backfill, but retain predecessor order within a bucket.
        return b.event.startAt - a.event.startAt || a.event.series.localeCompare(b.event.series) ||
          a.event.region.localeCompare(b.event.region) || a.event.revision - b.event.revision || a.queuedAt - b.queuedAt;
      });
      for (const item of due) {
        if (!this.running || attempted >= limit) break;
        if (this.pending.get(item.event.id) !== item) continue;
        const remaining = this.deadline(item) - this.clock();
        if (remaining <= 0) {
          this.pending.delete(item.event.id);
          this.counters.expired += 1;
          continue;
        }
        if (item.event.replaces && this.pending.has(item.event.replaces)) continue;
        attempted += 1;
        const received = await this.deliver(receiver, item, remaining);
        if (this.pending.get(item.event.id) !== item) continue;
        const acknowledged = typeof received.receipt === 'object' && received.receipt !== null &&
          'id' in received.receipt && received.receipt.id === item.event.id && 'state' in received.receipt &&
          ((received.status === 200 && received.receipt.state === 'duplicate') ||
           (received.status === 202 && received.receipt.state === 'stored'));
        if (acknowledged) {
          this.pending.delete(item.event.id);
          this.counters.acknowledged += 1;
        } else if (received.status === 429 || received.status >= 500 || received.status === 200 || received.status === 202) {
          const delay = DELAYS[Math.min(item.attempts, DELAYS.length - 1)]!;
          const jitter = Math.floor(delay * Math.max(0, Math.min(1, this.random())) * 0.2);
          item.attempts += 1;
          const retryAfter = Number.isFinite(received.retryAfterMs) ? received.retryAfterMs! : 0;
          item.nextAttemptAt = this.clock() + Math.max(retryAfter, delay + jitter);
          this.counters.retries += 1;
        } else {
          this.pending.delete(item.event.id);
          this.counters.rejected += 1;
        }
      }
      return attempted;
    } finally {
      this.draining = false;
    }
  }

  private deadline(item: Pending): number {
    return Math.min(item.queuedAt, item.event.observedAt) + EXPORT_LIFETIME_MS;
  }

  private async deliver(receiver: ObservationReceiver, item: Pending, remaining: number): Promise<ObservationDelivery> {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<ObservationDelivery>((resolve) => {
      timer = setTimeout(() => {
        controller.abort();
        resolve({ status: 503 });
      }, Math.min(DELIVERY_DEADLINE_MS, remaining));
    });
    try {
      return await Promise.race([
        receiver({ idempotencyKey: item.event.id, body: structuredClone(item.body), signal: controller.signal }),
        timeout,
      ]);
    } catch {
      return { status: 503 };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
}
