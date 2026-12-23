import { check, type Actor, type Store } from '../core.ts';
import { subscriberBrand } from '../branding/model.ts';
import { identity, services } from '../identity.ts';
import { currentSession } from '../accounts/sessions.ts';
import { teamRole } from '../team/authority.ts';
import { authorized, getPage, mayPublish, type PageRecord } from '../publication.ts';
import { requireArchiveReady } from '../reader-data/archive-restrictions.ts';
import type { Report, Entry } from './types.ts';
import { rowFor, type RecordRow } from './engine-store.ts';

// Rehydrate the grant by principal ID, including for a delayed command. Never
// allow a setup reviewer or another page membership to grant publication.
export function grant(store: Store, r: PageRecord, id: string, publish = true) {
  const role = store.db.get<{ role: string; generation: number }>(
    `SELECT
 CASE WHEN p.id=? THEN 'owner' ELSE m.role END role,coalesce(g.generation,0) generation
 FROM principals p LEFT JOIN members m ON m.page=? AND m.principal=p.id
 LEFT JOIN editorial_grant g ON g.page=? AND g.principal=p.id
 WHERE p.id=? AND p.portal='management'`,
    [r.owner, r.id, r.id, id]
  );
  check(
    role &&
      ((role.role === 'owner' && id === r.owner) || role.role === 'editor' || (!publish && role.role === 'responder')),
    403
  );
  if (!mayPublish(store, r, id)) {
    check(!publish && teamRole(store, r.domain, id, 'responder', r.id), 403);
    return { ...role, role: 'responder' };
  }
  return role;
}
function environment(store: Store, page: string) {
  const { r, contract, settings: s } = getPage(store, page);
  check(
    contract?.plan === s.plan && contract.until > store.now && r.verified <= store.now && authorized(store, r),
    403
  );
  const { binding } = identity(store, page);
  const catalog = services(store, page);
  const locale = store.db.get<{ liveRevision: number }>(
    'SELECT liveRevision FROM page_locale WHERE page=? AND binding=?',
    [page, binding]
  );
  const generation =
    store.db.get<{ generation: number }>('SELECT generation FROM editorial_grant WHERE page=? AND principal=?', [
      page,
      r.owner,
    ])?.generation ?? 0;
  const plan = JSON.stringify([r.owner, r.domain, generation, s.plan]);
  const context = JSON.stringify([
    plan,
    store.hash(
      'editorial-preview',
      JSON.stringify([s.primary, s.languages, locale?.liveRevision ?? 0, catalog, subscriberBrand(store, page)])
    ),
    s.primary,
    store.hash('editorial-message', JSON.stringify([s.title, catalog, locale?.liveRevision ?? 0])),
  ]);
  return { r, s, binding, catalog, plan, context };
}
export function scope(store: Store, page: string, actor: Actor) {
  check(actor.portal === 'management' && actor.issued <= store.now && actor.expires > store.now, 403);
  if (store.config.operations) check(currentSession(store, actor.id, actor.sessionId), 403);
  const info = environment(store, page);
  const { role, generation } = grant(store, info.r, actor.id, false);
  requireArchiveReady(store);
  return { ...info, role, generation };
}
export function verifyGrants(store: Store, r: PageRecord, e: Entry, row: RecordRow) {
  check(grant(store, r, e.author, false).generation === row.authorGrant, 403);
  if (row.reviewer)
    check(e.author !== row.reviewer && grant(store, r, row.reviewer).generation === row.reviewGrant, 403);
  if (row.publisher) check(grant(store, r, row.publisher).generation === row.publishGrant, 403);
}
export function liveAuthority(store: Store, report: Report, live: Entry, delivery = false) {
  const row = rowFor(store, report, live);
  const info = environment(store, report.page);
  const c = live.candidate;
  if (delivery) check(JSON.parse(row.context)[3] === JSON.parse(info.context)[3], 403);
  check(info.binding === report.binding && row.plan === info.s.plan && JSON.parse(row.context)[0] === info.plan, 403);
  check(
    c.keys.every((k) => info.catalog.some((x) => x.publicKey === k)) && info.s.languages.every((l) => c.text[l]),
    403
  );
  check(row.state === 'published' && row.publisher && (row.plan === 'launch' || row.reviewer), 403);
  verifyGrants(store, info.r, live, row);
  return row;
}
