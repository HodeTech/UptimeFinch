import { connectionFields, describePreference, instructions } from '../monitoring/request-fields.ts';
import { preference, type Preference } from '../monitoring/requests.ts';
import { staffDomain } from '../accounts/enterprise.ts';
import { recordName } from '../publication.ts';
import type { Context } from 'hono';
import { PLANS } from '../../domain/plans.ts';
import { randomToken } from '../../lib/crypto.ts';
import { escapeHtml as esc } from '../../web/html.ts';
import { button, check, form, hidden, input, link, minute, page, t, url, type Actor, type Store } from '../core.ts';
import { date, offers, select } from '../setup.ts';
import { currentSession } from '../accounts/sessions.ts';
import { application, termsRevision, type Application } from './entry.ts';
import { mayReview, sync, task, reviewExpired, witnessedPlacement, type Task } from './review.ts';
import type { Candidate } from './proposal.ts';

export const path = '/applications';
export const target = (id: string) => path + '?id=' + id;
const operation = () => hidden('operation', randomToken(18));
const revision = (a: Application) => hidden('id', a.id) + hidden('version', a.version) + operation();
function wrap(c: Context, user: Actor, title: string, content: string) {
  return page(
    c,
    user.portal,
    title,
    '<p class="eyebrow">' +
      t(c)('Private qualification · No live checks or email', 'Özel deneme · Canlı kontrol ve e-posta kapalı') +
      '</p>' +
      content,
    user
  );
}
function state(c: Context, a: Application) {
  const tr = t(c);
  return {
    draft: tr('Draft', 'Taslak'),
    submitted: tr('Queued for review', 'İnceleme sırasında'),
    changes: tr('Changes requested', 'Düzeltme istendi'),
    preparing: tr('Approved · Preparing workspace', 'Onaylandı · Kurulum sürüyor'),
    declined: tr('Declined', 'Reddedildi'),
    ready: tr('Workspace ready', 'Çalışma alanı hazır'),
  }[a.state];
}
function summary(c: Context, a: Application) {
  return (
    '<p><strong>' +
    state(c, a) +
    '</strong> · ' +
    PLANS[a.plan].name +
    ' · ' +
    a.locale.toUpperCase() +
    ' · v' +
    a.version +
    ' · ' +
    date(a.updated) +
    '</p><small class="application-ref">' +
    t(c)('Reference', 'Başvuru no') + ' · <code>' + esc(a.id) +
    '</code></small>'
  );
}
function method(c: Context, kind: string) {
  return {
    manual: t(c)('Manual updates', 'Elle güncelleme'),
    probe: t(c)('HTTPS readiness', 'HTTPS hazırlık kontrolü'),
    traffic: t(c)('Aggregate traffic', 'Toplu trafik'),
  }[kind];
}
function servicePreview(c: Context, item: Candidate['manifest']['components'][number], requested?: Preference) {
  const tr = t(c);
  const { key, labels, source, dependsOn } = item;
  if (requested)
    return `<li>${esc(labels.en)} / ${esc(labels.tr)} · ${tr('Monitoring preference', 'İzleme tercihi')}<br><small>${describePreference(c, requested)}</small></li>`;
  const details = [];
  if (source.kind !== 'manual') {
    details.push(
      tr('Series', 'Seri') + ' · ' + esc(source.series),
      tr('Target revision', 'Hedef sürümü') + ' · ' + esc(source.targetRevision)
    );
    if (source.kind === 'probe')
      details.push(
        esc(source.url),
        tr('Producers', 'Üreticiler') + ' · A ' + esc(source.producers.a) + ' · B ' + esc(source.producers.b)
      );
    else
      details.push(
        tr('Producer', 'Üretici') + ' · ' + esc(source.producer),
        tr('Region', 'Bölge') + ' · ' + esc(source.region)
      );
    details.push(tr('Dependencies', 'Bağımlılıklar') + ' · ' + (esc(dependsOn.join(', ')) || '—'));
  }
  return `<li>${esc(labels.en)} / ${esc(labels.tr)} · <code>${esc(key)}</code> · ${method(c, source.kind)} · ${tr('Unknown', 'Bilinmiyor')}
 ${details.length ? '<br><small>' + details.join('<br>') + '</small>' : ''}</li>`;
}
export function preview(c: Context, d: Candidate) {
  const tr = t(c);
  return `<section class="page-preview" data-color="${d.color}"><h2>${esc(d.title)}</h2><p>${esc(d.company)} · ${esc(d.domain)} → ${esc(d.host)} · ${PLANS[d.plan].name}</p>
 <p>${tr('Product and localized titles are for onboarding. The public page uses the public title above.', 'Ürün ve yerel başlıklar başvuru içindir. Yayımlanan sayfada yukarıdaki yayın başlığı kullanılır.')}</p>
 <p>${tr('Product name', 'Ürün adı')} · ${esc(d.manifest.page.productName)}</p>
 <p>${esc(d.manifest.page.titles.en)} / ${esc(d.manifest.page.titles.tr)} · ${d.primary.toUpperCase()}</p>
 <ol>${d.manifest.components.map((item) => servicePreview(c, item, d.requests?.find((q) => q.key === item.key)?.preference)).join('')}</ol></section>`;
}
export function difference(c: Context, d: Candidate, previous: Candidate) {
  const tr = t(c);
  if (!previous.title) return '';
  const names: Record<string, string> = {
    company: tr('Organization', 'Kuruluş'),
    title: tr('Public title', 'Yayın başlığı'),
    domain: tr('Domain', 'Alan adı'),
    host: tr('Status address', 'Durum adresi'),
    primary: tr('Language', 'Dil'),
    color: tr('Color', 'Renk'),
    plan: tr('Plan', 'Paket'),
    manifest: tr('Page and services', 'Sayfa ve hizmetler'),
    requests: tr('Monitoring', 'İzleme'),
  };
  const changed = Object.keys(names).filter(
    (k) => JSON.stringify(d[k as keyof Candidate]) !== JSON.stringify(previous[k as keyof Candidate])
  );
  const before = previous.manifest.components;
  const delta = d.manifest.components.filter(
    (x) =>
      !before.some((y) => JSON.stringify(x) === JSON.stringify(y)) ||
      JSON.stringify(d.requests?.find((q) => q.key === x.key)) !==
        JSON.stringify(previous.requests?.find((q) => q.key === x.key))
  ).length;
  const removed = before.filter((x) => !d.manifest.components.some((y) => y.key === x.key)).length;
  return `<p>${tr('Changed fields', 'Değişen alanlar')} · ${changed.map((k) => names[k]).join(', ') || '—'} · ${tr('Added or changed services', 'Eklenen veya değişen hizmet')} ${delta} · ${tr('Removed', 'Kaldırılan')} ${removed}</p><details><summary>${tr('Before', 'Önce')}</summary>${preview(c, previous)}</details>`;
}
function multipart(c: Context, user: Actor, a: Application, content: string) {
  return `<form method="post" enctype="multipart/form-data" action="${esc(url(c, path))}">${hidden('csrf', user.csrf) + revision(a) + content}</form>`;
}
function planLimits(c: Context) {
  const tr = t(c);
  const rows = Object.entries(PLANS).map(([id, plan]) =>
    `<span data-plan="${id}"><strong>${plan.name}</strong> · ${plan.components} ${tr('services per page','hizmet / sayfa')} · ${plan.checks} ${tr('HTTP/HTTPS targets','HTTP/HTTPS hedefi')} · ${plan.series} ${tr('traffic series','trafik serisi')}</span>`);
  return '<div class="plan-limits" aria-live="polite">' + rows.join('') + '</div>';
}
function editor(c: Context, user: Actor, a: Application, fields?: URLSearchParams, invalid = '') {
  const tr = t(c),
    d: Candidate = JSON.parse(a.candidate),
    m = d.manifest;
  const value = (key: string, v: string) => fields?.get(key) ?? v;
  const text = (key: string, label: string, v: string, max = 64, required = true) =>
    input(
      key,
      label,
      value(key, v),
      (required ? 'required ' : '') +
        'maxlength="' +
        max +
        '" id="app-' +
        key +
        '"' +
        (invalid === key ? ' aria-invalid="true" aria-describedby="application-error"' : '')
    );
  const info =
    text('company', tr('Organization', 'Kuruluş'), d.company) +
    text('title', tr('Public title', 'Yayın başlığı'), d.title) +
    text('domain', tr('Product domain', 'Ürün alan adı'), d.domain, 220) +
    text('host', tr('Proposed status address', 'Önerilen durum adresi'), d.host, 238) +
    select('plan', tr('Plan', 'Paket'), offers, value('plan', d.plan)) +
    planLimits(c) +
    select(
      'primary',
      tr('Default visitor language', 'Varsayılan ziyaretçi dili'),
      { en: 'English', tr: 'Türkçe' },
      value('primary', d.primary)
    ) +
    select(
      'color',
      tr('Accent color', 'Vurgu rengi'),
      {
        forest: tr('Forest', 'Orman'),
        plum: tr('Plum', 'Erik'),
        graphite: tr('Graphite', 'Grafit'),
        ocean: tr('Ocean', 'Okyanus'),
      },
      value('color', d.color)
    );
  const rows = [...m.components, ...(m.components.length < 50 ? [undefined] : [])]
    .map((x, i) => {
      const source = x?.source;
      const legacy = source && source.kind !== 'manual' ? source : undefined;
      const requested = d.requests?.find((q) => q.key === x?.key)?.preference;
      return `<fieldset><legend>${x ? tr('Service', 'Hizmet') + ' ' + (i + 1) + ' · ' + esc(x.key) : tr('Add a service (optional)', 'Hizmet ekle (isteğe bağlı)')}</legend>
 ${text('en' + i, tr('English name', 'İngilizce ad'), x?.labels.en ?? '', 240, !!x)}
 ${text('tr' + i, tr('Turkish name', 'Türkçe ad'), x?.labels.tr ?? '', 240, !!x)}
 ${connectionFields(c, String(i), requested ?? (legacy ? preference(legacy, 'ready') : undefined), fields, invalid, legacy?.kind)}
 ${x ? '<label><input type="checkbox" name="remove' + i + '" ' + (fields?.has('remove' + i) ? 'checked' : '') + '> ' + tr('Remove', 'Kaldır') + '</label>' : ''}</fieldset>`;
    })
    .join('');
  const guide =
    text('product', tr('Product name', 'Ürün adı'), m.page.productName, 240) +
    text('en', tr('English page title', 'İngilizce sayfa başlığı'), m.page.titles.en, 240) +
    text('tr', tr('Turkish page title', 'Türkçe sayfa başlığı'), m.page.titles.tr, 240) +
    rows;
  const upload = `<label>${tr('One UTF-8 JSON file · v1.0 · 65,536 bytes maximum', 'Tek UTF-8 JSON dosyası · v1.0 · en fazla 65.536 bayt')}<input type="file" name="manifest" accept=".json,application/json"></label>`;
  return `<section><h2>${tr('1 · Platform and plan', '1 · Platform ve paket')}</h2><p>${tr('Keep credentials and personal data out of these fields. Enter a subdomain for the status address.', 'Bu alanlara parola ve kişisel veri girmeyin. Durum adresi için bir alt alan adı girin.')}</p>
 ${multipart(
   c,
   user,
   a,
   '<input type="submit" hidden name="action" value="preview">' +
     info +
     `<h2>${tr('2 · Services', '2 · Hizmetler')}</h2><p>${tr('Start with a service such as Sign-in or API. Use the product domain for health checks.', 'Oturum açma veya API gibi bir hizmetle başlayın. Sağlık kontrolü için ürün alan adınızı kullanın.')}</p>
 <details><summary>${tr('Import JSON instead', 'JSON ile aktar')}</summary><p>${tr('Import replaces the services and their monitoring requests.', 'İçe aktarırsanız hizmetler ve izleme talepleri dosyadaki bilgilerle değiştirilir.')}</p>${link(c, path + '/template?id=' + a.id, tr('Download my template', 'Şablonumu indir')) + upload + button(tr('Preview file', 'Dosyayı önizle'), 'import', true)}</details>` +
     instructions(c) +
     '<small>' +
     tr(
       'After opening, track the connection test and approval in Monitoring.',
       'Sayfa açıldığında bağlantı testini ve onayı İzleme bölümünden takip edin.'
     ) +
     '</small>' +
     guide +
     button(tr('Preview setup', 'Kurulumu önizle'), 'preview')
 )}</section>`;
}
export function confirm(c: Context, user: Actor, a: Application, d: Candidate, digest: string) {
  const tr = t(c);
  return wrap(
    c,
    user,
    tr('3 · Review changes', '3 · Değişiklikleri incele'),
    difference(c, d, JSON.parse(a.candidate)) +
      preview(c, d) +
      multipart(
        c,
        user,
        a,
        hidden('candidate', JSON.stringify(d)) +
          hidden('digest', digest) +
          `<label><input type="checkbox" name="terms" value="${termsRevision}" required> ${tr('I accept the selected plan, pilot terms and the EN/TR visitor copy', 'Seçili paketi, pilot koşullarını ve EN/TR ziyaretçi metinlerini onaylıyorum')} · ${termsRevision}</label>` +
          button(tr('Save draft', 'Taslağı kaydet'), 'save') +
          `<button class="secondary" name="action" value="revise" formnovalidate>${tr('Edit these details', 'Bilgileri düzenle')}</button>`
      ) +
      link(c, target(a.id), tr('Return without saving', 'Kaydetmeden dön'))
  );
}
export function customer(
  c: Context,
  store: Store,
  user: Actor,
  id: string,
  fields?: URLSearchParams,
  error = '',
  invalid = '',
  reviewed?: Candidate
) {
  const tr = t(c);
  if (staffDomain(store, user.id))
    return wrap(
      c,
      user,
      tr('Applications', 'Başvurular'),
      '<p>' +
        tr(
          'Your Scale staff account can only work on its assigned platform. Use a separate owner account to apply.',
          'Scale ekip hesabınız yalnızca atandığı platformda kullanılabilir. Başvuru için ayrı bir sahip hesabı kullanın.'
        ) +
        '</p>'
    );
  if (!id) {
    const rows = store.db.all<Application>(
      'SELECT id,locale,state,version,plan,updated FROM admission_application WHERE owner=? ORDER BY updated DESC,id LIMIT 25',
      [user.id]
    );
    const create = rows.every((x) => x.state === 'ready' || x.state === 'declined')
      ? form(
          c,
          path,
          operation() +
            select('plan', tr('Plan', 'Paket'), offers, user.plan ?? 'team') +
            planLimits(c) +
            '<p>' +
            tr(
              'For private sponsorship, select Scale and enter your coupon after approval.',
              'Özel sponsorluk için Scale seçin ve onaydan sonra kuponunuzu girin.'
            ) +
            '</p>' +
            button(tr('Start an application', 'Başvuru başlat'), 'create'),
          user
        )
      : '';
    const received = store.db.all<{ id: string; host: string }>(
      'SELECT w.id,w.host FROM admission_workspace w JOIN admission_application a ON w.application=a.id WHERE w.owner=? AND a.owner<>? ORDER BY w.id LIMIT 25',
      [user.id, user.id]
    );
    return wrap(
      c,
      user,
      tr('Applications', 'Başvurular'),
      received.map((w) => link(c, path + '/workspace?id=' + w.id, w.host)).join('') +
        rows
          .map(
            (x) =>
              '<section>' +
              summary(c, x) +
              link(c, target(x.id), tr('Open application', 'Başvuruyu aç'), true) +
              '</section>'
          )
          .join('') +
        create
    );
  }
  const a = application(store, id, user.id),
    d: Candidate = JSON.parse(a.candidate);
  let actions = '';
  if (a.state === 'draft') {
    if (a.digest && !fields && !reviewed)
      actions =
        preview(c, d) +
        form(
          c,
          path,
          revision(a) + hidden('digest', a.digest) + button(tr('Submit for review', 'İncelemeye gönder'), 'submit'),
          user
        );
    actions += editor(c, user, reviewed ? { ...a, candidate: JSON.stringify(reviewed) } : a, fields, invalid);
  }
  if (a.state === 'submitted' || a.state === 'changes')
    actions =
      `<p>${esc(a.reason) || tr('Your application is awaiting review. Editing cancels this submission.', 'Başvurunuz inceleme bekliyor. Düzenleme bu gönderimi iptal eder.')}</p><p>TXT · ${esc(recordName(a.domain))} · <code>${esc(a.proof)}</code></p>` +
      form(c, path, revision(a) + button(tr('Edit application', 'Başvuruyu düzenle'), 'edit'), user);
  if (a.state === 'declined')
    actions =
      '<p>' +
      esc(a.reason) +
      ' · ' +
      tr('Contact support with your reference.', 'Başvuru numaranızla destek alın.') +
      '</p>';
  if (a.state === 'preparing')
    actions =
      '<p>' +
      tr(
        'Preparation is in progress. Trial time has not started.',
        'Kurulum sürüyor. Deneme süreniz henüz başlamadı.'
      ) +
      '</p>';
  if (a.state === 'ready' && store.db.get('SELECT 1 FROM admission_workspace WHERE id=? AND owner=?', [id, user.id]))
    actions = link(c, path + '/workspace?id=' + id, tr('Open private workspace', 'Özel çalışma alanını aç'), true);
  return wrap(
    c,
    user,
    tr('Your application', 'Başvurunuz'),
    error +
      summary(c, a) +
      '<p>' +
      tr(
        'Trial starts at private readiness. The public address needs a separate approval.',
        'Deneme, özel çalışma alanı hazır olduğunda başlar. Yayın adresi için ayrı onay gerekir.'
      ) +
      '</p>' +
      actions +
      (a.state === 'draft' || a.state === 'ready' ? '' : preview(c, d))
  );
}
export function workspace(c: Context, store: Store, user: Actor, id: string) {
  const tr = t(c);
  const row = store.db.get<{ candidate: string; owner: string; until: number; ready: number; domain: string }>(
    `SELECT a.candidate,a.owner,p.until,w.ready,w.domain FROM admission_workspace w JOIN platforms p ON p.domain=w.domain AND w.owner=p.owner JOIN platform_term x ON x.domain=w.domain JOIN admission_application a ON a.id=w.application
 WHERE w.id=? AND w.owner=? AND x.retired IS NULL AND w.ready<=? AND p.until>?`,
    [id, user.id, store.now, store.now]
  );
  check(row, 403);
  const draft: Candidate = JSON.parse(row.candidate);
  if (row.owner !== user.id) delete draft.requests;
  const opened = store.db.get("SELECT 1 FROM pages WHERE id=? AND owner=? AND state='active'", [id, user.id]);
  return wrap(
    c,
    user,
    tr('Private workspace', 'Özel çalışma alanı'),
    (opened
      ? '<details><summary>' +
        tr('Original application', 'İlk başvuru') +
        '</summary>' +
        preview(c, draft) +
        '</details>'
      : preview(c, draft)) +
      `<p>${tr('Ready', 'Hazır')} · ${date(row.ready)} · ${tr('Access ends', 'Erişim sonu')} · ${date(row.until)}</p>` +
      '<div class="row">' +
      link(
        c,
        '/billing?domain=' + row.domain,
        draft.plan === 'scale'
          ? tr('Plan and free access codes', 'Paket ve ücretsiz kullanım kodları')
          : tr('Plan and billing', 'Paket ve faturalama')
      ) +
      (opened
        ? link(c, '/sources?id=' + id, tr('Review monitoring connections', 'İzleme bağlantılarını incele'), true)
        : link(c, '/opening?id=' + id, tr('Review public opening', 'Yayın koşullarını incele'), true)) + '</div>'
  );
}
export function queue(c: Context, store: Store, user: Actor) {
  const tr = t(c);
  check(user.roles.includes('sales') || user.roles.includes('review'), 403);
  let html = '';
  const invitation = c.req.query('sent');
  const issued =
    invitation &&
    store.db.get<{ plan: string; locale: string }>(
      'SELECT plan,locale FROM admission_owner WHERE id=? AND issuer=? AND accepted IS NULL AND expires>?',
      [invitation, user.id, store.now]
    );
  if (user.roles.includes('sales') && invitation && issued)
    html +=
      '<p role="status">' +
      tr('Invitation saved to the local inbox', 'Davet yerel kutuya kaydedildi') +
      ' · ' +
      esc(invitation) +
      '</p><code>https://management.uptimefinch.com/signup?plan=' +
      esc(issued.plan) +
      '&amp;lang=' +
      esc(issued.locale) +
      '</code>';
  if (user.roles.includes('sales'))
    html += form(
      c,
      path,
      operation() +
        input('email', tr('Owner email', 'Sahibin e-postası'), '', 'type="email" required maxlength="254"') +
        select('plan', tr('Plan', 'Paket'), offers, 'team') +
        select('locale', tr('Language', 'Dil'), { en: 'English', tr: 'Türkçe' }) +
        button(tr('Invite owner', 'Sahibi davet et'), 'invite'),
      user
    );
  if (user.roles.includes('review')) {
    sync(store);
    const q = c.req.query('q') ?? '',
      after = c.req.query('after') ?? '';
    check(q.length <= 80 && (!after || /^\d{13}\.a[0-9a-f]{32}$/u.test(after)));
    const list = store.db.all<Task & { company: string; plan: string }>(
      `SELECT t.*,json_extract(a.candidate,'$.company') company,a.plan FROM admission_task t JOIN admission_application a ON a.id=t.application AND a.version=t.version
 WHERE t.state IN ('open','held','preparing') AND (t.reviewer IS NULL OR t.reviewer=? OR t.recommended IS NOT NULL OR t.state='held' OR t.claimed<=?
 OR NOT EXISTS(SELECT 1 FROM sessions WHERE digest=t.reviewerSession))
 AND (t.state<>'preparing' OR t.reviewer=? OR t.approver=? OR t.approved<=?) AND (t.submitted,t.application)>(?,?) AND instr(lower(a.id||' '||a.plan||' '||json_extract(a.candidate,'$.company')||' '||a.domain),lower(?))>0
 ORDER BY t.submitted,t.application LIMIT 26`,
      [
        user.id,
        store.now - 15 * minute,
        user.id,
        user.id,
        store.now - 5 * minute,
        Number(after.slice(0, 13)),
        after.slice(14),
        q,
      ]
    );
    html +=
      '<form method="get">' +
      hidden('lang', tr('en', 'tr')) +
      input(
        'q',
        tr('Reference, organization, domain or plan', 'Numara, kuruluş, alan adı veya paket'),
        q,
        'maxlength="80"'
      ) +
      button(tr('Search', 'Ara')) +
      '</form>';
    html +=
      list
        .slice(0, 25)
        .map(
          (x) =>
            '<section>' +
            link(c, target(x.application), x.company + ' · ' + x.plan) +
            ' · ' +
            date(x.submitted) +
            ' · v' +
            x.version +
            ' · ' +
            (x.state === 'held'
              ? tr('On hold', 'Beklemede')
              : x.state === 'preparing'
                ? tr('Preparing', 'Hazırlanıyor')
                : tr('Open', 'Açık')) +
            '</section>'
        )
        .join('') || '<p>' + tr('No pending applications', 'Bekleyen başvuru yok') + '</p>';
    const last = list[24];
    if (last && list.length > 25)
      html += link(
        c,
        path + '?after=' + last.submitted + '.' + last.application + '&q=' + encodeURIComponent(q),
        tr('Next', 'Sonraki')
      );
  }
  return wrap(c, user, tr('Application review', 'Başvuru incelemesi'), html);
}
export function decision(c: Context, store: Store, user: Actor, id: string) {
  const tr = t(c),
    a = application(store, id),
    r = task(store, a);
  check(mayReview(store, user, r), 403);
  const act = (content: string) => form(c, path, revision(a) + content, user);
  const claim =
    !r.reviewer ||
    r.state === 'held' ||
    (r.state === 'open' &&
      (r.claimed + 15 * minute <= store.now || !currentSession(store, r.reviewer, r.reviewerSession)));
  const evidence = hidden('evidence', r.evidence ?? '');
  let actions = '';
  if (claim) actions = act(button(tr('Claim review', 'İncelemeyi üstlen'), 'claim'));
  else if (r.state === 'preparing') {
    const witnessed = witnessedPlacement(store, a, r);
    const expired = reviewExpired(store, r);
    if (r.approver === user.id && (witnessed || !expired))
      actions = act(
        hidden('reservation', r.reservation) + button(tr('Resume private placement', 'Özel kuruluma devam et'), 'retry')
      );
    if (!witnessed && expired)
      actions += act(button(tr('Reopen expired review', 'Süresi biten incelemeyi yeniden aç'), 'reopen', true));
  } else if (r.state === 'open' && r.reviewer === user.id) {
    actions = act(
      input('organization', tr('Verified organization ID', 'Doğrulanmış kuruluş kimliği'), r.organization ?? '') +
        input('product', tr('Verified product lineage', 'Doğrulanmış ürün kimliği'), r.product ?? '') +
        button(tr('Check ownership and sources', 'Sahipliği ve kaynakları kontrol et'), 'check')
    );
    if (r.evidence && r.expires > store.now)
      actions += act(evidence + button(tr('Recommend approval', 'Onay öner'), 'recommend'));
    actions += act(
      input(
        'reason',
        tr('Reason visible to applicant', 'Başvuru sahibine gösterilecek neden'),
        '',
        'required minlength="4" maxlength="500"'
      ) +
        button(tr('Request changes', 'Düzeltme iste'), 'changes') +
        button(tr('Decline', 'Reddet'), 'declined', true)
    );
  } else if (r.state === 'open' && r.recommended)
    actions = act(evidence + button(tr('Approve private placement', 'Özel kurulumu onayla'), 'approve'));
  const prior = store.db.get<{ candidate: string }>(
    'SELECT candidate FROM admission_submission WHERE application=? AND version<? ORDER BY version DESC LIMIT 1',
    [a.id, a.version]
  );
  const d: Candidate = JSON.parse(a.candidate);
  const proof = r.checked
    ? '<p>' +
      esc(r.organization) +
      ' · ' +
      esc(r.product) +
      ' · ' +
      date(r.checked) +
      ' → ' +
      date(r.expires) +
      ' · ' +
      (r.expires > store.now ? tr('Verified', 'Doğrulandı') : tr('Expired', 'Süresi doldu')) +
      '</p>'
    : '<p>' + tr('Awaiting verification', 'Doğrulama bekleniyor') + '</p>';
  return wrap(
    c,
    user,
    tr('Application review', 'Başvuru incelemesi'),
    summary(c, a) +
      (claim ? '' : proof + (prior ? difference(c, d, JSON.parse(prior.candidate)) : '') + preview(c, d)) +
      actions +
      link(c, path, tr('Queue', 'Kuyruk'))
  );
}
