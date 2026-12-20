import { randomUUID } from 'node:crypto';
import type { Context, Hono } from 'hono';
import { isContractId } from '../domain/contracts.ts';
import { AppError } from '../lib/errors.ts';
import { AuditService } from '../services/audit.ts';
import { pageFor, requestProjection } from '../services/registry.ts';
import type { StaffAccess } from '../services/staff.ts';
import { escapeHtml } from './html.ts';
import { readForm } from './http.ts';
import { field, hidden, type mountStaffSession, workspacePath } from './staff-session.ts';

const MAX_GROUPS = 8;
const MAX_NAME = 80;
type Review = { id: string; requested_by: string; role: 'org_admin' | 'product_operator'; grant_id: string; changes_json: string };
type Group = { key: string; label_en: string; label_tr: string; sort_order: number };
type Service = { public_key: string; label_en: string; label_tr: string; group_key: string | null };
type Changes = { action: string; group: string; name: string; en: string; tr: string; keys: string[]; version: string };

function plainName(value: string) {
  return value.length > 0 && value.length <= MAX_NAME && !/[<>\p{Cc}\p{Cf}]/u.test(value);
}

function staleAppearance(lang: 'en' | 'tr'): string {
  return lang === 'tr' ? 'Sayfa ayarları değişti. Değişikliklerinizi uygulamadan önce güncel ayarları inceleyin.'
    : 'Page settings changed. Review the current settings before applying your changes.';
}

export function mountPresentation(app: Hono, access: StaffAccess, { user, staffHtml }: ReturnType<typeof mountStaffSession>) {
  const { stores } = access;
  const audit = new AuditService(stores, stores.config.clock);
  function target(c: Context) {
    const session = user(c);
    const found = pageFor(stores, c.req.param('env') ?? '', c.req.param('page') ?? '');
    if (!found) throw new AppError(403, 'scope', 'workspace unavailable');
    const grant = access.requireGrant(session, found.scope, ['product_operator', 'org_admin']);
    return { ...found, session, grant };
  }

  function read(current: ReturnType<typeof target>) {
    const { envId, pageId } = current.scope;
    const db = stores.environment(envId);
    return {
      groups: db.all<Group>(`SELECT key,label_en,label_tr,sort_order FROM page_groups
        WHERE env_id=? AND page_id=? AND active=1 ORDER BY sort_order,key`, [envId, pageId]),
      services: db.all<Service>(`SELECT i.public_key,i.label_en,i.label_tr,i.group_key FROM page_items i
        JOIN components c ON c.id=i.component_id AND c.env_id=i.env_id
        WHERE i.env_id=? AND i.page_id=? AND i.active=1 AND c.active=1 AND (i.visible_until IS NULL OR i.visible_until>?)
        ORDER BY i.sort_order,i.public_key`, [envId, pageId, stores.config.clock()]),
    };
  }

  function render(c: Context, current: ReturnType<typeof target>, changes?: Changes, issue?: string, status: 200 | 412 | 422 = 200, locale?: 'en' | 'tr') {
    const { scope, page, session } = current;
    const { groups, services } = read(current);
    const lang = locale ?? (c.req.query('lang') === 'tr' ? 'tr' : 'en');
    const copy = (en: string, tr: string) => lang === 'tr' ? tr : en;
    const base = escapeHtml(workspacePath(scope));
    const post = `${base}/presentation?lang=${lang}`;
    const version = page.editorial_version;
    const csrf = hidden('csrf', session.csrf);
    const reviews = stores.registry.all<Review>(`SELECT id,requested_by,role,grant_id,changes_json FROM appearance_reviews
      WHERE env_id=? AND page_id=? AND version=? AND expires_at>? ORDER BY expires_at`, [scope.envId, scope.pageId, version, stores.config.clock()]);
    const mayApprove = access.grants(session.userId).some((grant) => grant.role==='org_admin' && access.matchesGrant(session.userId, grant.id, scope, grant.role));
    const reviewPanel = reviews.map((row) => {
      const draft = JSON.parse(row.changes_json) as Changes;
      const group = groups.find(({ key }) => key === draft.group);
      const existing = group ? group.label_en + ' / ' + group.label_tr : copy('New group', 'Yeni grup');
      const label = draft.action === 'brand' ? page.brand_name + ' → ' + draft.name : draft.action === 'remove'
        ? copy('Remove ', 'Kaldır ') + existing : existing + ' → ' + draft.en + ' / ' + draft.tr + ' · ' + draft.keys.join(', ');
      return `<li><p>${escapeHtml(label)}</p><small>${escapeHtml(row.requested_by)}</small>
        ${mayApprove && row.requested_by !== session.userId ? `<form method="post" action="${post}">${csrf}${hidden('review', row.id)}
          <button>${copy('Approve and publish', 'Onayla ve yayınla')}</button></form>` : ''}</li>`;
    }).join('');
    const removedDraft = changes?.group && changes.action === 'group' && !groups.some(({ key }) => key === changes.group) ? changes : undefined;
    const switchLanguage = `<button class="secondary" name="locale" value="${lang === 'tr' ? 'en' : 'tr'}" formnovalidate
      lang="${lang === 'tr' ? 'en' : 'tr'}">${lang === 'tr' ? 'English' : 'Türkçe'}</button>`;
    const groupForm = (group?: Group) => {
      const key = group?.key ?? '';
      const inputPrefix = key ? escapeHtml(key) : 'new';
      const pending = changes && (changes.action === 'group' || changes.action === 'remove') && changes.group === key ? changes : undefined;
      const picked = new Set(pending?.keys ?? (group ? services.filter((service) => service.group_key === key).map((service) => service.public_key) : []));
      return `<form method="post" action="${post}">${csrf}${hidden('version', pending?.version ?? version)}${hidden('group', key)}${hidden('edit', 'group')}
        <div class="grid"><div class="field"><label for="${inputPrefix}-en">${copy('English group name', 'İngilizce grup adı')}</label>
          <input id="${inputPrefix}-en" name="en" maxlength="${MAX_NAME}" value="${escapeHtml(pending?.en ?? group?.label_en ?? '')}" required></div>
        <div class="field"><label for="${inputPrefix}-tr">${copy('Turkish group name', 'Türkçe grup adı')}</label>
          <input id="${inputPrefix}-tr" name="tr" maxlength="${MAX_NAME}" value="${escapeHtml(pending?.tr ?? group?.label_tr ?? '')}" required></div></div>
        <fieldset><legend>${copy('Services in this group', 'Bu gruptaki hizmetler')}</legend><div class="choice-grid">${services.map((service) =>
          `<label><input type="checkbox" name="keys" value="${escapeHtml(service.public_key)}"${picked.has(service.public_key) ? ' checked' : ''}>
          ${escapeHtml(lang === 'tr' ? service.label_tr : service.label_en)}</label>`).join('')}</div></fieldset>
        <div class="actions"><button name="action" value="group">${copy('Request group review', 'Grubu onaya gönder')}</button>
        ${group ? `<button class="secondary" name="action" value="remove" formnovalidate>${copy('Request removal', 'Kaldırma talebi gönder')}</button>` : ''}
        ${switchLanguage}</div></form>`;
    };
    return c.html(staffHtml(copy('Page appearance', 'Sayfa görünümü'), `<section class="card"><p><a href="${base}">${copy('Return to workspace', 'Çalışma alanına dön')}</a></p>
      <p>${escapeHtml(scope.orgId)} / ${escapeHtml(scope.productId)} / ${escapeHtml(scope.envId)}</p>
      <p>${copy('Each submission replaces your previous request. A different administrator must approve it here within 15 minutes. Verify your authenticator before submitting or approving.',
        'Yeni talep önceki talebinizin yerini alır. Başka bir yönetici burada 15 dakika içinde onaylamalıdır. Göndermeden veya onaylamadan önce kimliğinizi doğrulayın.')}</p>
      ${reviewPanel ? `<h2>${copy('Awaiting review', 'Onay bekliyor')}</h2><ul class="rows">${reviewPanel}</ul>` : ''}
      ${issue ? `<p tabindex="-1" autofocus class="alert">${escapeHtml(issue)}</p>` : ''}
      ${removedDraft ? `<section><h2>${copy('Your unsaved group', 'Kaydedilmemiş grubunuz')}</h2>
        <p>${copy('The original group was removed. Keep these names if you decide to create a new group.',
          'Önceki grup kaldırıldı. Yeni grup oluşturmak isterseniz bu adları kullanabilirsiniz.')}</p>
        <p lang="en">${escapeHtml(removedDraft.en)}</p><p lang="tr">${escapeHtml(removedDraft.tr)}</p>
        <ul>${removedDraft.keys.map((key) => `<li>${escapeHtml(services.find((service) => service.public_key === key)?.[lang === 'tr' ? 'label_tr' : 'label_en'] ?? key)}</li>`).join('')}</ul></section>` : ''}
      ${status === 412 ? `<p><a href="${post}">${copy('Load the current saved settings', 'Güncel kayıtlı ayarları yükle')}</a></p>` : ''}
      ${c.req.query('saved') === 'yes' && !issue ? `<p role="status">${copy('Appearance saved. The public reader updates after projection.', 'Görünüm kaydedildi. Yayın güncellendiğinde durum sayfasına yansır.')}</p>` : ''}
      <h2>${copy('Brand', 'Marka')}</h2>
      <form method="post" action="${post}">${csrf}${hidden('version', changes?.action === 'brand' ? changes.version : version)}${hidden('edit', 'brand')}
      <div class="field"><label for="brand-name">${copy('Name in the public header', 'Herkese açık sayfa başlığındaki ad')}</label>
      <input id="brand-name" name="name" value="${escapeHtml(changes?.action === 'brand' ? changes.name : page.brand_name)}" maxlength="${MAX_NAME}" required></div>
      <div class="actions"><button name="action" value="brand">${copy('Request brand review', 'Markayı onaya gönder')}</button>${switchLanguage}</div></form></section>
      <section class="card"><h2>${copy('Service groups', 'Hizmet grupları')}</h2>
      <p>${copy('A service appears in one group. Selecting it in another group moves it. Removing a group leaves its services on the page.',
        'Bir hizmet yalnızca bir grupta görünür. Başka gruba seçerseniz taşınır. Bir grubu kaldırdığınızda hizmetleri sayfada kalır.')}</p>
      ${groups.map((group) => `<details${changes?.group === group.key ? ' open' : ''}><summary>${escapeHtml(lang === 'tr' ? group.label_tr : group.label_en)}</summary>${groupForm(group)}</details>`).join('')}
      ${groups.length < MAX_GROUPS ? `<details${changes?.action === 'group' && !changes.group ? ' open' : ''}><summary>${copy('Add a service group', 'Hizmet grubu ekle')}</summary>${groupForm()}</details>` : ''}</section>`, session, lang), status);
  }

  function requestAppearance(current: ReturnType<typeof target>, changes: Changes) {
    const { scope, grant, session } = current;
    const id = `appearance-${randomUUID()}`;
    stores.registry.run(`INSERT INTO appearance_reviews
      (id,env_id,page_id,requested_by,grant_id,role,version,changes_json,expires_at) VALUES (?,?,?,?,?,?,?,?,?)
      ON CONFLICT(env_id,page_id,requested_by) DO UPDATE SET id=excluded.id,grant_id=excluded.grant_id,role=excluded.role,
        version=excluded.version,changes_json=excluded.changes_json,expires_at=excluded.expires_at`,
    [id, scope.envId, scope.pageId, session.userId, grant.id, grant.role, changes.version, JSON.stringify(changes),
      stores.config.clock() + stores.config.approvalTtlMs]);
    audit.record({ scope, actor: { type: 'staff', id: session.userId }, action: 'page.appearance-requested',
      targetType: 'page', targetId: scope.pageId, outcome: 'allowed', detail: { change: changes.action, approval: id } }, 'registry');
  }

  function applyOrRequest(current: ReturnType<typeof target>, changes: Changes, pending: boolean, lang: 'en' | 'tr') {
    const { scope } = current;
    const db = stores.environment(scope.envId);
    const copy = (en: string, tr: string) => lang === 'tr' ? tr : en;
    if (changes.action === 'brand') {
      if (!plainName(changes.name)) throw new AppError(422, 'invalid', copy('Use a brand name of 1 to 80 plain-text characters.',
        '1 ile 80 karakter arasında bir marka adı girin.'));
      if (!pending) return requestAppearance(current, changes);
      db.run('UPDATE pages SET brand_name=? WHERE id=? AND env_id=?', [changes.name, scope.pageId, scope.envId]);
    } else {
      const { groups, services } = read(current);
      const group = groups.find(({ key }) => changes.group === key);
      if (changes.group && !group) throw new AppError(422, 'scope', copy('Choose an available group from this page.', 'Bu sayfadaki bir grubu seçin.'));
      if (changes.action === 'group') {
        if (!plainName(changes.en) || !plainName(changes.tr) || changes.keys.length < 1 || new Set(changes.keys).size !== changes.keys.length ||
            changes.keys.some((key) => !isContractId(key) || !services.some((service) => service.public_key === key)) ||
            (!group && groups.length >= MAX_GROUPS)) throw new AppError(422, 'invalid', copy('Enter both group names and select services on this page.',
              'İki dilde de grup adını girin ve bu sayfadaki hizmetleri seçin.'));
        if (!pending) return requestAppearance(current, changes);
        const key = group?.key ?? `group-${randomUUID()}`;
        if (group) db.run('UPDATE page_groups SET label_en=?,label_tr=? WHERE env_id=? AND page_id=? AND key=?', [changes.en, changes.tr, scope.envId, scope.pageId, key]);
        else db.run(`INSERT INTO page_groups (id,env_id,page_id,key,label_en,label_tr,sort_order) VALUES (?,?,?,?,?,?,?)`,
          [key, scope.envId, scope.pageId, key, changes.en, changes.tr, (groups.at(-1)?.sort_order ?? 0) + 1]);
        db.run('UPDATE page_items SET group_key=NULL WHERE env_id=? AND page_id=? AND group_key=?', [scope.envId, scope.pageId, key]);
        for (const service of changes.keys) db.run('UPDATE page_items SET group_key=? WHERE env_id=? AND page_id=? AND public_key=?',
          [key, scope.envId, scope.pageId, service]);
      } else if (changes.action === 'remove' && group) {
        if (!pending) return requestAppearance(current, changes);
        db.run('UPDATE page_items SET group_key=NULL WHERE env_id=? AND page_id=? AND group_key=?', [scope.envId, scope.pageId, group.key]);
        db.run('UPDATE page_groups SET active=0 WHERE env_id=? AND page_id=? AND key=?', [scope.envId, scope.pageId, group.key]);
      } else throw new AppError(422, 'invalid', copy('Choose a page appearance action.', 'Bir görünüm işlemi seçin.'));
    }
  }

  const route = '/staff/pages/:env/:page/presentation';
  app.get(route, (c) => render(c, target(c)));
  app.post(route, async (c) => {
    const current = target(c);
    const { scope, session } = current;
    const form = await readForm(c, 16 * 1024);
    access.checkMutation(session, c.req.header('origin'), field(form, 'csrf'));
    const locale = field(form, 'locale');
    const switching = locale === 'en' || locale === 'tr';
    const lang = c.req.query('lang') === 'tr' ? 'tr' : 'en';
    let changes = { action: field(form, switching ? 'edit' : 'action'), group: field(form, 'group'), name: field(form, 'name').trim(),
      en: field(form, 'en').trim(), tr: field(form, 'tr').trim(), keys: form.getAll('keys'), version: field(form, 'version') };
    if (switching) {
      const stale = changes.version !== String(current.page.editorial_version);
      return render(c, current, changes, stale ? staleAppearance(locale) : undefined, stale ? 412 : 200, locale);
    }
    const review = field(form, 'review');
    try {
      access.requireFresh(session);
      stores.registry.transaction(() => {
        const active = target(c);
        access.requireFresh(session);
        const db = stores.environment(scope.envId);
        const pending = review ? stores.registry.get<Review>(`SELECT * FROM appearance_reviews
          WHERE id=? AND env_id=? AND page_id=? AND expires_at>?`, [review, scope.envId, scope.pageId, stores.config.clock()]) : undefined;
        if (review) {
          access.requireGrant(session, scope, ['org_admin']);
          if (!pending || pending.requested_by === session.userId ||
              !access.matchesGrant(pending.requested_by, pending.grant_id, scope, pending.role)) {
            throw new AppError(403, 'scope', 'an independent administrator and an active request are required');
          }
          changes = JSON.parse(pending.changes_json) as Changes;
        }
        db.transaction(() => {
          const version = db.get<{ editorial_version: number }>(
            'SELECT editorial_version FROM pages WHERE env_id=? AND id=? AND active=1', [scope.envId, scope.pageId]);
          if (!version || String(version.editorial_version) !== changes.version) throw new AppError(412, 'version', staleAppearance(lang));
          applyOrRequest(active, changes, !!pending, lang);
          if (!pending) return;
          stores.registry.run('DELETE FROM appearance_reviews WHERE env_id=? AND page_id=?', [scope.envId, scope.pageId]);
          db.run('UPDATE pages SET editorial_version=editorial_version+1 WHERE env_id=? AND id=?', [scope.envId, scope.pageId]);
          requestProjection(stores, scope, 'page-appearance');
          audit.record({ scope, actor: { type: 'staff', id: session.userId }, action: 'page.appearance', targetType: 'page', targetId: scope.pageId,
            outcome: 'allowed', detail: { change: changes.action, version: version.editorial_version+1, approval: review } });
        }, false);
      });
    } catch (error) {
      audit.record({ scope, actor: { type: 'staff', id: session.userId }, action: 'page.appearance',
        targetType: 'page', targetId: scope.pageId, outcome: 'denied' }, 'registry');
      if (!(error instanceof AppError) || (error.status !== 412 && error.status !== 422)) throw error;
      return render(c, target(c), changes, error.message, error.status);
    }
    return c.redirect(`${workspacePath(scope)}/presentation?lang=${lang}&saved=${review ? 'yes' : 'pending'}`, 303);
  });
}
