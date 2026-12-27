import { preserveZone } from '../management-ui.ts';
import type { Context } from 'hono';
import { escapeHtml as esc } from '../../web/html.ts';
import { check, confirmAction, day, field, form, hidden, input, link, t, type Actor, type Store } from '../core.ts';
import { accountActive, principal } from '../accounts/sessions.ts';
import { oneLine } from '../publication.ts';
import { transferVersion } from './quotes.ts';
import { type Access } from './sponsor.ts';
import { dispose, type Statement } from './book.ts';

interface Document {
  id: string;
  version: number;
  issued: number;
  accepted: number;
  terms: string;
  state: string;
  totals: string | null;
  start: number | null;
  end: number | null;
  at: number | null;
  assigned: string | null;
  generation: number | null;
  followup: number | null;
  pending: number;
  issue: string | null;
  reason: string | null;
  sequence: number | null;
  actionable: number;
  note: string | null;
}
const filters = {
  all: ['All records', 'Tüm kayıtlar'],
  unpaid: ['Unpaid', 'Ödenmedi'],
  unconfirmed: ['Unconfirmed', 'Doğrulanmadı'],
  disputed: ['Disputed', 'İtirazlı'],
  credited: ['Credited', 'Alacak'],
  refunded: ['Refunded', 'İade edildi'],
  mismatch: ['Settlement difference', 'Mutabakat farkı'],
  pending: ['Pending', 'Bekliyor'],
  balanced: ['Matched', 'Eşleşti'],
  held: ['On hold', 'Beklemede'],
  ending: ['Ends at expiry', 'Süre sonunda biter'],
  review: ['Review', 'İnceleme'],
} as const;
const customerFilters = new Set(['all', 'credited', 'refunded', 'disputed', 'pending', 'ending', 'unpaid', 'held']);
const waiting = 'EXISTS(SELECT 1 FROM finance_event n WHERE n.quote=q.id AND n.version>coalesce(e.version,0))';
const attention = `(x.digest IS NOT NULL OR ${waiting} OR coalesce(json_extract(e.totals,'$.difference'),0)<>0
 OR coalesce(json_extract(e.totals,'$.grace'),0)>0 OR e.state='disputed')`;
export const queueAttention = `EXISTS(SELECT 1 FROM commercial_quote q JOIN quote_acceptance a ON a.quote=q.id
 LEFT JOIN finance_entry e ON e.quote=q.id AND e.version=(SELECT max(version) FROM finance_entry l WHERE l.quote=q.id)
 LEFT JOIN finance_exception x ON x.quote=q.id AND NOT EXISTS(SELECT 1 FROM finance_disposition z WHERE z.digest=x.digest)
 WHERE q.domain=s.domain AND ${attention})`;
function records(store: Store, scope: Access, filter: string, cursor: string, id = '') {
  check(scope.billing || scope.finance, 403);
  check(Object.hasOwn(filters, filter) && /^\d{1,15}\/[\w-]{0,32}$/u.test(cursor));
  const [stamp, after] = cursor.split('/'),
    { domain } = scope.row;
  const params: (string | number)[] = [domain, Number(stamp), after!];
  const conditions: string[] = [];
  if (!scope.finance) {
    check(customerFilters.has(filter), 403);
    conditions.push("coalesce(json_extract(q.scope,'$[1].ownership'),0)=?");
    params.push(transferVersion(store, domain));
  }
  if (id) {
    conditions.push('q.id=?');
    params.push(id);
  }
  if (filter === 'review') conditions.push(attention);
  else if (filter === 'pending') conditions.push(waiting);
  else if (filter === 'credited') conditions.push("json_extract(e.totals,'$.credit')>0");
  else if (filter === 'refunded') conditions.push("json_extract(e.totals,'$.refund')>0");
  else if (filter === 'disputed')
    conditions.push("json_extract(e.totals,'$.dispute')>json_extract(e.totals,'$.reversal')");
  else if (filter === 'mismatch')
    conditions.push("json_extract(e.totals,'$.settled')=1 AND json_extract(e.totals,'$.difference')<>0");
  else if (filter === 'ending') conditions.push("json_extract(e.totals,'$.cancelled')=1");
  else if (filter !== 'all') {
    conditions.push("coalesce(e.state,'pending')=?");
    params.push(filter);
  }
  return store.db.all<Document>(
    `SELECT q.id,q.version,q.issued,a.at accepted,q.terms,coalesce(e.state,'pending') state,e.totals,
 v.start,v.end,e.at,r.actor assigned,r.followup,
 ${waiting} pending,x.digest issue,x.reason,r.seq sequence,r.note,auth.generation,${attention} actionable
 FROM commercial_quote q JOIN quote_acceptance a ON a.quote=q.id
 LEFT JOIN finance_entry e ON e.quote=q.id AND e.version=(SELECT max(version) FROM finance_entry l WHERE l.quote=q.id)
 LEFT JOIN finance_event v ON v.quote=e.quote AND v.version=1
 LEFT JOIN finance_assignment r ON r.seq=(SELECT max(seq) FROM finance_assignment j WHERE j.quote=q.id AND j.version=coalesce(e.version,0))
 LEFT JOIN finance_authority auth ON auth.assignment=r.seq AND r.seq>coalesce((SELECT max(throughAssignment) FROM commercial_restore),0)
 LEFT JOIN finance_exception x ON x.digest=(SELECT i.digest FROM finance_exception i WHERE i.quote=q.id
 AND NOT EXISTS(SELECT 1 FROM finance_disposition z WHERE z.digest=i.digest) ORDER BY i.at,i.digest LIMIT 1)
 WHERE q.domain=? AND (q.issued,q.id)<(?,?) ${conditions.map((x) => 'AND ' + x).join(' ')}
 ORDER BY q.issued DESC,q.id DESC LIMIT 26`,
    params
  );
}
const first = '999999999999999/';
export function receipt(store: Store, scope: Access, id: string) {
  check(/^[\w-]{24}$/u.test(id), 403);
  const record = records(store, scope, 'all', first, id)[0];
  check(record, 403);
  const result = summary(record, scope.row.domain);
  if (!scope.finance || !record.totals) return result;
  const { deposit, debit, fee, difference, settled } = JSON.parse(record.totals) as Statement;
  return { ...result, status: record.state, settlement: { deposit, debit: debit ?? 0, fee, difference, settled } };
}
function publicState(item: Statement) {
  if (item.held) return 'held';
  if (item.grace) return 'unpaid';
  if (item.cancelled) return 'ending';
  if (item.dispute > item.reversal) return 'disputed';
  if (item.refund) return 'refunded';
  if (item.credit) return 'credited';
  return item.settled && item.difference === 0 ? 'balanced' : 'unconfirmed';
}
function summary(doc: Document, domain: string) {
  const terms = JSON.parse(doc.terms);
  const entry = doc.totals ? (JSON.parse(doc.totals) as Statement) : undefined;
  return {
    reference: doc.id,
    domain,
    estimate: terms,
    acknowledged: doc.accepted,
    source: 'synthetic',
    start: doc.start,
    end: doc.end,
    calculated: doc.at,
    scheduledPayment: null,
    pending: Boolean(doc.pending),
    status: entry ? publicState(entry) : null,
    simulation: entry
      ? {
          waived: !!entry.waived,
          capture: entry.capture,
          refund: entry.refund,
          credit: entry.credit,
          dispute: entry.dispute - entry.reversal,
          grace: entry.grace,
          held: entry.held,
          cancelled: entry.cancelled,
        }
      : null,
  };
}
export function money(c: Context, cents: number) {
  return new Intl.NumberFormat(t(c)('en-US', 'tr-TR'), { currency: 'USD', style: 'currency' }).format(cents / 100);
}
function assigned(store: Store, domain: string, doc: Document) {
  if (!doc.followup || doc.followup <= store.now || !doc.assigned) return false;
  const p = principal(store, doc.assigned);
  const current = p && store.person(p.email);
  return !!(
    p?.generation === doc.generation &&
    current?.roles.includes('finance') &&
    current.financeDomains?.includes(domain) &&
    accountActive(store, doc.assigned)
  );
}
function card(c: Context, scope: Access, user: Actor, doc: Document, store: Store, draft?: URLSearchParams) {
  const tr = t(c),
    domain = scope.row.domain;
  const s = summary(doc, domain);
  const item = doc.totals ? (JSON.parse(doc.totals) as Statement) : undefined;
  const line = (title: string, value: string) => '<p>' + esc(title) + ' · ' + esc(value) + '</p>';
  let html =
    '<article aria-labelledby="estimate-' +
    doc.version +
    '"><h3 id="estimate-' +
    doc.version +
    '">' +
    tr('Simulation · Estimate', 'Simülasyon · Tahmin') +
    ' v' +
    doc.version +
    ' · ' +
    money(c, s.estimate.total) +
    '</h3>' +
    line(tr('Acknowledged', 'Onaylandı'), new Date(doc.accepted).toISOString());
  if (item) {
    const status = scope.finance ? doc.state : s.status!;
    html +=
      line(
        tr('Simulation', 'Simülasyon'),
        tr(filters[status as keyof typeof filters][0], filters[status as keyof typeof filters][1])
      ) +
      line(tr('Period', 'Dönem'), new Date(doc.start!).toISOString() + ' – ' + new Date(doc.end!).toISOString()) +
      line(tr('Last confirmed', 'Son doğrulama'), new Date(doc.at!).toISOString()) +
      line(tr('Simulated capture', 'Simüle edilen tahsilat'), money(c, item.capture)) +
      line(tr('Refunds', 'İadeler'), money(c, item.refund)) +
      line(tr('Credits', 'Alacak'), money(c, item.credit)) +
      line(tr('Disputed', 'İtirazlı'), money(c, item.dispute - item.reversal));
    if (item.grace) html += line(tr('Grace deadline', 'Ek süre sonu'), new Date(item.grace).toISOString());
    if (scope.finance)
      html +=
        line(tr('Fees', 'Masraflar'), money(c, item.fee)) +
        line(tr('Deposits', 'Aktarılan'), money(c, item.deposit)) +
        line(tr('Settlement debits', 'Mutabakat kesintileri'), money(c, item.debit ?? 0)) +
        line(tr('Difference', 'Fark'), money(c, item.difference));
  }
  if (doc.pending) html += '<p>' + tr('Awaiting confirmation', 'Doğrulama bekleniyor') + '</p>';
  if (scope.finance && doc.actionable) {
    html += '<p>' + tr('Review required', 'İnceleme gerekiyor') + '</p>';
    const available = !assigned(store, domain, doc);
    if (doc.followup && !available) {
      html +=
        line(tr('Assigned to', 'Sorumlu'), doc.assigned!) +
        line(tr('Next check', 'Sonraki kontrol'), new Date(doc.followup).toISOString()) +
        line(tr('Reference', 'Referans'), doc.note!);
    }
    const blocked = doc.reason === 'inconsistent';
    if (doc.issue)
      html += line(
        tr('Exception', 'İstisna'),
        doc.issue.slice(0, 12) +
          ' · ' +
          (blocked
            ? tr('Invalid movement blocks processing', 'Geçersiz hareket işlemeyi engelliyor')
            : tr('Rejected evidence', 'Reddedilen kayıt'))
      );
    if (available || (doc.issue && doc.assigned === user.id)) {
      const resolution = blocked
        ? tr(
            'Exclude invalid movement without changing amounts',
            'Tutarları değiştirmeden geçersiz hareketi dışla'
          )
        : tr('Acknowledge rejected evidence', 'Reddedilen kaydın incelemesini tamamla');
      const label = available ? tr('Take review for 24 hours', 'İncelemeyi 24 saatliğine üstlen') : resolution;
      html += form(
        c,
        preserveZone(c, '/billing'),
        hidden('domain', domain) +
          hidden('quote', doc.id) +
          hidden('version', item?.version ?? 0) +
          hidden('assignment', doc.sequence ?? 0) +
          hidden('issue', doc.issue ?? '') +
          input(
            'note',
            tr(
              'Internal reference · 3–64 letters A–Z, a–z, digits, dot, underscore or hyphen',
              'Dahili referans · 3–64 karakter, A–Z, a–z, rakam, nokta, alt çizgi veya tire'
            ) +
              ' · v' +
              doc.version,
            draft?.get('quote') === doc.id ? draft.get('note')?.slice(0, 64) : '',
            'minlength="3" maxlength="64" required'
          ) +
          confirmAction(c, label + ' · v' + doc.version, available ? 'review' : 'resolve'),
        user
      );
    }
  }
  return (
    html +
    link(
      c,
      '/billing/statement?domain=' + domain + '&id=' + doc.id,
      tr('Download statement (JSON)', 'Hesap özetini indir (JSON)') + ' · v' + doc.version
    ) +
    '</article>'
  );
}
export function history(c: Context, store: Store, user: Actor, scope: Access, draft?: URLSearchParams) {
  if (!scope.billing && !scope.finance) return '';
  const filter = c.req.query('filter') ?? 'all',
    tr = t(c);
  const rows = records(
    store,
    scope,
    filter,
    c.req.query('before') ?? first,
    draft?.get('action') === 'review' || draft?.get('action') === 'resolve' ? (draft.get('quote') ?? '') : ''
  );
  const path = '/billing?domain=' + scope.row.domain + '&filter=';
  const menu =
    '<details><summary>' +
    tr('Filter estimates and simulations', 'Tahmin ve simülasyonları filtrele') +
    '</summary>' +
    Object.entries(filters)
      .filter(([key]) => scope.finance || customerFilters.has(key))
      .map(([id, label]) => '<p>' + link(c, preserveZone(c, path + id), tr(label[0], label[1])) + '</p>')
      .join('') +
    '</details>';
  const last = rows[24];
  return (
    '<section><h2>' +
    tr('Statement history', 'Hesap geçmişi') +
    '</h2><p>' +
    tr(
      'Simulation only. There are no actual charges or invoices.',
      'Yalnızca simülasyon. Gerçek tahsilat veya fatura yok.'
    ) +
    '</p>' +
    menu +
    (rows.length
      ? rows
          .slice(0, 25)
          .map((r) => card(c, scope, user, r, store, draft))
          .join('')
      : '<p>' + tr('No matching statements.', 'Eşleşen hesap özeti yok.') + '</p>') +
    (last && rows.length > 25
      ? link(
          c,
          preserveZone(c, path + filter + '&before=' + last.issued + '/' + last.id),
          tr('Earlier', 'Daha eski')
        )
      : '') +
    (user.portal === 'management' || user.roles.includes('support')
      ? link(c, '/support', tr('Contact support', 'Destek alın'))
      : '') +
    '</section>'
  );
}
export function review(store: Store, actor: Actor, scope: Access, f: URLSearchParams) {
  check(scope.finance, 403);
  const record = records(store, scope, 'all', first, field(f, 'quote'))[0];
  check(record && record.id === field(f, 'quote'), 403);
  const version = record.totals ? JSON.parse(record.totals).version : 0;
  check(field(f, 'version') === String(version), 409);
  const note = oneLine(field(f, 'note'), 64);
  check(/^[a-zA-Z0-9._-]{3,64}$/u.test(note));
  const { db, now } = store;
  check(record.actionable, 409);
  const sequence = field(f, 'assignment');
  check(field(f, 'issue') === (record.issue ?? ''), 409);
  if (field(f, 'action') === 'resolve') {
    check(
      record.issue &&
        assigned(store, scope.row.domain, record) &&
        record.assigned === actor.id &&
        record.followup &&
        record.followup > now &&
        record.sequence &&
        String(record.sequence) === sequence,
      409
    );
    dispose(store, record.id, record.issue, record.sequence, note);
    store.event(actor.id, 'finance_reviewed', record.issue, 'commerce');
    return;
  }
  if (assigned(store, scope.row.domain, record)) {
    check(record.assigned === actor.id && record.note === note, 409);
    return;
  }
  check(sequence === String(record.sequence ?? 0), 409);
  db.run('INSERT INTO finance_assignment(quote,version,actor,at,followup,note) VALUES(?,?,?,?,?,?)', [
    record.id,
    version,
    actor.id,
    now,
    now + day,
    note,
  ]);
  store.event(
    actor.id,
    record.followup && record.followup > now ? 'finance_reassigned' : 'finance_assigned',
    record.id,
    'commerce'
  );
}
