import type { Context, Hono } from 'hono';
import { isContractId } from '../domain/contracts.ts';
import { sha256Hex } from '../lib/crypto.ts';
import type { Controls } from '../services/controls.ts';
import { AppError } from '../lib/errors.ts';
import { AuditService } from '../services/audit.ts';
import { CommercialAccounts, PLANS } from '../services/commercial.ts';
import { PublishedBindings } from '../services/bindings.ts';
import { encodePublicTransfer, MAX_PUBLIC_TRANSFER_BYTES, parsePublicTransfer } from '../services/public-transfer.ts';
import { pageFor, utcNow } from '../services/registry.ts';
import { SnapshotFiles } from '../services/snapshots.ts';
import type { StaffAccess } from '../services/staff.ts';
import { escapeHtml, stageLabel, timeTag } from './html.ts';
import { readForm } from './http.ts';
import { field, hidden, type mountStaffSession } from './staff-session.ts';

export function mountCommercialView(app: Hono, access: StaffAccess, { user, staffHtml, localized }: ReturnType<typeof mountStaffSession>, controls: Controls) {
  const audit = new AuditService(access.stores, access.stores.config.clock);
  const accounts = new CommercialAccounts(access.stores, audit);
  const { config, registry } = access.stores;
  const bindings = new PublishedBindings(config.publicBindingsDir, config.clock);
  const snapshots = new SnapshotFiles(config.snapshotDir, config.clock);
  app.get('/staff/organizations/:org/plan', (c) => {
    const { copy, page: render, suffix, lang } = localized(c);
    const session = user(c);
    const orgId = c.req.param('org');
    if (!isContractId(orgId)) throw new AppError(403, 'scope', 'organization unavailable');
    access.requireGrant(session, { orgId }, ['org_admin']);
    const summary = accounts.summary(orgId);
    if (!summary) return c.html(render(copy('Plan and usage', 'Paket ve kullanım'), `<p>${escapeHtml(orgId)} · ${copy('No commercial agreement is recorded.', 'Kayıtlı bir ticari sözleşme yok.')}</p>
      <p><a href="/staff${suffix}">${copy('Return to your workspaces', 'Çalışma alanlarına dön')}</a></p>`, session));
    const { agreement, usage, plan, recurringCents, growth } = summary;
    const target = c.req.query('compare');
    const compare = target === 'launch' || target === 'team' || target === 'scale' ? PLANS[target] : undefined;
    const lines = [
      { label: copy('Allocated pages', 'Ayrılan sayfalar'), metric: 'pages' }, { label: copy('Allocated hostnames', 'Ayrılan alan adları'), metric: 'hostnames' },
      { label: copy('Local email reservations this month (UTC)', 'Bu ay ayrılan e-posta kotası (UTC)'), metric: 'email' },
      { label: copy('Active staff', 'Aktif personel'), metric: 'staff' }, { label: copy('Verified subscriptions', 'Doğrulanmış abonelikler'), metric: 'subscribers' },
      { label: copy('Registered HTTP check series', 'Kayıtlı HTTP kontrol serileri'), metric: 'checks' }, { label: copy('Registered aggregate scopes', 'Kayıtlı toplu ölçüm kapsamları'), metric: 'series' },
    ] as const;
    const usd = new Intl.NumberFormat(copy('en-US', 'tr-TR'), { style: 'currency', currency: 'USD' }).format(recurringCents / 100);
    const previousPeriod = agreement.kind === 'paid-fixture' && agreement.period < utcNow(config.clock).slice(0, 7);
    const status = previousPeriod && agreement.state !== 'closed' ? copy('Renewal confirmation needed', 'Yenileme onayı gerekiyor') :
      { pending: copy('Awaiting fixture confirmation', 'Test onayı bekleniyor'), active: copy('Active', 'Aktif'), grace: copy('Payment recovery', 'Ödeme bekleniyor'), ending: copy('Ends this period', 'Bu dönem sona eriyor'), closed: copy('Closed', 'Kapalı') }[agreement.state];
    return c.html(render(copy('Plan and usage', 'Paket ve kullanım'), `<section class="card"><a href="/staff${suffix}">${copy('Return to your workspaces', 'Çalışma alanlarına dön')}</a>
      <h2>${plan.name} · ${escapeHtml(orgId)}</h2><dl class="staff-status">
      <div><dt>${copy('Agreement', 'Sözleşme')}</dt><dd>${agreement.kind === 'sponsor' ? copy('HodeTech sponsorship', 'HodeTech sponsorluğu') : copy('Synthetic paid lifecycle', 'Örnek ücretli abonelik')}</dd></div>
      <div><dt>${copy('State', 'Durum')}</dt><dd>${status}</dd></div><div><dt>${agreement.kind === 'sponsor' ? copy('Recurring charge', 'Düzenli ücret') : copy('Fixture monthly price', 'Örnek aylık ücret')}</dt><dd>${usd}</dd></div>
      <div><dt>${copy('Catalog revision', 'Katalog sürümü')}</dt><dd>${escapeHtml(agreement.catalog)}</dd></div>
      ${agreement.review_at ? `<div><dt>${copy('Review by', 'İnceleme tarihi')}</dt><dd>${timeTag(agreement.review_at)}</dd></div>` : `<div><dt>${copy('Billing period', 'Fatura dönemi')}</dt><dd>${escapeHtml(agreement.period)} UTC</dd></div>`}</dl>
      ${growth ? '' : `<p class="alert">${copy('New capacity and subscriptions are on hold. Existing status and withdrawal remain available.',
        'Yeni kapasite ve abonelikler duraklatıldı. Durum sayfası ve abonelikten çıkma bağlantıları çalışmaya devam ediyor.')}</p>`}</section>
      <section class="card"><h2>${copy('Capacity', 'Kapasite')}</h2><ul class="rows">${lines.map(({ label, metric }) => {
        const value = usage[metric];
        const limit = plan[metric];
        return `<li><strong>${label}</strong> · ${value === undefined ? copy('Count unavailable', 'Sayı alınamadı') : `${value}${copy(' of ', ' / ')}${limit}${value >= limit ? copy(' · Limit reached', ' · Limite ulaşıldı') : ''}`}</li>`;
      }).join('')}</ul><form method="get" class="filters">${hidden('lang', lang)}<div class="field"><label for="compare-plan">${copy('Preview a plan change', 'Paket değişikliğini önizle')}</label>
      <select name="compare" id="compare-plan"><option value="launch">Launch</option><option value="team"${target === 'team' ? ' selected' : ''}>Team</option>
      <option value="scale"${target === 'scale' ? ' selected' : ''}>Scale</option></select></div><button class="secondary">${copy('Compare limits', 'Limitleri karşılaştır')}</button></form>
      ${compare ? `<div role="status"><h3>${compare.name} ${copy('capacity preview', 'kapasite önizlemesi')}</h3><ul>${lines.map(({ label, metric }) => {
        const value = usage[metric];
        const limit = compare[metric];
        return `<li>${label} · ${limit}${value === undefined ? copy(' · Count unavailable', ' · Sayı alınamadı') : value > limit ? ` · ${value - limit} ${copy('above this limit', 'adet limit aşımı')}` : ''}</li>`;
      }).join('')}</ul></div>` : ''}</section>`, session));
  });

  function transferTarget(c: Context) {
    const session = user(c);
    const target = pageFor(access.stores, c.req.param('env') ?? '', c.req.param('page') ?? '');
    if (!target) throw new AppError(403, 'scope', 'workspace unavailable');
    access.requireGrant(session, target.scope, ['org_admin']);
    return { ...target, session };
  }

  const path = '/staff/pages/:env/:page/transfer';
  app.get(path, (c) => {
    const { copy, page: render, suffix, lang } = localized(c);
    const { scope, page, session } = transferTarget(c);
    const origin = `/staff/pages/${escapeHtml(scope.envId)}/${escapeHtml(page.id)}`;
    return c.html(render(copy('Public data transfer', 'Herkese açık veri aktarımı'), `<section class="card"><p><a href="${origin}">${copy('Return to workspace', 'Çalışma alanına dön')}</a></p>
      <p>${escapeHtml(scope.orgId)} / ${escapeHtml(scope.productId)} / ${escapeHtml(scope.envId)}</p>
      <h2>${copy('Export visible content', 'Yayımlanmış içeriği dışa aktar')}</h2><p>${copy('Download the current public component labels and up to 100 retained public updates in the chosen language.', 'Hizmet adlarını ve en fazla 100 herkese açık güncellemeyi seçtiğiniz dilde indirin.')}</p>
      <p>${copy('Two administrators must verify their authenticators and review the same language, purpose and public content. An approval expires after 15 minutes and allows one download.', 'İki yönetici de kimliğini doğrulamalı ve aynı dili, amacı ve içeriği incelemelidir. Onay 15 dakika boyunca tek indirme için geçerlidir.')}</p>
      <form method="post" action="${origin}/transfer/export${suffix}">${hidden('csrf', session.csrf)}
      <label for="export-lang">${copy('Language', 'Dosya dili')}</label><select name="lang" id="export-lang"><option value="en">English</option><option value="tr"${lang === 'tr' ? ' selected' : ''}>Türkçe</option></select>
      <label for="export-purpose">${copy('Purpose', 'Amaç')}</label><select name="purpose" id="export-purpose" required><option value="">${copy('Choose purpose', 'Amaç seçin')}</option>
      <option value="migration">${copy('Service migration', 'Hizmet taşıma')}</option><option value="review">${copy('Editorial review', 'İçerik incelemesi')}</option></select>
      <label for="export-id">${copy('Approval ID', 'Onay kodu')}</label><input name="approval" id="export-id">
      <button name="action" value="request">${copy('Request export', 'Dışa aktarma talep et')}</button><button name="action" value="approve">${copy('Second approval', 'İkinci onayı ver')}</button>
      <button name="action" value="download">${copy('Download approved JSON', 'Onaylı JSON dosyasını indir')}</button></form></section>
      <section class="card"><h2>${copy('Preview an import', 'İçe aktarmayı önizle')}</h2><p>${copy('Paste a UptimeFinch public transfer file to compare it with this workspace.', 'Çalışma alanıyla karşılaştırmak için UptimeFinch aktarım dosyasının içeriğini yapıştırın.')}</p>
      <form method="post">${hidden('csrf', session.csrf)}<div class="field"><label for="transfer-json">${copy('Public transfer JSON', 'Herkese açık aktarım dosyası (JSON)')}</label>
      <textarea id="transfer-json" name="transfer" rows="8" spellcheck="false" required></textarea></div><button>${copy('Preview public content', 'Herkese açık içeriği önizle')}</button></form></section>`, session));
  });

  app.post(`${path}/export`, async (c) => {
    const form = await readForm(c, 4096);
    const { copy, suffix, lang: uiLang } = localized(c);
    const { scope, session } = transferTarget(c);
    access.checkMutation(session, c.req.header('origin'), field(form, 'csrf'));
    access.requireFresh(session);
    const lang = field(form, 'lang');
    const purpose = field(form, 'purpose');
    if ((lang !== 'tr' && lang !== 'en') || (purpose !== 'migration' && purpose !== 'review')) {
      throw new AppError(422, 'invalid', 'select a language and export purpose');
    }
    const hosts = registry.all<{ hostname: string }>(`SELECT hostname FROM host_bindings WHERE env_id=? AND page_id=? AND state='active'
      ORDER BY activated_at,hostname LIMIT 20`, [scope.envId, scope.pageId]);
    const binding = hosts.map(({ hostname }) => bindings.find(hostname))
      .find((row) => row?.envId === scope.envId && row.pageId === scope.pageId);
    if (!binding) throw new AppError(409, 'conflict', 'publish an approved snapshot before exporting');
    const body = encodePublicTransfer(binding.hostname, snapshots.read(binding, lang));
    const change = { action: 'transfer.export', targetType: 'page', targetId: scope.pageId, scope,
      version: sha256Hex(body), payload: [binding.id, binding.generation, lang, purpose] };
    const action = field(form, 'action');
    let approval = field(form, 'approval');
    if (action === 'request' || action === 'approve') {
      if (action === 'request') approval = controls.request(session, change);
      else controls.approve(session, approval, change);
      return c.html(staffHtml(action === 'request' ? copy('Export requested', 'Dışa aktarma talep edildi') : copy('Export approved', 'Dışa aktarma onaylandı'), `<p>${purpose === 'migration' ? copy('Service migration', 'Hizmet taşıma') : copy('Editorial review', 'İçerik incelemesi')} · ${lang}</p>
        <p>${copy('Reference', 'Referans')} <code>${escapeHtml(approval)}</code></p><a href="/staff/pages/${scope.envId}/${scope.pageId}/transfer${suffix}">${copy('Return to data transfer', 'Veri aktarımına dön')}</a>`, session, uiLang));
    }
    if (action !== 'download') throw new AppError(422, 'invalid', 'choose an export action');
    controls.execute(session, approval, change, (reviewer) => {
      audit.record({ scope, actor: { type: 'staff', id: session.userId }, action: 'transfer.download', targetType: 'page',
        targetId: scope.pageId, outcome: 'allowed', detail: { reviewer, approval, lang, purpose } }, 'registry');
    });
    c.header('Content-Disposition', `attachment; filename="uptimefinch-public-${lang}.json"`);
    return c.body(body, 200, { 'Content-Type': 'application/json; charset=UTF-8' });
  });

  app.post(path, async (c) => {
    const { copy, suffix, lang: uiLang } = localized(c);
    const { scope, session } = transferTarget(c);
    const form = await readForm(c, MAX_PUBLIC_TRANSFER_BYTES * 3 + 8192);
    access.checkMutation(session, c.req.header('origin'), field(form, 'csrf'));
    const origin = `/staff/pages/${escapeHtml(scope.envId)}/${escapeHtml(scope.pageId)}`;
    let transfer: ReturnType<typeof parsePublicTransfer>;
    try { transfer = parsePublicTransfer(field(form, 'transfer')); }
    catch (error) {
      if (!(error instanceof AppError)) throw error;
      return c.html(staffHtml(copy('Check the transfer file', 'Aktarım dosyasını kontrol edin'), `<p tabindex="-1" autofocus class="alert">${copy(escapeHtml(error.message), 'Dosya biçimini, hizmet anahtarlarını ve geçmiş kapsamını kontrol edin.')}</p>
        <p><a href="${origin}/transfer${suffix}">${copy('Return to public data transfer', 'Herkese açık veri aktarımına dön')}</a></p>`, session, uiLang), 422);
    }
    transferTarget(c);
    const components = access.stores.environment(scope.envId).all<{ public_key: string }>(
      'SELECT public_key FROM page_items WHERE env_id=? AND page_id=? AND active=1 AND (visible_until IS NULL OR visible_until>?)', [scope.envId, scope.pageId, config.clock()]);
    const existing = new Set(components.map(({ public_key }) => public_key));
    return c.html(staffHtml(copy('Public import preview', 'İçe aktarma önizlemesi'), `<section class="card"><p>${escapeHtml(transfer.hostname)} · ${escapeHtml(transfer.page)}
      → ${escapeHtml(scope.orgId)} / ${escapeHtml(scope.envId)}</p>
      <ul class="rows">${transfer.components.map(({ key, label }) => `<li><strong lang="${transfer.language}">${escapeHtml(label)}</strong>
      · ${escapeHtml(key)} · ${existing.has(key) ? copy('Matches an existing service key', 'Mevcut hizmet anahtarıyla eşleşiyor') : copy('New service key', 'Yeni hizmet anahtarı')}</li>`).join('')}</ul>
      <p>${copy(`${transfer.updates.length} of ${transfer.availableRevisions} retained public update revisions are included.`,
        `Saklanan ${transfer.availableRevisions} herkese açık güncelleme sürümünün ${transfer.updates.length} tanesi dosyada yer alıyor.`)}</p>
      ${transfer.updates.length ? `<details><summary>${copy('Review public updates', 'Yayımlanmış güncellemeleri incele')}</summary><ol class="rows">${transfer.updates.map((item) => `<li>
        <strong>${escapeHtml(item.key)} · ${copy('Revision', 'Sürüm')} ${item.revision} · ${escapeHtml(stageLabel(item.stage, uiLang))}</strong>
        <p>${timeTag(item.published)}${item.superseded ? copy(' · Superseded', ' · Güncelliğini yitirdi') : ''}${item.correctionOf !== null ? ` · ${copy('Correction of', 'Düzeltilen sürüm')} ${item.correctionOf}` : ''}</p>
        <p>${escapeHtml(item.keys.join(', '))}</p>
        <p class="notice-copy" lang="${item.lang}">${escapeHtml(item.text)}</p>
        ${typeof item.begins === 'string' && typeof item.ends === 'string' ? `<p>${timeTag(item.begins)} – ${timeTag(item.ends)}</p>` : ''}</li>`).join('')}</ol></details>` : ''}
      <p><a href="${origin}/transfer${suffix}">${copy('Return to public data transfer', 'Herkese açık veri aktarımına dön')}</a></p></section>`, session, uiLang));
  });
}
