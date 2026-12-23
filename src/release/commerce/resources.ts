import type { Context } from 'hono';
import { PLANS, type Plan } from '../../domain/plans.ts';
import { randomToken } from '../../lib/crypto.ts';
import { check, confirmAction, field, form, hidden, input, t, type Actor, type Store } from '../core.ts';
import { period, usage } from '../subscribers/ledger.ts';
import { seats } from '../team/authority.ts';
import { transferVersion } from './quotes.ts';
import type { Access } from './sponsor.ts';
import { money } from './statements.ts';

function inventory(store: Store, scope: Access) {
  const { domain, pool, plan } = scope.row;
  const { db, now } = store;
  const totals = db.get<{
    pages: number;
    components: number;
    checks: number;
    series: number;
    subscribers: number;
    assets: number;
    localTargets: number;
    privatePages: number;
  }>(
    `
 WITH live AS MATERIALIZED (SELECT p.id,i.binding,p.domain,json_array_length(p.settings,'$.services') components
 FROM pages p JOIN page_identity i ON i.page=p.id JOIN platform_term t USING(domain)
 WHERE t.pool=? AND t.retired IS NULL AND p.state='active'),
 sources AS MATERIALIZED (SELECT p.domain,json_extract(r.source,'$.kind') kind FROM live p
 JOIN source_registration r ON r.page=p.id AND r.binding=p.binding
 JOIN service s ON s.page=r.page AND r.key=s.publicKey WHERE s.retiredAt IS NULL AND r.starts<=? AND (r.ends IS NULL OR r.ends>?))
 SELECT (SELECT count(*) FROM live) pages,(SELECT coalesce(max(components),0) FROM live) components,
 (SELECT count(*) FROM sources WHERE kind='probe') checks,(SELECT count(*) FROM sources WHERE kind='traffic') series,
 (SELECT count(*) FROM sources WHERE kind='probe' AND domain=?) localTargets,
 (SELECT count(*) FROM enrollment e JOIN live l ON e.page=l.id AND e.binding=l.binding WHERE l.domain=? AND e.withdrawn IS NULL) subscribers,
 (SELECT coalesce(sum(length(small)+length(large)),0) FROM brand_asset WHERE domain=?) assets,
 (SELECT count(*) FROM restricted_binding WHERE domain=? AND state='active') privatePages`,
    [pool, now, now, domain, domain, domain, domain]
  )!;
  const people = seats(store, domain),
    mail = usage(store, domain, plan);
  return {
    ...totals,
    staff: people.used + people.reserved,
    email: mail.accepted + mail.reserved,
    accepted: mail.accepted,
    reserved: mail.reserved,
    month: period(mail.reset - 1),
  };
}
type Counts = ReturnType<typeof inventory>;
const dimensions = ['pages', 'components', 'staff', 'checks', 'series', 'subscribers', 'email'] as const;
function labels(c: Context) {
  const tr = t(c);
  return {
    pages: tr('Shared pages', 'Ortak sayfalar'),
    components: tr('Most services on one page', 'Bir sayfadaki en fazla hizmet'),
    staff: tr('Shared seats including reservations', 'Ayrılanlar dahil ortak koltuklar'),
    checks: tr('Shared targets', 'Ortak hedefler'),
    series: tr('Shared series', 'Ortak seriler'),
    subscribers: tr('Subscribers', 'Aboneler'),
    email: tr('Email capacity used or reserved', 'Kullanılan veya ayrılan e-posta kapasitesi'),
  };
}
function over(count: Counts, plan: Plan) {
  return dimensions.filter((key) => count[key] > PLANS[plan][key]);
}
const costFields = ['hosting', 'supplier', 'target', 'storage', 'staff', 'support'] as const;
function rates(c: Context) {
  const tr = t(c);
  return {
    hosting: tr('Hosting allocation', 'Barındırma payı'),
    supplier: tr('Other supplier charges', 'Diğer tedarikçi giderleri'),
    target: tr('Per target', 'Hedef başına'),
    storage: tr('Per GiB of brand assets', 'Marka dosyaları için GiB başına'),
    staff: tr('Staff minutes', 'Personel dakikası'),
    support: tr('Support minutes', 'Destek dakikası'),
  };
}
type Rates = Record<(typeof costFields)[number], number>;
export function calculate(count: Counts, r: Rates) {
  // USD cents. The planning model uses USD 60/hour and USD 0.10 per thousand accepted messages.
  const lines = {
    hosting: r.hosting,
    supplier: r.supplier,
    staff: r.staff * 100,
    support: r.support * 100,
    targets: r.target * count.localTargets,
    assets: Number((BigInt(count.assets) * BigInt(r.storage) + 536870912n) / 1073741824n),
    email: Math.floor((count.accepted + 50) / 100),
  };
  const total = Object.values(lines).reduce((a, b) => a + b, 0);
  check(Number.isSafeInteger(total));
  return { lines, total };
}
function previous(store: Store, domain: string) {
  return store.db.get<{ version: number; requested: string; deadline: number; at: number }>(
    'SELECT * FROM term_request WHERE domain=? AND ownership=? ORDER BY version DESC LIMIT 1',
    [domain, transferVersion(store, domain)]
  );
}
function signature(store: Store, user: Actor, scope: Access, count: Counts) {
  return store.hash(
    'resources',
    JSON.stringify([
      scope.row,
      transferVersion(store, scope.row.domain),
      count,
      user.csrf,
      previous(store, scope.row.domain),
    ])
  );
}
export function resourceCommand(store: Store, user: Actor, scope: Access, f: URLSearchParams) {
  const { db, now } = store,
    { row } = scope,
    domain = row.domain;
  const id = field(f, 'request'),
    action = field(f, 'action');
  check(/^[\w-]{24}$/u.test(id));
  const cost = action === 'cost';
  check(cost ? scope.finance : scope.billing, 403);
  const count = inventory(store, scope);
  const requested = field(f, 'requested');
  const args = cost ? costFields.map((key) => field(f, key)) : [requested];
  const key = store.hash('commercial-request', JSON.stringify([user.id, domain, action, id, field(f, 'stamp'), args]));
  const table = cost ? 'cost_record' : 'term_request';
  if (db.get('SELECT 1 FROM ' + table + ' WHERE id=?', [key])) return;
  check(field(f, 'stamp') === signature(store, user, scope, count), 409);
  if (cost) {
    const values = {} as Rates;
    for (const k of costFields) {
      const v = field(f, k);
      check(/^\d{1,7}$/u.test(v));
      values[k] = Number(v);
    }
    const report = { count, values, ...calculate(count, values) };
    db.run('INSERT INTO cost_record VALUES(?,?,?,?,?,?)', [
      key,
      domain,
      user.id,
      now,
      count.month,
      JSON.stringify(report),
    ]);
  } else {
    check(row.until > now && row.benefit !== 'sponsor', 409);
    if (requested !== 'end') {
      check(Object.hasOwn(PLANS, requested) && requested !== row.plan);
      check(!over(count, requested as Plan).length && !count.privatePages, 409);
    }
    db.run(
      `INSERT INTO term_request SELECT ?,?,?,?,coalesce(max(version),0)+1,?,?,? FROM term_request WHERE domain=?`,
      [key, domain, transferVersion(store, domain), user.id, requested, row.until, now, domain]
    );
  }
  store.event(user.id, cost ? 'cost_recorded' : 'term_requested', key);
}
export function resources(c: Context, store: Store, user: Actor, scope: Access, draft?: URLSearchParams) {
  const { row, finance, billing } = scope,
    domain = row.domain;
  const count = inventory(store, scope),
    tr = t(c),
    names = labels(c);
  const common =
    hidden('domain', domain) +
    hidden('stamp', signature(store, user, scope, count)) +
    hidden('request', randomToken(18));
  let html =
    '<section><h2>' +
    tr('Usage', 'Kullanım') +
    ' · ' +
    count.month +
    ' UTC</h2>' +
    dimensions
      .map((k) => {
        const limit = PLANS[row.plan][k],
          percent = Math.floor((count[k] * 100) / limit);
        return (
          '<p>' +
          names[k] +
          ' · ' +
          count[k] +
          ' / ' +
          limit +
          (percent >= 70 ? ' <strong>' + percent + '%</strong>' : '') +
          '</p>'
        );
      })
      .join('') +
    '<p>' +
    tr('Accepted messages', 'Kabul edilen iletiler') +
    ' · ' +
    count.accepted +
    ' · ' +
    tr('Reserved, not billed', 'Ayrıldı, ücretlendirilmedi') +
    ' · ' +
    count.reserved +
    '</p></section>';
  const current = previous(store, domain);
  if (finance && current)
    html +=
      '<section><h2>' +
      tr('Requested at term end', 'Dönem sonu talebi') +
      '</h2><p>' +
      (current.requested === 'end'
        ? tr('End at expiry', 'Dönem sonunda bitir')
        : PLANS[current.requested as Plan].name) +
      ' · ' +
      new Date(current.deadline).toISOString() +
      '</p></section>';
  if (billing && row.benefit !== 'sponsor' && row.until > store.now) {
    html +=
      '<section><h2>' +
      tr('At the end of the term', 'Dönem sonunda') +
      '</h2><p>' +
      tr(
        'Plan changes require a separate agreement. Requests never shorten access or restart a trial.',
        'Paket değişikliği ayrı sözleşme gerektirir. Talep erişimi kısaltmaz ve denemeyi yenilemez.'
      ) +
      '</p>';
    if (current)
      html +=
        '<p>' +
        tr('Last request', 'Son talep') +
        ' · ' +
        (current.requested === 'end'
          ? tr('End at expiry', 'Dönem sonunda bitir')
          : PLANS[current.requested as Plan].name) +
        ' · ' +
        new Date(current.deadline).toISOString() +
        '</p>';
    for (const k of Object.keys(PLANS) as Plan[]) {
      if (k === row.plan) continue;
      const blockers = over(count, k).map((x) => names[x]);
      if (count.privatePages) blockers.push(tr('Private pages', 'Özel sayfalar'));
      html += blockers.length
        ? '<p>' +
          PLANS[k].name +
          ' · ' +
          tr('Review before reducing', 'Düşürmeden önce inceleyin') +
          ' · ' +
          blockers.join(', ') +
          '</p>'
        : form(
            c,
            '/billing',
            common +
              hidden('requested', k) +
              confirmAction(c, tr('Request', 'Talep et') + ' · ' + PLANS[k].name, 'request'),
            user
          );
    }
    html +=
      form(
        c,
        '/billing',
        common +
          hidden('requested', 'end') +
          confirmAction(c, tr('Record end at expiry', 'Dönem sonunda bitişi kaydet'), 'request'),
        user
      ) + '</section>';
  }
  if (!finance) return html;
  const report = store.db.get<{ report: string; at: number }>(
    'SELECT report,at FROM cost_record WHERE domain=? ORDER BY at DESC,id DESC LIMIT 1',
    [domain]
  );
  const titles = rates(c);
  html += '<section><h2>' + tr('Operating cost estimate', 'İşletim maliyeti tahmini') + '</h2>';
  if (report) {
    const { total, lines, count: meter } = JSON.parse(report.report);
    html +=
      '<p>' +
      new Date(report.at).toISOString() +
      ' · ' +
      money(c, total) +
      '</p><p>' +
      tr('Accepted', 'Kabul edilen') +
      ' ' +
      meter.accepted +
      ' · ' +
      meter.localTargets +
      ' ' +
      tr('targets', 'hedef') +
      ' · ' +
      meter.assets +
      ' B</p>' +
      costFields
        .map(
          (k) =>
            '<p>' +
            titles[k] +
            ' · ' +
            money(c, k === 'target' ? lines.targets : k === 'storage' ? lines.assets : lines[k]) +
            '</p>'
        )
        .join('') +
      '<p>' +
      tr('Messages', 'İletiler') +
      ' · ' +
      money(c, lines.email) +
      '</p>';
  }
  return (
    html +
    '<details><summary>' +
    tr('Estimate this month', 'Bu ayı hesapla') +
    '</summary><p>' +
    tr(
      'Enter USD cents except for time. One hour costs USD 60. Only accepted messages count at USD 0.10 per 1,000.',
      'Süre hariç ABD senti girin. Saatlik maliyet 60 USD. Yalnızca kabul edilen iletiler için 1.000 adet başına 0,10 USD hesaplanır.'
    ) +
    '</p>' +
    form(
      c,
      '/billing',
      common +
        costFields
          .map((k) =>
            input(k, titles[k], draft?.get(k)?.slice(0, 7) ?? '0', 'type="number" min="0" max="9999999" required')
          )
          .join('') +
        confirmAction(c, tr('Record estimate', 'Tahmini kaydet'), 'cost'),
      user
    ) +
    '</details></section>'
  );
}
export function validateCosts(db: import('node:sqlite').DatabaseSync) {
  for (const r of db.prepare('SELECT at,month,report FROM cost_record').iterate()) {
    const report = JSON.parse(String(r.report));
    check(
      report.count.month === r.month &&
        period(Number(r.at)) === r.month &&
        costFields.every((k) => Number.isSafeInteger(report.values[k]) && report.values[k] >= 0)
    );
    const { lines, total } = calculate(report.count, report.values);
    check(total === report.total && JSON.stringify(lines) === JSON.stringify(report.lines));
  }
}
