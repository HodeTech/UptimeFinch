import { transferWindow } from './reservations.ts';
import { randomBytes } from 'node:crypto';
import { estimate, PLANS, type Plan } from '../../domain/plans.ts';
import { safeEqualText } from '../../lib/crypto.ts';
import { check, field, minute, type Actor, type Store } from '../core.ts';
import { freshActor } from '../accounts/sessions.ts';
import { checkCampaign, type Campaign } from '../promotions.ts';
import { accepting, type Application } from './entry.ts';

export type Order = {
  application: string;
  version: number;
  owner: string;
  domain: string;
  plan: Plan;
  revision: string;
  currency: 'USD';
  base: number;
  percent: number;
  total: number;
  promotion: string | null;
  reference: string;
  method: 'waived' | 'transfer';
  created: number;
  seal: string;
  confirmed: number | null;
};

export function order(store: Store, id: string) {
  return store.db.get<Order>(
    'SELECT o.*,s.confirmed FROM admission_order o LEFT JOIN admission_settlement s USING(application) WHERE o.application=?',
    [id]
  );
}
export function cleared(store: Store, a: Application) {
  return !!store.db.get('SELECT 1 FROM admission_cleared WHERE application=? AND version=?', [a.id, a.version]);
}
export function scopeMatches(o: Order, d: { domain: string; plan: Plan }) {
  return o.domain === d.domain && o.plan === d.plan;
}

export function discount(store: Store, user: Actor, a: Application, code: string) {
  check(!order(store, a.id) && a.state === 'draft' && a.digest, 409);
  const { db, now } = store;
  if (!code) {
    if (db.run('DELETE FROM admission_discount WHERE application=?', [a.id]).changes)
      store.event(user.id, 'coupon_removed', a.id, 'application', 'application');
    return;
  }
  check(accepting(store, a.plan), 409);
  check(code.length <= 64 && code.trim().length > 0);
  const p = db.get<Campaign>('SELECT * FROM promotions WHERE digest=?', [store.hash('code', code.trim())]);
  check(p?.kind === 'percent');
  checkCampaign(store, user, p, a.plan, '', a.id);
  const current = db.get<{ expires: number }>('SELECT expires FROM admission_discount WHERE application=?', [a.id]);
  const expires = Math.min(p.ends, now + 5 * minute, current && current.expires > now ? current.expires : Infinity);
  store.event(user.id, 'coupon_applied', a.id, 'application', 'application');
  db.run('INSERT OR REPLACE INTO admission_discount VALUES(?,?,?,?,?)', [a.id, a.version, p.id, user.id, expires]);
}
export function checkout(store: Store, user: Actor, a: Application) {
  const existing = order(store, a.id);
  const held = store.db.get<Campaign & { expires: number }>(
    `SELECT p.*,d.expires FROM admission_discount d JOIN promotions p ON p.id=d.promotion
     WHERE application=? AND version=? AND principal=?`,
    [a.id, a.version, user.id]
  );
  const expired = !!held && (held.expires <= store.now || held.revoked !== null);
  const offer = estimate(a.plan, held?.amount ?? 0, a.plan === 'scale' ? PLANS.scale.monthlyCents : undefined);
  const terms = existing ?? offer;
  const stamp = store.hash(
    'checkout-v1',
    JSON.stringify([
      user.csrf,
      a.id,
      a.version,
      a.digest,
      a.owner,
      a.domain,
      a.plan,
      terms.revision,
      terms.base,
      terms.total,
      terms.percent,
      held?.id,
      held?.expires,
      existing?.reference,
    ])
  );
  return { existing, held, expired, terms, stamp };
}
export function placeOrder(store: Store, user: Actor, a: Application, f: URLSearchParams) {
  const { existing, held, expired, terms, stamp } = checkout(store, user, a);
  check(field(f, 'consent') === 'yes' && safeEqualText(stamp, field(f, 'checkout')) && !expired, 409);
  if (existing) {
    check(!existing.total || existing.confirmed !== null || store.now < existing.created + transferWindow, 409);
    check(scopeMatches(existing, a) && existing.owner === user.id, 409);
    return;
  }
  check(accepting(store, a.plan), 409);
  if (held) checkCampaign(store, user, held, a.plan, '', a.id);
  const fields = [
    a.id,
    a.version,
    a.owner,
    a.domain,
    a.plan,
    terms.revision,
    terms.currency,
    terms.base,
    terms.percent,
    terms.total,
    held?.id ?? null,
    'UF' + randomBytes(8).toString('hex').toUpperCase(),
    terms.total ? 'transfer' : 'waived',
    store.now,
  ];
  store.db.run('INSERT INTO admission_order VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)', [
    ...fields,
    store.hash('admission-order', JSON.stringify([a.digest, ...fields])),
  ]);
  store.db.run('DELETE FROM admission_discount WHERE application=?', [a.id]);
  store.event(user.id, terms.total ? 'transfer_requested' : 'coupon_accepted', a.id, 'application', 'application');
}

// Customer team administrators and general staff portal access confer no authority here.
export function transferScope(store: Store, user: Actor) {
  const person = store.person(user.email);
  const has = (role: 'admin' | 'finance') =>
    user.portal === 'admin' && user.roles.includes(role) && person?.roles.includes(role);
  return { admin: !!has('admin'), domains: has('finance') ? (person?.financeDomains ?? []) : [] };
}
export function transferOrder(store: Store, user: Actor, a: Application) {
  const scope = transferScope(store, user);
  check(scope.admin || scope.domains.includes(a.domain), 403);
  const o = order(store, a.id);
  check(o && o.method === 'transfer' && scopeMatches(o, a), 409);
  return o;
}
export function confirmTransfer(store: Store, user: Actor, a: Application, f: URLSearchParams) {
  freshActor(store, user);
  const o = transferOrder(store, user, a);
  check(
    a.state === 'submitted' &&
      String(a.version) === field(f, 'version') &&
      field(f, 'reference') === o.reference &&
      o.confirmed === null && store.now < o.created + transferWindow,
    409
  );
  const amount = field(f, 'amount').trim().replace(',', '.');
  const [whole, fraction = ''] = amount.split('.');
  const bankId = field(f, 'movement').trim().toUpperCase();
  check(
    field(f, 'verified') === 'yes' &&
      /^\d{1,7}(?:\.\d{1,2})?$/u.test(amount) &&
      Number(whole) * 100 + Number(fraction.padEnd(2, '0')) === o.total &&
      /^[A-Z0-9][A-Z0-9./_-]{3,63}$/u.test(bankId) &&
      bankId !== o.reference
  );
  const movement = store.hash('transfer-movement', bankId);
  check(!store.db.get('SELECT 1 FROM admission_settlement WHERE movement=?', [movement]), 409);
  const duty = transferScope(store, user).admin ? 'admin' : 'finance';
  const fields = [a.id, user.id, duty, movement, o.total, store.now];
  store.db.run('INSERT INTO admission_settlement VALUES(?,?,?,?,?,?,?)', [
    ...fields,
    store.hash('admission-settlement', JSON.stringify([o.seal, ...fields])),
  ]);
  store.db.run('UPDATE admission_application SET updated=? WHERE id=?', [store.now, a.id]);
  store.event(user.id, 'transfer_confirmed', a.id, 'application', 'application');
  return a.id;
}

// One prepaid calendar month after the trial, clamped to the last UTC day of the target month.
export function monthEnd(start: number) {
  const date = new Date(start);
  const day = date.getUTCDate();
  date.setUTCMonth(date.getUTCMonth() + 2, 0);
  date.setUTCDate(Math.min(day, date.getUTCDate()));
  return date.getTime();
}
