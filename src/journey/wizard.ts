import { roleNames, status, localState } from './workspace.ts';
import { minute } from './identity.ts';
import type { Pages } from './pages.ts';
import type { Invitation } from './operations.ts';
import type { Context, Hono } from 'hono';
import { parseOnboardingManifest } from '../integrations/onboarding.ts';
import { PLANS } from '../services/commercial.ts';
import { AppError } from '../lib/errors.ts';
import { escapeHtml as esc } from '../web/html.ts';
import { readForm, readText } from '../web/http.ts';
import { hidden } from '../web/staff-session.ts';
import { ensure, plan, label, type Session } from './identity.ts';
import { type Application, type Applications, service } from './applications.ts';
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
async function upload(c: Context) {
  const content = c.req.header('content-type') ?? '';
  ensure(/^multipart\/form-data;\s*boundary=/iu.test(content));
  const text = await readText(c, 70 * 1024);
  const parts = await new Response(text, { headers: { 'content-type': content } }).formData();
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
  return { form, source: new TextDecoder('utf8', { fatal: true }).decode(await file.arrayBuffer()) };
}
type Retry = { values: URLSearchParams; status: 409 | 422 };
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
function steps(a: Application, ui: View, step: number, retry?: Retry) {
  const { t, form, link } = ui;
  const m = parseOnboardingManifest(a.manifest);
  const value = (key: string, saved: string) => retry?.values.get(key) ?? saved;
  const returnStep = retry?.status === 409 ? 1 : step;
  const warning = retry
    ? `<div role="alert" class="notice" tabindex="-1" autofocus><strong>${t('Draft unchanged', 'Taslak değişmedi')}</strong><p>${guidance(ui, a, step, retry.status)}</p>${link('/apply?id=' + a.id + '&step=' + returnStep, retry.status === 409 ? t('Discard edits and change address', 'Değişiklikleri at ve adresi değiştir') : t('Discard edits and reload the saved step', 'Değişiklikleri at ve kayıtlı adımı aç'))}</div>`
    : '';
  const titles = [
    t('Platform', 'Platform'),
    t('Services', 'Hizmetler'),
    t('Page & team', 'Sayfa ve ekip'),
    t('Review', 'Kontrol'),
  ];
  const nav = `<nav class="steps" aria-label="${t('Setup progress', 'Kurulum adımları')}">${titles
    .map((name, i) =>
      i + 1 === step
        ? `<span class="tag" aria-current="step">${i + 1}. ${name}</span>`
        : i < a.step
          ? link('/apply?id=' + a.id + '&step=' + (i + 1), i + 1 + '. ' + name)
          : `<small>${i + 1}. ${name}</small>`
    )
    .join('')}</nav>`;
  let body = '';
  if (step === 1)
    body =
      input('name', t('Product name', 'Ürün adı'), value('name', m.page.productName), 'maxlength="100" required') +
      input(
        'domain',
        t('Product domain · example.test', 'Ürün alan adı · ornek.test'),
        value('domain', a.domain),
        'required placeholder="acme.test"'
      ) +
      input(
        'host',
        t('Proposed address · defaults to status', 'Önerilen adres · boş bırakırsanız status kullanılır'),
        value('host', a.host),
        'placeholder="status.acme.test"'
      ) +
      select('locale', t('Page language', 'Sayfa dili'), { tr: 'Türkçe', en: 'English' }, value('locale', a.locale));
  if (step === 2) {
    const limit = PLANS[a.plan].components;
    body =
      `<p>${m.components.length} / ${limit} · ${t('Manual updates start without monitoring. No network requests.', 'Elle güncellemede otomatik izleme yoktur. Ağ isteği gönderilmez.')}</p>` +
      m.components
        .map(
          (
            { labels, source },
            i
          ) => `<fieldset><legend>${i + 1}</legend>${input('en' + i, 'English', value('en' + i, labels.en))}${input('tr' + i, 'Türkçe', value('tr' + i, labels.tr))}
        ${select('kind' + i, t('Source', 'Kaynak'), { manual: t('Manual updates', 'Elle güncelleme'), probe: 'HTTPS · /health', traffic: t('Aggregate · every minute', 'Toplu ölçüm · her dakika') }, value('kind' + i, source.kind))}
        ${m.components.length > 1 ? submit(t('Remove', 'Kaldır'), 'remove-' + i, true) : ''}</fieldset>`
        )
        .join('') +
      (m.components.length < limit ? submit(t('Add a service', 'Hizmet ekle'), 'add', true) : '');
  }
  if (step === 3)
    body =
      input('en', 'English', value('en', m.page.titles.en)) +
      input('tr', 'Türkçe', value('tr', m.page.titles.tr)) +
      input(
        'nominee',
        t('Second administrator · optional test email', 'İkinci yönetici · isteğe bağlı test e-postası'),
        value('nominee', a.nominee),
        'type="email"'
      ) +
      `<small>${t('Nominations grant no access. A publisher and backup are required before opening.', 'Aday göstermek erişim sağlamaz. Yayına geçmeden önce yayıncı ve yedeği gereklidir.')}</small>`;
  if (step === 4)
    body = `<p>${esc(a.domain)} → ${esc(a.host)} · ${a.locale.toUpperCase()}</p><p>${t('Product control and eligibility will be reviewed. Public address and email remain on hold.', 'Ürün sahipliği ve deneme uygunluğu incelenecek. Genel yayın ve e-posta kapalı kalacak.')}</p>
    <code>_uptimefinch.${esc(a.domain)} TXT ${a.id}</code><p>${t('Test record only. Do not change DNS.', 'Test kaydıdır. DNS değişikliği yapmayın.')}</p>
    ${comparison(a.manifest, a.manifest, ui)}${hidden('digest', a.digest)}`;
  const primary =
    step === 4 ? t('Submit for review', 'İncelemeye gönder') : t('Save and continue', 'Kaydet ve devam et');
  return (
    nav +
    warning +
    `<div class="wizard"><section><h2>${titles[step - 1]}</h2>${form('/apply', fields(a) + hidden('step', step) + (step === 2 ? '<button hidden name="action" value="next">Enter</button>' : '') + body + `<p>${submit(primary, step === 4 ? 'submit' : 'next')}</p>`)}
    ${
      a.domain
        ? `<details><summary>${t('Import or download JSON', 'JSON yükle veya indir')}</summary><p>${link('/template?id=' + a.id, t('Download scoped v1 template', 'Başvurunuza özel v1 şablonunu indirin'))}</p>
    ${form('/import', fields(a) + input('manifest', 'JSON v1 · 64 KiB', '', 'type="file" accept=".json" required') + submit(t('Compare', 'Karşılaştır')), true)}</details>`
        : ''
    }</section>
    <div>${retry ? `<p>${t('Preview of the saved draft', 'Kayıtlı taslağın önizlemesi')}</p>` : ''}${preview(m, ui)}<p>${t('Private until approved. Your 15 days start at readiness.', 'Onaya kadar size özel. 15 gününüz çalışma alanınız hazır olunca başlar.')}</p></div></div>`
  );
}
function saveStep(apps: Applications, a: Application, step: number, mode: string, f: (key: string) => string) {
  const m = parseOnboardingManifest(a.manifest);
  let next = step + 1;
  if (step === 1) {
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
  } else if (step === 2) {
    m.components = m.components.map((item, i) => {
      const kind = f('kind' + i);
      if (item.source.kind === kind) return { ...item, labels: { en: f('en' + i), tr: f('tr' + i) } };
      return {
        ...service(item.key, f('en' + i), f('tr' + i), kind, 'https://' + a.domain + '/health'),
        dependsOn: item.dependsOn,
      };
    });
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
  app.get('/applications', (c) => {
    const s = ready(c);
    const ui = view(c, s.csrf);
    const { page, t, form, link, time } = ui;
    const list = apps.db.all<Application>('SELECT * FROM applications WHERE owner=? ORDER BY rowid DESC', [s.subject]);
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
    pages?.ops.reconcileWitnesses();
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
    const header = `<div class="context">${link('/applications', t('Platforms', 'Platformlar'))} · ${PLANS[a.plan].name} · #${a.version} <details><summary>${t('Application reference', 'Başvuru numarası')}</summary><small>${esc(a.id)}</small></details></div>`;
    if (a.state === 'draft') {
      const step = Number(c.req.query('step') ?? a.step);
      ensure(Number.isInteger(step) && step >= 1 && step <= a.step);
      return c.html(
        page(
          t('Set up your status page', 'Durum sayfanızı kurun'),
          header + (a.reason ? `<p class="notice">${esc(a.reason)}</p>` : '') + steps(a, ui, step)
        )
      );
    }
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
    return c.html(
      page(
        titles[a.state],
        header +
          (a.state === 'ready' && pages && pages.ops.billing.state(a.id).state !== 'closed'
            ? link('/workspace?id=' + a.id, t('Open workspace', 'Çalışma alanını aç'), true)
            : '') +
          `<section><strong>${esc(a.host)}</strong><p>${a.state === 'submitted' ? message : esc(a.reason)}</p>
      ${['submitted', 'changes'].includes(a.state) ? form('/apply', fields(a) + submit(t('Edit and replace this revision', 'Bu sürümü düzenle ve yenile'), 'edit')) : ''}
      ${a.state === 'ready' ? (effective ? status(ui, effective.state) : t('Trial ends', 'Deneme bitişi')) + ' · ' + ui.time(effective?.grace ?? effective?.until ?? apps.term(a.id).deadline, apps.accounts.account(a.owner).zone) : ''}</section>` +
          preview(parseOnboardingManifest(a.manifest), ui)
      )
    );
  });
  app.post('/import', async (c) => {
    const { form, source } = await upload(c);
    const s = ready(c),
      ui = view(c, s.csrf),
      f = get(form);
    check(s, form);
    const a = apps.get(f('id'), s.subject, Number(f('version')));
    ensure(a.state === 'draft', 409);
    try {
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
  app.post('/apply', async (c) => {
    const values = await readForm(c, 224 * 1024),
      f = get(values),
      s = ready(c);
    check(s, values);
    const a = apps.get(f('id'), s.subject, Number(f('version')));
    const mode = f('action');
    if (mode === 'edit') apps.edit(s.subject, a.id, a.version);
    else if (mode === 'submit') apps.submit(s.subject, a.id, a.version, f('digest'));
    else if (mode === 'import') apps.save(s.subject, a.id, a.version, { ...a, manifest: f('manifest') }, 4);
    else {
      const step = Number(f('step'));
      ensure(step > 0 && step <= a.step && step < 4 && Number.isInteger(step));
      ensure(a.state === 'draft', 409);
      ensure(mode === 'next' || (step === 2 && (mode === 'add' || /^remove-\d+$/u.test(mode))));
      try {
        saveStep(apps, { ...a }, step, mode, f);
      } catch (error) {
        if (!(error instanceof AppError) || (error.status !== 422 && error.status !== 409)) throw error;
        const saved = apps.get(a.id, s.subject, a.version);
        ensure(saved.state === 'draft', 409);
        const ui = view(c, s.csrf);
        return c.html(
          ui.page(
            ui.t('Check your entries', 'Girdilerinizi kontrol edin'),
            steps(saved, ui, step, { values, status: error.status }),
            false,
            false
          ),
          error.status
        );
      }
    }
    return c.redirect(view(c).url('/apply?id=' + a.id), 303);
  });
}
