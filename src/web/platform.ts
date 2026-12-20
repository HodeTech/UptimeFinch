import { Hono, type Context } from 'hono';
import { isContractId } from '../domain/contracts.ts';
import { parseOnboardingManifest, provisionOnboardingPage, type OnboardingManifest } from '../integrations/onboarding.ts';
import { sha256Hex } from '../lib/crypto.ts';
import { AppError } from '../lib/errors.ts';
import { PLATFORM_SCOPE, type createPlatformRuntime } from '../platform-runtime.ts';
import { utcNow } from '../services/registry.ts';
import type { StaffSession } from '../services/staff.ts';
import { escapeHtml, timeTag } from './html.ts';
import { readForm } from './http.ts';
import { field, hidden, mountStaffSession } from './staff-session.ts';

const MAX_SETUP_FORM = 224 * 1024;

interface SetupRequest {
  id: string;
  org_id: string;
  product_id: string;
  env_id: string;
  requested_by: string;
  created_at: string;
  completed_at: string | null;
  placement_slot: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  requester_grant_id: string | null;
}

export function createPlatformApp({ access, audit, registry }: ReturnType<typeof createPlatformRuntime>): Hono {
  const db = access.stores.registry;
  const app = new Hono();
  const { user, staffHtml } = mountStaffSession(app, access, 'UptimeFinch back office', 'uptimefinch-platform');

  function operator(c: Context): StaffSession {
    const session = user(c);
    access.requireGrant(session, PLATFORM_SCOPE, ['org_admin']);
    return session;
  }

  function record(row: SetupRequest, session: StaffSession, action: string) {
    audit.record({ scope: { orgId: row.org_id, productId: row.product_id, envId: row.env_id }, action,
      actor: { type: 'staff', id: session.userId }, targetType: 'setup-request', targetId: row.id, outcome: 'allowed' }, 'registry');
  }

  function setupForm(session: StaffSession, input = { reference: '', manifest: '' }, issue = '') {
    return `<section class="card"><h2>Prepare a private workspace</h2>
      <p>Use the agreed synthetic request reference and the customer’s local integration manifest.</p>
      ${issue ? `<p class="alert" role="alert">${escapeHtml(issue)}</p>` : ''}
      <form method="post" action="/staff/setup">${hidden('csrf', session.csrf)}
      <div class="field"><label for="request-reference">Request reference</label><input id="request-reference" name="reference"
        value="${escapeHtml(input.reference)}" maxlength="64" required></div>
      <div class="field"><label for="manifest">Integration manifest</label><textarea id="manifest" name="manifest" rows="8"
        spellcheck="false" required>${escapeHtml(input.manifest)}</textarea></div>
      <button>Save for review</button></form></section>`;
  }

  app.get('/', (c) => c.redirect('/staff', 303));
  app.get('/staff', (c) => {
    let session: StaffSession;
    try { session = user(c); } catch (error) {
      if (error instanceof AppError && error.status === 401) return c.redirect('/staff/login', 303);
      throw error;
    }
    if (session.recoveryRequired) return c.redirect('/staff/rotate', 303);
    access.requireGrant(session, PLATFORM_SCOPE, ['org_admin']);
    const requests = db.all<SetupRequest>(`SELECT id,org_id,product_id,env_id,requested_by,created_at,completed_at,placement_slot,reviewed_by,reviewed_at
      FROM platform_setup_requests ORDER BY completed_at IS NOT NULL,created_at DESC,id LIMIT 30`);
    return c.html(staffHtml('Workspace setup', `<section class="card"><h2>Setup queue</h2>
      <form class="filters" action="/staff/setup" method="get"><div class="field"><label for="lookup">Find a request by reference</label>
      <input id="lookup" name="reference" maxlength="64" required></div><button class="secondary">Find request</button></form>
      ${requests.length ? `<ul class="rows">${requests.map((row) => `<li><a href="/staff/setup/${escapeHtml(row.id)}">${escapeHtml(row.id)}</a>
        <span class="muted"> · ${escapeHtml(row.org_id)} / ${escapeHtml(row.env_id)} · ${row.completed_at ? 'Placement completed'
          : row.reviewed_at ? 'Approved · placement pending' : 'Awaiting review'}</span></li>`).join('')}</ul>`
        : '<p>No setup requests yet.</p>'}</section>${setupForm(session)}`, session));
  });

  app.get('/staff/setup', (c) => {
    const session = operator(c);
    const reference = c.req.query('reference')?.trim();
    if (!isContractId(reference) || !db.get('SELECT id FROM platform_setup_requests WHERE id=?', [reference])) {
      return c.html(staffHtml('Request unavailable', '<p>Check the request reference or <a href="/staff">return to the setup queue</a>.</p>', session), 404);
    }
    return c.redirect(`/staff/setup/${reference}`, 303);
  });

  app.post('/staff/setup', async (c) => {
    const session = operator(c);
    const form = await readForm(c, MAX_SETUP_FORM);
    access.checkMutation(session, c.req.header('origin'), field(form, 'csrf'));
    const input = { reference: field(form, 'reference').trim(), manifest: field(form, 'manifest') };
    try {
      if (!isContractId(input.reference)) throw new AppError(422, 'invalid', 'Use a lowercase reference with letters, numbers and hyphens.');
      let manifest: OnboardingManifest;
      try { manifest = parseOnboardingManifest(input.manifest); }
      catch (error) { throw new AppError(422, 'invalid', error instanceof Error ? error.message : 'Check the manifest format.'); }
      if (manifest.scope.stage !== 'local') throw new AppError(422, 'invalid', 'Use a synthetic local manifest.');
      const origin = new URL(access.stores.config.staffOrigin);
      if (manifest.scope.orgId === PLATFORM_SCOPE.orgId || manifest.page.hostname === origin.hostname) {
        throw new AppError(422, 'scope', 'This organization or hostname is reserved for the back office.');
      }
      const { orgId, productId, envId } = manifest.scope;
      const digest = sha256Hex(JSON.stringify(manifest));
      db.transaction(() => {
        const grant = access.requireGrant(session, PLATFORM_SCOPE, ['org_admin']);
        const prior = db.get<{ digest: string; requester_grant_id: string | null }>(
          'SELECT digest,requester_grant_id FROM platform_setup_requests WHERE id=?', [input.reference]);
        if (prior?.digest === digest && prior.requester_grant_id) return;
        if (prior) throw new AppError(409, 'conflict', 'This reference belongs to another manifest. Open the original request or use a new reference.');
        const createdAt = utcNow(access.stores.config.clock);
        db.run(`INSERT INTO platform_setup_requests (id,org_id,product_id,env_id,manifest_json,digest,requested_by,created_at,requester_grant_id)
          VALUES (?,?,?,?,?,?,?,?,?)`, [input.reference, orgId, productId, envId, input.manifest, digest, session.userId, createdAt, grant.id]);
        record({ id: input.reference, org_id: orgId, product_id: productId, env_id: envId, requested_by: session.userId,
          created_at: createdAt, completed_at: null, placement_slot: null, reviewed_by: null, reviewed_at: null, requester_grant_id: grant.id }, session, 'setup.request');
      });
      return c.redirect(`/staff/setup/${input.reference}`, 303);
    } catch (error) {
      if (!(error instanceof AppError) || ![409, 422].includes(error.status)) throw error;
      return c.html(staffHtml('Review setup details', setupForm(session, input, error.message), session), error.status === 409 ? 409 : 422);
    }
  });

  function request(id: string) {
    const row = db.get<SetupRequest & { manifest_json: string; digest: string }>('SELECT * FROM platform_setup_requests WHERE id=?', [id]);
    if (!row) throw new AppError(404, 'missing', 'setup request unavailable');
    return row;
  }

  function review(c: Context, session: StaffSession, row: ReturnType<typeof request>, issue = '', status: 200 | 403 | 409 | 503 = 200) {
    const manifest = parseOnboardingManifest(row.manifest_json);
    const canReview = !row.completed_at && session.userId !== row.requested_by;
    const state = registry.placementState(row.org_id, row.env_id);
    const available = state === 'ready';
    const retired = row.completed_at && state === 'retired';
    return c.html(staffHtml(manifest.page.productName, `<section class="card"><p><a href="/staff">Back to setup queue</a></p>
      <h2>${retired ? 'Workspace retired' : row.completed_at ? (available ? 'Private workspace ready' : 'Workspace unavailable') : 'Review private workspace'}</h2>
      ${issue ? `<p class="alert" role="alert">${escapeHtml(issue)}</p>` : ''}
      <dl><dt>Reference</dt><dd>${escapeHtml(row.id)}</dd><dt>Organization</dt><dd>${escapeHtml(row.org_id)}</dd>
      <dt>Product environment</dt><dd>${escapeHtml(row.product_id)} / ${escapeHtml(row.env_id)}</dd>
      <dt>Proposed status hostname</dt><dd>${escapeHtml(manifest.page.hostname)}</dd>
      <dt>Requested</dt><dd>${timeTag(row.created_at)}</dd>${row.completed_at ? `<dt>Placement</dt><dd>${escapeHtml(row.placement_slot ?? '')}</dd>` : ''}</dl>
      <h3>Service preview</h3><ul>${manifest.components.map(({ labels }) => `<li>${escapeHtml(labels.en)} <span lang="tr">· ${escapeHtml(labels.tr)}</span></li>`).join('')}</ul>
      ${retired ? '<p>Placement is retained as historical evidence. Start a new request for an approved replacement environment.</p>'
        : row.completed_at ? available ? '<p>Issue the customer’s local enrollment if needed. Review domain proof and publication in the customer workspace.</p>'
          : '<p>Review the scoped restore record before retrying setup or issuing access.</p>' : canReview
        ? `<form method="post">${hidden('csrf', session.csrf)}${hidden('digest', row.digest)}
          <label><input type="checkbox" name="verified" value="yes" required> I verified the synthetic organization and intended workspace.</label>
          <div class="field"><label for="code">Current authenticator code</label><input id="code" name="code" inputmode="numeric" pattern="[0-9]{6}"
          autocomplete="one-time-code" required></div><button>Approve and prepare workspace</button></form>`
        : '<p>Ask another workforce administrator to review this request.</p>'}</section>`, session), status);
  }

  app.get('/staff/setup/:id', (c) => review(c, operator(c), request(c.req.param('id'))));
  app.post('/staff/setup/:id', async (c) => {
    const session = operator(c);
    const form = await readForm(c, 4096);
    access.checkMutation(session, c.req.header('origin'), field(form, 'csrf'));
    const row = request(c.req.param('id'));
    if (session.userId === row.requested_by || field(form, 'verified') !== 'yes' || field(form, 'digest') !== row.digest) {
      return review(c, session, row, 'An independent reviewer must confirm the current request.', 403);
    }
    if (row.completed_at) return c.redirect(`/staff/setup/${row.id}`, 303);
    const requireCurrentRequester = () => {
      if (!row.requester_grant_id || !access.matchesGrant(row.requested_by, row.requester_grant_id, PLATFORM_SCOPE, 'org_admin')) {
        throw new AppError(409, 'conflict', 'Requester authority changed. Submit a new request from an active administrator.');
      }
    };
    try {
      requireCurrentRequester();
      access.reverify(session, field(form, 'code'));
      db.transaction(() => {
        access.requireFresh(session);
        access.requireGrant(session, PLATFORM_SCOPE, ['org_admin']);
        requireCurrentRequester();
        if (db.run('UPDATE platform_setup_requests SET reviewed_by=?,reviewed_at=? WHERE id=? AND reviewed_at IS NULL',
          [session.userId, utcNow(access.stores.config.clock), row.id]).changes) record(row, session, 'setup.approve');
      });
      db.transaction(() => {
        access.requireFresh(session);
        access.requireGrant(session, PLATFORM_SCOPE, ['org_admin']);
        requireCurrentRequester();
        if (request(row.id).completed_at) return;
        const placement = provisionOnboardingPage(registry, row.id, parseOnboardingManifest(row.manifest_json));
        if (db.run(`UPDATE platform_setup_requests SET completed_at=?,placement_slot=? WHERE id=? AND completed_at IS NULL`,
          [utcNow(access.stores.config.clock), placement.slotId, row.id]).changes) record(row, session, 'setup.place');
      });
      return c.redirect(`/staff/setup/${row.id}`, 303);
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      if (error.status === 403) return review(c, session, row, 'Use a new authenticator code before retrying.', 403);
      if (error.status === 409) return review(c, session, row, error.message, 409);
      if (error.status === 503) return review(c, session, row, error.message, 503);
      throw error;
    }
  });
  return app;
}
