import { supportNotice } from '../hodeconnect/operations.ts';
import { randomToken, sha256Hex } from '../../lib/crypto.ts';
import { accountActive, freshActor, freshUntil } from '../accounts/sessions.ts';
import { check, clean, field, minute, type Actor, type Store } from '../core.ts';
import { platform } from '../team/authority.ts';
import {
  agent,
  assigned,
  authorize,
  categories,
  customerScope,
  inactiveDue,
  recipient,
  staffAccess,
  target,
  ticket,
  transcript,
  transcriptLimit,
  transcriptRange,
  type Category,
  type Priority,
  type State,
  type Ticket,
} from './model.ts';

interface Open {
  action: 'open';
  domain: string;
  page: string;
  category: Category;
  locale: 'en' | 'tr';
  priority: Priority;
  subject: string;
  message: string;
  contact: string;
  proof: string;
}
type Interaction =
  | { action: 'claim'; purpose: string }
  | { action: 'release' }
  | { action: 'export'; after: number }
  | { action: 'handoff'; target: string }
  | { action: 'download'; grant: string; after: number }
  | { action: 'note' | 'escalate'; note: string }
  | { action: 'reply' | 'reopen' | 'wait' | 'investigate' | 'resolve' | 'close'; message: string; audience: string };
type Command = Open | ({ id: string; version: number } & Interaction);
type Reply = Extract<Interaction, { message: string }>;
function decode(f: URLSearchParams): Command {
  const keys = new Set(['operation', 'csrf']);
  function read(key: string) {
    keys.add(key);
    return field(f, key);
  }
  const text = (key: string) => clean(read(key).replaceAll('\r\n', '\n'), 3000);
  const action = read('action');
  function parse(): Command {
    if (action === 'open') {
      // Keep forms issued before the combined topic selector usable. The
      // command still checks the actual scope and category on every write.
      const [topic, domain, page, ...extra] = f.has('topic')
        ? read('topic').split('/')
        : [read('category'), ...read('scope').split('/')];
      const category = topic as Category,
        priority = read('priority'),
        locale = read('locale');
      check(
        categories.includes(category) &&
          (priority === 'normal' || priority === 'urgent') &&
          (locale === 'en' || locale === 'tr')
      );
      check(domain && page !== undefined && !extra.length);
      return {
        action,
        domain,
        page,
        category,
        locale,
        priority,
        subject: clean(read('subject'), 100),
        message: text('message'),
        contact: read('contact'),
        proof: read('proof'),
      };
    }
    const common = { id: read('id'), version: Number(read('version')) };
    check(/^[\w-]{24}$/u.test(common.id) && Number.isSafeInteger(common.version) && common.version > 0);
    switch (action) {
      case 'claim':
        return { ...common, action, purpose: read('purpose') };
      case 'export':
        return { ...common, action, after: Number(read('exportAfter')) };
      case 'release':
        return { ...common, action };
      case 'handoff':
        return { ...common, action, target: read('target') };
      case 'download':
        return { ...common, action, grant: read('grant'), after: Number(read('exportAfter')) };
      case 'escalate':
      case 'note':
        return { ...common, action, note: text('note') };
      case 'reply':
      case 'reopen':
      case 'wait':
      case 'investigate':
      case 'resolve':
      case 'close':
        return { ...common, action, message: text('message'), audience: read('audience') };
      default:
        check(false, 400);
    }
  }
  const command = parse();
  for (const k of f.keys()) check(keys.has(k), 400);
  return command;
}
function append(store: Store, id: string, actor: string, ordinal: number, action: string, message: string) {
  store.db.run('INSERT INTO support_message VALUES(?,?,?,?,?,?)', [
    id,
    ordinal,
    actor,
    action,
    store.seal('support/message/' + id + '/' + ordinal, message),
    store.now,
  ]);
}
function create(store: Store, user: Actor, x: Open) {
  const { db, now } = store;
  const { plan } = platform(store, x.domain);
  customerScope(store, user, x.domain, x.category, x.page);
  const binding = x.page
    ? db.get<{ binding: number }>(
        `SELECT binding FROM pages p JOIN page_identity i ON i.page=p.id
 WHERE p.domain=? AND p.id=? AND p.state='active'`,
        [x.domain, x.page]
      )?.binding
    : null;
  check(binding !== undefined, 403);
  const id = randomToken(18);
  if (x.contact || x.proof) {
    freshActor(store, user);
    const contact = db.get<{ body: string }>(
      `SELECT body FROM contacts c JOIN support_link l ON c.id=l.contact
    WHERE l.contact=? AND l.proof=? AND l.consumed IS NULL AND l.expires>? AND c.closed IS NULL`,
      [x.contact, store.hash('support-link/' + x.contact, x.proof), now]
    );
    check(contact && JSON.parse(store.open('contact/' + x.contact, contact.body)).to === user.email, 403);
    db.run('UPDATE support_link SET consumed=?,ticket=? WHERE contact=?', [now, id, x.contact]);
  }
  const calendar = `${plan}-v1` as const;
  db.run(
    `INSERT INTO support_case(id,domain,customer,page,binding,category,locale,subject,priority,calendar,state,
  version,publicVersion,opened,updated,due) VALUES(?,?,?,?,?,?,?,?,?,?,'open',1,1,?,?,?)`,
    [
      id,
      x.domain,
      user.id,
      x.page || null,
      binding,
      x.category,
      x.locale,
      store.seal('support/subject/' + id, x.subject),
      x.priority,
      calendar,
      now,
      now,
      target(now, calendar, x.priority),
    ]
  );
  append(store, id, user.id, 1, 'open', x.message);
  return id;
}
function changeAssignment(
  store: Store,
  user: Actor,
  r: Ticket,
  x: Extract<Interaction, { action: 'claim' | 'handoff' | 'release' }>
) {
  check(user.portal === 'admin', 403);
  const { db, now } = store;
  if (x.action === 'claim') check(x.purpose === r.category && !agent(store, r), 409);
  if (x.action !== 'release') freshActor(store, user);
  db.run('UPDATE support_assignment SET ended=min(?,expires) WHERE ticket=? AND ended IS NULL', [now, r.id]);
  if (x.action !== 'release') {
    const id = x.action === 'handoff' ? x.target : user.id;
    const p = db.get<{ generation: number; email: string }>(
      `SELECT generation,email FROM account_state a
   JOIN principals p ON p.id=a.principal WHERE p.id=? AND p.portal='admin'`,
      [id]
    );
    check(
      (x.action !== 'handoff' || id !== user.id) &&
        p &&
        accountActive(store, id) &&
        staffAccess(store, p.email, r.domain, r.category),
      403
    );
    db.run(`INSERT INTO support_assignment(ticket,agent,purpose,generation,started,expires) VALUES(?,?,?,?,?,?)`, [
      r.id,
      id,
      r.category,
      p.generation,
      now,
      now + 30 * minute,
    ]);
  }
  db.run(
    `UPDATE support_case SET version=version+1,
  state=CASE WHEN state IN ('open','assigned') THEN ? ELSE state END WHERE id=?`,
    [x.action === 'release' ? 'open' : 'assigned', r.id]
  );
}
function respond(store: Store, user: Actor, r: Ticket, x: Reply) {
  const { db, now } = store;
  const staff = user.portal === 'admin';
  const finished = r.state === 'resolved' || r.state === 'closed';
  let state: State;
  if (staff) {
    check(x.audience === recipient(store, r) && x.action !== 'reopen', 403);
    check(x.action === 'close' ? r.state === 'resolved' : !finished, 409);
    state = (
      {
        reply: 'assigned',
        wait: 'waiting',
        investigate: 'investigating',
        resolve: 'resolved',
        close: 'closed',
      } as const
    )[x.action];
  } else {
    check(!x.audience && (x.action === 'reply' || x.action === 'reopen'), 403);
    check(finished === (x.action === 'reopen'), 409);
    state = agent(store, r) ? 'assigned' : 'open';
  }
  const due = target(now, r.calendar, r.priority);
  const next =
    state === 'waiting' || state === 'resolved' || state === 'closed'
      ? inactiveDue
      : staff
        ? due
        : Math.min(due, r.due);
  const ordinal = r.publicVersion + 1;
  append(store, r.id, user.id, ordinal, x.action, x.message);
  db.run(
    `UPDATE support_case SET version=version+1,publicVersion=?,state=?,updated=?,due=?,resolved=?,closed=? WHERE id=?`,
    [
      ordinal,
      state,
      now,
      next,
      state === 'closed' ? r.resolved : state === 'resolved' ? now : null,
      state === 'closed' ? now : null,
      r.id,
    ]
  );
  if (staff) {
    db.run('INSERT INTO support_notice VALUES(?,?,?,?)', [r.id, ordinal, r.customer, now]);
    supportNotice(store, r, ordinal);
  }
}
function exportCase(store: Store, user: Actor, r: Ticket, after: number, grant?: string) {
  check(user.portal === 'management' && r.customer === user.id, 403);
  freshActor(store, user);
  const { db } = store;
  const range = transcriptRange(r.publicVersion, after);
  const multiple = range.total > transcriptLimit;
  const last = range.next ?? range.total;
  const messages = transcript(store, r, user, after, transcriptLimit);
  check(messages.length === last - after, 409);
  const data = JSON.stringify({
    reference: r.id,
    domain: r.domain,
    category: r.category,
    subject: store.open('support/subject/' + r.id, r.subject),
    ...(multiple ? { range } : {}),
    messages,
  });
  const digest = sha256Hex(data);
  if (grant === undefined) {
    db.run('INSERT INTO support_export VALUES(?,?,?,?,?,?,?,?,NULL)', [
      randomToken(18),
      r.id,
      user.id,
      user.sessionId!,
      r.publicVersion,
      after,
      digest,
      freshUntil(store, user),
    ]);
    return;
  }
  const redeemed = store.now;
  const row = db.get(
    `UPDATE support_export SET redeemed=? WHERE id=? AND ticket=? AND actor=? AND session=? AND
   version=? AND afterOrdinal=? AND digest=? AND expires>? AND redeemed IS NULL RETURNING id`,
    [redeemed, grant, r.id, user.id, user.sessionId!, r.publicVersion, after, digest, redeemed]
  );
  check(row, 403);
  const suffix = multiple ? '-' + (after + 1) + '-' + last : '';
  return { content: data, filename: 'case-' + r.id + suffix + '.json' };
}
function apply(store: Store, user: Actor, r: Ticket, x: Interaction) {
  switch (x.action) {
    case 'claim':
    case 'handoff':
    case 'release':
      changeAssignment(store, user, r, x);
      break;
    case 'note':
    case 'escalate': {
      check(user.portal === 'admin', 403);
      const revision = r.version + 1;
      store.db.run('INSERT INTO support_note VALUES(?,?,?,?,?,?)', [
        r.id,
        revision,
        user.id,
        x.action,
        store.seal('support/note/' + r.id + '/' + revision, x.note),
        store.now,
      ]);
      store.db.run('UPDATE support_case SET version=?,escalated=? WHERE id=?', [
        revision,
        x.action === 'escalate' ? store.now : r.escalated,
        r.id,
      ]);
      break;
    }
    case 'export':
    case 'download':
      return exportCase(store, user, r, x.after, x.action === 'download' ? x.grant : undefined);
    default:
      respond(store, user, r, x);
  }
}
export function supportAction(store: Store, user: Actor, fields: URLSearchParams) {
  const operation = field(fields, 'operation');
  check(/^[\w-]{24}$/u.test(operation));
  const x = decode(fields);
  const exportAfter = x.action === 'export' ? x.after : undefined;
  const digest = store.hash('support-command', JSON.stringify(x));
  return store.db.transaction(() => {
    authorize(store, user);
    const { db } = store;
    const prior = db.get<{ ticket: string; digest: string }>(
      'SELECT ticket,digest FROM support_command WHERE actor=? AND operation=?',
      [user.id, operation]
    );
    if (prior) {
      check(x.action !== 'download' && prior.digest === digest, 409);
      const r = ticket(store, user, prior.ticket);
      if (user.portal === 'admin') assigned(store, r, user);
      return { id: r.id, data: undefined, exportAfter };
    }
    let id: string, data: ReturnType<typeof exportCase>;
    if (x.action === 'open') id = create(store, user, x);
    else {
      const r = ticket(store, user, x.id);
      if (user.portal === 'admin' && x.action !== 'claim') assigned(store, r, user);
      check(x.version === (user.portal === 'admin' ? r.version : r.publicVersion), 409);
      data = apply(store, user, r, x);
      id = r.id;
    }
    db.run('INSERT INTO support_command VALUES(?,?,?,?,?,?)', [user.id, operation, digest, id, x.action, store.now]);
    store.event(user.id, 'support_' + x.action, id, 'support', 'support');
    return { id: x.action === 'release' || x.action === 'handoff' ? '' : id, data, exportAfter };
  });
}
