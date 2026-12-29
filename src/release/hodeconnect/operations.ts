import { staffDomain } from '../accounts/enterprise.ts';
import { accountActive, localAllowed } from '../accounts/sessions.ts';
import { accepting } from '../admissions/entry.ts';
import { reviewAvailable, type Request } from '../team/commands.ts';
import { customerScope, type Ticket } from '../support/model.ts';
import { AppError } from '../../lib/errors.ts';
import { email, day, minute, mailbox, type Duty, type Store } from '../core.ts';
import { locale } from './catalog.ts';
import { enqueue } from './intent.ts';
import type { Operation } from './content.ts';

export type OperationAuthority = {
  kind: 'operations';
  event: Operation;
  ref: string;
  subject: string;
  actor: string;
  version?: number;
  legacy?: boolean;
  plan?: string;
  invited?: string;
};
export function activeStaff(store: Store, to: string) {
  const p = store.db.get<{ id: string }>("SELECT id FROM principals WHERE portal='admin' AND email=?", [to]);
  // Roster membership can bootstrap sign-in. Operational notices need a verified account too.
  return !!store.person(to) && !!p && accountActive(store, p.id);
}

export function operationsMailEnabled(store: Store) {
  return store.config.hodeConnect?.operations?.mode === 'send';
}

function send(
  store: Store,
  a: OperationAuthority,
  lang: 'en' | 'tr',
  address?: string,
  expires = store.now + day
) {
  if (!operationsMailEnabled(store)) return;
  const to =
    address ??
    store.db.get<{ email: string }>("SELECT email FROM principals WHERE id=? AND portal='management'", [a.actor])
      ?.email;
  if (!to || !operationAllowed(store, a, (recipient) => recipient === to, to)) return;
  enqueue(store, {
    to,
    language: locale(lang),
    subject: a.subject,
    business: a.ref,
    authority: a,
    variables: a.event === 'owner-invite' ? { kind: a.event, plan: a.plan! } : { kind: a.event },
    deadline: expires,
  });
}

export function inquiry(store: Store, id: string, to: string) {
  const person = store.person(to);
  if (person)
    send(
      store,
      {
        kind: 'operations',
        event: 'staff-inquiry',
        ref: id,
        subject: 'contact/' + id,
        actor: store.credential(person),
      },
      person.alertLocale ?? 'en',
      to
    );
}
export function pageDecision(store: Store, id: string, version: number, owner: string, lang: 'en' | 'tr') {
  send(
    store,
    {
      kind: 'operations',
      event: 'application-decision',
      legacy: true,
      ref: id + '/' + version,
      subject: id,
      version,
      actor: owner,
    },
    lang
  );
}
export function ownerInvitation(store: Store, id: string, to: string, lang: 'en' | 'tr', plan: string) {
  const address = email(to);
  send(
    store,
    {
      kind: 'operations',
      event: 'owner-invite',
      ref: id,
      subject: 'owner-invite',
      plan,
      invited: address,
      actor: store.hash('owner-invitation', address),
    },
    lang,
    address
  );
}
function applicationEvent(kind: string): Operation {
  if (kind === 'submitted') return 'application-received';
  if (kind === 'ready') return 'workspace-ready';
  return 'application-decision';
}
export function applicationNotice(store: Store, ref: string, owner: string, kind: string) {
  if (!store.config.hodeConnect?.operations || kind === 'invite') return;
  const id = ref.split('/')[0]!;
  const row = store.db.get<{ locale: 'en' | 'tr' }>(
    'SELECT locale FROM admission_application WHERE id=? AND owner=?',
    [id, owner]
  );
  if (row)
    send(
      store,
      {
        kind: 'operations',
        event: applicationEvent(kind),
        ref,
        subject: id,
        actor: owner,
      },
      row.locale
    );
}
export function supportNotice(store: Store, r: Ticket, version: number) {
  send(
    store,
    {
      kind: 'operations',
      event: 'support-reply',
      ref: r.id + '/' + version,
      subject: r.id,
      actor: r.customer,
      version,
    },
    r.locale
  );
}
function language(store: Store, id: string) {
  return (
    store.db.get<{ locale: 'en' | 'tr' }>(
      'SELECT locale FROM admission_application WHERE owner=? ORDER BY updated DESC LIMIT 1',
      [id]
    )?.locale ?? 'en'
  );
}
export function teamInvitation(store: Store, id: string) {
  if (!store.config.hodeConnect?.operations) return;
  const r = store.db.get<Request>(
    "SELECT * FROM team_request WHERE id=? AND purpose='invite' AND state='pending'",
    [id]
  );
  if (r)
    send(
      store,
      {
        kind: 'operations',
        event: 'team-invite',
        ref: r.id + '/' + r.generation,
        subject: r.id,
        actor: r.target,
        version: r.generation,
      },
      language(store, r.target),
      undefined,
      Math.min(
        r.expires,
        store.db.get<{ at: number }>('SELECT min(at) at FROM team_vote WHERE request=? AND generation=?', [
          r.id,
          r.generation,
        ])!.at +
          15 * minute
      )
    );
}
export function termChange(store: Store, domain: string, ref: string, owner: string, version: number) {
  if (store.config.hodeConnect?.operations)
    send(
      store,
      { kind: 'operations', event: 'term-correction', ref, subject: domain, actor: owner, version },
      language(store, owner)
    );
}
function ownerInviteAllowed(store: Store, a: OperationAuthority, matches: (to: string) => boolean, invited?: string) {
  const { db, now } = store;
  const address = a.invited ?? invited;
  if (
    !address ||
    !matches(address) ||
    store.hash('owner-invitation', address) !== a.actor ||
    store.config.staff.some((s) => mailbox(s.email) === mailbox(address))
  )
    return false;
  const existing = db.get<{ id: string }>("SELECT id FROM principals WHERE email=? AND portal='management'", [
    address,
  ]);
  if (
    existing &&
    (!localAllowed(store, existing.id) ||
      staffDomain(store, existing.id) ||
      db.get(
        "SELECT 1 FROM admission_application WHERE owner=? AND state IN ('draft','submitted','changes','preparing')",
        [existing.id]
      ))
  )
    return false;
  const row = db.get<{ plan: Parameters<typeof accepting>[1]; issuer: string }>(
    'SELECT plan,issuer FROM admission_owner WHERE recipient=? AND id=? AND accepted IS NULL AND expires>?',
    [a.actor, a.ref, now]
  );
  return (
    !!row &&
    row.plan === a.plan &&
    accepting(store, row.plan) &&
    accountActive(store, row.issuer) &&
    store.config.staff.some(
      (s) =>
        s.roles.includes('sales') &&
        db.get("SELECT 1 FROM principals WHERE id=? AND email=? AND portal='admin'", [row.issuer, s.email])
    )
  );
}
function supportReplyAllowed(store: Store, a: OperationAuthority) {
  const { db } = store;
  const r = db.get<Ticket>(
    `SELECT c.* FROM support_case c JOIN platform_term t USING(domain) WHERE c.id=? AND c.customer=? AND c.publicVersion=? AND c.archived IS NULL AND t.retired IS NULL AND
  (c.page IS NULL OR EXISTS(SELECT 1 FROM page_identity i JOIN pages p ON p.id=i.page WHERE i.page=c.page AND i.binding=c.binding AND p.domain=c.domain AND p.state='active'))`,
    [a.subject, a.actor, a.version!]
  );
  if (!r) return false;
  try {
    customerScope(store, { portal: 'management', id: a.actor }, r.domain, r.category, r.page ?? '');
    return true;
  } catch (err) {
    if (err instanceof AppError && err.status === 403) return false;
    throw err;
  }
}
export function operationAllowed(
  store: Store,
  a: OperationAuthority,
  matches: (to: string) => boolean,
  invited?: string
) {
  const { db, now } = store;
  if (a.event === 'staff-inquiry') {
    const ticket = db.get<{ role: Duty }>('SELECT role FROM contacts WHERE id=? AND closed IS NULL', [a.ref]);
    return (
      !!ticket &&
      store.config.staff.some(
        (p) =>
          p.roles.includes(ticket.role) &&
          matches(p.email) &&
          activeStaff(store, p.email) &&
          store.credential(p) === a.actor
      )
    );
  }
  if (!store.config.operations && !a.legacy) return false;
  if (a.event === 'owner-invite') return ownerInviteAllowed(store, a, matches, invited);
  const owner = db.get<{ email: string }>("SELECT email FROM principals WHERE id=? AND portal='management'", [
    a.actor,
  ]);
  if (!owner || !matches(owner.email) || !accountActive(store, a.actor)) return false;
  if (a.legacy)
    return !!db.get(
      "SELECT 1 FROM pages WHERE owner=? AND id=? AND decision=? AND state IN ('active','changes')",
      [a.actor, a.subject, a.version!]
    );
  switch (a.event) {
    case 'team-invite': {
      const r = db.get<Request>(
        "SELECT * FROM team_request WHERE id=? AND generation=? AND target=? AND purpose='invite' AND state='pending' AND expires>?",
        [a.subject, a.version!, a.actor, now]
      );
      return !!r && reviewAvailable(store, r);
    }
    case 'term-correction':
      return !!db.get(
        'SELECT 1 FROM term_notice n JOIN platforms p USING(domain,owner) JOIN platform_term t USING(domain,version) WHERE n.domain=? AND n.reference=? AND n.version=? AND n.owner=? AND t.retired IS NULL',
        [a.subject, a.ref, a.version!, a.actor]
      );
    case 'support-reply':
      return supportReplyAllowed(store, a);
    default: {
      if (
        a.event === 'workspace-ready' &&
        !db.get(
          `SELECT 1 FROM admission_workspace w JOIN platforms p USING(domain,owner)
       JOIN platform_term t USING(domain) WHERE w.id=? AND w.owner=? AND t.retired IS NULL AND w.ready<=? AND p.until>?`,
          [a.subject, a.actor, now, now]
        )
      )
        return false;
      const [, v, state] = a.ref.split('/');
      return !!db.get('SELECT 1 FROM admission_application WHERE id=? AND owner=? AND version=? AND state=?', [
        a.subject,
        a.actor,
        Number(v),
        state === 'approved' ? 'preparing' : state!,
      ]);
    }
  }
}
