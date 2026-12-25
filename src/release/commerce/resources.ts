import { preserveZone } from '../management-ui.ts';
import type { Context } from 'hono';
import { PLANS, type Plan } from '../../domain/plans.ts';
import { randomToken } from '../../lib/crypto.ts';
import { check, confirmAction, field, form, hidden, input, link, t, type Actor, type Store } from '../core.ts';
import { poolUsage, reservedUsage } from '../monitoring/capacity.ts';
import { meter } from '../management-ui.ts';
import { acceptedUsage, period, usage } from '../subscribers/ledger.ts';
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
    organization: string | null;
    subscribers: number;
    assets: number;
    localTargets: number;
    privatePages: number;
  }>(
    `
 WITH live AS MATERIALIZED (SELECT p.id,i.binding,p.domain,json_array_length(p.settings,'$.services') components
 FROM pages p JOIN page_identity i ON i.page=p.id JOIN platform_term t USING(domain)
 WHERE t.pool=? AND t.retired IS NULL AND p.state='active'),
 reserved AS MATERIALIZED (
 SELECT w.id,w.domain,w.manifest,a.candidate FROM admission_workspace w JOIN admission_application a ON a.id=w.application JOIN platform_term t ON t.domain=w.domain
 WHERE t.pool=? AND t.retired IS NULL AND NOT EXISTS(SELECT 1 FROM live WHERE id=w.id)
 UNION ALL SELECT a.id,a.domain,json_extract(a.candidate,'$.manifest'),a.candidate FROM admission_task r
 JOIN admission_application a ON a.id=r.application AND a.version=r.version
 WHERE r.state='preparing' AND r.organization=(SELECT organization FROM admission_workspace WHERE domain=?)
 AND NOT EXISTS(SELECT 1 FROM live WHERE id=a.id) AND NOT EXISTS(SELECT 1 FROM admission_workspace WHERE id=a.id)),
 private AS (SELECT EXISTS(SELECT 1 FROM restricted_binding WHERE pool=? AND
  (state='active' OR (state='pending' AND expires>?))) slots),
 sources AS MATERIALIZED (SELECT p.domain,json_extract(r.source,'$.kind') kind FROM live p
 JOIN source_registration r ON r.page=p.id AND r.binding=p.binding
 JOIN service s ON s.page=r.page AND r.key=s.publicKey WHERE s.retiredAt IS NULL AND r.starts<=? AND (r.ends IS NULL OR r.ends>?)
 UNION ALL SELECT p.domain,json_extract(q.payload,'$.kind') FROM live p JOIN monitor_request q ON q.page=p.id AND q.binding=p.binding
 WHERE q.payload IS NOT NULL AND NOT EXISTS (SELECT 1 FROM source_registration a WHERE a.page=q.page AND a.binding=q.binding
 AND a.key=q.key AND a.starts<=? AND (a.ends IS NULL OR a.ends>?) AND json_extract(a.source,'$.kind')=json_extract(q.payload,'$.kind'))
 UNION ALL SELECT r.domain,json_extract(j.value,'$.preference.kind') FROM reserved r,json_each(r.candidate,'$.requests') j
 UNION ALL SELECT r.domain,json_extract(j.value,'$.source.kind') FROM reserved r,json_each(r.manifest,'$.components') j)
 SELECT (SELECT count(*) FROM live)+(SELECT count(*) FROM reserved)+(SELECT slots FROM private) pages,
 max((SELECT coalesce(max(components),0) FROM live),(SELECT coalesce(max(json_array_length(manifest,'$.components')),0) FROM reserved)) components,
 (SELECT organization FROM admission_workspace WHERE domain=?) organization,
 (SELECT count(*) FROM sources WHERE kind='probe' AND domain=?) localTargets,
 (SELECT count(*) FROM enrollment e JOIN live l ON e.page=l.id AND e.binding=l.binding WHERE l.domain=? AND e.withdrawn IS NULL) subscribers,
 (SELECT coalesce(sum(length(small)+length(large)),0) FROM brand_asset WHERE domain=?) assets,
 (SELECT slots FROM private) privatePages`,
    [pool, pool, domain, pool, now, now, now, now, now, domain, domain, domain, domain]
  )!;
  const { organization, ...counts } = totals;
  const live = poolUsage(store, pool, now);
  const reserved = organization ? reservedUsage(store, organization, pool) : { checks: 0, series: 0 };
  const people = seats(store, domain),
    mail = usage(store, domain, plan);
  return {
    ...counts,
    checks: live.checks + reserved.checks,
    series: live.series + reserved.series,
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
    pages: tr('Status pages', 'Durum sayfaları'),
    components: tr('Most services on one page', 'Bir sayfadaki en fazla hizmet'),
    staff: tr('Team members', 'Ekip üyeleri'),
    checks: tr('HTTP/HTTPS targets', 'HTTP/HTTPS hedefleri'),
    series: tr('Traffic series', 'Trafik serileri'),
    subscribers: tr('Subscribers', 'Aboneler'),
    email: tr('Email capacity', 'E-posta kapasitesi'),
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
const messageCost = (accepted: number) => Math.floor((accepted + 50) / 100);
export function calculate(count: Counts, r: Rates) {
  // USD cents. The planning model uses USD 60/hour and USD 0.10 per thousand accepted messages.
  const lines = {
    hosting: r.hosting,
    supplier: r.supplier,
    staff: r.staff * 100,
    support: r.support * 100,
    targets: r.target * count.localTargets,
    assets: Number((BigInt(count.assets) * BigInt(r.storage) + 536870912n) / 1073741824n),
    email: messageCost(count.accepted),
  };
  const total = Object.values(lines).reduce((a, b) => a + b, 0);
  check(Number.isSafeInteger(total));
  return { lines, total };
}
function previous(store: Store, row: Access['row']) {
  return store.db.get<{ version: number; requested: string; deadline: number; at: number }>(
    `SELECT r.* FROM term_request r JOIN request_basis b ON b.request=r.id
    WHERE r.domain=? AND r.ownership=? AND r.deadline=? AND b.term=? AND b.plan=? AND b.benefit IS ?
    AND r.version=(SELECT max(version) FROM term_request WHERE domain=r.domain)`,
    [row.domain, transferVersion(store, row.domain), row.until, row.version, row.plan, row.benefit]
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
      previous(store, scope.row),
      store.db.get('SELECT version FROM team_scope WHERE domain=?', [scope.row.domain]),
      scope.finance &&
        store.db.get('SELECT seq FROM cost_revision WHERE domain=? ORDER BY seq DESC LIMIT 1', [scope.row.domain]),
    ])
  );
}
export function resourceCommand(store: Store, user: Actor, scope: Access, f: URLSearchParams) {
  const { db, now } = store,
    { row } = scope,
    domain = row.domain;
  const id = field(f, 'request'),
    action = field(f, 'action');
  const cost = action === 'cost';
  check(cost ? scope.finance : scope.billing, 403);
  check(/^[\w-]{24}$/u.test(id));
  const count = inventory(store, scope);
  const requested = field(f, 'requested');
  const args = cost ? costFields.map((key) => field(f, key)) : [requested];
  const key = store.hash('commercial-request', JSON.stringify([user.id, domain, action, id, field(f, 'stamp'), args]));
  const table = cost ? 'cost_record' : 'term_request';
  if (db.get('SELECT 1 FROM ' + table + ' WHERE id=?', [key])) return;
  check(!db.get('SELECT 1 FROM ' + table + ' WHERE domain=? AND at>?', [domain, now]), 409);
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
    db.run('INSERT INTO cost_revision(domain,id) VALUES(?,?)', [domain, key]);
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
    db.run('INSERT INTO request_basis VALUES(?,?,?,?)', [key, row.version, row.plan, row.benefit]);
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
  let html = `<section class="work-panel"><h2>${tr('Usage', 'Kullanım')} · ${count.month} UTC</h2>
   <p>${row.pool.startsWith('org/') ? tr('Page, team and monitoring limits are shared across the organization. Counts include reservations.', 'Sayfa, ekip ve izleme limitleri kuruluş genelinde paylaşılır. Ayrılan yerler de kullanıma dahildir.') : tr('Counts include reservations.', 'Ayrılan yerler de kullanıma dahildir.')}</p>
   <div class="work-meters">${dimensions
     .map((k) => {
       const limit = PLANS[row.plan][k],
         percent = Math.floor((count[k] * 100) / limit);
       return meter(
         names[k],
         count[k],
         limit,
         percent >= 70 ? tr(percent + '% used', '%' + percent + ' kullanıldı') : ''
       );
     })
     .join('')}</div>
   <small>${tr('Accepted messages', 'Kabul edilen iletiler')} · ${count.accepted} · ${tr('Reserved, not billed', 'Ayrıldı, ücretlendirilmedi')} · ${count.reserved}</small>
   </section>`;
  const current = previous(store, row);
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
            preserveZone(c, '/billing'),
            common +
              hidden('requested', k) +
              confirmAction(c, tr('Request', 'Talep et') + ' · ' + PLANS[k].name, 'request'),
            user
          );
    }
    html +=
      form(
        c,
        preserveZone(c, '/billing'),
        common +
          hidden('requested', 'end') +
          confirmAction(c, tr('Record end at expiry', 'Dönem sonunda bitişi kaydet'), 'request'),
        user
      ) + '</section>';
  }
  if (!finance) return html;
  return html + costHistory(c, store, scope, user, common, draft);
}
export function costHistory(
  c: Context,
  store: Store,
  scope: Access,
  user: Actor,
  common = '',
  draft?: URLSearchParams
) {
  check(scope.finance, 403);
  const { domain } = scope.row,
    tr = t(c);
  const before = c.req.query('costBefore') ?? '9007199254740991';
  check(/^\d{1,16}$/u.test(before) && Number.isSafeInteger(Number(before)));
  const reports = store.db.all<{ report: string; at: number; seq: number }>(
    'SELECT report,at,seq FROM cost_revision r JOIN cost_record c USING(id) WHERE r.domain=? AND seq<? ORDER BY seq DESC LIMIT 11',
    [domain, Number(before)]
  );
  const titles = rates(c);
  const ledger = new Map<string, number>();
  let html = '<section><h2>' + tr('Operating cost estimate', 'İşletim maliyeti tahmini') + '</h2>';
  const totals = {
    ...titles,
    staff: tr('Staff cost', 'Personel maliyeti'),
    support: tr('Support cost', 'Destek maliyeti'),
    target: tr('Target cost', 'Hedef maliyeti'),
    storage: tr('Storage cost', 'Depolama maliyeti'),
  };
  for (const [i, report] of reports.slice(0, 10).entries()) {
    const { total, lines, count: meter } = JSON.parse(report.report);
    const accepted = ledger.get(meter.month) ?? acceptedUsage(store, domain, meter.month).accepted;
    ledger.set(meter.month, accepted);
    const delta = messageCost(accepted) - lines.email;
    html +=
      '<details' +
      (i === 0 ? ' open' : '') +
      '><summary>' +
      new Date(report.at).toISOString() +
      ' · ' +
      money(c, total) +
      '</summary><p>' +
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
            totals[k] +
            ' · ' +
            money(c, k === 'target' ? lines.targets : k === 'storage' ? lines.assets : lines[k]) +
            '</p>'
        )
        .join('') +
      '<p>' +
      tr('Messages', 'İletiler') +
      ' · ' +
      money(c, lines.email) +
      '</p><p>' +
      tr('Accepted in ledger', 'Defterde kabul edilen') +
      ' · ' +
      accepted +
      ' · ' +
      tr('Cost adjustment', 'Maliyet farkı') +
      ' · ' +
      money(c, delta) +
      ' · ' +
      tr('Revised total', 'Güncel toplam') +
      ' · ' +
      money(c, total + delta) +
      '</p></details>';
  }
  if (reports.length > 10)
    html += link(
      c,
      preserveZone(c, '/billing?domain=' + domain + '&costBefore=' + reports[9]!.seq),
      tr('Earlier estimates', 'Önceki tahminler')
    );
  if (scope.row.retired !== null) return html + '</section>';
  return (
    html +
    (draft?.get('action') === 'cost' ? '<details open><summary>' : '<details><summary>') +
    tr('Estimate this month', 'Bu ayı hesapla') +
    '</summary><p>' +
    tr(
      'Enter USD cents except for time. One hour costs USD 60. Only accepted messages count at USD 0.10 per 1,000.',
      'Süre hariç ABD senti girin. Saatlik maliyet 60 USD. Yalnızca kabul edilen iletiler için 1.000 adet başına 0,10 USD hesaplanır.'
    ) +
    '</p>' +
    form(
      c,
      preserveZone(c, '/billing'),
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
  check(!db.prepare("SELECT 1 FROM cost_record WHERE id IS NULL OR typeof(at)<>'integer'").get());
  if (db.prepare("SELECT 1 FROM sqlite_master WHERE name='cost_revision' AND type='table'").get())
    check(
      !db
        .prepare(
          `SELECT 1 FROM (SELECT c.domain,r.domain linked,c.at,lag(c.at) OVER(PARTITION BY c.domain ORDER BY r.seq) previous
     FROM cost_record c LEFT JOIN cost_revision r USING(id)) WHERE domain IS NOT linked OR previous>at`
        )
        .get()
    );
  for (const r of db.prepare('SELECT at,month,report FROM cost_record').iterate()) {
    const report = JSON.parse(String(r.report));
    check(
      report.count.month === r.month &&
        period(Number(r.at)) === r.month &&
        costFields.every(
          (k) => Number.isSafeInteger(report.values[k]) && report.values[k] >= 0 && report.values[k] <= 9999999
        ) &&
        [...dimensions, 'assets', 'localTargets', 'privatePages', 'accepted', 'reserved'].every(
          (k) => Number.isSafeInteger(report.count[k]) && report.count[k] >= 0
        ) &&
        report.count.email === report.count.accepted + report.count.reserved &&
        report.count.privatePages <= 1 &&
        report.count.privatePages <= report.count.pages &&
        report.count.localTargets <= report.count.checks
    );
    const { lines, total } = calculate(report.count, report.values);
    check(total === report.total && JSON.stringify(lines) === JSON.stringify(report.lines));
  }
}
