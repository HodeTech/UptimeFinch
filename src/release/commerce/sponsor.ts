import { resourceCommand } from './resources.ts';
import { review } from './statements.ts';
import { quote } from './quotes.ts';
import { estimate } from '../../domain/plans.ts';
import { randomToken, safeEqualText } from '../../lib/crypto.ts';
import { freshActor, accountActive, principal } from '../accounts/sessions.ts';
import { check, day, field, minute, type Actor, type Store } from '../core.ts';
import { resumeMonitoring } from '../monitoring/evaluate.ts';
import { term } from '../operations/deadlines.ts';
import { oneLine } from '../publication.ts';
import { teamRole } from '../team/authority.ts';

export function financeDomains(store: Store, actor: Actor) {
  const staff = store.person(actor.email);
  return actor.portal === 'admin' && actor.roles.includes('finance') && staff?.roles.includes('finance')
    ? (staff.financeDomains ?? [])
    : [];
}
export function access(store: Store, actor: Actor, domain: string) {
  const row = term(store, domain);
  const owner = actor.portal === 'management' && row.owner === actor.id;
  const billing = actor.portal === 'management' && teamRole(store, domain, actor.id, 'billing');
  const finance = financeDomains(store, actor).includes(domain);
  check(finance || ((owner || billing) && row.retired === null), 403);
  return { row, owner, billing, finance };
}
export type Access = ReturnType<typeof access>;
export interface Offer {
  id: string;
  domain: string;
  issuer: string;
  funding: string;
  owner: string;
  version: number;
  issued: number;
  expires: number;
  review: number;
  deadline: number;
  previous: number;
  revoked: number | null;
  ownership: number;
  lineage: string;
  terms: string;
}
function lineage(store: Store, domain: string) {
  return store.db.get<{ lineage: string; ownership: number; version: number }>(
    `SELECT h.lineage,
 coalesce((SELECT max(seq) FROM team_transfer x WHERE x.domain=h.domain),0) ownership,
 coalesce((SELECT max(version) FROM sponsorship s WHERE s.domain=h.domain),0)+1 version
 FROM trial_history h WHERE domain=?`,
    [domain]
  )!;
}
export function pending(store: Store, domain: string) {
  return store.db.get<Offer>(
    `SELECT o.* FROM sponsor_offer o WHERE domain=? AND expires>? AND revoked IS NULL
 AND NOT EXISTS(SELECT 1 FROM sponsorship s WHERE s.offer=o.id) ORDER BY expires DESC LIMIT 1`,
    [domain, store.now]
  );
}
export function active(store: Store, domain: string) {
  return store.db.get<Offer & { stopped: number | null; accepted: number }>(
    `SELECT o.*,s.accepted,c.at stopped FROM sponsorship s
 JOIN sponsor_offer o ON o.id=s.offer LEFT JOIN sponsor_stop c ON s.offer=c.offer
 WHERE s.domain=? ORDER BY s.version DESC LIMIT 1`,
    [domain]
  );
}
function funded(store: Store, issuer: string, owner: string, termVersion: number) {
  return JSON.stringify({
    ...estimate('scale', 100),
    quoteOnly: false,
    termVersion,
    issuerGeneration: principal(store, issuer)?.generation,
    ownerGeneration: principal(store, owner)?.generation,
  });
}
export function authorityStamp(store: Store, actor: Actor, row: Access['row']) {
  const current = active(store, row.domain);
  return store.hash(
    'offer-scope',
    JSON.stringify([
      actor.csrf,
      row,
      lineage(store, row.domain),
      current?.stopped,
      principal(store, row.owner)?.generation,
      estimate(row.plan),
    ])
  );
}
function issue(store: Store, actor: Actor, f: URLSearchParams, { row, finance }: Access) {
  check(finance, 403);
  const days = Number(field(f, 'days')),
    funding = oneLine(field(f, 'funding'), 100),
    operation = field(f, 'operation');
  check(
    /^[\w-]{16,64}$/u.test(operation) && Number.isInteger(days) && days >= 30 && days <= 730 && funding.length >= 3
  );
  const { db, now } = store;
  const deadline = now + days * day;
  const scope = lineage(store, row.domain);
  check(
    !db.get('SELECT 1 FROM grants WHERE domain=?', [row.domain]) &&
      deadline > row.until &&
      !pending(store, row.domain) &&
      !db.get('SELECT 1 FROM sponsor_offer WHERE operation=?', [operation]),
    409
  );
  const code = 'UF-S-' + randomToken(24),
    id = randomToken(18);
  db.run(`INSERT INTO sponsor_offer VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,NULL)`, [
    id,
    operation,
    store.hash('sponsor-code', code),
    row.domain,
    scope.lineage,
    row.owner,
    scope.ownership,
    actor.id,
    funding,
    funded(store, actor.id, row.owner, row.version),
    now,
    now + 7 * day,
    deadline - 14 * day,
    row.until,
    deadline,
    scope.version,
  ]);
  store.event(actor.id, 'sponsor_issued', id, 'commerce', 'sponsor');
  return { kind: 'issued', code, deadline, expires: now + 7 * day, funding } as const;
}
function live(store: Store, o: Offer, scope: Access) {
  const { row } = scope;
  const key = lineage(store, row.domain);
  const issuer = store.db.get<{ email: string }>(`SELECT email FROM principals WHERE id=? AND portal='admin'`, [
    o.issuer,
  ]);
  const staff = issuer && store.person(issuer.email);
  check(
    o.issued <= store.now &&
      store.now < o.expires &&
      o.revoked === null &&
      o.owner === row.owner &&
      o.previous === row.until &&
      o.version === key.version &&
      o.lineage === key.lineage &&
      o.ownership === key.ownership &&
      !store.db.get('SELECT 1 FROM grants WHERE domain=?', [row.domain]) &&
      o.terms === funded(store, o.issuer, o.owner, row.version) &&
      staff?.roles.includes('finance') &&
      staff.financeDomains?.includes(row.domain) &&
      accountActive(store, o.issuer),
    409
  );
}
function seal(store: Store, user: Actor, o: Offer, at: number) {
  return store.hash('sponsor-confirm', JSON.stringify([user.id, user.csrf, o, at]));
}
function accept(store: Store, actor: Actor, f: URLSearchParams, scope: Access, o: Offer) {
  const { row } = scope;
  const { db, now } = store;
  const at = Number(field(f, 'at')),
    receipt = seal(store, actor, o, at);
  check(Number.isSafeInteger(at) && o.owner === actor.id, 409);
  // A committed receipt can be acknowledged after sign-in. A new grant
  // still requires the original session-bound preview and the current term.
  if (
    db.get('SELECT 1 FROM sponsorship WHERE offer=? AND receipt=? AND recipient=? AND domain=?', [
      o.id,
      field(f, 'stamp'),
      actor.id,
      row.domain,
    ])
  ) {
    check(o.ownership === lineage(store, row.domain).ownership, 409);
    return;
  }
  check(safeEqualText(field(f, 'stamp'), receipt), 409);
  check(at >= o.issued && at <= now && now < at + 5 * minute, 409);
  live(store, o, scope);
  db.run('INSERT INTO sponsorship VALUES(?,?,?,?,?,?,?)', [
    o.id,
    row.domain,
    o.version,
    actor.id,
    now,
    o.deadline,
    receipt,
  ]);
  check(
    db.run('UPDATE platforms SET until=? WHERE domain=? AND owner=? AND until=?', [
      o.deadline,
      row.domain,
      actor.id,
      row.until,
    ]).changes,
    409
  );
  db.run('DELETE FROM term_reminder WHERE domain=?', [row.domain]);
  db.run('DELETE FROM promotion_hold WHERE domain=?', [row.domain]);
  if (row.until <= now) resumeMonitoring(store, row.domain, actor.id, now);
  db.run("UPDATE pages SET version=version+1,dirty=1,retry=0,updated=? WHERE domain=? AND state='active'", [
    now,
    row.domain,
  ]);
  store.event(actor.id, 'sponsor_accepted', o.id, 'commerce', 'sponsor');
}
export function sponsor(store: Store, actor: Actor, f: URLSearchParams) {
  const { db } = store;
  return db.transaction(() => {
    const domain = field(f, 'domain'),
      action = field(f, 'action');
    const scope = access(store, actor, domain);
    freshActor(store, actor);
    check(store.continuity && !store.continuity.paused && !store.onHold(), 503);
    if (action === 'review' || action === 'resolve') return review(store, actor, scope, f);
    check(scope.row.retired === null, 403);
    if (action === 'issue' || action === 'quote') {
      check(scope.finance, 403);
      check(safeEqualText(authorityStamp(store, actor, scope.row), field(f, 'authority')), 409);
    }
    if (action === 'cost' || action === 'request') return resourceCommand(store, actor, scope, f);
    if (action === 'quote' || action === 'agree') return quote(store, actor, scope, f);
    check(scope.row.plan === 'scale', 409);
    if (action === 'issue') return issue(store, actor, f, scope);
    if (action === 'revoke') {
      check(scope.finance, 403);
      const id = field(f, 'offer');
      if (db.get('SELECT 1 FROM sponsor_offer WHERE id=? AND domain=? AND revoked IS NOT NULL', [id, domain])) return;
      check(
        db.run(
          `UPDATE sponsor_offer SET revoked=? WHERE id=? AND domain=? AND revoked IS NULL
 AND NOT EXISTS(SELECT 1 FROM sponsorship WHERE offer=sponsor_offer.id)`,
          [store.now, id, domain]
        ).changes,
        409
      );
      db.run('UPDATE continuity_anchor SET revision=revision+1');
      store.event(actor.id, 'sponsor_revoked', id, 'commerce', 'sponsor');
      return;
    }
    check(scope.owner, 403);
    if (action === 'stop') {
      const current = active(store, domain),
        now = store.now;
      check(current && current.id === field(f, 'offer') && current.deadline > now, 409);
      if (current.stopped === null) {
        db.run(
          `UPDATE sponsor_offer SET revoked=? WHERE domain=? AND revoked IS NULL
         AND NOT EXISTS(SELECT 1 FROM sponsorship WHERE offer=sponsor_offer.id)`,
          [now, domain]
        );
        db.run('INSERT INTO sponsor_stop VALUES(?,?,?)', [current.id, actor.id, now]);
        store.event(actor.id, 'sponsor_stop', current.id, 'commerce', 'sponsor');
      }
      return;
    }
    if (action === 'preview') {
      const o = db.get<Offer>('SELECT * FROM sponsor_offer WHERE digest=? AND domain=?', [
        store.hash('sponsor-code', field(f, 'code').trim()),
        domain,
      ]);
      check(o);
      live(store, o, scope);
      const at = store.now;
      return { kind: 'preview', o, at, stamp: seal(store, actor, o, at) } as const;
    }
    check(action === 'accept');
    const o = db.get<Offer>('SELECT * FROM sponsor_offer WHERE id=? AND domain=?', [field(f, 'offer'), domain]);
    check(o, 409);
    accept(store, actor, f, scope, o);
  });
}
