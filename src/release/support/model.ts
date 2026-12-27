import { policy } from '../../domain/plans.ts';
import { accountActive, currentSession } from '../accounts/sessions.ts';
import { check, day, minute, type Actor, type Store } from '../core.ts';
import type { Plan } from '../../domain/plans.ts';
import { teamRole } from '../team/authority.ts';

export const categories = ['service', 'access', 'billing', 'privacy', 'closure'] as const;
export const states = ['open', 'assigned', 'waiting', 'investigating', 'resolved', 'closed'] as const;
export type Category = (typeof categories)[number];
export type State = (typeof states)[number];
export type Priority = 'normal' | 'urgent';
export type Calendar = `${Plan}-v1`;
export interface Ticket {
  id: string;
  domain: string;
  customer: string;
  page: string | null;
  binding: number | null;
  category: Category;
  subject: string;
  locale: 'en' | 'tr';
  priority: Priority;
  calendar: Calendar;
  state: State;
  version: number;
  publicVersion: number;
  opened: number;
  updated: number;
  due: number;
  resolved: number | null;
  closed: number | null;
  escalated: number | null;
}
export interface Assignment {
  id: number;
  agent: string;
  started: number;
  expires: number;
  generation: number;
  purpose: Category;
}
export interface Entry {
  ordinal: number;
  actor: string;
  body: string;
  at: number;
  action: string;
}
export const inactiveDue = 8640000000000000;
export const transcriptLimit = 500;

export function transcriptRange(total: number, after: number) {
  check(Number.isSafeInteger(after) && after >= 0 && after < total && after % transcriptLimit === 0);
  const end = after + transcriptLimit;
  return { after, next: end < total ? end : null, total };
}

// Synthetic calendar v1. Keep each edition with the case even if the plan changes.
// Business hours are weekdays 09:00–17:00 UTC with no holiday exceptions.
export function target(at: number, calendar: Calendar, priority: Priority) {
  const hours = {
    'launch-v1': policy.launch.responseHours,
    'team-v1': policy.team.responseHours,
    'scale-v1': policy.scale.responseHours,
  };
  let remaining = (hours[calendar] * 60 * minute) / (priority === 'normal' ? 1 : 2);
  let cursor = at;
  while (remaining > 0) {
    const start = Math.floor(cursor / day) * day;
    const weekday = new Date(start).getUTCDay();
    const close = start + 17 * 60 * minute;
    if (weekday === 0 || weekday === 6 || cursor >= close) {
      cursor = start + day;
      continue;
    }
    cursor = Math.max(cursor, start + 9 * 60 * minute);
    const elapsed = Math.min(remaining, close - cursor);
    cursor += elapsed;
    remaining -= elapsed;
  }
  return cursor;
}
// General cases require operational access. Specialist grants stay within their category.
const generalRoles = "('admin','support','publisher','backup','responder','viewer')";
export function customerScope(
  store: Store,
  user: Pick<Actor, 'id' | 'portal'>,
  domain: string,
  category: Category,
  page: string
) {
  check(user.portal === 'management', 403);
  const role = category === 'billing' || category === 'privacy' ? category : undefined;
  if (role) check(teamRole(store, domain, user.id, role, page), 403);
  else
    check(
      teamRole(store, domain, user.id, 'admin', page) ||
        store.db.get(
          `SELECT 1 FROM team_grant WHERE domain=? AND principal=? AND page IN ('',?) AND role IN ${generalRoles}`,
          [domain, user.id, page]
        ),
      403
    );
}
export function authorize(store: Store, user: Actor) {
  check(user.operations && store.config.operations && currentSession(store, user.id, user.sessionId), 401);
  if (user.portal === 'admin') check(store.person(user.email)?.roles.includes('support'), 403);
  else check(user.portal === 'management', 403);
}
export function staffAccess(store: Store, email: string, domain: string, category: Category) {
  const s = store.person(email);
  return (
    !!s?.roles.includes('support') &&
    !!s.supportDomains?.includes(domain) &&
    (category !== 'billing' || (s.roles.includes('finance') && !!s.financeDomains?.includes(domain))) &&
    (category !== 'privacy' || (s.roles.includes('privacy') && !!s.privacyDomains?.includes(domain)))
  );
}
export function ticket(store: Store, user: Actor, id: string) {
  authorize(store, user);
  const r = store.db.get<Ticket>(
    `SELECT c.* FROM support_case c JOIN platform_term t USING(domain)
   WHERE c.id=? AND c.archived IS NULL AND t.retired IS NULL AND (c.page IS NULL OR EXISTS(
     SELECT 1 FROM page_identity i JOIN pages p ON p.id=i.page WHERE i.page=c.page AND i.binding=c.binding
     AND p.domain=c.domain AND p.state='active'))`,
    [id]
  );
  check(r, 403);
  if (user.portal === 'admin') check(staffAccess(store, user.email, r.domain, r.category), 403);
  else {
    check(user.id === r.customer, 403);
    customerScope(store, user, r.domain, r.category, r.page ?? '');
  }
  if (r.state === 'assigned' && !agent(store, r)) r.state = 'open';
  return r;
}
export function agent(store: Store, r: Pick<Ticket, 'id' | 'domain' | 'category'>) {
  const a = store.db.get<Assignment & { email: string }>(
    `SELECT a.*,p.email FROM support_assignment a
 JOIN principals p ON p.id=a.agent JOIN account_state s ON s.principal=a.agent
 WHERE a.ticket=? AND a.ended IS NULL AND a.started<=? AND a.expires>? AND s.generation=a.generation
 AND a.purpose=? AND p.portal='admin'`,
    [r.id, store.now, store.now, r.category]
  );
  if (a && staffAccess(store, a.email, r.domain, r.category) && accountActive(store, a.agent)) return a;
}
export function assigned(store: Store, r: Ticket, user: Actor) {
  const current = agent(store, r);
  check(current?.agent === user.id && user.portal === 'admin', 403);
  return current;
}
export function recipient(store: Store, r: Ticket) {
  return store.hash('support-recipient', JSON.stringify([r.domain, r.id, r.customer, r.version]));
}
export function customerDomains(store: Store, id: string) {
  return store.db
    .all<{ domain: string; page: string; host: string | null; billing: number; privacy: number; general: number }>(
      `WITH scopes AS (
       SELECT p.domain,'' page FROM platforms p JOIN platform_term t USING(domain)
       WHERE owner=? AND retired IS NULL
       UNION SELECT g.domain,g.page FROM team_grant g JOIN platform_term t USING(domain)
       WHERE g.principal=? AND t.retired IS NULL
     )
     SELECT s.domain,s.page,p.host,
       (EXISTS(SELECT 1 FROM platforms WHERE domain=s.domain AND owner=?) OR
        EXISTS(SELECT 1 FROM team_grant WHERE domain=s.domain AND principal=? AND page IN('',s.page) AND role IN ${generalRoles})) general,
       EXISTS(SELECT 1 FROM team_grant WHERE domain=s.domain AND principal=? AND page IN('',s.page) AND role='billing') billing,
       EXISTS(SELECT 1 FROM team_grant WHERE domain=s.domain AND principal=? AND page IN('',s.page) AND role='privacy') privacy
     FROM scopes s LEFT JOIN pages p ON p.domain=s.domain AND p.id=s.page AND p.state='active'
     WHERE s.page='' OR p.id IS NOT NULL ORDER BY s.domain,s.page LIMIT 100`,
      [id, id, id, id, id, id]
    )
    .filter((d) => d.general || d.billing || d.privacy);
}

interface Filter {
  state: string;
  reference: string;
  after: string;
  domain: string;
}
export interface Summary {
  id: string;
  subject: string | null;
  domain: string;
  opened: number;
  due: number;
  state: State;
  version: number;
  category: Category;
  locale: string;
  priority: Priority;
  assignee: string | null;
  assigneeName?: string;
  escalated: number | null;
  notice: number | null;
  publicVersion: number;
  resolved: number | null;
  closed: number | null;
}
export function list(store: Store, user: Actor, f: Filter) {
  authorize(store, user);
  const staff = user.portal === 'admin';
  const person = staff ? store.person(user.email) : undefined;
  const [due, key] = f.after ? f.after.split('.') : ['0', ''];
  check(!f.after || /^\d{1,16}\.[\w-]{24}$/u.test(f.after));
  check(Number.isSafeInteger(Number(due)));
  check(!f.reference || /^[\w-]{1,24}$/u.test(f.reference));
  check(!f.state || f.state === 'overdue' || (staff && f.state === 'escalated') || states.includes(f.state as State));
  const filter = staff
    ? `c.domain IN (SELECT value FROM json_each(?)) AND (c.category<>'billing' OR c.domain IN (SELECT value FROM json_each(?)))
   AND (c.category<>'privacy' OR c.domain IN (SELECT value FROM json_each(?)))`
    : `c.customer=? AND ((c.category NOT IN('privacy','billing') AND p.owner=c.customer)
   OR EXISTS (SELECT 1 FROM team_grant g WHERE g.domain=c.domain AND g.principal=c.customer
    AND (g.page='' OR g.page=c.page) AND ((c.category NOT IN('privacy','billing') AND g.role IN ${generalRoles}) OR g.role=c.category)))`;
  const params: (string|number)[] = staff
    ? [
        JSON.stringify(person?.supportDomains ?? []),
        JSON.stringify(person?.roles.includes('finance') ? (person.financeDomains ?? []) : []),
        JSON.stringify(person?.roles.includes('privacy') ? (person.privacyDomains ?? []) : []),
      ]
    : [user.id];
  if (f.domain) params.push(f.domain);
  if (f.reference) params.push(f.reference, f.reference);
  if (f.state && f.state !== 'escalated') params.push(f.state === 'overdue' ? store.now : f.state);
  params.push(Number(due), key!);
  const status = "CASE WHEN c.state='assigned' AND a.agent IS NULL THEN 'open' ELSE c.state END";
  // Apply the same live authority as ticket() before filtering and taking the cursor page.
  const rows = store.db.all<Summary & { assigneeEmail: string | null }>(
    `SELECT c.id,c.domain,c.opened,c.due,${status} state,c.category,c.locale,c.priority,
  ${staff ? 'NULL' : 'c.subject'} subject,
  c.publicVersion,c.resolved,c.closed,${staff ? 'c.version' : 'c.publicVersion'} version,
  ${staff ? 'a.agent' : 'NULL'} assignee, ${staff ? 'c.escalated' : 'NULL'} escalated,
  ${staff ? '(SELECT email FROM principals WHERE id=a.agent)' : 'NULL'} assigneeEmail,
  ${staff ? 'NULL' : '(SELECT n.at FROM support_notice n WHERE n.ticket=c.id AND n.recipient=c.customer ORDER BY n.ordinal DESC LIMIT 1)'} notice
 FROM support_case c JOIN platforms p USING(domain) JOIN platform_term t USING(domain)
 LEFT JOIN support_assignment a ON a.ticket=c.id AND a.ended IS NULL AND a.expires>?
  AND a.id=support_assignment_id(a.ticket,c.domain,c.category)
 WHERE c.archived IS NULL AND t.retired IS NULL AND ${filter}
  AND (c.page IS NULL OR EXISTS(SELECT 1 FROM page_identity i JOIN pages q ON q.id=i.page
    WHERE i.page=c.page AND i.binding=c.binding AND q.domain=c.domain AND q.state='active'))
  ${f.domain ? 'AND c.domain=?' : ''}
  ${f.reference ? 'AND substr(c.id,1,length(?))=?' : ''}
  ${f.state === 'overdue' ? 'AND c.due<=?' : f.state === 'escalated' ? 'AND c.escalated IS NOT NULL' : f.state ? 'AND ' + status + '=?' : ''}
  AND (c.due,c.id)>(?,?) ORDER BY c.due,c.id LIMIT 26`,
    [store.now, ...params]
  );
  return rows.map(({ assigneeEmail, ...row }) => {
    if (assigneeEmail) row.assigneeName = store.person(assigneeEmail)?.name;
    return row;
  });
}

export function transcript(store: Store, r: Ticket, user: Actor, after = 0, limit = 26) {
  r = ticket(store, user, r.id);
  if (user.portal === 'admin') assigned(store, r, user);
  return store.db
    .all<Entry>('SELECT * FROM support_message WHERE ticket=? AND ordinal>? ORDER BY ordinal LIMIT ?', [
      r.id,
      after,
      limit,
    ])
    .map((m) => ({
      ordinal: m.ordinal,
      at: m.at,
      author: m.actor === r.customer ? 'customer' : 'support',
      action: m.action,
      body: store.open('support/message/' + r.id + '/' + m.ordinal, m.body),
    }));
}
export function notes(store: Store, r: Ticket, user: Actor, before: number) {
  r = ticket(store, user, r.id);
  assigned(store, r, user);
  return store.db
    .all<{ revision: number; kind: string; body: string; at: number }>(
      `SELECT revision,kind,body,at FROM support_note
   WHERE ticket=? AND revision<? ORDER BY revision DESC LIMIT 26`,
      [r.id, before]
    )
    .map((row) => ({
      ...row,
      body: store.open('support/note/' + r.id + '/' + row.revision, row.body),
    }));
}
