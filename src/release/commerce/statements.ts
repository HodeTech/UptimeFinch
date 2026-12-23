import type { Context } from 'hono';
import { escapeHtml as esc } from '../../web/html.ts';
import { check, confirmAction, day, field, form, hidden, input, link, t, type Actor, type Store } from '../core.ts';
import { oneLine } from '../publication.ts';
import { transferVersion } from './quotes.ts';
import { type Access } from './sponsor.ts';
import type { Statement } from './book.ts';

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
  followup: number | null;
  pending: number;
  exceptions: number;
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
function records(store: Store, scope: Access, filter: string, cursor: string, id = '') {
  check(scope.billing || scope.finance, 403);
  check(Object.hasOwn(filters, filter) && /^\d{1,15}\/[\w-]{0,32}$/u.test(cursor));
  const [stamp, after] = cursor.split('/'),
    { domain } = scope.row;
  const params: (string | number)[] = [domain, Number(stamp), after!];
  const conditions: string[] = [];
  if (!scope.finance) {
    check(filter === 'all', 403);
    conditions.push("json_extract(q.scope,'$[1].ownership')=?");
    params.push(transferVersion(store, domain));
  }
  if (id) {
    conditions.push('q.id=?');
    params.push(id);
  }
  if (filter === 'review') conditions.push('EXISTS(SELECT 1 FROM finance_exception x WHERE x.quote=q.id)');
  else if (filter !== 'all') {
    conditions.push("coalesce(e.state,'pending')=?");
    params.push(filter);
  }
  return store.db.all<Document>(
    `SELECT q.id,q.version,q.issued,a.at accepted,q.terms,coalesce(e.state,'pending') state,e.totals,
 v.start,v.end,e.at,r.actor assigned,r.followup,
 EXISTS(SELECT 1 FROM finance_event n WHERE n.quote=q.id AND n.version>coalesce(e.version,0)) pending,
 EXISTS(SELECT 1 FROM finance_exception x WHERE x.quote=q.id) exceptions
 FROM commercial_quote q JOIN quote_acceptance a ON a.quote=q.id
 LEFT JOIN finance_entry e ON e.quote=q.id AND e.version=(SELECT max(version) FROM finance_entry l WHERE l.quote=q.id)
 LEFT JOIN finance_event v ON v.quote=e.quote AND v.version=e.version
 LEFT JOIN finance_review r ON r.quote=q.id AND r.version=coalesce(e.version,0)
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
  return summary(record, scope.row.domain);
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
    simulation: entry
      ? {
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
function card(c: Context, scope: Access, user: Actor, doc: Document) {
  const tr = t(c),
    domain = scope.row.domain;
  const s = summary(doc, domain);
  const item = doc.totals ? (JSON.parse(doc.totals) as Statement) : undefined;
  const line = (title: string, value: string) => '<p>' + esc(title) + ' · ' + esc(value) + '</p>';
  let html =
    '<article><h3>' +
    tr('Estimate', 'Tahmin') +
    ' v' +
    doc.version +
    ' · ' +
    money(c, s.estimate.total) +
    '</h3>' +
    line(tr('Acknowledged', 'Onaylandı'), new Date(doc.accepted).toISOString());
  if (item) {
    const status = scope.finance
      ? doc.state
      : item.held
        ? 'held'
        : item.grace
          ? 'unpaid'
          : item.cancelled
            ? 'ending'
            : item.dispute > item.reversal
              ? 'disputed'
              : item.refund
                ? 'refunded'
                : item.credit
                  ? 'credited'
                  : 'balanced';
    html +=
      line(
        tr('Simulation', 'Simülasyon'),
        tr(filters[status as keyof typeof filters][0], filters[status as keyof typeof filters][1])
      ) +
      line(tr('Period', 'Dönem'), new Date(doc.start!).toISOString() + ' – ' + new Date(doc.end!).toISOString()) +
      line(tr('Last confirmed', 'Son doğrulama'), new Date(doc.at!).toISOString()) +
      line(tr('Captured', 'Tahsil edilen'), money(c, item.capture)) +
      line(tr('Refunds', 'İadeler'), money(c, item.refund)) +
      line(tr('Credits', 'Alacak'), money(c, item.credit)) +
      line(tr('Disputed', 'İtirazlı'), money(c, item.dispute - item.reversal));
    if (item.grace) html += line(tr('Grace deadline', 'Ek süre sonu'), new Date(item.grace).toISOString());
    if (scope.finance)
      html +=
        line(tr('Fees', 'Masraflar'), money(c, item.fee)) +
        line(tr('Deposits', 'Aktarılan'), money(c, item.deposit)) +
        line(tr('Difference', 'Fark'), money(c, item.difference));
  }
  if (doc.pending) html += '<p>' + tr('Awaiting confirmation', 'Doğrulama bekleniyor') + '</p>';
  if (scope.finance && (doc.exceptions || doc.pending || item?.difference || item?.grace)) {
    html += '<p>' + tr('Review required', 'İnceleme gerekiyor') + '</p>';
    if (doc.followup)
      html += line(tr('Assigned · next check', 'Atandı · sonraki kontrol'), new Date(doc.followup).toISOString());
    else
      html += form(
        c,
        '/billing',
        hidden('domain', domain) +
          hidden('quote', doc.id) +
          hidden('version', item?.version ?? 0) +
          input(
            'note',
            tr('Internal reconciliation reference', 'Dahili mutabakat referansı'),
            '',
            'maxlength="64" required'
          ) +
          confirmAction(c, tr('Take review for 24 hours', 'İncelemeyi 24 saatliğine üstlen'), 'review'),
        user
      );
  }
  return (
    html +
    link(
      c,
      '/billing/statement?domain=' + domain + '&id=' + doc.id,
      tr('Download statement (JSON)', 'Hesap özetini indir (JSON)')
    ) +
    '</article>'
  );
}
export function history(c: Context, store: Store, user: Actor, scope: Access) {
  if (!scope.billing && !scope.finance) return '';
  const filter = c.req.query('filter') ?? 'all',
    tr = t(c);
  const rows = records(store, scope, filter, c.req.query('before') ?? first);
  const path = '/billing?domain=' + scope.row.domain + '&filter=';
  const menu = scope.finance
    ? '<details><summary>' +
      tr('Filter estimates and simulations', 'Tahmin ve simülasyonları filtrele') +
      '</summary>' +
      Object.entries(filters)
        .map(([id, label]) => '<p>' + link(c, path + id, tr(label[0], label[1])) + '</p>')
        .join('') +
      '</details>'
    : '';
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
          .map((r) => card(c, scope, user, r))
          .join('')
      : '<p>' + tr('No matching statements.', 'Eşleşen hesap özeti yok.') + '</p>') +
    (last && rows.length > 25
      ? link(c, path + filter + '&before=' + last.issued + '/' + last.id, tr('Earlier', 'Daha eski'))
      : '') +
    link(c, '/support', tr('Contact support', 'Destek alın')) +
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
  const existing = db.get<{ actor: string; note: string }>(
    'SELECT actor,note FROM finance_review WHERE quote=? AND version=?',
    [record.id, version]
  );
  if (existing) {
    check(existing.actor === actor.id && existing.note === note, 409);
    return;
  }
  db.run('INSERT INTO finance_review VALUES(?,?,?,?,?,?)', [record.id, version, actor.id, now, now + day, note]);
  store.event(actor.id, 'finance_assigned', record.id);
}
