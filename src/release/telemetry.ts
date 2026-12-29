import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import { monitorEventLoopDelay, performance } from 'node:perf_hooks';
import type { Hono } from 'hono';
import { AppError } from '../lib/errors.ts';

type OneClick = 'applied' | 'replayed' | 'invalid' | 'temporary';
type Trace = { id: string; failure?: string; source?: string; effects: string[]; parent?: string; oneClick?: OneClick };
const context = new AsyncLocalStorage<Trace>();
export const current = () => context.getStore();
export function oneClickOutcome(result: OneClick) {
  const trace = current();
  if (trace) trace.oneClick = result;
}
export function effect(action: string) {
  const trace = current();
  if (trace && /^[a-z_]{1,30}$/u.test(action) && trace.effects.length < 5) trace.effects.push(action);
}
export function failure(e: unknown) {
  const trace = current();
  if (!trace) return;
  const err = e as { code?: unknown; stack?: unknown };
  if (e instanceof AppError) trace.failure = e.code;
  else if (typeof err?.code === 'string' && /^ERR_SQLITE_[A-Z_]+$|^E(?:NOENT|ACCES|IO|NOSPC|TIMEDOUT)$/u.test(err.code))
    trace.failure = err.code;
  else trace.failure = 'internal';
  // Never forward stack text, paths, exception messages, queries, headers or form values.
  if (typeof err?.stack === 'string')
    trace.source = err.stack
      .split('\n')
      .slice(1)
      .map((l) => /\/((?:release\/)?[a-z-]+\.(?:ts|mjs):\d+:\d+)\)?$/u.exec(l)?.[1])
      .filter(Boolean)
      .slice(0, 4)
      .join(' ');
}
const paths = new Set([
  '/',
  '/signin',
  '/signup',
  '/access',
  '/verify',
  '/logout',
  '/opening',
  '/opening/renew',
  '/recover',
  '/account',
  '/applications',
  '/applications/template',
  '/applications/workspace',
  '/team',
  '/portfolio',
  '/billing',
  '/billing/statement',
  '/retirement',
  '/support',
  '/restricted',
  '/migration',
  '/contact',
  '/inbox',
  '/reviews',
  '/promotions',
  '/redeem',
  '/setup',
  '/page',
  '/manage',
  '/help',
  '/settings',
  '/customers',
  '/diagnostics',
  '/sources',
  '/cases',
  '/v1/status',
  '/v1/updates',
  '/history',
  '/languages',
  '/brand',
  '/updates',
  '/templates',
  '/brand/upload',
  '/brand/asset',
  '/brand/view',
]);
function routeLabel(path: string) {
  if (path.startsWith('/v1/pages/')) return 'editorial_command';
  if (paths.has(path)) return path.slice(1).replace('/', '_') || 'home';
  return path.startsWith('/ui/') ? 'asset' : 'other';
}
function traceError(trace: Trace, name: string, status: number | string) {
  if (typeof status !== 'number') return ['failed', 'held', 'stale', 'unconfirmed'].includes(status);
  const paused = name.endsWith('_paused_write') || trace.effects.includes('access_held');
  return status >= 500 && !(status === 503 && !trace.failure && paused);
}
const buckets = [0.01, 0.05, 0.1, 0.2, 0.25, 0.5, 1, 2, 5, 10, Infinity];
type Row = { count: number; total: number; hits: number[]; errors: number; rejections: number };
export class Telemetry {
  private readonly rows = new Map<string, Row>();
  private readonly oneClick = { applied: 0, replayed: 0, invalid: 0, temporary: 0 };
  private readonly lag = monitorEventLoopDelay({ resolution: 25 });
  private last = performance.eventLoopUtilization();
  private gauges: Record<string, number> = {};
  private readonly recent: string[] = [];
  constructor(
    private readonly revision: string,
    private readonly output = (line: string) => console.log(line)
  ) {
    this.lag.enable();
  }
  close() {
    this.lag.disable();
  }
  sample(gauges: Record<string, number> = {}) {
    const cpu = process.cpuUsage();
    const mem = process.memoryUsage();
    const utilization = performance.eventLoopUtilization(this.last);
    this.last = performance.eventLoopUtilization();
    this.gauges = {
      ...gauges,
      rss_bytes: mem.rss,
      heap_bytes: mem.heapUsed,
      cpu_seconds_total: (cpu.user + cpu.system) / 1e6,
      event_loop_p99_seconds: this.lag.percentile(99) / 1e9,
      event_loop_fraction: utilization.utilization,
    };
    this.lag.reset();
  }
  private lastError = 0;
  private finish(trace: Trace, name: string, start: number, status: number | string) {
    if (status === 'idle') return;
    if (trace.oneClick) this.oneClick[trace.oneClick]++;
    const seconds = (performance.now() - start) / 1000;
    const row = this.rows.get(name) ?? { count: 0, total: 0, hits: buckets.map(() => 0), errors: 0, rejections: 0 };
    this.rows.set(name, row);
    row.count++;
    row.total += seconds;
    buckets.forEach((le, i) => {
      if (seconds <= le) row.hits[i] = row.hits[i]! + 1;
    });
    const error = traceError(trace, name, status);
    if (error) {
      row.errors++;
      this.lastError = Date.now() / 1000;
    }
    const warning = typeof status === 'number' ? status >= 400 : ['queued', 'canceled'].includes(status);
    if (warning && !error) row.rejections++;
    const report = error || warning || seconds > 1;
    if (name.startsWith('subscribe_') && warning && !error && row.rejections % 100 !== 1) return;
    if (report) {
      this.recent.unshift(`${new Date().toISOString()} ${name} ${status} · ${trace.id}`);
      this.recent.length = Math.min(this.recent.length, 30);
    }
    if (!name.startsWith('reader_') || report || row.count % 100 === 1) {
      const level = report ? 'warn' : 'info';
      this.output(
        JSON.stringify({
          at: new Date().toISOString(),
          revision: this.revision,
          level: error ? 'error' : level,
          operation: name,
          status,
          ms: Math.round(seconds * 1000),
          ...trace,
        })
      );
    }
  }
  observe(name: string, fn: () => Response | Promise<Response>) {
    const trace: Trace = { id: randomUUID(), effects: [] },
      start = performance.now();
    return context.run(trace, async () => {
      let status = 503;
      try {
        const res = await fn();
        status = res.status;
        res.headers.set('X-Request-Id', trace.id);
        res.headers.set('Server-Timing', 'app;dur=' + (performance.now() - start).toFixed(1));
        return res;
      } catch (e) {
        failure(e);
        return new Response('Unavailable · ' + trace.id, {
          status: 503,
          headers: { 'X-Request-Id': trace.id, 'Cache-Control': 'no-store' },
        });
      } finally {
        this.finish(trace, name, start, status);
      }
    });
  }
  route(surface: string, app: Hono, req: Request) {
    const label = routeLabel(new URL(req.url).pathname);
    const method = req.method === 'POST' ? 'write' : 'read';
    return this.observe(surface + '_' + label + '_' + method, () => app.fetch(req));
  }
  task(name: string, fn: () => Promise<string> | string) {
    const trace: Trace = { id: randomUUID(), effects: [] },
      start = performance.now();
    return context.run(trace, async () => {
      let state = 'failed';
      try {
        state = await fn();
        return state;
      } catch (e) {
        failure(e);
        return state;
      } finally {
        this.finish(trace, name, start, state);
      }
    });
  }
  mail(profile: string, operation: string, status: number, ms: number, requestId?: string) {
    const trace: Trace = { id: randomUUID(), parent: current()?.id, effects: [] };
    if (requestId && /^req_[\w-]{1,92}$/u.test(requestId)) trace.effects.push(requestId);
    const name = 'hc_' + profile + '_' + operation.replaceAll('.', '_');
    this.finish(trace, name, performance.now() - ms, status || 503);
  }
  dashboard() {
    return {
      rows: Array.from(this.rows, ([name, r]) => ({
        name,
        count: r.count,
        average: Math.round((1000 * r.total) / r.count),
        errors: r.errors,
        rejected: r.rejections,
      })),
      gauges: this.gauges,
      recent: this.recent,
      revision: this.revision,
    };
  }
  metrics() {
    const lines = ['uptimefinch_last_error_seconds ' + this.lastError, '# TYPE uptimefinch_duration_seconds histogram'];
    for (const [name, r] of this.rows) {
      const labels = `operation="${name}"`;
      buckets.forEach((b, i) =>
        lines.push(
          `uptimefinch_duration_seconds_bucket{${labels},le="${Number.isFinite(b) ? b : '+Inf'}"} ${r.hits[i]}`
        )
      );
      lines.push(
        `uptimefinch_duration_seconds_sum{${labels}} ${r.total}`,
        `uptimefinch_duration_seconds_count{${labels}} ${r.count}`,
        `uptimefinch_errors_total{${labels}} ${r.errors}`,
        `uptimefinch_rejections_total{${labels}} ${r.rejections}`
      );
    }
    lines.push('# TYPE uptimefinch_one_click_total counter');
    for (const [result, count] of Object.entries(this.oneClick))
      lines.push(`uptimefinch_one_click_total{result="${result}"} ${count}`);
    for (const [k, v] of Object.entries(this.gauges)) if (Number.isFinite(v)) lines.push(`uptimefinch_${k} ${v}`);
    return lines.join('\n') + '\n';
  }
}
