import { transferWindow } from './reservations.ts';
import { order } from './payment.ts';
import { checkoutPage, paymentStatus, transfers, withdrawForm } from './payment-view.ts';
import { describePreference } from '../monitoring/request-fields.ts';
import { staffDomain } from '../accounts/enterprise.ts';
import type { Context } from 'hono';
import { PLANS } from '../../domain/plans.ts';
import { randomToken } from '../../lib/crypto.ts';
import { escapeHtml as esc } from '../../web/html.ts';
import {
  button,
  check,
  form,
  hidden,
  input,
  link,
  minute,
  page,
  t,
  url,
  type Actor,
  type Store,
} from '../core.ts';
import { date, dns, select } from '../setup.ts';
import { currentSession } from '../accounts/sessions.ts';
import { accepting, application, termsRevision, type Application } from './entry.ts';
import { mayReview, sync, task, reviewExpired, witnessedPlacement, type Task } from './review.ts';
import { maxRows, visitorLanguages, visitorName, type Candidate } from './proposal.ts';
import { languages, locales } from '../public.ts';
import { accentColors, choices, editor, planLimits, progress } from './editor.ts';

export const path = '/applications';
export const target = (id: string) => path + '?id=' + id;
const operation = () => hidden('operation', randomToken(18));
const revision = (a: Application) => hidden('id', a.id) + hidden('version', a.version) + operation();
function wrap(c: Context, user: Actor, title: string, content: string, editing = '') {
  const tr = t(c);
  const translate = editing
    ? `<button hidden form="apply" name="action" value="${editing}"></button>
    <button class="secondary" type="submit" form="apply" name="action" value="${editing === 'preview' ? 'translate' : 'translateReview'}"
    lang="${tr('tr', 'en')}" formaction="/applications?lang=${tr('tr', 'en')}" formnovalidate>${tr('Türkçe', 'English')}</button>`
    : undefined;
  return page(
    c,
    user.portal,
    title,
    (editing
      ? ''
      : '<p class="eyebrow">' +
        tr('Private qualification · No live checks or email', 'Özel deneme · Canlı kontrol ve e-posta kapalı') +
        '</p>') + content,
    user,
    false,
    translate
  );
}
function closedReason(c: Context, reason: string) {
  const tr = t(c);
  if (reason === 'expired') return tr('The seven-day approval period ended.', 'Yedi günlük onay süresi doldu.');
  if (reason === 'withdrawn') return tr('You withdrew this application.', 'Başvuruyu geri çektiniz.');
  return tr('Payment was not received.', 'Ödeme alınmadı.');
}
function state(c: Context, a: Pick<Application, 'state'> & { unpaid?: number }) {
  if (a.unpaid && a.state === 'declined') return t(c)('Order closed', 'Sipariş kapandı');
  if (a.unpaid && a.state === 'submitted') return t(c)('Awaiting transfer approval', 'Havale onayı bekleniyor');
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
function summary(c: Context, a: Application, completed = false, unpaid = 0) {
  return (
    (a.host ? '<h2>' + esc(a.host) + '</h2>' : '') +
    '<p><strong>' +
    (completed ? t(c)('Application completed', 'Başvuru tamamlandı') : state(c, { ...a, unpaid })) +
    '</strong> · ' +
    PLANS[a.plan].name +
    ' · ' +
    t(c)('Last updated', 'Son değişiklik') +
    ' · ' +
    date(a.updated) +
    '</p><small class="application-ref">' +
    t(c)('Reference', 'Başvuru no') +
    ' · <code>' +
    esc(a.id) +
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
function servicePreview(c: Context, item: Candidate['manifest']['components'][number], names: string) {
  const tr = t(c);
  const { key, source, dependsOn } = item;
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
  return `<li><div>${names}</div><div><code>${esc(key)}</code> · ${method(c, source.kind)} · ${tr('Unknown', 'Bilinmiyor')}
 ${details.length ? '<br><small>' + details.join('<br>') + '</small>' : ''}</div></li>`;
}
export function preview(c: Context, d: Candidate) {
  const tr = t(c);
  const enabled = visitorLanguages(d);
  const labels = [d.primary, ...enabled.filter((l) => l !== d.primary)];
  const rows = d.manifest.components.map((item, i) => {
    const request = d.requests?.find((q) => q.key === item.key)?.preference;
    const names = labels
      .map((l) => `<span lang="${l}">${esc(visitorName(d, i, l))} <small>· ${languages[l]}</small></span>`)
      .join('');
    if (item.source.kind !== 'manual') return servicePreview(c, item, names);
    return `<li><div>${names}</div><div>${
      request
        ? (request.kind === 'probe'
            ? tr('HTTP / HTTPS health check', 'HTTP / HTTPS sağlık kontrolü')
            : tr('Real traffic', 'Gerçek trafik')) +
          '<small>' +
          describePreference(c, request) +
          '</small>'
        : tr('Manual updates', 'Elle güncelleme')
    }</div></li>`;
  });
  return `<section class="application-summary" data-color="${d.color}">
    <h2>${esc(d.title)}</h2><p>${esc(d.host)}</p>
    <dl><div><dt>${tr('Organization', 'Kuruluş')}</dt><dd>${esc(d.company)} · ${esc(d.domain)}</dd></div>
    <div><dt>${tr('Plan', 'Paket')}</dt><dd>${PLANS[d.plan].name}</dd></div>
    <div><dt>${tr('Default language', 'Ana dil')}</dt><dd>${languages[d.primary]}</dd></div>
    <div><dt>${tr('Additional languages', 'Ek diller')}</dt><dd>${
      labels
        .slice(1)
        .map((l) => languages[l])
        .join(', ') || '—'
    }</dd></div></dl>
    <h3>${tr('Services', 'Hizmetler')} · ${rows.length}</h3><ol>${rows.join('')}</ol>
    ${
      d.requests?.length
        ? '<p>' +
          tr(
            'Monitoring details stay private. Checks require verification, testing and approval.',
            'İzleme bilgileri gizlidir. Kontroller doğrulama, test ve onaydan sonra başlar.'
          ) +
          '</p>'
        : ''
    }
    <details><summary>${tr('Technical details', 'Teknik bilgiler')}</summary>
    <p>${tr('Product name', 'Ürün adı')} · ${esc(d.manifest.page.productName)}</p>
    <p>${tr('File titles', 'Dosya başlıkları')} · ${esc(d.manifest.page.titles.en)} / ${esc(d.manifest.page.titles.tr)}</p>
    ${d.manifest.components.map((item, i) => '<p><code>' + esc(item.key) + '</code> · ' + esc(visitorName(d, i, d.primary)) + '</p>').join('')}
    </details></section>`;
}
export function difference(c: Context, d: Candidate, previous: Candidate) {
  const tr = t(c);
  if (!previous.title) return '';
  const names: Record<string, string> = {
    company: tr('Organization', 'Kuruluş'),
    title: tr('Public title', 'Yayın başlığı'),
    domain: tr('Domain', 'Alan adı'),
    host: tr('Status address', 'Durum adresi'),
    primary: tr('Default language', 'Ana dil'),
    audience: tr('Languages and translations', 'Diller ve çeviriler'),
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
    (x, i) =>
      !before.some((y) => JSON.stringify(x) === JSON.stringify(y)) ||
      visitorLanguages(d).some(
        (l) =>
          visitorName(d, i, l) !==
          visitorName(
            previous,
            before.findIndex((y) => y.key === x.key),
            l
          )
      ) ||
      JSON.stringify(d.requests?.find((q) => q.key === x.key)) !==
        JSON.stringify(previous.requests?.find((q) => q.key === x.key))
  ).length;
  const removed = before.filter((x) => !d.manifest.components.some((y) => y.key === x.key)).length;
  return `<p>${tr('Changed fields', 'Değişen alanlar')} · ${changed.map((k) => names[k]).join(', ') || '—'} · ${tr('Added or changed services', 'Eklenen veya değişen hizmet')} ${delta} · ${tr('Removed', 'Kaldırılan')} ${removed}</p><details><summary>${tr('Before', 'Önce')}</summary>${preview(c, previous)}</details>`;
}
function multipart(c: Context, user: Actor, a: Application, content: string) {
  return `<form id="apply" method="post" enctype="multipart/form-data" action="${esc(url(c, path))}">${hidden('csrf', user.csrf) + revision(a) + content}</form>`;
}
export function confirm(c: Context, user: Actor, a: Application, d: Candidate, digest: string) {
  const tr = t(c);
  return wrap(
    c,
    user,
    tr('Review your application', 'Başvurunuzu kontrol edin'),
    progress(c, 3) +
      '<p>' +
      tr(
        'Check the names and monitoring methods. Next, review the price and apply a coupon before submitting.',
        'Ziyaretçilerin göreceği adları ve izleme yöntemlerini kontrol edin. Sonraki adımda ücreti kontrol edip varsa kuponunuzu uygulayabilirsiniz.'
      ) +
      '</p>' +
      difference(c, d, JSON.parse(a.candidate)) +
      preview(c, d) +
      multipart(
        c,
        user,
        a,
        hidden('candidate', JSON.stringify(d)) +
          hidden('digest', digest) +
          `<label class="apply-agreement"><input type="checkbox" name="terms" value="${termsRevision}" required> <span>${tr('I accept the plan and pilot terms and approve the page text in the selected languages.', 'Paketi, pilot koşullarını ve seçtiğim dillerdeki sayfa metinlerini onaylıyorum.')} <small>${tr('Terms version', 'Koşul sürümü')} · ${termsRevision}</small></span></label>
          <div class="apply-actions"><button class="secondary" name="action" value="revise" formnovalidate>← ${tr('Edit these details', 'Bilgileri düzenle')}</button>
          ${button(tr('Save and continue to payment', 'Kaydet ve ödemeye geç'), 'save')}</div>`
      ) +
      '<p class="apply-cancel">' +
      link(c, target(a.id), tr('Return without saving', 'Kaydetmeden dön')) +
      '</p>',
    'save'
  );
}
type CustomerItem = Pick<Application, 'id' | 'host' | 'updated' | 'plan' | 'state'> & {
  unpaid: number;
  workspace: string | null;
  opened: string | null;
};
function customerItems(store: Store, user: Actor) {
  return store.db.all<CustomerItem>(
      `SELECT a.id,a.host,a.plan,a.updated,a.state,EXISTS(SELECT 1 FROM admission_unpaid WHERE application=a.id) unpaid,
       CASE WHEN t.retired IS NULL AND p.until>? AND w.ready<=? THEN w.id END workspace,
       CASE WHEN t.retired IS NULL AND p.until>? THEN live.id END opened
       FROM admission_application a
       LEFT JOIN admission_workspace w ON w.application=a.id AND w.owner=a.owner
       LEFT JOIN platforms p ON p.domain=w.domain AND p.owner=w.owner
       LEFT JOIN platform_term t ON t.domain=p.domain
       LEFT JOIN pages live ON live.id=w.id AND live.owner=a.owner AND live.state='active' AND live.domain=t.domain
       WHERE a.owner=? ORDER BY a.state IN ('draft','submitted','changes','preparing') DESC,a.updated DESC,a.id LIMIT 25`,
      [store.now, store.now, store.now, user.id]
    );
}

// A submitted transfer or a returned application must stay reachable even with other live pages.
export function applicationProgress(c: Context, store: Store, user: Actor) {
  if (staffDomain(store, user.id)) return '';
  const current = customerItems(store, user).filter(x =>
    x.state !== 'declined' && (x.state !== 'ready' || (x.workspace && !x.opened))
  );
  if (!current.length) return '';
  return `<div class="application-progress"><p class="eyebrow">${t(c)('Applications in progress', 'Devam eden başvurular')}</p>
    ${current.map(x => item(c, x)).join('')}</div>`;
}
function item(c: Context, x: CustomerItem) {
  const tr = t(c);
  const next = {
    draft: tr('Continue draft', 'Taslağa devam et'),
    submitted: x.unpaid
      ? tr('View transfer details', 'Havale bilgilerini gör')
      : tr('View review status', 'İnceleme durumunu gör'),
    changes: tr('Review corrections', 'Düzeltmeleri incele'),
    declined: tr('View reason', 'Nedeni gör'),
    preparing: tr('View progress', 'Kurulumu takip et'),
    ready: tr('View application', 'Başvuru bilgileri'),
  }[x.state];
  const workspace = x.opened
    ? link(c, '/page?id=' + x.opened, tr('Manage page', 'Sayfayı yönet'), true)
    : x.workspace
      ? link(c, path + '/workspace?id=' + x.workspace, tr('Open workspace', 'Çalışma alanını aç'), true)
      : '';
  return `<section class="work-panel"><div class="work-row"><div><h2>${esc(x.host || tr('New status page', 'Yeni durum sayfası'))}</h2>
 <small>${PLANS[x.plan].name} · ${tr('Last updated', 'Son değişiklik')} · ${date(x.updated)}</small></div>
 <span class="work-badge">${x.opened ? tr('Page opened', 'Sayfa açıldı') : x.state === 'ready' && !x.workspace ? tr('Application completed', 'Başvuru tamamlandı') : state(c, x)}</span></div>
 <div class="work-actions">${workspace}${link(c, target(x.id), next, !workspace && ['draft', 'changes'].includes(x.state))}</div></section>`;
}
export function paymentPage(c: Context, store: Store, user: Actor, a: Application, error = '') {
  const tr = t(c);
  if (!accepting(store, a.plan) && !order(store, a.id))
    return wrap(c, user, tr('This plan is paused', 'Bu paket başvuruya kapalı'),
      '<p>' + tr('Your draft is saved. No payment is due.', 'Taslağınız kayıtlı. Ödeme yapmanız gerekmiyor.') + '</p>' +
      (Object.keys(choices(store)).length
        ? link(c, target(a.id)+'&edit=1', tr('Choose another plan','Başka paket seçin'),true)
        : link(c,path,tr('Back to applications','Başvurulara dön'))));
  return checkoutPage(c, store, user, a, preview(c, JSON.parse(a.candidate)), error);
}

// Only return editable values to the owner. Never include form tokens, approval or payment data.
function unsavedCopy(c: Context, candidate: unknown, fields?: URLSearchParams) {
  const tr = t(c);
  // A rejected review can have invalid nested values. Project strings only, without
  // treating the submission as an authorized editor basis or echoing arbitrary keys.
  const object = (v: unknown): Record<string, unknown> =>
    v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {};
  const list = (v: unknown): unknown[] => Array.isArray(v) ? v.slice(0, maxRows) : [];
  const read = (key: string, previous?: unknown) => fields?.get(key) ?? (typeof previous === 'string' ? previous : '');
  const label = (values: Record<string, string>, key: string) => Object.hasOwn(values, key) ? values[key]! : key;
  const d = object(candidate);
  const items = list(object(d.manifest).components).map(object);
  const visible = (languages: unknown, code: string) => !Array.isArray(languages) || languages.includes(code);
  const requests = list(d.requests).map(object);
  const audience = object(d.audience);
  const names = object(audience.names);
  const planNames = Object.fromEntries(Object.entries(PLANS).map(([id, p]) => [id, p.name]));
  const lines = [
    [tr('Organization', 'Kuruluş'), read('company', d.company)],
    [tr('Page title', 'Sayfa başlığı'), read('title', d.title)],
    [tr('Domain', 'Alan adı'), read('domain', d.domain)],
    [tr('Page address', 'Sayfa adresi'), read('host', d.host)],
    [tr('Plan', 'Paket'), label(planNames, read('plan', d.plan))],
    [tr('Default language', 'Ana dil'), label(languages, read('primary', d.primary))],
    [tr('Color', 'Renk'), label(accentColors(c), read('color', d.color))],
  ];
  const monitoring = {
    manual: tr('Manual updates', 'Elle güncelleme'),
    check: tr('HTTP / HTTPS health check', 'HTTP / HTTPS sağlık kontrolü'),
    counter: tr('Real traffic', 'Gerçek trafik'),
    probe: tr('HTTP / HTTPS health check', 'HTTP / HTTPS sağlık kontrolü'),
    traffic: tr('Real traffic', 'Gerçek trafik'),
  };
  const labels = {
    url: tr('Address', 'Adres'), marker: tr('Expected response', 'Beklenen yanıt'),
    series: tr('Series', 'Seri'), region: tr('Region', 'Bölge'),
  };
  function appendValue(name: string, value: string) {
    if (value) lines.push([name, value]);
  }
  const rows = Math.max(items.length, Math.min(maxRows, Number(read('rows')) || 0));
  for (let i = 0; i < rows; i++) {
    const item = items[i];
    const request = item && requests.find((q) => typeof q.key === 'string' && q.key === item.key);
    const source = object(request?.preference ?? item?.source);
    const removed = fields?.get('remove' + i) === 'on' ? tr(' (removed)', ' (kaldırıldı)') : '';
    lines.push(['', ''], [tr('Service', 'Hizmet'), String(i + 1) + removed]);
    for (const l of locales) {
      const fallback = object(item?.labels)[l] ?? list(names[l])[i];
      const active = visible(audience.languages, l);
      appendValue(languages[l], read(l + i, active ? fallback : ''));
    }
    const kind = read('kind' + i, source.kind);
    lines.push([tr('Monitoring', 'İzleme'), label(monitoring, kind)]);
    for (const [key, name] of Object.entries(labels)) appendValue(name, read(key + i, source[key]));
  }
  const text = lines.map(([key, value]) => (key ? key + ' · ' + value : '')).join('\n');
  return (
    '<label>' +
    tr('Unsaved changes', 'Kaydedilmemiş değişiklikler') +
    '<textarea id="unsaved-copy" readonly rows="12">' +
    esc(text) +
    '</textarea></label>'
  );
}

function applicationIntro(c: Context, canStart: boolean, count: number) {
  const tr = t(c);
  if (!canStart)
    return '<p>' + tr(
      'New applications are paused. Your existing applications are still available.',
      'Yeni başvurular duraklatıldı. Mevcut başvurularınıza erişebilirsiniz.'
    ) + '</p>';
  if (count) return '';
  return '<p class="lead">' + tr(
    'Choose a plan to start. You’ll need your domain and the name of at least one service. You can change your plan before submitting.',
    'Başlamak için bir paket seçin. Alan adınız ve en az bir hizmetin adı yeterli. Göndermeden önce paketi değiştirebilirsiniz.'
  ) + '</p>';
}

export function customer(
  c: Context,
  store: Store,
  user: Actor,
  id: string,
  fields?: URLSearchParams,
  error = '',
  invalid = '',
  reviewed?: Candidate,
  unverified?: { candidate: unknown; fields: URLSearchParams }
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
    const rows = customerItems(store, user);
    const allowed = choices(store);
    const canStart = Object.keys(allowed).length > 0;
    const create = canStart && rows.every((x) => x.state === 'ready' || x.state === 'declined')
      ? form(
          c,
          path,
          operation() +
            select('plan', tr('Plan', 'Paket'), allowed, user.plan ?? 'team') +
            planLimits(c,allowed) +
            '<p>' +
            tr(
              'Enter a discount coupon at payment. Without a full discount, pay by bank transfer or SWIFT.',
              'İndirim kuponunuzu ödeme adımında girin. Tam indirim yoksa havale veya SWIFT ile ödeme yapın.'
            ) +
            '</p>' +
            button(tr('Start an application', 'Başvuru başlat'), 'create'),
          user
        )
      : '';
    const received = store.db.all<{ id: string; host: string }>(
      `SELECT w.id,w.host FROM admission_workspace w JOIN admission_application a ON w.application=a.id
       JOIN platforms p ON p.domain=w.domain AND p.owner=w.owner JOIN platform_term t ON p.domain=t.domain
       WHERE w.owner=? AND a.owner<>? AND t.retired IS NULL AND w.ready<=? AND p.until>? ORDER BY w.id LIMIT 25`,
      [user.id, user.id, store.now, store.now]
    );
    return wrap(
      c,
      user,
      tr('Applications', 'Başvurular'),
      applicationIntro(c, canStart, rows.length) +
        received.map((w) => link(c, path + '/workspace?id=' + w.id, w.host)).join('') +
        rows.map((x) => item(c, x)).join('') +
        (create && rows.length
          ? `<details class="work-more"><summary>${tr('Start another application', 'Yeni başvuru oluştur')}</summary>${create}</details>`
          : create)
    );
  }
  const a = application(store, id, user.id),
    d: Candidate = JSON.parse(a.candidate);
  const purchase = order(store, id);
  const unpaid = !!purchase?.total && !purchase.confirmed;
  if (unpaid && a.state !== 'declined' && store.now >= purchase.created + transferWindow)
    return wrap(c, user, tr('Transfer deadline passed', 'Havale onayı süresi doldu'),
      paymentStatus(c, store, purchase, true) + link(c, path, tr('Back to applications', 'Başvurulara dön')));
  let actions = '';
  if (a.state === 'draft') {
    if (!purchase && !Object.keys(choices(store)).length) {
      if (!error && !fields && !reviewed) return paymentPage(c, store, user, a);
      return wrap(c, user, tr('Applications are paused', 'Başvurular duraklatıldı'),
        '<p role="alert" tabindex="-1" autofocus>' + tr(
          'Your changes were not saved. Copy your details before leaving. No payment is due.',
          'Değişiklikleriniz kaydedilmedi. Sayfadan ayrılmadan önce bilgilerinizi kopyalayın. Ödeme yapmanız gerekmiyor.'
        ) + '</p>' + (unverified
          ? unsavedCopy(c, unverified.candidate, unverified.fields)
          : unsavedCopy(c, reviewed ?? d, fields)) +
        (reviewed && !unverified
          ? '<label>' + tr('Service manifest (JSON)', 'Hizmet tanımı (JSON)') +
            '<textarea id="unsaved-manifest" readonly rows="10">' +
            esc(JSON.stringify(reviewed.manifest, null, 2)) + '</textarea></label>'
          : '') +
        link(c, path, tr('Back to applications', 'Başvurulara dön')));
    }
    if (a.digest && !fields && !reviewed && !error && c.req.query('edit') !== '1')
      return paymentPage(c, store, user, a);
    else {
      const download = link(c, path + '/template?id=' + a.id, tr('Download template', 'Şablonu indir'));
      return wrap(
        c,
        user,
        tr('Service application', 'Hizmet başvurusu'),
        progress(c, 1) +
          error +
          multipart(c, user, a, editor(c, store, a, download, fields, invalid, reviewed)) +
          (unpaid ? withdrawForm(c, user, a) : '') +
          '<p class="apply-foot">' +
          tr(
            'Private preview. No live checks or email. Do not enter credentials or personal data.',
            'Özel önizleme. Canlı kontrol ve e-posta kapalı. Parola veya kişisel veri girmeyin.'
          ) +
          '</p>' +
          '<script src="/ui/application.js" defer></script>',
        'preview'
      );
    }
  }
  if (a.state === 'submitted' || a.state === 'changes')
    actions =
      `<p>${esc(a.reason) || (unpaid ? tr('Setup review starts after transfer approval.', 'Kurulum incelemesi havale onayından sonra başlar.') : tr('Your application is awaiting review.', 'Başvurunuz inceleme bekliyor.'))}</p>` +
      (purchase
        ? '<p>' +
          tr(
            'Editing pauses review. Keep the same domain and plan to retain your order.',
            'Düzenleme incelemeyi duraklatır. Siparişinizin korunması için alan adı ve paket sabit kalır.'
          ) +
          '</p>'
        : '') +
      (a.state === 'submitted' ? dns(c, a) : '') +
      '<details><summary>' +
      tr('View submitted details', 'Gönderilen bilgileri göster') +
      '</summary>' +
      preview(c, d) +
      '</details>' +
      form(c, path, revision(a) + button(tr('Edit application', 'Başvuruyu düzenle'), 'edit'), user) + (unpaid ? withdrawForm(c, user, a) : '');
  if (a.state === 'declined')
    actions =
      '<p>' +
      (unpaid ? closedReason(c, a.reason) : esc(a.reason)) +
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
  if (
    a.state === 'ready' &&
    store.db.get(
      `SELECT 1 FROM admission_workspace w JOIN platforms p USING(domain,owner)
    JOIN platform_term t USING(domain) WHERE w.id=? AND w.owner=? AND t.retired IS NULL AND w.ready<=? AND p.until>?`,
      [id, user.id, store.now, store.now]
    )
  )
    actions = link(c, path + '/workspace?id=' + id, tr('Open private workspace', 'Özel çalışma alanını aç'), true);
  const completed = a.state === 'ready' && !actions;
  if (completed) actions = link(c, '/portfolio', tr('Review your platforms', 'Platformlarınızı inceleyin'));
  return wrap(
    c,
    user,
    tr('Your application', 'Başvurunuz'),
    error +
      link(c, path, tr('← Applications', '← Başvurular')) +
      summary(c, a, completed, Number(unpaid)) +
      (purchase ? paymentStatus(c, store, purchase, a.state === 'declined') : '') +
      '<p>' +
      tr(
        'Trial starts at private readiness. The public address needs a separate approval.',
        'Deneme, özel çalışma alanı hazır olduğunda başlar. Yayın adresi için ayrı onay gerekir.'
      ) +
      '</p>' +
      actions +
      (a.state === 'preparing' || a.state === 'declined' ? preview(c, d) : '')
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
    link(c, path, tr('← Applications', '← Başvurular')) +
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
        ? link(c, '/page?id=' + id, tr('Manage page', 'Sayfayı yönet'), true)
        : link(c, '/opening?id=' + id, tr('Review public opening', 'Yayın koşullarını incele'), true)) +
      (opened && user.monitored
        ? link(
            c,
            '/sources?id=' + encodeURIComponent(id),
            tr('Review monitoring connections', 'İzleme bağlantılarını incele')
          )
        : '') +
      '</div>'
  );
}
export function queue(c: Context, store: Store, user: Actor, paused = false) {
  const tr = t(c);
  let html = transfers(c, store, user);
  check(html || user.roles.includes('sales') || user.roles.includes('review'), 403);
  if (html && user.roles.includes('review'))
    html =
      '<p><a href="#setup-review">' + tr('Jump to setup review', 'Kurulum incelemesine git') + ' ↓</a></p>' + html;
  if (paused)
    html = '<p role="alert" tabindex="-1" autofocus>' + tr(
      'This plan is paused. No invitation was sent.',
      'Bu paket için başvurular duraklatıldı. Davet gönderilmedi.'
    ) + '</p>' + html;
  const invitation = c.req.query('sent');
  const issued =
    invitation &&
    store.db.get<{ plan: string; locale: string }>(
      'SELECT plan,locale FROM admission_owner WHERE id=? AND issuer=? AND accepted IS NULL AND expires>?',
      [invitation, user.id, store.now]
    );
  const allowed = choices(store);
  if (user.roles.includes('sales') && invitation && issued && Object.hasOwn(allowed,issued.plan))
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
  if (user.roles.includes('sales') && Object.keys(allowed).length)
    html +=
      '<details class="work-more"><summary>' +
      tr('Invite an owner', 'Platform sahibi davet et') +
      '</summary>' +
      form(
        c,
        path,
        operation() +
          input('email', tr('Owner email', 'Sahibin e-postası'), '', 'type="email" required maxlength="254"') +
          select('plan', tr('Plan', 'Paket'), allowed, 'team') +
          select('locale', tr('Language', 'Dil'), { en: 'English', tr: 'Türkçe' }) +
          button(tr('Invite owner', 'Sahibi davet et'), 'invite'),
        user
      ) +
      '</details>';
  if (user.roles.includes('review')) {
    sync(store);
    const q = c.req.query('q') ?? '',
      after = c.req.query('after') ?? '';
    if (q.length > 80 || (after && !/^\d{13}\.a[0-9a-f]{32}$/u.test(after))) {
      c.status(422);
      return wrap(
        c,
        user,
        tr('Application review', 'Başvuru incelemesi'),
        '<p role="alert">' +
          tr('Invalid application filter.', 'Başvuru filtresi geçersiz.') +
          '</p>' +
          link(c, path, tr('Reset filters', 'Filtreleri sıfırla'))
      );
    }
    const list = store.db.all<Task & { company: string; plan: string }>(
      `SELECT t.*,json_extract(a.candidate,'$.company') company,a.plan FROM admission_task t JOIN admission_application a ON a.id=t.application AND a.version=t.version
 WHERE t.state IN ('open','held','preparing')
 AND EXISTS (SELECT 1 FROM admission_cleared c WHERE c.application=t.application AND c.version=t.version)
 AND (t.reviewer IS NULL OR t.reviewer=? OR t.recommended IS NOT NULL OR t.state='held' OR t.claimed<=?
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
      '<h2 id="setup-review">' +
      tr('Setup review', 'Kurulum incelemesi') +
      '</h2><form method="get" class="coupon-entry">' +
      hidden('lang', tr('en', 'tr')) +
      input(
        'q',
        tr('Reference, organization, domain or plan', 'Numara, kuruluş, alan adı veya paket'),
        q,
        'maxlength="80"'
      ) +
      '<button type="submit">' +
      tr('Search', 'Ara') +
      '</button>' +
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
        .join('') || '<p class="empty-panel">' + tr('No pending applications', 'Bekleyen başvuru yok') + '</p>';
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
        hidden('reservation', r.reservation) +
          button(tr('Resume private placement', 'Özel kuruluma devam et'), 'retry')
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
