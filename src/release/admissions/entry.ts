import { applicationNotice, ownerInvitation } from '../hodeconnect/operations.ts';
import { applicationPlans } from '../../domain/application-intake.mjs';
import { staffDomain } from '../accounts/enterprise.ts';
import { randomBytes } from 'node:crypto';
import { catalogSnapshot, type Plan } from '../../domain/plans.ts';
import { randomToken, sha256Hex } from '../../lib/crypto.ts';
import { check, day, email, minute, type Store, type Actor } from '../core.ts';
import { template } from './proposal.ts';

export const offerRevision = sha256Hex(JSON.stringify(catalogSnapshot));
// Only the original revision may recheck a pilot submission using the old projection.
export const pilotOffer =
  offerRevision === 'd158b88b7e7c2253eed686452e306b43a0cf652606fe673fb5eecdaae4ed21a9'
    ? '74848b50fb831359cbedcc755d4dbd349fffe5f9574007ba6318d8713f71a95f'
    : undefined;
export const termsRevision = 'pilot-2026-12';
export type Locale = 'en' | 'tr';
export interface Application {
  id: string;
  owner: string;
  origin: string;
  locale: Locale;
  plan: Plan;
  offer: string;
  state: 'draft' | 'submitted' | 'changes' | 'declined' | 'preparing' | 'ready';
  version: number;
  candidate: string;
  digest: string;
  domain: string;
  host: string;
  terms: string;
  accepted: number;
  updated: number;
  reason: string;
  proof: string;
}
export function application(store: Store, id: string, owner?: string) {
  const found = store.db.get<Application>('SELECT * FROM admission_application WHERE id=? AND (? IS NULL OR owner=?)', [
    id,
    owner ?? null,
    owner ?? null,
  ]);
  check(found, 403);
  return found;
}
function recipient(store: Store, address: string) {
  return store.hash('owner-invitation', email(address));
}
export function pendingOwner(store: Store, address: string) {
  if (!store.config.operations) return false;
  const pending = store.db.get<{ plan: Plan }>(
    'SELECT plan FROM admission_owner WHERE recipient=? AND expires>? AND accepted IS NULL',
    [recipient(store, address), store.now]
  );
  return !!pending && accepting(store, pending.plan);
}
export function notify(store: Store, reference: string, to: string, kind: string) {
  store.db.run('INSERT INTO admission_notice VALUES (?,?,?,?)', [reference, to, kind, store.now]);
  applicationNotice(store, reference, to, kind);
}
export function intakePlans(store?: Store): Plan[] {
  return store?.config.profile === 'shared-cx33' ? [] : applicationPlans(store?.rehearsalHolds);
}
export function accepting(store: Store, plan: Plan) {
  return intakePlans(store).includes(plan);
}
export function inviteOwner(store: Store, actor: Actor, address: string, plan: Plan, locale: string) {
  check(store.config.operations && actor.portal === 'admin' && actor.roles.includes('sales'), 403);
  check(locale === 'en' || locale === 'tr');
  check(accepting(store, plan), 409);
  const key = recipient(store, address);
  const old = store.db.get<{ id: string; plan: Plan; locale: string; expires: number; accepted: string | null }>(
    'SELECT * FROM admission_owner WHERE recipient=?',
    [key]
  );
  if (old && !old.accepted && old.expires > store.now && accepting(store, old.plan)) {
    check(old.plan === plan && old.locale === locale, 409);
    // The business key permits the first handoff after a drain, never a second submission.
    ownerInvitation(store, old.id, address, locale, plan);
    return old.id;
  }
  store.limit('owner-invitation', actor.id, 20, 15 * minute);
  const id = randomToken(18);
  store.db.run('INSERT OR REPLACE INTO admission_owner VALUES(?,?,?,?,?,?,NULL)', [
    key,
    id,
    actor.id,
    plan,
    locale,
    store.now + day,
  ]);
  notify(store, id, key, 'invite');
  ownerInvitation(store, id, address, locale, plan);
  store.event(actor.id, 'owner_invited', id, 'application');
  return id;
}
// Called only after both proofs have succeeded. An invitation is never a membership.
export function acceptOwner(store: Store, principal: string, address: string, selected: Plan | null, locale: Locale) {
  if (!store.config.operations) return;
  const { db } = store;
  db.transaction(() => {
    check(
      db.get("SELECT 1 FROM principals WHERE id=? AND email=? AND portal='management'", [principal, email(address)]),
      403
    );
    if (
      staffDomain(store, principal) ||
      db.get(
        "SELECT 1 FROM admission_application WHERE owner=? AND state IN ('draft','submitted','changes','preparing')",
        [principal]
      )
    )
      return;
    const pending = db.get<{ id: string; plan: Plan; locale: Locale }>(
      'SELECT id,plan,locale FROM admission_owner WHERE recipient=? AND accepted IS NULL AND expires>?',
      [recipient(store, address), store.now]
    );
    const invitation = pending && accepting(store, pending.plan) ? pending : undefined;
    const plan = invitation?.plan ?? selected;
    if (!plan || !accepting(store, plan)) return;
    if (invitation) db.run('UPDATE admission_owner SET accepted=? WHERE id=?', [principal, invitation.id]);
    else if (pending) db.run('DELETE FROM admission_owner WHERE id=? AND accepted IS NULL', [pending.id]);
    if (!invitation && db.get('SELECT 1 FROM admission_application WHERE owner=?', [principal])) return;
    startApplication(store, principal, plan, invitation?.locale ?? locale, invitation?.id);
  });
}
export function startApplication(store: Store, owner: string, plan: Plan, locale: Locale, origin = 'self') {
  check(!staffDomain(store, owner), 403);
  check(accepting(store, plan), 409);
  const id = 'a' + randomBytes(16).toString('hex');
  const candidate = JSON.stringify(template(id, plan, locale));
  store.db.run(
    `INSERT INTO admission_application(id,owner,origin,locale,plan,offer,state,version,candidate,updated,proof)
 VALUES(?,?,?,?,?,?,'draft',1,?,?,?)`,
    [id, owner, origin, locale, plan, offerRevision, candidate, store.now, 'uf-' + randomToken()]
  );
  store.event(owner, 'application_created', id, 'application');
  return id;
}
