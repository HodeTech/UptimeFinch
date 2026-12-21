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
  day,
  email,
  field,
  form,
  hidden,
  input,
  link,
  page,
  t,
  url,
  type Actor,
  type Store,
} from './core.ts';
import { languages, locales, kinds, type Kind, type Notice, type Setup } from './public.ts';
import {
  getPage,
  messages,
  allTranslations,
  authorized,
  fromFields,
  touch,
  validate,
  oneLine,
  type PageRecord,
  type Contract,
} from './publication.ts';
import { date, details, dns, editor, revision, select } from './setup.ts';
import { benefit } from './promotions.ts';

function stateName(c: Context, r: PageRecord) {
  const tr = t(c);
  if (r.state === 'submitted') return tr('In review', 'İncelemede');
  if (r.state === 'changes') return tr('Needs changes', 'Düzeltme bekliyor');
  return tr('Approved', 'Onaylandı');
}
export function overview(c: Context, store: Store, user: Actor) {
  const tr = t(c);
  const ownerScope = user.scope;
  const rows = store.db.all<PageRecord>(
    'SELECT id,host,state,updated FROM pages WHERE owner=? OR id IN (SELECT page FROM members WHERE principal=?) ORDER BY updated DESC',
    [user.id, user.id]
  );
  const target = user.plan ? '/setup?plan=' + user.plan : '/setup';
  const create = ownerScope ? link(c, target, tr('Create a page', 'Sayfa oluştur') + ' →', true) : '';
  const guide = link(c, '/help', tr('Getting started', 'İlk adımlar'));
  if (!rows.length) {
    if (!ownerScope)
      return `<section><h2>${tr('Awaiting access', 'Erişim bekleniyor')}</h2><p>${tr('Ask the page owner to add your verified address under Team.', 'Sayfa sahibinden Ekip sekmesinde doğrulanmış adresinizi eklemesini isteyin.')}</p>${guide}</section>`;
    return `<section class="welcome"><div><span class="eyebrow">${esc(ownerScope)}${user.plan ? ' · ' + PLANS[user.plan].name : ''}</span>
      <h2>${tr('Create your first status page', 'İlk durum sayfanızı oluşturun')}</h2>
      <p>${tr('Choose your address, languages and services. You can review the page before submitting it.', 'Adresinizi, dillerinizi ve hizmetlerinizi belirleyin. Başvuruyu göndermeden önce sayfanızı inceleyebilirsiniz.')}</p>
      <div class="row">${create}${guide}</div></div></section>
      <ol class="milestones"><li>${tr('Account verified', 'Hesap doğrulandı')}</li><li>${tr('Page setup', 'Sayfa kurulumu')}</li><li>${tr('DNS and review', 'DNS ve inceleme')}</li><li>${tr('Publication', 'Yayın')}</li></ol>`;
  }
  return (
    `<section class="welcome returning"><div><span class="eyebrow">${tr('Workspace', 'Çalışma alanı')}</span><h2>${rows.length} ${tr(rows.length === 1 ? 'status page' : 'status pages', 'durum sayfası')}</h2>
    <div class="row">${create}${link(c, '/help?topic=services', tr('Service guide', 'Hizmet rehberi'))}</div></div></section>` +
    rows
      .map(
        (r) => `<section class="record platform" data-state="${r.state}">
    <div><h2>${link(c, '/page?id=' + r.id, r.host)}</h2><small>${tr('Last change', 'Son değişiklik')} · ${date(r.updated)}</small></div>
    <span class="tag">${stateName(c, r)}</span></section>`
      )
      .join('')
  );
}
function terms(c: Context, store: Store, term: Contract) {
  const tr = t(c),
    remaining = Math.max(0, Math.ceil((term.trialEnd - store.now) / day));
  return `<div class="metrics"><div>${tr('Plan', 'Paket')}<strong>${PLANS[term.plan].name}</strong></div><div>${tr('Trial days left', 'Kalan deneme günü')}<strong>${remaining}</strong></div><div>${tr('Service until', 'Hizmet bitişi')}<strong>${date(term.until)}</strong></div></div>`;
}
function messageFields(c: Context, s: Setup, n?: Notice) {
  const tr = t(c);
  const block = (l: keyof typeof languages, required: boolean) =>
    `<label lang="${l}">${languages[l]}<textarea name="text_${l}" rows="3" maxlength="1500" ${required ? 'required' : ''}>${esc(n?.translations[l] ?? '')}</textarea></label>` +
    (n?.stale?.includes(l)
      ? `<label><input type="checkbox" name="confirm_${l}"> ${languages[l]} · ${tr('Reviewed after correction', 'Düzeltmeden sonra kontrol ettim')}</label>`
      : '');
  return (
    s.languages.map((l) => block(l, true)).join('') +
    (s.languages.length < 5
      ? `<details><summary>${tr('Prepare additional languages', 'Diğer dilleri hazırlayın')}</summary>${locales
          .filter((l) => !s.languages.includes(l))
          .map((l) => block(l, false))
          .join('')}</details>`
      : '')
  );
}
function audience(c: Context, claim: string, correction = false) {
  const tr = t(c);
  return (
    hidden('claim', claim) +
    hidden('operation', randomToken(18)) +
    `<label><input type="checkbox" name="notify"> ${correction ? tr('Notify subscribers of this correction', 'Bu düzeltmeyi abonelere bildir') : tr('Notify matching incident or maintenance subscribers', 'İlgili olay veya bakım abonelerine bildir')}</label>
<small>${tr('Only after publication and sender approval. Announcements and translations are page only.', 'Yayın ve gönderim onayından sonra iletilir. Genel duyurular ve çeviriler yalnızca sayfada görünür.')}</small>`
  );
}
function timeline(c: Context, claim: string, r: PageRecord, s: Setup, items: Notice[], user: Actor, write: boolean) {
  const tr = t(c),
    names = {
      incident: tr('Incident', 'Olay'),
      maintenance: tr('Maintenance', 'Bakım'),
      resolved: tr('Resolved', 'Çözüldü'),
      notice: tr('Announcement', 'Duyuru'),
    };
  const extra =
    s.services.length > 1
      ? `<details><summary>${tr('Additional affected services', 'Etkilenen diğer hizmetler')}</summary>${s.services.map((label) => `<label><input type="checkbox" name="affected" value="${esc(label)}"> ${esc(label)}</label>`).join('')}</details>`
      : '';
  const compose = write
    ? `<section class="composer"><h2>${tr('Publish an update', 'Duyuru yayımla')}</h2><p>${tr('Write a public message in each selected language. Check the publication status after saving.', 'Her dilde ziyaretçiler için bir mesaj yazın. Kaydettikten sonra yayın durumunu kontrol edin.')}</p>${form(c, '/manage', revision(r) + '<div class="pair">' + select('service', tr('Service', 'Hizmet'), Object.fromEntries(s.services.map((k) => [k, k]))) + select('kind', tr('Update type', 'Duyuru türü'), names) + '</div>' + extra + messageFields(c, s) + audience(c, claim) + button(tr('Publish', 'Yayımla'), 'publish'), user)}</section>`
    : '';
  return (
    `<div class="publishing">${compose}<div class="past"><h2>${tr('Update history', 'Duyuru geçmişi')}</h2>
    ${items.length ? '' : `<p>${tr('No updates yet. Your published messages will appear here.', 'Henüz duyuru yok. Yayımlanan mesajlar burada görünecek.')}</p>`}` +
    items
      .map(
        (n) =>
          `<section><small>${date(n.at)}</small><h3>${esc(n.affected?.join(' · ') ?? n.service)} · ${names[n.kind]}</h3><p class="verbatim">${esc(n.translations[s.primary]!)}</p>${
            write
              ? `<details><summary>${tr('Correct or translate', 'Düzelt veya çevir')} · ${Object.keys(n.translations)
                  .map((k) => k.toUpperCase())
                  .join(
                    ' · '
                  )}</summary>${form(c, '/manage', revision(r) + hidden('notice', n.id) + messageFields(c, s, n) + (n.kind === 'notice' ? hidden('operation', randomToken(18)) : audience(c, claim, true)) + button(tr('Update publication', 'Yayını güncelle'), 'correct'), user)}</details>`
              : ''
          }</section>`
      )
      .join('') +
    '</div></div>'
  );
}
function personnel(c: Context, store: Store, r: PageRecord, user: Actor, term: Contract) {
  const tr = t(c),
    labels: Record<string, string> = { viewer: tr('Read only', 'Okuyucu'), editor: tr('Publisher', 'Yayıncı') };
  const members = store.db.all<{ id: string; email: string; role: string }>(
    'SELECT p.id,p.email,m.role FROM members m JOIN principals p ON m.principal=p.id WHERE page=?',
    [r.id]
  );
  return `<section><h2>${tr('Page access', 'Sayfa erişimi')}</h2><p>${tr('Use a registered, verified account. Publishers can publish or correct messages. Only the owner manages access, settings and promotions.', 'Kayıtlı, doğrulanmış bir hesap kullanın. Yayıncılar duyuru ekler veya düzeltir. Erişim, ayarlar ve kampanyalar yalnızca hesap sahibine açıktır.')}</p>${members.map((m) => form(c, '/manage', revision(r) + hidden('principal', m.id) + esc(m.email) + ' · ' + labels[m.role] + ' ' + button(tr('Remove', 'Kaldır'), 'remove', true), user)).join('')}${term.until > store.now && authorized(store, r) ? form(c, '/manage', revision(r) + input('email', tr('Team email', 'Ekip üyesinin e-postası'), '', 'type="email" required') + select('role', tr('Access', 'Erişim'), labels) + button(tr('Save access', 'Erişimi kaydet'), 'member'), user) : ''}<small>${tr('Seats per platform', 'Platform başına koltuk')} · ${PLANS[term.plan].staff}</small></section>`;
}
function design(c: Context, store: Store, user: Actor, r: PageRecord, s: Setup, live: boolean) {
  if (!live) return details(c, s) + dns(c, r);
  const tr = t(c);
  const fields = revision(r) + editor(c, s, true) + button(tr('Publish changes', 'Değişiklikleri yayımla'), 'settings');
  return (
    `<p>${tr('Complete translations on all visible updates before adding a language. Services with published history must remain listed.', 'Yeni bir dil eklemeden önce görünen duyuruları çevirin. Yayın geçmişi olan hizmetler listede kalmalıdır.')}</p>` +
    `<details><summary>${tr('Rename a service without losing subscribers', 'Aboneleri koruyarak hizmet adını değiştir')}</summary>${form(c, '/manage', revision(r) + hidden('operation', randomToken(18)) + hidden('claim', identity(store, r.id).alias) + select('key', tr('Service', 'Hizmet'), Object.fromEntries(services(store, r.id).map((x) => [x.publicKey, x.label]))) + input('label', tr('New name', 'Yeni ad'), '', 'required maxlength="64"') + button(tr('Rename', 'Yeniden adlandır'), 'rename'), user)}</details>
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
  contract: Contract,
  p: Pick<PageRecord, 'host' | 'verified' | 'dirty'>
) {
  const tr = t(c);
  if (contract.until <= store.now) return tr('Expired', 'Süresi doldu');
  if (!authorized(store, p)) return tr('Suspended', 'Askıda');
  return p.dirty ? tr('Publication queued', 'Yayın bekliyor') : tr('Snapshot written', 'Yayın kaydedildi');
}

function noticeTranslations(f: URLSearchParams, settings: Setup) {
  const values: Notice['translations'] = {};
  for (const l of locales) {
    const raw = field(f, 'text_' + l).replaceAll('\r\n', '\n');
    if (raw.trim() || settings.languages.includes(l)) values[l] = clean(raw, 1500);
  }
  return values;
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
  check(!f.has('notify') || notify);
  if (action === 'correct') {
    const key = field(f, 'notice');
    const prior = messages(store, id).find((m) => String(m.id) === key);
    check(prior, 409);
    const changed = settings.languages.some((l) => values[l] !== prior.translations[l]);
    const correction = values[settings.primary] !== prior.translations[settings.primary];
    check(!notify || (correction && prior.kind !== 'notice'));
    if (correction) approvePublication(store, id, prior.id, actor, notify);
    const stale = new Set(prior.stale ?? []);
    for (const l of locales) {
      const priorText = prior.translations[l];
      if (!settings.languages.includes(l) && !f.has('text_' + l) && priorText) values[l] = priorText;
      if (!values[l] || values[l] !== priorText || field(f, 'confirm_' + l) === 'on') stale.delete(l);
      else if (changed && !settings.languages.includes(l)) stale.add(l);
    }
    db.run('UPDATE notices SET translations=?,stale=?,edited=? WHERE page=? AND id=?', [
      JSON.stringify(values),
      JSON.stringify([...stale]),
      changed ? store.now : prior.edited,
      id,
      key,
    ]);
    return;
  }
  const service = field(f, 'service'),
    kind = field(f, 'kind') as Kind;
  check(settings.services.includes(service) && kinds.includes(kind));
  check(!notify || kind !== 'notice');
  const scope = [...new Set([service, ...f.getAll('affected')])];
  const catalog = services(store, id);
  const keys = scope.map((label) => {
    const match = catalog.find((x) => x.label === label);
    check(match);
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

function renameService(store: Store, r: PageRecord, settings: Setup, f: URLSearchParams) {
  const entry = services(store, r.id).find((x) => x.publicKey === field(f, 'key'));
  check(entry);
  const label = oneLine(field(f, 'label'));
  const { settings: updated } = validate({
    ...settings,
    services: settings.services.map((old) => (old === entry.label ? label : old)),
  });
  store.db.run('UPDATE service SET label=? WHERE page=? AND publicKey=?', [label, r.id, entry.publicKey]);
  store.db.run('UPDATE notices SET service=? WHERE page=? AND service=?', [label, r.id, entry.label]);
  store.db.run('UPDATE pages SET settings=? WHERE id=?', [JSON.stringify(updated), r.id]);
}

function updateSettings(store: Store, r: PageRecord, contract: Contract, f: URLSearchParams) {
  const { db } = store;
  const { id } = r;
  const { settings: s } = fromFields(f);
  check(s.host === r.host && s.plan === contract.plan && allTranslations(s.languages, messages(store, id)));
  check(
    db
      .all<{ service: string }>(
        'SELECT DISTINCT a.label service FROM notice_scope n JOIN service a ON n.page=a.page AND n.publicKey=a.publicKey WHERE n.page=?',
        [id]
      )
      .every((n) => s.services.includes(n.service))
  );
  synchronize(store, id, s.services);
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
  check(action === 'member' && member && member.id !== user.id && ['editor', 'viewer'].includes(permission));
  db.run('INSERT INTO members VALUES(?,?,?) ON CONFLICT(page,principal) DO UPDATE SET role=excluded.role', [
    id,
    member.id,
    permission,
  ]);
  const count = db.get<{ n: number }>(
    'SELECT count(DISTINCT principal) n FROM members m JOIN pages p ON p.id=m.page WHERE p.domain=?',
    [r.domain]
  )!.n;
  check(count < PLANS[contract.plan].staff, 409);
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

function manageError(
  c: Context,
  f: URLSearchParams,
  user: Actor,
  r: PageRecord,
  action: string,
  status: 409 | 422,
  issue?: unknown
) {
  const { id } = r;
  const tr = t(c);
  if (action === 'remove' || action === 'member') {
    const message = teamError(c, String(r.version) !== field(f, 'version'), status);
    return c.html(
      page(
        c,
        'management',
        tr('Team access', 'Ekip erişimi'),
        `<p role="alert" autofocus tabindex="-1">${message}</p>` +
          link(c, '/page?id=' + id + '&tab=team', tr('Team', 'Ekip'), true),
        user
      ),
      status
    );
  }
  const settings = action === 'settings' || action === 'rename';
  const fields = settings
    ? ['label', 'host', 'title', 'services', 'primary', 'color', ...locales.map((k) => 'show_' + k)]
    : ['service', 'kind', ...locales.map((k) => 'text_' + k)];
  const labels: Record<string, string> = {
    label: tr('New name', 'Yeni ad'),
    title: tr('Product name', 'Ürün adı'),
    host: tr('Address', 'Adres'),
    services: tr('Services', 'Hizmetler'),
    primary: tr('Default language', 'Varsayılan dil'),
    color: tr('Accent', 'Vurgu rengi'),
    service: tr('Service', 'Hizmet'),
    kind: tr('Type', 'Tür'),
  };
  for (const l of locales) {
    labels['show_' + l] = languages[l];
    labels['text_' + l] = languages[l];
  }
  const draft = fields
    .filter((k) => f.has(k))
    .map((k) => `<label>${labels[k]}<textarea rows="2" readonly>${esc(field(f, k))}</textarea></label>`)
    .join('');
  const reason =
    issue === 'report'
      ? tr(
          'Resolve one open incident or maintenance at a time. Select services from that report only.',
          'Her seferinde tek bir açık olay veya bakımı sonlandırın. Yalnızca o bildirime ait hizmetleri seçin.'
        )
      : action === 'rename'
        ? tr(
            'Choose a unique service name of up to 64 characters.',
            'En fazla 64 karakterlik, benzersiz bir hizmet adı seçin.'
          )
        : f.has('notify')
          ? tr(
              'Review the audience. Announcements and translation-only changes cannot send email.',
              'Alıcıları kontrol edin. Genel duyurular ve yalnızca çeviri değişiklikleri e-posta gönderemez.'
            )
          : '';
  const choices = f.getAll('affected').map(esc).join(', ');
  return c.html(
    page(
      c,
      'management',
      status === 409 ? tr('This page changed', 'Sayfa değişti') : tr('Review the fields', 'Alanları kontrol edin'),
      `<p role="alert" autofocus tabindex="-1">${reason || tr('Nothing was saved. Compare your draft with the current page and complete all selected translations.', 'Değişiklik kaydedilmedi. Taslağınızı güncel sayfayla karşılaştırın ve seçilen tüm çevirileri tamamlayın.')} v${r.version}</p>${f.has('notify') ? `<p>${tr('Email requested', 'E-posta talep edildi')}</p>` : ''}${choices ? `<p>${tr('Additional affected services', 'Etkilenen diğer hizmetler')} · ${choices}</p>` : ''}` +
        link(
          c,
          '/page?id=' + id + '&tab=' + (settings ? 'design' : 'updates'),
          tr('Current page', 'Güncel sayfa'),
          true
        ) +
        draft,
      user
    ),
    status
  );
}

export function workspaces(management: Hono, admin: Hono, store: Store) {
  const { db } = store;
  management.get('/page', (c) => {
    const user = account(c, store, 'management'),
      tr = t(c);
    const { settings: s, r, contract, role } = getPage(store, c.req.query('id') ?? '', user);
    if (!contract)
      return c.html(
        page(
          c,
          'management',
          stateName(c, r),
          `<section class="review-state"><div><span class="eyebrow">${esc(r.host)}</span>
            <h2>${r.state === 'changes' ? tr('Review the requested changes', 'İstenen düzeltmeleri inceleyin') : tr('Application received', 'Başvurunuz alındı')}</h2>
            <p>${r.state === 'changes' ? esc(r.reason) : tr('We will email you when the review is complete. Make sure both DNS records are ready so we can verify your domain.', 'İnceleme sonuçlanınca e-postayla haber vereceğiz. Alan adınızı doğrulayabilmemiz için aşağıdaki iki DNS kaydını hazırlayın.')}</p></div>
            ${link(c, '/setup?id=' + r.id, tr('Edit application', 'Başvuruyu düzenle'), true)}</section>` +
            dns(c, r) +
            details(c, s),
          user
        )
      );
    const live = contract.until > store.now && authorized(store, r),
      owner = role === 'owner';
    const tab = c.req.query('tab') ?? 'updates',
      tabs: Record<string, string> = { updates: tr('Updates', 'Duyurular') };
    if (role !== 'viewer') tabs.delivery = tr('Email delivery', 'E-posta teslimatı');
    if (owner)
      Object.assign(tabs, {
        design: tr('Page settings', 'Sayfa ayarları'),
        team: tr('Team', 'Ekip'),
        term: tr('Plan and promotion', 'Paket ve kampanya'),
      });
    check(Object.hasOwn(tabs, tab), 403);
    const nav = `<nav aria-label="${tr('Workspace', 'Çalışma alanı')}" class="workspace-tabs">${Object.entries(tabs)
      .map(
        ([k, v]) =>
          `<a href="${esc(url(c, '/page?id=' + r.id + '&tab=' + k))}"${k === tab ? ' aria-current="page"' : ''}>${v}</a>`
      )
      .join('')}</nav>`;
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
        content = design(c, store, user, r, s, live);
        break;
      default:
        content = timeline(
          c,
          identity(store, r.id).alias,
          r,
          s,
          messages(store, r.id),
          user,
          live && role !== 'viewer'
        );
    }
    const status = publicationStatus(c, store, r, contract, live);
    const header = `<div class="workspace-meta"><strong>${status}</strong><small>${tr('Last change', 'Son değişiklik')} · ${date(r.updated)} · v${r.version}</small></div>`;
    return c.html(page(c, 'management', s.title, header + nav + content, user));
  });
  management.post('/manage', async (c) => {
    store.limit('manage', account(c, store, 'management').id, 120);
    const f = await body(c, 120000),
      user = account(c, store, 'management', f),
      id = field(f, 'id'),
      action = field(f, 'action');
    try {
      const tab = db.transaction(() => {
        const { r, role, contract, settings } = getPage(store, id, user);
        check(contract && role !== 'viewer', 403);
        check((contract.until > store.now && authorized(store, r)) || action === 'remove', 403);
        const claim = identity(store, id).alias;
        if (action === 'rename') check(role === 'owner', 403);
        if (action === 'rename' || f.has('claim') || f.has('notify')) check(field(f, 'claim') === claim, 409);
        if (action === 'rename' || f.has('notify') || f.has('affected')) check(f.has('operation'));
        if ((action === 'rename' || action === 'publish' || action === 'correct') && f.has('operation')) {
          const operation = field(f, 'operation');
          check(/^[\w-]{24}$/u.test(operation));
          const canonical = [...f]
            .filter(([k]) => k !== 'csrf' && k !== 'affected')
            .map(([k, v]) => [k, k.startsWith('text_') ? v.trim().normalize('NFC').replaceAll('\r\n', '\n') : v])
            .sort();
          const affected = [...new Set(f.getAll('affected'))].filter((label) => label !== f.get('service')).sort();
          const digest = sha256Hex(JSON.stringify([claim, canonical, affected]));
          const prior = db.get<{ digest: string }>(
            'SELECT digest FROM publication_command WHERE page=? AND actor=? AND operation=?',
            [id, user.id, operation]
          );
          if (prior) {
            check(prior.digest === digest, 409);
            return action === 'rename' ? 'design' : 'updates';
          }
          db.run('INSERT INTO publication_command VALUES(?,?,?,?,?)', [id, user.id, operation, digest, store.now]);
        }
        if (action !== 'remove') check(!db.get('SELECT 1 FROM projection_switch WHERE page=?', [id]), 409);
        check(String(r.version) === field(f, 'version'), 409);
        let target = 'updates';
        if (action === 'publish' || action === 'correct') {
          saveNotice(store, user.id, id, f, settings, action);
        } else {
          check(role === 'owner', 403);
          if (action === 'rename') {
            renameService(store, r, settings, f);
            target = 'design';
          } else if (action === 'settings') {
            updateSettings(store, r, contract, f);
            target = 'design';
          } else {
            updateTeam(store, r, contract, user, f, action);
            target = 'team';
          }
        }
        touch(store, id, user, action);
        return target;
      });
      return c.redirect(url(c, '/page?id=' + id + '&tab=' + tab), 303);
    } catch (e) {
      if (!(e instanceof AppError) || (e.status !== 409 && e.status !== 422)) throw e;
      const { role, r } = getPage(store, id, user);
      check(role !== 'viewer', 403);
      return manageError(c, f, user, r, action, e.status, e.detail?.key);
    }
  });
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
