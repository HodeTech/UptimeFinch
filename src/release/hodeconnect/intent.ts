import { randomToken } from '../../lib/crypto.ts';
import { PLANS } from '../../domain/plans.ts';
import { check, day, email, minute, type Store } from '../core.ts';
import { localAllowed } from '../accounts/sessions.ts';
import {
  contracts,
  locale,
  sender,
  validateVariables,
  type Locale,
  type Profile,
  type Variables,
} from './catalog.ts';
import type { Term } from '../operations/deadlines.ts';

type Authority =
  | { kind: 'accounts'; digest: string; portal: string; credential?: string }
  | { kind: 'alerts'; credential: string; id: number; generation: number; state: string; slot: number }
  | { kind: 'billing'; domain: string; version: number; owner: string; end: number; plan: string };

export interface Job {
  id: string;
  scope: string;
  business: string;
  recipient: string;
  series: string;
  purpose: Profile;
  created: number;
  expires: number;
  due: number;
  authority: string;
  payload: string;
  state: string;
  attempts: number;
  firstTry: number | null;
  uncertain: number;
  lookup: number;
  lease: number;
  epoch: number;
  cancel: number;
  message: string | null;
  revision: number;
  reason: string | null;
}
export function registerFeed(store: Store, scope: string) {
  store.db.run('INSERT OR IGNORE INTO hc_feed(scope) VALUES(?)', [scope]);
}
export function blocked(store: Store, scope: string, recipient: string) {
  return !!store.db.get('SELECT 1 FROM hc_stop WHERE scope=? AND recipient=?', [scope, recipient]);
}
export function enqueue(
  store: Store,
  to: string,
  language: Locale,
  subject: string,
  business: string,
  authority: Authority,
  variables: Variables,
  deadline: number
) {
  const profile = authority.kind;
  const route = store.config.hodeConnect?.[profile];
  if (!route || route.mode !== 'send' || store.onHold()) return;
  const now = store.now;
  const { key, version, minutes } = contracts[profile];
  const expires = Math.floor(Math.min(deadline, now + minutes * minute) / 1000) * 1000;
  if (expires <= now + 5000) return;
  check(store.db.raw.isTransaction && email(to) === to);
  if (
    !route.scope.endsWith('/production') &&
    !/@(?:[a-z0-9-]+\.)*(?:example\.(?:org|com|net)|test|invalid)$/u.test(to)
  )
    return;
  const recipient = store.hash('hc-recipient', to);
  registerFeed(store, route.scope);
  if (
    blocked(store, route.scope, recipient) ||
    !store.db.get("SELECT 1 FROM hc_feed WHERE scope=? AND phase='live'", [route.scope])
  )
    return;
  validateVariables(profile, variables);
  const id = randomToken(24);
  const series = store.hash('hc-series', JSON.stringify([profile, recipient, subject]));
  const stamp = store.hash('hc-business', JSON.stringify([series, business]));
  const body = JSON.stringify({
    channel: 'email',
    sender: { ...sender(route, profile), ...(route.address ? { address: route.address } : {}) },
    to: { address: to },
    template: { key, version, locale: language, content: route.content, variables },
    reference: id,
    expiresAt: new Date(expires).toISOString().replace('.000Z', 'Z'),
  });
  const sealed = store.seal('hc-body/' + id, JSON.stringify({ key: randomToken(24), body }));
  const auth = store.seal('hc-auth/' + id, JSON.stringify(authority));
  const inserted = store.db.run(
    `INSERT INTO hc_outbox(id,scope,purpose,business,recipient,series,created,expires,due,authority,payload)
 VALUES(?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(business) DO NOTHING`,
    [id, route.scope, profile, stamp, recipient, series, now, expires, now, auth, sealed]
  );
  if (!inserted.changes) return;
  // A new incident state or sign-in challenge supersedes the older handoff even during I/O.
  store.db.run(
    `UPDATE hc_outbox SET cancel=1,due=? WHERE series=? AND id<>?
 AND state IN ('pending','scheduled','queued','retry_wait','dispatching','unknown')`,
    [now, series, id]
  );
  return id;
}
export function signIn(
  store: Store,
  digest: string,
  portal: string,
  to: string,
  code: string,
  lang: 'en' | 'tr',
  expires: number
) {
  const staff = store.person(to);
  return enqueue(
    store,
    to,
    locale(lang),
    portal,
    digest,
    { kind: 'accounts', digest, portal, credential: staff && store.credential(staff) },
    { code, validMinutes: 10 },
    expires
  );
}
export function renewal(store: Store, row: Term, milestone: number) {
  if (store.config.hodeConnect?.billing?.mode !== 'send') return;
  const user = store.db.get<{ email: string; locale: 'en' | 'tr' }>(
    `SELECT p.email,a.locale FROM principals p JOIN admission_workspace w ON w.owner=p.id
 JOIN admission_application a ON a.id=w.application WHERE w.domain=? AND p.id=? AND p.portal='management' AND a.state='ready'`,
    [row.domain, row.owner]
  );
  if (!user || !['en', 'tr'].includes(user.locale)) return;
  return enqueue(
    store,
    user.email,
    locale(user.locale),
    row.domain,
    'days/' + milestone,
    {
      kind: 'billing',
      domain: row.domain,
      version: row.version,
      owner: row.owner,
      end: row.until,
      plan: row.plan,
    },
    {
      plan: PLANS[row.plan].name,
      renewalDate: new Date(row.until).toISOString().slice(0, 10),
      accountPage: 'billing',
    },
    row.until - (milestone === 7 ? 3 : milestone === 3 ? 1 : 0) * day
  );
}
export function impact(
  store: Store,
  id: number,
  generation: number,
  state: 'degraded' | 'down' | 'recovered',
  slot: number
) {
  if (store.config.hodeConnect?.alerts?.mode !== 'send') return;
  const item = store.db.get<{ domain: string; page: string; binding: number; key: string; series: string }>(
    `SELECT i.*,p.domain FROM investigation i
 JOIN pages p ON p.id=i.page WHERE i.id=? AND i.generation=? AND i.symptom='impact'`,
    [id, generation]
  );
  if (!item) return;
  const subject = JSON.stringify([item.page, item.binding, item.key, item.series]);
  for (const person of store.config.staff) {
    if (
      !person.alertLocale ||
      !person.roles.includes('operations') ||
      !person.monitorDomains?.includes(item.domain)
    )
      continue;
    const credential = store.credential(person);
    const monitor =
      (person.alertLocale === 'tr' ? 'Hizmet ' : 'Service ') + store.hash('hc-service', subject).slice(0, 10);
    const incidentId = id + '-' + generation;
    enqueue(
      store,
      person.email,
      locale(person.alertLocale),
      subject,
      incidentId + '-' + slot + '-' + state,
      { kind: 'alerts', id, generation, state, credential, slot },
      { monitor, state, incidentId },
      state === 'recovered' ? store.now + 15 * minute : slot + 15 * minute
    );
  }
}
export function eligible(store: Store, job: Job) {
  const a = JSON.parse(store.open('hc-auth/' + job.id, job.authority)) as Authority;
  const { db, now } = store;
  if (job.cancel || a.kind !== job.purpose || blocked(store, job.scope, job.recipient)) return false;
  const matches = (to: string) => store.hash('hc-recipient', to) === job.recipient;
  if (a.kind === 'accounts') {
    const c = db.get<{ email: string; principal: string | null }>(
      `SELECT c.email,p.id principal FROM challenges c
   LEFT JOIN principals p ON p.email=c.email AND p.portal=c.portal
   WHERE c.digest=? AND c.portal=? AND c.expires>? AND c.digits=6 AND c.attempts<5 AND c.proof<>''
   AND c.enrollment IS NULL AND c.register=0 AND c.ticket<>'recovery'`,
      [a.digest, a.portal, now]
    );
    if (!c || !matches(c.email) || (c.principal && !localAllowed(store, c.principal))) return false;
    const staff = store.person(c.email);
    return a.portal === 'admin' ? !!staff && store.credential(staff) === a.credential : !!c.principal && !staff;
  }
  if (a.kind === 'billing') {
    const user = db.get<{ email: string }>(
      `SELECT u.email FROM platforms p JOIN platform_term t USING(domain)
   JOIN principals u ON u.id=p.owner JOIN account_state s ON s.principal=u.id JOIN admission_workspace w USING(domain)
   WHERE p.domain=? AND p.owner=? AND w.owner=p.owner AND u.portal='management' AND s.status='active' AND t.retired IS NULL
   AND t.version=? AND p.plan=? AND p.until=? AND p.until>? AND EXISTS(SELECT 1 FROM admission_period a WHERE a.domain=p.domain AND a.deadline=p.until)
   AND NOT EXISTS(SELECT 1 FROM sponsorship WHERE domain=p.domain)
   AND NOT EXISTS(SELECT 1 FROM grants g JOIN promotions b ON b.id=g.promotion WHERE g.domain=p.domain AND b.kind='days')`,
      [a.domain, a.owner, a.version, a.plan, a.end, now]
    );
    return !!user && matches(user.email);
  }
  const item = db.get<{ domain: string }>(
    `SELECT p.domain FROM investigation i
 JOIN page_identity b USING(page,binding) JOIN pages p ON p.id=i.page JOIN platforms t ON t.domain=p.domain AND t.owner=p.owner
 JOIN source_registration r ON r.page=i.page AND r.binding=i.binding AND r.key=i.key AND r.series=i.series
 JOIN service v ON v.page=i.page AND v.publicKey=i.key
 JOIN symptom s ON s.page=i.page AND s.binding=i.binding AND s.key=i.key AND s.series=i.series
 WHERE i.id=? AND i.generation=? AND i.symptom='impact' AND p.state='active' AND t.until>?
 AND r.starts<=? AND (r.ends IS NULL OR r.ends>?) AND r.suspended=0 AND v.retiredAt IS NULL
 AND ((?='recovered' AND i.disposition='recovered' AND s.clean>=3 AND NOT EXISTS(
   SELECT 1 FROM investigation j WHERE j.page=i.page AND j.binding=i.binding AND j.key=i.key AND j.symptom='impact' AND j.id>i.id))
 OR (i.closed IS NULL AND json_extract(i.impact,'$.state')=? AND i.lastSlot=s.slot AND s.slot>=?))`,
    [a.id, a.generation, now, now, now, a.state, a.state, a.slot]
  );
  return (
    !!item &&
    store.config.staff.some(
      (s) =>
        s.alertLocale &&
        matches(s.email) &&
        store.credential(s) === a.credential &&
        s.roles.includes('operations') &&
        s.monitorDomains?.includes(item.domain)
    )
  );
}
