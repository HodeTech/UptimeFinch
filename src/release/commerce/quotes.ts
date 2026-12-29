import type { Context } from 'hono';
import { estimate, PLANS, maxQuoteCents } from '../../domain/plans.ts';
import { randomToken } from '../../lib/crypto.ts';
import { escapeHtml as esc } from '../../web/html.ts';
import { accountActive, principal } from '../accounts/sessions.ts';
import { preserveZone } from '../management-ui.ts';
import { check, confirmAction, day, field, form, hidden, input, t, type Actor, type Store } from '../core.ts';
import type { Access } from './sponsor.ts';

export interface Quote {
  id: string;
  version: number;
  issuer: string;
  issued: number;
  expires: number;
  terms: string;
  scope: string;
  accepted: number | null;
  voided: string | null;
}
export function transferVersion(store: Store, domain: string) {
  return store.db.get<{ seq: number }>('SELECT coalesce(max(seq),0) seq FROM team_transfer WHERE domain=?', [domain])!
    .seq;
}
export function latest(store: Store, domain: string) {
  return store.db.get<Quote>(
    `SELECT q.*,a.at accepted,v.quote voided FROM commercial_quote q
 LEFT JOIN quote_acceptance a ON a.quote=q.id LEFT JOIN quote_void v ON v.quote=q.id
 WHERE domain=? ORDER BY q.version DESC LIMIT 1`,
    [domain]
  );
}
function basis(store: Store, { row }: Access, issuer: string, amount?: number) {
  const origin = store.db.get<{ lineage: string; team: number; promotion: string | null; amount: number | null }>(
    `
 SELECT h.lineage,coalesce((SELECT max(seq) FROM team_transfer x WHERE x.domain=h.domain),0) ownership,coalesce(s.version,0) team,g.promotion,CASE WHEN p.amount IS NOT NULL AND EXISTS(
 SELECT 1 FROM commercial_quote c JOIN finance_entry e ON c.id=e.quote
 WHERE c.domain=h.domain AND (json_extract(e.totals,'$.capture')>0 OR json_extract(e.totals,'$.waived')=1)) THEN 0 ELSE p.amount END amount FROM trial_history h
 LEFT JOIN team_scope s USING(domain) LEFT JOIN grants g USING(domain)
 LEFT JOIN promotions p ON p.id=g.promotion AND p.kind='percent' WHERE h.domain=?`,
    [row.domain]
  );
  check(origin, 409);
  return {
    terms: JSON.stringify(estimate(row.plan, origin.amount ?? 0, amount)),
    scope: JSON.stringify([row, origin, principal(store, issuer)?.generation, principal(store, row.owner)?.generation]),
  };
}
export function quote(store: Store, user: Actor, scope: Access, f: URLSearchParams) {
  const { now, db } = store;
  const { row, finance, billing } = scope,
    domain = row.domain,
    current = latest(store, domain);
  check(row.benefit !== 'sponsor', 409);
  if (field(f, 'action') === 'quote') {
    check(finance, 403);
    const operation = field(f, 'operation'),
      raw = field(f, 'cents');
    check(/^[\w-]{16,64}$/u.test(operation) && (row.plan === 'scale' ? /^[1-9]\d{0,8}$/u.test(raw) : !raw));
    const existing = db.get<Quote>('SELECT * FROM commercial_quote WHERE operation=?', [operation]);
    if (raw) check(Number(raw) >= PLANS.scale.monthlyCents && Number(raw) <= maxQuoteCents, existing ? 409 : 422);
    const { terms, scope: stamp } = basis(store, scope, user.id, raw ? Number(raw) : undefined);
    if (existing) {
      check(existing.issuer === user.id && existing.terms === terms && existing.scope === stamp, 409);
      return;
    }
    check(field(f, 'version') === String(current?.version ?? 0), 409);
    const id = randomToken(18);
    db.run('INSERT INTO commercial_quote VALUES(?,?,?,?,?,?,?,?,?)', [
      id,
      domain,
      (current?.version ?? 0) + 1,
      user.id,
      now,
      now + day,
      terms,
      stamp,
      operation,
    ]);
    store.event(user.id, 'quote_recorded', id, 'commerce', 'quote');
    return;
  }
  check(billing, 403);
  const id = field(f, 'quote');
  if (
    db.get(
      'SELECT 1 FROM quote_acceptance a JOIN commercial_quote q ON q.id=a.quote WHERE q.domain=? AND quote=? AND actor=?',
      [domain, id, user.id]
    )
  )
    return;
  check(current && current.id === id && current.accepted === null && eligible(store, scope, current), 409);
  db.run('INSERT INTO quote_acceptance VALUES(?,?,?)', [id, user.id, now]);
  store.event(user.id, 'quote_acknowledged', id, 'commerce', 'quote');
}
function eligible(store: Store, scope: Access, current: Quote) {
  if (current.voided || current.issued > store.now || current.expires <= store.now) return false;
  const issuer = principal(store, current.issuer);
  const person = issuer && store.person(issuer.email);
  if (
    !person?.roles.includes('finance') ||
    !person.financeDomains?.includes(scope.row.domain) ||
    !accountActive(store, current.issuer)
  )
    return false;
  const parsed = JSON.parse(current.terms);
  if (scope.row.plan === 'scale' && parsed.base < PLANS.scale.monthlyCents) return false;
  const next = basis(store, scope, current.issuer, scope.row.plan === 'scale' ? parsed.base : undefined);
  return current.scope === next.scope && current.terms === next.terms;
}
export function rights(c: Context, offer: ReturnType<typeof estimate>) {
  const tr = t(c),
    limit = offer.limits;
  return (
    '<p>' +
    tr('One platform', 'Tek platform') +
    ' · ' +
    limit.pages +
    ' ' +
    tr(limit.pages === 1 ? 'shared page' : 'shared pages', 'ortak sayfa') +
    ' · ' +
    limit.staff +
    ' ' +
    tr(limit.staff === 1 ? 'shared seat' : 'shared seats', 'ortak koltuk') +
    ' · ' +
    limit.components +
    ' ' +
    tr('services per page', 'sayfa başına hizmet') +
    ' · ' +
    offer.languages.length +
    ' ' +
    tr('languages', 'dil') +
    ' · ' +
    tr('Archive up to', 'Arşiv üst sınırı') +
    ' ' +
    offer.policy.archive +
    ' ' +
    tr('days', 'gün') +
    ' · ' +
    tr('Support target', 'Destek hedefi') +
    ' ' +
    offer.policy.responseHours +
    ' ' +
    tr('business hours', 'iş saati') +
    '</p>'
  );
}
export function quoteView(
  c: Context,
  store: Store,
  user: Actor,
  scope: Access,
  authority: string,
  draft?: URLSearchParams
) {
  const { row, finance, billing } = scope;
  if ((!finance && !billing) || row.benefit === 'sponsor') return '';
  const tr = t(c),
    latestQuote = latest(store, row.domain);
  const q =
    latestQuote && (finance || (JSON.parse(latestQuote.scope)[1].ownership ?? 0) === transferVersion(store, row.domain))
      ? latestQuote
      : undefined;
  const submit = (body: string) => form(c, preserveZone(c, '/billing'), hidden('domain', row.domain) + body, user);
  let html =
    '<section><h2>' +
    tr('Price estimate', 'Fiyat tahmini') +
    '</h2><p>' +
    tr(
      'Before tax. Confirmation records the estimate only. It does not change access or start a subscription.',
      'Vergi hariçtir. Onay yalnızca tahmini kaydeder. Erişimi değiştirmez ve abonelik başlatmaz.'
    ) +
    '</p>';
  if (q) {
    const offer = JSON.parse(q.terms) as ReturnType<typeof estimate>;
    const price = (value: number) =>
      new Intl.NumberFormat(tr('en-US', 'tr-TR'), { style: 'currency', currency: 'USD' }).format(value / 100);
    const valid = q.accepted === null && eligible(store, scope, q);
    html += rights(c, offer);
    html +=
      '<p>' +
      tr('First month', 'İlk ay') +
      ' · ' +
      price(offer.base) +
      ' − ' +
      price(offer.discount) +
      ' = <strong>' +
      price(offer.total) +
      '</strong></p><p>' +
      tr('Following months', 'Sonraki aylar') +
      ' · ' +
      price(offer.base) +
      '</p><p>' +
      tr('Catalog', 'Katalog') +
      ' ' +
      esc(offer.revision) +
      ' · v' +
      q.version +
      ' · ' +
      tr('Valid until', 'Geçerlilik sonu') +
      ' ' +
      new Date(q.expires).toISOString() +
      '</p>';
    if (q.accepted !== null)
      html += '<p>' + tr('Acknowledged', 'Onaylandı') + ' · ' + new Date(q.accepted).toISOString() + '</p>';
    else if (!valid) html += '<p>' + tr('Request a new estimate.', 'Yeni tahmin isteyin.') + '</p>';
    else if (billing)
      html += submit(hidden('quote', q.id) + confirmAction(c, tr('Acknowledge estimate', 'Tahmini onayla'), 'agree'));
  } else
    html +=
      '<p>' +
      tr(
        'No current estimate. Contact support to request one.',
        'Güncel tahmin yok. Tahmin istemek için destek ekibiyle iletişime geçin.'
      ) +
      '</p>';
  if (finance)
    html += submit(
      hidden('authority', authority) +
        hidden('operation', randomToken(18)) +
        hidden('version', q?.version ?? 0) +
        (row.plan === 'scale'
          ? input(
              'cents',
              tr('Agreed monthly base in USD cents', 'Aylık taban fiyat (ABD senti)'),
              draft?.get('cents')?.slice(0, 9),
              `required type="number" min="${PLANS.scale.monthlyCents}" max="${maxQuoteCents}"`
            )
          : '') +
        confirmAction(c, tr('Issue a 24-hour estimate', '24 saatlik tahmin oluştur'), 'quote')
    );
  return html + '</section>';
}
