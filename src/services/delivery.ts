import { randomInt, randomUUID } from 'node:crypto';
import type { Database } from '../db/database.ts';
import { publicOrigin } from '../config.ts';
import type { StoreManager } from '../db/stores.ts';
import { isContractId } from '../domain/contracts.ts';
import { HOUR_MS, MINUTE_MS, parseUtc } from '../domain/time.ts';
import { deriveKey, signHmacBase64Url, verifyHmacBase64Url } from '../lib/crypto.ts';
import { AppError } from '../lib/errors.ts';
import type { AuditService } from './audit.ts';
import { PublishedBindings } from './bindings.ts';
import type { Change, Controls } from './controls.ts';
import type { Consent, SubscriptionRow } from './consent.ts';
import type { PublicUpdateRow } from './editorial.ts';
import { cleanNotices, reserveMail, type LocalMailSink, type SinkMessage } from './mail.ts';
import type { Suppression } from './suppression.ts';
import { pageFor, type Binding, type Scope } from './registry.ts';
import type { StaffSession } from './staff.ts';
import { SnapshotFiles } from './snapshots.ts';

type EnvironmentScope = Required<Pick<Scope, 'orgId' | 'productId' | 'envId'>>;
export type SendResult =
  | { state: 'submitted'; receipt: string }
  | { state: 'temporary'; retryAfter?: number }
  | { state: 'rejected' | 'uncertain' };

interface LedgerRow {
  id: string;
  page_id: string;
  report_id: string;
  update_id: string;
  subscription_id: string;
  generation: number;
  binding_id: string;
  binding_generation: number;
  state: string;
  attempts: number;
  lease_until: number | null;
  receipt: string | null;
  suppression_digest: string | null;
  expires_at: number;
}

interface ApprovedUpdate extends PublicUpdateRow {
  id: string;
  page_id: string;
  report_id: string;
  released_at: number;
  released_revision: number | null;
  delivery_cursor: string | null;
  masked_at: string | null;
  created_at: string;
  until_at: string | null;
}

interface Recipient extends SubscriptionRow {
  keys_json: string;
  page_wide: number;
  incidents: number;
  maintenance: number;
  lang: 'en' | 'tr';
  binding_id: string;
  binding_generation: number;
  verified_at: number;
}

export interface LocalFeedback {
  id: string;
  intent: string;
  receipt: string;
  account: 'local-sink';
  region: 'synthetic';
  kind: 'delivered' | 'hard-bounce' | 'soft-bounce' | 'complaint';
}

const EXPIRY = 2 * HOUR_MS;
const RETRIES = [1, 5, 20, 60];
const LEASE = 30_000;

export class Delivery {
  private readonly bindingFiles: PublishedBindings;
  private readonly feedbackKey: Buffer;
  private readonly snapshots: SnapshotFiles;

  constructor(private readonly stores: StoreManager, private readonly consent: Consent, private readonly controls: Pick<Controls, 'execute'>,
    private readonly audit: AuditService, private readonly sink: LocalMailSink, private readonly suppression: Suppression,
    private readonly reserve = reserveMail) {
    this.bindingFiles = new PublishedBindings(stores.config.publicBindingsDir, stores.config.clock);
    this.feedbackKey = deriveKey(stores.config.secret, 'uptimefinch/local-mail-feedback');
    this.snapshots = new SnapshotFiles(stores.config.snapshotDir, stores.config.clock);
  }

  close() { this.suppression.close(); }

  authorityChange(scope: EnvironmentScope): Change {
    const info = this.stores.getActiveEnvironmentInfo(scope.envId);
    if (!info || info.orgId !== scope.orgId || info.productId !== scope.productId) throw new AppError(403, 'scope', 'environment unavailable');
    const row = this.stores.environment(scope.envId).get<{ version: number }>('SELECT version FROM send_authority WHERE id=1');
    return { action: 'delivery.restore', targetType: 'environment', targetId: scope.envId, scope, version: String(row?.version ?? 0), payload: ['local-sink'] };
  }

  enable(session: StaffSession, scope: EnvironmentScope, approval: string): void {
    const intent = this.authorityChange(scope);
    this.controls.execute(session, approval, intent, () => {
      const db = this.stores.environment(scope.envId);
      if (db.get('SELECT page_id FROM restore_public_holds WHERE reviewed_at IS NULL LIMIT 1')) {
        throw new AppError(409, 'conflict', 'review restored audiences before enabling delivery');
      }
      if (db.get("SELECT id FROM delivery_intents WHERE state IN ('uncertain','dispatching') LIMIT 1")) {
        throw new AppError(409, 'conflict', 'reconcile uncertain handoffs before enabling delivery');
      }
      this.suppression.assertReady(scope.envId);
      if (db.run('UPDATE send_authority SET enabled=1,version=version+1,hold_reason=NULL,updated_at=? WHERE id=1 AND version=?',
        [this.stores.config.clock(), Number(intent.version)]).changes !== 1) throw new AppError(412, 'version', 'send authority changed');
    });
  }

  hold(envId: string, reason: 'uncertain-handoff' | 'suppression-unavailable' | 'restore' | 'retired' | 'operator', actorId?: string): void {
    const db = this.stores.environment(envId);
    db.transaction(() => {
      const result = db.run(`UPDATE send_authority SET enabled=0,version=version+1,hold_reason=?,updated_at=? WHERE id=1
        AND (enabled<>0 OR hold_reason IS NOT ?)`, [reason, this.stores.config.clock(), reason]);
      if (result.changes || actorId) this.audit.record({ scope: { envId }, actor: actorId ? { type: 'staff', id: actorId } : { type: 'system', id: 'delivery' },
        action: 'delivery.hold', targetType: 'environment', targetId: envId, outcome: 'allowed', detail: { reason } });
    });
  }

  abandonChange(scope: EnvironmentScope, intentId: string): Change {
    const authority = this.authorityChange(scope);
    const db = this.stores.environment(scope.envId);
    const intent = db.get<{ updated_at: number }>("SELECT updated_at FROM delivery_intents WHERE id=? AND state='uncertain'", [intentId]);
    if (!intent || this.sink.receipt(intentId)) throw new AppError(409, 'conflict', 'only uncertain handoffs without a receipt can be abandoned');
    return { ...authority, action: 'delivery.abandon', targetType: 'intent', targetId: intentId, payload: [intent.updated_at, 'never-resend'] };
  }

  abandon(session: StaffSession, scope: EnvironmentScope, intentId: string, approval: string): void {
    const change = this.abandonChange(scope, intentId);
    this.controls.execute(session, approval, change, () => {
      const db = this.stores.environment(scope.envId);
      db.transaction(() => {
        if (this.sink.receipt(intentId) || db.run(`UPDATE delivery_intents SET state='cancelled',
          reason='abandoned-no-resend',lease_until=NULL,updated_at=? WHERE id=? AND state='uncertain' AND updated_at=?`,
        [this.stores.config.clock(), intentId, Number(change.payload[0])]).changes !== 1) {
          throw new AppError(409, 'conflict', 'handoff changed during review');
        }
        // A new send-authority request is required after the final disposition.
        db.run('UPDATE send_authority SET version=version+1,updated_at=? WHERE id=1', [this.stores.config.clock()]);
      });
    });
  }

  reconcile(envId: string, intentId: string, actorId?: string): boolean {
    const receipt = this.sink.receipt(intentId);
    if (!receipt) return false;
    const db = this.stores.environment(envId);
    return this.stores.registry.transaction(() => db.transaction(() => {
      if (db.run(`UPDATE delivery_intents SET state='submitted',receipt=?,lease_until=NULL,
        reason='confirmed-local-receipt',updated_at=? WHERE id=? AND state='uncertain'`,
      [receipt, this.stores.config.clock(), intentId]).changes !== 1) return false;
      this.reconcileFeedback(db, envId, intentId, receipt);
      this.audit.record({ scope: { envId }, actor: actorId ? { type: 'staff', id: actorId } : { type: 'system', id: 'delivery' },
        action: 'delivery.reconcile', targetType: 'intent', targetId: intentId, outcome: 'allowed' });
      return true;
    }));
  }

  plan(envId: string): number {
    const info = this.stores.getActiveEnvironmentInfo(envId);
    if (!info) return 0;
    const db = this.stores.environment(envId);
    const now = this.stores.config.clock();
    return db.transaction(() => {
      let created = 0;
      const updates = db.all<ApprovedUpdate>(`SELECT u.*,r.key AS report_key FROM updates u JOIN reports r ON r.id=u.report_id
        WHERE u.env_id=? AND u.released_at IS NOT NULL AND u.delivery_planned_at IS NULL AND u.notify=1 AND u.masked_at IS NULL
        AND u.public_visible=1 AND u.action IN ('publish','correct') ORDER BY u.created_at,u.rowid LIMIT 20`, [envId]);
      for (const update of updates) {
        const publishedAt = update.released_at;
        const deadline = Math.min(parseUtc(update.created_at) + EXPIRY,
          update.stage === 'scheduled' && update.begins_at ? parseUtc(update.begins_at) : Infinity,
          update.stage === 'active' && update.ends_at ? parseUtc(update.ends_at) : Infinity);
        if (deadline <= now || this.supersededProgress(db, update)) {
          db.run('UPDATE updates SET delivery_planned_at=? WHERE id=?', [now, update.id]);
          this.audit.record({ scope: { envId, pageId: update.page_id }, actor: { type: 'system', id: 'delivery' },
            action: 'delivery.skip-obsolete', targetType: 'update', targetId: update.id, outcome: 'allowed' });
          continue;
        }
        const batch = db.all<Recipient>(`SELECT s.*,g.keys_json,g.page_wide,g.incidents,g.maintenance,g.lang,g.binding_id,g.binding_generation,g.verified_at
          FROM subscriptions s JOIN consent_generations g ON g.subscription_id=s.id AND g.generation=s.generation
          WHERE s.page_id=? AND s.id>? AND s.active=1 AND g.revoked_at IS NULL AND g.verified_at<=?
          AND CASE WHEN ? IS NULL THEN g.verified_at<? ELSE s.visible_after_revision<? END
          ORDER BY s.id LIMIT 100`, [update.page_id, update.delivery_cursor ?? '', publishedAt,
          update.released_revision, publishedAt, update.released_revision]);
        for (const recipient of batch) {
          if (!this.eligible(db, update, recipient, true)) continue;
          created += db.run(`INSERT OR IGNORE INTO delivery_intents (
            id,page_id,update_id,report_id,subscription_id,generation,binding_id,binding_generation,state,due_at,expires_at,created_at,updated_at,enrollment_epoch
          ) VALUES (?,?,?,?,?,?,?,?,'pending',?,?,?,?,?)`, [
            `notice-${randomUUID()}`, update.page_id, update.id, update.report_id, recipient.id,
            recipient.generation, recipient.binding_id, recipient.binding_generation, now, deadline, now, now, recipient.enrollment_epoch,
          ]).changes;
        }
        if (batch.length === 100) db.run('UPDATE updates SET delivery_cursor=? WHERE id=?', [batch.at(-1)!.id, update.id]);
        else db.run('UPDATE updates SET delivery_planned_at=? WHERE id=?', [now, update.id]);
      }
      return created;
    });
  }

  private eligible(db: Database, update: ApprovedUpdate, recipient: Recipient, planning: boolean): boolean {
    if (!(update.begins_at !== null ? recipient.maintenance : recipient.incidents)) return false;
    const consentKeys = new Set<string>(JSON.parse(recipient.keys_json));
    const intersects = (keys: string) => (JSON.parse(keys) as string[]).some((key) => consentKeys.has(key));
    if (recipient.page_wide || intersects(update.keys_json)) return true;
    if (update.action !== 'correct' && !['resolved', 'completed', 'cancelled'].includes(update.stage)) return false;
    // Plan a follow-up while an earlier outcome is unknown. Only a positive handoff can authorize sending it.
    return db.all<{ keys_json: string }>(`SELECT u.keys_json FROM delivery_intents i JOIN updates u ON u.id=i.update_id
      WHERE i.report_id=? AND i.subscription_id=? AND i.enrollment_epoch=? AND u.revision<?
      AND (i.state IN ('submitted','delivered') OR (? AND i.state IN ('pending','dispatching','uncertain')))`,
    [update.report_id, recipient.id, recipient.enrollment_epoch, update.revision, Number(planning)])
      .some((row) => intersects(row.keys_json));
  }

  expireHandoffs(envId: string): void {
    const info = this.stores.getActiveEnvironmentInfo(envId);
    if (!info) return;
    const db = this.stores.environment(envId);
    const now = this.stores.config.clock();
    db.transaction(() => {
      if (db.run(`UPDATE delivery_intents SET state='uncertain',reason='lease-expired',updated_at=?
        WHERE state='dispatching' AND lease_until<=?`, [now, now]).changes) {
        this.hold(envId, 'uncertain-handoff');
        db.run(`INSERT OR IGNORE INTO notice_cleanup SELECT i.id,0 FROM delivery_intents i
          JOIN subscriptions s ON s.id=i.subscription_id WHERE i.state='uncertain' AND (s.active=0 OR s.enrollment_epoch<>i.enrollment_epoch)`);
      }
      db.run(`UPDATE delivery_intents SET state='expired',reason='time-limit',updated_at=? WHERE state='pending' AND reason IS NOT 'release-refusal' AND expires_at<=?`, [now, now]);
    });
    this.reconcileLeases(db,envId,info.orgId);
    this.releaseRefusals(db, info.orgId);
  }

  dispatch(envId: string, send: (message: SinkMessage) => SendResult = (message) => ({
    state: 'submitted', receipt: this.sink.put(message),
  }), limit = 20): number {
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new RangeError('invalid dispatch batch');
    const info = this.stores.getActiveEnvironmentInfo(envId);
    if (!info) return 0;
    const db = this.stores.environment(envId);
    this.expireHandoffs(envId);
    let processed = 0;
    for (let index = 0; index < limit; index += 1) {
      let claimed: { row: LedgerRow; message: SinkMessage } | 'skipped' | undefined;
      try {
        // Commit the idempotent quota reservation before making the lease visible.
        // Never wait on the registry while holding the environment writer.
        claimed = db.transaction(() => this.stores.registry.transaction(
          () => this.stores.getActiveEnvironmentInfo(envId) && this.claim(db, envId), false));
      } catch {
        this.hold(envId, 'suppression-unavailable');
        break;
      }
      if (!claimed) break;
      if (claimed === 'skipped') continue;
      let result: SendResult;
      try { result = send(claimed.message); }
      catch { result = { state: 'uncertain' }; }
      const { row } = claimed;
      const refused = this.stores.registry.transaction(() => db.transaction(() => {
        return this.finishAttempt(db,envId,row,result);
      }));
      if (refused) this.releaseRefusals(db, info.orgId);
      if ((row.lease_until ?? Infinity) <= this.stores.config.clock()) this.expireHandoffs(envId);
      processed += 1;
    }
    cleanNotices(db, this.sink);
    return processed;
  }

  // A registry reservation is committed first. After an interrupted environment commit,
  // only an unchanged attempt counter proves that no lease was granted for that charge.
  private reconcileLeases(db:Database,envId:string,orgId:string) {
    const registry=this.stores.registry;
    registry.transaction(()=>{
      const leases=registry.all<{message_id:string;prior_attempts:number}>(
        'SELECT message_id,prior_attempts FROM pending_mail_leases WHERE env_id=?',[envId]);
      if(!leases.length)return;
      db.transaction(()=>{
        for(const lease of leases){
          const unsent=db.get(`SELECT 1 FROM delivery_intents WHERE id=? AND attempts=?
            AND state IN ('pending','expired','rejected','cancelled','suppressed')`,[lease.message_id,lease.prior_attempts]);
          if(unsent)registry.run('DELETE FROM mail_reservations WHERE message_id=? AND org_id=?',[lease.message_id,orgId]);
          registry.run('DELETE FROM pending_mail_leases WHERE message_id=?',[lease.message_id]);
        }
      });
    });
  }

  private acceptableReceipt(db:Database,row:LedgerRow,receipt:string) {
    return isContractId(receipt) && !db.get('SELECT id FROM delivery_intents WHERE receipt=? AND id<>?', [receipt,row.id]);
  }

  private finishAttempt(db:Database,envId:string,row:LedgerRow,result:SendResult){
    const current = this.stores.config.clock();
    const fence = [row.id, row.attempts, row.lease_until, current];
    const owner = "id=? AND state='dispatching' AND attempts=? AND lease_until=? AND lease_until>?";
    const finalize = (values: string, params: (string | number)[]) =>
      db.run(`UPDATE delivery_intents SET ${values},updated_at=? WHERE ${owner}`, [...params, current, ...fence]).changes;
    let release = false;
    if (result.state === 'submitted' && this.acceptableReceipt(db,row,result.receipt)) {
      if (!finalize("state='submitted',receipt=?,lease_until=NULL", [result.receipt])) return false;
      this.reconcileFeedback(db, envId, row.id, result.receipt);
    } else if (result.state === 'temporary' && row.attempts <= RETRIES.length) {
      const delay = RETRIES[row.attempts - 1]! * MINUTE_MS;
      const due = retryAt(current, delay, result.retryAfter);
      if (!finalize("state=?,due_at=?,lease_until=NULL,reason='release-refusal'", [retryState(due,row.expires_at), due])) return false;
      release = true;
    } else if (result.state === 'rejected' || result.state === 'temporary') {
      if (!finalize("state='rejected',lease_until=NULL,reason='release-refusal'", [])) return false;
      release = true;
    } else {
      if (!finalize("state='uncertain',reason='receipt-unconfirmed'", [])) return false;
      this.hold(envId, 'uncertain-handoff');
    }
    db.run(`INSERT OR IGNORE INTO notice_cleanup SELECT i.id,0 FROM delivery_intents i
      JOIN subscriptions s ON s.id=i.subscription_id WHERE i.id=? AND (s.active=0 OR s.enrollment_epoch<>i.enrollment_epoch)`, [row.id]);
    return release;
  }

  // Commit refusals first. A failed registry commit leaves a retryable marker and cannot free an uncertain handoff.
  private releaseRefusals(db: Database, orgId: string): void {
    const rows = this.stores.registry.transaction(() => {
      const pending = db.all<{ id: string; attempts: number }>(
        "SELECT id,attempts FROM delivery_intents WHERE state IN ('pending','expired','rejected','cancelled') AND reason='release-refusal' LIMIT 100");
      for (const row of pending) this.stores.registry.run('DELETE FROM mail_reservations WHERE message_id=? AND org_id=?', [row.id, orgId]);
      return pending;
    });
    for (const row of rows) db.run(`UPDATE delivery_intents SET reason=CASE state
      WHEN 'rejected' THEN 'refused' WHEN 'cancelled' THEN 'withdrawal' ELSE 'definitive-refusal' END
      WHERE id=? AND attempts=? AND reason='release-refusal'`, [row.id, row.attempts]);
  }

  private claim(db: Database, envId: string): { row: LedgerRow; message: SinkMessage } | 'skipped' | undefined {
    if (db.get<{ enabled: number }>('SELECT enabled FROM send_authority WHERE id=1')?.enabled !== 1) return undefined;
    const now = this.stores.config.clock();
    const row = db.get<LedgerRow>(`SELECT i.* FROM delivery_intents i JOIN updates u ON u.id=i.update_id
      WHERE i.state='pending' AND i.reason IS NOT 'release-refusal' AND i.due_at<=? AND i.expires_at>?
      AND NOT EXISTS(SELECT 1 FROM delivery_intents older JOIN updates prior ON prior.id=older.update_id WHERE older.report_id=i.report_id
        AND older.subscription_id=i.subscription_id AND older.enrollment_epoch=i.enrollment_epoch AND prior.revision<u.revision
        AND older.state IN ('pending','dispatching','uncertain'))
      ORDER BY i.due_at,u.created_at,u.revision,i.id LIMIT 1`, [now, now]);
    if (!row) return undefined;
    const next = db.get<ApprovedUpdate>(`SELECT u.*,r.key AS report_key FROM updates u JOIN reports r ON r.id=u.report_id
      WHERE u.id=? AND u.env_id=? AND u.page_id=? AND u.released_at IS NOT NULL AND u.masked_at IS NULL AND u.public_visible=1`, [row.update_id, envId, row.page_id]);
    const subscriber = db.get<Recipient>(`SELECT s.*,g.lang,g.binding_id,g.binding_generation,g.keys_json,g.page_wide,g.incidents,g.maintenance FROM subscriptions s
      JOIN consent_generations g ON g.subscription_id=s.id AND g.generation=s.generation
      WHERE s.id=? AND s.page_id=? AND s.generation=? AND s.active=1 AND g.revoked_at IS NULL`,
    [row.subscription_id, row.page_id, row.generation]);
    const binding = this.currentBinding(envId, row);
    const page = pageFor(this.stores, envId, row.page_id);
    const address = subscriber && this.consent.address(envId, subscriber);
    if (!next || this.supersededProgress(db, next) || !binding || !page || !subscriber || !address || !this.eligible(db, next, subscriber, false)) {
      db.run("UPDATE delivery_intents SET state='cancelled',reason='consent-or-binding-changed',updated_at=? WHERE id=?", [now, row.id]);
      return 'skipped';
    }
    const view = this.snapshots.read(binding, subscriber.lang);
    const published = view.history.updates.find(
      (item) => item.key === next.report_key && item.revision === next.revision && !item.superseded,
    ) ?? view.status.notices.find(item => item.key === next.report_key && item.stage === next.stage &&
      view.currentNoticeRevisions?.[item.key] === next.revision);
    if (!published) {
      db.run("UPDATE delivery_intents SET state='cancelled',reason='copy-withdrawn',updated_at=? WHERE id=?", [now, row.id]);
      return 'skipped';
    }
    const digest = this.suppression.digest(address);
    if (this.suppression.blocked(digest)) {
      db.run("UPDATE delivery_intents SET state='suppressed',reason='suppression',updated_at=? WHERE id=?", [now, row.id]);
      return 'skipped';
    }
    if (!this.reserve(this.stores, page.scope.orgId, row.id)) {
      db.run("UPDATE delivery_intents SET state='rejected',reason='monthly-mail-limit',updated_at=? WHERE id=?", [now, row.id]);
      return 'skipped';
    }
    this.stores.registry.run(`INSERT INTO pending_mail_leases
      SELECT message_id,?,? FROM mail_reservations WHERE message_id=? AND org_id=?`,
      [envId,row.attempts,row.id,page.scope.orgId]);
    const title = subscriber.lang === 'tr' ? page.page.title_tr : page.page.title_en;
    const pageUrl = `${publicOrigin(this.stores.config, binding.hostname)}/?lang=${subscriber.lang}`;
    if (!db.run(`UPDATE delivery_intents SET state='dispatching',attempts=attempts+1,lease_until=?,suppression_digest=?,updated_at=?
      WHERE id=? AND state='pending'`, [now + LEASE, digest, now, row.id]).changes) throw new AppError(409, 'conflict', 'handoff changed');
    return { row: { ...row, attempts: row.attempts + 1, lease_until: now + LEASE }, message: {
      id: row.id, kind: 'notice', to: address, subject: `${title} · ${next.report_key}`,
      text: `${title} · ${next.report_key} · ${next.stage} · ${next.created_at}\n${published.text}\n${pageUrl}`, pageUrl,
      preferencesUrl: this.consent.managementUrl('/consent/preferences', envId, row.page_id, row.subscription_id, row.generation, row.binding_generation),
      unsubscribeUrl: this.consent.managementUrl('/consent/unsubscribe', envId, row.page_id, row.subscription_id, row.generation, row.binding_generation),
    } };
  }

  private supersededProgress(db: Database, update: ApprovedUpdate): boolean {
    return ['identified','monitoring','scheduled','active'].includes(update.stage) && Boolean(db.get(
      `SELECT id FROM updates WHERE report_id=? AND revision>? AND action='publish'
       AND public_visible=1 AND masked_at IS NULL AND released_at IS NOT NULL LIMIT 1`, [update.report_id, update.revision],
    ));
  }

  private currentBinding(envId: string, row: LedgerRow): Binding | undefined {
    const host = this.stores.registry.get<{ hostname: string }>(`SELECT hostname FROM host_bindings
      WHERE env_id=? AND page_id=? AND id=? AND generation=? AND state='active'`, [envId, row.page_id, row.binding_id, row.binding_generation]);
    const current = host && this.bindingFiles.find(host.hostname);
    return current && current.envId === envId && current.pageId === row.page_id && current.id === row.binding_id && current.generation === row.binding_generation ? current : undefined;
  }

  signature(envId: string, payload: LocalFeedback): string {
    return signHmacBase64Url(this.feedbackKey, JSON.stringify([envId, payload.id, payload.intent, payload.receipt, payload.account, payload.region, payload.kind]));
  }

  feedback(envId: string, payload: LocalFeedback, signature: string): 'matched' | 'duplicate' | 'quarantined' {
    const input = JSON.stringify([envId, payload.id, payload.intent, payload.receipt, payload.account, payload.region, payload.kind]);
    if (!this.stores.getEnvironmentInfo(envId) || ![payload.id, payload.intent, payload.receipt].every(isContractId) ||
        payload.account !== 'local-sink' || payload.region !== 'synthetic' || !['delivered','hard-bounce','soft-bounce','complaint'].includes(payload.kind) ||
        !verifyHmacBase64Url(this.feedbackKey, input, signature)) throw new AppError(403, 'auth', 'feedback verification failed');
    const db = this.stores.environment(envId);
    const now = this.stores.config.clock();
    return this.stores.registry.transaction(() => db.transaction(() => {
      const prior = db.get<{ intent_id: string; receipt: string; kind: string; disposition: string }>(
        'SELECT intent_id,receipt,kind,disposition FROM delivery_feedback WHERE id=?', [payload.id]);
      if (prior && (prior.disposition !== 'quarantined' || prior.intent_id !== payload.intent ||
          prior.receipt !== payload.receipt || prior.kind !== payload.kind)) return 'duplicate';
      const row = db.get<LedgerRow>('SELECT * FROM delivery_intents WHERE id=? AND receipt=?', [payload.intent, payload.receipt]);
      const outcome = row?.suppression_digest ? 'matched' : 'quarantined';
      if (prior && !row?.suppression_digest) return 'duplicate';
      if (prior) db.run('UPDATE delivery_feedback SET disposition=? WHERE id=?', [outcome, payload.id]);
      else db.run('INSERT INTO delivery_feedback VALUES (?,?,?,?,?,?)', [payload.id, payload.intent, payload.receipt, payload.kind, now, outcome]);
      if (row?.suppression_digest) this.applyFeedback(db, envId, row, payload.id, payload.kind, now);
      return outcome;
    }));
  }

  private applyFeedback(db: Database, envId: string, row: LedgerRow, id: string, kind: LocalFeedback['kind'], now: number) {
    const blocked = this.suppression.record(row.suppression_digest!, kind, id, now);
    if (blocked) db.run("UPDATE delivery_intents SET state='suppressed',reason=?,updated_at=? WHERE id=?", [kind, now, row.id]);
    else if (kind === 'delivered') db.run("UPDATE delivery_intents SET state='delivered',updated_at=? WHERE id=? AND state='submitted'", [now, row.id]);
    this.audit.record({ scope: { envId, pageId: row.page_id }, actor: { type: 'system', id: 'local-feedback' }, action: 'delivery.feedback',
      targetType: 'intent', targetId: row.id, outcome: 'allowed', detail: { kind, disposition: 'matched' } });
  }

  private reconcileFeedback(db: Database, envId: string, intentId: string, receipt: string): void {
    const row = db.get<LedgerRow>('SELECT * FROM delivery_intents WHERE id=? AND receipt=?', [intentId, receipt]);
    if (!row?.suppression_digest) return;
    for (const event of db.all<{ id: string; kind: LocalFeedback['kind']; received_at: number }>(`
      SELECT id,kind,received_at FROM delivery_feedback WHERE intent_id=? AND receipt=? AND disposition='quarantined'
      ORDER BY received_at,id`, [intentId, receipt])) {
      this.applyFeedback(db, envId, row, event.id, event.kind, event.received_at);
      db.run("UPDATE delivery_feedback SET disposition='matched' WHERE id=?", [event.id]);
    }
  }

}

function retryState(due:number,expires:number){return due<expires?'pending':'expired';}
function retryAt(now:number,delay:number,retryAfter?:number) {
  return Math.max(now+delay+randomInt(Math.floor(delay/5)+1),Number.isSafeInteger(retryAfter)?retryAfter!:0);
}
