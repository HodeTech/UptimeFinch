import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { atomicFile } from '../lib/atomic-file.ts';
import { ensureDirectory } from '../db/stores.ts';
import { parseOnboardingManifest, preparePrivateEvidence } from '../integrations/onboarding.ts';
import { submitPrivateEvidence } from '../integrations/private-evidence.ts';
import { validateEditorialCommandV1, type ValidatedEditorialCommandV1 } from '../domain/contracts.ts';
import { formatUtc, parseUtc } from '../domain/time.ts';
import { sha256Hex } from '../lib/crypto.ts';
import { AppError } from '../lib/errors.ts';
import type { createRuntime } from '../runtime.ts';
import { bindingIdentity, PublishedBindings } from '../services/bindings.ts';
import { Consent, reviewDeletionRequest } from '../services/consent.ts';
import { Delivery } from '../services/delivery.ts';
import { Editorial, reviewedSource } from '../services/editorial.ts';
import type { Change, Controls } from '../services/controls.ts';
import type { StaffSession, StaffAccess, Role as StaffRole } from '../services/staff.ts';
import { Retirement } from '../services/retirement.ts';
import { pageFor, requestProjection, type Binding, type PageScope } from '../services/registry.ts';
import { encodePublicTransfer, parsePublicTransfer } from '../services/public-transfer.ts';
import { PLANS } from '../services/commercial.ts';
import { localManifest } from './applications.ts';
import { type Operations, type Role } from './operations.ts';
import { ensure, label, minute, ref, type Session } from './identity.ts';

export function requiresActivePlan(kind: Action) {
  return !['retire', 'article', 'export', 'abandon'].includes(kind);
}
export type Action =
  'abandon' | 'export' | 'article' | 'appearance' | 'bind' | 'sender' | 'retire' | 'import' | 'reverse' | 'rotate';
export interface Proposal {
  export_ready?: string;
  request: string;
  id: string;
  author: string;
  kind: Action;
  payload: string;
  version: number;
  expires: number;
  applied: number | null;
}
export interface Article {
  previousKeys?: string[];
  audience?: string;
  report: string;
  keys: string[];
  stage: string;
  en: string;
  tr: string;
  next: string | null;
  begins?: string;
  ends?: string;
  source?: number;
  notify: boolean;
}
export class CorrectionError extends AppError {
  constructor(readonly issue: 'source' | 'notice' | 'delivery' | 'interval') {
    super(422, 'invalid', 'Review the source revision and affected services.');
  }
}

export type Composition = Partial<
  Record<'en' | 'tr' | 'report' | 'stage' | 'begins' | 'ends' | 'source' | 'next' | 'notify' | 'key', string>
> & { keys?: string[] };

// An in-flight decision can still have the single service recorded by an earlier editor.
export function storedArticle(payload: string): Article {
  const item: Omit<Article, 'keys'> & { key?: string; keys?: string[] } = JSON.parse(payload);
  const keys = item.keys === undefined && item.key ? [item.key] : item.keys;
  ensure(Array.isArray(keys) && keys.length > 0, 409);
  return { ...item, keys };
}

function articleReason(a: Article) {
  if (a.source) return 'correction';
  if (a.begins) return 'maintenance';
  return a.stage === 'resolved' ? 'recovery' : 'progress';
}

function command(a: Article) {
  const maintenance = !!a.begins;
  return {
    schema: '1.0',
    report: a.report,
    keys: a.keys,
    lang: 'en',
    text: a.en,
    stage: a.stage,
    next: a.next,
    notify: a.notify,
    reason: articleReason(a),
    action: a.source ? 'correct' : 'publish',
    ...(a.source ? { sourceRevision: a.source } : {}),
    ...(maintenance ? { begins: a.begins, ends: a.ends } : {}),
  };
}
const rolesFor = (action: Action, approve: boolean): Role[] => {
  if (action === 'article') return approve ? ['publisher'] : ['responder', 'publisher'];
  if (!approve && ['appearance', 'rotate', 'import', 'reverse', 'export'].includes(action))
    return ['owner', 'admin', 'operator'];
  return ['owner', 'admin'];
};

function canActAs(role: StaffRole, roles: Role[]) {
  switch (role) {
    case 'org_admin':
      return roles.includes('owner') || roles.includes('admin');
    case 'communications_owner':
      return roles.includes('publisher');
    case 'responder':
      return roles.includes('responder');
    case 'privacy_reviewer':
      return roles.includes('privacy');
    default:
      return false;
  }
}

type PageTarget = ReturnType<Pages['target']>;

function articleAudience({ binding, m }: PageTarget, delivery: Delivery, notify: boolean) {
  return JSON.stringify([
    binding ? bindingIdentity(binding) : null,
    notify ? delivery.authorityChange(m.scope).version : null,
  ]);
}

function correctionKeys(
  { db, scope }: PageTarget,
  key: string,
  checked: ValidatedEditorialCommandV1
): string[] | undefined {
  const report = db.get<{ id: string }>('SELECT id FROM reports WHERE env_id=? AND page_id=? AND key=?', [
    scope.envId,
    scope.pageId,
    key,
  ]);
  if (!report) throw new CorrectionError('source');
  try {
    const source = reviewedSource(db, scope.envId, scope.pageId, report.id, checked);
    return source && JSON.parse(source.keys_json);
  } catch (error) {
    if (!(error instanceof AppError)) throw error;
    if (error.detail?.field === 'interval') throw new CorrectionError('interval');
    if (error.status === 412) throw new CorrectionError('source');
    if (error.status === 409) throw new CorrectionError('delivery');
    throw new CorrectionError(checked.beginsAt === undefined ? 'notice' : 'interval');
  }
}

export class Pages {
  readonly directory;
  readonly consent;
  readonly sender;
  get db() {
    return this.ops.db;
  }
  constructor(
    readonly ops: Operations,
    readonly runtime: ReturnType<typeof createRuntime>,
    private readonly activate: (scope: PageScope) => void
  ) {
    const { stores, audit, mail, suppression } = runtime;
    this.directory = new PublishedBindings(stores.config.publicBindingsDir, stores.config.clock);
    this.db
      .exec(`CREATE TABLE IF NOT EXISTS page_proposals(request TEXT PRIMARY KEY,id TEXT,author TEXT,kind TEXT,payload TEXT,
      version INTEGER,expires INTEGER,applied INTEGER);
      CREATE INDEX IF NOT EXISTS page_pending ON page_proposals(id,applied,expires);
      CREATE TABLE IF NOT EXISTS compositions(draft TEXT PRIMARY KEY,id TEXT,author TEXT,template INTEGER,created INTEGER,content TEXT);
      CREATE INDEX IF NOT EXISTS composition_owner ON compositions(id,author,template,created);
      CREATE TABLE IF NOT EXISTS export_reviews(request TEXT PRIMARY KEY,approver TEXT);
      CREATE TABLE IF NOT EXISTS local_imports(id TEXT,digest TEXT,request TEXT,applied INTEGER,reversed INTEGER,PRIMARY KEY(id,digest));
      CREATE TABLE IF NOT EXISTS receipt_checks(id TEXT PRIMARY KEY,at INTEGER,stored INTEGER,duplicates INTEGER);`);
    ops.onRevocation = (id, target) => {
      this.reconcileEffects(id);
      this.db.run('DELETE FROM compositions WHERE id=? AND author=?', [id, target]);
      this.db.run(
        `UPDATE page_proposals SET expires=0 WHERE id=? AND applied IS NULL AND
        (author=? OR request IN (SELECT request FROM export_reviews WHERE approver=?))`,
        [id, target, target]
      );
    };
    this.db.run(`INSERT OR IGNORE INTO contracts(id,state,until,grace,plan,source)
      SELECT a.id,'closed',r.retired_at,NULL,a.plan,r.approval_id FROM applications a JOIN environment_retirements r ON 'env-'||a.id=r.env_id`);
    this.db.run(`UPDATE contracts SET state='closed',grace=NULL WHERE state<>'closed' AND EXISTS(
      SELECT 1 FROM environment_retirements r WHERE 'env-'||contracts.id=r.env_id)`);
    const reserve = (_: typeof stores, org: string, key: string, existingSubscriber = false) =>
      ops.reserveMail(org, key, existingSubscriber);
    this.consent = new Consent(
      stores,
      audit,
      mail,
      suppression,
      (_, orgId) => {
        const origin = this.db.get<{ id: string; party: string }>("SELECT t.id,t.party FROM terms t WHERE 'org-'||t.id=?", [
          orgId,
        ]);
        ensure(origin && ops.billing.active(origin.id), 409);
        ensure(ops.usage(origin.id).subscribers < PLANS[ops.billing.state(origin.id).plan].subscribers, 409);
      },
      reserve
    );
    this.sender = new Delivery(stores, this.consent, runtime.controls, audit, mail, suppression, reserve);
  }
  private localeFile(pageId: string) {
    return join(this.runtime.stores.config.publicBindingsDir, 'locale-' + pageId + '.txt');
  }
  readonly readLocale = (binding: Binding) => {
    try {
      const lang = readFileSync(this.localeFile(binding.pageId), 'utf8');
      return lang === 'tr' || lang === 'en' ? lang : undefined;
    } catch {
      return undefined;
    }
  };
  locale(id: string) {
    const { db, scope } = this.target(id);
    if (db.get("SELECT 1 FROM sqlite_master WHERE type='table' AND name='journey_preferences'")) {
      const choice = db.get<{ locale: string }>('SELECT locale FROM journey_preferences WHERE page_id=?', [scope.pageId]);
      if (choice) return choice.locale;
    }
    return this.ops.apps.get(id).locale;
  }
  private publish(id: string, scope: PageScope) {
    ensureDirectory(this.runtime.stores.config.publicBindingsDir);
    atomicFile(this.localeFile(scope.pageId), this.locale(id));
    this.runtime.projector.publish(scope);
  }
  target(id: string) {
    const a = this.ops.apps.get(id);
    ensure(a.state === 'ready' && a.page, 403);
    const m = localManifest(parseOnboardingManifest(a.manifest));
    const current = pageFor(this.runtime.stores, m.scope.envId, a.page);
    ensure(current?.scope.orgId === m.scope.orgId && current.scope.productId === m.scope.productId, 409);
    const binding = this.directory.find(m.page.hostname);
    ensure(!binding || (binding.pageId === a.page && binding.envId === m.scope.envId), 409);
    return { ...current, m, binding, db: this.runtime.stores.environment(current.scope.envId) };
  }
  presentation(id: string) {
    const { db, scope, page } = this.target(id);
    const manifest = parseOnboardingManifest(this.ops.apps.get(id).manifest);
    const labels = db.all<{ public_key: string; label_en: string; label_tr: string }>(
      'SELECT public_key,label_en,label_tr FROM page_items WHERE page_id=? AND active=1',
      [scope.pageId]
    );
    manifest.page.titles = { en: page.title_en, tr: page.title_tr };
    for (const item of manifest.components) {
      const actual = labels.find((l) => l.public_key === item.key);
      ensure(actual, 409);
      item.labels = { en: actual.label_en, tr: actual.label_tr };
    }
    return manifest;
  }
  stats(id: string) {
    const { db, scope } = this.target(id);
    return {
      subscribers: db.get<{ n: number }>('SELECT COUNT(*) n FROM subscriptions WHERE page_id=? AND active=1', [
        scope.pageId,
      ])!.n,
      uncertain: db.all<{ id: string }>(
        "SELECT id FROM delivery_intents WHERE page_id=? AND state='uncertain' ORDER BY updated_at,id LIMIT 25",
        [scope.pageId]
      ),
      delivery: db.all<{ state: string; n: number }>(
        'SELECT state,COUNT(*) n FROM delivery_intents WHERE page_id=? GROUP BY state',
        [scope.pageId]
      ),
      sender: db.get<{ enabled: number }>('SELECT enabled FROM send_authority WHERE id=1')!.enabled,
    };
  }
  private services(id: string, s: Session, proposal?: Proposal) {
    const { scope } = this.target(id);
    const { stores, audit, snapshots, mail, archives, suppression } = this.runtime;
    const current = () => {
      ensure(
        s.stage === 'ready' &&
          this.db.get("SELECT 1 FROM entry_sessions WHERE token=? AND stage='ready' AND subject=? AND expires>?", [
            s.token,
            s.subject,
            this.ops.now,
          ]),
        403
      );
    };
    const session: StaffSession = { id: s.token, userId: s.subject, csrf: s.csrf, recoveryRequired: false };
    const access: Pick<StaffAccess, 'requireGrant' | 'requireFresh'> = {
      requireFresh: () => {
        current();
        ensure(s.issued + 5 * minute > this.ops.now, 403);
      },
      requireGrant: (_, target, allowed) => {
        current();
        ensure(
          target.orgId === scope.orgId &&
            (!target.productId || target.productId === scope.productId) &&
            (!target.envId || target.envId === scope.envId) &&
            (!target.pageId || target.pageId === scope.pageId),
          403
        );
        const roles = this.ops.grants(id, s.subject);
        const role = allowed.find((r) => canActAs(r, roles));
        ensure(role, 403);
        return { ...scope, id: id + '-' + role, role, userId: s.subject };
      },
    };
    const controls: Pick<Controls, 'execute'> = {
      execute: <T>(actor: StaffSession, key: string, change: Change, apply: (by: string) => T) => {
        ensure(
          proposal?.request === key &&
            actor.userId === s.subject &&
            proposal.author !== s.subject &&
            proposal.id === id &&
            change.scope.envId === scope.envId &&
            proposal.payload === JSON.stringify(change) &&
            ((proposal.kind === 'abandon' && change.action === 'delivery.abandon') ||
              (proposal.kind === 'sender' && change.action === 'delivery.restore') ||
              (proposal.kind === 'retire' && change.action === 'environment.retire')),
          403
        );
        return this.db.transaction(() => {
          ensure(
            this.db.get('SELECT 1 FROM page_proposals WHERE request=? AND applied IS NULL AND expires>?', [
              key,
              this.ops.now,
            ]),
            409
          );
          if (proposal.kind !== 'retire') {
            const env = stores.environment(scope.envId);
            return env.transaction(() => {
              const result = apply(proposal.author);
              // Retain proof in the effect's own store in case the registry commit fails.
              env.run('INSERT INTO journey_effects VALUES(?,?,?,?)', [key, scope.pageId, s.subject, this.ops.now]);
              this.reconcileEffects(id);
              return result;
            });
          }
          this.recordControl(proposal, s.subject, this.ops.now);
          const outcome = apply(proposal.author);
          const plan = this.ops.billing.state(id).plan;
          this.db.run("INSERT OR REPLACE INTO contracts VALUES(?,'closed',?,NULL,?,?)", [id, this.ops.now, plan, key]);
          this.db.run('UPDATE page_proposals SET applied=? WHERE request=?', [this.ops.now, key]);
          this.db.run('DELETE FROM compositions WHERE id=?', [id]);
          this.db.run("UPDATE team_requests SET state='cancelled' WHERE id=? AND state='pending'", [id]);
          this.ops.apps.accounts.event(s.subject, 'page.retire', key);
          return outcome;
        });
      },
    };
    const delivery = new Delivery(stores, this.consent, controls, audit, mail, suppression);
    const retirement = new Retirement(stores, access, controls, audit, this.consent, delivery, archives, mail);
    return { session, access, delivery, retirement, editor: new Editorial(stores, access, audit, snapshots) };
  }
  private recordControl(proposal: Proposal, reviewer: string, applied: number) {
    const { id, request: key } = proposal;
    const change: Change = JSON.parse(proposal.payload);
    const at = formatUtc(Math.floor(applied / 1000) * 1000);
    this.db.run(
      `INSERT INTO control_approvals(id,action,target_type,target_id,scope_json,resource_version,payload_digest,
    requested_by,approved_by,created_at,approved_at,expires_at,used_at,status,requester_grant_id,reviewer_grant_id)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,'used',?,?)`,
      [
        key,
        change.action,
        change.targetType,
        change.targetId,
        JSON.stringify(change.scope),
        change.version,
        sha256Hex(JSON.stringify(change.payload)),
        proposal.author,
        reviewer,
        formatUtc(Math.floor((proposal.expires - 15 * minute) / 1000) * 1000),
        at,
        formatUtc(Math.floor(proposal.expires / 1000) * 1000),
        at,
        id + '-' + proposal.author,
        id + '-' + reviewer,
      ]
    );
  }
  verify(id: string, s: Session, report: string, expected: number) {
    const { session, editor } = this.services(id, s);
    editor.verifyRecovery(session, this.target(id).scope, report, ref(), expected);
  }
  drafts(id: string, actor: string) {
    this.ops.require(id, actor, ['responder', 'publisher'], false);
    const permit = this.ops.billing.state(id).plan !== 'launch';
    return this.db.all<{ draft: string; template: number; created: number; content: string }>(
      'SELECT draft,template,created,content FROM compositions WHERE id=? AND author=? AND (template=0 OR ?) ORDER BY created DESC,rowid DESC',
      [id, actor, Number(permit)]
    );
  }
  compose(id: string, actor: string, content: Composition, template: boolean) {
    this.ops.require(id, actor, ['responder', 'publisher'], template);
    if (template) ensure(this.ops.billing.state(id).plan !== 'launch', 403);
    const text = { en: content.en ?? '', tr: content.tr ?? '' };
    ensure(text.en.length <= 1000 && text.tr.length <= 1000 && (text.en.trim() || text.tr.trim()));
    const draft = ref();
    this.db.transaction(() => {
      const data = template ? text : content;
      // Allow 50 service IDs and both fully escaped texts while bounding private storage.
      const encoded = JSON.stringify(data);
      ensure(encoded.length <= 16 * 1024);
      this.db.run('INSERT INTO compositions VALUES(?,?,?,?,?,?)', [
        draft,
        id,
        actor,
        Number(template),
        this.ops.now,
        encoded,
      ]);
      this.db.run(
        `DELETE FROM compositions WHERE draft IN (SELECT draft FROM compositions WHERE id=? AND author=? AND template=?
        ORDER BY created DESC,rowid DESC LIMIT -1 OFFSET 10)`,
        [id, actor, Number(template)]
      );
    });
    return draft;
  }
  private inventory(env: string) {
    const entries = this.db.all<{
      producer: string;
      generation: number;
      kind: 'runner' | 'exporter';
      series_allowlist_json: string;
    }>(
      "SELECT producer,generation,kind,series_allowlist_json FROM api_credentials WHERE env_id=? AND active=1 AND purpose='fixture' ORDER BY producer",
      [env]
    );
    ensure(entries.length, 409);
    return entries;
  }
  private articlePayload(id: string, raw: string, target: PageTarget, delivery: Delivery) {
    const { m, binding } = target;
    const item: Article = JSON.parse(raw);
    ensure(
      Array.isArray(item.keys) &&
        item.keys.length > 0 &&
        item.keys.length <= m.components.length &&
        new Set(item.keys).size === item.keys.length
    );
    ensure(
      item.keys.every((k) => m.components.some((c) => c.key === k)),
      409
    );
    if (item.source !== undefined && (!Number.isSafeInteger(item.source) || item.source < 1))
      throw new CorrectionError('source');
    const body = command(item);
    const checked = validateEditorialCommandV1(body);
    validateEditorialCommandV1({ ...body, text: item.tr, lang: 'tr' });
    const previousKeys = checked.action === 'correct' ? correctionKeys(target, item.report, checked) : undefined;
    ensure(!item.notify || (binding && this.ops.billing.active(id) && this.stats(id).sender), 409);
    return JSON.stringify({ ...item, previousKeys, audience: articleAudience(target, delivery, item.notify) });
  }
  private appearancePayload(id: string, raw: string) {
    const { en, tr, brand, locale, document } = JSON.parse(raw);
    let items;
    if (document) {
      const update = parseOnboardingManifest(document);
      const expected = this.presentation(id);
      items = update.components.map((c) => ({
        key: c.key,
        en: label(c.labels.en, 240),
        tr: label(c.labels.tr, 240),
      }));
      expected.page.titles = update.page.titles;
      expected.components.forEach((c, i) => {
        const item = update.components[i];
        ensure(item);
        c.labels = item.labels;
      });
      ensure(JSON.stringify(expected) === JSON.stringify(update), 422);
      ensure(en === update.page.titles.en && tr === update.page.titles.tr, 409);
    }
    ensure(locale === 'en' || locale === 'tr');
    return JSON.stringify({ en: label(en, 240), tr: label(tr, 240), brand: label(brand, 64), locale, items });
  }
  private importPayload(id: string, raw: string, { m }: PageTarget) {
    const data = parsePublicTransfer(raw);
    const keys = m.components.map((c) => c.key);
    ensure(
      data.components.length === keys.length &&
        data.components.every((c) => keys.includes(c.key)) &&
        data.page === m.page.key &&
        [m.page.hostname, this.ops.apps.get(id).host].includes(data.hostname),
      409
    );
    for (const item of data.updates)
      ensure(
        parseUtc(item.published) <= this.ops.now &&
          (!item.correctionOf ||
            data.updates.some(
              (prev) =>
                prev.key === item.key &&
                prev.revision === item.correctionOf &&
                prev.superseded &&
                prev.published <= item.published
            ))
      );
    const payload = JSON.stringify(data);
    ensure(!this.db.get('SELECT 1 FROM local_imports WHERE id=? AND digest=?', [id, sha256Hex(payload)]), 409);
    return payload;
  }
  private proposalPayload(
    id: string,
    kind: Action,
    raw: string,
    target: PageTarget,
    services: ReturnType<Pages['services']>
  ) {
    const { m, scope, binding } = target;
    const { session, retirement, delivery } = services;
    switch (kind) {
      case 'article':
        return this.articlePayload(id, raw, target, delivery);
      case 'export':
        return this.exportScope(id, raw).identity;
      case 'appearance':
        return this.appearancePayload(id, raw);
      case 'bind':
        ensure(this.ops.coverage(id) && !binding, 409);
        return m.page.hostname;
      case 'sender':
        ensure(binding && this.ops.coverage(id), 409);
        return JSON.stringify(delivery.authorityChange({ ...m.scope }));
      case 'retire':
        return JSON.stringify(retirement.change(session, scope.envId));
      case 'import':
        return this.importPayload(id, raw, target);
      case 'reverse':
        ensure(this.db.get('SELECT 1 FROM local_imports WHERE id=? AND digest=? AND reversed IS NULL', [id, raw]), 409);
        return raw;
      case 'rotate':
        ensure(!binding, 409);
        return JSON.stringify(this.inventory(scope.envId));
      case 'abandon':
        return JSON.stringify(delivery.abandonChange(m.scope, raw));
      default:
        ensure(false);
    }
  }
  propose(id: string, s: Session, kind: Action, version: number, raw: string) {
    return this.db.transaction(() => {
      this.ops.require(id, s.subject, rolesFor(kind, false), requiresActivePlan(kind));
      const target = this.target(id);
      ensure(target.page.editorial_version === version, 409);
      const services = this.services(id, s);
      services.access.requireFresh(services.session);
      const payload = this.proposalPayload(id, kind, raw, target, services);
      this.reconcileEffects(id);
      ensure(
        !this.db.get(
          'SELECT 1 FROM page_proposals WHERE id=? AND kind=? AND version=? AND applied IS NULL AND expires>?',
          [id, kind, version, this.ops.now]
        ),
        409
      );
      const request = ref();
      this.db.run('INSERT INTO page_proposals VALUES(?,?,?,?,?,?,?,NULL)', [
        request,
        id,
        s.subject,
        kind,
        payload,
        version,
        this.ops.now + 15 * minute,
      ]);
      this.ops.apps.accounts.event(s.subject, 'page.requested', request);
      return request;
    });
  }
  reconcileEffects(id: string) {
    const a = this.ops.apps.get(id);
    if (!a.page || this.ops.apps.retired?.(id)) return;
    const env = this.runtime.stores.environment('env-' + id);
    this.db.transaction(()=>{
      const requests=this.db.all<{request:string}>(
        "SELECT request FROM page_proposals WHERE id=? AND applied IS NULL AND kind IN ('article','appearance','sender','abandon') AND expires>0",[id]);
      if(!requests.length)return;
      const receipts=env.all<{request:string;applied:number;reviewer:string}>(
        'SELECT request,reviewer,applied FROM journey_effects WHERE page_id=? AND request IN (SELECT value FROM json_each(?))',
        [a.page,JSON.stringify(requests.map(r=>r.request))]);
      for (const receipt of receipts){
        const pending=this.db.get<Proposal>('UPDATE page_proposals SET applied=? WHERE request=? AND id=? AND applied IS NULL RETURNING *',
          [receipt.applied,receipt.request,id]);
        if(!pending)continue;
        if(pending.kind==='sender'||pending.kind==='abandon')this.recordControl(pending,receipt.reviewer,receipt.applied);
        this.ops.apps.accounts.event(receipt.reviewer,'page.'+pending.kind,pending.request);
      }
      this.db.run(`UPDATE page_proposals SET expires=0 WHERE id=? AND applied IS NULL AND expires>0 AND expires<=?
        AND kind IN ('article','appearance','sender','abandon')`,[id,this.ops.now]);
    });
  }
  private privacyStore(id: string, s: Session) {
    ensure(
      this.db.get(
        "SELECT 1 FROM memberships m JOIN entry_sessions s ON s.subject=m.subject WHERE m.id=? AND m.subject=? AND m.role='privacy' AND s.token=? AND s.stage='ready' AND s.expires>?",
        [id, s.subject, s.token, this.ops.now]
      ),
      403
    );
    const a = this.ops.apps.get(id);
    ensure(a.page && a.state === 'ready', 403);
    const scope = { orgId: 'org-' + id, productId: 'product-' + id, envId: 'env-' + id, pageId: a.page };
    const db = this.runtime.stores.environment(scope.envId);
    ensure(db.get('SELECT 1 FROM pages WHERE id=? AND env_id=?', [a.page, scope.envId]), 403);
    return { scope, db };
  }
  privacyQueue(id: string, s: Session) {
    const { db, scope } = this.privacyStore(id, s);
    return db.all<{ id: string; requested_at: number }>(
      'SELECT id,requested_at FROM privacy_requests WHERE page_id=? AND reviewed_at IS NULL ORDER BY requested_at,id LIMIT 25',
      [scope.pageId]
    );
  }
  reviewPrivacy(id: string, s: Session, request: string, purpose: string) {
    this.db.transaction(() => {
      const { db, scope } = this.privacyStore(id, s);
      ensure(s.issued + 5 * minute > this.ops.now && ['erasure', 'retention'].includes(purpose), 403);
      db.transaction(() => {
        ensure(reviewDeletionRequest(db, request, scope.pageId, s.subject, purpose, this.ops.now), 409);
        this.runtime.audit.record({
          scope,
          actor: { type: 'staff', id: s.subject },
          action: 'privacy.deletion-reviewed',
          targetType: 'privacy-request',
          targetId: request,
          outcome: 'allowed',
          detail: { purpose },
        });
      }, false);
    });
  }
  approve(id: string, s: Session, request: string) {
    this.reconcileEffects(id);
    const p = this.db.get<Proposal>(
      'SELECT * FROM page_proposals WHERE request=? AND id=? AND expires>? AND applied IS NULL',
      [request, id, this.ops.now]
    );
    ensure(p && p.author !== s.subject, 403);
    const grow = requiresActivePlan(p.kind);
    this.ops.require(id, p.author, rolesFor(p.kind, false), grow);
    this.ops.require(id, s.subject, rolesFor(p.kind, true), grow);
    const target = this.target(id);
    const { db, scope, m, binding, page } = target;
    ensure(p.version === page.editorial_version, 409);
    const { access, session, retirement, editor, delivery } = this.services(id, s, p);
    access.requireFresh(session);
    const envId = scope.envId;
    const record = () =>
      db.run('INSERT INTO journey_effects VALUES(?,?,?,?)', [request, scope.pageId, s.subject, this.ops.now]);
    if (p.kind === 'export') {
      ensure(this.exportScope(id, p.payload).identity === p.payload, 409);
      this.db.transaction(() => {
        ensure(this.db.run('INSERT OR IGNORE INTO export_reviews VALUES(?,?)', [request, s.subject]).changes, 409);
        this.ops.apps.accounts.event(s.subject, 'export.approved', request);
      });
      return;
    }
    if (p.kind === 'article') {
      const item = storedArticle(p.payload);
      ensure(item.audience === articleAudience(target, delivery, item.notify), 409);
      ensure(!item.notify || (binding && this.ops.billing.active(id) && this.stats(id).sender), 409);
      const body = command(item);
      this.db.transaction(() =>
        db.transaction(() => {
          const first = editor.submit({ session, envId, pageId: scope.pageId, expected: p.version, intent: request, body });
          editor.submit({
            session,
            envId,
            pageId: scope.pageId,
            expected: first.editorialVersion,
            intent: request + '-tr',
            body: { ...body, action: 'translate', lang: 'tr', text: item.tr, sourceRevision: first.revision, notify: false },
          });
          record();
        })
      );
      this.reconcileEffects(id);
      return;
    } else if (p.kind === 'appearance') {
      const { en, tr, brand, locale, items } = JSON.parse(p.payload);
      db.transaction(() => {
        ensure(
          db.run(
            `UPDATE pages SET title_en=?,title_tr=?,brand_name=?,editorial_version=editorial_version+1
          WHERE id=? AND editorial_version=?`,
            [en, tr, brand, scope.pageId, p.version]
          ).changes,
          409
        );

        db.run('INSERT OR REPLACE INTO journey_preferences VALUES(?,?)', [scope.pageId, locale]);
        if (items)
          for (const item of items)
            ensure(
              db.run('UPDATE page_items SET label_en=?,label_tr=? WHERE public_key=? AND page_id=? AND active=1', [
                item.en,
                item.tr,
                item.key,
                scope.pageId,
              ]).changes,
              409
            );
        requestProjection(this.runtime.stores, scope, 'appearance');
        record();
      });
      this.reconcileEffects(id);
      return;
    } else if (p.kind === 'bind') {
      ensure(!binding && this.ops.coverage(id), 409);
      this.db.transaction(() => {
        for (const row of this.db.all<{ id: string }>(
          "SELECT id FROM api_credentials WHERE purpose='fixture' AND active=1 AND env_id=?",
          [envId]
        ))
          this.runtime.intake.revoke(row.id);
        this.activate(scope);
        this.db.run('UPDATE page_proposals SET applied=? WHERE request=?', [this.ops.now, request]);
        this.ops.apps.accounts.event(s.subject, 'page.bind', request);
      });
      this.publish(id, scope);
      return;
    } else if (p.kind === 'sender') {
      ensure(binding && this.ops.coverage(id), 409);
      // First-time suppression setup owns a separate store. Persist its registry anchor before the approval.
      this.runtime.suppression.senderId();
      return delivery.enable(session, { ...m.scope }, request);
    } else if (p.kind === 'abandon') {
      return delivery.abandon(session, m.scope, JSON.parse(p.payload).targetId, request);
    } else if (p.kind === 'retire') {
      retirement.apply(session, envId, request);
      return;
    } else if (p.kind === 'rotate') {
      ensure(!binding, 409);
      this.db.transaction(() => {
        const entries = this.inventory(scope.envId);
        ensure(p.payload === JSON.stringify(entries), 409);
        for (const grant of entries)
          this.runtime.intake.credential(scope, {
            producer: grant.producer,
            kind: grant.kind,
            series: JSON.parse(grant.series_allowlist_json),
            purpose: 'fixture',
          });
        this.db.run('UPDATE page_proposals SET applied=? WHERE request=?', [this.ops.now, request]);
        this.ops.apps.accounts.event(s.subject, 'page.rotate', request);
      });
      return;
    }
    this.db.transaction(() => {
      if (p.kind === 'import') {
        ensure(
          this.db.run('INSERT OR IGNORE INTO local_imports VALUES(?,?,?,?,NULL)', [
            id,
            sha256Hex(p.payload),
            request,
            this.ops.now,
          ]).changes,
          409
        );
      } else {
        ensure(p.kind === 'reverse', 409);
        ensure(
          this.db.run('UPDATE local_imports SET reversed=? WHERE id=? AND digest=? AND reversed IS NULL', [
            this.ops.now,
            id,
            p.payload,
          ]).changes,
          409
        );
      }
      ensure(
        this.db.run('UPDATE page_proposals SET applied=? WHERE request=? AND applied IS NULL AND expires>?', [
          this.ops.now,
          request,
          this.ops.now,
        ]).changes,
        409
      );
      this.ops.apps.accounts.event(s.subject, 'page.' + p.kind, request);
    });
  }
  prepare(id: string, actor: string) {
    this.ops.require(id, actor, ['operator', 'owner', 'admin']);
    const { m } = this.target(id);
    return preparePrivateEvidence(this.runtime.registry, this.runtime.intake, this.runtime.audit, id, m);
  }
  async signal(id: string, actor: string) {
    const setup = this.prepare(id, actor);
    ensure(setup.registrations.length && setup.activeFrom + minute <= this.ops.now, 409);
    const result = await submitPrivateEvidence(this.runtime.registry, this.runtime.intake, setup, setup.activeFrom);
    this.db.run(
      'INSERT INTO receipt_checks VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET at=excluded.at,stored=MAX(stored,excluded.stored),duplicates=excluded.duplicates',
      [id, this.ops.now, result.stored, result.duplicateReceipts]
    );
  }
  private exportScope(id: string, raw: string) {
    const { lang, purpose } = JSON.parse(raw);
    ensure((lang === 'en' || lang === 'tr') && (purpose === 'migration' || purpose === 'review'));
    const { binding } = this.target(id);
    if (!binding) throw new AppError(409, 'conflict', 'Publish a local reader first');
    const text = encodePublicTransfer(binding.hostname, this.runtime.snapshots.read(binding, lang));
    return { text, identity: JSON.stringify({ lang, purpose, binding: bindingIdentity(binding), digest: sha256Hex(text) }) };
  }
  download(id: string, s: Session, request: string) {
    return this.db.transaction(() => {
      const p = this.db.get<Proposal & { approver: string }>(
        `SELECT p.*,e.approver FROM page_proposals p JOIN export_reviews e USING(request)
        WHERE request=? AND id=? AND author=? AND kind='export' AND applied IS NULL AND expires>?`,
        [request, id, s.subject, this.ops.now]
      );
      ensure(p && p.approver !== s.subject, 403);
      this.ops.require(id, s.subject, rolesFor('export', false), false);
      this.ops.require(id, p.approver, rolesFor('export', true), false);
      const { session, access } = this.services(id, s);
      access.requireFresh(session);
      const { text, identity } = this.exportScope(id, p.payload);
      ensure(identity === p.payload && p.version === this.target(id).page.editorial_version, 409);
      this.db.run('UPDATE page_proposals SET applied=? WHERE request=?', [this.ops.now, request]);
      this.ops.apps.accounts.event(s.subject, 'export.download', request);
      return text;
    });
  }
  private readyToBind(id: string, scope: PageScope) {
    return (
      this.ops.coverage(id) &&
      !!this.db.get("SELECT 1 FROM page_proposals WHERE id=? AND kind='bind' AND applied IS NOT NULL", [id]) &&
      !!this.db.get("SELECT 1 FROM host_bindings WHERE env_id=? AND page_id=? AND state='active'", [
        scope.envId,
        scope.pageId,
      ])
    );
  }
  private tickWorkspace(id: string, retain: boolean) {
    const envId = 'env-' + id;
    try {
      this.sender.expireHandoffs(envId);
      this.consent.flushVerification(envId);
    } catch {
      this.ops.apps.accounts.event('scheduler', 'verification.held', id);
    }
    if (retain) {
      try {
        this.runtime.archives.maintain(envId, false);
      } catch {
        this.ops.apps.accounts.event('scheduler', 'archive.held', id);
      }
    }
    const { scope, db, binding } = this.target(id);
    this.reconcileEffects(id);
    this.runtime.maintenance.run(scope.envId);
    const active = this.ops.billing.active(id);
    if (active) this.runtime.evaluator.run(scope.envId);
    if (!binding) {
      if (!active || !this.readyToBind(id, scope)) return;
      this.publish(id, scope);
    } else if (db.get("SELECT 1 FROM projection_requests WHERE status='pending' LIMIT 1")) this.publish(id, scope);
    if (active) {
      this.sender.plan(scope.envId);
      this.sender.dispatch(scope.envId);
    }
  }
  private nextRetention = 0;
  tick() {
    const retain = this.nextRetention <= this.ops.now;
    if (retain) {
      this.nextRetention = this.ops.now + 60 * minute;
      try {
        this.db.run(`UPDATE page_proposals SET payload='' WHERE payload<>'' AND kind IN ('article','appearance','import')
          AND (id IN (SELECT id FROM contracts WHERE state='closed') OR (expires<=? AND NOT EXISTS
            (SELECT 1 FROM local_imports i WHERE i.id=page_proposals.id AND i.request=page_proposals.request AND i.reversed IS NULL)))`,[this.ops.now - 30*86400000]);
        this.runtime.audit.retain();
        this.runtime.archives.retainRetired();
      } catch {
        this.ops.apps.accounts.event('scheduler', 'retention.held', 'audit');
      }
    }
    for (const row of this.db.all<{ id: string }>(
      "SELECT a.id FROM applications a LEFT JOIN contracts c ON c.id=a.id WHERE a.state='ready' AND COALESCE(c.state,'')<>'closed'"
    )) {
      try {
        this.tickWorkspace(row.id, retain);
      } catch {
        if (this.ops.billing.state(row.id).state !== 'closed') this.ops.apps.accounts.event('scheduler', 'job.held', row.id);
      }
    }
  }
  suggestedNext() {
    return formatUtc(Math.floor(this.ops.now / 1000) * 1000 + 30 * minute);
  }
}
