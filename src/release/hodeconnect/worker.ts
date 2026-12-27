import { AppError } from '../../lib/errors.ts';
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
    `UPDATE hc_outbox SET state=?,reason=?,updated=?,payload=NULL,authority=NULL,lease=0,epoch=epoch+1,
 intentKey=CASE WHEN ? THEN intentKey END,uncertain=CASE WHEN ? THEN uncertain ELSE 0 END WHERE id=? AND epoch=?`,
    [state, reason, store.now, Number(review), Number(review), job.id, job.epoch]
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
type Part = 'write' | 'events' | 'status' | 'cancel';
function failure(store: Store, prior: Feed, error: MailError, part: Part) {
  const [count, fields] = (
    {
      write: [prior.writeFailures, 'writeRetry=max(writeRetry,?),writeFailures=writeFailures+1,writeFault=?'],
      status: [
        prior.controlFailures,
        'controlRetry=max(controlRetry,?),controlFailures=controlFailures+1,controlFault=?',
      ],
      cancel: [
        prior.cancelFailures,
        'cancelRetry=max(cancelRetry,?),cancelFailures=cancelFailures+1,cancelFault=?',
      ],
      events: [prior.failures, 'retry=max(retry,?),failures=failures+1,fault=?'],
    } as const satisfies Record<Part, readonly [number, string]>
  )[part];
  const due = store.now + wait(count, error);
  store.db.run('UPDATE hc_feed SET ' + fields + ' WHERE scope=? AND generation=?', [
    due,
    error.detail ? 'trust_' + error.detail : error.code,
    prior.scope,
    prior.generation,
  ]);
  return due;
}
function choose(store: Store, scope: string, writing: boolean) {
  return store.db.get<Job>(
    `SELECT * FROM hc_outbox j INDEXED BY hc_active WHERE scope=? AND api=2
 AND state IN ('pending','scheduled','queued','retry_wait','dispatching','unknown') AND lease<=? AND due<=?
 AND (reason IS NULL OR reason NOT LIKE 'reconcile_%')
 AND ((state='pending' AND (? OR uncertain AND lookup<>2 OR cancel OR expires<=?)) OR state IN ${inFlight})
 AND (state<>'pending' OR cancel OR uncertain OR expires<=? OR NOT EXISTS(SELECT 1 FROM hc_outbox p INDEXED BY hc_predecessor WHERE p.series=j.series
 AND p.rowid<j.rowid AND (p.uncertain OR p.state IN ${inFlight} OR p.state='review')))
 ORDER BY (cancel AND state IN ('pending','scheduled','queued','retry_wait')) DESC,
   (state='pending') DESC,uncertain DESC,due,rowid LIMIT 1`,
    [scope, store.now, store.now, Number(writing), store.now + timeout, store.now + timeout]
  );
}
function deferControl(store: Store, job: Job) {
  // Do not pin other authorized controls behind a disabled role's oldest job.
  store.db.run('UPDATE hc_outbox SET due=? WHERE id=? AND epoch=?', [store.now + 15000, job.id, job.epoch]);
  return 'idle';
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
    return 'admitted';
  });
}
function awaitingLookup(error: MailError, prevent: boolean) {
  if (prevent) return error.status === 409 && error.code === 'too_late';
  return error.status === 404 && error.code === 'missing';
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
      const m = answer.results[0];
      check(m.reference === job.id && Date.parse(m.expiresAt) === job.expires, 409);
      store.db.run('UPDATE hc_outbox SET result=?,lease=0,due=? WHERE id=?', [
        JSON.stringify(answer),
        store.now,
        job.id,
      ]);
      return 'reconciling';
    }
    return accepted(store, job, answer);
  } catch (e) {
    return reconcileFailure(store, job, prevent, e);
  }
}
function reconcileFailure(store: Store, job: Job, prevent: boolean, e: unknown) {
  if (!current(store, job)) return 'stale';
  if (e instanceof AppError && e.status === 409) {
    quarantine(store, job, 'conflict');
    return 'review';
  }
  const error = errorOf(e);
  if (awaitingLookup(error, prevent)) {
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
function validationFailure(store: Store, item: Job, error: unknown) {
  if (
    !(error instanceof MailError) ||
    error.code === 'unconfirmed' ||
    ![400, 413, 415, 422].includes(error.status) ||
    error.code === 'sender_unavailable'
  )
    throw error;
  const row = current(store, item);
  if (!row) return 'stale';
  if (!row.uncertain) return stop(store, row, error.code);
  store.db.run('UPDATE hc_outbox SET cancel=1,reason=?,due=? WHERE id=?', [error.code, store.now, row.id]);
  return 'reconciling';
}
function reserveSubmission(store: Store, item: Job, limits: Limits, prior: Feed, route: Route) {
  return store.db.transaction(() => {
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
}
function submissionFailure(store: Store, item: Job, job: Job, e: unknown) {
  const error = errorOf(e);
  if (!current(store, job)) return 'stale';
  if (e instanceof AppError && e.status === 409) {
    quarantine(store, job, 'conflict');
    return 'review';
  }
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
  if (!active(store, prior)) return 'idle';
  const row = current(store, item);
  if (!row || !allowed(store, route, row)) return 'idle';
  if (validate) {
    try {
      await client.validate(request.body);
    } catch (error) {
      return validationFailure(store, item, error);
    }
  }
  const job = reserveSubmission(store, item, limits, prior, route);
  if (!job) return 'idle';
  try {
    return accepted(store, job, await client.submit(request.key, request.body));
  } catch (e) {
    return submissionFailure(store, item, job, e);
  }
}
async function follow(store: Store, client: Client, item: Job, route: Route, prevent: boolean) {
  const cancel = !allowed(store, route, item);

  const job = store.db.get<Job>(
    `UPDATE hc_outbox SET epoch=epoch+1,lease=?,cancel=?,cancelCheck=?
 WHERE id=? AND epoch=? RETURNING *`,
    [store.now + lease, Number(cancel), prevent ? 1 : item.cancelCheck, item.id, item.epoch]
  )!;
  try {
    const result = prevent ? await client.cancel(job.message!) : await client.status(job.message!);
    return store.db.transaction(() => {
      const row = current(store, job);
      if (!row) return 'stale';
      updateStatus(store, row, result);
      store.db.run(
        `UPDATE hc_outbox SET lease=0,checked=?,cancelCheck=CASE WHEN cancelCheck=2 THEN 2 ELSE 0 END,
     due=CASE WHEN cancel AND (NOT ? OR ?) THEN ? ELSE ? END WHERE id=?`,
        [
          store.now,
          Number(cancel),
          Number(
            cancel &&
              !prevent &&
              job.cancelCheck !== 2 &&
              ['queued', 'scheduled', 'retry_wait'].includes(result.state)
          ),
          store.now,
          store.now + (result.state === 'unknown' ? 5 * minute : 15000),
          job.id,
        ]
      );
      return result.state;
    });
  } catch (e) {
    if (!current(store, job)) return 'stale';
    if (e instanceof AppError && e.status === 409) {
      quarantine(store, job, 'conflict');
      return 'review';
    }
    if (e instanceof MailError && e.status === 404 && e.code === 'missing') {
      quarantine(store, job, 'missing');
      return 'review';
    }
    if (prevent && e instanceof MailError && e.status === 409 && e.code === 'too_late') {
      // A definitive late cancellation is status-only, even across restarts.
      store.db.run('UPDATE hc_outbox SET lease=0,cancelCheck=2,due=? WHERE id=?', [store.now + 15000, job.id]);
      return 'too_late';
    }
    store.db.run('UPDATE hc_outbox SET lease=0,due=? WHERE id=?', [store.now, job.id]);
    throw e;
  }
}

type Connection = { client: Client; limits: Limits; next: number; validated: boolean };
export function worker(
  store: Store,
  profile: Profile,
  create: () => Client,
  recoveryRead: () => boolean = () => false
) {
  const route = store.config.hodeConnect![profile]!;
  const { scope } = route;
  registerFeed(store, scope);
  let busy = false;
  let draining = false;
  const sessions: Partial<Record<Part, Connection>> = {};
  const disabled = new Set<string>();
  async function open(part: Part) {
    const old = sessions[part];
    if (old && old.next > store.now) return old;
    const client = create();
    const limits = await client.discovery(part);
    check(limits.end > store.now + timeout);
    const next = Math.min(store.now + 5 * minute, limits.end - timeout);
    const session = { client, limits, next, validated: false };
    sessions[part] = session;
    store.db.run('UPDATE hc_feed SET identityEnd=?,quotaMode=?,quotaRevision=?,retentionDays=? WHERE scope=?', [
      Math.min(...Object.values(sessions).map((s) => s.limits.end)),
      limits.quota.mode,
      limits.quota.revision,
      limits.retentionDays,
      scope,
    ]);
    return session;
  }
  function failed(prior: Feed, part: Part, err: unknown) {
    const error = errorOf(err);
    if (part === 'events' && error.status === 410 && error.code === 'cursor_expired') recoverFeed(store, prior);
    else failure(store, prior, error, part);
    if (suspended(error)) disabled.add(part);
    delete sessions[part];
  }
  async function controlConnection(prior: Feed, part: 'status' | 'cancel') {
    const due = part === 'status' ? prior.controlRetry : prior.cancelRetry;
    if (disabled.has(part) || due > store.now) return;
    try {
      const session = await open(part);
      if (part === 'cancel' && prior.cancelFault)
        store.db.run('UPDATE hc_feed SET cancelFault=NULL,cancelFailures=0 WHERE scope=? AND generation=?', [
          scope,
          prior.generation,
        ]);
      if (part === 'status' && prior.controlFault)
        store.db.run('UPDATE hc_feed SET controlFault=NULL,controlFailures=0 WHERE scope=? AND generation=?', [
          scope,
          prior.generation,
        ]);
      return session;
    } catch (error) {
      failed(prior, part, error);
      return null;
    }
  }
  function updateDrain() {
    if (!store.onHold() && store.config.hodeConnect?.[profile] === route) {
      if (route.mode === 'drain' && !draining)
        store.db.run(
          `UPDATE hc_outbox SET cancel=1,due=? WHERE api=2 AND scope=?
        AND (state='pending' OR state IN ${inFlight}) AND cancel=0`,
          [store.now, scope]
        );
      draining = route.mode === 'drain';
    }
  }
  type Cycle = { prior: Feed; part: Part; permitted: () => boolean };
  async function refresh(cycle: Cycle, scan: boolean) {
    const { prior, permitted } = cycle;
    cycle.part = scan ? 'status' : 'events';
    if (scan && (disabled.has(cycle.part) || prior.controlRetry > store.now)) return 'idle';
    const reader = await open(cycle.part);
    const fresh = feed(store, scope);
    if (!permitted() || fresh.version !== prior.version || fresh.generation !== prior.generation)
      return 'idle';
    const result = await readFeed(store, reader.client, prior, permitted);
    if (scan && result !== 'stale')
      store.db.run('UPDATE hc_feed SET controlFailures=0,controlFault=NULL WHERE scope=? AND generation=?', [
        scope,
        prior.generation,
      ]);
    if (!scan && result !== 'stale')
      store.db.run('UPDATE hc_feed SET failures=0,fault=NULL WHERE scope=? AND generation=?', [
        scope,
        prior.generation,
      ]);
    return result;
  }
  function nextJob(prior: Feed, writing: boolean) {
    // Replay and restore holds require manual review before any external effect.
    if (prior.phase !== 'held') return choose(store, scope, writing);
    return store.db.get<Job>(
      `SELECT * FROM hc_outbox WHERE api=2 AND scope=? AND cancel=1
        AND state IN ${inFlight} AND due<=? AND lease<=? AND reason='policy_drift' ORDER BY due,rowid LIMIT 1`,
      [scope, store.now, store.now]
    );
  }
  async function write(cycle: Cycle, job: Job | undefined, writing: boolean) {
    const { prior } = cycle;
    cycle.part = 'write';
    const writer = await open('write');
    if (!job || !writing) {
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
  }
  type Control = Connection | null | undefined;
  function followMessage(cycle: Cycle, job: Job, reader: Control, canceller: Control) {
    const prevent =
      !!canceller &&
      !allowed(store, route, job) &&
      !job.cancelCheck &&
      ['scheduled', 'queued', 'retry_wait'].includes(job.state);
    cycle.part = prevent ? 'cancel' : 'status';
    const control = prevent ? canceller : reader;
    if (!control) return deferControl(store, job);
    return follow(store, control.client, job, route, prevent);
  }
  function handleJob(cycle: Cycle, job: Job, reader: Control, canceller: Control) {
    if (job.message) return followMessage(cycle, job, reader, canceller);
    const cancel =
      !allowed(store, route, job) || job.attempts >= budget || frozen(store, job).address !== route.address;
    if (job.uncertain && (cancel || job.lookup !== 2)) {
      const prevent = cancel && !job.cancelCheck && !job.result;
      const control = prevent ? canceller : reader;
      if (!control) return deferControl(store, job);
      cycle.part = prevent ? 'cancel' : 'status';
      return reconcile(store, control.client, job, control.limits, cancel);
    }
    if (cancel) return stop(store, job, 'ineligible');
    // A pending, eligible job proceeds to the write budget check.
  }
  async function dispatch(cycle: Cycle, canPoll: boolean) {
    const { prior, permitted } = cycle;
    const canceller = await controlConnection(prior, 'cancel');
    if (!permitted()) return 'idle';
    const reader = await controlConnection(prior, 'status');
    if (!permitted()) return 'idle';
    const latest = feed(store, scope);
    if (prior.version !== latest.version || prior.generation !== latest.generation) return 'idle';
    const writeReady = !disabled.has('write') && latest.writeRetry <= store.now;
    const writing =
      canPoll &&
      !!reader &&
      reader.limits.end > store.now + timeout &&
      !!canceller &&
      canceller.limits.end > store.now + timeout &&
      route.mode === 'send' &&
      writeReady &&
      active(store, prior);
    const job = nextJob(prior, writing);
    const result = job && handleJob(cycle, job, reader, canceller);
    if (result !== undefined) return result;
    if (reader === null || canceller === null) return 'failed';
    if (!writing && !(route.mode === 'drain' && writeReady)) return 'idle';
    return write(cycle, job, writing);
  }
  async function tick() {
    updateDrain();
    const prior = feed(store, scope);
    const held = store.onHold();
    const permitted = () =>
      store.config.hodeConnect?.[profile] === route &&
      (held ? store.onHold() && recoveryRead() && !store.continuity?.paused : !store.onHold());
    if (
      !permitted() ||
      (held && (prior.phase === 'live' || (prior.phase === 'held' && prior.polled !== null && !prior.backlog)))
    )
      return 'idle';
    const cycle: Cycle = { part: 'events', prior, permitted };
    try {
      const scan = prior.phase === 'status';
      const poll =
        prior.phase === 'replay' || prior.backlog || prior.polled === null || store.now - prior.polled >= 10000;
      // An unavailable feed blocks admission, not independent revocation and status reads.
      const canPoll = !disabled.has('events') && prior.retry <= store.now;
      if (scan || (poll && canPoll)) return await refresh(cycle, scan);
      if (held || prior.phase === 'replay') return 'idle';
      return await dispatch(cycle, canPoll);
    } catch (err) {
      failed(prior, cycle.part, err);
      return cycle.part === 'write' ? 'unconfirmed' : 'failed';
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
