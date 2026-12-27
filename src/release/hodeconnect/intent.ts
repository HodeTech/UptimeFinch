import { randomToken } from '../../lib/crypto.ts';
import { PLANS } from '../../domain/plans.ts';
import { check, day, email, mailbox, minute, type Store } from '../core.ts';
import { activeStaff, operationAllowed, type OperationAuthority } from './operations.ts';
import { render, edition, classification, type Variables, type CodeKind } from './content.ts';
import { canRecover } from '../accounts/recovery.ts';
import { accepting } from '../admissions/entry.ts';
import { liveDisplay, dependencyDeadlines } from '../monitoring/history.ts';
import { registrations } from '../monitoring/sources-policy.ts';
import {
  EVIDENCE_TTL_MS,
  WATERMARK_TTL_MS,
  hasFreshRecovery,
  freshnessEvidenceAt,
} from '../../domain/m1/expiry.ts';
import { accountActive, localAllowed } from '../accounts/sessions.ts';
import { contracts, locale, type Locale, type Profile } from './catalog.ts';
import type { Term } from '../operations/deadlines.ts';

type Authority =
  | OperationAuthority
  | { kind: 'accounts'; digest: string; portal: string; credential?: string; codeKind: CodeKind }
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
  authority: string | null;
  keyHash: string;
  intentKey: string | null;
  policyRevision: number;
  locale: Locale;
  edition: string;
  classified: number;
  checks: number;
  cancelCheck: number;
  result: string | null;
  submission: string | null;
  admitted: number | null;
  api: number;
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
  updated: number | null;
  everDelivered: number;
  reason: string | null;
}
export function registerFeed(store: Store, scope: string) {
  store.db.run('INSERT OR IGNORE INTO hc_feed(scope) VALUES(?)', [scope]);
}
export function registerProfile(store: Store, scope: string, purpose: Profile) {
  registerFeed(store, scope);
  // A v24 scope may have only synthetic drops or no surviving jobs. Inherit
  // its counters once when the configuration still identifies a sole owner.
  const members = Object.values(store.config.hodeConnect ?? {}).filter((r) => r.scope === scope);
  const inherit = members.length === 1 && store.config.hodeConnect?.[purpose]?.scope === scope;
  store.db.run(`INSERT OR IGNORE INTO hc_profile(scope,purpose,writeRetry,writeFailures,writeFault,
      acceptedTotal,deliveredTotal,syntheticDrops)
    SELECT scope,?,writeRetry,writeFailures,writeFault,
      CASE WHEN seed THEN acceptedTotal ELSE 0 END,
      CASE WHEN seed THEN deliveredTotal ELSE 0 END,
      CASE WHEN seed THEN syntheticDrops ELSE 0 END
    FROM (SELECT f.*, ? AND NOT EXISTS (SELECT 1 FROM hc_profile p WHERE p.scope=f.scope) seed
      FROM hc_feed f WHERE f.scope=?)`, [purpose, Number(inherit), scope]);
}
export function blocked(store: Store, scope: string, recipient: string) {
  return !!store.db.get(
    "SELECT 1 FROM hc_stop WHERE recipient=? AND (scope=? OR reason IN ('complained','suppressed'))",
    [recipient, scope]
  );
}
export function allowedAddress(store: Store, scope: string, to: string, profile: Profile) {
  if (scope.endsWith('/production') || /@(?:[a-z0-9-]+\.)*(?:example\.(?:org|com|net)|test|invalid)$/u.test(to))
    return true;
  registerProfile(store, scope, profile);
  store.db.run('UPDATE hc_profile SET syntheticDrops=syntheticDrops+1 WHERE scope=? AND purpose=?', [scope, profile]);
  store.db.run('UPDATE hc_feed SET syntheticDrops=syntheticDrops+1 WHERE scope=?', [scope]);
  return false;
}
interface MailIntent {
  to: string;
  language: Locale;
  subject: string;
  business: string;
  authority: Authority;
  variables: Variables;
  deadline: number;
}

export function enqueue(store: Store, intent: MailIntent) {
  const { to, language, subject, business, authority, variables, deadline } = intent;
  const profile = authority.kind;
  const route = store.config.hodeConnect?.[profile];
  if (route?.mode !== 'send' || store.onHold()) return;
  const now = store.now;
  const { minutes } = contracts[profile];
  const expires = Math.floor(Math.min(deadline, now + minutes * minute) / 1000) * 1000;
  if (expires <= now + 5000) return;
  check(store.db.raw.isTransaction && email(to) === to);
  if (!allowedAddress(store, route.scope, to, profile)) return;
  const recipient = store.hash('hc-recipient', to);
  registerProfile(store, route.scope, profile);
  if (blocked(store, route.scope, recipient)) return;
  const key = randomToken(24);
  const id = randomToken(24);
  const series = store.hash('hc-series', JSON.stringify([profile, recipient, subject]));
  const stamp = store.hash('hc-business', JSON.stringify([series, business]));
  const classified = route.classify?.includes(variables.kind) ?? false;
  const body = JSON.stringify({
    sender: { profile, address: route.address },
    to: [{ address: to }],
    content: render(language, variables),
    ...(classified && {
      classification: classification(variables.kind),
    }),
    reference: id,
    expiresAt: new Date(expires).toISOString().replace('.000Z', 'Z'),
  });
  const sealed = store.seal('hc-body/' + id, JSON.stringify({ key, body }));
  const auth = store.seal('hc-auth/' + id, JSON.stringify(authority));
  const inserted = store.db.run(
    `INSERT INTO hc_outbox(id,scope,purpose,business,recipient,series,created,expires,due,authority,payload,api,keyHash,intentKey,edition,classified,locale,policyRevision,related)
 VALUES(?,?,?,?,?,?,?,?,?,?,?,2,?,?,?,?,?,?,?) ON CONFLICT(business) DO NOTHING`,
    [
      id,
      route.scope,
      profile,
      stamp,
      recipient,
      series,
      now,
      expires,
      now,
      auth,
      sealed,
      store.hash('hc-key', key),
      store.seal('hc-key/' + id, key),
      edition(variables.kind),
      Number(classified),
      language,
      route.policyRevision,
      authority.kind === 'operations' && authority.event === 'staff-inquiry'
        ? store.hash('hc-inquiry', authority.ref)
        : null,
    ]
  );
  if (!inserted.changes) {
    // A cutover must not repeat a business action accepted in a different provider namespace.
    if (store.db.get('SELECT 1 FROM hc_outbox WHERE business=? AND scope<>?', [stamp, route.scope]))
      store.db.run("UPDATE hc_feed SET phase='held',version=version+1 WHERE scope=?", [route.scope]);
    return;
  }
  // A new incident state or sign-in challenge supersedes the older handoff even during I/O.
  store.db.run(
    `UPDATE hc_outbox SET cancel=1,due=? WHERE series=? AND id<>?
 AND state IN ('pending','scheduled','queued','retry_wait','dispatching','unknown')`,
    [now, series, id]
  );
  return id;
}
interface AccessCode {
  digest: string;
  portal: string;
  to: string;
  code: string;
  lang: 'en' | 'tr';
  expires: number;
  codeKind: CodeKind;
}

export function signIn(store: Store, challenge: AccessCode) {
  const { digest, portal, to, code, lang, codeKind } = challenge;
  let expires = challenge.expires;
  const staff = store.person(to);
  if (codeKind === 'recover-access') {
    const recovery = store.db.get<{ expires: number }>(
      `SELECT r.expires FROM account_recovery r JOIN principals p ON r.principal=p.id
      JOIN account_state s ON s.principal=p.id AND r.generation=s.generation WHERE p.email=? AND p.portal=?`,
      [to, portal]
    );
    if (!recovery) return;
    expires = Math.min(expires, recovery.expires);
  }
  return enqueue(store, {
    to,
    language: locale(lang),
    subject: portal,
    business: digest,
    authority: { kind: 'accounts', digest, portal, codeKind, credential: staff && store.credential(staff) },
    variables: { kind: codeKind, code },
    deadline: expires,
  });
}
const renewalMilestones = new Map([[7, 3], [3, 1]]);
export function renewal(store: Store, row: Term, milestone: number) {
  if (store.config.hodeConnect?.billing?.mode !== 'send') return;
  const user = store.db.get<{ email: string; locale: 'en' | 'tr' }>(
    `SELECT p.email,a.locale FROM principals p JOIN admission_workspace w ON w.owner=p.id
 JOIN admission_application a ON a.id=w.application WHERE w.domain=? AND p.id=? AND p.portal='management' AND a.state='ready'`,
    [row.domain, row.owner]
  );
  if (!user || !['en', 'tr'].includes(user.locale)) return;
  const nextMilestone = renewalMilestones.get(milestone) ?? 0;
  return enqueue(store, {
    to: user.email,
    language: locale(user.locale),
    subject: row.domain,
    business: 'days/' + row.until + '/' + milestone,
    authority: {
      kind: 'billing',
      domain: row.domain,
      version: row.version,
      owner: row.owner,
      end: row.until,
      plan: row.plan,
    },
    variables: {
      plan: PLANS[row.plan].name,
      renewalDate: new Date(row.until).toISOString().slice(0, 10),
      kind: 'renewal-reminder',
    },
    deadline: row.until - nextMilestone * day,
  });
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
      !activeStaff(store, person.email) ||
      !person.roles.includes('operations') ||
      !person.monitorDomains?.includes(item.domain)
    )
      continue;
    const credential = store.credential(person);
    const monitor =
      (person.alertLocale === 'tr' ? 'Hizmet ' : 'Service ') + store.hash('hc-service', subject).slice(0, 10);
    const incidentId = id + '-' + generation;
    enqueue(store, {
      to: person.email,
      language: locale(person.alertLocale),
      subject,
      business: incidentId + '-' + slot + '-' + state,
      authority: { kind: 'alerts', id, generation, state, credential, slot },
      variables: { kind: 'monitor-change', monitor, state, incidentId },
      deadline: state === 'recovered' ? store.now + 15 * minute : slot + 15 * minute,
    });
  }
}
type Matches = (to: string) => boolean;

function registrationAllowed(store: Store, to: string, plan: Term['plan']) {
  return accepting(store, plan) && (store.config.operations || !!store.config.customers?.some((u) => u.email === to));
}
type AccountAuthority = Extract<Authority, { kind: 'accounts' }>;
function pendingChallenge(store: Store, a: AccountAuthority, now: number) {
  return store.db.get<{
    email: string;
    principal: string | null;
    register: number;
    ticket: string;
    plan: Term['plan'];
  }>(
    `SELECT c.email,c.register,c.ticket,c.plan,p.id principal FROM challenges c
  LEFT JOIN principals p ON p.email=c.email AND p.portal=c.portal
  WHERE c.digest=? AND c.portal=? AND c.expires>? AND c.digits=? AND c.attempts<5 AND c.proof<>''
  AND c.enrollment IS NULL`,
    [a.digest, a.portal, now, a.codeKind === 'sign-in-code' ? 6 : 8]
  );
}
function accountAllowed(store: Store, a: AccountAuthority, matches: Matches, now: number) {
  const c = pendingChallenge(store, a, now);
  if (!c || !matches(c.email)) return false;
  if (a.portal === 'management' && store.config.staff.some((s) => mailbox(s.email) === mailbox(c.email)))
    return false;
  const staff = store.person(c.email);
  if (a.portal === 'admin' && (!staff || store.credential(staff) !== a.credential)) return false;
  if (a.codeKind === 'recover-access')
    return (
      !!store.config.operations && c.ticket === 'recovery' && !!c.principal && canRecover(store, c.principal)
    );
  if (c.ticket === 'recovery' || (c.principal && !localAllowed(store, c.principal))) return false;
  if (a.codeKind === 'verify-account')
    return !!c.register && !staff && registrationAllowed(store, c.email, c.plan);
  if (c.register) return false;
  return a.portal === 'admin' || (!!c.principal && !staff);
}
function billingAllowed(store: Store, a: Extract<Authority, { kind: 'billing' }>, matches: Matches, now: number) {
  const { db } = store;
  const user = db.get<{ email: string }>(
    `SELECT u.email FROM platforms p JOIN platform_term t USING(domain)
  JOIN principals u ON u.id=p.owner JOIN account_state s ON s.principal=u.id JOIN admission_workspace w USING(domain)
  WHERE p.domain=? AND p.owner=? AND w.owner=p.owner AND u.portal='management' AND s.status='active' AND t.retired IS NULL
  AND t.version=? AND p.plan=? AND p.until=? AND p.until>? AND EXISTS(SELECT 1 FROM admission_period a WHERE a.domain=p.domain AND a.deadline=p.until)
  AND NOT EXISTS(SELECT 1 FROM sponsorship WHERE domain=p.domain)
  AND NOT EXISTS(SELECT 1 FROM grants g JOIN promotions b ON b.id=g.promotion WHERE g.domain=p.domain AND b.kind='days')`,
    [a.domain, a.owner, a.version, a.plan, a.end, now]
  );
  return !!user && accountActive(store, a.owner) && matches(user.email);
}
type AlertAuthority = Extract<Authority, { kind: 'alerts' }>;
function alertAllowed(store: Store, a: AlertAuthority, matches: Matches, now: number, language: Locale) {
  const { db } = store;
  const item = db.get<{
    domain: string;
    page: string;
    binding: number;
    slot: number;
    key: string;
    series: string;
    evidence: number | null;
  }>(
    `SELECT p.domain,i.page,i.binding,i.key,i.series,s.slot,s.evidence FROM investigation i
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
  if (!item || !currentImpact(store, item, a, now)) return false;
  return store.config.staff.some(
    (s) =>
      s.alertLocale &&
      matches(s.email) &&
      activeStaff(store, s.email) &&
      locale(s.alertLocale) === language &&
      store.credential(s) === a.credential &&
      s.roles.includes('operations') &&
      s.monitorDomains?.includes(item.domain)
  );
}

function currentImpact(
  store: Store,
  item: { page: string; binding: number; key: string; slot: number; series: string },
  a: AlertAuthority,
  now: number
) {
  const recomputed = new Map<string, string>();
  const live = liveDisplay(store, item.page, item.binding, now, undefined, recomputed);
  if (recomputed.has(item.key) && recomputed.get(item.key) !== (a.state === 'recovered' ? 'operational' : a.state))
    return false;
  const current = live.items.find((i) => i.key === item.key);
  if (
    !current ||
    current.state === 'unknown' ||
    live.watermark !== item.slot + minute ||
    live.watermark > now ||
    live.watermark + WATERMARK_TTL_MS <= now
  )
    return false;
  const evidence = freshnessEvidenceAt(current);
  if (evidence === null || evidence > now || evidence + EVIDENCE_TTL_MS <= now) return false;
  const sources = registrations(store, item.page, item.binding, item.slot);
  if (
    !sources.some((r) => r.key === item.key && r.source.series === item.series) ||
    now >= (dependencyDeadlines(sources, live.items).get(item.key) ?? Infinity)
  )
    return false;
  if (a.state !== 'recovered') return current.state !== 'operational';
  return hasFreshRecovery(
    {
      state: current.state,
      watermark: live.watermark,
      last_at: current.evidenceAt,
      clean_streak: current.cleanStreak,
    },
    now
  );
}
export function eligible(store: Store, job: Job) {
  if (job.cancel || job.api !== 2 || !job.authority || blocked(store, job.scope, job.recipient)) return false;
  const a = JSON.parse(store.open('hc-auth/' + job.id, job.authority)) as Authority;
  const { now } = store;
  if (a.kind !== job.purpose) return false;
  const matches = (to: string) => store.hash('hc-recipient', to) === job.recipient;
  if (a.kind === 'operations') {
    const invited =
      a.event === 'owner-invite' && job.payload
        ? JSON.parse(JSON.parse(store.open('hc-body/' + job.id, job.payload)).body).to[0].address
        : undefined;
    return operationAllowed(store, a, matches, invited);
  }
  if (a.kind === 'accounts') return accountAllowed(store, a, matches, now);
  if (a.kind === 'billing') return billingAllowed(store, a, matches, now);
  return alertAllowed(store, a, matches, now, job.locale);
}
