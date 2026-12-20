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

export function mountCommercialView(app: Hono, access: StaffAccess, { user, staffHtml }: ReturnType<typeof mountStaffSession>, controls: Controls) {
  const audit = new AuditService(access.stores, access.stores.config.clock);
  const accounts = new CommercialAccounts(access.stores, audit);
  const { config, registry } = access.stores;
  const bindings = new PublishedBindings(config.publicBindingsDir, config.clock);
  const snapshots = new SnapshotFiles(config.snapshotDir, config.clock);
  app.get('/staff/organizations/:org/plan', (c) => {
    const session = user(c);
    const orgId = c.req.param('org');
    if (!isContractId(orgId)) throw new AppError(403, 'scope', 'organization unavailable');
    access.requireGrant(session, { orgId }, ['org_admin']);
    const summary = accounts.summary(orgId);
    if (!summary) return c.html(staffHtml('Plan and usage', `<p>${escapeHtml(orgId)} · No commercial agreement is recorded.</p>
      <p><a href="/staff">Return to your workspaces</a></p>`, session));
    const { agreement, usage, plan, recurringCents, growth } = summary;
    const target = c.req.query('compare');
    const compare = target === 'launch' || target === 'team' || target === 'scale' ? PLANS[target] : undefined;
    const lines = [
      { label: 'Allocated pages', metric: 'pages' }, { label: 'Allocated hostnames', metric: 'hostnames' },
      { label: 'Local email reservations this month (UTC)', metric: 'email' },
      { label: 'Active staff', metric: 'staff' }, { label: 'Verified subscriptions', metric: 'subscribers' },
      { label: 'Registered HTTP check series', metric: 'checks' }, { label: 'Registered aggregate scopes', metric: 'series' },
    ] as const;
    const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(recurringCents / 100);
    const previousPeriod = agreement.kind === 'paid-fixture' && agreement.period < utcNow(config.clock).slice(0, 7);
    const status = previousPeriod && agreement.state !== 'closed' ? 'Renewal confirmation needed' :
      { pending: 'Awaiting fixture confirmation', active: 'Active', grace: 'Payment recovery', ending: 'Ends this period', closed: 'Closed' }[agreement.state];
    return c.html(staffHtml('Plan and usage', `<section class="card"><a href="/staff">Return to your workspaces</a>
      <h2>${plan.name} · ${escapeHtml(orgId)}</h2><dl class="staff-status">
      <div><dt>Agreement</dt><dd>${agreement.kind === 'sponsor' ? 'HodeTech sponsorship' : 'Synthetic paid lifecycle'}</dd></div>
      <div><dt>State</dt><dd>${status}</dd></div><div><dt>${agreement.kind === 'sponsor' ? 'Recurring charge' : 'Fixture monthly price'}</dt><dd>${usd}</dd></div>
      <div><dt>Catalog revision</dt><dd>${escapeHtml(agreement.catalog)}</dd></div>
      ${agreement.review_at ? `<div><dt>Review by</dt><dd>${timeTag(agreement.review_at)}</dd></div>` : `<div><dt>Billing period</dt><dd>${escapeHtml(agreement.period)} UTC</dd></div>`}</dl>
      ${growth ? '' : '<p class="alert">New capacity and subscriptions are on hold. Existing status and withdrawal remain available.</p>'}</section>
      <section class="card"><h2>Capacity</h2><ul class="rows">${lines.map(({ label, metric }) => {
        const value = usage[metric];
        const limit = plan[metric];
        return `<li><strong>${label}</strong> · ${value === undefined ? 'Count unavailable' : `${value} of ${limit}${value >= limit ? ' · Limit reached' : ''}`}</li>`;
      }).join('')}</ul><form method="get" class="filters"><div class="field"><label for="compare-plan">Preview a plan change</label>
      <select name="compare" id="compare-plan"><option value="launch">Launch</option><option value="team"${target === 'team' ? ' selected' : ''}>Team</option>
      <option value="scale"${target === 'scale' ? ' selected' : ''}>Scale</option></select></div><button class="secondary">Compare limits</button></form>
      ${compare ? `<div role="status"><h3>${compare.name} capacity preview</h3><ul>${lines.map(({ label, metric }) => {
        const value = usage[metric];
        const limit = compare[metric];
        return `<li>${label} · ${limit}${value === undefined ? ' · Count unavailable' : value > limit ? ` · ${value - limit} above this limit` : ''}</li>`;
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
    const { scope, page, session } = transferTarget(c);
    const origin = `/staff/pages/${escapeHtml(scope.envId)}/${escapeHtml(page.id)}`;
    return c.html(staffHtml('Public data transfer', `<section class="card"><p><a href="${origin}">Return to workspace</a></p>
      <p>${escapeHtml(scope.orgId)} / ${escapeHtml(scope.productId)} / ${escapeHtml(scope.envId)}</p>
      <h2>Export visible content</h2><p>Download the current public component labels and up to 100 retained public updates in the chosen language.</p>
      <p>Two administrators must verify their authenticators and review the same language, purpose and public content. An approval expires after 15 minutes and allows one download.</p>
      <form method="post" action="${origin}/transfer/export">${hidden('csrf', session.csrf)}
      <label for="export-lang">Language</label><select name="lang" id="export-lang"><option value="en">English</option><option value="tr">Türkçe</option></select>
      <label for="export-purpose">Purpose</label><select name="purpose" id="export-purpose" required><option value="">Choose purpose</option>
      <option value="migration">Service migration</option><option value="review">Editorial review</option></select>
      <label for="export-id">Approval ID</label><input name="approval" id="export-id">
      <button name="action" value="request">Request export</button><button name="action" value="approve">Second approval</button>
      <button name="action" value="download">Download approved JSON</button></form></section>
      <section class="card"><h2>Preview an import</h2><p>Paste a UptimeFinch public transfer file to compare it with this workspace.</p>
      <form method="post">${hidden('csrf', session.csrf)}<div class="field"><label for="transfer-json">Public transfer JSON</label>
      <textarea id="transfer-json" name="transfer" rows="8" spellcheck="false" required></textarea></div><button>Preview public content</button></form></section>`, session));
  });

  app.post(`${path}/export`, async (c) => {
    const form = await readForm(c, 4096);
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
      return c.html(staffHtml(action === 'request' ? 'Export requested' : 'Export approved', `<p>${escapeHtml(purpose)} · ${lang}</p>
        <p>Reference <code>${escapeHtml(approval)}</code></p><a href="/staff/pages/${scope.envId}/${scope.pageId}/transfer">Return to data transfer</a>`, session));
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
    const { scope, session } = transferTarget(c);
    const form = await readForm(c, MAX_PUBLIC_TRANSFER_BYTES * 3 + 8192);
    access.checkMutation(session, c.req.header('origin'), field(form, 'csrf'));
    const origin = `/staff/pages/${escapeHtml(scope.envId)}/${escapeHtml(scope.pageId)}`;
    let transfer: ReturnType<typeof parsePublicTransfer>;
    try { transfer = parsePublicTransfer(field(form, 'transfer')); }
    catch (error) {
      if (!(error instanceof AppError)) throw error;
      return c.html(staffHtml('Check the transfer file', `<p tabindex="-1" autofocus class="alert">${escapeHtml(error.message)}</p>
        <p><a href="${origin}/transfer">Return to public data transfer</a></p>`, session), 422);
    }
    transferTarget(c);
    const components = access.stores.environment(scope.envId).all<{ public_key: string }>(
      'SELECT public_key FROM page_items WHERE env_id=? AND page_id=? AND active=1', [scope.envId, scope.pageId]);
    const existing = new Set(components.map(({ public_key }) => public_key));
    return c.html(staffHtml('Public import preview', `<section class="card"><p>${escapeHtml(transfer.hostname)} · ${escapeHtml(transfer.page)}
      → ${escapeHtml(scope.orgId)} / ${escapeHtml(scope.envId)}</p>
      <ul class="rows">${transfer.components.map(({ key, label }) => `<li><strong lang="${transfer.language}">${escapeHtml(label)}</strong>
      · ${escapeHtml(key)} · ${existing.has(key) ? 'Matches an existing service key' : 'New service key'}</li>`).join('')}</ul>
      <p>${transfer.updates.length} of ${transfer.availableRevisions} retained public update revisions are included.</p>
      ${transfer.updates.length ? `<details><summary>Review public updates</summary><ol class="rows">${transfer.updates.map((item) => `<li>
        <strong>${escapeHtml(item.key)} · Revision ${item.revision} · ${escapeHtml(stageLabel(item.stage, 'en'))}</strong>
        <p>${timeTag(item.published)}${item.superseded ? ' · Superseded' : ''}${item.correctionOf !== null ? ` · Correction of ${item.correctionOf}` : ''}</p>
        <p>${escapeHtml(item.keys.join(', '))}</p>
        <p class="notice-copy" lang="${item.lang}">${escapeHtml(item.text)}</p>
        ${typeof item.begins === 'string' && typeof item.ends === 'string' ? `<p>${timeTag(item.begins)} – ${timeTag(item.ends)}</p>` : ''}</li>`).join('')}</ol></details>` : ''}
      <p><a href="${origin}/transfer">Return to public data transfer</a></p></section>`, session));
  });
}
