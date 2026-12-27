import { AppError } from '../../lib/errors.ts';
import { check, day, minute, type Store } from '../core.ts';
import { type Profile, type Route } from './catalog.ts';
import { MailError, sessionFailure, type Client, type Limits, type Receipt } from './client.ts';
import { feed, admit, readFeed, recoverFeed, inFlight, updateStatus, quarantine, type Feed } from './feed.ts';
import { readProof, seekProof } from './proof.ts';
import { eligible, registerProfile, type Job } from './intent.ts';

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
type Part = 'write' | 'events' | 'status' | 'cancel' | 'lookup';
interface Budget {
  writeRetry: number;
  writeFault: string | null;
  writeFailures: number;
  lookupRetry: number;
  lookupFailures: number;
  lookupFault: string | null;
}
function pacing(store: Store, scope: string, profile: Profile) {
  return store.db.get<Budget>('SELECT * FROM hc_profile WHERE scope=? AND purpose=?', [scope, profile])!;
}
function failure(store: Store, prior: Feed, error: MailError, part: Part, profile: Profile) {
  const budget = pacing(store, prior.scope, profile);
  const [count, fields] = (
    {
      lookup: [budget.lookupFailures, 'lookupRetry=max(lookupRetry,?),lookupFailures=lookupFailures+1,lookupFault=?'],
      write: [budget.writeFailures, 'writeRetry=max(writeRetry,?),writeFailures=writeFailures+1,writeFault=?'],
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
  if (part === 'write' || part === 'lookup') {
    store.db.run('UPDATE hc_profile SET ' + fields + ' WHERE scope=? AND purpose=? AND EXISTS (SELECT 1 FROM hc_feed WHERE scope=? AND generation=?)',
      [due, error.detail ? 'trust_' + error.detail : error.code, prior.scope, profile, prior.scope, prior.generation]);
    return due;
  }
  store.db.run('UPDATE hc_feed SET ' + fields + ' WHERE scope=? AND generation=?', [
    due,
    error.detail ? 'trust_' + error.detail : error.code,
    prior.scope,
    prior.generation,
  ]);
  return due;
}
function choose(store: Store, scope: string, profile: Profile, writing: boolean, writesOnly: boolean) {
  return store.db.get<Job>(
    `SELECT * FROM hc_outbox j INDEXED BY hc_profile_jobs WHERE scope=? AND purpose=? AND api=2
 AND state IN ('pending','scheduled','queued','retry_wait','dispatching','unknown') AND lease<=? AND due<=?
 AND (reason IS NULL OR reason NOT LIKE 'reconcile_%')
 AND (NOT ? OR (state='pending' AND (NOT uncertain OR (lookup=2 AND NOT cancel))))
 AND ((state='pending' AND (? OR uncertain AND lookup<>2 OR cancel OR expires<=?)) OR state IN ${inFlight})
 AND (state<>'pending' OR cancel OR (uncertain AND lookup<>2) OR expires<=? OR NOT EXISTS(SELECT 1 FROM hc_outbox p INDEXED BY hc_predecessor WHERE p.series=j.series
 AND p.rowid<j.rowid AND (p.uncertain OR p.state IN ${inFlight} OR p.state='review')))
 ORDER BY (cancel AND state IN ('pending','scheduled','queued','retry_wait')) DESC,
   (state='pending') DESC,uncertain DESC,due,rowid LIMIT 1`,
    [scope, profile, store.now, store.now, Number(writesOnly), Number(writing), store.now + timeout, store.now + timeout]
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
  const classification = body.classification as { key: string; version: string } | undefined;
  check(job.classified === Number(classification !== undefined));
  if (classification) check(classification.key + '/' + classification.version === job.edition);
  return { ...data, address: body.sender.address, classification };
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
    !latest.fault && latest.retry <= store.now &&
    !latest.cancelFault && !latest.controlFault &&
    latest.cancelRetry <= store.now && latest.controlRetry <= store.now &&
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
function staleResponse(error: unknown) {
  if (sessionFailure(error)) throw error;
  return 'stale';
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
  if (!current(store, job)) return staleResponse(e);
  if (e instanceof AppError && e.status === 409) {
    quarantine(store, job, 'conflict');
    return 'review';
  }
  const error = errorOf(e);
  if (awaitingLookup(error, prevent)) {
    if (job.checks >= 12) return stop(store, job, 'unresolved', true);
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
      row.lease > store.now || row.checks >= 12 ||
      store.db.get(`SELECT 1 FROM hc_outbox p INDEXED BY hc_predecessor
        WHERE p.series=? AND p.rowid<(SELECT rowid FROM hc_outbox WHERE id=?)
        AND (p.uncertain OR p.state IN ${inFlight} OR p.state='review') LIMIT 1`, [item.series, item.id]) ||
      !active(store, prior) ||
      pacing(store, prior.scope, row.purpose).writeRetry > store.now ||
      !allowed(store, route, row) ||
      limits.end <= store.now + timeout ||
      store.config.hodeConnect?.[item.purpose] !== route
    )
      return;
    if (
      store.db.get(
        'SELECT 1 FROM hc_outbox WHERE scope=? AND purpose=? AND recipient=? AND firstTry>? AND id<>? LIMIT 1 OFFSET ?',
        [item.scope, item.purpose, item.recipient, store.now - 60 * minute, item.id, limits.perHour - 1]
      )
    ) {
      store.db.run('UPDATE hc_outbox SET due=min(expires,?) WHERE id=?', [store.now + minute, item.id]);
      return;
    }
    store.db.run('UPDATE hc_profile SET writeRetry=? WHERE scope=? AND purpose=?', [
      store.now + Math.ceil(minute / limits.perMinute),
      item.scope,
      item.purpose,
    ]);
    return claim(store, row, true, false);
  });
}
function submissionFailure(store: Store, item: Job, job: Job, e: unknown) {
  const error = errorOf(e);
  if (!current(store, job)) return staleResponse(e);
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
  authorized: () => boolean
) {
  const request = frozen(store, item);
  if (!active(store, prior)) return 'idle';
  const row = current(store, item);
  if (!row || !allowed(store, route, row)) return 'idle';
  const tag = request.classification;
  if (tag && !limits.classifications?.some((c) => c.key === tag.key && c.version === tag.version)) {
    store.db.run("UPDATE hc_outbox SET reason='classification',due=min(expires,?) WHERE id=? AND epoch=?",
      [store.now + minute, item.id, item.epoch]);
    return 'held';
  }
  try {
    await client.validate(request.body);
  } catch (error) {
    return validationFailure(store, item, error);
  }
  if (!authorized()) return 'idle';
  const job = reserveSubmission(store, item, limits, prior, route);
  if (!job) return 'idle';
  try {
    return accepted(store, job, await client.submit(request.key, request.body));
  } catch (e) {
    return submissionFailure(store, item, job, e);
  }
}
function urgentRetry(job: Job, state: string, cancelReady: boolean) {
  return cancelReady && job.cancelCheck !== 2 && ['queued', 'scheduled', 'retry_wait'].includes(state);
}
async function follow(store: Store, client: Client, item: Job, route: Route, prevent: boolean, cancelReady: boolean) {
  // Authority is deliberately erased at handoff. These states are read-only.
  const cancel = handedOff(item) ? !!item.cancel : !allowed(store, route, item);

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
          Number(cancel && !prevent && urgentRetry(job, result.state, cancelReady)),
          store.now,
          store.now + (['unknown', 'submitted', 'delayed'].includes(result.state) ? 5 * minute : 15000),
          job.id,
        ]
      );
      return result.state;
    });
  } catch (e) {
    return followFailure(store, job, prevent, e);
  }
}
function followFailure(store: Store, job: Job, prevent: boolean, e: unknown) {
  if (!current(store, job)) return staleResponse(e);
  if (e instanceof AppError && e.status === 409) {
    quarantine(store, job, 'conflict');
    return 'review';
  }
  if (e instanceof MailError && e.status === 404 && e.code === 'missing') {
    quarantine(store, job, 'missing');
    return 'review';
  }
  if (prevent && e instanceof MailError && e.status === 409 && e.code === 'too_late') {
    // A dispatch race is not proof of a recorded cancellation. Confirm via /delivery.
    seekProof(store, job, job.state, true);
    store.db.run('UPDATE hc_outbox SET lease=0,cancelCheck=2,due=? WHERE id=?', [store.now + 15000, job.id]);
    return 'too_late';
  }
  if (prevent) seekProof(store, job, job.state, true);
  store.db.run('UPDATE hc_outbox SET lease=0,due=? WHERE id=?', [store.now, job.id]);
  throw e;
}

function handedOff(job: Job) {
  return job.state === 'submitted' || job.state === 'delayed';
}
function cancellable(job: Job) {
  return ['scheduled', 'queued', 'retry_wait', 'dispatching'].includes(job.state);
}
function withdraw(store: Store, route: Route, job: Job) {
  return !allowed(store, route, job) || (!job.message && (job.attempts >= budget || frozen(store, job).address !== route.address));
}

type Lane = 'all' | 'events' | 'work' | 'status' | 'lookup' | 'cancel' | 'proof';
type Connection = { client: Client; limits: Limits; next: number };
// Shared control credentials and event readiness belong to this writer process,
// never to a persisted poll or to another store with the same scope string.
interface ScopeSession { owner?: Profile; pollUntil: number; denied: Set<Part> }
const scopes = new WeakMap<Store, Map<string, ScopeSession>>();
function scopeSession(store: Store, scope: string, owner: Profile, ownsEvents: boolean) {
  const groups = scopes.get(store) ?? new Map<string, ScopeSession>();
  scopes.set(store, groups);
  const existing = groups.get(scope);
  if (existing && (!ownsEvents || !existing.owner)) {
    if (ownsEvents) existing.owner = owner;
    return existing;
  }
  const session: ScopeSession = { owner: ownsEvents ? owner : undefined, pollUntil: 0, denied: new Set() };
  groups.set(scope, session);
  return session;
}
export function worker(
  store: Store,
  profile: Profile,
  create: (part: Part) => Client,
  recoveryRead: () => boolean = () => false
) {
  const route = store.config.hodeConnect![profile]!;
  const { scope } = route;
  const ownsEvents = (route.eventOwner ?? profile) === profile;
  registerProfile(store, scope, profile);
  const opening = new Map<Part, Promise<Connection>>();
  let draining = false;
  const sessions: Partial<Record<Part, Connection>> = {};
  const shared = scopeSession(store, scope, route.eventOwner ?? profile, ownsEvents);
  const readerReady = () => scopes.get(store)?.get(scope) === shared && shared.pollUntil > store.now;
  let writeDisabled = false;
  const disabled = (part: Part) => part === 'write' ? writeDisabled : shared.denied.has(part);
  async function open(part: Part) {
    let pending = opening.get(part);
    if (!pending) {
      pending = discoverPart(part).finally(() => opening.delete(part));
      opening.set(part, pending);
    }
    return pending;
  }
  async function discoverPart(part: Part) {
    const old = sessions[part];
    if (old && old.next > store.now) return old;
    const client = create(part);
    const limits = await client.discovery(part === 'lookup' ? 'status' : part);
    check(limits.end > store.now + timeout);
    const next = Math.min(store.now + 5 * minute, limits.end - timeout);
    const session = { client, limits, next };
    sessions[part] = session;
    store.db.run('UPDATE hc_profile SET identityEnd=? WHERE scope=? AND purpose=?', [
      Math.min(...Object.values(sessions).map((s) => s.limits.end)),
      scope, profile,
    ]);
    store.db.run(`UPDATE hc_feed SET quotaMode=?,quotaRevision=?,retentionDays=?
      WHERE scope=? AND coalesce(quotaRevision,0)<=?`, [
      limits.quota.mode, limits.quota.revision, limits.retentionDays, scope, limits.quota.revision,
    ]);
    return session;
  }
  function failed(prior: Feed, part: Part, err: unknown) {
    if (feed(store, scope).generation !== prior.generation) return;
    const error = errorOf(err);
    if (part === 'events') shared.pollUntil = 0;
    if (part === 'events' && error.status === 410 && error.code === 'cursor_expired') recoverFeed(store, prior);
    else failure(store, prior, error, part, profile);
    if (suspended(error)) {
      if (part === 'write') writeDisabled = true;
      else shared.denied.add(part);
      // Lookup and message status exercise the same owner's read grant.
      if (part === 'lookup' || part === 'status') {
        shared.denied.add('lookup');
        shared.denied.add('status');
        if (part === 'lookup') failure(store, prior, error, 'status', profile);
      }
    }
    delete sessions[part];
  }
  async function controlConnection(prior: Feed, part: 'status' | 'cancel') {
    const due = part === 'status' ? prior.controlRetry : prior.cancelRetry;
    if (disabled(part) || due > store.now) return;
    try {
      // A sibling may have lost a shared grant since this session was cached.
      if (part === 'cancel' ? prior.cancelFault : prior.controlFault) delete sessions[part];
      const session = await open(part);
      if (part === 'cancel' && prior.cancelFault)
        store.db.run('UPDATE hc_feed SET cancelFault=NULL WHERE scope=? AND generation=? AND cancelRetry<=?', [
          scope,
          prior.generation, store.now,
        ]);
      if (part === 'status' && prior.controlFault)
        store.db.run('UPDATE hc_feed SET controlFault=NULL WHERE scope=? AND generation=? AND controlRetry<=?', [
          scope,
          prior.generation, store.now,
        ]);
      return session;
    } catch (error) {
      failed(prior, part, error);
      return null;
    }
  }
  function successfulControl(cycle: Cycle, result: string) {
    if (result === 'idle' || result === 'failed' || result === 'stale') return result;
    const { part, prior } = cycle;
    if (part === 'cancel' && prior.cancelFailures)
      store.db.run('UPDATE hc_feed SET cancelFailures=0 WHERE scope=? AND generation=? AND cancelFault IS NULL', [scope, prior.generation]);
    if (part === 'status' && prior.controlFailures)
      store.db.run('UPDATE hc_feed SET controlFailures=0 WHERE scope=? AND generation=? AND controlFault IS NULL', [scope, prior.generation]);
    return result;
  }
  function updateDrain() {
    if (!store.onHold() && store.config.hodeConnect?.[profile] === route) {
      if (route.mode === 'drain' && !draining)
        store.db.run(
          `UPDATE hc_outbox SET cancel=1,due=? WHERE api=2 AND scope=? AND purpose=?
        AND (state='pending' OR state IN ${inFlight}) AND cancel=0`,
          [store.now, scope, profile]
        );
      draining = route.mode === 'drain';
    }
  }
  type Cycle = { prior: Feed; part: Part; permitted: () => boolean };
  async function refresh(cycle: Cycle, scan: boolean) {
    const { prior, permitted } = cycle;
    cycle.part = scan ? 'status' : 'events';
    if (scan && (disabled(cycle.part) || prior.controlRetry > store.now)) return 'idle';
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
    if (!scan && result !== 'stale') {
      shared.pollUntil = reader.next;
      store.db.run('UPDATE hc_feed SET failures=0,fault=NULL WHERE scope=? AND generation=?', [
        scope,
        prior.generation,
      ]);
    }
    return result;
  }
  function nextJob(prior: Feed, writing: boolean, writesOnly: boolean) {
    // Replay and restore holds require manual review before any external effect.
    if (prior.phase !== 'held') return choose(store, scope, profile, writing, writesOnly);
    if (writesOnly) return;
    return store.db.get<Job>(
      `SELECT * FROM hc_outbox WHERE api=2 AND scope=? AND purpose=? AND cancel=1
        AND state IN ${inFlight} AND due<=? AND lease<=? AND reason='policy_drift' ORDER BY due,rowid LIMIT 1`,
      [scope, profile, store.now, store.now]
    );
  }
  function authorized() {
    return readerReady() && (['status', 'cancel', 'write'] as const).every((part) => {
      const session = sessions[part];
      return !disabled(part) && session && session.next > store.now && session.limits.end > store.now + timeout;
    });
  }
  async function write(cycle: Cycle, job: Job | undefined, writing: boolean) {
    const { prior } = cycle;
    cycle.part = 'write';
    const writer = await open('write');
    const result = job && writing
      ? await submit(store, writer.client, job, writer.limits, prior, route, authorized)
      : 'idle';
    if (result === 'held') writer.next = Math.min(writer.next, store.now + minute);
    if (result === 'admitted' || pacing(store, scope, profile).writeFault)
      store.db.run('UPDATE hc_profile SET writeFailures=0,writeFault=NULL WHERE scope=? AND purpose=?', [scope, profile]);
    return result;
  }
  type Control = Connection | null | undefined;
  function followMessage(cycle: Cycle, job: Job, reader: Control, canceller: Control) {
    const prevent =
      !!canceller &&
      !allowed(store, route, job) &&
      !job.cancelCheck &&
      cancellable(job);
    cycle.part = prevent ? 'cancel' : 'status';
    const control = prevent ? canceller : reader;
    if (!control) return deferControl(store, job);
    return follow(store, control.client, job, route, prevent, !!canceller);
  }
  async function lookup(cycle: Cycle, job: Job) {
    if (disabled('lookup') || pacing(store, scope, profile).lookupRetry > store.now) return 'idle';
    cycle.part = 'lookup';
    const { client, limits } = await open('lookup');
    const row = current(store, job);
    if (!cycle.permitted() || !row || row.lease > store.now || feed(store, scope).phase !== 'live') return 'idle';
    const cancel = withdraw(store, route, row);
    if (cancel && !row.cancelCheck && !row.result && !row.cancel) {
      store.db.run('UPDATE hc_outbox SET cancel=1,due=? WHERE id=? AND epoch=?', [store.now, row.id, row.epoch]);
      return 'withdrawn';
    }
    // A read grant can still recover a receipt while the cancellation grant
    // is unavailable. Never authorize a key barrier through the read client.
    const result = await reconcile(store, client, row, limits, false);
    store.db.run('UPDATE hc_profile SET lookupFailures=0,lookupFault=NULL WHERE scope=? AND purpose=? AND lookupFault IS NOT NULL', [scope, profile]);
    return result;
  }
  function handleJob(cycle: Cycle, job: Job, reader: Control, canceller: Control, writesOnly: boolean) {
    if (job.message) return followMessage(cycle, job, reader, canceller);
    if (job.uncertain && job.checks >= 12 && job.lookup === 2) return stop(store, job, 'unresolved', true);
    const cancel = withdraw(store, route, job);
    if (job.uncertain && (cancel || job.lookup !== 2)) {
      if (writesOnly) {
        if (cancel) store.db.run('UPDATE hc_outbox SET cancel=1,due=? WHERE id=? AND epoch=?', [store.now, job.id, job.epoch]);
        return 'idle';
      }
      if (!cancel || job.cancelCheck || job.result) return lookup(cycle, job);
      if (!canceller) return deferControl(store, job);
      cycle.part = 'cancel';
      return reconcile(store, canceller.client, job, canceller.limits, true);
    }
    if (cancel) return stop(store, job, 'ineligible');
  }

  // Independent lanes select again after discovery. Only a read can be superseded
  // by an urgent message cancellation. Pending submissions always keep their lease.
  function candidate(lane: 'status' | 'lookup' | 'cancel', prior: Feed) {
    const filter = {
      status: `message IS NOT NULL AND lease<=? AND (NOT cancel OR cancelCheck<>0 OR state='unknown' OR ?
        OR state IN ('submitted','delayed'))`,
      lookup: "state='pending' AND uncertain AND lease<=? AND (cancelCheck<>0 OR result IS NOT NULL OR ((NOT cancel OR ?) AND lookup<>2))",
      cancel: `cancel AND cancelCheck=0 AND result IS NULL AND state<>'unknown' AND (message IS NOT NULL OR (uncertain AND lease<=?))`,
    }[lane];
    const postDispatch = lane === 'status' && prior.phase === 'live'
      ? " OR (state IN ('submitted','delayed') AND admitted>?)" : '';
    const params = [scope, profile, store.now];
    if (postDispatch) params.push(store.now - prior.retentionDays * day);
    params.push(store.now);
    if (lane !== 'cancel') params.push(Number(disabled('cancel') || prior.cancelRetry > store.now));
    const index = lane === 'lookup' ? 'hc_reconcile_due' : 'hc_profile_jobs';
    return store.db.get<Job>(
      `SELECT * FROM hc_outbox INDEXED BY ${index} WHERE scope=? AND purpose=? AND api=2 AND due<=?
       AND (state IN ('pending','scheduled','queued','retry_wait','dispatching','unknown')${postDispatch})
       AND coalesce(reason,'') NOT LIKE 'reconcile_%' AND ${filter}
       ${prior.phase === 'held' ? "AND reason='policy_drift' AND message IS NOT NULL" : ''}
       ORDER BY due,rowid LIMIT 1`, params);
  }
  async function control(cycle: Cycle, lane: 'status' | 'lookup' | 'cancel') {
    const { prior } = cycle;
    const item = candidate(lane, prior);
    if (!item) return 'idle';
    if (!item.cancel && !handedOff(item) && withdraw(store, route, item)) {
      store.db.run('UPDATE hc_outbox SET cancel=1 WHERE id=? AND epoch=?', [item.id, item.epoch]);
      if (lane === 'lookup' || (cancellable(item) && !item.cancelCheck)) return 'withdrawn';
    }
    if (lane === 'lookup') return lookup(cycle, item);
    cycle.part = lane;
    const connection = await controlConnection(prior, lane);
    const latest = feed(store, scope);
    if (!connection || !cycle.permitted() || latest.generation !== prior.generation || latest.phase !== prior.phase) return 'idle';
    const job = candidate(lane, latest);
    if (!job) return 'idle';
    if (lane === 'status') return follow(store, connection.client, job, route, false,
      !disabled('cancel') && latest.cancelRetry <= store.now);
    if (job.message) return follow(store, connection.client, job, route, true, true);
    return reconcile(store, connection.client, job, connection.limits, true);
  }
  async function dispatch(cycle: Cycle, canPoll: boolean, writesOnly: boolean) {
    const { prior, permitted } = cycle;
    const canceller = await controlConnection(prior, 'cancel');
    if (!permitted()) return 'idle';
    const reader = await controlConnection(prior, 'status');
    if (!permitted()) return 'idle';
    const latest = feed(store, scope);
    if (prior.version !== latest.version || prior.generation !== latest.generation) return 'idle';
    const writeReady = !disabled('write') && pacing(store, scope, profile).writeRetry <= store.now;
    const writing =
      canPoll && readerReady() &&
      !!reader &&
      reader.limits.end > store.now + timeout &&
      !!canceller &&
      canceller.limits.end > store.now + timeout &&
      route.mode === 'send' &&
      writeReady &&
      active(store, prior);
    const job = nextJob(prior, writing, writesOnly);
    const result = job && handleJob(cycle, job, reader, canceller, writesOnly);
    if (result !== undefined) return result;
    if (reader === null || canceller === null) return 'failed';
    if (!writing && !(route.mode === 'drain' && writeReady)) return 'idle';
    return write(cycle, job, writing);
  }
  function evidence(cycle: Cycle) {
    if (!ownsEvents || disabled('status') || cycle.prior.controlRetry > store.now) return 'idle';
    cycle.part = 'status';
    return readProof(store, scope, async () => (await open('status')).client, cycle.permitted);
  }
  async function tick(lane: Lane) {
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
        !readerReady() || prior.phase === 'replay' || prior.backlog || prior.polled === null || store.now - prior.polled >= 10000;
      // An unavailable feed blocks admission, not independent revocation and status reads.
      const canPoll = !disabled('events') && prior.retry <= store.now;
      if ((lane === 'events' || lane === 'all') && ownsEvents && (scan || (poll && canPoll)))
        return await refresh(cycle, scan);
      if (scan || lane === 'events') return 'idle';
      if (held || prior.phase === 'replay') return 'idle';
      if (lane === 'proof') return await evidence(cycle);
      const result = lane === 'all' || lane === 'work'
        ? await dispatch(cycle, canPoll, lane === 'work')
        : await control(cycle, lane);
      return successfulControl(cycle, result);
    } catch (err) {
      failed(prior, cycle.part, err);
      return cycle.part === 'write' ? 'unconfirmed' : 'failed';
    }
  }
  function independent(lane: Lane) {
    let busy = false;
    return async () => {
      if (busy) return 'idle';
      busy = true;
      try {
        return await tick(lane);
      } finally {
        busy = false;
      }
    };
  }
  return Object.assign(independent('all'), {
    work: independent('work'), status: independent('status'), lookup: independent('lookup'),
    cancel: independent('cancel'), events: independent('events'), proof: independent('proof'),
  });
}
