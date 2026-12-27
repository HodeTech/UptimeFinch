import { impact as notifyImpact } from '../hodeconnect/intent.ts';
import { endorse, endorsedBy } from '../operations/endorsement.ts';
import { compareIdentifiers } from '../../domain/identifiers.ts';
import { dependencyDeadlines, liveDisplay } from './history.ts';
import { registrations } from './sources-policy.ts';
import type { DatabaseSync } from 'node:sqlite';
import { hasFreshRecovery } from '../../domain/m1/expiry.ts';
import type { ComponentSlotResult } from '../../domain/m1/slot.ts';
import { sha256Hex } from '../../lib/crypto.ts';
import { check, clean, day, minute, type Actor, type Staff, type Store } from '../core.ts';
import type { Registration } from './types.ts';

type Stage = 'open' | 'acknowledged' | 'mitigating' | 'watching' | 'closed';
type Symptom = 'coverage' | 'impact' | 'sparse';
type Scope = Pick<Registration, 'page' | 'binding' | 'key'>;
export interface Investigation extends Scope {
  id: number;
  generation: number;
  series: string;
  version: number;
  symptom: Symptom;
  state: Stage;
  firstEvidence: string;
  lastEvidence: string;
  opened: number;
  lastSlot: number;
  impact: string;
  owner: string | null;
  checkpoint: number;
  escalated: number | null;
  closed: number | null;
  reference: string | null;
  credential: string | null;
  requested: number | null;
  reviewer: string | null;
  draft: string | null;
  disposition: 'scope-ended' | 'dismissed' | 'recovered' | null;
}
interface Counters {
  slot: number;
  clean: number;
  gaps: number;
  evidence: number | null;
  missing: string;
}
const windowMs = 30 * 60000;
const scopeValues = (r: Scope) => [r.page, r.binding, r.key];
function signal(
  store: Store,
  r: Scope,
  reason: string,
  incident?: Pick<Investigation, 'id' | 'generation'>,
  slot?: number
) {
  const at = store.now;
  store.db.run(
    `INSERT INTO staff_signal(page,binding,key,investigation,generation,reason,opened,due,slot)
 VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING`,
    [...scopeValues(r), incident?.id ?? null, incident?.generation ?? 0, reason, at, at, slot ?? null]
  );
}
function attach(store: Store, r: Registration, slot: number, symptom: Symptom, result: ComponentSlotResult) {
  const { db, now } = store;
  const key = [...scopeValues(r), r.source.series, symptom];
  const last = db.get<Investigation>(
    'SELECT * FROM investigation WHERE page=? AND binding=? AND key=? AND series=? AND symptom=? ORDER BY id DESC LIMIT 1',
    key
  );
  const evidence = JSON.stringify(result.raw.sources?.map((s) => s.eventId).toSorted(compareIdentifiers) ?? []);
  const impact = JSON.stringify({
    state: result.raw.state,
    inherited: result.raw.inherited,
    regions: result.raw.failedRegions,
    slot,
    revision: r.revision,
  });
  if (last?.closed === null) {
    db.run(
      `UPDATE investigation SET lastEvidence=?,impact=?,lastSlot=?,version=version+1+(reviewer IS NOT NULL),
  reviewer=NULL,credential=NULL,reference=NULL,requested=NULL WHERE id=?`,
      [evidence, impact, slot, last.id]
    );
    if (
      symptom === 'impact' &&
      (result.raw.state === 'down' || result.raw.state === 'degraded') &&
      (last.lastSlot !== slot - minute || JSON.parse(last.impact).state !== result.raw.state)
    )
      notifyImpact(store, last.id, last.generation, result.raw.state, slot);
    return;
  }
  const reopen = last?.closed != null && last.disposition !== 'scope-ended' && now - last.closed <= windowMs;
  if (reopen) {
    db.run(
      `INSERT INTO case_archive SELECT id,generation,firstEvidence,lastEvidence,opened,lastSlot,impact,owner,acknowledged,closed,draft,disposition
      FROM investigation WHERE id=?`,
      [last.id]
    );
    db.run('UPDATE staff_signal SET held=1 WHERE investigation=? AND generation=? AND delivered IS NULL', [
      last.id,
      last.generation,
    ]);
  }
  const current = reopen
    ? db.get<Investigation>(
        `UPDATE investigation SET state='open',generation=generation+1,owner=NULL,acknowledged=NULL,
 opened=?,checkpoint=?,escalated=NULL,closed=NULL,disposition=NULL,firstEvidence=?,lastEvidence=?,lastSlot=?,impact=?,draft=NULL,version=version+1 WHERE id=? RETURNING *`,
        [now, now + windowMs, evidence, evidence, slot, impact, last.id]
      )!
    : db.get<Investigation>(
        `INSERT INTO investigation(page,binding,key,series,symptom,opened,checkpoint,previous,firstEvidence,lastEvidence,lastSlot,impact)
 VALUES(?,?,?,?,?,?,?,?,?,?,?,?) RETURNING *`,
        [...key, now, now + windowMs, last?.id ?? null, evidence, evidence, slot, impact]
      )!;
  signal(store, r, reopen ? 'reopen' : 'open', current);
  if (symptom==='impact' && (result.raw.state==='down'||result.raw.state==='degraded'))
    notifyImpact(store,current.id,current.generation,result.raw.state,slot);
  store.event('measurement', reopen ? 'case_reopen' : 'case_open', String(current.id), 'monitoring', 'investigation');
}

// Only called in the observed minute transaction. History corrections cannot enter this path.
export function observeCase(store: Store, r: Registration, slot: number, result: ComponentSlotResult) {
  const key = [...scopeValues(r), r.source.series];
  const previous = store.db.get<Counters>(
    'SELECT * FROM symptom WHERE page=? AND binding=? AND key=? AND series=?',
    key
  );
  if (previous && previous.slot >= slot) return;
  // A fresh clean minute changes recovery counters only. The two-person
  // dismissal is invalidated by attach() on new evidence for this symptom.
  if (result.configurationChanged && previous) {
    store.db.run(
      `UPDATE investigation SET reviewer=NULL,credential=NULL,reference=NULL,requested=NULL,version=version+1
      WHERE page=? AND binding=? AND key=? AND series=? AND closed IS NULL AND reviewer IS NOT NULL`,
      key
    );
  }
  const prior = previous?.slot === slot - minute && !result.configurationChanged ? previous : undefined;
  const { raw } = result;
  const gaps = raw.state === 'unknown' ? (prior?.gaps ?? 0) + 1 : 0;
  const clean = raw.state === 'operational' ? Math.min(3, (prior?.clean ?? 0) + 1) : 0;
  const missing = (['a', 'b'] as const).filter((region) => raw.regions?.[region].state === 'missing');
  store.db.run(
    `INSERT INTO symptom VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(page,binding,key,series)
 DO UPDATE SET slot=excluded.slot,clean=excluded.clean,gaps=excluded.gaps,evidence=excluded.evidence,missing=excluded.missing`,
    [...key, slot, gaps, clean, missing.join(''), raw.evidenceAt]
  );
  for (const region of missing)
    if (!prior?.missing.includes(region)) signal(store, r, 'runner-' + region, undefined, slot);
  if (raw.state === 'degraded' || raw.state === 'down') attach(store, r, slot, 'impact', result);
  if (gaps >= 2) attach(store, r, slot, 'coverage', result);
  if (raw.traffic?.lowVolumeFailure) attach(store, r, slot, 'sparse', result);
}

export const responder = (person: Staff | undefined, domain: string) =>
  !!person?.roles.includes('operations') && !!person.monitorDomains?.includes(domain);

export const activeCaseSource = `EXISTS(
      SELECT 1 FROM source_registration r JOIN page_identity b USING(page,binding)
      JOIN service s ON s.page=r.page AND s.publicKey=r.key
      JOIN pages p ON p.id=r.page JOIN platforms a ON a.domain=p.domain AND a.owner=p.owner
      WHERE r.page=i.page AND r.binding=i.binding AND r.key=i.key AND r.series=i.series
      AND r.starts<=? AND (r.ends IS NULL OR r.ends>?) AND s.retiredAt IS NULL AND r.suspended=0 AND a.until>?)`;

// Administrative closure records that a signal has ended. It cannot infer
// recovery or label a genuine impairment as a false alert.
export function endScopes(store: Store) {
  const { db, now } = store;
  const ended = db.all<{ id: number; generation: number }>(
    `UPDATE investigation SET closed=?,state='closed',disposition='scope-ended',
    version=version+1,reviewer=NULL,credential=NULL,reference=NULL,requested=NULL
    WHERE id IN (SELECT i.id FROM investigation i WHERE i.closed IS NULL AND NOT ${activeCaseSource}
    LIMIT 100) RETURNING id,generation`,
    [now, now, now, now]
  );
  for (const item of ended) {
    db.run('UPDATE staff_signal SET held=1 WHERE investigation=? AND generation=? AND delivered IS NULL', [
      item.id,
      item.generation,
    ]);
    store.event('measurement', 'case_scope_ended', String(item.id), 'monitoring', 'investigation');
  }
  return ended.length;
}

function checkpoint(store: Store) {
  const { db, now } = store;
  const item = db.get<Investigation>(
    `SELECT i.* FROM investigation i JOIN page_identity p USING(page,binding)
    JOIN pages a ON a.id=i.page WHERE i.closed IS NULL AND i.checkpoint<=? AND a.state='active' ORDER BY i.checkpoint LIMIT 1`,
    [now]
  );
  if (!item) return;
  signal(store, item, 'escalate-' + item.checkpoint, item);
  db.run('UPDATE investigation SET checkpoint=?,escalated=? WHERE id=?', [item.checkpoint + windowMs, now, item.id]);
  store.event('duty', 'case_escalated', String(item.id), 'monitoring', 'investigation');
}

// Delivery is an atomic write to the scoped workforce inbox. Never involve visitor or account mail.
export function alertWork(store: Store) {
  return store.db.transaction(() => {
    const { db, now } = store;
    if (store.onHold()) return 'held';
    if (endScopes(store) === 100) return 'held';
    checkpoint(store);
    const pending = db.get<Scope & { id: number; attempts: number }>(
      'SELECT * FROM staff_signal WHERE delivered IS NULL AND held=0 AND due<=? ORDER BY due,id LIMIT 1',
      [now]
    );
    if (!pending) return 'idle';
    const page = db.get<{ domain: string }>(
      `SELECT p.domain FROM page_identity i JOIN pages p ON p.id=i.page
 JOIN platforms a ON a.domain=p.domain AND a.owner=p.owner
 WHERE i.page=? AND i.binding=? AND p.state='active' AND a.until>?`,
      [pending.page, pending.binding, now]
    );
    if (!page) {
      if (db.get('SELECT 1 FROM page_identity WHERE page=? AND binding=?', [pending.page, pending.binding]))
        db.run('UPDATE staff_signal SET due=? WHERE id=?', [now + minute, pending.id]);
      else db.run('UPDATE staff_signal SET held=1 WHERE id=?', [pending.id]);
      return 'held';
    }
    const recipients = store.config.staff.filter((p) => responder(p, page.domain)).map((p) => store.credential(p));
    if (!recipients.length) {
      db.run('UPDATE staff_signal SET due=?,attempts=attempts+1 WHERE id=?', [
        now + Math.min(minute, 2000 * 2 ** Math.min(5, pending.attempts)),
        pending.id,
      ]);
      if (!pending.attempts) store.event('duty', 'unstaffed', String(pending.id), 'monitoring', 'investigation');
      return 'failed';
    }
    db.run('UPDATE staff_signal SET delivered=?,attempts=attempts+1,recipients=? WHERE id=?', [
      now,
      JSON.stringify(recipients),
      pending.id,
    ]);
    return 'delivered';
  });
}

export interface Detail extends Investigation, Counters {
  host: string;
  domain: string;
  label: string;
  assigned: string | null;
}
export const caseQuery = `SELECT i.*,s.slot,s.gaps,s.clean,s.evidence,s.missing,v.label,p.host,p.domain,o.email assigned
 FROM investigation i JOIN symptom s USING(page,binding,key,series) JOIN page_identity b USING(page,binding)
 JOIN service v ON v.page=i.page AND v.publicKey=i.key JOIN pages p ON p.id=i.page
 LEFT JOIN principals o ON i.owner=o.id WHERE p.state='active'`;
export function recovered(store: Store, r: Detail) {
  if (r.clean < 3) return false;
  const live = liveDisplay(store, r.page, r.binding);
  const current = live.items.find((item) => item.key === r.key);
  if (!current || live.watermark !== r.slot + minute || current.evidenceAt !== r.evidence) return false;
  const sources = registrations(store, r.page, r.binding, r.slot);
  if (!sources.some((x) => x.key === r.key && x.source.series === r.series)) return false;
  const until = dependencyDeadlines(sources, live.items).get(r.key);
  const now = store.now;
  return (
    (until === undefined || now < until) &&
    hasFreshRecovery(
      {
        state: current.state,
        last_at: current.evidenceAt,
        watermark: live.watermark,
        clean_streak: current.cleanStreak,
      },
      now
    )
  );
}
export const actions = {
  open: ['acknowledged'],
  acknowledged: ['mitigating', 'watching'],
  mitigating: ['watching'],
  watching: ['mitigating', 'closed'],
  closed: [],
} satisfies Record<Stage, string[]>;

export interface Command {
  id: number;
  version: number;
  operation: string;
  action: string;
  reference: string;
  draft?: string;
}
export function pendingReviewer(store: Store, item: Detail) {
  const now = store.now;
  if (!item.reviewer || item.requested === null || now < item.requested || now - item.requested > windowMs) return;
  const first = store.db.get<{ email: string; factor: string }>(
    "SELECT email,factor FROM principals WHERE id=? AND portal='admin'",
    [item.reviewer]
  );
  const member = first && store.person(first.email);
  if (member && first.factor === store.credential(member) && endorsedBy(store, item.reviewer, member, item.credential))
    return member;
}

function dismissal(store: Store, actor: Actor, item: Detail, ref: string) {
  check(/^false-alert-[a-z0-9-]{1,40}$/u.test(ref));
  const credential = endorse(store, actor);
  const pending = pendingReviewer(store, item);
  if (pending) {
    check(item.reference === ref, 409);
    check(item.reviewer !== actor.id, 403);
    check(
      responder(pending, item.domain) && store.credential(pending) !== store.credential(store.person(actor.email)!),
      403
    );
    return true;
  }
  store.db.run(
    `UPDATE investigation SET reviewer=?,credential=?,reference=?,requested=?,version=version+1 WHERE id=?`,
    [actor.id, credential, ref, store.now, item.id]
  );
  signal(store, item, 'review-' + item.version, item);
  return false;
}

function linkCase(store: Store, item: Detail, actor: Actor, reference: string) {
  check(/^[1-9]\d{0,15}-[1-9]\d{0,15}$/u.test(reference));
  const [id, generation] = reference.split('-').map(Number);
  const now = store.now;
  const coordinator = store.db.get<Detail>(
    caseQuery + ` AND i.id=? AND i.page=? AND i.binding=? AND ${activeCaseSource}`,
    [id!, item.page, item.binding, now, now, now]
  );
  check(
    coordinator && coordinator.generation === generation && coordinator.id !== item.id && coordinator.closed === null,
    409
  );
  // Only one level. A coordinator cannot itself become a child. Recurrence
  // always starts detached and cannot silently inherit an old incident.
  check(
    !store.db.get(
      `SELECT 1 FROM case_link WHERE (child=? AND generation=?) OR
    (child=? AND generation=?) OR (coordinator=? AND edition=?)`,
      [item.id, item.generation, coordinator.id, coordinator.generation, item.id, item.generation]
    ),
    409
  );
  store.db.run('INSERT INTO case_link VALUES (?,?,?,?,?,?)', [
    item.id,
    item.generation,
    coordinator.id,
    coordinator.generation,
    actor.id,
    store.now,
  ]);
  store.db.run('UPDATE investigation SET version=version+1 WHERE id=?', [item.id]);
  store.event(actor.id, 'case_linked', String(item.id), 'monitoring', 'investigation');
}

function transition(store: Store, actor: Actor, cmd: Command, item: Detail) {
  const { db, now } = store;
  const reason = cmd.action === 'dismiss';
  const stage = reason ? 'closed' : cmd.action;
  check(reason || (!cmd.reference && (actions[item.state] as string[]).includes(stage)), 409);
  if (!reason && stage === 'closed') check(recovered(store, item), 409);
  if (reason && !dismissal(store, actor, item, cmd.reference)) {
    store.event(actor.id, 'dismiss_request', String(cmd.id), 'monitoring', 'investigation');
    return;
  }
  const disposition = reason ? 'dismissed' : 'recovered';
  db.run(
    `UPDATE investigation SET state=?,owner=?,acknowledged=coalesce(acknowledged,?),checkpoint=?,closed=?,version=version+1,
    reviewer=NULL,credential=NULL,reference=NULL,requested=NULL,disposition=? WHERE id=?`,
    [
      stage,
      actor.id,
      now,
      now + windowMs,
      stage === 'closed' ? now : null,
      stage === 'closed' ? disposition : null,
      item.id,
    ]
  );
  signal(store, item, 'transition-' + item.version + '-' + stage, item);
  if (stage === 'closed' && disposition === 'recovered' && item.symptom === 'impact')
    notifyImpact(store, item.id, item.generation, 'recovered', item.slot);
  store.event(actor.id, reason ? 'dismiss_review' : 'case_' + stage, String(cmd.id), 'monitoring', 'investigation');
}

export function respond(store: Store, actor: Actor, cmd: Command) {
  const { db, now } = store;
  const item = db.get<Detail>(caseQuery + ' AND i.id=?', [cmd.id]);
  check(item && actor.portal === 'admin' && responder(store.person(actor.email), item.domain), 403);
  check(/^[\w-]{16,64}$/u.test(cmd.operation) && Number.isSafeInteger(cmd.version));
  cmd = { ...cmd, reference: cmd.reference.trim().normalize('NFC'), draft: (cmd.draft ?? '').trim().normalize('NFC') };
  const digest = sha256Hex(
    JSON.stringify([item.page, item.binding, cmd.id, cmd.version, cmd.action, cmd.reference, cmd.draft])
  );
  const prior = db.get<{ digest: string }>('SELECT digest FROM case_command WHERE actor=? AND operation=?', [
    actor.id,
    cmd.operation,
  ]);
  if (prior) {
    check(digest === prior.digest, 409);
    return;
  }
  check(item.version === cmd.version && item.closed === null, 409);
  check(db.get(`SELECT 1 FROM investigation i WHERE i.id=? AND ${activeCaseSource}`, [item.id, now, now, now]), 409);
  if (cmd.action === 'draft') {
    check(!cmd.reference);
    db.run('UPDATE investigation SET draft=?,version=version+1 WHERE id=?', [clean(cmd.draft ?? '', 1000), item.id]);
    store.event(actor.id, 'case_draft', String(item.id), 'monitoring', 'investigation');
  } else {
    check(!cmd.draft);
    if (cmd.action === 'link') linkCase(store, item, actor, cmd.reference);
    else transition(store, actor, cmd, item);
  }
  db.run('INSERT INTO case_command VALUES(?,?,?,?,?,?,?)', [
    actor.id,
    cmd.operation,
    digest,
    cmd.id,
    now,
    cmd.action,
    cmd.reference || null,
  ]);
}

export function cleanCases(store: Store) {
  // Obsolete links refer only to past editions that have already aged out.
  store.db.run(
    `DELETE FROM case_link WHERE rowid IN (SELECT l.rowid FROM case_link l
      WHERE l.linked<? AND NOT EXISTS(SELECT 1 FROM investigation i WHERE i.id=l.child AND i.generation=l.generation)
      AND NOT EXISTS(SELECT 1 FROM case_archive a WHERE a.investigation=l.child AND a.generation=l.generation)
      ORDER BY linked LIMIT 500)`,
    [store.now - 90 * day]
  );
  for (const [table, column] of [
    ['case_archive', 'closed'],
    ['investigation', 'closed'],
    ['staff_signal', 'opened'],
    ['case_command', 'at'],
  ] as const)
    store.db.run(
      `DELETE FROM ${table} WHERE rowid IN (SELECT rowid FROM ${table} WHERE ${column}<? ${table === 'staff_signal' ? 'AND investigation IS NULL' : ''} LIMIT 500)`,
      [store.now - 90 * day]
    );
}
export function validateCases(db: DatabaseSync) {
  for (const sql of [
    `SELECT 1 FROM case_link l JOIN investigation a ON a.id=l.child JOIN investigation b ON b.id=l.coordinator
      WHERE a.page<>b.page OR a.binding<>b.binding OR a.generation<l.generation OR b.generation<l.edition OR
      EXISTS (SELECT 1 FROM case_link p WHERE p.child=b.id AND p.generation=l.edition)`,
    'SELECT 1 FROM symptom WHERE slot%60000<>0 OR gaps<0 OR clean NOT BETWEEN 0 AND 3',
    `SELECT 1 FROM investigation i JOIN symptom s USING(page,binding,key,series) WHERE generation<1 OR i.lastSlot>s.slot
 OR json_valid(impact)=0 OR json_valid(firstEvidence)=0 OR json_valid(lastEvidence)=0 OR (reviewer IS NULL)<>(reference IS NULL)
 OR (reviewer IS NULL)<>(requested IS NULL) OR (reviewer IS NULL)<>(credential IS NULL)
 OR (disposition IS NOT NULL AND (closed IS NULL OR disposition NOT IN ('scope-ended','dismissed','recovered')))`,
    `SELECT 1 FROM staff_signal a LEFT JOIN investigation i ON i.id=a.investigation WHERE
 (a.delivered IS NULL)<>(a.recipients IS NULL) OR (a.investigation IS NOT NULL AND
 (a.page<>i.page OR a.key<>i.key OR a.binding<>i.binding OR a.generation>i.generation))`,
  ])
    check(!db.prepare(sql).get());
}
