import { canCustomize, dashboardPages, editorialTools, pageLive } from './customer-access.ts';
import { applicationProgress } from './admissions/views.ts';
import { inboxCount } from './team/requests.ts';
import { teamPath } from './team/controls.ts';
import { teamRole } from './team/authority.ts';
import { mayPublish } from './publication.ts';
import { deliveryState } from './editorial/bridge.ts';
import { stagedRequests } from './monitoring/requests.ts';
import { requestSummary } from './monitoring/request-fields.ts';
import { registrations } from './monitoring/sources-policy.ts';
import { pollingExample, statusReadiness } from './reader-data/api-example.ts';
import { advanceTranslation, editorialNotice, editorialPage } from './reader-data/archive-editor.ts';
import { displayServices, localeBlockers, localeDependencies, reconcileCatalog } from './branding/locale-data.ts';
import { translationIssues } from './branding/locale-view.ts';
import { requireArchiveReady, withdrawReport } from './reader-data/archive-restrictions.ts';
import { available } from './subscribers/journal.ts';
import { deliveryReport } from './subscribers/operations.ts';
import { approvePublication, identity, services, synchronize } from './identity.ts';
import { randomToken, sha256Hex } from '../lib/crypto.ts';
import { AppError } from '../lib/errors.ts';
import type { Hono, Context } from 'hono';
import { escapeHtml as esc } from '../web/html.ts';
import { PLANS } from '../domain/plans.ts';
import {
  account,
  body,
  button,
  check,
  clean,
  compareEntries,
  compareText,
  day,
  email,
  field,
  form,
  hidden,
  input,
  lang,
  link,
  page,
  t,
  url,
  type Actor,
  type Store,
} from './core.ts';
import { colors, languages, locales, kinds, type Kind, type Notice, type Setup } from './public.ts';
import {
  getPage,
  messages,
  frontPage,
  authorized,
  fromFields,
  touch,
  validate,
  oneLine,
  type PageRecord,
  type Contract,
} from './publication.ts';
import { date, details, dns, editor, revision, select, setupDraft, setupProblem } from './setup.ts';
import { benefit } from './promotions.ts';
import { renewalFields } from './operations/opening.ts';

function stateName(c: Context, r: Pick<PageRecord, 'state'>) {
  const tr = t(c);
  if (r.state === 'submitted') return tr('In review', 'İncelemede');
  if (r.state === 'changes') return tr('Needs changes', 'Düzeltme bekliyor');
  return tr('Approved', 'Onaylandı');
}
export function overview(c: Context, store: Store, user: Actor) {
  const tr = t(c);
  const ownerScope = user.scope;
  const rows = dashboardPages(store, user, true);
  const target = user.plan ? '/setup?plan=' + user.plan : '/setup';
  const create = ownerScope ? link(c, target, tr('Create a page', 'Sayfa oluştur') + ' →', true) : '';
  const guide = link(c, '/help', tr('Getting started', 'İlk adımlar'));
  const invitations = user.operations ? inboxCount(store, user.id) : 0;
  const inbox = invitations
    ? `<section class="row">${invitations} ${tr(invitations === 1 ? 'team invitation' : 'team invitations', 'ekip daveti')} ${link(c, '/team?view=mine', tr('Review invitations', 'Davetleri incele'), true)}</section>`
    : '';
  const progress = user.operations ? applicationProgress(c, store, user) : '';
  if (!rows.length) {
    if (user.operations) {
      const roles = new Set(store.db.all<{ role: string }>(
        `SELECT role FROM team_grant JOIN platform_term USING(domain) WHERE principal=? AND retired IS NULL
         UNION SELECT 'admin' FROM platforms JOIN platform_term USING(domain) WHERE owner=? AND retired IS NULL`,
        [user.id, user.id]
      ).map(row => row.role));
      const access = roles.size ? `<section><h2>${tr('Your team access', 'Ekip yetkileriniz')}</h2><div class="row">
        ${link(c, '/team?view=platforms', roles.has('admin') ? tr('Manage teams', 'Ekipleri yönet') : tr('My roles', 'Rollerim'), true)}
        ${roles.has('billing') ? link(c, '/billing', tr('Plan and billing', 'Paket ve faturalama')) : ''}
        ${roles.has('support') ? link(c, '/support', tr('Support', 'Destek')) : ''}
        ${roles.has('privacy') ? link(c, '/migration', tr('Import and export', 'Veri aktarımı')) : ''}</div></section>` : '';
      if (user.enterpriseLinked) return inbox + access + guide;
      if (progress) return inbox + progress + access;
      return (
        inbox + access +
        '<section class="welcome"><div><h2>' +
        tr('Applications and invitations', 'Başvurular ve davetler') +
        '</h2><p>' +
        tr(
          'Choose a plan, add your services and select a monitoring method. You can resume a draft or join an existing team.',
          'Paketinizi seçin, hizmetleri ekleyin ve izleme yöntemini belirleyin. Taslağınıza dönebilir veya mevcut bir ekibe katılabilirsiniz.'
        ) +
        '</p><div class="row">' +
        link(c, '/applications', tr('My applications', 'Başvurularım'), true) +
        (invitations || roles.size ? '' : link(c, '/team?view=mine', tr('Team invitations', 'Ekip davetleri'))) +
        '</div></div></section>'
      );
    }
    if (!ownerScope)
      return `<section><h2>${tr('Awaiting access', 'Erişim bekleniyor')}</h2><p>${tr('Ask the page owner to add your verified address under Team.', 'Sayfa sahibinden Ekip sekmesinde doğrulanmış adresinizi eklemesini isteyin.')}</p>${guide}</section>`;
    return `<section class="welcome"><div><span class="eyebrow">${esc(ownerScope)}${user.plan ? ' · ' + PLANS[user.plan].name : ''}</span>
      <h2>${tr('Create your first status page', 'İlk durum sayfanızı oluşturun')}</h2>
      <p>${tr('Choose your address, languages and services. You can review the page before submitting it.', 'Adresinizi, dillerinizi ve hizmetlerinizi belirleyin. Başvuruyu göndermeden önce sayfanızı inceleyebilirsiniz.')}</p>
      <div class="row">${create}${guide}</div></div></section>
      <ol class="milestones"><li>${tr('Account verified', 'Hesap doğrulandı')}</li><li>${tr('Page setup', 'Sayfa kurulumu')}</li><li>${tr('DNS and review', 'DNS ve inceleme')}</li><li>${tr('Publication', 'Yayın')}</li></ol>`;
  }
  const canOpen = (row: (typeof rows)[number]) =>
    row.state === 'active' && pageLive(store, row, row.until);
  const ownerLinks = (r: (typeof rows)[number]) => {
    if (r.owner !== user.id || !canOpen(r)) return '';
    const brand = canCustomize(store, r.setupPlan, r.plan)
      ? link(c, '/brand?id=' + r.id, tr('Theme and branding', 'Tema ve marka') + ' →')
      : '';
    const requestLabel = tr(r.pending === 1 ? ' request' : ' requests', ' talep');
    const pending = r.pending ? ' · ' + r.pending + requestLabel : '';
    return brand + link(c, '/sources?id=' + r.id, tr('Monitoring', 'İzleme') + pending + ' →');
  };
  return (
    inbox + progress + `<div class="overview-tools"><h2>${rows.length} ${tr(rows.length === 1 ? 'status page' : 'status pages', 'durum sayfası')}</h2>
    <div class="row">${create}${link(c, '/settings', tr('Manage settings', 'Ayarları yönet'))}${user.operations ? link(c, '/help', tr('Management guide', 'Yönetim rehberi')) : link(c, '/help?topic=services', tr('Service guide', 'Hizmet rehberi'))}</div></div>` +
    rows
      .map(
        (r) => `<section class="record platform" data-state="${r.state === 'active' && !canOpen(r) ? 'inactive' : r.state}">
    <div>${r.title && r.title !== r.host ? '<strong class="page-label">' + esc(r.title) + '</strong>' : ''}<h2>${link(c, '/page?id=' + r.id, r.host)}</h2><small>${tr('Last change', 'Son değişiklik')} · ${date(r.updated)}</small></div>
    <div class="platform-links"><span class="tag">${stateName(c, r)}${r.state === 'active' && r.plan ? ' · ' + PLANS[r.plan].name + ' · ' + snapshotStatus(c, store, r, r) : ''}</span>
    ${link(c, '/settings?id=' + encodeURIComponent(r.id), tr('Page settings', 'Sayfa ayarları') + ' →')}
    ${ownerLinks(r)}
    ${user.operations && r.owner === user.id && r.state === 'active'
      ? link(c, teamPath(r.domain, '', r.id), tr('Team access', 'Ekip erişimi') + ' →')
      : ''}</div></section>`
      )
      .join('')
  );
}
function terms(c: Context, store: Store, term: Contract) {
  if (store.config.operations)
    return link(
      c,
      '/portfolio?domain=' + encodeURIComponent(term.domain),
      t(c)('Usage, deadlines and renewal', 'Kullanım, bitiş ve yenileme'),
      true
    );
  const tr = t(c),
    remaining = Math.max(0, Math.ceil((term.trialEnd - store.now) / day));
  return `<div class="metrics"><div>${tr('Plan', 'Paket')}<strong>${PLANS[term.plan].name}</strong></div><div>${tr('Trial days left', 'Kalan deneme günü')}<strong>${remaining}</strong></div><div>${tr('Service until', 'Hizmet bitişi')}<strong>${date(term.until)}</strong></div></div>`;
}
interface Draft {
  fields: URLSearchParams;
  issue?: string;
  stale: boolean;
}
function draftButton(c: Context, draft: Draft | undefined, action: string, text: string) {
  return draft?.stale
    ? `<button name="review" value="${action}" formnovalidate>${t(c)('Compare with current version', 'Güncel sürümle karşılaştır')}</button>`
    : button(text, action);
}
function invalid(draft: Draft | undefined, key: string) {
  return draft?.issue === key ? ' aria-invalid="true" aria-describedby="setup-error"' : '';
}
function checked(draft: Draft | undefined, key: string) {
  return draft?.fields.get(key) === 'on' ? ' checked' : '';
}
function messageFields(c: Context, s: Setup, n?: Notice, draft?: Draft) {
  const tr = t(c);
  const expanded = draft ? ' open' : '';
  const block = (l: keyof typeof languages, required: boolean) =>
    `<label>${tr('Public message', 'Ziyaretçi mesajı')} · <span lang="${l}">${languages[l]}</span><textarea name="text_${l}" lang="${l}" rows="3" maxlength="1500" ${required ? 'required' : ''}${invalid(draft, 'text_' + l)}>${esc(draft?.fields.get('text_' + l) ?? n?.translations[l] ?? '')}</textarea></label>` +
    (n && (n.stale?.includes(l) || (required && l !== s.primary))
      ? `<label><input type="checkbox" name="confirm_${l}"${checked(draft, 'confirm_' + l)}${invalid(draft, 'confirm_' + l)}> ${languages[l]} · ${tr('Reviewed after correction', 'Düzeltmeden sonra kontrol ettim')}</label>`
      : '');
  return (
    [s.primary, ...s.languages.filter(l => l !== s.primary)].map((l) => block(l, true)).join('') +
    (s.languages.length < 5
      ? `<details${expanded}><summary>${tr('Prepare additional languages', 'Diğer dilleri hazırlayın')}</summary>${locales
          .filter((l) => !s.languages.includes(l))
          .map((l) => block(l, false))
          .join('')}</details>`
      : '')
  );
}
function audience(c: Context, enabled: boolean, correction: boolean, draft?: Draft) {
  const tr = t(c);
  if (!enabled)
    return `<p>${tr('Subscriber email is paused. This update will appear only on the page.', 'Abone e-postaları duraklatıldı. Bu duyuru yalnızca sayfada görünür.')}</p>`;
  return `<label><input type="checkbox" name="notify"${checked(draft, 'notify')}${invalid(draft, 'notify')}> ${correction ? tr('Notify subscribers of this correction', 'Bu düzeltmeyi abonelere bildir') : tr('Notify matching incident or maintenance subscribers', 'İlgili olay veya bakım abonelerine bildir')}</label>
<small>${tr('Only after publication and sender approval. Announcements and translations are page only.', 'Yayın ve gönderim onayından sonra iletilir. Genel duyurular ve çeviriler yalnızca sayfada görünür.')}</small>`;
}
function command(r: PageRecord, claim: string, draft?: Draft) {
  return (
    revision(r) +
    hidden('operation', draft?.fields.get('operation') ?? randomToken(18)) +
    hidden('claim', draft?.fields.get('claim') ?? claim)
  );
}
function servicePicker(c: Context, key: 'service' | 'key', choices: Record<string, string>, draft?: Draft) {
  const tr = t(c);
  const value = draft?.fields.get(key) ?? '';
  // A retired service must never silently select the first remaining option.
  const missing = draft && !Object.hasOwn(choices, value);
  return select(
    key,
    tr('Service', 'Hizmet'),
    missing ? { '': tr('Choose a current service', 'Güncel bir hizmet seçin'), ...choices } : choices,
    missing ? '' : value,
    ' required' + invalid(draft, key)
  );
}
function updateNames(c: Context) {
  const tr = t(c);
  return {
    incident: tr('Incident', 'Olay'),
    maintenance: tr('Maintenance', 'Bakım'),
    resolved: tr('Resolved', 'Çözüldü'),
    notice: tr('Announcement', 'Duyuru'),
  };
}
function updateForm(
  c: Context,
  user: Actor,
  r: PageRecord,
  s: Setup,
  labels: Map<string, string>,
  claim: string,
  enabled: boolean,
  { n, draft, archiveOnly = false }: { n?: Notice; draft?: Draft; archiveOnly?: boolean } = {}
) {
  const tr = t(c);
  const f = draft?.fields;
  let fields = command(r, claim, draft);
  if (n) fields += hidden('notice', n.id);
  else {
    const affected = f?.getAll('affected') ?? [];
    const missing = affected.filter((x) => !s.services.includes(x));
    if (missing.length)
      fields +=
        `<p role="alert">${tr('These service names changed. Review your selection.', 'Bu hizmet adları değişti. Seçiminizi gözden geçirin.')} ${missing.map((x) => esc(x)).join(' · ')}</p>` +
        (draft?.stale ? missing.map((x) => hidden('affected', x)).join('') : '');
    fields +=
      '<div class="pair">' +
      servicePicker(c, 'service', Object.fromEntries(s.services.map((k) => [k, labels.get(k) ?? k])), draft) +
      select('kind', tr('Update type', 'Duyuru türü'), updateNames(c), f?.get('kind') ?? '', invalid(draft, 'kind')) +
      '</div>';
    if (s.services.length > 1) {
      const choices = s.services.map(
        (label) =>
          `<label><input type="checkbox" name="affected" value="${esc(label)}"${affected.includes(label) ? ' checked' : ''}> ${esc(labels.get(label) ?? label)}</label>`
      );
      fields += `<details${affected.length ? ' open' : ''}><summary>${tr('Additional affected services', 'Etkilenen diğer hizmetler')}</summary>${choices.join('')}</details>`;
    }
  }
  fields += messageFields(c, s, n, draft);
  if (archiveOnly)
    fields += `<p>${tr('This correction will only be visible if the update is within the public history window and report limit.', 'Bu düzeltme yalnızca duyuru herkese açık geçmişin süre ve kayıt sınırları içindeyse görünür.')}</p>`;
  else if (n?.kind !== 'notice') fields += audience(c, enabled, !!n, draft);
  fields += n
    ? draftButton(c, draft, 'correct', tr('Update publication', 'Yayını güncelle'))
    : draftButton(c, draft, 'publish', tr('Publish', 'Yayımla'));
  return form(c, '/manage', fields, user);
}
function withdrawalForm(c: Context, user: Actor, r: PageRecord, claim: string, n: Notice) {
  const tr = t(c);
  const details =
    command(r, claim) +
    hidden('notice', n.id) +
    `<p>${tr('This permanently removes the message and its translations from the page and archive. Previously delivered messages cannot be recalled.', 'Bu işlem duyuruyu ve çevirilerini sayfadan ve arşivden kalıcı olarak kaldırır. Önceden teslim edilen iletiler geri alınamaz.')}</p>` +
    button(tr('Withdraw permanently', 'Kalıcı olarak kaldır') + ' · ' + n.id, 'withdraw', true);
  return `<details><summary>${tr('Withdraw this update', 'Bu duyuruyu kaldır')} · ${esc(n.service)} · ${n.id}</summary>${form(c, '/manage', details, user)}</details>`;
}
interface Workspace {
  r: PageRecord;
  s: Setup;
  user: Actor;
  contract: Contract;
  live: boolean;
  publisher: boolean;
  enabled: boolean;
  responder: boolean;
}
function serviceNames(c: Context, store: Store, r: PageRecord, s: Setup) {
  return new Map(displayServices(store, r.id, s.primary, lang(c)).map((x) => [x.value, x.label]));
}
function timeline(
  c: Context,
  store: Store,
  workspace: Workspace,
  items: ReturnType<typeof editorialPage>['items'],
  recent: Set<number>
) {
  const { r, s, user, live, publisher, enabled } = workspace;
  const labels = serviceNames(c, store, r, s);
  const write = live && publisher;
  const claim = identity(store, r.id).alias;
  const tr = t(c),
    names = updateNames(c);
  const empty = items.length
    ? ''
    : `<p>${tr('No updates yet. Your published messages will appear here.', 'Henüz duyuru yok. Yayımlanan mesajlar burada görünecek.')}</p>`;
  const compose = write
    ? `<section class="composer"><h2>${tr('Publish an update', 'Duyuru yayımla')}</h2><p>${tr('Select the affected service. In each language, explain what visitors can do and when you will update them. Check publication status after saving.', 'Etkilenen hizmeti seçin. Her dilde, ziyaretçilerin hangi işlemleri yapabildiğini ve bir sonraki duyurunun zamanını yazın. Kaydettikten sonra yayın durumunu kontrol edin.')}</p>${updateForm(c, user, r, s, labels, claim, enabled)}</section>`
    : '';
  return (
    `<div class="publishing">${compose}<div class="past"><h2>${tr('Update history', 'Duyuru geçmişi')}</h2>
    ${empty}` +
    items
      .map((n) => {
        let edit = '';
        if (write && n.workflow)
          edit = link(
            c,
            '/updates?id=' + encodeURIComponent(r.id) + '&report=' + encodeURIComponent(n.workflow),
            tr('Open timeline', 'Zaman çizelgesini aç')
          );
        else if (write)
          edit = `<details><summary>${tr('Correct or translate', 'Düzelt veya çevir')} · ${Object.keys(n.translations)
            .map((k) => k.toUpperCase())
            .join(
              ' · '
            )}</summary>${updateForm(c, user, r, s, labels, claim, enabled, { n, archiveOnly: !recent.has(n.id) })}</details>`;
        const remove = publisher && (!n.workflow || !write) ? withdrawalForm(c, user, r, claim, n) : '';
        return `<section><small>${date(n.at)}</small><h3>${esc((n.affected ?? [n.service]).map((k) => labels.get(k) ?? k).join(' · '))} · ${names[n.kind]}</h3><p class="verbatim">${esc(n.translations[s.primary]!)}</p>${edit}${remove}</section>`;
      })
      .join('') +
    '</div></div>'
  );
}
function personnel(c: Context, store: Store, r: PageRecord, user: Actor, term: Contract, draft?: Draft) {
  if (store.config.operations)
    return link(
      c,
      teamPath(r.domain, '', r.state === 'active' ? r.id : ''),
      t(c)('Manage access to this page', 'Bu sayfanın erişimini yönet'),
      true
    );
  const tr = t(c),
    labels: Record<string, string> = {
      viewer: tr('Read only', 'Okuyucu'),
      responder: tr('Responder · drafts only', 'Müdahale ekibi · yalnızca taslak'),
      editor: tr('Publisher', 'Yayıncı'),
    };
  const members = store.db.all<{ id: string; email: string; role: string }>(
    'SELECT p.id,p.email,m.role FROM members m JOIN principals p ON m.principal=p.id WHERE page=?',
    [r.id]
  );
  return `<section><h2>${tr('Page access', 'Sayfa erişimi')}</h2><p>${tr('Use a registered, verified account. Publishers can publish or correct messages. Only the owner manages access, settings and promotions.', 'Kayıtlı, doğrulanmış bir hesap kullanın. Yayıncılar duyuru ekler veya düzeltir. Erişim, ayarlar ve kampanyalar yalnızca hesap sahibine açıktır.')}</p>${members.map((m) => form(c, '/manage', revision(r) + hidden('principal', m.id) + esc(m.email) + ' · ' + labels[m.role] + ' ' + button(tr('Remove', 'Kaldır'), 'remove', true), user)).join('')}${term.until > store.now && authorized(store, r) ? form(c, '/manage', revision(r) + input('email', tr('Team email', 'Ekip üyesinin e-postası'), draft?.fields.get('email') ?? '', 'type="email" required' + invalid(draft, 'email')) + select('role', tr('Access', 'Erişim'), labels, draft?.fields.get('role') ?? '') + button(tr('Save access', 'Erişimi kaydet'), 'member'), user) : ''}<small>${tr('Seats per platform', 'Platform başına koltuk')} · ${PLANS[term.plan].staff}</small></section>`;
}
function renameForm(c: Context, store: Store, user: Actor, r: PageRecord, draft?: Draft) {
  const tr = t(c);
  return form(
    c,
    '/manage',
    command(r, identity(store, r.id).alias, draft) +
      servicePicker(
        c,
        'key',
        Object.fromEntries(
          displayServices(store, r.id, JSON.parse(r.settings).primary, lang(c)).map((x) => [x.publicKey, x.label])
        ),
        draft
      ) +
      input(
        'label',
        tr('New name', 'Yeni ad'),
        draft?.fields.get('label') ?? '',
        'required maxlength="64"' + invalid(draft, 'label')
      ) +
      draftButton(c, draft, 'rename', tr('Rename', 'Yeniden adlandır')),
    user
  );
}
function branded(store: Store, r: PageRecord) {
  return !!store.db.get('SELECT 1 FROM brand_revision WHERE domain=? AND owner=? AND binding IN (0,?)', [
    r.domain,
    r.owner,
    identity(store, r.id).binding,
  ]);
}
function appearanceLinks(c: Context, store: Store, r: PageRecord, s: Setup, contract: Contract) {
  const tr = t(c);
  if (!canCustomize(store, s.plan, contract.plan))
    return '<small>' + tr('Branding and visitor languages are unavailable.', 'Marka ve ziyaretçi dili ayarları kullanılamıyor.') + '</small>';
  return link(c, '/brand?id=' + r.id, tr('Branding', 'Sayfa görünümü')) +
    link(c, '/languages?id=' + r.id, tr('Languages and service names', 'Diller ve hizmet adları'));
}

function design(c: Context, store: Store, user: Actor, r: PageRecord, s: Setup, live: boolean, contract: Contract) {
  if (!live) return details(c, s) + dns(c, r);
  const tr = t(c);
  const fields =
    revision(r) +
    editor(c, s, true, undefined, undefined, branded(store, r)) +
    button(tr('Publish changes', 'Değişiklikleri yayımla'), 'settings');
  return (
    `<nav class="row">${user.id === r.owner ? link(c, '/sources?id=' + r.id, tr('Monitoring and connections', 'İzleme ve bağlantılar')) : ''}${appearanceLinks(c, store, r, s, contract)}</nav>` +
    `<p>${tr('Complete translations on all visible updates before adding a language. Services with published history must remain listed.', 'Yeni bir dil eklemeden önce görünen duyuruları çevirin. Yayın geçmişi olan hizmetler listede kalmalıdır.')}</p>` +
    `<details><summary>${tr('Rename a service without losing subscribers', 'Aboneleri koruyarak hizmet adını değiştir')}</summary>${renameForm(c, store, user, r)}</details>
    <p>${tr('Removing a line retires that service. Adding it again creates a new audience.', 'Bir satırı silmek hizmeti sonlandırır. Tekrar eklerseniz abonelikler aktarılmaz.')}</p>` +
    form(c, '/manage', fields, user) +
    dns(c, r)
  );
}

function publicationStatus(c: Context, store: Store, r: PageRecord, contract: Contract, live: boolean) {
  const tr = t(c);
  if (!live) {
    if (contract.until > store.now)
      return tr(
        'Publication suspended. Check DNS with support.',
        'Yayın askıda. DNS kayıtlarını destekle kontrol edin.'
      );
    return tr('Service expired', 'Hizmet süresi doldu');
  }
  if (r.dirty) return tr('Publication queued • refresh to check', 'Yayın sırada • kontrol için yenileyin');
  return `<a href="https://${r.host}/" rel="noreferrer">${r.host} ↗</a>`;
}

function snapshotStatus(
  c: Context,
  store: Store,
  contract: Pick<Contract, 'until'>,
  p: Pick<PageRecord, 'host' | 'verified' | 'dirty'>
) {
  const tr = t(c);
  if (
    store.config.operations &&
    contract.until <= store.now &&
    contract.until + day > store.now &&
    authorized(store, p)
  )
    return tr('Expired · temporary public access', 'Süre doldu · geçici açık yayın');
  if (contract.until <= store.now) return tr('Expired', 'Süresi doldu');
  if (p.verified > store.now || !authorized(store, p)) return tr('Suspended', 'Askıda');
  return p.dirty ? tr('Publication queued', 'Yayın bekliyor') : tr('Snapshot written', 'Yayın kaydedildi');
}

function reject(key: string, status = 422): never {
  throw new AppError(status, 'invalid', 'Invalid workspace change', { detail: { key } });
}
function noticeTranslations(f: URLSearchParams, settings: Setup) {
  const values: Notice['translations'] = {};
  for (const l of locales) {
    const raw = field(f, 'text_' + l).replaceAll('\r\n', '\n');
    if (raw.trim() || settings.languages.includes(l)) {
      try {
        values[l] = clean(raw, 1500);
      } catch (error) {
        if (!(error instanceof AppError) || error.status !== 422) throw error;
        reject('text_' + l);
      }
    }
  }
  return values;
}

// Keep an incomplete correction private until each enabled translation
// is updated or explicitly reviewed. Hidden copies may be reviewed later.
function reviewTranslations(
  f: URLSearchParams,
  settings: Setup,
  prior: Notice,
  values: Notice['translations'],
  correction: boolean
) {
  const stale = new Set(prior.stale ?? []);
  for (const l of locales) {
    const enabled = settings.languages.includes(l);
    const priorText = prior.translations[l];
    if (!enabled && !f.has('text_' + l) && priorText) values[l] = priorText;
    if (!values[l] || values[l] !== priorText || field(f, 'confirm_' + l) === 'on') stale.delete(l);
    else if (correction) stale.add(l);
    if (enabled && stale.has(l)) reject('confirm_' + l);
  }
  return stale;
}

function correctNotice(
  store: Store,
  actor: string,
  id: string,
  f: URLSearchParams,
  settings: Setup,
  values: ReturnType<typeof noticeTranslations>,
  notify: boolean
) {
  const { db } = store;
  const key = field(f, 'notice');
  const prior = editorialNotice(store, id, key);
  check(prior, 409);
  const correction = values[settings.primary] !== prior.translations[settings.primary];
  if (notify && !frontPage(store, id, settings.plan).some((n) => n.id === prior.id)) reject('archive');
  if (notify && (!correction || prior.kind === 'notice')) reject('notify');
  const stale = reviewTranslations(f, settings, prior, values, correction);
  const changed = settings.languages.some(
    (l) => values[l] !== prior.translations[l] || (prior.stale?.includes(l) && !stale.has(l))
  );
  if (correction && !notify) checkSilentCorrection(store, id, prior.id);
  if (correction) approvePublication(store, id, prior.id, actor, notify);
  else if (changed) advanceTranslation(store, id, prior.id);
  db.run('UPDATE notices SET translations=?,stale=?,edited=? WHERE page=? AND id=?', [
    JSON.stringify(values),
    JSON.stringify([...stale]),
    changed ? store.now : prior.edited,
    id,
    key,
  ]);
}
function checkSilentCorrection(store: Store, page: string, notice: number) {
  const status = deliveryState(store, page, notice);
  if (status.pending || status.uncertain) reject('delivery', 409);
}
function saveNotice(
  store: Store,
  actor: string,
  id: string,
  f: URLSearchParams,
  settings: Setup,
  action: 'correct' | 'publish'
) {
  const { db } = store;
  const values = noticeTranslations(f, settings);
  const notify = field(f, 'notify') === 'on';
  if (f.has('notify') && (!notify || !available(store))) reject('paused');
  if (action === 'correct') {
    return correctNotice(store, actor, id, f, settings, values, notify);
  }
  const service = field(f, 'service'),
    kind = field(f, 'kind') as Kind;
  if (!settings.services.includes(service)) reject('service');
  if (!kinds.includes(kind)) reject('kind');
  if (notify && kind === 'notice') reject('notify');
  const scope = [...new Set([service, ...f.getAll('affected')])];
  const catalog = services(store, id);
  const keys = scope.map((label) => {
    const match = catalog.find((x) => x.label === label);
    if (!match) reject('service');
    return match.publicKey;
  });
  const inserted = db.run('INSERT INTO notices(page,service,kind,translations,at,edited) VALUES(?,?,?,?,?,?)', [
    id,
    service,
    kind,
    JSON.stringify(values),
    store.now,
    store.now,
  ]);
  approvePublication(store, id, Number(inserted.lastInsertRowid), actor, notify, keys);
}

function changedCatalog(store: Store, id: string, binding: number, enabled: Setup['languages']) {
  if (store.db.get('SELECT 1 FROM page_locale WHERE page=? AND binding=? AND draft IS NOT NULL', [id, binding]))
    reject('locale-draft');
  if (!reconcileCatalog(store, id, binding, enabled)) reject('locale-label');
  store.db.run(
    `INSERT INTO page_locale(page,binding,revision,liveRevision,draft,labels,updated) VALUES(?,?,1,0,NULL,'{}',?)
    ON CONFLICT(page,binding) DO UPDATE SET revision=revision+1,updated=excluded.updated`,
    [id, binding, store.now]
  );
}
function renameService(store: Store, r: PageRecord, settings: Setup, f: URLSearchParams) {
  const entry = services(store, r.id).find((x) => x.publicKey === field(f, 'key'));
  if (!entry) reject('key');
  const label = oneLine(field(f, 'label'));
  const { settings: updated } = validate({
    ...settings,
    services: settings.services.map((old) => (old === entry.label ? label : old)),
  });
  store.db.run('UPDATE service SET label=? WHERE page=? AND publicKey=?', [label, r.id, entry.publicKey]);
  changedCatalog(store, r.id, identity(store, r.id).binding, settings.languages);
  store.db.run('UPDATE notices SET service=? WHERE page=? AND service=?', [label, r.id, entry.label]);
  store.db.run('UPDATE pages SET settings=? WHERE id=?', [JSON.stringify(updated), r.id]);
}

function updateSettings(store: Store, r: PageRecord, contract: Contract, f: URLSearchParams) {
  const { db } = store;
  const { id } = r;
  if (field(f, 'host') !== r.host || field(f, 'plan') !== contract.plan) reject('contract');
  if (!Object.hasOwn(colors, field(f, 'color'))) reject('color');
  const { settings: s } = fromFields(f);
  const scope = identity(store, id),
    binding = scope.binding;
  const previous = JSON.parse(r.settings) as Setup;
  if (
    previous.primary !== s.primary ||
    previous.languages.length !== s.languages.length ||
    previous.languages.some((l) => !s.languages.includes(l))
  )
    reject('locale-workflow');
  // A legacy form serializes languages in a fixed order. Preserve the approved order.
  s.languages = previous.languages;
  const catalog = services(store, id);
  if (branded(store, r)) {
    const keys = new Map(catalog.map((service) => [service.label, service.publicKey]));
    const before = previous.services.filter((label) => s.services.includes(label)).map((label) => keys.get(label));
    const after = s.services.filter((label) => keys.has(label)).map((label) => keys.get(label));
    if (previous.color !== s.color || previous.title !== s.title || before.some((key, i) => key !== after[i]))
      reject('brand-workflow');
  }
  if (
    !db
      .all<{ service: string }>(
        'SELECT DISTINCT a.label service FROM notice_scope n JOIN service a ON n.page=a.page AND n.publicKey=a.publicKey WHERE n.page=?',
        [id]
      )
      .every((n) => s.services.includes(n.service))
  )
    reject('history');
  const retained = new Set(catalog.filter((x) => s.services.includes(x.label)).map((x) => x.publicKey));
  if (
    registrations(store, id, binding, store.now).some(
      (r) => retained.has(r.key) && r.dependsOn.some((key) => !retained.has(key))
    )
  )
    reject('dependencies');
  synchronize(store, id, s.services);
  if (JSON.stringify(s.services) !== JSON.stringify(previous.services)) changedCatalog(store, id, binding, s.languages);
  db.run('UPDATE pages SET settings=? WHERE id=?', [JSON.stringify(s), id]);
}

function updateTeam(store: Store, r: PageRecord, contract: Contract, user: Actor, f: URLSearchParams, action: string) {
  const { db } = store;
  const { id } = r;
  if (action === 'remove') {
    check(db.run('DELETE FROM members WHERE page=? AND principal=?', [id, field(f, 'principal')]).changes, 409);
    return;
  }
  const member = db.get<{ id: string }>("SELECT id FROM principals WHERE portal='management' AND email=?", [
    email(field(f, 'email')),
  ]);
  const permission = field(f, 'role');
  check(
    action === 'member' && member && member.id !== user.id && ['editor', 'viewer', 'responder'].includes(permission)
  );
  // Count the proposed member once across the platform, plus the owner.
  const others = db.get<{ n: number }>(
    'SELECT count(DISTINCT principal) n FROM members m JOIN pages p ON p.id=m.page WHERE p.domain=? AND principal<>?',
    [r.domain, member.id]
  )!.n;
  check(others + 2 <= PLANS[contract.plan].staff, 409);
  db.run('INSERT INTO members VALUES(?,?,?) ON CONFLICT(page,principal) DO UPDATE SET role=excluded.role', [
    id,
    member.id,
    permission,
  ]);
}

function teamError(c: Context, stale: boolean, status: number) {
  const tr = t(c);
  if (stale) return tr('The page has changed. Reload team access.', 'Sayfa değişti. Ekip erişimini yeniden açın.');
  if (status === 409)
    return tr(
      'Seat limit reached. Remove a seat before adding another.',
      'Koltuk sınırına ulaşıldı. Önce bir erişimi kaldırın.'
    );
  return tr('Enter a verified account other than your own.', 'Kendi hesabınız dışında doğrulanmış bir hesap girin.');
}

function feedback(c: Context, action: string, status: number, key?: string): [string, string?] {
  const tr = t(c);
  if (status === 429)
    return [
      tr('Too many edits. Wait before trying again.', 'Çok fazla düzenleme yaptınız. Yeniden denemeden önce bekleyin.'),
    ];
  if (key === 'projection')
    return [
      tr(
        'Publication is in progress. Try again once it finishes.',
        'Yayın devam ediyor. Tamamlandıktan sonra tekrar deneyin.'
      ),
    ];
  if (key === 'operation')
    return [
      tr(
        'This operation was already used. Compare your draft with the current page.',
        'Bu işlem daha önce kullanıldı. Taslağı güncel sayfayla karşılaştırın.'
      ),
    ];
  if (action === 'member' || action === 'remove')
    return [teamError(c, key === 'version', status), status === 422 ? 'email' : undefined];
  if (key === 'delivery')
    return [
      tr(
        'Delivery is still pending or uncertain. Wait for reconciliation before correcting without notification.',
        'Gönderim sürüyor veya sonucu belirsiz. Bildirimsiz düzeltme için gönderimin netleşmesini bekleyin.'
      ),
    ];
  if (status === 409)
    return [
      tr(
        'The page changed. Compare your draft with the current page before making a new edit.',
        'Sayfa değişti. Yeniden düzenlemeden önce taslağı güncel sayfayla karşılaştırın.'
      ),
    ];
  return settingsFeedback(c, action, key) ?? publicationFeedback(c, action, key);
}
function settingsFeedback(c: Context, action: string, key?: string): [string, string?] | undefined {
  const tr = t(c);
  if (key === 'key') return [tr('Choose a current service.', 'Güncel bir hizmet seçin.'), key];
  if (key === 'locale-draft')
    return [
      tr(
        'Publish or discard your language draft before changing services.',
        'Hizmetleri değiştirmeden önce dil taslağınızı yayımlayın veya silin.'
      ),
    ];
  if (key === 'locale-label')
    return [
      tr(
        'This name duplicates a translated service name. Check the languages first.',
        'Bu ad başka bir hizmetin çevirisiyle aynı. Önce dilleri kontrol edin.'
      ),
    ];
  if (key === 'brand-workflow')
    return [
      tr(
        'Use Branding to change the theme, title, accent color or service order.',
        'Temayı, başlığı, vurgu rengini veya hizmet sırasını değiştirmek için Marka görünümü bölümünü kullanın.'
      ),
    ];
  if (key === 'locale-workflow')
    return [
      tr(
        'Use Languages and service names to review this change.',
        'Bu değişikliği Diller ve hizmet adları bölümünde kontrol edin.'
      ),
    ];
  if (action === 'rename')
    return [
      tr(
        'Choose a unique service name of up to 64 characters.',
        'En fazla 64 karakterlik, benzersiz bir hizmet adı seçin.'
      ),
      'label',
    ];
  if (key === 'contract')
    return [tr('The page address and plan cannot be changed here.', 'Sayfa adresi ve paket buradan değiştirilemez.')];
  if (key === 'dependencies')
    return [
      tr(
        'Remove monitoring dependencies on this service before removing it.',
        'Hizmeti kaldırmadan önce bu hizmete bağlı izleme kaynaklarının bağımlılıklarını kaldırın.'
      ),
      'services',
    ];
  if (key === 'history')
    return [
      tr(
        'Keep services with published history. Use Rename to change a name.',
        'Yayın geçmişi olan hizmetleri koruyun. Adını değiştirmek için Yeniden adlandır seçeneğini kullanın.'
      ),
      'services',
    ];
  if (key === 'color') return [tr('Choose a listed color.', 'Listeden bir renk seçin.'), key];
  if (action !== 'settings') return undefined;
  if (!key)
    return [tr('Enter a product name of up to 64 characters.', 'En fazla 64 karakterlik bir ürün adı girin.'), 'title'];
  return [setupProblem(c, key), key === 'service-name' ? 'services' : key];
}
function publicationFeedback(c: Context, action: string, key?: string): [string, string?] {
  const tr = t(c);
  if (key === 'report')
    return [
      tr(
        'Resolve one open incident or maintenance at a time. Select services from that report only.',
        'Her seferinde tek bir açık olay veya bakımı sonlandırın. Yalnızca o bildirime ait hizmetleri seçin.'
      ),
      action === 'correct' ? 'notify' : 'service',
    ];
  if (key === 'paused')
    return [
      tr(
        'Email is paused. Retry without email or wait for delivery to resume.',
        'E-posta gönderimi duraklatıldı. E-postasız tekrar deneyin veya gönderimin açılmasını bekleyin.'
      ),
    ];
  if (key === 'archive')
    return [
      tr(
        'This correction is archive only. Clear the notification choice.',
        'Bu düzeltme arşivle sınırlı. Bildirim seçimini kaldırın.'
      ),
      'notify',
    ];
  if (key === 'notify')
    return [
      tr(
        'Announcements and translation-only changes cannot send email.',
        'Genel duyurular ve yalnızca çeviri değişiklikleri e-posta gönderemez.'
      ),
      key,
    ];
  if (key?.startsWith('confirm_'))
    return [
      tr(
        'Update this translation or confirm that it still matches the corrected primary text.',
        'Bu çeviriyi güncelleyin veya düzeltilen ana metinle hâlâ uyumlu olduğunu onaylayın.'
      ),
      key,
    ];
  if (key?.startsWith('text_'))
    return [
      languages[key.slice(5) as keyof typeof languages] +
        ' · ' +
        tr(
          'Enter 1–1500 characters without tabs or control characters.',
          'Sekme veya denetim karakteri kullanmadan 1–1500 karakter girin.'
        ),
      key,
    ];
  return [tr('Choose a listed service and update type.', 'Listeden bir hizmet ve duyuru türü seçin.'), key];
}

interface DraftContext {
  user: Actor;
  r: PageRecord;
  original: PageRecord;
  settings: Setup;
  draft: Draft;
  action: string;
  comparing: boolean;
}

function draftAccess(store: Store, f: URLSearchParams, user: Actor, action: string) {
  const { r, role, contract, settings } = getPage(store, field(f, 'id'), user);
  const update = action === 'correct' || action === 'publish' || action === 'withdraw';
  if (update) check(mayPublish(store, r, user.id), 403);
  check(contract && (role === 'owner' || (update && role === 'editor')), 403);
  check(action === 'remove' || action === 'withdraw' || (contract.until > store.now && authorized(store, r)), 403);
  return { r, update, contract, settings };
}

function comparison(c: Context, store: Store, context: DraftContext) {
  const {
    r,
    settings,
    action,
    draft: { fields: f },
  } = context;
  const tr = t(c);
  if (action !== 'settings') {
    check(field(f, 'claim') === identity(store, r.id).alias, 409);
    f.delete('operation');
    f.delete('notify');
    for (const l of locales) f.delete('confirm_' + l);
  }
  return `<h2>${tr('Current version', 'Güncel sürüm')}</h2>` + details(c, settings);
}

function updateDraft(c: Context, store: Store, context: DraftContext) {
  const { r, original, user, settings, draft, action, comparing } = context;
  const f = draft.fields,
    tr = t(c);
  let current = '',
    content: string;
  const prior = action === 'correct' ? editorialNotice(store, r.id, field(f, 'notice')) : undefined;
  const claim = identity(store, r.id).alias;
  if (comparing) {
    if (action === 'publish') {
      const previous = [field(f, 'service'), ...f.getAll('affected')].filter(Boolean);
      current += `<p role="alert">${tr('Select the services again and check their latest status. Previous selection', 'Hizmetleri tekrar seçin ve güncel durumlarını kontrol edin. Önceki seçim')} · ${previous.map((x) => esc(x)).join(' · ')}</p>`;
      f.delete('service');
      f.delete('affected');
    }
    const item = prior ?? messages(store, r.id)[0];
    if (item)
      current += `<section><h3>${esc(item.service)} · ${updateNames(c)[item.kind]} · ${date(item.edited)}</h3>${Object.entries(
        item.translations
      )
        .map(([l, value]) => `<p class="verbatim" lang="${esc(l)}">${esc(value)}</p>`)
        .join('')}</section>`;
  }
  if (action === 'correct' && !prior) {
    content = form(
      c,
      '/manage',
      command(original, claim, draft) +
        hidden('notice', field(f, 'notice')) +
        messageFields(c, settings, undefined, draft),
      user
    );
  } else
    content = updateForm(c, user, original, settings, serviceNames(c, store, r, settings), claim, available(store), {
      n: prior,
      draft,
    });
  return { current, content };
}

function designDraft(c: Context, store: Store, context: DraftContext, contract: Contract, key?: string) {
  const { r, original, user, settings, draft, action } = context;
  const { fields: f, issue } = draft;
  const tr = t(c);
  let current = '',
    content: string;
  const values = { ...setupDraft(c, f, user), host: r.host, plan: contract.plan };
  if (key === 'locale-workflow') {
    const sources = localeDependencies(store, r.id, identity(store, r.id).binding, contract.plan);
    const missing = localeBlockers(values.languages, sources);
    if (missing.length) current += '<ul>' + translationIssues(c, missing).join('') + '</ul>';
  }
  // Read-only fields on a retry must use live values, including after a conflict.
  values.primary = settings.primary;
  values.languages = settings.languages;
  const locked = branded(store, r);
  if (locked) {
    values.title = settings.title;
    values.color = settings.color;
    if (key === 'brand-workflow') values.services = settings.services;
  }
  content =
    action === 'rename'
      ? renameForm(c, store, user, original, draft)
      : form(
          c,
          '/manage',
          revision(original) +
            editor(c, values, true, issue, undefined, locked) +
            draftButton(c, draft, 'settings', tr('Publish changes', 'Değişiklikleri yayımla')),
          user
        );
  if (pageLive(store, r, contract.until)) content += appearanceLinks(c, store, r, settings, contract);
  return { current, content };
}

function manageDraft(
  c: Context,
  store: Store,
  f: URLSearchParams,
  user: Actor,
  action: string,
  status: 200 | 409 | 422 | 429,
  key?: string
) {
  const { r, update, contract, settings } = draftAccess(store, f, user, action);
  const tr = t(c);
  const comparing = status === 200;
  // Only an explicit comparison may prepare a fresh revision. It never publishes.
  const original = comparing ? r : { ...r, version: Number(field(f, 'version')) };
  const [message, issue] = comparing
    ? [
        tr(
          'Nothing was saved. Review the latest version and your draft before submitting.',
          'Değişiklik kaydedilmedi. Göndermeden önce son sürümü ve taslağınızı kontrol edin.'
        ),
      ]
    : feedback(c, action, status, key);
  const draft = { fields: f, issue, stale: key === 'version' || key === 'operation' };
  c.set('managedPage',r.id);
  const context = { r, original, user, settings, draft, action, comparing };
  let current = comparing ? comparison(c, store, context) : '';
  let content = '',
    tab = 'updates';
  if (action === 'withdraw') {
    content = `<p>${tr('Reload the update and review it before withdrawing it.', 'Duyuruyu kaldırmadan önce sayfayı yenileyip içeriği gözden geçirin.')}</p>`;
  } else if (update) {
    const result = updateDraft(c, store, context);
    current += result.current;
    content = result.content;
  } else if (action === 'settings' || action === 'rename') {
    tab = 'design';
    const result = designDraft(c, store, context, contract, key);
    current += result.current;
    content = result.content;
  } else {
    tab = 'team';
    content = personnel(c, store, original, user, contract, draft);
  }
  return c.html(
    page(
      c,
      'management',
      status === 409 || comparing
        ? tr('Review this change', 'Değişikliği inceleyin')
        : tr('Review the fields', 'Alanları kontrol edin'),
      `<p id="setup-error" role="alert" autofocus tabindex="-1">${message} v${r.version}</p>` +
        link(c, '/page?id=' + r.id + '&tab=' + tab, tr('Current page', 'Güncel sayfa'), true) +
        current +
        (comparing ? `<h2>${tr('Your draft', 'Taslağınız')}</h2>` : '') +
        content,
      user
    ),
    status
  );
}

// A redirect can request confirmation, but its contents never become markup.
function confirmedWithdrawal(store: Store, pageId: string, value: string | undefined) {
  if (!value || !/^[1-9]\d{0,15}$/u.test(value)) return false;
  const notice = Number(value);
  return (
    Number.isSafeInteger(notice) &&
    !!store.db.get(
      'SELECT 1 FROM archive_report a JOIN page_identity i USING(page,binding) WHERE page=? AND notice=? AND removed IS NOT NULL',
      [pageId, notice]
    )
  );
}

function updatesTab(c: Context, store: Store, workspace: Workspace) {
  const tr = t(c);
  const { r, s, contract, publisher, live, responder } = workspace;
  const before = c.req.query('before');
  const { items, next } = editorialPage(store, r.id, before);
  const base = '/page?id=' + r.id + '&tab=updates';
  const current = frontPage(store, r.id, contract.plan);
  let content = timeline(c, store, workspace, items, new Set(current.map((n) => n.id)));
  if (publisher && confirmedWithdrawal(store, r.id, c.req.query('withdrawn'))) {
    content = '<p role="status">' + tr('Update withdrawn', 'Duyuru kaldırıldı') + '</p>' + content;
  }
  if (before || next)
    content += `<nav aria-label="${tr('Update history', 'Duyuru geçmişi')}">
    ${before ? link(c, base, tr('Latest updates', 'Son duyurular')) : ''}
    ${next ? link(c, base + '&before=' + next, tr('Older updates', 'Önceki duyurular')) : ''}</nav>`;
  if (live && s.plan === contract.plan && (publisher || responder)) {
    const help = contract.plan === 'launch' ? '' : pollingExample(lang(c));
    const tools = `<div class="row">${link(c, '/updates?id=' + encodeURIComponent(r.id), tr('Incidents and maintenance', 'Olaylar ve bakım'), true)}${!publisher || contract.plan === 'launch' ? '' : link(c, '/templates?id=' + encodeURIComponent(r.id), tr('Templates', 'Şablonlar'))}</div>`;
    content = tools + statusReadiness(lang(c), s.languages, current) + help + content;
  }
  return content;
}

function applicationStatus(c: Context, store: Store, user: Actor, r: PageRecord, s: Setup) {
  const tr = t(c);
  return c.html(
    page(
      c,
      'management',
      stateName(c, r),
      `<section class="review-state"><div><span class="eyebrow">${esc(r.host)}</span>
        <h2>${r.state === 'changes' ? tr('Review the requested changes', 'İstenen düzeltmeleri inceleyin') : tr('Application received', 'Başvurunuz alındı')}</h2>
        <p>${r.state === 'changes' ? esc(r.reason) : tr('Follow your application here. Add both DNS records so we can verify your domain.', 'Başvurunuzu buradan takip edin. Alan adınızı doğrulayabilmemiz için aşağıdaki iki DNS kaydını ekleyin.')}</p></div>
        ${link(c, '/setup?id=' + r.id, tr('Edit application', 'Başvuruyu düzenle'), true)}</section>` +
        dns(c, r) +
        details(c, s) +
        (user.id === r.owner ? requestSummary(c, stagedRequests(store, r.id, user.id)) : ''),
      user
    )
  );
}

function checkPublicationForm(store: Store, id: string, f: URLSearchParams, role: string, action: string) {
  const claim = identity(store, id).alias;
  if (action === 'withdraw') {
    const allowed = ['id', 'version', 'csrf', 'action', 'claim', 'operation', 'notice'];
    check(f.size === allowed.length && allowed.every((key) => f.getAll(key).length === 1), 400);
    check(/^[1-9]\d{0,15}$/u.test(field(f, 'notice')) && Number.isSafeInteger(Number(field(f, 'notice'))), 400);
  }
  if (action === 'rename') check(role === 'owner', 403);
  if (action === 'rename' || f.has('claim') || f.has('notify')) check(field(f, 'claim') === claim, 409);
  if (action === 'rename' || f.has('notify') || f.has('affected')) check(f.has('operation'));
  return claim;
}

// Record the operation inside the same transaction as the edit. Exact retries
// return before the version check, after the current grant and claim checks.
function repeatedPublication(store: Store, id: string, user: Actor, f: URLSearchParams, claim: string, action: string) {
  if (!['rename', 'publish', 'correct', 'withdraw'].includes(action) || !f.has('operation')) return false;
  const { db } = store;
  const operation = field(f, 'operation');
  check(/^[\w-]{24}$/u.test(operation));
  const canonical = [...f]
    .filter(([k]) => k !== 'csrf' && k !== 'affected')
    .map(([k, v]) => [k, k.startsWith('text_') ? v.trim().normalize('NFC').replaceAll('\r\n', '\n') : v])
    .sort(compareEntries);
  const affected = [...new Set(f.getAll('affected'))].filter((label) => label !== f.get('service')).sort(compareText);
  const digest = sha256Hex(JSON.stringify([claim, canonical, affected]));
  const prior = db.get<{ digest: string }>(
    'SELECT digest FROM publication_command WHERE page=? AND actor=? AND operation=?',
    [id, user.id, operation]
  );
  if (prior) {
    if (prior.digest !== digest) reject('operation', 409);
    return true;
  }
  db.run('INSERT INTO publication_command VALUES(?,?,?,?,?)', [id, user.id, operation, digest, store.now]);
  return false;
}

function applyEdit(
  store: Store,
  user: Actor,
  f: URLSearchParams,
  action: string,
  page: ReturnType<typeof getPage>,
  contract: Contract
) {
  const { r, role, settings } = page;
  if (action === 'publish' || action === 'correct') {
    saveNotice(store, user.id, r.id, f, settings, action);
    frontPage(store, r.id, contract.plan);
    return 'updates';
  }
  check(role === 'owner', 403);
  if (action === 'rename') {
    renameService(store, r, settings, f);
    return 'design';
  }
  if (action === 'settings') {
    updateSettings(store, r, contract, f);
    return 'design';
  }
  updateTeam(store, r, contract, user, f, action);
  return 'team';
}

export function workspaces(management: Hono, admin: Hono, store: Store) {
  const { db } = store;
  management.get('/page', (c) => {
    const user = account(c, store, 'management'),
      tr = t(c);
    const { settings: s, r, contract, role } = getPage(store, c.req.query('id') ?? '', user);
    if (!contract) return applicationStatus(c, store, user, r, s);
    const live = pageLive(store, r, contract.until),
      owner = role === 'owner';
    const tab = c.req.query('tab') ?? 'updates',
      tabs: Record<string, string> = { updates: tr('Updates', 'Duyurular') };
    const { publisher, responder } = editorialTools(store, r, user, role);
    const enabled = publisher && available(store);
    if (publisher)
      tabs.delivery = enabled
        ? tr('Email delivery', 'E-posta teslimatı')
        : tr('Email delivery paused', 'E-posta teslimatı duraklatıldı');
    if (owner)
      Object.assign(tabs, {
        design: tr('Page settings', 'Sayfa ayarları'),
        team: tr('Team', 'Ekip'),
        term: tr('Plan and promotion', 'Paket ve kampanya'),
      });
    if (!owner && live && user.operations && teamRole(store, r.domain, user.id, 'admin'))
      tabs.team = tr('Team', 'Ekip');
    check(Object.hasOwn(tabs, tab), 403);
    const nav = `<nav aria-label="${tr('Workspace', 'Çalışma alanı')}" class="workspace-tabs">${Object.entries(tabs)
      .map(
        ([k, v]) =>
          `<a href="${esc(url(c, k === 'team' && user.operations ? teamPath(r.domain, '', live ? r.id : '') : '/page?id=' + r.id + '&tab=' + k))}"${k === tab ? ' aria-current="page"' : ''}>${v}</a>`
      )
      .join('')}${live && owner ? link(c, '/sources?id=' + r.id, tr('Monitoring', 'İzleme')) : ''}</nav>`;
    let content: string;
    switch (tab) {
      case 'delivery':
        content = deliveryReport(c, store, r.id, contract, owner);
        break;
      case 'team':
        content = personnel(c, store, r, user, contract);
        break;
      case 'term':
        content = terms(c, store, contract) + benefit(c, store, r, user);
        break;
      case 'design':
        content = design(c, store, user, r, s, live, contract);
        break;
      default:
        content = updatesTab(c, store, { r, s, user, contract, live, publisher, enabled, responder });
    }
    if (owner && user.operations && !r.verified && contract.until > store.now) {
      content =
        '<section><h2>' +
        tr('Confirm this address', 'Adresi doğrula') +
        '</h2><p>' +
        tr(
          'Review your page settings, staff all duties, then verify the following ownership proof to resume publication.',
          'Sayfa ayarlarını inceleyin, tüm görevleri atayın ve yayına devam etmek için aşağıdaki sahiplik kanıtını doğrulayın.'
        ) +
        '</p><code>' +
        esc(r.proof) +
        '</code>' +
        form(
          c,
          '/opening/renew',
          hidden('id', r.id) +
            hidden('version', r.version) +
            renewalFields(c, store, r, s) +
            button(tr('Verify and reopen', 'Doğrula ve yeniden aç')),
          user
        ) +
        '</section>' +
        content;
    }
    const status = publicationStatus(c, store, r, contract, live);
    const header = `<div class="workspace-meta"><strong>${status}</strong>${link(c, '/settings?id=' + encodeURIComponent(r.id), tr('All settings · ', 'Tüm ayarlar · ') + r.host)}<small>${tr('Last change', 'Son değişiklik')} · ${date(r.updated)} · v${r.version}</small></div>`;
    return c.html(page(c, 'management', s.title, header + nav + content, user));
  });
  management.post('/manage', async (c) => {
    account(c, store, 'management');
    const f = await body(c, 120000),
      user = account(c, store, 'management', f),
      id = field(f, 'id'),
      review = field(f, 'review'),
      action = review || field(f, 'action');
    if (review) check(!f.has('action') && ['publish', 'correct', 'rename', 'settings'].includes(review), 400);
    try {
      store.limit('manage', user.id, 120);
      if (review) return manageDraft(c, store, f, user, action, 200);
      const tab = db.transaction(() => {
        const current = getPage(store, id, user);
        const { r, role, contract } = current;
        check(contract && (role === 'owner' || role === 'editor'), 403);
        if (['publish', 'correct', 'withdraw'].includes(action)) check(mayPublish(store, r, user.id), 403);
        if (store.config.operations)
          check(['publish', 'correct', 'withdraw', 'rename', 'settings'].includes(action), 403);
        check(
          (contract.until > store.now && authorized(store, r)) || action === 'remove' || action === 'withdraw',
          403
        );
        if (['publish', 'correct', 'withdraw', 'settings', 'rename'].includes(action)) requireArchiveReady(store);
        const claim = checkPublicationForm(store, id, f, role, action);
        if (repeatedPublication(store, id, user, f, claim, action)) return action === 'rename' ? 'design' : 'updates';
        if (
          action !== 'remove' &&
          action !== 'withdraw' &&
          db.get('SELECT 1 FROM awaiting_publication WHERE page=?', [id])
        )
          reject('projection', 409);
        if (String(r.version) !== field(f, 'version')) reject('version', 409);
        if (action === 'correct' || (action === 'withdraw' && contract.until > store.now && authorized(store, r)))
          check(!db.get('SELECT 1 FROM editorial_report WHERE page=? AND notice=?', [id, field(f, 'notice')]), 409);
        if (action === 'withdraw') {
          withdrawReport(store, id, r.host, user.id, field(f, 'operation'), Number(field(f, 'notice')));
          return 'updates';
        }
        const target = applyEdit(store, user, f, action, current, contract);
        touch(store, id, user, action);
        return target;
      });
      const receipt = action === 'withdraw' ? '&withdrawn=' + field(f, 'notice') : '';
      return c.redirect(url(c, '/page?id=' + id + '&tab=' + tab + receipt), 303);
    } catch (e) {
      if (!(e instanceof AppError) || (e.status !== 409 && e.status !== 422 && e.status !== 429)) throw e;
      return manageDraft(
        c,
        store,
        f,
        user,
        action,
        e.status,
        typeof e.detail?.key === 'string' ? e.detail.key : undefined
      );
    }
  });
  if (store.config.operations) return;
  admin.get('/customers', (c) => {
    const user = account(c, store, 'admin'),
      tr = t(c);
    check(user.roles.includes('operations'), 403);
    const cursor = c.req.query('after') ?? '';
    const rows = db.all<Contract & { email: string }>(
      'SELECT a.*,p.email FROM platforms a JOIN principals p ON a.owner=p.id WHERE a.domain>? ORDER BY a.domain LIMIT 51',
      [cursor]
    );
    return c.html(
      page(
        c,
        'admin',
        tr('Platforms', 'Platformlar'),
        (rows.length
          ? ''
          : `<section class="empty">${tr('No platforms in this view.', 'Bu görünümde platform yok.')}</section>`) +
          rows
            .slice(0, 50)
            .map(
              (r) =>
                `<section class="customer"><div class="record"><h2>${esc(r.domain)}</h2><span class="tag">${r.until > store.now ? tr('Active', 'Etkin') : tr('Expired', 'Süresi doldu')}</span></div><p>${esc(r.email)}</p>${terms(c, store, r)}${db
                  .all<{ host: string; verified: number; dirty: number }>(
                    "SELECT host,verified,dirty FROM pages WHERE domain=? AND state='active'",
                    [r.domain]
                  )
                  .map(
                    (p) =>
                      `<p>${p.host} · DNS ${p.verified ? date(p.verified) : tr('Unconfirmed', 'Doğrulanmadı')} · ${snapshotStatus(c, store, r, p)}</p>`
                  )
                  .join('')}</section>`
            )
            .join('') +
          (rows.length > 50 ? link(c, '/customers?after=' + rows[49]!.domain, tr('Next', 'Sonraki')) : ''),
        user
      )
    );
  });
}
