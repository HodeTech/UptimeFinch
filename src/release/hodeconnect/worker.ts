import { check, day, minute, type Store } from '../core.ts';
import { type Profile, type Route } from './catalog.ts';
import { MailError, type Client, type Limits, type Receipt } from './client.ts';
import { feed, admit, readFeed, recoverFeed, inFlight, updateStatus, quarantine, type Feed } from './feed.ts';
import { eligible, registerFeed, type Job } from './intent.ts';

const timeout = 5000;
const lease = 15000;
const budget = 6;
function stop(store: Store, job: Job, reason: string, review = false) {
  const state = review ? 'review' : 'stopped';
  store.db.run(
    `UPDATE hc_outbox SET state=?,reason=?,payload=NULL,authority=NULL,lease=0,epoch=epoch+1,
 intentKey=CASE WHEN ? THEN intentKey END,uncertain=CASE WHEN ? THEN uncertain ELSE 0 END WHERE id=? AND epoch=?`,
    [state, reason, Number(review), Number(review), job.id, job.epoch]
  );
  return state;
}
function wait(count: number, error: MailError) {
  const delay = error.status === 429 && !error.retry ? minute : Math.min(30000, 1000 * 2 ** Math.min(count, 5));
  return Math.max(delay, error.retry) + Math.floor(Math.random() * 500);
}
function errorOf(err: unknown) {
  return err instanceof MailError ? err : new MailError();
}
function suspended(error: MailError) {
  return error.status === 401 || error.status === 403 || error.code === 'trust';
}
function failure(store: Store, prior: Feed, error: MailError, write: boolean) {
  const due = store.now + wait(write ? prior.writeFailures : prior.failures, error);
  const fields = write
    ? 'writeRetry=max(writeRetry,?),writeFailures=writeFailures+1,writeFault=?'
    : 'retry=?,failures=failures+1,fault=?';
  store.db.run('UPDATE hc_feed SET ' + fields + ' WHERE scope=? AND generation=?', [
    due,
    error.code,
    prior.scope,
    prior.generation,
  ]);
  return due;
}
function choose(store: Store, scope: string, writing: boolean) {
  return store.db.get<Job>(
    `SELECT * FROM hc_outbox j WHERE scope=? AND api=2 AND lease<=? AND due<=?
 AND (reason IS NULL OR reason NOT LIKE 'reconcile_%')
 AND ((state='pending' AND (? OR uncertain AND lookup<>2 OR cancel OR expires<=?)) OR state IN ${inFlight})
 AND (state<>'pending' OR cancel OR uncertain OR expires<=? OR NOT EXISTS(SELECT 1 FROM hc_outbox p WHERE p.series=j.series
 AND p.rowid<j.rowid AND (p.uncertain OR p.state IN ${inFlight} OR p.state='review')))
 ORDER BY cancel DESC,uncertain DESC,due,rowid LIMIT 1`,
    [scope, store.now, store.now, Number(writing), store.now + timeout, store.now + timeout]
  );
}
function current(store: Store, job: Job) {
  return store.db.get<Job>('SELECT * FROM hc_outbox WHERE id=? AND epoch=?', [job.id, job.epoch]);
}
function frozen(store: Store, job: Job) {
  const data = JSON.parse(store.open('hc-body/' + job.id, job.payload)) as { key: string; body: string };
  const body = JSON.parse(data.body);
  check(
    store.hash('hc-key', data.key) === job.keyHash &&
      body.reference === job.id &&
      Date.parse(body.expiresAt) === job.expires &&
      body.sender.profile === job.purpose &&
      body.content.locale === job.locale &&
      body.to.length === 1 &&
      store.hash('hc-recipient', body.to[0].address) === job.recipient
  );
  return { ...data, address: body.sender.address };
}
function allowed(store: Store, route: Route, job: Job) {
  return (
    !job.cancel &&
    route.mode === 'send' &&
    job.expires > store.now + timeout &&
    job.policyRevision === route.policyRevision &&
    eligible(store, job)
  );
}
function active(store: Store, snapshot: Feed) {
  const latest = feed(store, snapshot.scope);
  return (
    !store.onHold() &&
    latest.phase === 'live' &&
    latest.generation === snapshot.generation &&
    latest.version === snapshot.version &&
    latest.retry <= store.now &&
    !latest.backlog &&
    latest.polled !== null &&
    latest.polled + 10000 > store.now
  );
}
function claim(store: Store, job: Job, posting: boolean, cancel: boolean) {
  return store.db.get<Job>(
    `UPDATE hc_outbox SET lease=?,epoch=epoch+1,cancel=max(cancel,?),
 attempts=attempts+?,firstTry=CASE WHEN ? THEN coalesce(firstTry,?) ELSE firstTry END,
 uncertain=1,lookup=1,checks=checks+? WHERE id=? AND epoch=? AND lease<=? RETURNING *`,
    [
      store.now + lease,
      Number(cancel),
      Number(posting),
      Number(posting),
      store.now,
      Number(!posting),
      job.id,
      job.epoch,
      store.now,
    ]
  )!;
}
function accepted(store: Store, job: Job, r: Receipt) {
  return store.db.transaction(() => {
    const row = current(store, job);
    if (!row) return 'stale';
    admit(store, row, r);
    if (job.result) {
      const prior = JSON.parse(job.result);
      check(prior.id === r.id && prior.results[0].id === r.recipients[0].messageId, 409);
      updateStatus(store, { ...row, message: r.recipients[0].messageId }, prior.results[0]);
    }
    return 'admitted';
  });
}
async function reconcile(store: Store, client: Client, item: Job, limits: Limits, cancel: boolean) {
  if (item.checks >= 12 || (item.firstTry !== null && store.now >= item.firstTry + limits.retentionDays * day))
    return stop(store, item, 'unresolved', true);
  const { key, body } = frozen(store, item);
  const job = claim(store, item, false, cancel);
  // Always query a lost cancellation before repeating it. A key barrier prevents a late first acceptance.
  const prevent = cancel && !item.cancelCheck && !item.result;
  if (prevent) store.db.run('UPDATE hc_outbox SET cancelCheck=1 WHERE id=?', [job.id]);
  try {
    const answer = prevent ? await client.cancelSubmission(key) : await client.lookup(key, body);
    if (!current(store, job)) return 'stale';
    if ('cancelled' in answer) return stop(store, job, 'barrier');
    if ('results' in answer) {
      store.db.run('UPDATE hc_outbox SET result=?,lease=0,due=? WHERE id=?', [
        JSON.stringify(answer),
        store.now,
        job.id,
      ]);
      return 'reconciling';
    }
    return accepted(store, job, answer);
  } catch (e) {
    if (!current(store, job)) return 'stale';
    const error = errorOf(e);
    if (
      (!prevent && error.status === 404 && error.code === 'missing') ||
      (prevent && error.status === 409 && error.code === 'too_late')
    ) {
      store.db.run(`UPDATE hc_outbox SET lookup=2,lease=0,cancelCheck=?,due=? WHERE id=?`, [
        Number(prevent),
        store.now + wait(job.checks - 1, error),
        job.id,
      ]);
      return 'reconciling';
    }
    store.db.run('UPDATE hc_outbox SET lease=0,due=? WHERE id=?', [store.now + wait(job.checks, error), job.id]);
    throw error;
  }
}
async function submit(
  store: Store,
  client: Client,
  item: Job,
  limits: Limits,
  prior: Feed,
  route: Route,
  validate: boolean
) {
  const request = frozen(store, item);
  if (!active(store, prior) || !current(store, item) || !allowed(store, route, current(store, item)!))
    return 'idle';
  if (validate) await client.validate(request.body);
  const job = store.db.transaction(() => {
    const row = current(store, item);
    if (
      !row ||
      row.lease > store.now ||
      !active(store, prior) ||
      feed(store, prior.scope).writeRetry > store.now ||
      !allowed(store, route, row) ||
      limits.end <= store.now + timeout ||
      store.config.hodeConnect?.[item.purpose] !== route
    )
      return;
    if (
      store.db.get(
        'SELECT 1 FROM hc_outbox WHERE scope=? AND recipient=? AND firstTry>? AND id<>? LIMIT 1 OFFSET ?',
        [item.scope, item.recipient, store.now - 60 * minute, item.id, limits.perHour - 1]
      )
    ) {
      store.db.run('UPDATE hc_outbox SET due=min(expires,?) WHERE id=?', [store.now + minute, item.id]);
      return;
    }
    store.db.run('UPDATE hc_feed SET writeRetry=? WHERE scope=?', [
      store.now + Math.ceil(minute / limits.perMinute),
      item.scope,
    ]);
    return claim(store, row, true, false);
  });
  if (!job) return 'idle';
  try {
    return accepted(store, job, await client.submit(request.key, request.body));
  } catch (e) {
    const error = errorOf(e);
    if (!current(store, job)) return 'stale';
    const rejected = error.code !== 'unconfirmed' && error.status >= 400 && error.status < 500;
    const retryable = error.status === 429 || suspended(error) || error.code === 'sender_unavailable';
    const ambiguous = !!item.uncertain || !rejected;
    if (error.code === 'cancelled') return stop(store, job, 'barrier');
    if (rejected && !retryable && !ambiguous) return stop(store, job, error.code, error.status === 409);
    const due = store.now + wait(item.attempts, error);
    store.db.run(
      `UPDATE hc_outbox SET lease=0,uncertain=?,lookup=?,cancel=max(cancel,?),reason=?,
    due=CASE WHEN cancel THEN ? ELSE min(expires,?) END WHERE id=?`,
      [Number(ambiguous), Number(ambiguous), Number(rejected && !retryable), error.code, store.now, due, job.id]
    );
    throw error;
  }
}
async function follow(store: Store, client: Client, item: Job, route: Route) {
  const cancel = !allowed(store, route, item);
  const prevent = cancel && !item.cancelCheck && ['scheduled', 'queued', 'retry_wait'].includes(item.state);
  const job = store.db.get<Job>(
    `UPDATE hc_outbox SET epoch=epoch+1,lease=?,cancel=?,cancelCheck=?
 WHERE id=? AND epoch=? RETURNING *`,
    [store.now + lease, Number(cancel), Number(prevent || !!item.cancelCheck), item.id, item.epoch]
  )!;
  try {
    const result = prevent ? await client.cancel(job.message!) : await client.status(job.message!);
    return store.db.transaction(() => {
      const row = current(store, job);
      if (!row) return 'stale';
      updateStatus(store, row, result);
      store.db.run(
        `UPDATE hc_outbox SET lease=0,checked=?,cancelCheck=0,
     due=CASE WHEN cancel AND (NOT ? OR ?) THEN ? ELSE ? END WHERE id=?`,
        [
          store.now,
          Number(cancel),
          Number(cancel && !prevent && ['queued', 'scheduled', 'retry_wait'].includes(result.state)),
          store.now,
          store.now + 15000,
          job.id,
        ]
      );
      return result.state;
    });
  } catch (e) {
    if (!current(store, job)) return 'stale';
    if (e instanceof MailError && e.status === 404 && e.code === 'missing') {
      quarantine(store, job, 'missing');
      return 'review';
    }
    store.db.run('UPDATE hc_outbox SET lease=0,due=? WHERE id=?', [store.now, job.id]);
    if (e instanceof MailError && e.status === 409 && e.code === 'too_late') return 'too_late';
    throw e;
  }
}

type Connection = { client: Client; limits: Limits; next: number; validated: boolean };
export function worker(store: Store, profile: Profile, create: () => Client) {
  const route = store.config.hodeConnect![profile]!;
  const { scope } = route;
  registerFeed(store, scope);
  let busy = false;
  const sessions: Partial<Record<'write' | 'read', Connection>> = {};
  const disabled = new Set<string>();
  async function open(part: 'write' | 'read') {
    const old = sessions[part];
    if (old && old.next > store.now) return old;
    const client = create();
    const limits = await client.discovery(part);
    check(limits.end > store.now + timeout);
    const next = Math.min(store.now + 5 * minute, limits.end - timeout);
    const session = { client, limits, next, validated: false };
    sessions[part] = session;
    store.db.run('UPDATE hc_feed SET identityEnd=?,quotaMode=?,quotaRevision=? WHERE scope=?', [
      Math.min(...Object.values(sessions).map((s) => s.limits.end)),
      limits.quota.mode,
      limits.quota.revision,
      scope,
    ]);
    return session;
  }
  async function tick() {
    const prior = feed(store, scope);
    if (
      store.onHold() ||
      store.config.hodeConnect?.[profile] !== route ||
      disabled.has('read') ||
      prior.retry > store.now
    )
      return 'idle';
    let part: 'read' | 'write' = 'read';
    try {
      const reader = await open('read');
      const snapshot = feed(store, scope);
      if (
        store.onHold() ||
        snapshot.generation !== prior.generation ||
        snapshot.version !== prior.version ||
        snapshot.retry > store.now
      )
        return 'idle';
      if (
        prior.phase === 'status' ||
        prior.phase === 'replay' ||
        prior.backlog ||
        prior.polled === null ||
        store.now - prior.polled >= 10000
      ) {
        const result = await readFeed(store, reader.client, prior);
        if (result !== 'stale')
          store.db.run('UPDATE hc_feed SET failures=0,fault=NULL WHERE scope=? AND generation=?', [
            scope,
            prior.generation,
          ]);
        return result;
      }
      if (!active(store, prior)) return 'idle';
      const writing = route.mode === 'send' && !disabled.has('write') && snapshot.writeRetry <= store.now;
      const job = choose(store, scope, writing);
      if (job?.message) return await follow(store, reader.client, job, route);
      if (job) {
        const cancel =
          !allowed(store, route, job) || job.attempts >= budget || frozen(store, job).address !== route.address;
        if (job.uncertain && (cancel || job.lookup !== 2))
          return await reconcile(store, reader.client, job, reader.limits, cancel);
        if (cancel) return stop(store, job, 'ineligible');
      }
      if (!writing) return 'idle';
      part = 'write';
      const writer = await open('write');
      if (!job) {
        if (prior.writeFault)
          store.db.run('UPDATE hc_feed SET writeFailures=0,writeFault=NULL WHERE scope=?', [scope]);
        return 'idle';
      }
      const result = await submit(store, writer.client, job, writer.limits, prior, route, !writer.validated);
      if (result === 'admitted') {
        writer.validated = true;
        store.db.run('UPDATE hc_feed SET writeFailures=0,writeFault=NULL WHERE scope=?', [scope]);
      }
      return result;
    } catch (err) {
      const error = errorOf(err);
      if (error.status === 410 && error.code === 'cursor_expired') recoverFeed(store, prior);
      else failure(store, prior, error, part === 'write');
      if (suspended(error)) disabled.add(part);
      delete sessions[part];
      return part === 'write' ? 'unconfirmed' : 'failed';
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
