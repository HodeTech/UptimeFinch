import type { Context, Hono } from 'hono';
import { escapeHtml as esc } from '../web/html.ts';
import { hidden } from '../web/staff-session.ts';
import { readForm } from '../web/http.ts';
import { minute, address, ensure, plan, ref, type Session } from './identity.ts';
import { PLANS } from '../services/commercial.ts';
import { type Invitation, type Role, type Ticket, roles } from './operations.ts';
import { type Pages, type Action, type Article, type Proposal } from './pages.ts';
import { pagination, nextPage, view, type View, get, input, select, submit } from './view.ts';
import { type State, type Billing } from './billing.ts';
import { parsePublicTransfer } from '../services/public-transfer.ts';

export const money = (cents: number) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(cents / 100);
export function status(ui: View, value: State) {
  return ui.t(
    value,
    {
      active: 'Etkin',
      grace: 'Ek süre',
      expired: 'Süresi doldu',
      trial: 'Deneme',
      sponsored: 'Sponsorlu',
      ending: 'Yenilenmeyecek',
      closed: 'Kapalı',
    }[value]
  );
}
export function deadline(ui: View, until: number, now: number, zone = 'UTC') {
  const hours = Math.ceil(Math.max(0, until - now) / 3600000);
  return `${ui.time(until, zone)} · ${hours < 24 ? hours + ui.t(' hours left', ' saat kaldı') : Math.ceil(hours / 24) + ui.t(' days left', ' gün kaldı')}`;
}
export function changeLabel(kind: Action, ui: View) {
  const { t } = ui;
  return {
    article: t('Publish bilingual update', 'İki dilde duyuru yayınla'),
    appearance: t('Page settings', 'Sayfa ayarları'),
    bind: t('Open local reader', 'Yerel okuyucuyu aç'),
    sender: t('Allow test messages', 'Test gönderimine izin ver'),
    retire: t('Retire workspace', 'Çalışma alanını kapat'),
    export: t('Request public export', 'Dışa aktarım iste'),
    import: t('Import archive', 'Arşivi içe aktar'),
    reverse: t('Reverse import', 'İçe aktarımı geri al'),
    rotate: t('Rotate test credentials', 'Test erişimini yenile'),
  }[kind];
}
function roleNames(ui: View) {
  const { t } = ui;
  return {
    owner: t('Owner', 'Sahip'),
    admin: t('Administrator', 'Yönetici'),
    operator: t('Product operator', 'Ürün sorumlusu'),
    publisher: t('Publisher', 'Yayıncı'),
    responder: t('Responder', 'Müdahale ekibi'),
    billing: t('Billing', 'Finans'),
    privacy: t('Privacy', 'Gizlilik'),
    viewer: t('Viewer', 'Okuyucu'),
  };
}
type Send = (action: string, title: string, body?: string) => string;
function team(pages: Pages, id: string, s: Session, ui: View, send: Send) {
  const { ops } = pages,
    { t } = ui;
  const names = roleNames(ui);
  const roster = ops.roster(id);
  const pending = ops.db.all<Invitation>("SELECT * FROM team_requests WHERE id=? AND expires>? AND state='pending'", [
    id,
    ops.now,
  ]);
  const removals = ops.db.all<{ request: string; target: string; role: Role; issuer: string }>(
    'SELECT * FROM removal_requests WHERE id=? AND expires>?',
    [id, ops.now]
  );
  return `<section><h2>${t('Team and roles', 'Ekip ve roller')} · ${ops.seats(id)} / ${PLANS[ops.billing.state(id).plan].staff}</h2>
   <p>${t('Two administrators, two publishers and a responder are required for local publication. One person can hold several roles.', 'Yerel yayın için iki yönetici, iki yayıncı ve bir müdahale görevlisi gerekir. Bir kişi birden fazla rol üstlenebilir.')}</p>
   ${roster
     .map(
       (m) =>
         `<article>${esc(m.email)} · ${names[m.role]}${
           m.role !== 'owner' && m.subject !== s.subject
             ? send(
                 'remove',
                 t('Request removal', 'Rolü kaldırma talebi'),
                 hidden('target', m.subject) + hidden('role', m.role)
               )
             : ''
         }</article>`
     )
     .join('')}
   ${removals
     .filter((r) => r.issuer !== s.subject && r.target !== s.subject)
     .map((r) =>
       send(
         'revoke',
         t('Approve removal', 'Kaldırmayı onayla') +
           ' · ' +
           names[r.role] +
           ' · ' +
           roster.find((m) => m.subject === r.target)?.email,
         hidden('request', r.request)
       )
     )
     .join('')}</section>
   <section><h2>${t('Invite or assign a role', 'Davet et veya rol ata')}</h2>${send(
     'invite',
     t('Reserve seat', 'Koltuk ayır'),
     input(
       'email',
       t('Verified test email', 'Doğrulanmış test e-postası'),
       ops.apps.get(id).nominee,
       'type="email" required'
     ) +
       select(
         'role',
         t('Role', 'Rol'),
         Object.fromEntries(roles.filter((r) => r === 'billing' || ops.billing.active(id)).map((r) => [r, names[r]])),
         'viewer'
       )
   )}
    <p>${t('For small teams, workforce can independently review when no other administrator can approve. Sign in with the invited address to accept.', 'Başka bir yönetici onaylayamıyorsa UptimeFinch ekibi bağımsız inceleme yapabilir. Kabul için davet edilen hesapla giriş yapın.')}</p>
    ${pending
      .map(
        (r) =>
          `<article>${esc(r.email)} · ${names[r.role]} · ${ui.time(r.expires)}<div class="row">${
            !r.approver && r.issuer !== s.subject && r.email !== ops.apps.accounts.account(s.subject).email
              ? send('approve-seat', t('Approve', 'Onayla'), hidden('request', r.request))
              : ''
          }${send('cancel-seat', t('Revoke invitation', 'Daveti iptal et'), hidden('request', r.request))}</div></article>`
      )
      .join('')}</section>`;
}
function settings(pages: Pages, id: string, ui: View, send: Send, admin: boolean) {
  const { t } = ui;
  const { page, m, binding } = pages.target(id);
  const a = pages.ops.apps.get(id);
  const result = pages.db.get<{ stored: number; duplicates: number; at: number }>(
    'SELECT * FROM receipt_checks WHERE id=?',
    [id]
  );
  const imports = pages.db.all<{ digest: string; payload: string }>(
    `SELECT digest,payload FROM local_imports i JOIN page_proposals p USING(request,id)
    WHERE i.id=? AND reversed IS NULL LIMIT 10`,
    [id]
  );
  return `<section><h2>${t('Appearance', 'Görünüm')}</h2>${send(
    'appearance',
    t('Submit changes for review', 'Değişiklikleri incelemeye gönder'),
    input('brand', t('Brand', 'Marka'), page.brand_name) +
      input('en', 'English', page.title_en) +
      input('tr', 'Türkçe', page.title_tr) +
      select('locale', t('Default language', 'Varsayılan dil'), { tr: 'Türkçe', en: 'English' }, pages.locale(id))
  )}</section>
    <section><h2>${t('Domains and integration', 'Alan adları ve entegrasyon')}</h2><p>${esc(a.host)} · ${t('DNS and TLS pending', 'DNS ve TLS bekleniyor')}</p>
    <p>${esc(m.page.hostname)} · ${t('local test', 'yerel test')}</p>
    <p>${t('Independent bulletin', 'Bağımsız bülten')} · <a href="${esc(m.page.fallbackUrl)}">${esc(m.page.fallbackUrl)}</a></p>
    ${m.components.map((c) => `<article>${esc(c.labels[ui.lang])} · ${esc(c.source.kind)}</article>`).join('')}
    ${result ? `<p>${ui.time(result.at)} · ${result.stored} ${t('stored', 'kayıt')} · ${result.duplicates} ${t('duplicates', 'tekrar')}</p>` : ''}
    ${!binding && m.components.some((c) => c.source.kind !== 'manual') ? `<div class="row">${send('prepare', t('Prepare test source', 'Test kaynağını hazırla'))}${send('signal', t('Send first minute', 'İlk dakikayı gönder'))}${send('rotate', changeLabel('rotate', ui))}</div>` : ''}
    ${admin && !binding && pages.ops.coverage(id) ? send('bind', changeLabel('bind', ui)) : ''}
    </section><section><h2>${t('Public archive', 'Genel arşiv')}</h2>${binding ? send('export', changeLabel('export', ui), select('purpose', t('Purpose', 'Amaç'), { review: t('Review', 'İnceleme'), migration: t('Migration', 'Taşıma') }) + select('language', t('Language', 'Dil'), { en: 'English', tr: 'Türkçe' }, ui.lang)) : ''}
    ${send('import', t('Preview import', 'İçe aktarımı önizle'), `<label>uptimefinch-public-v1<textarea required rows="4" name="data"></textarea></label>`)}
    ${imports.map((i) => `<details><summary>${esc(i.digest)}</summary><pre>${esc(i.payload)}</pre>${send('reverse', changeLabel('reverse', ui), hidden('data', i.digest))}</details>`).join('')}</section>
    ${admin ? `<section><details><summary>${changeLabel('retire', ui)}</summary><p>${t('Export first. After separate approval, access ends and bindings are retired. Published pages require a withdrawal bulletin.', 'Önce dışa aktarın. Ayrı onaydan sonra erişim ve yayın sona erer. Yayınlanmış sayfalar için kapanış bülteni gerekir.')}</p>${send('retire', changeLabel('retire', ui))}</details></section>` : ''}`;
}
function compose(pages: Pages, id: string, ui: View, send: Send, responder: boolean) {
  const { t } = ui,
    { m, db, scope } = pages.target(id);
  const list = db.all<{ current: number; key: string; revision: number; text: string; stage: string; created_at: string }>(
    `SELECT r.key,u.revision,u.text,u.stage,u.created_at,
      u.revision=(SELECT MAX(v.revision) FROM updates v WHERE v.report_id=r.id AND v.action<>'translate' AND v.public_visible=1
        AND v.logical_event_id=(SELECT logical_event_id FROM updates WHERE report_id=r.id AND action='publish' ORDER BY revision DESC LIMIT 1)) current
        FROM updates u
    JOIN reports r ON u.report_id=r.id WHERE u.page_id=? AND u.public_visible=1 AND u.masked_at IS NULL AND u.action<>'translate' ORDER BY u.rowid DESC LIMIT 40`,
    [scope.pageId]
  );
  const stats = pages.stats(id);
  return `<section><h2>${t('Incident or maintenance', 'Olay veya bakım')}</h2>
    ${send(
      'article',
      t('Preview and request approval', 'Önizle ve onaya gönder'),
      select(
        'report',
        t('Update', 'Güncelleme'),
        Object.fromEntries([
          ['new', t('New report', 'Yeni kayıt')],
          ...list.filter((row) => row.current).map((row) => [row.key, row.text.slice(0, 48)]),
        ])
      ) +
        select(
          'key',
          t('Affected service', 'Etkilenen hizmet'),
          Object.fromEntries(m.components.map((c) => [c.key, c.labels[ui.lang]]))
        ) +
        select('stage', t('Stage', 'Aşama'), {
          investigating: t('Investigating', 'İnceleniyor'),
          identified: t('Identified', 'Neden belirlendi'),
          monitoring: t('Monitoring', 'İzleniyor'),
          resolved: t('Resolved', 'Çözüldü'),
          scheduled: t('Scheduled', 'Planlandı'),
          cancelled: t('Cancelled', 'İptal edildi'),
          completed: t('Completed', 'Tamamlandı'),
        }) +
        `<div class="grid"><label>English<textarea required rows="4" name="en" maxlength="1000"></textarea></label><label>Türkçe<textarea required rows="4" name="tr" maxlength="1000"></textarea></label></div>` +
        input('next', t('Next update · UTC', 'Sonraki güncelleme · UTC'), pages.suggestedNext(), '') +
        `<details><summary>${t('Maintenance window or correction', 'Bakım aralığı veya düzeltme')}</summary>${input('begins', t('Starts · UTC', 'Başlangıç · UTC'), '', 'placeholder="2027-03-25T08:00:00Z"')}${input('ends', t('Ends · UTC', 'Bitiş · UTC'), '', 'placeholder="2027-03-25T09:00:00Z"')}${input('source', t('Correct source revision', 'Düzeltilecek sürüm'), '', 'type="number" min="1"')}</details>` +
        (stats.sender
          ? `<label><input type="checkbox" name="notify" value="yes"> ${t('Also notify eligible test subscribers', 'Uygun test abonelerine de gönder')} (≤ ${stats.subscribers})</label>`
          : `<p>${t('Test email held', 'Test e-postaları bekletiliyor')}</p>`)
    )}
      </section><section><h2>${t('Timeline', 'Geçmiş')}</h2>${list
        .map(
          (row) => `<article>#${row.revision} · ${esc(row.stage)} · ${esc(row.created_at)}<p>${esc(row.text)}</p>
        ${responder && row.current && ['monitoring', 'awaiting-verification'].includes(row.stage) ? send('verify', t('Verify recovery', 'Düzelmeyi doğrula'), hidden('report', row.key) + hidden('expected', row.revision)) : ''}</article>`
        )
        .join('')}</section>`;
}
export function invoices(orders: ReturnType<Billing['history']>, ui: View) {
  return orders
    .map(
      (o) => `<article><strong>${money(o.amount)}</strong> · ${esc(o.status)} · ${ui.time(o.issued)}<br>
    <p>${PLANS[o.plan].name} · ${ui.time(o.period_start)} → ${ui.time(o.period_end)}</p>
    <small>${esc(o.invoice)} · ${ui.t('Refunded', 'İade')} ${money(o.refunded)}</small></article>`
    )
    .join('');
}
function finance(pages: Pages, id: string, ui: View, send: Send) {
  const { t } = ui;
  const { billing } = pages.ops;
  const term = billing.state(id),
    history = billing.history(id);
  const use = pages.ops.usage(id);
  const metrics = {
    staff: t('Seats', 'Kullanıcı'),
    pages: t('Pages', 'Sayfa'),
    hostnames: t('Domains', 'Alan adı'),
    components: t('Most services on a page', 'Sayfa başına en çok hizmet'),
    checks: t('Checks', 'Kontrol'),
    series: t('Series', 'Seri'),
    subscribers: t('Subscribers', 'Abone'),
    email: t('Reserved emails this month', 'Bu ay ayrılan e-posta'),
  };
  const planOptions = Object.fromEntries(
    Object.entries(PLANS)
      .filter(
        ([key]) =>
          plan(key) &&
          (key === term.plan || (['expired', 'trial'].includes(term.state) && use.pages === 1 && pages.ops.fits(id, key)))
      )
      .map(([k, v]) => [k, v.name + ' · ' + money(v.monthlyCents)])
  );
  const settled = history.find((o) => o.invoice === term.source && o.status === 'paid');
  const quote = history.find((o) => o.status === 'quoted' && o.expires > pages.ops.now);
  return `<section><h2>${t('Billing · simulator', 'Ödeme · simülasyon')}</h2>
    <p>${t('Current term', 'Mevcut dönem')} · ${status(ui, term.state)} · ${ui.time(term.grace ?? term.until)}</p>
    ${term.state === 'sponsored' ? `<p>${t('Sponsor covers this term', 'Bu dönemi sponsor karşılıyor')} · $0</p>` : ''}
    <details><summary>${t('Usage and capacity', 'Kullanım ve kapasite')}</summary>${(Object.keys(metrics) as (keyof typeof metrics)[]).map((k) => `<p>${metrics[k]} · ${use[k]} / ${PLANS[term.plan][k]}</p>`).join('')}</details>
    <p>${term.state === 'active' ? t('Next estimated amount', 'Tahmini sonraki tutar') + ' · ' + money(PLANS[term.plan].monthlyCents) : t('No scheduled payment', 'Planlı ödeme yok')}</p>
    ${
      quote
        ? send(
            'accept',
            t('Accept test quote', 'Test teklifini kabul et'),
            hidden('invoice', quote.invoice) +
              `<p>${PLANS[quote.plan].name} · ${money(quote.amount)} USD · ${ui.time(quote.period_start)} → ${ui.time(quote.period_end)} · ${t('30 days, zero test tax, no auto-renewal. Valid until', '30 gün, test vergisi sıfır, otomatik yenileme yok. Geçerlilik sonu')} ${ui.time(quote.expires)}</p>`
          )
        : !history.some((o) => ['pending', 'failed'].includes(o.status)) && !['ending', 'sponsored'].includes(term.state)
          ? send(
              'quote',
              t('Request test quote', 'Test teklifi oluştur'),
              select(
                'offer',
                t('Available plans within current usage', 'Mevcut kullanıma uygun paketler'),
                planOptions,
                term.plan
              )
            )
          : ''
    }
    ${settled && !history.some((o) => ['pending', 'failed'].includes(o.status)) ? send('cancel', t('Cancel renewal', 'Yenilemeyi iptal et'), hidden('invoice', settled.invoice) + hidden('version', settled.version)) : ''}
    </section><section><h2>${t('Invoices and attempts', 'Fatura ve denemeler')}</h2>${invoices(history, ui) || t('No invoices yet.', 'Henüz fatura yok.')}</section>`;
}
export function conversation(data: ReturnType<OperationsTicket>, ui: View, staff: boolean, send: Send) {
  const { item, messages } = data,
    { t } = ui;
  const done = ['resolved', 'closed'].includes(item.state);
  const publicActions: Record<string, string> = staff
    ? done
      ? { close: t('Close', 'Kapat') }
      : { reply: t('Customer reply', 'Müşteriye yanıt'), resolve: t('Resolve', 'Çöz') }
    : done
      ? { reopen: t('Reopen', 'Yeniden aç') }
      : { reply: t('Reply', 'Yanıt') };
  const key = hidden('ticket', item.ticket) + hidden('version', item.version);
  return `<section><h2>${esc(item.subject)} · ${esc(item.state)}</h2>
    ${messages.map((r) => `<article class="${r.internal ? 'notice' : ''}">${r.internal ? t('Internal', 'İç not') : esc(r.author)} · ${ui.time(r.at)}<p>${esc(r.body)}</p></article>`).join('')}
    ${send(
      'reply',
      t('Send response', 'Yanıtla'),
      key +
        select('kind', t('Action', 'İşlem'), publicActions) +
        input('body', t('Public reply', 'Müşterinin göreceği yanıt'))
    )}
    ${
      staff
        ? `<details><summary>${t('Internal only', 'Yalnızca ekip')}</summary>${send(
            'reply',
            t('Save private note', 'Özel not kaydet'),
            key +
              select(
                'kind',
                t('Action', 'İşlem'),
                done ? { note: t('Note', 'Not') } : { note: t('Note', 'Not'), escalate: t('Escalate', 'Önceliği yükselt') }
              ) +
              input('body', t('Internal note', 'İç not'))
          )}</details>`
        : ''
    }</section>`;
}
type OperationsTicket = Pages['ops']['ticket'];
function help(pages: Pages, id: string, s: Session, ui: View, send: Send, offset: number) {
  const { t } = ui;
  const finance = pages.ops.grants(id, s.subject).includes('billing');
  const tickets = pages.db.all<Ticket>(
    "SELECT * FROM cases WHERE id=? AND customer=? AND (category<>'billing' OR ?) ORDER BY changed DESC,ticket LIMIT 26 OFFSET ?",
    [id, s.subject, Number(finance), offset]
  );
  return `<section><h2>${t('Request help', 'Destek iste')}</h2>${send(
    'open',
    t('Create ticket', 'Talep oluştur'),
    input('subject', t('Subject', 'Konu')) +
      select('category', t('Category', 'Kategori'), {
        service: t('Service', 'Hizmet'),
        access: t('Access', 'Erişim'),
        ...(finance ? { billing: t('Billing', 'Ödeme') } : {}),
      }) +
      select('priority', t('Priority', 'Öncelik'), { normal: t('Normal', 'Normal'), urgent: t('Urgent', 'Acil') }) +
      input('body', t('Message · omit private data', 'Mesaj · özel veri eklemeyin'))
  )}</section>
    ${tickets.length > 25 ? nextPage(ui, '/workspace?id=' + id + '&tab=support', offset) : ''}${tickets
      .slice(0, 25)
      .map((item) => conversation(pages.ops.ticket(item.ticket, s.subject), ui, false, send))
      .join('')}`;
}
function pending(pages: Pages, id: string, s: Session, ui: View, send: Send, admin: boolean, publisher: boolean) {
  const { t } = ui;
  return pages.db
    .all<Proposal>(
      `SELECT p.*,e.approver export_ready FROM page_proposals p LEFT JOIN export_reviews e USING(request)
       WHERE p.id=? AND p.applied IS NULL AND p.expires>? AND (p.author=? OR (p.kind='article' AND ?) OR (p.kind<>'article' AND ?))
       ORDER BY p.rowid DESC LIMIT 20`,
      [id, pages.ops.now, s.subject, Number(publisher), Number(admin)]
    )
    .map((p) => {
      const item: Article | undefined = p.kind === 'article' ? JSON.parse(p.payload) : undefined;
      const isImport = p.kind === 'import';
      const count = isImport ? JSON.parse(p.payload).updates.length : 0;
      return `<section><h2>${changeLabel(p.kind, ui)} · #${p.version}</h2><small>${ui.time(p.expires)}</small>
        ${
          item
            ? `<p>${esc(item.report)} · ${esc(item.key)} · ${esc(item.stage)}
            ${item.source ? ' · #' + item.source : ''} ${item.next ? esc(item.next) : ''} ${item.begins ? esc(item.begins) + ' → ' + esc(item.ends ?? '') : ''} · ${item.notify ? t('Page and test email', 'Sayfa ve test e-postası') : t('Page only', 'Yalnızca sayfa')}</p><div class="grid"><article lang="en">${esc(item.en)}</article><article lang="tr">${esc(item.tr)}</article></div>`
            : `${isImport ? count + ' ' + t('revisions', 'sürüm') : ''}<details><summary>${t('Review details', 'Ayrıntıları incele')}</summary><pre>${esc(p.payload)}</pre></details>`
        }
        ${p.export_ready ? (p.author === s.subject ? send('download', t('Download once', 'Bir kez indir'), hidden('request', p.request)) : t('Approved', 'Onaylandı')) : p.author === s.subject ? t('Waiting for another reviewer', 'Bağımsız onay bekleniyor') : send('approve', t('Approve this revision', 'Bu sürümü onayla'), hidden('request', p.request))}</section>`;
    })
    .join('');
}
export function mountWorkspace(
  app: Hono,
  pages: Pages,
  ready: (c: Context) => Session,
  check: (s: Session, f: URLSearchParams) => void
) {
  const { ops } = pages;
  app.get('/workspace', (c) => {
    const s = ready(c),
      id = c.req.query('id') ?? '',
      ui = view(c, s.csrf),
      { link, t, form, page } = ui;
    const grants = ops.grants(id, s.subject);
    const has = (...options: Role[]) => options.some((r) => grants.includes(r));
    const admin = has('admin', 'owner'),
      operator = admin || has('operator'),
      editor = has('responder', 'publisher');
    const { m, page: record, binding } = pages.target(id);
    const term = ops.billing.state(id);
    const tab = c.req.query('tab') ?? 'home';
    const path = '/workspace?id=' + id;
    const send: Send = (action, title, body = '') =>
      form(
        '/workspace',
        hidden('id', id) +
          hidden('tab', tab) +
          hidden('revision', record.editorial_version) +
          body +
          (s.issued + 5 * minute <= ops.now && !['open', 'reply', 'hold'].includes(action)
            ? input(
                'fresh',
                t('New authenticator code', 'Yeni doğrulama kodu'),
                '',
                'required inputmode="numeric" pattern="[0-9]{6}"'
              )
            : '') +
          submit(title, action)
      );
    const tabs: Record<string, [string, () => string]> = {
      home: [
        t('Overview', 'Genel bakış'),
        () => {
          const stats = pages.stats(id);
          const read = binding
            ? `<a href="http://${esc(binding.hostname)}:8899/">${t('Open local status page', 'Yerel durum sayfasını aç')}</a>`
            : t('Private preview', 'Özel önizleme');
          return `<section><h2>${esc(ui.lang === 'en' ? record.title_en : record.title_tr)}</h2>${read}
       <p>${t('Page revision', 'Sayfa sürümü')} ${record.editorial_version} · ${t('Last projection', 'Son yayın')} ${record.last_published_revision}</p>
       <p>${t('Test reader requirements', 'Test yayını koşulları')} · ${ops.coverage(id) ? t('Team ready', 'Ekip hazır') : t('Assign two administrators, two publishers and a responder.', 'İki yönetici, iki yayıncı ve bir müdahale görevlisi atayın.')}</p>
       ${admin ? link(path + '&tab=team', t('Manage seats', 'Ekibi yönet')) : ''}</section>
       ${
         admin || editor || has('privacy')
           ? `<section><h2>${t('Test delivery', 'Test gönderimi')}</h2><p>${stats.subscribers} ${t('verified subscriptions', 'doğrulanmış abonelik')} · ${stats.sender ? t('Sink enabled', 'Test kutusu etkin') : t('Held', 'Beklemede')}</p>
       ${stats.delivery.map((r) => esc(r.state) + ' · ' + r.n).join(' / ')}
       ${admin && binding ? (stats.sender ? send('hold', t('Hold messages', 'Gönderimi durdur')) : send('sender', changeLabel('sender', ui))) : ''}</section>`
           : ''
       }
       ${pending(pages, id, s, ui, send, admin, has('publisher'))}`;
        },
      ],
    };
    if (admin) tabs.team = [t('Team', 'Ekip'), () => team(pages, id, s, ui, send)];
    if (operator) tabs.settings = [t('Page and sources', 'Sayfa ve kaynaklar'), () => settings(pages, id, ui, send, admin)];
    if (editor) tabs.incident = [t('Updates', 'Duyurular'), () => compose(pages, id, ui, send, has('responder'))];
    if (has('billing')) tabs.billing = [t('Billing', 'Ödemeler'), () => finance(pages, id, ui, send)];
    tabs.support = [t('Support', 'Destek'), () => help(pages, id, s, ui, send, pagination(c))];
    ensure(Object.hasOwn(tabs, tab), 403);
    return c.html(
      page(
        m.page.productName,
        `${link('/applications', t('Platforms', 'Platformlar'))} · ${esc(ops.apps.get(id).domain)}
    ${admin || has('billing') ? `<p><span class="tag">${PLANS[term.plan].name} · ${status(ui, term.state)}</span> ${deadline(ui, term.grace ?? term.until, ops.now, ops.apps.accounts.account(s.subject).zone)}</p>` : ''}
    <nav>${Object.entries(tabs)
      .map(([key, [name]]) =>
        key === tab ? `<span class="tag" aria-current="page">${name}</span>` : link(path + '&tab=' + key, name)
      )
      .join('')}</nav>${tabs[tab]![1]()}`
      )
    );
  });
  app.post('/workspace', async (c) => {
    const form = await readForm(c, 1600 * 1024),
      s = ready(c),
      actor = s.subject,
      f = get(form),
      ui = view(c, s.csrf);
    check(s, form);
    const action = f('action'),
      id = f('id'),
      request = f('request');
    if (!['open', 'reply', 'hold'].includes(action)) ops.apps.accounts.fresh(s, f('fresh'));
    if (action === 'join') {
      ops.accept(request, actor);
      return c.redirect(ui.url('/signin'), 303);
    }
    ops.grants(id, actor);
    if (action === 'download')
      return c.body(pages.download(id, s, request), 200, {
        'Content-Type': 'application/json',
        'Content-Disposition': 'attachment; filename="public-history.json"',
        'Cache-Control': 'no-store',
      });
    let tab = f('tab');
    if (action === 'approve-seat' || action === 'cancel-seat') ensure(ops.pending(request).id === id, 403);
    if (action === 'revoke')
      ensure(ops.db.get('SELECT 1 FROM removal_requests WHERE id=? AND request=?', [id, request]), 403);
    if (action === 'reply') ensure(ops.db.get('SELECT 1 FROM cases WHERE id=? AND ticket=?', [id, f('ticket')]), 403);
    if (action === 'invite') ops.invite(id, actor, address(f('email')), f('role'));
    else if (action === 'approve-seat' || action === 'cancel-seat')
      ops.reviewSeat(request, actor, action === 'approve-seat' ? 'approve' : 'cancel');
    else if (action === 'remove') ops.remove(id, actor, f('target'), f('role'));
    else if (action === 'revoke') ops.revoke(request, actor);
    else if (action === 'open') ops.open(id, actor, f('subject'), f('category'), f('priority'), ui.lang, f('body'));
    else if (action === 'reply') ops.reply(f('ticket'), Number(f('version')), actor, false, f('kind'), f('body'));
    else if (['quote', 'accept', 'cancel'].includes(action)) {
      ops.require(id, actor, ['billing'], false);
      if (action === 'quote') {
        const offer = f('offer');
        ensure(plan(offer));
        ops.billing.quote(id, actor, offer);
      }
      if (action === 'accept') ops.billing.accept(id, f('invoice'), actor);
      if (action === 'cancel')
        ensure(ops.billing.simulate(id, f('invoice'), 'cancelled', Number(f('version')) + 1) === 'applied', 409);
    } else if (action === 'prepare') pages.prepare(id, actor);
    else if (action === 'signal') await pages.signal(id, actor);
    else if (action === 'hold') {
      ops.require(id, actor, ['owner', 'admin'], false);
      pages.runtime.delivery.hold(pages.target(id).scope.envId, 'operator', actor);
    } else if (action === 'approve') {
      pages.approve(id, s, request);
      if (ops.billing.state(id).state === 'closed') return c.redirect(ui.url('/applications'), 303);
    } else if (action === 'verify') pages.verify(id, s, f('report'), Number(f('expected')));
    else {
      const revision = Number(f('revision'));
      if (action === 'article') {
        const stage = f('stage');
        const item: Article = {
          report: f('report') === 'new' ? ref() : f('report'),
          key: f('key'),
          en: f('en'),
          tr: f('tr'),
          stage,
          next: ['scheduled', 'completed', 'cancelled', 'resolved'].includes(stage) ? null : f('next'),
          notify: f('notify') === 'yes',
          ...(f('source') ? { source: Number(f('source')) } : {}),
          ...(f('begins') ? { begins: f('begins'), ends: f('ends') } : {}),
        };
        pages.propose(id, s, 'article', revision, JSON.stringify(item));
      } else if (action === 'appearance')
        pages.propose(
          id,
          s,
          'appearance',
          revision,
          JSON.stringify({ brand: f('brand'), en: f('en'), tr: f('tr'), locale: f('locale') })
        );
      else if (action === 'export')
        pages.propose(id, s, 'export', revision, JSON.stringify({ lang: f('language'), purpose: f('purpose') }));
      else if (action === 'import') {
        parsePublicTransfer(f('data'));
        pages.propose(id, s, 'import', revision, f('data'));
      } else if (
        action === 'bind' ||
        action === 'sender' ||
        action === 'rotate' ||
        action === 'retire' ||
        action === 'reverse'
      )
        pages.propose(id, s, action, revision, f('data'));
      else ensure(false);
      tab = 'home';
    }
    return c.redirect(ui.url('/workspace?id=' + id + '&tab=' + encodeURIComponent(tab)), 303);
  });
}
