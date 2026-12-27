import { Hono, type Context } from 'hono';
import { ContractError, validateObservationV1, type ValidatedObservationV1 } from '../../domain/contracts.ts';
import { observedCutoff, revisedCutoff } from '../../domain/m1/slot.ts';
import { MINUTE_MS } from '../../domain/time.ts';
import { safeEqualText, sha256Hex } from '../../lib/crypto.ts';
import { AppError } from '../../lib/errors.ts';
import { configureMachineHttp, readJson } from '../../web/http.ts';
import type { Store } from '../core.ts';
import { certificate, fieldCheck } from './field.ts';
import { dirtySlot } from './evaluate.ts';
import { active, audience } from './intake-grants.ts';
import { compactedSlot, retention } from './intake-events.ts';
import { currentTarget, registrations, sourceScope } from './sources-policy.ts';
import type { MachineGrant } from './types.ts';
export { intakeSchema } from './intake-schema.ts';
export { cleanIntake, slotEvents, validateIntake } from './intake-events.ts';
export { granted, validateGrants } from './intake-grants.ts';

function denied(): never {
  throw new AppError(403, 'scope', 'Invalid producer scope');
}
function conflict(): never {
  throw new AppError(409, 'conflict', 'Conflicting receipt');
}

function authenticate(store: Store, c: Context): MachineGrant {
  if (store.onHold()) throw new AppError(503, 'unavailable', 'Intake is on hold', { retryAfterSeconds: 5 });
  const token = /^Bearer ([a-zA-Z0-9_-]{43,128})$/u.exec(c.req.header('authorization') ?? '')?.[1];
  const digest = token && sha256Hex(token);
  const grants = digest && store.config.monitoring?.grants.filter((g) => safeEqualText(g.digest, digest));
  const grant = grants && grants.length === 1 && grants[0];
  if (!grant || !active(grant, store.now)) throw new AppError(401, 'auth', 'Invalid producer credential');
  if (
    c.req.header('x-uptimefinch-writer') !== grant.producer ||
    !safeEqualText(c.req.header('x-uf-client') ?? '', grant.certificate)
  )
    denied();
  if (sourceScope(store, grant.page).binding !== grant.binding) denied();
  return grant;
}

// Leave ten percent of each window for new slots. Charge retries and invalid
// requests to the authenticated producer, independent of credential rotation.
function charge(store: Store, grant: MachineGrant, replay: boolean) {
  const { db, now } = store;
  const key = [grant.page, grant.binding, grant.producer];
  db.transaction(() => {
    db.run('DELETE FROM observation_attempt WHERE page=? AND binding=? AND producer=? AND at<=?', [
      ...key,
      now - MINUTE_MS,
    ]);
    const rows = db.all<{ at: number }>(
      'SELECT at FROM observation_attempt WHERE page=? AND binding=? AND producer=? ORDER BY at DESC',
      key
    );
    const minute = rows[replay ? 107 : 119];
    const burst = rows[replay ? 53 : 59];
    const until = Math.max(minute ? minute.at + MINUTE_MS : 0, burst ? burst.at + 10000 : 0);
    if (until > now)
      throw new AppError(429, 'throttled', 'Producer limit reached', {
        retryAfterSeconds: Math.ceil((until - now) / 1000),
      });
    db.run('INSERT INTO observation_attempt VALUES(?,?,?,?)', [...key, now]);
  });
}

function clockHold(): never {
  throw new AppError(503, 'unavailable', 'Receipt clock behind evaluation', { retryAfterSeconds: 5 });
}

function registrationFor(store: Store, grant: MachineGrant, event: ValidatedObservationV1) {
  const { page, binding, producer } = grant;
  const row = registrations(store, page, binding, event.startAt).find((r) => r.source.series === event.series);
  if (!row) denied();
  const source = row.source;
  if (
    event.kind !== source.kind ||
    (source.kind === 'traffic'
      ? source.region !== event.region || source.producer !== producer
      : event.region === 'all' || source.producers[event.region] !== producer)
  )
    denied();
  if (row.map !== event.map || row.release !== event.release) throw new AppError(422, 'map', 'Unknown map or release');
  if (!currentTarget(store, row, event.startAt)) denied();
  return row;
}

function checkRevision(store: Store, grant: MachineGrant, event: ValidatedObservationV1, now: number) {
  const { page, binding, producer } = grant;
  const { db } = store;
  const slot = [page, binding, event.series, event.region, event.startAt];
  const lookup =
    'SELECT producer,event,received FROM observation WHERE page=? AND binding=? AND series=? AND region=? AND slot=? AND revision=?';
  if (db.get(lookup, [...slot, event.revision])) conflict();
  if (event.revision > 1) {
    const previous = db.get<{ producer: string; event: string; received: number }>(lookup, [
      ...slot,
      event.revision - 1,
    ]);
    if (previous?.producer !== producer || event.replaces !== previous.event)
      throw new AppError(409, 'predecessor', 'Missing predecessor');
    if (previous.received > now) clockHold();
  }
}

function commit(store: Store, grant: MachineGrant, event: ValidatedObservationV1) {
  const { page, binding, producer } = grant;
  const { db, now } = store;
  if (!active(grant, now)) throw new AppError(401, 'auth', 'Expired producer credential');
  if (event.producer !== producer || !grant.series.includes(event.series)) denied();
  const id = [page, binding, producer, event.id];
  const body = JSON.stringify(event);
  const digest = sha256Hex(body);
  const prior = db.get<{ received: number; digest: string }>(
    'SELECT received,digest FROM observation WHERE page=? AND binding=? AND producer=? AND event=?',
    id
  );
  if (prior && now - prior.received <= retention) {
    if (prior.digest !== digest) conflict();
    return 'duplicate';
  }
  if (event.observedAt > now + 5000) throw new AppError(422, 'invalid', 'Invalid observation time');
  if (now > revisedCutoff(event.startAt)) throw new AppError(422, 'expired', 'Expired slot');
  // A wall-clock correction cannot reopen a sealed decision or rewind a
  // replacement chain. Allow the exact duplicate path above throughout.
  if (
    now <= observedCutoff(event.startAt) &&
    db.get('SELECT 1 FROM m1_cursor WHERE page=? AND binding=? AND watermark>?', [page, binding, event.startAt])
  )
    clockHold();
  const row = registrationFor(store, grant, event);
  checkRevision(store, grant, event, now);
  if (
    prior &&
    !db.run(
      `DELETE FROM observation WHERE page=? AND binding=? AND producer=? AND event=?
    AND ${compactedSlot}`,
      id
    ).changes
  )
    conflict();
  db.run('INSERT INTO observation VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)', [
    ...id,
    event.series,
    event.region,
    event.startAt,
    event.revision,
    row.revision,
    now,
    digest,
    body,
    now <= observedCutoff(event.startAt) ? 'observed' : 'revised',
  ]);
  dirtySlot(store, page, binding, event.startAt);
  return 'stored';
}

// Immutable v1 receipts are the per-event record. Keep only a bounded
// per-producer audit signal for each outcome, without copying event IDs.
function audit(store: Store, grant: MachineGrant | undefined, action: string, code?: string) {
  const actor = grant?.producer ?? 'unknown';
  const entity = JSON.stringify([grant?.page, grant?.binding, code]);
  const bucket = store.hash('observation-audit', JSON.stringify([entity, actor, action]));
  if (
    store.db.run(
      `INSERT INTO budget VALUES(?,1,?) ON CONFLICT(bucket) DO UPDATE SET expires=excluded.expires WHERE expires<=?`,
      [bucket, store.now + MINUTE_MS, store.now]
    ).changes
  )
    store.event(actor, action, entity, 'monitoring', grant ?? {});
}

// This application is reachable only on the private peer-authenticated socket.
// The edge replaces both identity headers before forwarding to the socket.
export function observations(store: Store): Hono {
  const app = new Hono();
  configureMachineHttp(app);
  app.on('POST', ['/v1/observations', '/v1/checks'], async (c) => {
    const host = (c.req.header('host') ?? new URL(c.req.url).host).toLowerCase();
    if (host !== audience && host !== audience + ':443') throw new AppError(404, 'missing', 'Invalid receiver');
    let principal: MachineGrant | undefined;
    try {
      if (
        c.req.header('origin') !== undefined ||
        c.req.header('cookie') !== undefined ||
        c.req.header('sec-fetch-site') !== undefined
      )
        denied();
      principal = authenticate(store, c);
      if (c.req.path === '/v1/checks') {
        charge(store, principal, false);
        if (new URL(c.req.url).search || c.req.header('content-encoding')) denied();
        const input = await readJson(c, 1024);
        return c.json(fieldCheck(store, authenticate(store, c), input));
      }
      let event: ValidatedObservationV1;
      try {
        if (
          new URL(c.req.url).search ||
          c.req.header('content-encoding') !== undefined ||
          !/^application\/json(?:;\s*charset=utf-8)?$/iu.test(c.req.header('content-type') ?? '')
        )
          throw new AppError(400, 'invalid', 'Invalid request');
        event = validateObservationV1(await readJson(c, 8192));
      } catch (error) {
        charge(store, principal, false);
        throw error;
      }
      charge(store, principal, store.now > observedCutoff(event.startAt));
      const state = store.db.transaction(() => {
        const grant = authenticate(store, c);
        if (
          grant.page !== principal?.page ||
          grant.binding !== principal.binding ||
          grant.producer !== principal.producer ||
          grant.certificate !== principal.certificate ||
          grant.digest !== principal.digest
        )
          denied();
        if (event.id !== c.req.header('idempotency-key')) throw new AppError(422, 'invalid', 'Invalid key');
        const result = commit(store, grant, event);
        audit(store, grant, 'observation_' + result);
        return result;
      });
      if (state === 'stored' && event.kind === 'probe' && event.result === 'pass') {
        const until = Number(c.req.header('x-uf-certificate-until'));
        if (Number.isSafeInteger(until) && until > event.observedAt && until < event.observedAt + 399 * 86400000) {
          const row = registrations(store, principal.page, principal.binding, event.startAt).find(
            (r) => r.source.series === event.series
          );
          if (row?.source.kind === 'probe' && row.source.url.startsWith('https:'))
            certificate(store, row.revision, event.region, event.startAt, until);
        }
      }
      return c.json({ id: event.id, state }, state === 'stored' ? 202 : 200);
    } catch (error) {
      const code = error instanceof AppError || error instanceof ContractError ? error.code : 'unavailable';
      audit(store, principal, 'observation_denied', code);
      throw error;
    }
  });
  return app;
}
