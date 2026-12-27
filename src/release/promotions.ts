import { allocatedUses } from './admissions/reservations.ts';
import { accountActive } from './accounts/sessions.ts';
import { AppError } from '../lib/errors.ts';
import type { Hono, Context } from 'hono';
import { randomToken, safeEqualText } from '../lib/crypto.ts';
import { estimate, PLANS, type Plan } from '../domain/plans.ts';
import { escapeHtml as esc } from '../web/html.ts';
import {
  translateDraft,
  account,
  body,
  button,
  check,
  day,
  email,
  field,
  form,
  hidden,
  input,
  ip,
  link,
  minute,
  page,
  t,
  url,
  type Store,
  type Actor,
} from './core.ts';
import { verifyDomain, authorized, getPage, oneLine, type PageRecord } from './publication.ts';
import { date, offers, revision, select } from './setup.ts';
import { resumeMonitoring } from './monitoring/evaluate.ts';

export interface Campaign {
  id: string;
  label: string;
  kind: 'days' | 'percent';
  amount: number;
  plan: Plan | null;
  recipient: string | null;
  starts: number;
  ends: number;
  maxUses: number;
  maxPeople: number;
  perPerson: number;
  issuer: string;
  revoked: number | null;
}
interface Grant {
  quoteCents: number | null;
  until: number;
  at: number;
  amount: number;
  kind: Campaign['kind'];
}
export function checkCampaign(
  store: Store,
  user: Actor,
  p: Campaign,
  plan: Plan,
  domain: string,
  application: string
) {
  const { db, now } = store;
  check(
    p.revoked === null &&
      p.starts <= now &&
      now < p.ends &&
      (!p.plan || plan === p.plan) &&
      (!p.recipient || p.recipient === user.email)
  );
  const totals = db.get<{ uses: number; people: number; mine: number }>(
    `SELECT count(*) uses,count(DISTINCT principal) people,count(CASE WHEN principal=? THEN 1 END) mine
      FROM (SELECT principal FROM ${allocatedUses} WHERE promotion=?
       UNION ALL SELECT principal FROM promotion_hold WHERE promotion=? AND expires>? AND domain<>?
       UNION ALL SELECT principal FROM admission_discount WHERE promotion=? AND expires>? AND application<>?)`,
    [user.id, p.id, p.id, now, domain, p.id, now, application]
  )!;
  check(totals.uses < p.maxUses && totals.mine < p.perPerson && (totals.mine > 0 || totals.people < p.maxPeople));
}
function number(raw: string, max = 10000) {
  check(/^[1-9]\d{0,4}$/u.test(raw) && Number(raw) <= max);
  return Number(raw);
}
function utc(raw: string) {
  const value = Date.parse(raw + 'Z');
  check(Number.isFinite(value) && new Date(value).toISOString().slice(0, 16) === raw);
  return value;
}
function fresh(user: Actor, store: Store) {
  check(store.now - user.issued < 10 * minute, 401);
}
function summary(c: Context, r: Grant, plan: Plan) {
  const tr = t(c);
  if (r.kind === 'days')
    return `+${r.amount} ${tr('days of service • access until', 'gün kullanım • bitiş')} ${date(r.until)}`;
  return `${r.amount}% · ${tr('First month, base price before tax', 'Vergi öncesi ilk ay taban fiyatı')} ${new Intl.NumberFormat(tr('en-US', 'tr-TR'), { style: 'currency', currency: 'USD' }).format(r.quoteCents! / 100)}${plan === 'scale' ? '+' : ''} · ${tr('No payment taken. No extension.', 'Ödeme alınmadı. Süre değişmedi.')}`;
}
export function benefit(c: Context, store: Store, r: PageRecord, user: Actor) {
  const tr = t(c),
    applied = store.db.get<Grant>(
      'SELECT g.*,p.kind,p.amount FROM grants g JOIN promotions p ON g.promotion=p.id WHERE domain=?',
      [r.domain]
    );
  if (store.db.get('SELECT 1 FROM sponsorship WHERE domain=?', [r.domain])) return '';
  const sponsorLink =
    user.operations && JSON.parse(r.settings).plan === 'scale'
      ? link(c, '/billing?domain=' + r.domain, tr('Use a private Scale coupon', 'Özel Scale kuponu kullan'))
      : '';
  if (store.db.get('SELECT 1 FROM admission_period WHERE domain=?', [r.domain])) return sponsorLink;
  const content = applied
    ? `<p>${date(applied.at)} · ${summary(c, applied, JSON.parse(r.settings).plan)}</p>`
    : `<p>${tr('One code per platform. Sign in within 10 minutes of redemption. Check the offer before applying it.', 'Platform başına tek kod. Son 10 dakika içinde giriş yapmış olmanız gerekir. Uygulamadan önce teklifi kontrol edin.')}</p>` +
      form(
        c,
        '/redeem',
        revision(r) +
          input(
            'code',
            tr('Promotion code', 'Kampanya kodu'),
            '',
            'type="password" maxlength="64" required autocomplete="off"'
          ) +
          button(tr('Check offer', 'Teklifi incele'), 'preview'),
        user
      );
  return `<section><h2>${tr('Promotion', 'Kampanya')}</h2>${sponsorLink}${content}</section>`;
}
function campaignLabel(c: Context, store: Store, p: Campaign & { uses: number }) {
  const tr = t(c);
  if (p.revoked !== null) return tr('Revoked', 'İptal edildi');
  if (p.ends <= store.now) return tr('Expired', 'Süresi doldu');
  if (p.starts > store.now) return tr('Scheduled', 'Planlandı');
  if (p.uses >= p.maxUses) return tr('Limit reached', 'Kullanım sınırına ulaşıldı');
  return tr('Active', 'Etkin');
}
function campaignStatus(c: Context, store: Store, p: Campaign, user: Actor) {
  const tr = t(c);
  if (p.revoked !== null || p.ends <= store.now) return '';
  if (!user.roles.includes('revokePromotions')) return '';
  return `<details><summary>${tr('Stop new redemptions', 'Yeni kullanımları durdur')}</summary>${form(c, '/promotions', hidden('id', p.id) + button(tr('Revoke permanently', 'Kalıcı olarak iptal et'), 'revoke', true), user)}</details>`;
}
function correctPromotion(c: Context, store: Store, user: Actor, f: URLSearchParams) {
  const tr = t(c);
  const language = translateDraft(c, user, '/promotions', 'translate', f, [
    'label',
    'kind',
    'amount',
    'plan',
    'starts',
    'ends',
    'uses',
    'people',
    'per',
    'recipient',
  ]);
  return c.html(
    page(
      c,
      'admin',
      tr('Review the promotion', 'Kampanyayı kontrol edin'),
      campaignForm(c, store, user, f),
      user,
      false,
      language
    ),
    422
  );
}
function campaignForm(c: Context, store: Store, user: Actor, draft?: URLSearchParams, unavailable = false) {
  const tr = t(c);
  const read = (key: string, defaultValue = '') => draft?.get(key) ?? defaultValue;
  const count = (name: string, label: string) =>
    input(name, label, read(name, '1'), 'type="number" min="1" max="10000" required');
  const nonce = randomToken(18),
    operation = nonce + '.' + store.hash('issuance', user.csrf + nonce);
  const fields =
    hidden('operation', operation) +
    input('label', tr('Internal name', 'İç kullanım adı'), read('label')) +
    '<div class="grid">' +
    select(
      'kind',
      tr('Benefit', 'Avantaj'),
      {
        days: tr('Free days', 'Ücretsiz gün'),
        percent: tr('First month discount (%)', 'İlk ay indirimi (%)'),
      },
      read('kind', 'percent')
    ) +
    input(
      'amount',
      tr('Days (1–365) or percent (1–100)', 'Gün (1–365) veya yüzde (1–100)'),
      read('amount'),
      'type="number" min="1" max="365" required'
    ) +
    select('plan', tr('Plan', 'Paket'), { '': tr('All', 'Tümü'), ...offers }, read('plan')) +
    input(
      'recipient',
      tr('Only this email (optional)', 'Sadece bu e-posta (isteğe bağlı)'),
      read('recipient'),
      'type="email"'
    ) +
    input('starts', tr('Valid from UTC', 'Başlangıç UTC'), read('starts'), 'type="datetime-local" required') +
    input('ends', tr('Expires UTC', 'Bitiş UTC'), read('ends'), 'type="datetime-local" required') +
    count('uses', tr('Total uses', 'Toplam kullanım')) +
    count('people', tr('Distinct accounts', 'Farklı hesap sayısı')) +
    count('per', tr('Uses per account', 'Hesap başına kullanım')) +
    '</div>' +
    button(tr('Issue code', 'Kod üret'), 'issue');
  const problem =
    draft && !unavailable
      ? `<p role="alert" autofocus tabindex="-1">${tr('Check the dates, recipient and limits. Percent is capped at 100. Total uses cannot exceed accounts × uses per account.', 'Tarihleri, alıcıyı ve sınırları kontrol edin. Yüzde en fazla 100 olabilir. Toplam kullanım, hesap sayısı × hesap başına kullanım değerini aşamaz.')}</p>`
      : '';
  return `<script defer src="/ui/benefit.js"></script><details class="campaign" ${draft ? 'open' : ''}><summary>${tr('Create a promotion', 'Kampanya oluştur')}</summary><p>${tr('Issue to verified accounts. Leave the email blank for a shared code. Times are UTC. Reauthenticate if your sign-in is older than ten minutes.', 'Doğrulanmış hesaplara tanımlayın. Ortak kullanım için adresi boş bırakın. Saatler UTC’dir. Oturum on dakikadan eskiyse tekrar giriş yapın.')}</p>${problem}${form(c, '/promotions', fields, user)}</details>`;
}
function revoke(c: Context, store: Store, user: Actor, id: string) {
  const { db } = store;
  db.transaction(() => {
    check(
      db.run('UPDATE promotions SET revoked=? WHERE id=? AND revoked IS NULL AND ends>?', [store.now, id, store.now])
        .changes,
      409
    );
    db.run('DELETE FROM promotion_hold WHERE promotion=?', [id]);
    db.run('UPDATE continuity_anchor SET revision=revision+1');
    store.event(user.id, 'revoke', id, 'commerce');
  });
  return c.redirect(url(c, '/promotions'), 303);
}
function hasRevoker(store: Store) {
  return store.config.staff.some((person) => {
    if (!person.roles.includes('revokePromotions')) return false;
    const principal = store.db.get<{ id: string }>("SELECT id FROM principals WHERE portal='admin' AND email=?", [
      person.email,
    ]);
    return !principal || accountActive(store, principal.id);
  });
}
function campaignLimits(f: URLSearchParams, store: Store, action: string) {
  const kind = field(f, 'kind'),
    offer = field(f, 'plan'),
    recipient = field(f, 'recipient') ? email(field(f, 'recipient')) : null;
  check(
    action === 'issue' &&
      ['days', 'percent'].includes(kind) &&
      (!offer || Object.hasOwn(PLANS, offer)) &&
      (!recipient || !store.person(recipient))
  );
  const amount = number(field(f, 'amount'), kind === 'percent' ? 100 : 365),
    uses = number(field(f, 'uses')),
    people = number(field(f, 'people')),
    per = number(field(f, 'per'));
  check(people <= uses && per <= uses && uses <= people * per && (!recipient || people === 1));
  return { kind, offer, recipient, amount, uses, people, per };
}
export function promotions(admin: Hono, management: Hono, store: Store) {
  const { db } = store;
  admin.get('/ui/benefit.js', (c) =>
    c.body(
      `const kind=document.querySelector('[name=kind]'),amount=document.querySelector('[name=amount]');
      function update(){
        const discount=kind.value==='percent',tr=document.documentElement.lang==='tr';
        amount.max=discount?'100':'365';
        amount.labels[0].firstChild.nodeValue=discount?(tr?'İndirim yüzdesi (1–100)':'Discount percent (1–100)'):(tr?'Ücretsiz gün sayısı (1–365)':'Free days (1–365)');
      }
      if(kind && amount){kind.onchange=update;update()}`,
      200,
      { 'Content-Type': 'application/javascript' }
    )
  );
  admin.get('/promotions', (c) => {
    const user = account(c, store, 'admin'),
      tr = t(c);
    check(user.roles.includes('promotions') || user.roles.includes('revokePromotions'), 403);
    const cursor = c.req.query('after') ?? '';
    let create = '';
    if (user.roles.includes('promotions'))
      create = hasRevoker(store)
        ? campaignForm(c, store, user)
        : '<p role="alert">' +
          tr(
            'An active campaign revoker is required before issuing a code.',
            'Kod oluşturmak için etkin bir kampanya iptal yetkilisi gerekli.'
          ) +
          '</p>';
    const campaigns = db.all<Campaign & { uses: number; people: number }>(
      `SELECT p.*,count(g.principal) uses,count(DISTINCT g.principal) people FROM promotions p LEFT JOIN ${allocatedUses} g ON g.promotion=p.id WHERE p.id>? GROUP BY p.id ORDER BY p.id LIMIT 51`,
      [cursor]
    );
    return c.html(
      page(
        c,
        'admin',
        tr('Promotions', 'Kampanyalar'),
        '<p class="lead">' +
          tr(
            'Use a first-month percentage discount for applications. A 100% coupon skips transfer approval. Free days are for existing eligible platforms.',
            'Başvurularda ilk ay indirimi kullanın. %100 indirim havale onayını kaldırır. Ücretsiz günler uygun mevcut platformlar içindir.'
          ) +
          '</p>' +
          create +
          (campaigns.length
            ? ''
            : `<section class="empty">${tr('No promotions in this view.', 'Bu görünümde kampanya yok.')}</section>`) +
          campaigns
            .slice(0, 50)
            .map(
              (p) =>
                `<section class="work-panel"><div class="work-row"><h2>${esc(p.label)} · ${p.id.slice(-8)}</h2><span class="work-badge">${campaignLabel(c, store, p)}</span></div><p>${p.kind === 'days' ? p.amount + tr(' days', ' gün') : tr(p.amount + '%', '%' + p.amount)} · ${p.plan ?? tr('All plans', 'Tüm paketler')} · ${esc(p.recipient ? (user.roles.includes('promotions') ? p.recipient : tr('Restricted', 'Kısıtlı')) : tr('Shared', 'Ortak'))}</p><p>${date(p.starts)} → ${date(p.ends)}</p><p>${tr('Uses', 'Kullanım')} ${p.uses}/${p.maxUses} · ${tr('Accounts', 'Hesaplar')} ${p.people}/${p.maxPeople} · ${tr('Per account', 'Hesap başına')} ${p.perPerson}</p>${campaignStatus(c, store, p, user)}</section>`
            )
            .join('') +
          (campaigns.length > 50 ? link(c, '/promotions?after=' + campaigns[49]!.id, tr('Next', 'Sonraki')) : ''),
        user
      )
    );
  });
  admin.post('/promotions', async (c) => {
    account(c, store, 'admin');
    const f = await body(c),
      user = account(c, store, 'admin', f),
      action = field(f, 'action'),
      tr = t(c);
    check(user.roles.includes(action === 'revoke' ? 'revokePromotions' : 'promotions'), 403);
    fresh(user, store);
    store.limit('issue', user.id, 30);
    check(!store.onHold() && !store.continuity?.paused, 503);
    if (action === 'issue' && !hasRevoker(store)) {
      return c.html(
        page(
          c,
          'admin',
          tr('Promotions', 'Kampanyalar'),
          '<p role="alert">' +
            tr(
              'An active campaign revoker is required. Check the roster before retrying.',
              'Etkin bir kampanya iptal yetkilisi gerekli. Yeniden denemeden önce yetkileri kontrol edin.'
            ) +
            '</p>' +
            campaignForm(c, store, user, f, true),
          user
        ),
        503
      );
    }
    if (action === 'translate') return correctPromotion(c, store, user, f);
    if (action === 'revoke') return revoke(c, store, user, field(f, 'id'));
    try {
      const { kind, offer, recipient, amount, uses, people, per } = campaignLimits(f, store, action);
      const starts = utc(field(f, 'starts')),
        ends = utc(field(f, 'ends'));
      check(starts < ends && ends > store.now && ends - starts <= 366 * day);
      const operation = field(f, 'operation');
      const nonce = operation.slice(0, 24);
      check(safeEqualText(operation, nonce + '.' + store.hash('issuance', user.csrf + nonce)), 403);
      const digest = store.hash('issue-once', operation);
      const code = 'UF-' + randomToken(24),
        id = randomToken(18);
      const existing = db.transaction(() => {
        const prior = db.get<{ id: string }>('SELECT id FROM promotions WHERE operation=?', [digest]);
        if (prior) return prior;
        db.run('INSERT INTO promotions VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,NULL)', [
          id,
          digest,
          store.hash('code', code),
          oneLine(field(f, 'label')),
          kind,
          amount,
          offer || null,
          recipient,
          starts,
          ends,
          uses,
          people,
          per,
          user.id,
        ]);
        store.event(user.id, 'issue', id, 'commerce');
        return undefined;
      });
      if (existing)
        return c.html(
          page(
            c,
            'admin',
            tr('Code already issued', 'Kod zaten üretildi'),
            `<p>${tr('If lost, ask a campaign revoker to cancel this reference before replacing it.', 'Kod kaybolduysa yenisini oluşturmadan önce yetkiliden bu kampanyayı iptal etmesini isteyin.')} · ${existing.id.slice(-8)}</p>` +
              link(c, '/promotions', tr('All promotions', 'Tüm kampanyalar')),
            user
          ),
          409
        );
      return c.html(
        page(
          c,
          'admin',
          tr('Save this code now', 'Kodu şimdi kaydedin'),
          `<section><p>${tr('Shown only once. Share securely with the intended recipient.', 'Yalnızca bir kez gösterilir. İlgili kişiye güvenli şekilde iletin.')}</p><code>${code}</code><p>${tr('Campaign', 'Kampanya')} · ${id.slice(-8)}</p></section>` +
            link(c, '/promotions', tr('All promotions', 'Tüm kampanyalar')),
          user
        ),
        201
      );
    } catch (error) {
      if (!(error instanceof AppError) || error.status !== 422) throw error;
      return correctPromotion(c, store, user, f);
    }
  });
  management.post('/redeem', async (c) => {
    account(c, store, 'management');
    const f = await body(c, 2048),
      user = account(c, store, 'management', f),
      tr = t(c);
    const id = field(f, 'id'),
      action = field(f, 'action');
    fresh(user, store);
    store.limit('redeem', user.id, 12);
    store.limit('redeem-ip', ip(c), 40);
    let verified = false;
    const applied = (domain: string) =>
      db.get(
        `SELECT 1 FROM promotion_receipt q JOIN grants g USING(domain) WHERE q.domain=? AND q.page=?
       AND q.version=? AND q.stamp=? AND q.preview=? AND g.principal=? AND g.promotion=?`,
        [domain, id, field(f, 'version'), field(f, 'stamp'), field(f, 'at'), user.id, field(f, 'promotion')]
      );
    if (action === 'apply') {
      const { r, role, contract } = getPage(store, id, user);
      check(role === 'owner' && contract, 403);
      check(!store.onHold() && !store.continuity?.paused, 503);
      if (applied(r.domain)) return c.redirect(url(c, '/page?id=' + id + '&tab=term'), 303);
      check(String(r.version) === field(f, 'version'), 409);
      if (!authorized(store, r) || contract.until <= store.now) {
        verified = await verifyDomain(store, r);

        check(account(c, store, 'management', f).id === user.id, 403);
        fresh(user, store);
      }
    }
    try {
      const result = db.transaction(() => {
        check(!store.onHold() && !store.continuity?.paused, 503);
        const { role, r, contract } = getPage(store, id, user);
        check(role === 'owner' && contract && !store.person(user.email), 403);
        if (action === 'apply' && applied(r.domain)) return null;
        check(String(r.version) === field(f, 'version'), 409);
        const now = store.now;
        if (action === 'apply' && (!authorized(store, r) || contract.until <= now))
          check(verified && store.config.hosts?.includes(r.host), 409);
        check(!db.get('SELECT 1 FROM sponsorship WHERE domain=?', [r.domain]), 409);
        const preview = action === 'preview';
        check(preview || action === 'apply');
        const p = preview
          ? db.get<Campaign>('SELECT * FROM promotions WHERE digest=?', [store.hash('code', field(f, 'code').trim())])
          : db.get<Campaign>('SELECT * FROM promotions WHERE id=?', [field(f, 'promotion')]);
        check(p);
        const at = preview ? now : Number(field(f, 'at'));
        const terms = estimate(contract.plan, p.kind === 'percent' ? p.amount : 0);
        const grant: Grant = {
          at,
          kind: p.kind,
          amount: p.amount,
          until: p.kind === 'days' ? Math.max(contract.until, at) + p.amount * day : contract.until,
          quoteCents: p.kind === 'percent' ? terms.total : null,
        };
        const stamp = store.hash(
          'apply',
          JSON.stringify([
            user.id,
            user.csrf,
            r.id,
            r.domain,
            r.version,
            contract.until,
            { ...p, revoked: null },
            terms,
            grant,
          ])
        );
        if (!preview) {
          check(
            Number.isSafeInteger(at) && at <= now && now - at < 5 * minute && safeEqualText(stamp, field(f, 'stamp')),
            409
          );
        }
        checkCampaign(store, user, p, contract.plan, r.domain, '');
        check(!db.get('SELECT 1 FROM grants WHERE domain=?', [r.domain]), 409);
        check(!db.get('SELECT 1 FROM admission_period WHERE domain=?', [r.domain]), 409);
        if (preview) {
          const hold = db.get<{ expires: number }>(
            'SELECT expires FROM promotion_hold WHERE domain=? AND promotion=? AND expires>?',
            [r.domain, p.id, now]
          );
          const expires = Math.min(hold?.expires ?? at + 5 * minute, p.ends, user.issued + 10 * minute);
          store.event(user.id, 'promotion_preview', p.id, 'commerce');
          db.run('INSERT OR REPLACE INTO promotion_hold VALUES(?,?,?,?,?)', [r.domain, p.id, user.id, stamp, expires]);
          return { r, p, grant, stamp, contract, expires };
        }
        check(
          db.run('DELETE FROM promotion_hold WHERE domain=? AND stamp=? AND expires>?', [r.domain, stamp, now]).changes,
          409
        );
        grant.at = now;
        if (p.kind === 'days') grant.until = Math.max(contract.until, grant.at) + p.amount * day;
        db.run('INSERT INTO grants VALUES(?,?,?,?,?,?)', [
          r.domain,
          p.id,
          user.id,
          grant.at,
          grant.quoteCents,
          grant.until,
        ]);
        db.run('INSERT INTO promotion_receipt VALUES(?,?,?,?,?,?)', [
          r.domain,
          stamp,
          id,
          field(f, 'version'),
          at,
          JSON.stringify(terms),
        ]);
        // A discount records a quote only. Its ownership check cannot renew
        // proof or reopen a page during the public reading grace period.
        if (p.kind === 'days') {
          if (verified) {
            // Transferred pages still require explicit renewal by the new team.
            const transferred = db.get('SELECT 1 FROM team_transfer WHERE domain=?', [r.domain]);
            db.run('UPDATE pages SET verified=? WHERE id=?', [transferred ? 0 : grant.at, id]);
          }
          db.run('UPDATE platforms SET until=? WHERE domain=?', [grant.until, r.domain]);
          if (contract.until <= grant.at) resumeMonitoring(store, r.domain, user.id, grant.at);
          db.run("UPDATE pages SET version=version+1,dirty=1,updated=? WHERE domain=? AND state='active'", [
            grant.at,
            r.domain,
          ]);
        }
        store.event(user.id, 'redeem', p.id, 'commerce');
        return null;
      });
      if (!result) return c.redirect(url(c, '/page?id=' + id + '&tab=term'), 303);
      const { r, p, grant, stamp, contract } = result;
      return c.html(
        page(
          c,
          'management',
          tr('Confirm promotion', 'Kampanyayı doğrulayın'),
          `<p>${r.domain} · ${PLANS[contract.plan].name} · ${summary(c, grant, contract.plan)}</p><p>${tr('Apply before', 'Son onay zamanı')} · ${new Date(result.expires).toISOString().slice(0, 19).replace('T', ' ')} UTC · ${tr('After signing in again, enter the code again.', 'Tekrar giriş yaptıktan sonra kodu yeniden girin.')}</p>${p.kind === 'days' ? '<p>' + tr('Estimated end date. Days start at confirmation or the end of current service, whichever is later.', 'Tahmini bitiştir. Ek günler onay anında veya mevcut hizmetin bitişinde, hangisi daha geçse o zaman başlar.') + '</p>' : ''}<p>${tr('This uses your one promotion for this platform.', 'Bu işlem platformun tek kampanya hakkını kullanır.')}</p>` +
            form(
              c,
              '/redeem',
              revision(r) +
                hidden('promotion', p.id) +
                hidden('stamp', stamp) +
                hidden('at', grant.at) +
                button(tr('Apply promotion', 'Kampanyayı uygula'), 'apply'),
              user
            ) +
            link(c, '/page?id=' + id + '&tab=term', tr('Cancel', 'Vazgeç')),
          user
        )
      );
    } catch (error) {
      if (!(error instanceof AppError) || error.status !== 422) throw error;
      const { role, r, contract } = getPage(store, id, user);
      check(role === 'owner' && contract, 403);
      return c.html(
        page(
          c,
          'management',
          tr('Check your promotion', 'Kampanyayı kontrol edin'),
          `<p role="alert" autofocus tabindex="-1">${tr('Check the code, dates, plan and account. No change was made.', 'Kod, tarih, paket ve hesap bilgilerini kontrol edin. Değişiklik yapılmadı.')}</p>` +
            benefit(c, store, r, user) +
            link(c, '/page?id=' + id + '&tab=term', tr('Service term', 'Hizmet süresi')),
          user
        ),
        422
      );
    }
  });
}
