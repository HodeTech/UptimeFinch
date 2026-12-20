import type { Context, Hono } from 'hono';
import { formatUtc, parseUtc } from '../domain/time.ts';
import { parseOnboardingManifest, type OnboardingManifest } from '../integrations/onboarding.ts';
import { sha256Hex } from '../lib/crypto.ts';
import { AppError } from '../lib/errors.ts';
import { covers, pageFor, utcNow, type PageScope } from '../services/registry.ts';
import { AuditService } from '../services/audit.ts';
import type { StaffAccess } from '../services/staff.ts';
import { escapeHtml, timeTag } from './html.ts';
import { readForm } from './http.ts';
import { field, hidden, type mountStaffSession } from './staff-session.ts';

interface Draft { revision: number; digest: string; manifest_json: string; updated_at: string }

export function mountCustomerSetup(app: Hono, access: StaffAccess, { user, staffHtml }: ReturnType<typeof mountStaffSession>): void {
  const { stores } = access;
  const db = stores.registry;
  const audit = new AuditService(stores, stores.config.clock);

  function target(c: Context) {
    const session = user(c);
    const page = pageFor(stores, c.req.param('env') ?? '', c.req.param('page') ?? '');
    if (!page) throw new AppError(403, 'scope', 'workspace unavailable');
    access.requireGrant(session, page.scope, ['org_admin', 'product_operator']);
    return { ...page, session };
  }

  function saved(scope: PageScope) {
    return db.get<Draft>('SELECT revision,digest,manifest_json,updated_at FROM customer_manifest_drafts WHERE env_id=? AND page_id=?',
      [scope.envId, scope.pageId]);
  }

  function render(c: Context, page: ReturnType<typeof target>, draft: Draft | undefined, input = draft?.manifest_json ?? '',
    options: { issue?: string; status?: 200 | 409 | 422; locale?: string; revision?: string } = {}) {
    const { scope, session } = page;
    const { issue, status = 200, revision = String(draft?.revision ?? 0) } = options;
    const lang = (options.locale ?? c.req.query('lang')) === 'tr' ? 'tr' : 'en';
    const conflict = draft && revision !== String(draft.revision);
    const copy = (en: string, tr: string) => lang === 'tr' ? tr : en;
    const manifest = draft ? parseOnboardingManifest(draft.manifest_json) : undefined;
    const bindings = db.all<{ hostname: string; state: string; proof_verified_at: string | null; cert_expires_at: string | null }>(
      "SELECT hostname,state,proof_verified_at,cert_expires_at FROM host_bindings WHERE env_id=? AND page_id=? AND state<>'retired' ORDER BY hostname LIMIT 20",
      [scope.envId, scope.pageId]);
    const environment = stores.environment(scope.envId);
    const current = environment.all<{ public_key: string; label_en: string; label_tr: string }>(
      'SELECT public_key,label_en,label_tr FROM page_items WHERE env_id=? AND page_id=? AND active=1 ORDER BY sort_order', [scope.envId, scope.pageId]);
    const evidence = db.get<{ received: number }>(`SELECT received FROM local_fixture_receipts WHERE env_id=? AND page_id=?
      ORDER BY received DESC LIMIT 1`, [scope.envId, scope.pageId]);
    const hasMeasured = environment.get(`SELECT 1 FROM page_items i JOIN components c ON c.id=i.component_id AND c.env_id=i.env_id
      WHERE i.env_id=? AND i.page_id=? AND i.active=1 AND c.active=1 AND c.kind='measured' LIMIT 1`, [scope.envId, scope.pageId]);
    const existing = new Map(current.map((item) => [item.public_key, item]));
    const desired = new Set(manifest?.components.map(({ key }) => key));
    const path = `/staff/pages/${escapeHtml(scope.envId)}/${escapeHtml(scope.pageId)}`;
    const canManageDomain = access.grants(session.userId).some((grant) => grant.role === 'org_admin' && covers(grant, scope));
    const now = stores.config.clock();
    return c.html(staffHtml(copy('Integration setup', 'Entegrasyon kurulumu'), `<section class="card"><div class="row">
      <a href="${path}">${copy('Back to workspace', 'Çalışma alanına dön')}</a>
      <button class="secondary" type="submit" form="manifest-form" name="locale" value="${lang === 'en' ? 'tr' : 'en'}"
        formnovalidate lang="${lang === 'en' ? 'tr' : 'en'}">${lang === 'en' ? 'Türkçe' : 'English'}</button></div>
      <p>${escapeHtml(scope.orgId)} / ${escapeHtml(scope.productId)} / ${escapeHtml(scope.envId)}</p>
      <h2>${copy('Integration manifest', 'Entegrasyon manifesti')}</h2>
      <p>${copy('Save a private draft to compare it with the current page. Changes require a separate review.',
      'Mevcut sayfayla karşılaştırmak için özel taslağı kaydedin. Değişiklikler ayrı inceleme gerektirir.')}</p>
      ${issue ? `<p id="manifest-issue" class="alert" tabindex="-1" autofocus>${escapeHtml(issue)}</p>` : ''}
      ${draft ? `<p role="status">${copy('Saved draft', 'Kaydedilen taslak')} ${draft.revision} · ${timeTag(draft.updated_at, lang)}</p>` : ''}
      ${conflict ? `<details open><summary>${copy('Current saved version', 'Güncel kaydedilmiş sürüm')}</summary><pre>${escapeHtml(draft.manifest_json)}</pre></details>` : ''}
      <form id="manifest-form" method="post" action="${path}/setup?lang=${lang}">${hidden('csrf', session.csrf)}${hidden('revision', revision)}
      <div class="field"><label for="manifest">${copy('Manifest JSON', 'Manifest JSON')}</label>
      <textarea id="manifest" name="manifest" rows="10" spellcheck="false"${issue ? ' aria-invalid="true" aria-describedby="manifest-issue"' : ''} required>${escapeHtml(input)}</textarea></div>
      ${conflict ? `${hidden('replaceRevision', draft.revision)}<p><label><input type="checkbox" name="confirmed" value="yes" required>
        ${copy('I reviewed the saved version', 'Kaydedilen sürümü inceledim')}</label></p>
        <button name="replace" value="yes">${copy('Replace saved version', 'Kaydedilen sürümü değiştir')}</button>
        <a class="button secondary" href="${path}/setup?lang=${lang}">${copy('Load saved version', 'Kaydedilen sürümü yükle')}</a>`
        : `<button>${copy('Save and compare', 'Kaydet ve karşılaştır')}</button>`}</form></section>
      ${manifest ? `<section class="card"><h2>${copy('Proposed service changes', 'Önerilen hizmet değişiklikleri')}</h2>
      <p>${copy('Proposed hostname', 'Önerilen alan adı')} <code>${escapeHtml(manifest.page.hostname)}</code></p>
      <ul class="rows">${manifest.components.map(({ key, labels, source }) => {
        const item = existing.get(key);
        const change = !item ? copy('New service', 'Yeni hizmet') : item.label_en === labels.en && item.label_tr === labels.tr
          ? copy('Same name', 'Aynı ad') : copy('Name change', 'Ad değişikliği');
        const method = source.kind === 'manual' ? copy('Manual', 'Manuel') : source.kind === 'probe' ? copy('HTTP check', 'HTTP kontrolü') : copy('Aggregate signal', 'Toplu sinyal');
        return `<li>${escapeHtml(labels[lang])} <span class="muted">· ${change} · ${method}</span></li>`;
      }).join('')}${current.filter((item) => !desired.has(item.public_key)).map((item) =>
        `<li>${escapeHtml(lang === 'tr' ? item.label_tr : item.label_en)} <span class="muted">· ${copy('Omitted in draft', 'Taslakta yer almıyor')}</span></li>`).join('')}</ul></section>` : ''}
      <section class="card"><h2>${copy('Integration signal', 'Entegrasyon sinyali')}</h2>
      ${evidence ? `<p>${copy('Latest synthetic receipt', 'Son sentetik kayıt')} ${timeTag(formatUtc(Math.floor(evidence.received / 1000) * 1000), lang)}</p>`
        : `<p>${hasMeasured ? copy('Waiting for the first synthetic receipt from this workspace.', 'Bu çalışma alanının ilk sentetik kaydı bekleniyor.')
          : copy('Manual services do not require an integration signal.', 'Manuel hizmetler entegrasyon sinyali gerektirmez.')}</p>`}</section>
      <section class="card"><h2>${copy('Domain and certificate', 'Alan adı ve sertifika')}</h2>
      ${bindings.length ? `<ul class="rows">${bindings.map((binding) => `<li><strong>${escapeHtml(binding.hostname)}</strong>
        <span class="muted"> · ${binding.state === 'active' && !(binding.cert_expires_at && parseUtc(binding.cert_expires_at) <= now) &&
        !(binding.proof_verified_at && parseUtc(binding.proof_verified_at) + stores.config.hostReproveMs <= now)
          ? copy('Binding active', 'Bağ etkin') : copy('Setup or review needed', 'Kurulum veya inceleme gerekli')}
        · ${binding.proof_verified_at ? copy('Last proof', 'Son doğrulama') + ' ' + timeTag(binding.proof_verified_at, lang) : copy('Proof pending', 'Doğrulama bekleniyor')}
        · ${binding.cert_expires_at ? copy('Certificate evidence valid until', 'Sertifika kanıtı geçerlilik sonu') + ' ' + timeTag(binding.cert_expires_at, lang)
          : copy('Certificate evidence pending', 'Sertifika kanıtı bekleniyor')}</span></li>`).join('')}</ul>` : `<p>${copy('No hostname is reserved.', 'Ayrılmış alan adı yok.')}</p>`}
      ${canManageDomain ? `<p><a href="${path}#domain-controls">${copy('Open domain controls', 'Alan adı işlemlerini aç')}</a></p>`
        : `<p>${copy('Ask an organization administrator to complete domain verification.', 'Alan adını doğrulamak için kuruluş yöneticinize başvurun.')}</p>`}</section>`, session, lang), status);
  }

  const route = '/staff/pages/:env/:page/setup';
  app.get(route, (c) => {
    const page = target(c);
    return render(c, page, saved(page.scope));
  });
  app.post(route, async (c) => {
    const page = target(c);
    const form = await readForm(c, 224 * 1024);
    const { scope, session } = page;
    access.checkMutation(session, c.req.header('origin'), field(form, 'csrf'));
    const input = field(form, 'manifest');
    const revision = field(form, 'revision');
    const locale = field(form, 'locale');
    if (locale === 'en' || locale === 'tr') return render(c, page, saved(scope), input, { locale, revision });
    const tr = c.req.query('lang') === 'tr';
    let manifest: OnboardingManifest;
    try { manifest = parseOnboardingManifest(input); }
    catch (error) {
      const issue = tr ? 'Manifest biçimini ve zorunlu alanları kontrol edin.' : error instanceof Error ? error.message : 'Check the manifest format and required fields.';
      return render(c, page, saved(scope), input, { issue, status: 422, revision });
    }
    if (manifest.scope.stage !== 'local' || manifest.scope.orgId !== scope.orgId ||
        manifest.scope.productId !== scope.productId || manifest.scope.envId !== scope.envId || manifest.page.key !== page.page.key) {
      return render(c, page, saved(scope), input, { issue: tr ? 'Manifest bu çalışma alanını ve sayfa anahtarını belirtmeli.'
        : 'Use the scope and page key of this workspace.', status: 422, revision });
    }
    const digest = sha256Hex(JSON.stringify(manifest));
    const updated = db.transaction(() => {
      target(c);
      const latest = saved(scope);
      if (latest?.digest === digest) return true;
      const expected = field(form, 'replace') === 'yes' && field(form, 'confirmed') === 'yes' ? field(form, 'replaceRevision') : revision;
      if (expected !== String(latest?.revision ?? 0)) return false;
      db.run(`INSERT INTO customer_manifest_drafts VALUES (?,?,?,?,?,?) ON CONFLICT(env_id,page_id) DO UPDATE
        SET revision=excluded.revision,digest=excluded.digest,manifest_json=excluded.manifest_json,updated_at=excluded.updated_at`,
      [scope.envId, scope.pageId, (latest?.revision ?? 0) + 1, digest, input, utcNow(stores.config.clock)]);
      audit.record({ scope, actor: { type: 'staff', id: session.userId }, action: 'setup.draft',
        targetType: 'manifest', targetId: scope.pageId, outcome: 'allowed' }, 'registry');
      return true;
    });
    if (!updated) return render(c, page, saved(scope), input, { revision, status: 409,
      issue: tr ? 'Başka bir operatör daha yeni bir taslak kaydetti. Değişiklikleri karşılaştırın.'
        : 'Another operator saved a newer draft. Review the saved version before replacing it.' });
    return c.redirect(`${c.req.path}?lang=${tr ? 'tr' : 'en'}`, 303);
  });
}
