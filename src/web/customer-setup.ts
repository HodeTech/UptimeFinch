import type { Context, Hono } from 'hono';
import { parseOnboardingManifest, type OnboardingManifest } from '../integrations/onboarding.ts';
import { sha256Hex } from '../lib/crypto.ts';
import { AppError } from '../lib/errors.ts';
import { covers, pageFor, utcNow, type PageScope } from '../services/registry.ts';
import type { StaffAccess } from '../services/staff.ts';
import { escapeHtml, timeTag } from './html.ts';
import { readForm } from './http.ts';
import { field, hidden, type mountStaffSession } from './staff-session.ts';

interface Draft { revision: number; digest: string; manifest_json: string; updated_at: string }

export function mountCustomerSetup(app: Hono, access: StaffAccess, { user, staffHtml }: ReturnType<typeof mountStaffSession>): void {
  const { stores } = access;
  const db = stores.registry;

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
    issue = '', status: 200 | 409 | 422 = 200) {
    const { scope, session } = page;
    const lang = c.req.query('lang') === 'tr' ? 'tr' : 'en';
    const copy = (en: string, tr: string) => lang === 'tr' ? tr : en;
    const manifest = draft ? parseOnboardingManifest(draft.manifest_json) : undefined;
    const bindings = db.all<{ hostname: string; state: string; proof_verified_at: string | null; cert_expires_at: string | null }>(
      "SELECT hostname,state,proof_verified_at,cert_expires_at FROM host_bindings WHERE env_id=? AND page_id=? AND state<>'retired' ORDER BY hostname LIMIT 20",
      [scope.envId, scope.pageId]);
    const current = stores.environment(scope.envId).all<{ public_key: string; label_en: string; label_tr: string }>(
      'SELECT public_key,label_en,label_tr FROM page_items WHERE env_id=? AND page_id=? AND active=1 ORDER BY sort_order', [scope.envId, scope.pageId]);
    const existing = new Map(current.map((item) => [item.public_key, item]));
    const desired = new Set(manifest?.components.map(({ key }) => key));
    const path = `/staff/pages/${escapeHtml(scope.envId)}/${escapeHtml(scope.pageId)}`;
    const canManageDomain = access.grants(session.userId).some((grant) => grant.role === 'org_admin' && covers(grant, scope));
    return c.html(staffHtml(copy('Integration setup', 'Entegrasyon kurulumu'), `<section class="card"><div class="row">
      <a href="${path}">${copy('Back to workspace', 'Çalışma alanına dön')}</a>
      <a href="${path}/setup?lang=${lang === 'en' ? 'tr' : 'en'}" lang="${lang === 'en' ? 'tr' : 'en'}">${lang === 'en' ? 'Türkçe' : 'English'}</a></div>
      <p>${escapeHtml(scope.orgId)} / ${escapeHtml(scope.productId)} / ${escapeHtml(scope.envId)}</p>
      <h2>${copy('Integration manifest', 'Entegrasyon manifesti')}</h2>
      <p>${copy('Save a private draft to compare it with the current page. Changes require a separate review.',
      'Mevcut sayfayla karşılaştırmak için özel taslağı kaydedin. Değişiklikler ayrı inceleme gerektirir.')}</p>
      ${issue ? `<p class="alert" role="alert">${escapeHtml(issue)}</p>` : ''}
      ${draft ? `<p role="status">${copy('Saved draft', 'Kaydedilen taslak')} ${draft.revision} · ${timeTag(draft.updated_at, lang)}</p>` : ''}
      <form method="post" action="${path}/setup?lang=${lang}">${hidden('csrf', session.csrf)}${hidden('revision', draft?.revision ?? 0)}
      <div class="field"><label for="manifest">${copy('Manifest JSON', 'Manifest JSON')}</label>
      <textarea id="manifest" name="manifest" rows="10" spellcheck="false" required>${escapeHtml(input)}</textarea></div>
      <button>${copy('Save and compare', 'Kaydet ve karşılaştır')}</button></form></section>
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
      <section class="card"><h2>${copy('Domain and certificate', 'Alan adı ve sertifika')}</h2>
      ${bindings.length ? `<ul class="rows">${bindings.map((binding) => `<li><strong>${escapeHtml(binding.hostname)}</strong>
        <span class="muted"> · ${binding.state === 'active' ? copy('Binding active', 'Bağ etkin') : copy('Setup or review needed', 'Kurulum veya inceleme gerekli')}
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
    const tr = c.req.query('lang') === 'tr';
    let manifest: OnboardingManifest;
    try { manifest = parseOnboardingManifest(input); }
    catch { return render(c, page, saved(scope), input, tr ? 'Manifest biçimini ve zorunlu alanları kontrol edin.' : 'Check the manifest format and required fields.', 422); }
    if (manifest.scope.stage !== 'local' || manifest.scope.orgId !== scope.orgId ||
        manifest.scope.productId !== scope.productId || manifest.scope.envId !== scope.envId || manifest.page.key !== page.page.key) {
      return render(c, page, saved(scope), input, tr ? 'Manifest bu çalışma alanını ve sayfa anahtarını belirtmeli.' : 'Use the scope and page key of this workspace.', 422);
    }
    const digest = sha256Hex(JSON.stringify(manifest));
    const updated = db.transaction(() => {
      target(c);
      const latest = saved(scope);
      if (latest?.digest === digest) return true;
      if (revision !== String(latest?.revision ?? 0)) return false;
      db.run(`INSERT INTO customer_manifest_drafts VALUES (?,?,?,?,?,?) ON CONFLICT(env_id,page_id) DO UPDATE
        SET revision=excluded.revision,digest=excluded.digest,manifest_json=excluded.manifest_json,updated_at=excluded.updated_at`,
      [scope.envId, scope.pageId, (latest?.revision ?? 0) + 1, digest, input, utcNow(stores.config.clock)]);
      return true;
    });
    if (!updated) return render(c, page, saved(scope), input, tr ? 'Başka bir operatör daha yeni bir taslak kaydetti. Değişiklikleri karşılaştırın.'
      : 'Another operator saved a newer draft. Review the saved version before replacing it.', 409);
    return c.redirect(`${c.req.path}?lang=${tr ? 'tr' : 'en'}`, 303);
  });
}
