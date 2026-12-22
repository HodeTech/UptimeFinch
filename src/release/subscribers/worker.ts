import { teamRole } from '../team/authority.ts';
import { allowedPublication } from '../editorial/engine.ts';
import { followsPrior } from '../editorial/bridge.ts';
import { notificationContent } from '../editorial/notification.ts';
import type { Candidate } from '../editorial/types.ts';
import { frontPage } from '../publication.ts';
import type { Store } from '../core.ts';
import { check, day, minute } from '../core.ts';
import type { Language } from '../public.ts';
import { AppError } from '../../lib/errors.ts';
import type { PublicationEvent } from '../identity.ts';
import { randomToken, sha256Hex } from '../../lib/crypto.ts';
import { available, guarded, proof, senderIdentity, type Journal } from './journal.ts';
import { claim, finish, reserve, type Intent, type Result } from './ledger.ts';
import {
  origin,
  displayName,
  pageInfo,
  intendedGeneration,
  preference,
  qualified,
  target,
  validChoices,
  type Choices,
  type Member,
  type Challenge,
  type PageInfo,
} from './consent.ts';
import { copy } from './views.ts';
import { superseded } from './languages.ts';

interface Event extends PublicationEvent {
  at: number;
  domain: string;
  cursor: number;
}
export interface Envelope {
  from: string;
  to: string;
  subject: string;
  text: string;
  intent: string;
  attempt: string;
  target: string;
  headers: Record<string, string>;
}
export type Transport = (envelope: Envelope) => Promise<Result>;
function approved(store: Store, page: string, seq: number) {
  const row = store.db.get<{
    notice: number;
    revision: number;
    binding: number;
    boundary: number;
    head: number;
    candidate: string;
    report: string;
  }>(
    `SELECT t.*,a.report FROM editorial_event t JOIN archive_report a ON a.page=t.page AND a.notice=t.notice WHERE t.page=? AND t.seq=?`,
    [page, seq]
  );
  if (!row) return;
  if (
    !row.head ||
    !row.candidate ||
    superseded(store, page, row.binding, row.boundary) ||
    !allowedPublication(store, page, row.binding, row.notice, row.revision)
  )
    return false;
  const c = JSON.parse(row.candidate) as Candidate;
  if (
    c.interval &&
    ((c.stage === 'scheduled' && store.now >= c.interval.begins) ||
      (c.stage === 'active' && store.now >= c.interval.ends))
  )
    return false;
  return { boundary: row.boundary, c, anchor: row.report };
}
export function fanout(store: Store) {
  if (!available(store)) return 0;
  const { db, now } = store;
  return db.transaction(() => {
    const e = db.get<Event>(`SELECT e.*,p.domain,f.cursor,r.at FROM fanout f JOIN publication_event e USING(page,seq)
   JOIN publication_receipt r USING(page,seq) JOIN pages p ON p.id=f.page
   WHERE f.finished IS NULL AND NOT EXISTS(SELECT 1 FROM fanout x WHERE x.page=f.page AND x.seq<f.seq AND x.finished IS NULL)
   ORDER BY f.turn,f.page,f.seq LIMIT 1`);
    if (!e) return 0;
    const story = approved(store, e.page, e.seq);
    if (story === false || superseded(store, e.page, e.binding, e.seq)) {
      db.run('UPDATE fanout SET finished=? WHERE page=? AND seq=?', [now, e.page, e.seq]);
      return 0;
    }
    const batch = db.all<Member & { choices: string | null }>(
      `SELECT m.*,
     CASE WHEN NOT EXISTS(SELECT 1 FROM locale_hold h WHERE h.generation=m.generation AND (h.version>0 OR h.boundary>=?))
       THEN (SELECT choices FROM preference v JOIN editorial_preference x USING(generation,version)
         WHERE v.generation=m.generation AND v.boundary<? AND (? IS NULL OR x.allocated<?)
         ORDER BY v.boundary DESC,v.version DESC LIMIT 1)
     END choices FROM enrollment m WHERE m.page=? AND m.binding=? AND m.id>?
      ORDER BY m.id LIMIT 100`,
      [
        story?.boundary ?? e.seq,
        story?.boundary ?? e.seq,
        story?.boundary ?? null,
        story?.boundary ?? null,
        e.page,
        e.binding,
        e.cursor,
      ]
    );
    const keys = JSON.parse(e.scope) as string[];
    const follow = story ? followsPrior(story.c) : e.kind === 'resolved' || e.revision > 1;
    let count = 0;
    for (const member of batch) {
      if (!member.choices) continue;
      const frozen = eligibleKeys(store, e, member.generation, member.choices, keys, follow);
      if (!frozen.length) continue;
      const canceled = member.withdrawn !== null;
      count += db.run(
        `INSERT INTO delivery_intent(id,domain,page,binding,generation,eligibleKeys,seq,report,due,created,expires,state,reason)
     VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(page,seq,generation,channel) DO NOTHING`,
        [
          randomToken(),
          e.domain,
          e.page,
          e.binding,
          member.generation,
          JSON.stringify(frozen),
          e.seq,
          e.report,
          now,
          e.at,
          e.at + 120 * minute,
          canceled ? 'withheld' : 'pending',
          canceled ? 'withdrawal' : null,
        ]
      ).changes;
    }
    db.run(
      `UPDATE fanout SET cursor=?,finished=?,turn=(SELECT coalesce(max(turn),0)+1 FROM fanout) WHERE page=? AND seq=?`,
      [batch.at(-1)?.id ?? e.cursor, batch.length < 100 ? now : null, e.page, e.seq]
    );
    return count;
  });
}
function eligibleKeys(store: Store, e: Event, generation: string, choices: string, keys: string[], follow: boolean) {
  // Earlier matching deliveries may still be in flight. Queue provisionally,
  // then require actual acceptance before sending a follow-up to that audience.
  const eligible = new Set(keys);
  if (follow) for (const key of priorKeys(store, generation, e, true)) eligible.add(key);
  return intersect([...eligible], JSON.parse(choices), e.category);
}
function intersect(keys: string[], c: Choices, category: 'incident' | 'maintenance') {
  return c[category] ? keys.filter((key) => c.all || c.keys.includes(key)) : [];
}
function stillEligible(store: Store, job: Intent, e: PublicationEvent, keys: string[], boundary?: number) {
  let allowed = JSON.parse(job.eligibleKeys) as string[];
  for (const row of store.db.raw
    .prepare(
      `SELECT choices FROM preference v JOIN editorial_preference x USING(generation,version)
      WHERE v.generation=? AND (v.boundary>=? OR x.allocated>=?)`
    )
    .iterate(job.generation, job.seq, boundary ?? null)) {
    allowed = intersect(allowed, JSON.parse(String(row.choices)), e.category);
    if (!allowed.length) return false;
  }
  if (allowed.some((k) => keys.includes(k))) return true;
  return (
    (e.kind === 'resolved' || e.revision > 1) &&
    priorKeys(store, job.generation!, e, false).some((k) => allowed.includes(k))
  );
}
// Inherited scope must be traceable to a direct match. A permission gap ends
// that match even when a later revision grants the same key again.
function priorKeys(store: Store, generation: string, e: PublicationEvent, provisional: boolean) {
  return store.db
    .all<{ key: string }>(
      `WITH recipients(seq,keys) AS (
    SELECT seq,keys FROM report_consent WHERE generation=? AND report=? AND seq<?
    UNION ALL SELECT seq,eligibleKeys FROM delivery_intent WHERE ? AND generation=? AND report=? AND seq<?
      AND state IN ('pending','leased','submitting','held','uncertain'))
    SELECT DISTINCT k.value AS key FROM recipients d
    JOIN publication_event source ON source.page=? AND source.seq=d.seq, json_each(d.keys) k
    WHERE source.binding=? AND source.category=?
    AND k.value IN (SELECT value FROM json_each(source.scope))
    AND NOT EXISTS(SELECT 1 FROM preference v WHERE v.generation=? AND v.boundary>=d.seq AND v.boundary<?
      AND (json_extract(v.choices,?) IS NOT 1 OR (json_extract(v.choices,'$.all') IS NOT 1 AND
        k.value NOT IN (SELECT value FROM json_each(v.choices,'$.keys')))))`,
      [
        generation,
        e.report,
        e.seq,
        Number(provisional),
        generation,
        e.report,
        e.seq,
        e.page,
        e.binding,
        e.category,
        generation,
        e.seq,
        '$.' + e.category,
      ]
    )
    .map((x) => x.key);
}
function deliverySource(store: Store, job: Intent, info: PageInfo, generation: string) {
  const { db } = store;
  const entry = db.get<{ sealed: string }>(
    `SELECT d.sealed FROM enrollment m JOIN destination d USING(generation)
  WHERE m.page=? AND m.generation=? AND m.binding=? AND m.withdrawn IS NULL`,
    [job.page, generation, job.binding]
  );
  if (!entry) return 'withdrawal';
  if (superseded(store, job.page, job.binding, job.seq!)) return 'superseded';
  if (db.get('SELECT 1 FROM locale_hold WHERE generation=? AND (version>0 OR boundary>=?)', [generation, job.seq]))
    return 'preferences';
  const e = db.get<PublicationEvent & { translations: string; stale: string }>(
    `SELECT e.*,n.translations,n.stale FROM publication_event e JOIN publication_receipt r USING(page,seq)
  JOIN notices n ON n.page=e.page AND n.id=e.eventId WHERE e.page=? AND e.seq=? AND e.binding=? AND e.notify=1`,
    [job.page, job.seq, job.binding]
  );
  const story = approved(store, job.page, job.seq!);
  if (story === false) return 'superseded';
  if (
    !e ||
    (!story &&
      store.config.operations &&
      !teamRole(store, job.domain, e.actor, 'publisher', job.page) &&
      !teamRole(store, job.domain, e.actor, 'backup', job.page)) ||
    (!story &&
      !db.get(
        "SELECT 1 FROM pages p WHERE p.id=? AND (owner=? OR EXISTS(SELECT 1 FROM members WHERE page=p.id AND principal=? AND role='editor'))",
        [job.page, e.actor, e.actor]
      ))
  )
    return 'authority';
  if (
    db.get('SELECT 1 FROM publication_event WHERE page=? AND eventId=? AND revision>?', [
      job.page,
      e.eventId,
      e.revision,
    ])
  )
    return 'superseded';
  if (!frontPage(store, job.page, info.contract.plan).some((n) => n.id === e.eventId)) return 'superseded';
  return { e, story, sealed: entry.sealed };
}

function addPriorKeys(
  store: Store,
  generation: string,
  e: PublicationEvent,
  job: Intent,
  choices: Choices,
  keys: string[]
) {
  const eligible = JSON.parse(job.eligibleKeys) as string[];
  for (const k of priorKeys(store, generation, e, false))
    if (eligible.includes(k) && intersect([k], choices, e.category).length) keys.push(k);
}

function publicationMessage(store: Store, job: Intent, info: PageInfo, generation: string, base: string) {
  const source = deliverySource(store, job, info, generation);
  if (typeof source === 'string') return source;
  const { e, story, sealed } = source;
  const keys = JSON.parse(e.scope) as string[];
  if (!keys.every((x) => info.catalog.some((s) => s.publicKey === x))) return 'retired';
  const current = preference(store, generation);
  if (!current) return 'withdrawal';
  const choices = JSON.parse(current.choices) as Choices;
  if (!stillEligible(store, job, e, keys, story?.boundary)) return 'preferences';
  if (!story && (e.kind === 'resolved' || e.revision > 1)) {
    addPriorKeys(store, generation, e, job, choices, keys);
  }
  const locale = choices.locale;
  const text = JSON.parse(e.translations)[locale];
  if (!info.settings.languages.includes(locale) || !text || JSON.parse(e.stale).includes(locale)) return 'translation';
  const to = store.open('destination/' + generation, sealed);
  const services = info.catalog
    .filter((x) => keys.includes(x.publicKey))
    .map((x) => displayName(info, x, locale))
    .join(' · ');
  if (story) {
    const content = notificationContent(story.c, locale, services, text);
    const lines = [...content.lines, base + 'history?lang=' + locale + '&report=' + story.anchor];
    return { to, locale, stage: content.stage, lines };
  }
  const w = copy(locale);
  const stage = (e.revision > 1 ? w.correction + ' · ' : '') + (e.kind === 'resolved' ? w.resolved : w[e.category]);
  return { to, locale, stage, lines: [services, text, base + '?lang=' + locale + '#n-' + e.eventId] };
}

function message(store: Store, job: Intent, info: PageInfo) {
  const { db } = store;
  const s = store.config.subscribers!;
  const base = 'https://' + info.r.host + '/';
  let to: string, locale: Language, lines: string[], stage: string;
  const headers: Record<string, string> = {};
  let generation = job.generation!;
  const link = (action: 'preferences' | 'unsubscribe' | 'deletion' | 'one-click') =>
    origin +
    '/' +
    (action === 'one-click' ? 'unsubscribe' : action) +
    '?proof=' +
    proof(store, action, generation) +
    '&lang=' +
    locale +
    '&page=' +
    info.scope.alias +
    (action === 'unsubscribe' || action === 'deletion' ? '&site=' + sha256Hex(info.r.host) : '');
  if (job.challenge) {
    const pending = db.get<Challenge>('SELECT * FROM challenge WHERE id=? AND page=? AND binding=? AND expires>?', [
      job.challenge,
      job.page,
      job.binding,
      store.now,
    ]);
    if (!pending) return 'replaced';
    generation = intendedGeneration(store, pending);
    const choices = JSON.parse(pending.choices) as Choices;
    if (!validChoices(info, choices)) return 'scope';
    locale = choices.locale;
    to = store.open('challenge/' + pending.id, pending.destination);
    stage = copy(locale).confirm;
    lines = [
      copy(locale).purpose,
      origin +
        '/confirm?proof=' +
        proof(store, 'confirm', pending.id) +
        '&lang=' +
        locale +
        '&page=' +
        info.scope.alias,
      copy(locale).expiry,
      base,
    ];
  } else {
    const publication = publicationMessage(store, job, info, generation, base);
    if (typeof publication === 'string') return publication;
    ({ to, locale, stage, lines } = publication);
    headers['List-Unsubscribe'] = '<' + link('one-click') + '>';
    headers['List-Unsubscribe-Post'] = 'List-Unsubscribe=One-Click';
  }
  const labels = copy(locale);
  if (job.challenge) lines.push(labels.afterConfirmation);
  lines.push(
    labels.preferences + ' ' + link('preferences'),
    labels.unsubscribe + ' ' + link('unsubscribe'),
    labels.deletion + ' ' + link('deletion')
  );
  if (!qualified(store, to)) return 'qualification';
  const subject = info.brand.title + ' · ' + stage;
  return {
    from: s.from,
    to,
    subject,
    text: [subject, new Date(job.created).toISOString(), ...lines].join('\n\n'),
    headers,
    intent: job.id,
    attempt: job.token,
    target: target(store, to),
  };
}
function withhold(store: Store, job: Intent, reason: string, delay = 0) {
  store.db.run("UPDATE delivery_intent SET state=?,reason=?,due=? WHERE id=? AND token=? AND state='leased'", [
    delay ? 'held' : 'withheld',
    reason,
    store.now + delay,
    job.id,
    job.token,
  ]);
  return reason;
}
export function start(store: Store, journal: Journal, lease: Intent, held: () => boolean) {
  return guarded(store, journal, () => {
    const { db, now } = store;
    const config = store.config.subscribers;
    const job = db.get<Intent>(
      "SELECT * FROM delivery_intent WHERE id=? AND token=? AND state='leased' AND lease>? AND expires>?",
      [lease.id, lease.token, now, now]
    );
    if (!job) return 'stale';
    if (held() || !config || !available(store)) return withhold(store, job, 'paused', minute);
    let info: PageInfo;
    try {
      info = pageInfo(store, job.page, job.binding);
    } catch (e) {
      if (e instanceof AppError && e.status === 404) return withhold(store, job, 'binding');
      throw e;
    }
    if (info.r.dirty || db.get('SELECT 1 FROM projection_switch WHERE page=?', [job.page]))
      return withhold(store, job, 'projection', 1000);
    if (job.generation && !journal.removable(store, job.generation)) return withhold(store, job, 'withdrawal', minute);
    const mail = message(store, job, info);
    if (typeof mail === 'string') return withhold(store, job, mail, mail === 'translation' ? minute : 0);
    if (journal.blocked(mail.target)) return withhold(store, job, 'suppressed');
    if (
      journal.db.get('SELECT 1 FROM pace WHERE at>? LIMIT 1 OFFSET ?', [now - 1000, config.rate - 1]) ||
      journal.db.get('SELECT 1 FROM pace WHERE at>? LIMIT 1 OFFSET ?', [now - day, config.daily - 1])
    )
      return withhold(store, job, 'rate', 1000);
    if (!reserve(store, job, info.contract.plan)) return withhold(store, job, 'capacity', minute);
    journal.db.run(
      'INSERT INTO handoffs(token,previous,intent,domain,sender,started,target) VALUES(?,(SELECT token FROM last_handoff),?,?,?,?,?)',
      [job.token, job.id, job.domain, senderIdentity(store), now, mail.target]
    );
    journal.db.run('INSERT OR REPLACE INTO last_handoff VALUES(1,?)', [job.token]);
    db.run('UPDATE sender_control SET handoff=?', [job.token]);
    journal.db.run('INSERT INTO pace VALUES(?,?)', [job.token, now]);
    check(
      db.run(
        "UPDATE delivery_intent SET state='submitting',attempts=attempts+1,started=?,sender=?,target=? WHERE id=? AND token=? AND state='leased'",
        [now, senderIdentity(store), mail.target, job.id, job.token]
      ).changes,
      409
    );
    return mail;
  });
}
export async function runDelivery(store: Store, journal: Journal, send: Transport, held: () => boolean = () => false) {
  if (held() || !store.config.subscribers || store.config.subscribers.paused) return 'idle';
  if (store.db.get('SELECT 1 FROM sender_control WHERE paused IS NOT NULL')) return 'idle';
  check(available(store), 503);
  const lease = store.db.transaction(() => claim(store));
  if (!lease) return 'idle';
  const mail = start(store, journal, lease, held);
  if (typeof mail === 'string') return mail;
  let result: Result;
  try {
    result = await send(mail);
  } catch {
    result = { result: 'unknown' };
  }
  return finish(store, lease.id, lease.token, result);
}
