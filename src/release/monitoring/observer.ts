import { Worker } from 'node:worker_threads';
import { PROBE_MAX_DURATION_MS, PROBE_START_WINDOW_MS } from '../../domain/m1/slot.ts';
import type { Region, ProbeResult } from '../../domain/m1/types.ts';
import { minuteStartOf, parseUtc } from '../../domain/time.ts';
import { sha256Hex } from '../../lib/crypto.ts';
import { parseStrictJson } from '../../lib/strict-json.ts';
import { LocalRunner } from '../../services/local-runner.ts';
import type { Store } from '../core.ts';
import { dispatchable, enqueueObservation, flushObservations } from './buffer.ts';
import { observations } from './intake.ts';
import { active, audience, grantedThrough } from './intake-grants.ts';
import { currentTarget, registrations } from './sources-policy.ts';
import type { MonitoringSettings, Registration } from './types.ts';

interface Health {
  selfTest: boolean;
  offset: number;
  bearers: string[];
}
interface Sample {
  status: number;
  body: string;
  durationMs: number;
  failure?: 'dns' | 'tls' | 'connect' | 'timeout';
}
export interface SyntheticRegion extends Health, Sample {}
export interface ObserverTransport extends Health {
  probe: (url: string, signal: AbortSignal) => Promise<Sample>;
}

export function validateRegions(settings: MonitoringSettings) {
  const seen = new Set<string>();
  for (const [region, r] of Object.entries(settings.regions ?? {})) {
    if (
      !['a', 'b'].includes(region) ||
      !r ||
      typeof r.selfTest !== 'boolean' ||
      !Number.isSafeInteger(r.offset) ||
      !Array.isArray(r.bearers) ||
      !r.bearers.length ||
      r.bearers.length > 100 ||
      !Number.isSafeInteger(r.durationMs) ||
      r.durationMs < 0 ||
      r.durationMs > PROBE_MAX_DURATION_MS ||
      !Number.isInteger(r.status) ||
      r.status < 100 ||
      r.status > 599 ||
      typeof r.body !== 'string' ||
      Buffer.byteLength(r.body) >= 1024 ||
      (r.failure !== undefined && !['dns', 'tls', 'connect', 'timeout'].includes(r.failure))
    )
      throw new Error('Invalid observer control');
    for (const bearer of r.bearers) {
      if (
        typeof bearer !== 'string' ||
        !/^[\w-]{43,128}$/u.test(bearer) ||
        seen.has(bearer) ||
        !settings.grants.some(
          (g) =>
            g.digest === sha256Hex(bearer) &&
            settings.targets.some(
              (t) =>
                t.page === g.page &&
                t.binding === g.binding &&
                t.source.kind === 'probe' &&
                t.source.producers[region as Region] === g.producer &&
                g.series.includes(t.source.series)
            )
        )
      )
        throw new Error('Invalid observer grant');
      seen.add(bearer);
    }
  }
}

// A constant IPC-only module. No URLs, credentials, host environment, user
// code, or network capability are needed to generate a synthetic response.
const moduleUrl = new URL(
  'data:text/javascript,' +
    encodeURIComponent("import {parentPort,workerData} from 'node:worker_threads';parentPort.postMessage(workerData);")
);
function synthetic(r: SyntheticRegion): ObserverTransport {
  const { status, body, durationMs, failure } = r;
  return {
    ...r,
    probe: (_url, signal) =>
      new Promise((resolve, reject) => {
        const worker = new Worker(moduleUrl, {
          workerData: { status, body, durationMs, failure },
          env: {},
          execArgv: [],
          resourceLimits: { maxOldGenerationSizeMb: 16, maxYoungGenerationSizeMb: 4 },
        });
        const abort = () => void worker.terminate();
        signal.addEventListener('abort', abort, { once: true });
        worker.once('message', resolve);
        worker.once('error', reject);
        worker.once('exit', () => {
          signal.removeEventListener('abort', abort);
          reject(new Error('No response'));
        });
      }),
  };
}

function authorize(
  store: Store,
  transport: Health,
  page: string,
  binding: number,
  producer: string,
  series: string,
  now: number,
  excluded?: string
) {
  for (const bearer of transport.bearers) {
    if (bearer === excluded) continue;
    const digest = sha256Hex(bearer);
    const grant = store.config.monitoring?.grants.find(
      (g) =>
        g.digest === digest &&
        g.page === page &&
        g.binding === binding &&
        g.producer === producer &&
        g.series.includes(series) &&
        active(g, now)
    );
    if (grant) return { grant, bearer };
  }
}

function classify(sample: Sample, marker: string): ProbeResult {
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

async function runProbe(transport: ObserverTransport, url: string, marker: string) {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<Sample>((resolve) => {
      timer = setTimeout(() => {
        resolve({ failure: 'timeout', durationMs: PROBE_MAX_DURATION_MS, status: 0, body: '' });
        controller.abort();
      }, PROBE_MAX_DURATION_MS);
    });
    const response = await Promise.race([timeout, transport.probe(url, controller.signal)]);
    if (!Number.isSafeInteger(response.durationMs) || response.durationMs < 0)
      throw new Error('Invalid observer clock');
    return { result: classify(response, marker), duration: Math.min(response.durationMs, PROBE_MAX_DURATION_MS) };
  } catch {
    return { result: 'runner' as const, duration: 0 };
  } finally {
    clearTimeout(timer);
  }
}

function skipReason(now: number, slot: number, allowed: boolean, transport: Health) {
  if (now < slot || now > slot + PROBE_START_WINDOW_MS) return 'missed';
  if (!allowed) return 'authority';
  if (!transport.selfTest) return 'self-test';
  if (!Number.isSafeInteger(transport.offset) || Math.abs(transport.offset) > 5000) return 'clock';
  return null;
}

// Keep active row IDs local to this writer. A replacement process has no
// active calls and must still diagnose overdue claims after a crash.
const inFlight = new WeakMap<Store, Set<number>>();
function owned(store: Store) {
  let rows = inFlight.get(store);
  if (!rows) {
    rows = new Set();
    inFlight.set(store, rows);
  }
  return rows;
}

function claimStart(store: Store, region: Region, transport: ObserverTransport, row: Registration, slot: number) {
  const { page, binding, source, revision } = row;
  if (source.kind !== 'probe') return;
  const producer = source.producers[region],
    series = source.series;
  return store.db.transaction(() => {
    const { offset, selfTest } = transport;
    const allowed = currentTarget(store, row, slot);
    const now = store.now;
    const reason = skipReason(now, slot, allowed, transport);
    // v1 represents a start in whole seconds. If a grant starts partway
    // through this second after a gap, leave the slot free for the next tick.
    if (
      !reason &&
      now % 1000 !== 0 &&
      grantedThrough(store, page, binding, producer, series, now - (now % 1000)) <= now &&
      authorize(store, transport, page, binding, producer, series, now)
    )
      return;
    const inserted = store.db.run(
      `INSERT INTO observer_run(page,binding,series,region,slot,registration,producer,heartbeat,skew,selfTest,started,reason)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING`,
      [
        page,
        binding,
        series,
        region,
        slot,
        revision,
        producer,
        now,
        Number.isSafeInteger(offset) ? offset : null,
        Number(selfTest),
        reason ? null : now,
        reason,
      ]
    );
    if (!inserted.changes || reason === 'missed' || reason === 'authority') return;
    return { producer, series, heartbeat: now, reason, id: Number(inserted.lastInsertRowid), url: source.url };
  });
}

async function observe(store: Store, region: Region, transport: ObserverTransport, row: Registration, slot: number) {
  const { db } = store;
  const { page, binding, map, release } = row;
  const claim = claimStart(store, region, transport, row, slot);
  if (!claim) return;
  const { id, series, producer } = claim;
  // The claim can wait on durable storage. Recheck the start window and
  // authority immediately before dispatch. Never start a catch-up request.
  const allowed = currentTarget(store, row, slot);
  const dispatch = store.now;
  if (dispatch < claim.heartbeat || dispatch > slot + PROBE_START_WINDOW_MS) {
    db.run("UPDATE observer_run SET started=NULL,reason='missed' WHERE rowid=?", [id]);
    return;
  }
  if (
    !allowed ||
    !authorize(store, transport, page, binding, producer, series, dispatch) ||
    grantedThrough(store, page, binding, producer, series, dispatch - (dispatch % 1000)) <= dispatch
  ) {
    db.run("UPDATE observer_run SET started=NULL,reason='authority' WHERE rowid=?", [id]);
    return;
  }
  // Save the dispatch timestamp with the result. Another synchronous commit
  // here could itself push the probe beyond the start window.
  const started = claim.reason ? null : dispatch;
  const observedAt = started ?? claim.heartbeat;
  const jobs = owned(store);
  jobs.add(id);
  try {
    const { result, duration } = claim.reason
      ? { result: 'runner' as const, duration: 0 }
      : await runProbe(transport, claim.url, row.marker);
    db.transaction(() => {
      // Preserve a continuous rotation, but a later grant cannot revive a
      // revoked result. Never overwrite an interrupted claim.
      const through = grantedThrough(store, page, binding, producer, series, observedAt);
      if (through <= store.now || !currentTarget(store, row, slot)) {
        db.run(
          "UPDATE observer_run SET started=?,reason='authority' WHERE rowid=? AND result IS NULL AND reason IS NOT 'interrupted'",
          [started, id]
        );
        return;
      }
      const reason = claim.reason ?? (result === 'runner' ? 'transport' : null);
      if (
        !db.run(
          `UPDATE observer_run SET started=?,result=?,duration=?,reason=? WHERE rowid=?
        AND result IS NULL AND reason IS NOT 'interrupted'`,
          [started, result, duration, reason, id]
        ).changes
      )
        return;
      const event = new LocalRunner({ producer, series, map, release, region }).sample(slot, {
        selfTest: !claim.reason,
        clockOffsetMs: 0,
        observedAt,
        result,
        durationMs: duration,
      });
      if (!event || !enqueueObservation(store, page, binding, event))
        store.event('system', 'observation_not_queued', JSON.stringify([page, binding, region]));
    });
  } finally {
    jobs.delete(id);
  }
}

async function flush(store: Store, page: string, binding: number, region: Region, transport: ObserverTransport) {
  const app = observations(store);
  return flushObservations(store, page, binding, region, async ({ body, idempotencyKey, signal }) => {
    const { producer, series, observed } = body as { producer: string; series: string; observed: string };
    const send = async (credential: NonNullable<ReturnType<typeof authorize>>) =>
      app.request('https://' + audience + '/v1/observations', {
        method: 'POST',
        signal,
        headers: {
          host: audience,
          'content-type': 'application/json',
          'idempotency-key': idempotencyKey,
          authorization: 'Bearer ' + credential.bearer,
          'x-uptimefinch-writer': producer,
          'x-uf-client': credential.grant.certificate,
        },
        body: JSON.stringify(body),
      });
    // A credential can expire during request parsing. Retry once on a
    // different current bearer, retaining the original idempotency key.
    let excluded: string | undefined;
    for (let attempt = 0; attempt < 2; attempt++) {
      const credential = authorize(store, transport, page, binding, producer, series, store.now, excluded);
      if (!credential) return { status: 503 };
      if (grantedThrough(store, page, binding, producer, series, parseUtc(observed)) <= store.now)
        return { status: 403 };
      const response = await send(credential);
      if (response.status !== 401)
        return {
          status: response.status,
          receipt: await response.json(),
          retryAfterMs: Number(response.headers.get('retry-after')) * 1000,
        };
      excluded = credential.bearer;
    }
    return { status: 503 };
  });
}

type Pool = Record<Region, Set<Promise<void>>>;
const pools = new WeakMap<Store, Pool>();
export async function drainObservers(store: Store) {
  const pool = pools.get(store);
  if (pool) await Promise.allSettled([...pool.a, ...pool.b]);
}

export async function observerWork(store: Store, region: Region): Promise<string> {
  const settings = store.config.monitoring;
  const control = settings?.regions?.[region];
  const transport = settings?.observer?.[region] ?? (control && synthetic(control));
  if (!transport || store.onHold()) return 'idle';
  const { db, now } = store;
  const slot = minuteStartOf(now);
  db.run(
    `UPDATE observer_run SET reason='interrupted' WHERE region=? AND started<? AND result IS NULL AND reason IS NULL
    AND rowid NOT IN (SELECT value FROM json_each(?))`,
    [region, now - PROBE_MAX_DURATION_MS, JSON.stringify([...owned(store)])]
  );
  const pool = pools.get(store) ?? { a: new Set<Promise<void>>(), b: new Set<Promise<void>>() };
  pools.set(store, pool);
  const active = pool[region];
  // Interleave platforms first, then rotate both platform and target order each
  // minute. A slow request consumes one seat, never the next scheduler tick.
  const batch = db.all<{ page: string; binding: number; revision: string }>(
    `WITH candidates AS (
    SELECT s.page,s.binding,s.revision,s.series,
     row_number() OVER (PARTITION BY p.domain ORDER BY s.page,s.key) AS position,
     count(*) OVER (PARTITION BY p.domain) AS targets,
     dense_rank() OVER (ORDER BY p.domain) AS platform
    FROM source_registration s JOIN page_identity i USING(page,binding) JOIN pages p ON p.id=s.page
    JOIN service v ON v.page=s.page AND v.publicKey=s.key
    JOIN platforms account ON account.domain=p.domain AND account.owner=p.owner AND account.until>?
    WHERE p.state='active' AND v.retiredAt IS NULL AND s.suspended=0
      AND s.starts<=? AND (s.ends IS NULL OR s.ends>?) AND json_extract(s.source,'$.kind')='probe'
      AND NOT EXISTS (SELECT 1 FROM source_draft d WHERE d.page=s.page AND d.binding=s.binding
        AND d.key=s.key AND d.state='approved' AND d.effective<=?))
    SELECT page,binding,revision FROM candidates c WHERE NOT EXISTS (
      SELECT 1 FROM observer_run r WHERE r.page=c.page AND r.binding=c.binding
      AND r.series=c.series AND r.region=? AND r.slot=?)
    ORDER BY (position+?)%targets,(platform+?)%(SELECT max(platform) FROM candidates) LIMIT ?`,
    [now, slot, slot, slot, region, slot, slot / 60000, slot / 60000, Math.min(8, 32 - active.size)]
  );
  for (const item of batch) {
    const row = registrations(store, item.page, item.binding, slot).find((r) => r.revision === item.revision);
    if (!row) continue;
    const job = observe(store, region, transport, row, slot).catch(() => {
      store.event('system', 'observer_failure', JSON.stringify([row.page, row.binding, region]));
    });
    active.add(job);
    void job.then(
      () => active.delete(job),
      () => active.delete(job)
    );
  }
  const due = db.all<{ page: string; binding: number }>(
    `SELECT page,binding FROM observation_queue q WHERE lane=? AND due<=? AND (q.expires<=? OR ${dispatchable})
    GROUP BY page,binding ORDER BY min(due),page,binding LIMIT 4`,
    [region, store.now, store.now]
  );
  for (const scope of due) await flush(store, scope.page, scope.binding, region, transport);
  return batch.length || due.length ? 'processed' : 'idle';
}
