import { roleNames, status, localState } from './workspace.ts';
import { minute } from './identity.ts';
import type { Pages } from './pages.ts';
import type { Invitation } from './operations.ts';
import type { Context, Hono } from 'hono';
import { parseOnboardingManifest, type OnboardingManifest } from '../integrations/onboarding.ts';
import { PLANS } from '../services/commercial.ts';
import { AppError } from '../lib/errors.ts';
import { escapeHtml as esc } from '../web/html.ts';
import { readForm, readText } from '../web/http.ts';
import { hidden } from '../web/staff-session.ts';
import { ensure, plan, label, type Session } from './identity.ts';
import { type Application, type Applications, service, setupSource, AddressConflict } from './applications.ts';
import { get, input, select, submit, view, type View } from './view.ts';

export const fields = (a: Application) => hidden('id', a.id) + hidden('version', a.version);
export function preview(m: ReturnType<typeof parseOnboardingManifest>, ui: View) {
  const { t, lang } = ui;
  return `<section class="phone"><small>${t('Private preview', 'Özel önizleme')}</small><h2>${esc(m.page.titles[lang])}</h2>${m.components
    .map(
      (c) =>
        `<article><strong>${esc(c.labels[lang])}</strong><br><small>${c.source.kind === 'manual' ? t('Manual updates', 'Elle güncelleme') : t('Awaiting data', 'Veri bekleniyor')} · ${t('Unknown', 'Bilinmiyor')}</small></article>`
    )
    .join('')}</section>`;
}
export function comparison(old: string, updated: string, ui: View) {
  const { t } = ui;
  return `<div class="grid">${[old, updated]
    .filter((_, i) => old !== updated || i === 1)
    .map((s, i) => {
      const m = parseOnboardingManifest(s);
      return `<div><h3>${i || old === updated ? t('Proposed', 'Önerilen') : t('Saved', 'Kayıtlı')}</h3>${esc(m.page.productName)}
      <ul>${m.components.map((c) => `<li>${esc(c.labels.en)} / ${esc(c.labels.tr)} · ${esc(localState(c.source.kind, ui))}${c.source.kind === 'probe' ? ' · ' + esc(c.source.url) : ''}</li>`).join('')}</ul>
      <details><summary>JSON v1</summary><pre>${esc(JSON.stringify(m, null, 2))}</pre></details></div>`;
    })
    .join('')}</div>`;
}
async function upload(c: Context, authorize: (fields: URLSearchParams) => void) {
  const content = c.req.header('content-type') ?? '';
  ensure(/^multipart\/form-data;\s*boundary=/iu.test(content));
  const text = await readText(c, 70 * 1024);
  // Browser forms put the hidden token before the file. Check the bounded prefix before
  // multipart decoding and verify the exact parsed field again before accepting content.
  const csrf = /\r\ncontent-disposition: form-data; name="csrf"\r\n\r\n([a-z0-9_-]+)\r\n/iu.exec(text.slice(0, 4096))?.[1];
  ensure(csrf);
  authorize(new URLSearchParams({ csrf }));
  const parts = await new Response(text, { headers: { 'content-type': content } }).formData().catch(() => {
    throw new AppError(422, 'invalid', 'Invalid multipart upload.');
  });
  const keys = ['csrf', 'id', 'version', 'manifest'];
  ensure([...parts].length === 4 && keys.every((k) => parts.getAll(k).length === 1));
  const file = parts.get('manifest');
  ensure(
    file instanceof File &&
      file.size > 0 &&
      file.size <= 65536 &&
      /\.json$/iu.test(file.name) &&
      ['application/json', 'application/octet-stream', ''].includes(file.type)
  );
  const form = new URLSearchParams();
  for (const k of keys.slice(0, 3)) {
    const v = parts.get(k);
    ensure(typeof v === 'string');
    form.set(k, v);
  }
  return { form, file };
}
type Retry = { values: URLSearchParams; status: 409 | 422; field?: string; reupload?: boolean };
function errorField(retry: Retry, step: number, ui: View) {
  const { t } = ui;
  if (step === 1) {
    if (retry.status === 409 || retry.field === 'host')
      return { name: 'host', text: t('Status address', 'Durum adresi') };
    if (retry.field === 'domain') return { name: 'domain', text: t('Product domain', 'Ürün alan adı') };
    if (retry.field === 'name') return { name: 'name', text: t('Product name', 'Ürün adı') };
  }
  if (step === 3 && retry.field === 'nominee')
    return { name: 'nominee', text: t('Second administrator', 'İkinci yönetici') };
  const title = /^page\.titles\.(en|tr)$/u.exec(retry.field ?? '');
  if (step === 3 && title)
    return { name: title[1]!, text: t('Page title', 'Sayfa başlığı') + ' · ' + title[1]!.toUpperCase() };
  if (step === 2) return serviceErrorField(retry, ui);
}
function serviceErrorField(retry: Retry, { t }: View) {
  const service = /^components\[(\d{1,2})\]\.labels\.(en|tr)$/u.exec(retry.field ?? '');
  if (!service) return;
  const removed = /^remove-(\d+)$/u.exec(retry.values.get('action') ?? '');
  let index = Number(service[1]);
  if (removed && Number(removed[1]) <= index) index++;
  return {
    name: service[2]! + index,
    text: t('Service ', 'Hizmet ') + (index + 1) + ' · ' + service[2]!.toUpperCase(),
  };
}
function applicationHeader(a: Application, { link, t }: View) {
  return `<div class="context">${link('/applications', t('Platforms', 'Platformlar'))} · ${PLANS[a.plan].name} · #${a.version} <details><summary>${t('Application reference', 'Başvuru numarası')}</summary><small>${esc(a.id)}</small></details></div>`;
}
function draft(a: Application, ui: View, step: number, retry?: Retry) {
  const title = retry
    ? ui.t('Check your entries', 'Girdilerinizi kontrol edin')
    : ui.t('Set up your status page', 'Durum sayfanızı kurun');
  return ui.page(
    title,
    applicationHeader(a, ui) + (a.reason ? `<p class="notice">${esc(a.reason)}</p>` : '') + steps(a, ui, step, retry),
    false,
    !retry
  );
}
function guidance(ui: View, a: Application, step: number, status: Retry['status']) {
  const { t } = ui;
  if (status === 409)
    return t(
      'This status address is unavailable. Choose another subdomain.',
      'Bu durum adresi kullanılamıyor. Başka bir alt alan adı seçin.'
    );
  if (step === 1)
    return t(
      'Use a plain product name (up to 100 characters) and a .test domain. Leave the status address blank or enter a subdomain of that domain.',
      'En fazla 100 karakterlik düz metin bir ürün adı ve .test uzantılı bir alan adı kullanın. Durum adresini boş bırakın veya bu alan adına ait bir alt alan adı girin.'
    );
  if (step === 2) {
    const limits = PLANS[a.plan];
    return (
      t(
        'Check both service names and dependencies. Plan limits for services, HTTPS checks and aggregates',
        'İki dildeki hizmet adlarını ve bağımlılıkları kontrol edin. Hizmet, HTTPS kontrolü ve toplu ölçüm sınırları'
      ) + ` · ${limits.components} / ${limits.checks} / ${limits.series}`
    );
  }
  return t(
    'Enter both page titles. Use a different test email for the second administrator or leave it blank.',
    'İki sayfa başlığını da girin. İkinci yönetici için farklı bir test e-postası kullanın veya alanı boş bırakın.'
  );
}
function retryWarning(a: Application, ui: View, step: number, retry: Retry, invalid: ReturnType<typeof errorField>) {
  const { t, link } = ui;
  const message =
    invalid && /^(?:en|tr)\d*$/u.test(invalid.name)
      ? t('Use 1–240 characters of plain text.', '1–240 karakterlik düz metin girin.')
      : guidance(ui, a, step, retry.status);
  const hint =
    (invalid ? `<a href="#invalid-entry">${invalid.text}</a> · ` : '') +
    message +
    (retry.reupload
      ? t(' After saving the address, upload the file again.', ' Adresi kaydettikten sonra dosyayı tekrar yükleyin.')
      : '');
  const returnStep = retry.status === 409 ? 1 : step;
  const discard =
    retry.status === 409
      ? t('Discard edits and change address', 'Değişiklikleri at ve adresi değiştir')
      : t('Discard edits and reload the saved step', 'Değişiklikleri at ve kayıtlı adımı aç');
  return `<div role="alert" class="notice" tabindex="-1" autofocus><strong>${t('Draft unchanged', 'Taslak değişmedi')}</strong><p id="entry-error">${hint}</p>${link('/apply?id=' + a.id + '&step=' + returnStep, discard)}</div>`;
}

function stepFields(
  a: Application,
  m: OnboardingManifest,
  ui: View,
  step: number,
  retry?: Retry,
  invalidName?: string
) {
  const { t } = ui;
  const value = (key: string, saved: string) => retry?.values.get(key) ?? saved;
  const text = (name: string, title: string, saved: string, attributes = 'required maxlength="240"') =>
    input(
      name,
      title,
      value(name, saved),
      attributes +
        (invalidName === name ? ' id="invalid-entry" aria-invalid="true" aria-describedby="entry-error"' : '')
    );
  if (step === 1)
    return (
      text('name', t('Product name', 'Ürün adı'), m.page.productName, 'maxlength="100" required') +
      text(
        'domain',
        t('Product domain', 'Ürünün alan adı'),
        a.domain,
        'required placeholder="acme.test"'
      ) +
      text(
        'host',
        t('Status page address · optional', 'Durum sayfasının adresi · isteğe bağlı'),
        a.host,
        'placeholder="status.acme.test"'
      ) +
      `<small>${t('Use a domain such as acme.test. Leave the address blank for status.acme.test.', 'Alan adını acme.test biçiminde girin. Adresi boş bırakırsanız status.acme.test kullanılır.')}</small>` +
      select('locale', t('Default page language', 'Sayfanın ana dili'), { tr: 'Türkçe', en: 'English' }, value('locale', a.locale))
    );
  if (step === 2) {
    const limit = PLANS[a.plan].components;
    const numbers = new Map(m.components.map(({ key }, i) => [key, i + 1]));
    const dependencyHint = m.components.some((item) => item.dependsOn.length)
      ? `<p>${t('Keep linked services automated. To remove a dependency, edit the JSON and import it again.', 'Bağlı hizmetleri otomatik izlemeye devam edin. Bir bağımlılığı kaldırmak için JSON dosyasını düzenleyip tekrar yükleyin.')}</p>`
      : '';
    return (
      `<p>${t('Add one service for each feature, such as Search. This rehearsal uses English and Turkish. Use the same name in both fields for a name that needs no translation.',
        'Arama gibi her işlevi ayrı bir hizmet olarak ekleyin. Bu provada İngilizce ve Türkçe kullanılır. Çeviri gerekmiyorsa iki alana da aynı adı yazın.')}</p>` +
      dependencyHint +
      `<p>${m.components.length} / ${limit} · ${t('Manual updates start without monitoring. No network requests.', 'Elle güncellemede otomatik izleme yoktur. Ağ isteği gönderilmez.')}</p>` +
      m.components
        .map(({ labels, source, dependsOn }, i) => {
          const required = dependsOn.length
            ? `<p>${t('Requires service', 'Gerekli hizmet')} · ${dependsOn.map((key) => numbers.get(key)).join(', ')}</p>`
            : '';
          return `<fieldset><legend>${t('Service ', 'Hizmet ')}${i + 1}</legend>${required}${text('en' + i, t('Service name · English', 'Hizmet adı · İngilizce'), labels.en)}${text('tr' + i, t('Service name · Turkish', 'Hizmet adı · Türkçe'), labels.tr)}
        ${select('kind' + i, t('Monitoring method', 'İzleme yöntemi'), { manual: t('Manual updates', 'Elle güncelleme'), probe: 'HTTPS · /health', traffic: t('Aggregate · every minute', 'Toplu ölçüm · her dakika') }, value('kind' + i, source.kind))}
        ${m.components.length > 1 ? submit(t('Remove', 'Kaldır'), 'remove-' + i, true) : ''}</fieldset>`;
        })
        .join('') +
      (m.components.length < limit ? submit(t('Add a service', 'Hizmet ekle'), 'add', true) : '')
    );
  }
  if (step === 3)
    return (
      text('en', t('Page title · English', 'Sayfa başlığı · İngilizce'), m.page.titles.en) +
      text('tr', t('Page title · Turkish', 'Sayfa başlığı · Türkçe'), m.page.titles.tr) +
      text(
        'nominee',
        t('Second administrator · optional test email', 'İkinci yönetici · isteğe bağlı test e-postası'),
        a.nominee,
        'type="email"'
      ) +
      `<small>${t('Nominations grant no access. A publisher and backup are required before opening.', 'Aday göstermek erişim sağlamaz. Yayına geçmeden önce yayıncı ve yedeği gereklidir.')}</small>`
    );
  if (step === 4)
    return `<p>${esc(a.domain)} → ${esc(a.host)} · ${a.locale.toUpperCase()}</p><p>${t('Product control and eligibility will be reviewed. Public address and email remain on hold.', 'Ürün sahipliği ve deneme uygunluğu incelenecek. Genel yayın ve e-posta kapalı kalacak.')}</p>
    <code>_uptimefinch.${esc(a.domain)} TXT ${a.id}</code><p>${t('Test record only. Do not change DNS.', 'Test kaydıdır. DNS değişikliği yapmayın.')}</p>
    ${comparison(a.manifest, a.manifest, ui)}${hidden('digest', a.digest)}`;
  return '';
}
function steps(a: Application, ui: View, step: number, retry?: Retry) {
  const { t, form, link } = ui;
  const m = parseOnboardingManifest(a.manifest);
  const invalid = retry && errorField(retry, step, ui);
  const warning = retry ? retryWarning(a, ui, step, retry, invalid) : '';
  const titles = [
    t('Platform', 'Platform'),
    t('Services', 'Hizmetler'),
    t('Page & team', 'Sayfa ve ekip'),
    t('Review', 'Kontrol'),
  ];
  const nav = `<nav class="steps" aria-label="${t('Setup progress', 'Kurulum adımları')}">${titles
    .map((name, i) => {
      const label = `${i + 1}. ${name}`;
      if (i + 1 === step) return `<span class="tag" aria-current="step">${label}</span>`;
      if (i < a.step) return link('/apply?id=' + a.id + '&step=' + (i + 1), label);
      return `<small>${label}</small>`;
    })
    .join('')}</nav>`;
  const body = stepFields(a, m, ui, step, retry, invalid?.name);
  const primary =
    step === 4 ? t('Submit for review', 'İncelemeye gönder') : t('Save and continue', 'Kaydet ve devam et');
  const enter = step === 2 ? '<button hidden name="action" value="next">Enter</button>' : '';
  const controls =
    fields(a) + hidden('step', step) + enter + body + `<p>${submit(primary, step === 4 ? 'submit' : 'next')}</p>`;
  const transfer = a.domain
    ? `<details><summary>${t('Import or download JSON', 'JSON yükle veya indir')}</summary><p>${link('/template?id=' + a.id, t('Download scoped v1 template', 'Başvurunuza özel v1 şablonunu indirin'))}</p>
    ${form('/import', fields(a) + input('manifest', 'JSON v1 · 64 KiB', '', 'type="file" accept=".json" required') + submit(t('Compare', 'Karşılaştır')), true)}</details>`
    : '';
  const savedPreview = retry ? `<p>${t('Preview of the saved draft', 'Kayıtlı taslağın önizlemesi')}</p>` : '';
  return (
    nav +
    warning +
    `<div class="wizard"><section><h2>${titles[step - 1]}</h2>${form('/apply', controls)}
    ${transfer}</section>
    <div>${savedPreview}${preview(m, ui)}<p>${t('Private until approved. Your 15 days start at readiness.', 'Onaya kadar size özel. 15 gününüz çalışma alanınız hazır olunca başlar.')}</p></div></div>`
  );
}
function reserveKey(wanted: string, used: Set<string>) {
  let key = wanted.slice(0, 64);
  let n = 2;
  while (used.has(key)) {
    const suffix = '-' + n++;
    key = wanted.slice(0, 64 - suffix.length) + suffix;
  }
  used.add(key);
  return key;
}
function editServices(m: ReturnType<typeof parseOnboardingManifest>, domain: string, f: (key: string) => string) {
  const taken = new Set<string>();
  const identities = new Set<string>();
  for (const { source } of m.components) {
    if (source.kind === 'manual') continue;
    taken.add(source.series);
    if (source.kind === 'probe') {
      identities.add(source.producers.a);
      identities.add(source.producers.b);
    } else identities.add(source.producer);
  }
  const producers = {
    a: reserveKey('runner-a', identities),
    b: reserveKey('runner-b', identities),
    exporter: reserveKey('aggregate', identities),
  };
  return m.components.map((item, i) => {
    const kind = f('kind' + i);
    let source = item.source;
    if (kind !== source.kind) {
      const series = source.kind === 'manual' ? reserveKey('s-' + item.key, taken) : source.series;
      source = setupSource(kind, 'https://' + domain + '/health', series, producers);
    }
    return { ...item, source, labels: { en: f('en' + i), tr: f('tr' + i) } };
  });
}
function editPlatform(a: Application, m: OnboardingManifest, f: (key: string) => string) {
  const name = label(f('name'));
  if (!a.domain) {
    m.page.titles = { en: name + ' status', tr: name + ' durumu' };
    m.components = [service('main', name, name, 'manual', '')];
  }
  m.page.productName = name;
  const domain = f('domain').trim().toLowerCase().replace(/\.$/u, '');
  if (domain !== a.domain)
    for (const component of m.components) {
      if (component.source.kind === 'probe') component.source.url = 'https://' + domain + '/health';
    }
  a.domain = domain;
  a.host = f('host').trim() || 'status.' + a.domain;
  a.locale = f('locale');
}
function saveStep(apps: Applications, a: Application, step: number, mode: string, f: (key: string) => string) {
  const m = parseOnboardingManifest(a.manifest);
  let next = step + 1;
  if (step === 1) {
    editPlatform(a, m, f);
  } else if (step === 2) {
    m.components = editServices(m, a.domain, f);
    if (mode === 'add') {
      let i = 1;
      while (m.components.some((c) => c.key === 'service-' + i)) i++;
      m.components.push(service('service-' + i, 'Service ' + i, 'Hizmet ' + i, 'manual', ''));
      next = 2;
    }
    if (/^remove-\d+$/u.test(mode)) {
      const index = Number(mode.slice(7));
      ensure(m.components.length > 1 && index < m.components.length);
      m.components.splice(index, 1);
      next = 2;
    }
  } else {
    m.page.titles = { en: f('en'), tr: f('tr') };
    a.nominee = f('nominee').trim();
  }
  apps.save(a.owner, a.id, a.version, { ...a, manifest: JSON.stringify(m) }, next);
}
function applicationState(state: Application['state'], { t }: View) {
  return {
    draft: t('Draft', 'Taslak'),
    submitted: t('Under review', 'İnceleniyor'),
    changes: t('Changes requested', 'Düzeltme istendi'),
    declined: t('Declined', 'Reddedildi'),
    placing: t('Preparing workspace', 'Çalışma alanı hazırlanıyor'),
    ready: t('Ready', 'Hazır'),
  }[state];
}
export function wizard(
  app: Hono,
  apps: Applications,
  ready: (c: Context) => Session,
  check: (s: Session, f: URLSearchParams) => void,
  pages?: Pages
) {
  function addressCorrection(c: Context, s: Session, a: Application, reupload: boolean) {
    const saved = apps.get(a.id, s.subject, a.version);
    ensure(saved.state === 'draft', 409);
    return c.html(draft(saved, view(c, s.csrf), 1, { values: new URLSearchParams(), status: 409, reupload }), 409);
  }
  app.get('/applications', (c) => {
    const s = ready(c);
    const ui = view(c, s.csrf);
    const { page, t, form, link, time } = ui;
    const list = apps.db.all<Application>('SELECT * FROM applications WHERE owner=? ORDER BY rowid DESC', [s.subject]);
    const intended = apps.accounts.intent(s);
    const activeDraft = list.find((a) => a.state === 'draft');
    const notice =
      activeDraft && intended && intended !== activeDraft.plan
        ? `<p role="status">${t('You selected', 'Seçtiğiniz paket')} ${PLANS[intended].name}. ${t('Your existing draft will continue on its original plan', 'Mevcut taslağınız ilk seçtiğiniz paketle devam edecek')} · ${PLANS[activeDraft.plan].name}.</p>`
        : '';
    const workspaces = pages
      ? apps.db.all<{ id: string; domain: string }>(
          `SELECT DISTINCT a.id,a.domain FROM memberships m
      JOIN applications a ON m.id=a.id LEFT JOIN contracts c ON c.id=m.id WHERE m.subject=? AND a.state='ready'
      AND COALESCE(c.state,'')<>'closed' ORDER BY a.domain`,
          [s.subject]
        )
      : [];
    const privacy = pages
      ? apps.db.all<{ id: string; domain: string }>(
          "SELECT a.id,a.domain FROM applications a JOIN memberships m ON a.id=m.id WHERE m.subject=? AND m.role='privacy'",
          [s.subject]
        )
      : [];
    const invitations = pages
      ? apps.db.all<Invitation & { domain: string }>(
          `SELECT r.*,a.domain FROM team_requests r JOIN applications a ON a.id=r.id
      WHERE email=? AND r.state='pending' AND r.approver IS NOT NULL AND expires>?`,
          [apps.accounts.account(s.subject).email, apps.now]
        )
      : [];
    return c.html(
      page(
        t('Your platforms', 'Platformlarınız'),
        privacy
          .map(
            (a) =>
              `<p>${link('/privacy?id=' + a.id, t('Deletion reviews', 'Silme incelemeleri') + ' · ' + a.domain)}</p>`
          )
          .join('') +
          workspaces
            .map(
              (a) =>
                `<section>${link('/workspace?id=' + a.id, a.domain, true)} ${list.some((r) => r.id === a.id) ? link('/apply?id=' + a.id, t('Application', 'Başvuru')) : ''}</section>`
            )
            .join('') +
          invitations
            .filter(
              (i) =>
                pages!.ops.billing.active(i.id) ||
                (i.role === 'billing' && pages!.ops.billing.state(i.id).state === 'expired')
            )
            .map(
              (i) =>
                `<section><h2>${esc(i.domain)}</h2>${roleNames(ui)[i.role]} · ${time(i.expires)}<p>${t('Sign in again after accepting.', 'Kabul ettikten sonra yeniden giriş yapın.')}</p>${form('/workspace', hidden('request', i.request) + (s.issued + 5 * minute <= apps.now ? input('fresh', t('New authenticator code', 'Yeni doğrulama kodu')) : '') + submit(t('Accept invitation', 'Daveti kabul et'), 'join'))}</section>`
            )
            .join('') +
          notice +
          list
            .filter((a) => !pages || a.state !== 'ready')
            .map(
              (a) =>
                `<section class="record"><div><h2>${esc(a.domain || t('New platform', 'Yeni platform'))}</h2><small>${PLANS[a.plan].name} · ${applicationState(a.state, ui)}</small></div>${link('/apply?id=' + a.id, a.state === 'draft' ? t('Continue setup', 'Kuruluma devam et') : t('View application', 'Başvuruyu görüntüle'), true)}</section>`
            )
            .join('') +
          (list.some((a) => !['ready', 'declined'].includes(a.state))
            ? ''
            : form(
                '/new',
                select(
                  'plan',
                  t('Plan for the new platform', 'Yeni platformun paketi'),
                  { launch: 'Launch', team: 'Team', scale: 'Scale' },
                  apps.accounts.intent(s) ?? apps.accounts.account(s.subject).plan
                ) + submit(t('Set up a platform', 'Platform kur'))
              )),
        true
      )
    );
  });
  app.post('/new', async (c) => {
    const f = await readForm(c, 1024),
      s = ready(c);
    check(s, f);
    const p = get(f)('plan');
    ensure(plan(p));
    return c.redirect(view(c).url('/apply?id=' + apps.create(s.subject, p)), 303);
  });
  app.get('/template', (c) => {
    const a = apps.get(c.req.query('id') ?? '', ready(c).subject);
    return c.body(a.manifest, 200, {
      'Content-Type': 'application/json',
      'Content-Disposition': 'attachment; filename="uptimefinch.json"',
    });
  });
  app.get('/apply', (c) => {
    const s = ready(c),
      ui = view(c, s.csrf);
    const { page, link, t, form } = ui;
    const a = apps.get(c.req.query('id') ?? '', s.subject);
    if (a.state === 'draft') {
      const step = Number(c.req.query('step') ?? a.step);
      ensure(Number.isInteger(step) && step >= 1 && step <= a.step);
      return c.html(draft(a, ui, step));
    }
    const header = applicationHeader(a, ui);
    const effective = a.state === 'ready' && pages ? pages.ops.billing.state(a.id) : undefined;
    const titles = {
      submitted: t('Under review', 'İnceleniyor'),
      changes: t('Changes requested', 'Düzeltme istendi'),
      declined: t('Declined', 'Reddedildi'),
      placing: t('Preparing workspace', 'Çalışma alanı hazırlanıyor'),
      ready: effective ? status(ui, effective.state) : t('Your workspace is ready', 'Çalışma alanınız hazır'),
    };
    const message = t(
      'Your application is under review. Track it in Platforms or check the private test inbox. You can edit it while you wait. Your trial starts when your workspace is ready.',
      'Başvurunuzu aldık. Kurulumunuzu inceliyoruz. Sonucu Platformlar ekranından veya özel test kutusundan takip edebilirsiniz. İnceleme sürerken başvurunuzu düzenleyebilirsiniz. Deneme süreniz çalışma alanınız hazır olduğunda başlar.'
    );
    let term = '';
    if (a.state === 'ready') {
      const label = effective ? status(ui, effective.state) : t('Trial ends', 'Deneme bitişi');
      const deadline = effective?.grace ?? effective?.until ?? apps.term(a.id).deadline;
      term = label + ' · ' + ui.time(deadline, apps.accounts.account(a.owner).zone);
    }
    return c.html(
      page(
        titles[a.state],
        header +
          (a.state === 'ready' && pages && pages.ops.billing.state(a.id).state !== 'closed'
            ? link('/workspace?id=' + a.id, t('Open workspace', 'Çalışma alanını aç'), true)
            : '') +
          `<section><strong>${esc(a.host)}</strong><p>${a.state === 'submitted' ? message : esc(a.reason)}</p>
      ${['submitted', 'changes'].includes(a.state) && !apps.reserved(a.id) ? form('/apply', fields(a) + submit(t('Edit and replace this revision', 'Bu sürümü düzenle ve yenile'), 'edit')) : ''}
      ${term}</section>` +
          (a.manifest ? preview(parseOnboardingManifest(a.manifest), ui) : '')
      )
    );
  });
  app.post('/import', async (c) => {
    const s = ready(c);
    const { form, file } = await upload(c, (fields) => check(s, fields));
    check(s, form);
    const ui = view(c, s.csrf), f = get(form);
    const a = apps.get(f('id'), s.subject, Number(f('version')));
    ensure(a.state === 'draft', 409);
    try {
      const source = await file.text();
      const data = apps.validate(a, { ...a, manifest: source });
      return c.html(
        ui.page(
          ui.t('Review changes', 'Değişiklikleri inceleyin'),
          comparison(a.manifest, data.manifest, ui) +
            ui.form(
              '/apply',
              fields(a) +
                hidden('manifest', data.manifest) +
                submit(ui.t('Save as draft', 'Taslak olarak kaydet'), 'import')
            )
        )
      );
    } catch (error) {
      if (error instanceof AddressConflict) return addressCorrection(c, s, a, true);
      if (!(error instanceof AppError) || error.status !== 422) throw error;
      const path =
        error instanceof Error &&
        /^(?:scope|page|owners|components|version|manifest)[a-z0-9.[\]]*:/iu.test(error.message)
          ? error.message.split(':')[0]
          : 'manifest';
      return c.html(
        ui.page(
          ui.t('Check your file', 'Dosyanızı kontrol edin'),
          `<p role="alert">${esc(path ?? 'manifest')} · ${ui.t('Check the template, identifiers and plan limits. Saved draft unchanged.', 'Şablonu, kimlikleri ve paket sınırlarını kontrol edin. Taslak değişmedi.')}</p>${ui.link('/apply?id=' + a.id, ui.t('Return', 'Geri dön'))}`
        ),
        422
      );
    }
  });
  function saveDraftStep(c: Context, s: Session, a: Application, mode: string, values: URLSearchParams) {
    const f = get(values);
    const step = Number(f('step'));
    ensure(step > 0 && step <= a.step && step < 4 && Number.isInteger(step));
    ensure(a.state === 'draft', 409);
    ensure(mode === 'next' || (step === 2 && (mode === 'add' || /^remove-\d+$/u.test(mode))));
    try {
      saveStep(apps, { ...a }, step, mode, f);
    } catch (error) {
      if (!(error instanceof AppError) || (error.status !== 422 && !(error instanceof AddressConflict))) throw error;
      const saved = apps.get(a.id, s.subject, a.version);
      ensure(saved.state === 'draft', 409);
      const status = error instanceof AddressConflict ? 409 : 422;
      const fallback = step === 1 && error.status === 422 ? 'name' : undefined;
      const field = typeof error.detail?.field === 'string' ? error.detail.field : fallback;
      return c.html(draft(saved, view(c, s.csrf), step, { values, status, field }), status);
    }
  }
  app.post('/apply', async (c) => {
    ready(c);
    const values = await readForm(c, 224 * 1024),
      f = get(values),
      s = ready(c);
    check(s, values);
    const a = apps.get(f('id'), s.subject, Number(f('version')));
    const mode = f('action');
    if (mode === 'edit') apps.edit(s.subject, a.id, a.version);
    else if (mode === 'submit' || mode === 'import') {
      try {
        if (mode === 'submit') apps.submit(s.subject, a.id, a.version, f('digest'));
        else apps.save(s.subject, a.id, a.version, { ...a, manifest: f('manifest') }, 4);
      } catch (error) {
        if (!(error instanceof AddressConflict) || (mode === 'submit' && a.step !== 4)) throw error;
        return addressCorrection(c, s, a, mode === 'import');
      }
    } else {
      const retry = saveDraftStep(c, s, a, mode, values);
      if (retry) return retry;
    }
    return c.redirect(view(c).url('/apply?id=' + a.id), 303);
  });
}
