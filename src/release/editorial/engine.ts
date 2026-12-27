import { isContractId, type ValidatedEditorialCommandV1 } from '../../domain/contracts.ts';
import { AppError } from '../../lib/errors.ts';
import { check, compareText, day, minute, type Actor, type Store } from '../core.ts';
import { scope, liveAuthority, verifyGrants } from './access.ts';
import { emit, estimate, mask } from './bridge.ts';
import { replaceJobs } from './calendar.ts';
import { draft, plain, ready, work } from './policy.ts';
import { templateExists } from './template-data.ts';
import { getReport, publicationHead, key, rowFor, selector, type RecordRow } from './engine-store.ts';
import type { Command, Entry, Receipt, Report } from './types.ts';
export { scope } from './access.ts';
export { getReport, decisions, listReports, timeline, validateEditorial, editorialCleanup } from './engine-store.ts';
export { apiRoutes } from './api.ts';

type Scope = ReturnType<typeof scope>;
function nextRevision(store: Store, r: Report) {
  return store.db.get<{ revision: number }>(
    'SELECT coalesce(max(revision),0)+1 revision FROM editorial_revision WHERE ' + selector,
    key(r)
  )!.revision;
}
function insert(
  store: Store,
  r: Report,
  e: Entry,
  row: Pick<RecordRow, 'context' | 'authorGrant' | 'plan'> & Partial<RecordRow>
) {
  store.db.run(`INSERT INTO editorial_revision VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, [
    ...key(r),
    e.revision,
    JSON.stringify(e),
    e.state,
    row.context,
    row.plan,
    row.authorGrant,
    row.deadline ?? null,
    row.reviewer ?? null,
    row.reviewGrant ?? null,
    row.approved ?? null,
    row.publisher ?? null,
    row.publishGrant ?? null,
  ]);
}
function decision(store: Store, r: Report, e: Entry, actor: string, action: string, reason: string) {
  const prior = r.version++;
  store.db.run('INSERT INTO editorial_decision VALUES(?,?,?,?,?,?,?,?,?)', [
    ...key(r),
    r.version,
    e.revision,
    action,
    actor,
    store.now,
    reason,
  ]);
  check(
    store.db.run(
      'UPDATE editorial_report SET version=?,notice=?,anchor=?,draft=?,live=? WHERE ' + selector + ' AND version=?',
      [r.version, r.notice, r.anchor, r.draft?.revision ?? null, r.live?.revision ?? null, ...key(r), prior]
    ).changes,
    412
  );
  store.event(actor, 'editorial_' + action, r.page, 'editorial', { page: r.page, binding: r.binding });
}
function supersede(store: Store, r: Report) {
  if (!r.draft) return;
  store.db.run(
    "UPDATE editorial_revision SET state='cancelled' WHERE " +
      selector +
      " AND revision=? AND state IN ('draft','submitted','approved')",
    [...key(r), r.draft.revision]
  );
}
function keepStart(c: Entry['candidate'], live?: Entry) {
  return (
    c.stage === 'scheduled' &&
    !c.notify &&
    (c.change === 'translation' || c.change === 'correction') &&
    live?.candidate.stage === 'scheduled' &&
    (live.candidate.notify || live.startNotify)
  );
}
function save(store: Store, r: Report, info: Scope, author: string, cmd: Command) {
  const c = cmd.candidate;
  check(c);
  draft(c, info.catalog);
  if (c.template)
    check(templateExists(store, r.page, r.binding, c.template, work(c.stage) ? 'maintenance' : 'incident'), 409);
  check(info.role !== 'responder' || !r.draft || r.draft.author === author, 403);
  if (!r.version) store.db.run('INSERT INTO editorial_report(page,binding,report) VALUES(?,?,?)', key(r));
  supersede(store, r);
  const audience = estimate(store, r.page, r.binding, c, r.notice);
  const entry: Entry = {
    candidate: c,
    author,
    at: store.now,
    revision: nextRevision(store, r),
    state: 'draft',
    audience,
    ...(keepStart(c, r.live) && { startNotify: true }),
  };
  insert(store, r, entry, { context: info.context, plan: info.s.plan, authorGrant: info.generation });
  r.draft = entry;
  return entry;
}
function preflight(store: Store, r: Report, info: Scope, e: Entry, row: RecordRow) {
  check(info.context === row.context, 409);
  verifyGrants(store, info.r, e, row);
  const c = e.candidate;
  const resolvedAt =
    r.live?.candidate.stage === 'resolved'
      ? (store.db.get<{ at: number }>(
          `SELECT at FROM editorial_event WHERE page=? AND binding=? AND notice=? AND stage='resolved'
 AND json_extract(candidate,'$.change')='update' ORDER BY revision DESC LIMIT 1`,
          [r.page, r.binding, r.notice]
        )?.at ?? null)
      : null;
  const audience = estimate(store, r.page, r.binding, c, r.notice);
  check(e.audience.digest === audience.digest && e.audience.count === audience.count, 409);
  // Check deadlines after the potentially long audience scan. Persist the same
  // instant as the vote, even if the clock ticks during the transaction.
  const now = store.now;
  if (row.deadline !== null) check(now < row.deadline, 409);
  ready(c, r.live, info.s, now, resolvedAt, !!r.held);
  return now;
}
function publish(store: Store, r: Report, e: Entry, actor: string) {
  const { anchor, notice } = emit(store, actor, r, e);
  r.anchor = anchor;
  r.notice = notice;
  r.live = e;
  delete r.draft;
  replaceJobs(store, r, e);
}
function receiptState(action: Command['action']) {
  if (action === 'withdraw') return 'withdrawn';
  return action === 'publish' ? 'pending' : 'private';
}
function checkPublish(e: Entry, actor: string, independent: boolean) {
  check(e.state === (independent ? 'approved' : 'submitted'), 409);
  if (independent) check(actor !== e.author && e.reviewer && e.reviewer !== e.author && e.approved !== undefined, 403);
}
function act(store: Store, r: Report, info: Scope, actor: string, cmd: Command) {
  const { action } = cmd;
  if (action === 'save') return save(store, r, info, actor, cmd);
  if (action === 'withdraw') {
    check(r.live, 409);
    return r.live;
  }
  const e = r.draft;
  check(e, 409);
  const row = rowFor(store, r, e);
  const independent = info.s.plan !== 'launch';
  if (action === 'cancel') {
    check(e.author === actor || info.role === 'owner', 403);
    check(['draft', 'submitted', 'approved', 'returned'].includes(e.state), 409);
    e.state = 'cancelled';
    delete r.draft;
  } else if (action === 'submit') {
    check(e.author === actor, 403);
    check(e.state === 'draft', 409);
    check(cmd.confirm === true);
    preflight(store, r, info, e, row);
    e.state = 'submitted';
    e.deadline = store.now + 15 * minute;
  } else if (action === 'publish') {
    checkPublish(e, actor, independent);
    preflight(store, r, info, e, row);
    publish(store, r, e, actor);
    e.state = 'published';
    row.publisher = actor;
    row.publishGrant = info.generation;
  } else {
    check(['approve', 'return', 'reject'].includes(action));
    check(independent && actor !== e.author, 403);
    check(e.state === 'submitted', 409);
    if (action === 'approve') {
      e.approved = preflight(store, r, info, e, row);
      e.state = 'approved';
    } else e.state = action === 'return' ? 'returned' : 'rejected';
    e.reviewer = actor;
    row.reviewGrant = info.generation;
  }
  store.db.run(
    'UPDATE editorial_revision SET state=?,deadline=?,reviewer=?,reviewGrant=?,approved=?,publisher=?,publishGrant=? WHERE ' +
      selector +
      ' AND revision=?',
    [
      e.state,
      e.deadline ?? null,
      e.reviewer ?? null,
      row.reviewGrant,
      e.approved ?? null,
      row.publisher,
      row.publishGrant,
      ...key(r),
      e.revision,
    ]
  );
  return e;
}
function compareWire(r: Report, info: Scope, w: ValidatedEditorialCommandV1) {
  const c = r.draft?.candidate;
  if (w.action === 'draft') {
    // A v1 caller can only attest to fields actually included in its preview.
    // Additional translations and portal-only choices require portal review.
    check(
      info.s.plan === 'launch' &&
        info.s.languages.length === 1 &&
        info.s.primary === w.lang &&
        c &&
        Object.keys(c.text).length === 1 &&
        !c.template &&
        !c.verified &&
        !c.useStageDefaults &&
        !c.draftWindow &&
        (!c.interval || c.interval.zone === 'UTC'),
      409
    );
  }
  const changes = { draft: 'update', publish: 'update', correct: 'correction', translate: 'translation' } as const;
  check(
    c?.change === changes[w.action] &&
      c.stage === w.stage &&
      c.text[w.lang] === w.text &&
      c.reason === w.reason &&
      c.notify === w.notify &&
      c.keys.length === w.keys.length &&
      c.keys.every((k) => w.keys.includes(k)) &&
      c.sourceRevision === w.sourceRevision &&
      c.next === w.nextAt &&
      c.interval?.begins === w.beginsAt &&
      c.interval?.ends === w.endsAt &&
      c.impact === w.impact &&
      c.until === w.untilAt,
    409
  );
}
function normalize(_key: string, value: unknown) {
  if (value && typeof value === 'object' && !Array.isArray(value))
    return Object.fromEntries(Object.entries(value).sort(([a], [b]) => compareText(a, b)));
  return value;
}
function attempt(store: Store, page: string, actor: string) {
  store.db.run('DELETE FROM editorial_attempt WHERE at<=?', [store.now - minute]);
  const hits = store.db.get<{ n: number }>('SELECT count(*) n FROM editorial_attempt WHERE page=? AND actor=?', [
    page,
    actor,
  ])!;
  check(hits.n < 30, 429);
  store.db.run('INSERT INTO editorial_attempt VALUES(?,?,?)', [page, actor, store.now]);
}
function decisionReason(cmd: Command) {
  try {
    if (cmd.reason) return plain(cmd.reason, 240);
    check(!['return', 'reject', 'cancel', 'withdraw'].includes(cmd.action));
    return '';
  } catch (error) {
    if (!(error instanceof AppError) || error.status !== 422) throw error;
    throw new AppError(422, 'invalid', 'Check the decision note', { detail: { key: 'note' } });
  }
}
function replay(store: Store, id: [string, number, string, string], digest: string): Receipt | undefined {
  const [page, binding, actor, operation] = id;
  const receipt = store.db.get<{ receipt: string; digest: string; binding: number; actor: string }>(
    'SELECT receipt,digest,binding,actor FROM editorial_receipt WHERE page=? AND operation=?',
    [page, operation]
  );
  if (!receipt) return;
  check(receipt.binding === binding && receipt.actor === actor && receipt.digest === digest, 409);
  const original = JSON.parse(receipt.receipt) as Receipt;
  // Preserve the immutable acceptance metadata, but never claim a withdrawn
  // publication is still pending, including after journal reconciliation.
  if (
    original.state === 'pending' &&
    store.db.get('SELECT 1 FROM editorial_report WHERE ' + selector + ' AND withdrawn=1', [
      page,
      binding,
      original.report,
    ])
  ) original.state = 'withdrawn';
  return original;
}
export function execute(store: Store, actor: Actor, command: Command, wire?: ValidatedEditorialCommandV1): Receipt {
  const cmd = structuredClone(command);
  const { page, report, version, operation, action } = cmd;
  check(
    typeof operation === 'string' &&
      isContractId(report) &&
      Number.isSafeInteger(version) &&
      version >= 0 &&
      /^[\w-]{1,128}$/u.test(operation)
  );
  check((action === 'save') === (cmd.candidate !== undefined));
  // Charge failed and replayed commands even when the business transaction rolls back.
  check(actor.portal === 'management' && actor.expires > store.now, 403);
  attempt(store, page, actor.id);
  return store.db.transaction(() => {
    const info = scope(store, page, actor);
    check(info.role !== 'responder' || ['save', 'submit', 'cancel'].includes(action), 403);
    const { binding } = info;
    const id: [string, number, string, string] = [page, binding, actor.id, operation];
    const digest = store.hash('editorial', JSON.stringify([id, cmd, wire], normalize));
    store.db.run('DELETE FROM editorial_receipt WHERE page=? AND operation=? AND at<?', [
      page,
      operation,
      store.now - 90 * day,
    ]);
    const receipt = replay(store, id, digest);
    if (receipt) return receipt;
    const r = getReport(store, page, binding, report);
    check(!r.withdrawn, 409);
    check(version === r.version, 412);
    const reason = decisionReason(cmd);
    if (wire && action !== 'save') compareWire(r, info, wire);
    const entry = act(store, r, info, actor.id, cmd);
    decision(store, r, entry, actor.id, action, reason || entry.candidate.reason);
    const result: Receipt = {
      report,
      revision: entry.revision,
      version: r.version,
      state: receiptState(action),
    };
    store.db.run('INSERT INTO editorial_receipt VALUES(?,?,?,?,?,?,?)', [
      ...id,
      digest,
      JSON.stringify(result),
      store.now,
    ]);
    if (action === 'withdraw') mask(store, actor.id, r, operation, digest);
    return result;
  });
}
function currentAuthority(store: Store, r: Report, revision: number, delivery = false) {
  if (r.live?.revision !== revision || r.withdrawn) return;
  try {
    return liveAuthority(store, r, r.live, delivery);
  } catch (error) {
    if (error instanceof AppError && [403, 404, 409].includes(error.status)) return;
    throw error;
  }
}
export function allowedPublication(
  store: Store,
  page: string,
  binding: number,
  notice: number,
  revision: number,
  purpose: 'delivery' | 'visibility' | 'history' = 'delivery'
) {
  const report = publicationHead(store, page, binding, notice, revision, purpose === 'history');
  return !!report && !!currentAuthority(store, report, revision, purpose === 'delivery');
}
// The approved start is tied to the original cohort. Do not recalculate the
// audience on a later clock tick. The delivery worker rechecks each consent.
export function advanceWindow(
  store: Store,
  page: string,
  binding: number,
  report: string,
  revision: number,
  stage: 'active' | 'awaiting-verification'
) {
  const r = getReport(store, page, binding, report);
  const row = currentAuthority(store, r, revision);
  const old = r.live;
  if (!row || !old?.candidate.interval) return false;
  const { begins, ends } = old.candidate.interval;
  const now = store.now;
  if (!['scheduled', 'active'].includes(old.candidate.stage) || now < begins) return false;
  if (stage === 'active' ? old.candidate.stage !== 'scheduled' || now >= ends : now < ends) return false;
  const c = structuredClone(old.candidate);
  c.stage = stage;
  c.notify = stage === 'active' && (c.notify || !!old.startNotify);
  c.next = stage === 'active' ? ends : Math.floor(now / minute) * minute + 30 * minute;
  c.change = 'update';
  c.reason = 'maintenance';
  delete c.sourceRevision;
  if (c.until !== undefined && now >= c.until) {
    delete c.impact;
    delete c.until;
  }
  const entry: Entry = { ...old, candidate: c, revision: nextRevision(store, r), at: now, state: 'published' };
  delete entry.startNotify;
  // A clock transition invalidates a vote. Keep the editor's private text
  // available for comparison, even when the browser was offline at the boundary.
  const pending = r.draft;
  if (pending) {
    store.db.run(
      "UPDATE editorial_revision SET state='returned' WHERE " +
        selector +
        " AND revision=? AND state IN ('draft','submitted','approved')",
      [...key(r), pending.revision]
    );
  }
  insert(store, r, entry, row);
  publish(store, r, entry, 'calendar');
  if (pending) r.draft = pending;
  decision(store, r, entry, 'calendar', stage, 'maintenance');
  return true;
}
