import type { Context, Hono } from 'hono';
import { ContractError } from '../domain/contracts.ts';
import { AppError } from '../lib/errors.ts';
import { escapeHtml as esc } from '../web/html.ts';
import { hidden } from '../web/staff-session.ts';
import { readForm } from '../web/http.ts';
import { minute, address, ensure, plan, ref, type Session } from './identity.ts';
import { PLANS } from '../services/commercial.ts';
import { type Invitation, type Role, type Ticket, roles } from './operations.ts';
import {
  CorrectionError,
  storedArticle,
  requiresActivePlan,
  type Pages,
  type Action,
  type Article,
  type Composition,
  type Proposal,
} from './pages.ts';
import { pagination, pageLinks, view, type View, get, input, select, submit } from './view.ts';
import { type State, type Billing } from './billing.ts';
import { parseOnboardingManifest } from '../integrations/onboarding.ts';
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
  const difference = Math.max(0, until - now);
  const hours = Math.floor(difference / 3600000);
  const days = Math.floor(hours / 24);
  const minutes = Math.floor(difference / 60000);
  let remaining = ui.t('Expired', 'Süresi doldu');
  if (days) remaining = days + ui.t(days === 1 ? ' day left' : ' days left', ' gün kaldı');
  else if (hours) remaining = hours + ui.t(hours === 1 ? ' hour left' : ' hours left', ' saat kaldı');
  else if (minutes) remaining = minutes + ui.t(minutes === 1 ? ' minute left' : ' minutes left', ' dakika kaldı');
  else if (difference) remaining = ui.t('Less than a minute left', 'Bir dakikadan az kaldı');
  const utc = zone === 'UTC' ? '' : `<details><summary>UTC</summary>${ui.time(until)}</details>`;
  return `${ui.time(until, zone)} · <strong>${remaining}</strong>${utc}`;
}
export function changeLabel(kind: Action, ui: View) {
  const { t } = ui;
  return {
    abandon: t('Review closure without resending', 'Tekrar göndermeden kapatmayı incele'),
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
export function roleNames(ui: View) {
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
  const members = new Map<string, { email: string; roles: Role[] }>();
  for (const { subject, email, role } of roster) {
    const member = members.get(subject) ?? { email, roles: [] };
    member.roles.push(role);
    members.set(subject, member);
  }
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
   ${Array.from(members, ([subject, member]) => {
     const removable = member.roles.filter((role) => role !== 'owner' && subject !== s.subject);
     const actions = removable
       .map((role) =>
         send(
           'remove',
           t('Request removal', 'Rolü kaldırma talebi') + ' · ' + names[role],
           hidden('target', subject) + hidden('role', role)
         )
       )
       .join('');
     const manage = actions
       ? `<details><summary>${t('Manage roles', 'Rolleri yönet')}</summary>${actions}</details>`
       : '';
     return `<article class="member"><div class="row"><strong>${esc(member.email)}</strong>
      ${member.roles.map((role) => `<span class="tag">${names[role]}</span>`).join('')}</div>
      ${manage}</article>`;
   }).join('')}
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
function manifestEditor(m: ReturnType<Pages['presentation']>, active: boolean, { t }: View, send: Send) {
  const json = esc(JSON.stringify(m, null, 2));
  if (!active) return `<pre>${json}</pre>`;
  const editor = `<label>JSON v1<textarea name="document" rows="12" required>${json}</textarea></label>`;
  return `<p>${t('Only page titles and service labels may change. Other changes require a new review.', 'Yalnızca sayfa başlıkları ve hizmet adları değiştirilebilir. Diğer değişiklikler yeni inceleme gerektirir.')}</p>
    ${send('manifest', t('Request review', 'İnceleme iste'), editor)}`;
}
function archiveSettings(pages: Pages, id: string, ui: View, send: Send, active: boolean, bound: boolean) {
  const { t } = ui;
  const imports = pages.db.all<{ digest: string; payload: string }>(
    `SELECT digest,payload FROM local_imports i JOIN page_proposals p USING(request,id)
    WHERE i.id=? AND reversed IS NULL LIMIT 10`,
    [id]
  );
  let preview = '';
  if (active) {
    preview = send(
      'import',
      t('Preview import', 'İçe aktarımı önizle'),
      '<label>uptimefinch-public-v1<textarea required rows="4" name="data"></textarea></label>'
    );
  } else if (!bound && !imports.length) {
    preview = t('No published archive.', 'Yayımlanmış arşiv yok.');
  }
  const download = bound
    ? send(
        'export',
        changeLabel('export', ui),
        select('purpose', t('Purpose', 'Amaç'), {
          review: t('Review', 'İnceleme'),
          migration: t('Migration', 'Taşıma'),
        }) + select('language', t('Language', 'Dil'), { en: 'English', tr: 'Türkçe' }, ui.lang)
      )
    : '';
  const history = imports
    .map(({ digest, payload }) => {
      const reverse = active ? send('reverse', changeLabel('reverse', ui), hidden('data', digest)) : '';
      return `<details><summary>${esc(digest)}</summary><pre>${esc(payload)}</pre>${reverse}</details>`;
    })
    .join('');
  return `<section><h2>${t('Public archive', 'Genel arşiv')}</h2>${download}
    ${preview}
    ${history}</section>`;
}
function closureSettings(pages: Pages, id: string, ui: View, send: Send) {
  const { t } = ui;
  const needsAdmin = !pages.ops.roster(id).some((person) => person.role === 'admin');
  const notice = needsAdmin
    ? `<p class="notice">${t('Closing requires another administrator. Request an ownership and closure review through support if you are working alone.', 'Hesap kapatma için ikinci yönetici gerekir. Tek kişiyseniz destekten sahiplik ve kapatma incelemesi isteyin.')} ${ui.link('/workspace?id=' + id + '&tab=support', t('Contact support', 'Destek iste'))}</p>`
    : '';
  return `${notice}
    <section><details><summary>${changeLabel('retire', ui)}</summary><p>${t('Export first. After separate approval, access ends and bindings are retired. Published pages require a withdrawal bulletin.', 'Önce dışa aktarın. Ayrı onaydan sonra erişim ve yayın sona erer. Yayınlanmış sayfalar için kapanış bülteni gerekir.')}</p>${send('retire', changeLabel('retire', ui))}</details></section>`;
}
function settings(pages: Pages, id: string, ui: View, send: Send, admin: boolean) {
  const { t } = ui;
  const { page, binding } = pages.target(id);
  const active = pages.ops.billing.active(id);
  const m = pages.presentation(id);
  const local = pages.target(id).m;
  const a = pages.ops.apps.get(id);
  const result = pages.db.get<{ stored: number; duplicates: number; at: number }>(
    'SELECT * FROM receipt_checks WHERE id=?',
    [id]
  );
  return `<section><h2>${t('Appearance', 'Görünüm')}</h2>${
    !active
      ? `<p>${esc(page.brand_name)}</p><p lang="en">English · ${esc(page.title_en)}</p><p lang="tr">Türkçe · ${esc(page.title_tr)}</p>`
      : send(
          'appearance',
          t('Submit changes for review', 'Değişiklikleri incelemeye gönder'),
          input('brand', t('Brand', 'Marka'), page.brand_name) +
            input('en', 'English', page.title_en) +
            input('tr', 'Türkçe', page.title_tr) +
            select('locale', t('Default language', 'Varsayılan dil'), { tr: 'Türkçe', en: 'English' }, pages.locale(id))
        )
  }</section>
    <section><details><summary>${active ? t('Edit service names with JSON v1', 'JSON v1 ile hizmet adlarını düzenle') : 'JSON v1'}</summary>
    ${manifestEditor(m, active, ui, send)}</details></section>
    <section><h2>${t('Domains and integration', 'Alan adları ve entegrasyon')}</h2><p>${esc(a.host)} · ${t('DNS and TLS pending', 'DNS ve TLS bekleniyor')}</p>
    <p>${esc(local.page.hostname)} · ${t('local test', 'yerel test')}</p>
    <p>${t('Independent bulletin', 'Bağımsız bülten')} · <a href="${esc(local.page.fallbackUrl)}">${esc(local.page.fallbackUrl)}</a></p>
    ${m.components.map((c) => `<article>${esc(c.labels[ui.lang])} · ${esc(localState(c.source.kind, ui))}</article>`).join('')}
    ${result ? `<p>${ui.time(result.at)} · ${result.stored} ${t('stored', 'kayıt')} · ${result.duplicates} ${t('duplicates', 'tekrar')}</p>` : ''}
    ${active && !binding && m.components.some((c) => c.source.kind !== 'manual') ? `<div class="row">${send('prepare', t('Prepare test source', 'Test kaynağını hazırla'))}${send('signal', t('Send first minute', 'İlk dakikayı gönder'))}${send('rotate', changeLabel('rotate', ui))}</div>` : ''}
    ${active && admin && !binding && pages.ops.coverage(id) ? send('bind', changeLabel('bind', ui)) : ''}
    </section>${archiveSettings(pages, id, ui, send, active, !!binding)}
    ${admin ? closureSettings(pages, id, ui, send) : ''}`;
}
function serviceList(manifest: ReturnType<Pages['presentation']>, ui: View) {
  const labels = new Map(manifest.components.map((service) => [service.key, service.labels[ui.lang]]));
  return (keys: string[]) => keys.map((key) => (labels.has(key) ? labels.get(key) + ' (' + key + ')' : key)).join(', ');
}

function stageLabels({ t }: View): Record<string, string> {
  return {
    investigating: t('Investigating', 'İnceleniyor'),
    identified: t('Identified', 'Neden belirlendi'),
    monitoring: t('Monitoring', 'İzleniyor'),
    resolved: t('Resolved', 'Çözüldü'),
    scheduled: t('Scheduled', 'Planlandı'),
    cancelled: t('Cancelled', 'İptal edildi'),
    completed: t('Completed', 'Tamamlandı'),
  };
}
function stageName(ui: View, key: string) {
  if (key === 'active') return ui.t('In progress', 'Devam ediyor');
  if (key === 'awaiting-verification') return ui.t('Awaiting verification', 'Doğrulama bekliyor');
  return stageLabels(ui)[key] ?? key;
}

function correctionFeedback(ui: View, issue: string | undefined) {
  const { t } = ui;
  switch (issue) {
    case 'services':
      return t(
        'Draft saved. Choose at least one service before requesting approval.',
        'Taslak kaydedildi. Onay istemeden önce en az bir hizmet seçin.'
      );
    case 'article':
      return t(
        'Draft saved. Check both translations, the stage and all dates in UTC.',
        'Taslak kaydedildi. İki dildeki metinleri, aşamayı ve UTC tarihlerini kontrol edin.'
      );
    case 'source':
      return t(
        'Draft saved. Check the report, stage and latest source revision in the timeline.',
        'Taslak kaydedildi. Geçmişteki kaydı, aşamayı ve düzeltilecek son sürümü kontrol edin.'
      );
    case 'interval':
      return t(
        'Draft saved. Keep the maintenance window unchanged and check the original services.',
        'Taslak kaydedildi. Bakım aralığını değiştirmeyin ve ilk hizmet seçimini kontrol edin.'
      );
    case 'notice':
      return t(
        'Draft saved. Keep the original services, or explicitly request a corrective notice if test email is available.',
        'Taslak kaydedildi. İlk hizmet seçimini koruyun veya test e-postası açıksa düzeltme bildirimi göndermeyi seçin.'
      );
    case 'delivery':
      return t(
        'Draft saved. Wait for the previous notice or explicitly request a corrective notice.',
        'Taslak kaydedildi. Önceki bildirimi bekleyin veya düzeltme bildirimi göndermeyi seçin.'
      );
    default:
      return '';
  }
}

function compose(pages: Pages, id: string, ui: View, send: Send, responder: boolean, c: Context, actor: string) {
  const { t } = ui,
    { db, scope } = pages.target(id);
  const m = pages.presentation(id);
  const offset = pagination(c);
  const path = '/workspace?id=' + id + '&tab=incident';
  const drafts = pages.drafts(id, actor);
  const selected = drafts.find((d) => d.draft === c.req.query('draft'));
  const saved: Composition = selected ? JSON.parse(selected.content) : {};
  if (typeof saved.keys === 'string') saved.keys = JSON.parse(saved.keys);
  const defaultKeys = m.components.length === 1 ? [m.components[0]!.key] : [];
  const affected = saved.keys ?? (saved.key ? [saved.key] : defaultKeys);
  const feedback = selected && correctionFeedback(ui, c.req.query('issue'));
  const services = serviceList(m, ui);
  const displayText = `COALESCE((SELECT translation.text FROM updates translation
    WHERE translation.env_id=u.env_id AND translation.report_id=u.report_id AND translation.source_revision=u.revision
    AND translation.action='translate' AND translation.lang=? AND translation.masked_at IS NULL
    AND translation.public_visible=1 ORDER BY translation.revision DESC LIMIT 1),u.text) AS text`;
  const list = db.all<{
    current: number;
    keys_json: string;
    key: string;
    revision: number;
    text: string;
    stage: string;
    created_at: string;
  }>(
    `SELECT r.key,u.keys_json,u.revision,${displayText},u.stage,u.created_at,
      u.revision=(SELECT MAX(v.revision) FROM updates v WHERE v.report_id=r.id AND v.action<>'translate' AND v.public_visible=1
        AND v.logical_event_id=(SELECT logical_event_id FROM updates WHERE report_id=r.id AND action='publish' ORDER BY revision DESC LIMIT 1)) current
        FROM updates u
    JOIN reports r ON u.report_id=r.id WHERE u.page_id=? AND u.public_visible=1 AND u.masked_at IS NULL AND u.action<>'translate' ORDER BY u.rowid DESC LIMIT 26 OFFSET ?`,
    [ui.lang, scope.pageId, offset]
  );
  const choices = db.all<{ key: string; text: string; keys_json: string; revision: number; created_at: string }>(
    `SELECT r.key,u.keys_json,u.revision,u.created_at,${displayText} FROM reports r JOIN updates u ON r.id=u.report_id
    WHERE r.page_id=? AND r.key IN (SELECT value FROM json_each(?)) AND u.revision=(SELECT MAX(v.revision) FROM updates v WHERE v.report_id=r.id
    AND v.action<>'translate' AND v.masked_at IS NULL AND v.public_visible=1 AND v.logical_event_id=(
    SELECT logical_event_id FROM updates WHERE report_id=r.id AND action='publish' ORDER BY revision DESC LIMIT 1))
    ORDER BY r.updated_at DESC,r.id`,
    [ui.lang, scope.pageId, JSON.stringify([...list.slice(0, 25).map((row) => row.key), saved.report ?? null])]
  );
  const names = new Map(m.components.map((c) => [c.key, c.labels[ui.lang]]));
  const option = (row: (typeof choices)[number]) => {
    const keys: string[] = JSON.parse(row.keys_json);
    const first = keys[0]!;
    const label = names.get(first) ?? first;
    const more = keys.length > 1 ? ' +' + (keys.length - 1) : '';
    return [
      row.key,
      ' #' + row.revision + ' · ' + row.text.slice(0, 32) + ' · ' + label.slice(0, 24) + more + ' · ' + row.created_at,
    ];
  };
  const more = pageLinks(ui, path + (selected ? '&draft=' + selected.draft : ''), offset, list.length > 25);
  const stats = pages.stats(id);
  const draftLinks = drafts
    .map((d) => {
      const kind = d.template ? t('Template', 'Şablon') : t('Draft', 'Taslak');
      const title = (JSON.parse(d.content)[ui.lang] || '…').slice(0, 48);
      return `<p>${ui.link(path + '&draft=' + d.draft, kind + ' · ' + title)} · ${ui.time(d.created)}</p>`;
    })
    .join('');
  return `<section><h2>${t('Incident or maintenance', 'Olay veya bakım')}</h2>
    ${drafts.length ? `<details><summary>${t('My drafts and templates', 'Taslaklarım ve şablonlarım')}</summary>${draftLinks}</details>` : ''}
    ${selected ? `<p class="notice">${t('Private copy loaded. Check service, timing and recipients before requesting approval.', 'Özel kopya açıldı. Onay istemeden önce hizmeti, zamanı ve alıcıları kontrol edin.')}</p>` : ''}
    ${send(
      'article',
      t('Preview and request approval', 'Önizle ve onaya gönder'),
      select(
        'report',
        t('Update', 'Güncelleme'),
        Object.fromEntries([['new', t('New report', 'Yeni kayıt')], ...choices.map(option)]),
        saved.report
      ) +
        `<small>${t('Choose a report from the current timeline page. Save your draft before changing pages.', 'Geçmişin bu sayfasındaki kayıtlardan birini seçin. Sayfa değiştirmeden önce taslağı kaydedin.')} ${more}</small><fieldset id="services" tabindex="-1" aria-describedby="service-help"><legend>${t('Affected services', 'Etkilenen hizmetler')}</legend>
        ${feedback ? `<p class="notice" role="alert" id="service-help">${feedback}</p>` : `<small id="service-help">${t('Select one or more. For corrections keep the original services.', 'En az bir hizmet seçin. Düzeltmelerde ilk seçimi koruyun.')}</small>`}
        ${m.components
          .map(
            (
              service
            ) => `<label><input type="checkbox" name="key" value="${esc(service.key)}" ${affected.includes(service.key) ? 'checked' : ''}>
        ${esc(service.labels[ui.lang])} <small>${esc(service.key)}</small></label>`
          )
          .join('')}</fieldset>` +
        select('stage', t('Stage', 'Aşama'), stageLabels(ui), saved.stage) +
        `<div class="grid"><label lang="en">English<textarea required rows="4" name="en" maxlength="1000">${esc(saved.en ?? '')}</textarea></label><label lang="tr">Türkçe<textarea required rows="4" name="tr" maxlength="1000">${esc(saved.tr ?? '')}</textarea></label></div>` +
        input('next', t('Next update · UTC', 'Sonraki güncelleme · UTC'), saved.next ?? pages.suggestedNext(), '') +
        `<details${saved.source || saved.begins || saved.ends ? ' open' : ''}><summary>${t('Maintenance window or correction', 'Bakım aralığı veya düzeltme')}</summary>${input('begins', t('Starts · UTC', 'Başlangıç · UTC'), saved.begins ?? '', 'placeholder="2027-03-25T08:00:00Z"')}${input('ends', t('Ends · UTC', 'Bitiş · UTC'), saved.ends ?? '', 'placeholder="2027-03-25T09:00:00Z"')}${input('source', t('Correct source revision', 'Düzeltilecek sürüm'), saved.source ?? '', 'type="number" min="1"')}</details>` +
        `<div class="row"><button class="secondary" name="action" value="save" formnovalidate>${t('Save private draft', 'Özel taslağı kaydet')}</button>${pages.ops.billing.state(id).plan !== 'launch' && pages.ops.billing.active(id) ? submit(t('Save text as template', 'Metni şablon olarak kaydet'), 'template', true) : ''}</div>` +
        (stats.sender && pages.ops.billing.active(id)
          ? `<label><input type="checkbox" name="notify" value="yes"> ${t('Also notify eligible test subscribers', 'Uygun test abonelerine de gönder')} (≤ ${stats.subscribers})</label>`
          : `<p>${t('Test email held', 'Test e-postaları bekletiliyor')}</p>`)
    )}
      </section><section><h2>${t('Timeline', 'Geçmiş')}</h2>${more}${list
        .slice(0, 25)
        .map(
          (
            row
          ) => `<article>#${row.revision} · ${esc(stageName(ui, row.stage))} · ${esc(row.created_at)}<p>${esc(services(JSON.parse(row.keys_json)))}</p><p>${esc(row.text)}</p>
        ${responder && row.current && ['monitoring', 'awaiting-verification'].includes(row.stage) ? send('verify', t('Verify recovery', 'Düzelmeyi doğrula'), hidden('report', row.key) + hidden('expected', row.revision)) : ''}</article>`
        )
        .join('')}</section>`;
}
export function localState(value: string, { t }: View) {
  const labels: Record<string, [string, string]> = {
    service: ['Service', 'Hizmet'],
    access: ['Access', 'Erişim'],
    billing: ['Billing', 'Ödeme'],
    priority: ['Priority', 'Öncelik'],
    urgent: ['Urgent', 'Acil'],
    normal: ['Normal', 'Normal'],
    customer: ['Customer', 'Müşteri'],
    support: ['Support', 'Destek'],
    open: ['Open', 'Açık'],
    closed: ['Closed', 'Kapalı'],
    waiting: ['Awaiting reply', 'Yanıt bekliyor'],
    resolved: ['Resolved', 'Çözüldü'],
    submitted: ['Submitted', 'Gönderildi'],
    placing: ['Provisioning', 'Hazırlanıyor'],
    cancelled: ['Cancelled', 'İptal edildi'],
    refunded: ['Refunded', 'İade edildi'],
    paid: ['Paid', 'Ödendi'],
    delivered: ['Delivered', 'Teslim edildi'],
    rejected: ['Rejected', 'Reddedildi'],
    suppressed: ['Suppressed', 'Gönderim durduruldu'],
    expired: ['Expired', 'Süresi doldu'],
    settled: ['Paid', 'Ödendi'],
    failed: ['Failed', 'Başarısız'],
    pending: ['Pending', 'Beklemede'],
    quoted: ['Quote', 'Teklif'],
    disputed: ['Disputed', 'İtiraz edildi'],
    sent: ['Sent', 'Gönderildi'],
    uncertain: ['Unconfirmed', 'Teyit bekliyor'],
    dispatching: ['Sending', 'Gönderiliyor'],
    manual: ['Manual updates', 'Elle güncelleme'],
    traffic: ['Aggregate', 'Toplu ölçüm'],
    probe: ['HTTPS check', 'HTTPS kontrolü'],
  };
  return Object.hasOwn(labels, value) ? t(...labels[value]!) : value;
}
export function invoices(orders: ReturnType<Billing['history']>, ui: View, billing: Billing) {
  return orders
    .map(
      (o) => `<article><strong>${money(o.amount)}</strong> · ${esc(localState(o.status, ui))} · ${ui.time(o.issued)}<br>
    <p>${PLANS[o.plan].name} · ${ui.time(o.period_start)} → ${ui.time(o.period_end)}</p>
    <small>${esc(o.invoice)} · ${ui.t('Refunded', 'İade')} ${money(o.refunded)}</small>
      ${billing
        .events(o.invoice)
        .map((e) => `<p>${ui.time(e.at)} · ${esc(localState(e.kind, ui))} · ${money(e.amount)}</p>`)
        .join('')}</article>`
    )
    .join('');
}
function finance(pages: Pages, id: string, ui: View, send: Send, offset: number) {
  const { t } = ui;
  const { billing } = pages.ops;
  const term = billing.state(id),
    history = billing.history(id, offset);
  const use = pages.ops.usage(id);
  const metrics = {
    staff: t('Seats', 'Kullanıcı'),
    pages: t('Pages', 'Sayfa'),
    hostnames: t('Domains', 'Alan adı'),
    components: t('Most services on a page', 'Sayfa başına en çok hizmet'),
    checks: t('Checks', 'Kontrol'),
    series: t('Series', 'Seri'),
    subscribers: t('Subscribers', 'Abone'),
    email: t('Reserved emails this term', 'Dönemde ayrılan e-posta'),
  };
  const planOptions = Object.fromEntries(
    Object.entries(PLANS)
      .filter(
        ([key]) =>
          plan(key) &&
          (key === term.plan ||
            (['expired', 'trial'].includes(term.state) && use.pages === 1 && pages.ops.fits(id, key)))
      )
      .map(([k, v]) => [k, v.name + ' · ' + money(v.monthlyCents)])
  );
  const settled = billing.cancellable(id);
  const pending = billing.unsettled(id);
  const quote = billing.history(id).find((o) => o.status === 'quoted' && o.expires > pages.ops.now);
  const paymentStatus =
    pending?.status === 'failed'
      ? t('Payment failed. Contact support with this reference.', 'Ödeme başarısız. Bu numarayla destek isteyin.')
      : t('Awaiting confirmation', 'Onay bekleniyor');
  let quoteForm = '';
  if (quote) {
    quoteForm = send(
      'accept',
      t('Accept test quote', 'Test teklifini kabul et'),
      hidden('invoice', quote.invoice) +
        `<p>${PLANS[quote.plan].name} · ${money(quote.amount)} USD · ${ui.time(quote.period_start)} → ${ui.time(quote.period_end)} · ${t('30 days, zero test tax, no auto-renewal. Valid until', '30 gün, test vergisi sıfır, otomatik yenileme yok. Geçerlilik sonu')} ${ui.time(quote.expires)}</p>`
    );
  } else if (!pending && !['ending', 'sponsored'].includes(term.state)) {
    quoteForm = send(
      'quote',
      t('Request test quote', 'Test teklifi oluştur'),
      select(
        'offer',
        t('Available plans within current usage', 'Mevcut kullanıma uygun paketler'),
        planOptions,
        term.plan
      )
    );
  }
  return `<section><h2>${t('Billing · simulator', 'Ödeme · simülasyon')}</h2>
    <p>${t('Current term', 'Mevcut dönem')} · ${status(ui, term.state)} · ${ui.time(term.grace ?? term.until)}</p>
    ${term.state === 'sponsored' ? `<p>${t('Sponsor covers this term', 'Bu dönemi sponsor karşılıyor')} · $0</p>` : ''}
    ${pending ? `<p class="notice">${paymentStatus} · ${esc(pending.invoice)}</p>` : ''}
    <details><summary>${t('Usage and capacity', 'Kullanım ve kapasite')}</summary>${(Object.keys(metrics) as (keyof typeof metrics)[]).map((k) => `<p>${metrics[k]} · ${use[k]} / ${PLANS[term.plan][k]}</p>`).join('')}</details>
    <p>${term.state === 'active' ? t('Next estimated amount', 'Tahmini sonraki tutar') + ' · ' + money(PLANS[term.plan].monthlyCents) : t('No scheduled payment', 'Planlı ödeme yok')}</p>
    ${quoteForm}
    ${settled && !pending ? send('cancel', t('Cancel renewal', 'Yenilemeyi iptal et'), hidden('invoice', settled.invoice) + hidden('version', settled.version)) : ''}
    </section><section><h2>${t('Invoices and attempts', 'Fatura ve denemeler')}</h2>${invoices(history.slice(0, 25), ui, billing) || t('No invoices yet.', 'Henüz fatura yok.')}${pageLinks(ui, '/workspace?id=' + id + '&tab=billing', offset, history.length > 25)}</section>`;
}
function replyActions({ t }: View, staff: boolean, done: boolean): Record<string, string> {
  if (staff) {
    return done
      ? { close: t('Close', 'Kapat') }
      : { reply: t('Customer reply', 'Müşteriye yanıt'), resolve: t('Resolve', 'Çöz') };
  }
  return done ? { reopen: t('Reopen', 'Yeniden aç') } : { reply: t('Reply', 'Yanıt') };
}
export function conversation(data: ReturnType<OperationsTicket>, ui: View, staff: boolean, send: Send) {
  const { item, messages } = data,
    { t } = ui;
  const done = ['resolved', 'closed'].includes(item.state);
  const publicActions = replyActions(ui, staff, done);
  const internalActions: Record<string, string> = { note: t('Note', 'Not') };
  if (!done) internalActions.escalate = t('Escalate', 'Önceliği yükselt');
  const key = hidden('ticket', item.ticket) + hidden('version', item.version);
  return `<section><h2>${esc(item.subject)} · ${esc(localState(item.state, ui))}</h2>
    ${messages.map((r) => `<article class="${r.internal ? 'notice' : ''}">${r.internal ? t('Internal', 'İç not') : esc(localState(r.author, ui))} · ${ui.time(r.at)}<p class="message">${esc(r.body)}</p></article>`).join('')}
    ${send(
      'reply',
      t('Send response', 'Yanıtla'),
      key +
        select('kind', t('Action', 'İşlem'), publicActions) +
        `<label>${staff ? t('Reply visible to customer', 'Müşterinin göreceği yanıt') : t('Your reply', 'Yanıtınız')}<textarea name="body" rows="3" maxlength="1500" required></textarea></label>`
    )}
    ${
      staff
        ? `<details><summary>${t('Internal only', 'Yalnızca ekip')}</summary>${send(
            'reply',
            t('Save private note', 'Özel not kaydet'),
            key + select('kind', t('Action', 'İşlem'), internalActions) + input('body', t('Internal note', 'İç not'))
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
      `<label>${t('Message · omit private data', 'Mesaj · özel veri eklemeyin')}<textarea name="body" rows="4" maxlength="1500" required></textarea></label>`
  )}</section>
    ${pageLinks(ui, '/workspace?id=' + id + '&tab=support', offset, tickets.length > 25)}${tickets
      .slice(0, 25)
      .map((item) => conversation(pages.ops.ticket(item.ticket, s.subject), ui, false, send))
      .join('')}`;
}
function articleDetails(item: Article, services: ReturnType<typeof serviceList>, ui: View) {
  const { t } = ui;
  let correction = '';
  if (item.source) {
    const original = item.previousKeys
      ? `<br>${t('Original services', 'Önceki hizmetler')} · ${esc(services(item.previousKeys))}`
      : '';
    correction = `<p><strong>${t('Correction of revision', 'Düzeltilen sürüm')} #${item.source}</strong>${original}</p>`;
  }
  const maintenanceWindow = item.begins ? esc(item.begins) + ' → ' + esc(item.ends ?? '') : '';
  const audience = item.notify ? t('Page and test email', 'Sayfa ve test e-postası') : t('Page only', 'Yalnızca sayfa');
  return `${correction}<p>${t('Proposed services', 'Önerilen hizmetler')} · ${esc(services(item.keys))} · ${esc(stageName(ui, item.stage))}
             ${item.next ? esc(item.next) : ''} ${maintenanceWindow} · ${audience}</p><div class="grid"><article lang="en">${esc(item.en)}</article><article lang="tr">${esc(item.tr)}</article></div><details><summary>${t('Report reference', 'Olay referansı')}</summary>${esc(item.report)}</details>`;
}
function proposalDetails(p: Proposal, { t }: View) {
  let count = '';
  if (p.kind === 'import') {
    const { updates, availableRevisions } = JSON.parse(p.payload);
    const total = availableRevisions > updates.length ? ' / ' + Number(availableRevisions) : '';
    count = updates.length + total + ' ' + t('revisions', 'sürüm');
  }
  return `${count}<details><summary>${t('Review details', 'Ayrıntıları incele')}</summary><pre>${esc(p.payload)}</pre></details>`;
}
function proposalAction(
  p: Proposal,
  item: Article | undefined,
  active: boolean,
  current: number,
  subject: string,
  { t }: View,
  send: Send
) {
  if (!active && (requiresActivePlan(p.kind) || item?.notify))
    return t('An active plan is required for this change.', 'Bu değişiklik için etkin bir paket gerekir.');
  if (p.version !== current)
    return t('Page changed. Review and submit a new revision.', 'Sayfa değişti. Kontrol edip yeni sürüm gönderin.');
  if (p.export_ready)
    return p.author === subject
      ? send('download', t('Download once', 'Bir kez indir'), hidden('request', p.request))
      : t('Approved', 'Onaylandı');
  if (p.author === subject) return t('Waiting for another reviewer', 'Bağımsız onay bekleniyor');
  return send('approve', t('Approve this revision', 'Bu sürümü onayla'), hidden('request', p.request));
}
function pending(
  pages: Pages,
  id: string,
  s: Session,
  ui: View,
  send: Send,
  { admin, publisher }: { admin: boolean; publisher: boolean },
  offset: number
) {
  const active = pages.ops.billing.active(id);
  const pendingRows = pages.db.all<Proposal>(
    `SELECT p.*,e.approver export_ready FROM page_proposals p LEFT JOIN export_reviews e USING(request)
       WHERE p.id=? AND p.applied IS NULL AND p.expires>? AND (p.author=? OR (p.kind='article' AND ?) OR (p.kind<>'article' AND ?))
       ORDER BY p.rowid DESC LIMIT 26 OFFSET ?`,
    [id, pages.ops.now, s.subject, Number(publisher), Number(admin), offset]
  );
  const current = pages.target(id).page.editorial_version;
  const services = pendingRows.some((p) => p.kind === 'article') ? serviceList(pages.presentation(id), ui) : null;
  return (
    pageLinks(ui, '/workspace?id=' + id + '&tab=home', offset, pendingRows.length > 25) +
    pendingRows
      .slice(0, 25)
      .map((p) => {
        const item = p.kind === 'article' ? storedArticle(p.payload) : undefined;
        const details = item && services ? articleDetails(item, services, ui) : proposalDetails(p, ui);
        const action = proposalAction(p, item, active, current, s.subject, ui, send);
        return `<section><h2>${changeLabel(p.kind, ui)} · #${p.version}</h2><small>${ui.time(p.expires)}</small>
        ${details}
        ${action}</section>`;
      })
      .join('')
  );
}
interface PublicationState {
  active: boolean;
  ready: boolean;
  admin: boolean;
  bound: boolean;
}

function publicationRequirements(ui: View, path: string, { active, ready, admin, bound }: PublicationState) {
  const { t, link } = ui;
  let help = t('Team ready', 'Ekip hazır');
  if (!active) {
    help = t(
      'Page updates remain available without subscriber notifications.',
      'Sayfa duyuruları abone bildirimi olmadan devam edebilir.'
    );
  } else if (!ready) {
    help = t(
      'Assign two administrators, two publishers and a responder.',
      'İki yönetici, iki yayıncı ve bir müdahale görevlisi atayın.'
    );
  }
  let action = '';
  if (active && admin) {
    action =
      !bound && ready
        ? link(path + '&tab=settings', t('Review page settings', 'Sayfa ayarlarını incele'))
        : link(path + '&tab=team', t('Manage seats', 'Ekibi yönet'));
  }
  return `<section><h2>${t('Publication requirements', 'Yayın koşulları')}</h2><p>${help}</p>
       ${action}</section>`;
}

function deliverySettings(
  stats: ReturnType<Pages['stats']>,
  ui: View,
  send: Send,
  { active, admin, bound }: PublicationState
) {
  const { t } = ui;
  const state = stats.sender ? t('Sink enabled', 'Test kutusu etkin') : t('Held', 'Beklemede');
  const receipts = admin
    ? stats.uncertain
        .map(
          (r) =>
            `<article>${esc(r.id)}${send('reconcile', t('Check test receipt', 'Test makbuzunu kontrol et'), hidden('intent', r.id))}${send('abandon', changeLabel('abandon', ui), hidden('data', r.id))}</article>`
        )
        .join('')
    : '';
  let control = '';
  if (admin && bound && (active || stats.sender) && !stats.uncertain.length) {
    control = stats.sender
      ? send('hold', t('Hold messages', 'Gönderimi durdur'))
      : send('sender', changeLabel('sender', ui));
  }
  return `<section><div class="record"><h2>${t('Test delivery', 'Test gönderimi')}</h2><span class="tag">${state}</span></div>
       <p>${stats.subscribers} ${t('verified subscriptions', 'doğrulanmış abonelik')}</p>
       ${stats.delivery.map((r) => esc(localState(r.state, ui)) + ' · ' + r.n).join(' / ')}
       ${receipts}
       ${control}</section>`;
}

function termSummary(term: ReturnType<Billing['state']>, ui: View, ops: Pages['ops'], subject: string) {
  const end =
    term.state === 'closed'
      ? ''
      : deadline(ui, term.grace ?? term.until, ops.now, ops.apps.accounts.account(subject).zone);
  return `<div class="term"><span class="tag">${PLANS[term.plan].name} · ${status(ui, term.state)}</span> ${end}</div>`;
}
type FieldReader = ReturnType<typeof get>;

function requireFreshSession(ops: Pages['ops'], s: Session, action: string, f: FieldReader, copy: () => string) {
  if (['open', 'reply', 'hold'].includes(action)) return;
  try {
    ops.apps.accounts.fresh(s, f('fresh'));
  } catch (error) {
    if (action === 'article') copy();
    throw error;
  }
}
function billingAction(
  ops: Pages['ops'],
  id: string,
  actor: string,
  action: 'quote' | 'accept' | 'cancel',
  f: FieldReader
) {
  ops.require(id, actor, ['billing'], false);
  if (action === 'quote') {
    const offer = f('offer');
    ensure(plan(offer));
    ops.billing.quote(id, actor, offer);
  }
  if (action === 'accept') ops.billing.accept(id, f('invoice'), actor);
  if (action === 'cancel') ops.billing.cancelRenewal(id, f('invoice'), Number(f('version')), actor);
}
function reconcileReceipt(pages: Pages, id: string, actor: string, f: FieldReader) {
  pages.ops.require(id, actor, ['owner', 'admin'], false);
  const { db, scope } = pages.target(id);
  ensure(
    db.get("SELECT 1 FROM delivery_intents WHERE id=? AND page_id=? AND state='uncertain'", [
      f('intent'),
      scope.pageId,
    ]),
    409
  );
  ensure(pages.sender.reconcile(scope.envId, f('intent'), actor), 409);
}
function articleFromForm(form: URLSearchParams, f: FieldReader): Article {
  const stage = f('stage');
  return {
    report: f('report') === 'new' ? ref() : f('report'),
    keys: form.getAll('key'),
    en: f('en'),
    tr: f('tr'),
    stage,
    next: ['scheduled', 'completed', 'cancelled', 'resolved'].includes(stage) ? null : f('next'),
    notify: f('notify') === 'yes',
    ...(f('source') ? { source: Number(f('source')) } : {}),
    ...(f('begins') ? { begins: f('begins'), ends: f('ends') } : {}),
  };
}
function proposeManifest(pages: Pages,id:string,s:Session,revision:number,document:string){
      if (Buffer.byteLength(document) > 65536) return { document, status: 413 as const };
      let m;
      try {
        m = parseOnboardingManifest(document);
      } catch {
        return { document };
      }
      const { page } = pages.target(id);
      try {
        pages.propose(
          id,
          s,
          'appearance',
          revision,
          JSON.stringify({ ...m.page.titles, document, brand: page.brand_name, locale: pages.locale(id) })
        );
      } catch (error) {
        if (error instanceof AppError && (error.status === 409 || error.status === 422))
          return { document, status: error.status } as const;
        throw error;
      }
}
function proposeChange(
  pages: Pages,
  id: string,
  s: Session,
  action: string,
  form: URLSearchParams,
  copy: () => string
) {
  const f = get(form);
  const revision = Number(f('revision'));
  switch (action) {
    case 'article': {
      const item = articleFromForm(form, f);
      try {
        pages.propose(id, s, 'article', revision, JSON.stringify(item));
      } catch (error) {
        const draft = copy();
        if (error instanceof CorrectionError) return { draft, issue: error.issue };
        if (error instanceof ContractError || (error instanceof AppError && [409, 422].includes(error.status)))
          return { draft, issue: 'article' };
        throw error;
      }
      break;
    }
    case 'manifest': {
      pages.ops.require(id, s.subject, ['admin', 'owner', 'operator']);
      return proposeManifest(pages,id,s,revision,f('document'));
    }
    case 'appearance':
      pages.propose(
        id,
        s,
        'appearance',
        revision,
        JSON.stringify({ brand: f('brand'), en: f('en'), tr: f('tr'), locale: f('locale') })
      );
      break;
    case 'export':
      pages.propose(id, s, 'export', revision, JSON.stringify({ lang: f('language'), purpose: f('purpose') }));
      break;
    case 'import':
      parsePublicTransfer(f('data'));
      pages.propose(id, s, 'import', revision, f('data'));
      break;
    case 'abandon':
    case 'bind':
    case 'sender':
    case 'rotate':
    case 'retire':
    case 'reverse':
      pages.propose(id, s, action, revision, f('data'));
      break;
    default:
      ensure(false);
  }
}
export function mountWorkspace(
  app: Hono,
  pages: Pages,
  ready: (c: Context) => Session,
  check: (s: Session, f: URLSearchParams) => void
) {
  const { ops } = pages;
  app.get('/privacy', (c) => {
    const s = ready(c),
      id = c.req.query('id') ?? '',
      ui = view(c, s.csrf),
      { t } = ui;
    const requests = pages.privacyQueue(id, s);
    return c.html(
      ui.page(
        t('Deletion reviews', 'Silme incelemeleri'),
        ui.link('/applications', t('Platforms', 'Platformlar')) +
          requests
            .map(
              (r) =>
                `<section>${ui.time(r.requested_at)} · ${esc(r.id)}${ui.form(
                  '/privacy',
                  hidden('id', id) +
                    hidden('request', r.id) +
                    select('purpose', t('Review purpose', 'İnceleme amacı'), {
                      erasure: t('Erasure', 'Silme'),
                      retention: t('Retention', 'Saklama'),
                    }) +
                    (s.issued + 5 * minute <= ops.now
                      ? input('fresh', t('New authenticator code', 'Yeni doğrulama kodu'))
                      : '') +
                    submit(t('Record review', 'İncelemeyi kaydet'))
                )}</section>`
            )
            .join('') +
          (requests.length ? '' : t('No open reviews.', 'Açık inceleme yok.'))
      )
    );
  });
  app.post('/privacy', async (c) => {
    const form = await readForm(c, 2048),
      s = ready(c),
      f = get(form);
    check(s, form);
    ops.apps.accounts.fresh(s, f('fresh'));
    pages.reviewPrivacy(f('id'), s, f('request'), f('purpose'));
    return c.redirect(view(c).url('/privacy?id=' + f('id')), 303);
  });
  app.get('/workspace', (c) => {
    const s = ready(c),
      id = c.req.query('id') ?? '',
      ui = view(c, s.csrf),
      { link, t, form, page } = ui;
    const grants = ops.grants(id, s.subject);
    pages.reconcileEffects(id);
    const has = (...options: Role[]) => options.some((r) => grants.includes(r));
    const admin = has('admin', 'owner'),
      operator = admin || has('operator'),
      editor = has('responder', 'publisher');
    const { m, page: record, binding } = pages.target(id);
    const term = ops.billing.state(id);
    const tab = c.req.query('tab') ?? 'home';
    const path = '/workspace?id=' + id;
    const active = ops.billing.active(id);
    let notice = '';
    if (!active && !['support', 'billing'].includes(tab)) {
      const next = has('billing')
        ? link(path + '&tab=billing', t('Review billing', 'Ödemeleri incele'))
        : link(path + '&tab=support', t('Contact support', 'Destek iste'));
      notice = `<p class="notice">${t('The plan has expired. Some changes are paused.', 'Paket süresi doldu. Bazı değişiklikler duraklatıldı.')} ${next}</p>`;
    }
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
          const ready = ops.coverage(id);
          const read = binding
            ? `<a class="button" href="http://${esc(binding.hostname)}:${pages.runtime.stores.config.port}/?lang=${ui.lang}">${t('Open local status page', 'Yerel durum sayfasını aç')}</a>`
            : `<span class="tag">${t('Private preview', 'Özel önizleme')}</span>`;
          const publication = { active, ready, admin, bound: !!binding };
          const requirements = publicationRequirements(ui, path, publication);
          const delivery = admin || editor || has('privacy') ? deliverySettings(stats, ui, send, publication) : '';
          return `<section class="overview"><div class="record"><h2>${esc(ui.lang === 'en' ? record.title_en : record.title_tr)}</h2>${read}</div>
       <dl class="metrics">
         <div><dt>${t('Services', 'Hizmetler')}</dt><dd>${m.components.length}</dd></div>
         <div><dt>${t('Page revision', 'Sayfa sürümü')}</dt><dd>${record.editorial_version}</dd></div>
         <div><dt>${t('Last published revision', 'Son yayınlanan sürüm')}</dt><dd>${binding ? record.last_published_revision : '—'}</dd></div>
       </dl>
       ${
         !binding
           ? `<details><summary>${t('Preview services', 'Hizmetleri önizle')}</summary>${pages
               .presentation(id)
               .components.map(
                 (c) =>
                   `<p class="record">${esc(c.labels[ui.lang])}<small>${t('Unknown until verified', 'Doğrulanana kadar bilinmiyor')}</small></p>`
               )
               .join('')}</details>`
           : ''
       }</section>
       <div class="grid">${requirements}
       ${delivery}</div>
       ${pending(pages, id, s, ui, send, { admin, publisher: has('publisher') }, pagination(c))}`;
        },
      ],
    };
    if (admin) tabs.team = [t('Team', 'Ekip'), () => team(pages, id, s, ui, send)];
    if (operator)
      tabs.settings = [t('Page and sources', 'Sayfa ve kaynaklar'), () => settings(pages, id, ui, send, admin)];
    if (editor)
      tabs.incident = [t('Updates', 'Duyurular'), () => compose(pages, id, ui, send, has('responder'), c, s.subject)];
    if (has('billing')) tabs.billing = [t('Billing', 'Ödemeler'), () => finance(pages, id, ui, send, pagination(c))];
    tabs.support = [t('Support', 'Destek'), () => help(pages, id, s, ui, send, pagination(c))];
    ensure(Object.hasOwn(tabs, tab), 403);
    const [title, render] = tabs[tab]!;
    return c.html(
      page(title, notice + render(), {
        context: `<div class="tenant">${link('/applications', t('All platforms', 'Tüm platformlar'))}<strong>${esc(m.page.productName)}</strong><small>${esc(ops.apps.get(id).domain)}</small></div>`,
        nav: Object.entries(tabs)
          .map(([key, [name]]) => ui.destination(key, path + '&tab=' + key, name, key === tab))
          .join(''),
        meta: admin || has('billing') ? termSummary(term, ui, ops, s.subject) : '',
      })
    );
  });
  app.post('/workspace', async (c) => {
    ready(c);
    const form = await readForm(c, 1600 * 1024),
      s = ready(c),
      actor = s.subject,
      f = get(form),
      ui = view(c, s.csrf);
    check(s, form);
    const action = f('action'),
      id = f('id'),
      request = f('request');
    const copy = () =>
      pages.compose(
        id,
        actor,
        {
          ...Object.fromEntries(
            ['en', 'tr', 'report', 'stage', 'begins', 'ends', 'source', 'next'].map((k) => [k, f(k)])
          ),
          keys: form.getAll('key'),
        },
        action === 'template'
      );
    if (action === 'article' && !form.has('key')) {
      const draft = copy();
      return c.redirect(
        ui.url('/workspace?id=' + id + '&tab=incident&draft=' + draft + '&issue=services') + '#services',
        303
      );
    }
    if (
      action === 'save' ||
      action === 'template' ||
      (action === 'article' && s.issued + 5 * minute <= ops.now && !f('fresh'))
    ) {
      const draft = copy();
      return c.redirect(ui.url('/workspace?id=' + id + '&tab=incident&draft=' + draft), 303);
    }
    requireFreshSession(ops, s, action, f, copy);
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
    switch (action) {
      case 'invite':
        ops.invite(id, actor, address(f('email')), f('role'));
        break;
      case 'approve-seat':
      case 'cancel-seat':
        ensure(ops.pending(request).id === id, 403);
        ops.reviewSeat(request, actor, action === 'approve-seat' ? 'approve' : 'cancel');
        break;
      case 'remove':
        ops.remove(id, actor, f('target'), f('role'));
        break;
      case 'revoke':
        ensure(ops.db.get('SELECT 1 FROM removal_requests WHERE id=? AND request=?', [id, request]), 403);
        ops.revoke(request, actor);
        break;
      case 'open':
        ops.open(id, actor, f('subject'), f('category'), f('priority'), ui.lang, f('body'));
        break;
      case 'reply':
        ensure(ops.db.get('SELECT 1 FROM cases WHERE id=? AND ticket=?', [id, f('ticket')]), 403);
        ops.reply(f('ticket'), Number(f('version')), actor, false, f('kind'), f('body'));
        break;
      case 'quote':
      case 'accept':
      case 'cancel':
        billingAction(ops, id, actor, action, f);
        break;
      case 'prepare':
        pages.prepare(id, actor);
        break;
      case 'signal':
        await pages.signal(id, actor);
        break;
      case 'reconcile':
        reconcileReceipt(pages, id, actor, f);
        break;
      case 'hold':
        ops.require(id, actor, ['owner', 'admin'], false);
        pages.runtime.delivery.hold(pages.target(id).scope.envId, 'operator', actor);
        break;
      case 'approve':
        pages.approve(id, s, request);
        if (ops.billing.state(id).state === 'closed') return c.redirect(ui.url('/applications'), 303);
        break;
      case 'verify':
        pages.verify(id, s, f('report'), Number(f('expected')));
        break;
      default: {
        const correction = proposeChange(pages, id, s, action, form, copy);
        if (correction) return correctionResponse(c,ui,id,f('revision'),correction);
        tab = 'home';
      }
    }
    return c.redirect(ui.url('/workspace?id=' + id + '&tab=' + encodeURIComponent(tab)), 303);
  });
}

function correctionResponse(c:import('hono').Context, ui:ReturnType<typeof view>,id:string,revision:string,correction:NonNullable<ReturnType<typeof proposeChange>>){
        if ('document' in correction) {
          const { page, form: retry, t } = ui;
          const status = correction.status ?? 422;
          const size = Buffer.byteLength(correction.document);
          const advice =
            status === 409
              ? t(
                  'The page changed. Copy your edits before reopening the current page.',
                  'Sayfa değişti. Güncel sayfayı açmadan önce düzenlemelerinizi kopyalayın.'
                )
              : t(
                  'Shorten the document or check the JSON and service labels. The saved page is unchanged.',
                  'Belgeyi kısaltın veya JSON biçimini ve hizmet adlarını kontrol edin. Kayıtlı sayfa değişmedi.'
                );
          return c.html(
            page(
              t('Check the manifest', 'Belgeyi kontrol edin'),
              `<p role="alert">${advice} ${size} / 65536 ${t('bytes', 'bayt')}</p>` +
                retry(
                  '/workspace',
                  hidden('id', id) +
                    hidden('revision', revision) +
                    hidden('tab', 'settings') +
                    `<label>JSON v1<textarea name="document" rows="12" aria-invalid="true" required>${esc(correction.document)}</textarea></label>` +
                    (status === 409
                      ? ui.link(
                          '/workspace?id=' + id + '&tab=settings',
                          t('Review current page', 'Güncel sayfayı incele')
                        )
                      : submit(t('Request review', 'İnceleme iste'), 'manifest'))
                )
            ),
            status
          );
        }
        return c.redirect(
            ui.url('/workspace?id=' + id + '&tab=incident&draft=' + correction.draft + '&issue=' + correction.issue) +
              '#services',
            303
          );
}
