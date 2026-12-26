import { isDeepStrictEqual } from 'node:util';
import { check, day, minute, type Store } from '../core.ts';
import { contracts, sender, validateVariables, type Profile, type Route } from './catalog.ts';
import { MailError, type Client, type Limits } from './client.ts';
import { feed, admit, readFeed, recoverFeed, inFlight, updateStatus, type Feed } from './feed.ts';
import { eligible, registerFeed, type Job } from './intent.ts';

const timeout = 5000;
const budget = 6;
function stop(store: Store, job: Job, reason: string) {
  const state = job.uncertain ? 'review' : 'stopped';
  store.db.run(
    'UPDATE hc_outbox SET state=?,reason=?,payload=NULL,authority=NULL,lease=0 WHERE id=? AND epoch=?',
    [state, reason, job.id, job.epoch]
  );
  return state;
}
function wait(count: number, error: MailError) {
  const delay = error.status === 429 && !error.retry ? minute : Math.min(30000, 1000 * 2 ** Math.min(count, 5));
  return Math.max(delay, error.retry) + Math.floor(Math.random() * 500);
}
function rejected(error: MailError) {
  return error.code !== 'unconfirmed' && [400, 401, 403, 404, 413, 415, 422, 429].includes(error.status);
}
function backoff(store: Store, prior: Feed, error: MailError) {
  const since = store.now + wait(prior.failures, error);
  const suspended = error.status === 401 || error.status === 403 || error.code === 'trust';
  store.db.run(`UPDATE hc_feed SET retry=?,failures=failures+1,fault=? WHERE scope=? AND generation=?`, [
    suspended ? Number.MAX_SAFE_INTEGER : since,
    error.code,
    prior.scope,
    prior.generation,
  ]);
  return since;
}
function choose(store: Store, scope: string) {
  // Only one ordered handoff per incident and recipient. Do not block unrelated login requests.
  return store.db.get<Job>(
    `SELECT * FROM hc_outbox j WHERE scope=? AND lease<=? AND due<=?
  AND (state='pending' OR state IN ${inFlight})
  AND (state<>'pending' OR cancel OR purpose='accounts' OR NOT EXISTS(SELECT 1 FROM hc_outbox p
    WHERE p.series=j.series AND p.rowid<j.rowid AND (p.uncertain OR p.state IN ${inFlight})))
  ORDER BY cancel DESC,due,rowid LIMIT 1`,
    [scope, store.now, store.now]
  );
}
function claim(store: Store, job: Job, lookup: boolean) {
  const now = store.now;
  return store.db.get<Job>(
    `UPDATE hc_outbox SET lease=?,epoch=epoch+1,attempts=attempts+1,
  firstTry=coalesce(firstTry,?),lookup=?,uncertain=1 WHERE id=? AND epoch=? AND lease<=? RETURNING *`,
    [now + 15000, now, Number(lookup), job.id, job.epoch, now]
  )!;
}
function current(store: Store, job: Job) {
  return store.db.get<Job>('SELECT * FROM hc_outbox WHERE id=? AND epoch=?', [job.id, job.epoch]);
}
function payload(store: Store, route: Route, job: Job) {
  const data = JSON.parse(store.open('hc-body/' + job.id, job.payload)) as { key: string; body: string };
  const body = JSON.parse(data.body);
  const { key, version } = contracts[job.purpose];
  check(
    body.reference === job.id &&
      Date.parse(body.expiresAt) === job.expires &&
      body.channel === 'email' &&
      body.template.key === key &&
      body.template.version === version &&
      isDeepStrictEqual(body.template.content, route.content) &&
      isDeepStrictEqual(body.sender, {
        ...sender(route, job.purpose),
        ...(route.address ? { address: route.address } : {}),
      }) &&
      store.hash('hc-recipient', body.to.address) === job.recipient
  );
  validateVariables(job.purpose, body.template.variables);
  return data;
}
function prepare(store: Store, route: Route, item: Job, limits: Limits) {
  const { db, now } = store;
  const lookup = now >= item.expires && !!item.uncertain;
  if (item.lookup || (item.firstTry && now >= item.firstTry + 30 * day)) return stop(store, item, 'review');
  if (!lookup) {
    if (
      !eligible(store, item) ||
      route.mode === 'drain' ||
      item.attempts >= budget ||
      now + timeout >= item.expires
    ) {
      if (!item.uncertain) return stop(store, item, 'ineligible');
      db.run('UPDATE hc_outbox SET cancel=1,due=? WHERE id=?', [item.expires, item.id]);
      return 'waiting';
    }
    if (
      db.get('SELECT 1 FROM hc_outbox WHERE scope=? AND recipient=? AND firstTry>? AND id<>? LIMIT 1 OFFSET ?', [
        item.scope,
        item.recipient,
        now - 60 * minute,
        item.id,
        limits.perHour - 1,
      ])
    ) {
      db.run('UPDATE hc_outbox SET due=? WHERE id=?', [now + minute, item.id]);
      return 'limited';
    }
  }
  let request;
  try {
    request = payload(store, route, item);
  } catch {
    return stop(store, item, 'content');
  }
  return { request, job: claim(store, item, lookup) };
}
async function send(store: Store, client: Client, route: Route, item: Job, limits: Limits, prior: Feed) {
  const prepared = store.db.transaction(() => prepare(store, route, item, limits));
  if (typeof prepared === 'string') return prepared;
  const { request, job } = prepared;
  try {
    const answer = await client.submit(request.key, request.body);
    return store.db.transaction(() => {
      const active = current(store, job);
      if (!active) return 'stale';
      admit(store, active, answer);
      return 'admitted';
    });
  } catch (err) {
    const error = err instanceof MailError ? err : new MailError();
    return store.db.transaction(() => {
      if (!current(store, job)) return 'stale';
      const retry = backoff(store, prior, error);
      const uncertain = item.uncertain || !rejected(error);
      store.db.run('UPDATE hc_outbox SET lease=0,uncertain=?,due=?,reason=? WHERE id=?', [
        Number(uncertain),
        retry,
        error.code,
        job.id,
      ]);
      if (job.lookup || (error.status >= 400 && error.status < 500 && error.status !== 429))
        return stop(store, { ...job, uncertain: Number(uncertain) }, error.code);
      return 'unconfirmed';
    });
  }
}
async function follow(store: Store, client: Client, item: Job, route: Route) {
  const cancel = !eligible(store, item) || store.now >= item.expires || route.mode === 'drain';
  const allowed = ['scheduled', 'queued', 'retry_wait'].includes(item.state);
  const job = store.db.get<Job>(
    `UPDATE hc_outbox SET epoch=epoch+1,lease=?,cancel=? WHERE id=? AND epoch=? RETURNING *`,
    [store.now + 15000, Number(cancel), item.id, item.epoch]
  )!;
  const id = job.message!;
  try {
    const result =
      cancel && allowed && item.reason !== 'too_late' ? await client.cancel(id) : await client.status(id);
    return store.db.transaction(() => {
      if (!current(store, job)) return 'stale';
      updateStatus(store, job, result);
      store.db.run('UPDATE hc_outbox SET lease=0,checked=?,due=? WHERE id=?', [
        store.now,
        store.now + 15000,
        job.id,
      ]);
      return result.state;
    });
  } catch (e) {
    if (e instanceof MailError && e.status === 409 && e.code === 'too_late') {
      store.db.run("UPDATE hc_outbox SET reason='too_late',lease=0,due=? WHERE id=? AND epoch=?", [
        store.now,
        job.id,
        job.epoch,
      ]);
      return 'too_late';
    }
    throw e;
  }
}
export function worker(store: Store, profile: Profile, create: () => Client) {
  const route = store.config.hodeConnect![profile]!;
  const { scope } = route;
  registerFeed(store, scope);
  let client: Client | undefined,
    limits: Limits | undefined,
    nextCheck = 0,
    busy = false;
  async function tick() {
    const { db, now } = store;
    const prior = feed(store, scope);
    if (store.onHold() || store.config.hodeConnect?.[profile] !== route || prior.retry > now) return 'idle';
    try {
      if (!client || !limits || nextCheck <= now) {
        client = create();
        limits = await client.discovery();
        check(limits.end > store.now + timeout);
        nextCheck = Math.min(now + 5 * minute, limits.end - timeout);
        db.run('UPDATE hc_feed SET identityEnd=? WHERE scope=?', [limits.end, scope]);
      }
      const snapshot = feed(store, scope);
      if (
        store.onHold() ||
        snapshot.version !== prior.version ||
        snapshot.generation !== prior.generation ||
        snapshot.retry > store.now
      )
        return 'idle';
      const poll =
        prior.phase === 'status' ||
        prior.phase === 'replay' ||
        prior.polled === null ||
        now - prior.polled >= 10000;
      const job = !poll && prior.phase === 'live' ? choose(store, scope) : undefined;
      if (!poll && !job) return 'idle';
      db.run('UPDATE hc_feed SET retry=? WHERE scope=?', [
        store.now + Math.ceil(minute / limits.perMinute),
        scope,
      ]);
      const result = job
        ? job.message
          ? await follow(store, client, job, route)
          : await send(store, client, route, job, limits, prior)
        : await readFeed(store, client, prior);
      if (result !== 'unconfirmed' && result !== 'review' && result !== 'stopped')
        db.run('UPDATE hc_feed SET failures=0,fault=NULL WHERE scope=? AND generation=?', [
          scope,
          prior.generation,
        ]);
      return result;
    } catch (err) {
      const error = err instanceof MailError ? err : new MailError();
      if (error.status === 410 && error.code === 'cursor_expired') recoverFeed(store, prior);
      else backoff(store, prior, error);
      client = undefined;
      return 'failed';
    }
  }
  return async () => {
    if (busy) return 'idle';
    busy = true;
    try {
      return await tick();
    } finally {
      busy = false;
    }
  };
}
