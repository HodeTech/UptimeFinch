import { randomUUID } from 'node:crypto';
import { compareIdentifiers } from '../domain/identifiers.ts';
import { isContractId, validateEditorialCommandV1, type ValidatedEditorialCommandV1 } from '../domain/contracts.ts';
import { hasFreshRecovery, overrideExpiryAt } from '../domain/m1/expiry.ts';
import { formatUtc, parseUtc } from '../domain/time.ts';
import { sha256Hex } from '../lib/crypto.ts';
import { AppError } from '../lib/errors.ts';
import type { Database } from '../db/database.ts';
import type { StoreManager } from '../db/stores.ts';
import type { AuditService } from './audit.ts';
import { pageFor, requestProjection, type PageScope } from './registry.ts';
import type { StaffAccess, StaffSession } from './staff.ts';
import type { SnapshotFiles } from './snapshots.ts';

export interface EditorialReceipt {
  report: string;
  revision: number;
  editorialVersion: number;
  projection: 'private' | 'pending';
}

export interface PublicUpdateRow {
  report_key: string;
  revision: number;
  logical_event_id: string;
  action: 'publish' | 'correct' | 'translate';
  stage: string;
  keys_json: string;
  lang: 'en' | 'tr';
  text: string;
  created_at: string;
  next_at: string | null;
  begins_at: string | null;
  ends_at: string | null;
  impact: 'down' | 'degraded' | 'operational' | 'unknown' | null;
  until_at: string | null;
  source_revision: number | null;
  masked_at?: string | null;
}

interface ReportRow {
  id: string;
  kind: 'incident' | 'maintenance';
  current_stage: string | null;
  closed_at: string | null;
}

const TERMINAL = new Set(['resolved', 'completed', 'cancelled']);
const MAINTENANCE = new Set(['scheduled', 'active', 'awaiting-verification', 'completed', 'cancelled']);
const TRANSITIONS: Record<string, readonly string[]> = {
  investigating: ['investigating', 'identified', 'monitoring'],
  identified: ['identified', 'monitoring'],
  monitoring: ['monitoring', 'resolved', 'investigating'],
  resolved: ['investigating'],
  scheduled: ['scheduled', 'active', 'cancelled'],
  active: ['active', 'awaiting-verification'],
  'awaiting-verification': ['awaiting-verification', 'completed'],
};

function timestamp(value: number | undefined | null): string | null {
  return value == null ? null : formatUtc(value);
}

function stableKeys(keys: readonly string[]): string {
  return JSON.stringify([...keys].sort(compareIdentifiers));
}

export function reviewedSource(db: Database, envId: string, pageId: string, reportId: string,
  command: ValidatedEditorialCommandV1): PublicUpdateRow | undefined {
  let source: PublicUpdateRow | undefined;
  if (command.sourceRevision !== undefined) {
    source = db.get<PublicUpdateRow>(`SELECT u.*, r.key AS report_key FROM updates u JOIN reports r ON r.id = u.report_id
      WHERE r.env_id = ? AND r.page_id = ? AND r.id = ? AND u.revision = ? AND u.public_visible = 1 AND u.masked_at IS NULL AND u.action <> 'translate'`,
    [envId, pageId, reportId, command.sourceRevision]);
    const newest = source && db.get<{ revision: number }>(`SELECT MAX(revision) AS revision FROM updates
      WHERE report_id = ? AND logical_event_id = ? AND public_visible = 1 AND action <> 'translate'`,
    [reportId, source.logical_event_id]);
    if (!source || source.stage !== command.stage || newest?.revision !== source.revision) {
      throw new AppError(412, 'version', 'reload the source revision');
    }
    if (command.action === 'translate' && (source.lang === command.lang ||
        stableKeys(JSON.parse(source.keys_json) as string[]) !== stableKeys(command.keys) || source.next_at !== timestamp(command.nextAt) ||
        source.impact !== (command.impact ?? null) || source.until_at !== timestamp(command.untilAt) ||
        source.begins_at !== timestamp(command.beginsAt) || source.ends_at !== timestamp(command.endsAt))) {
      throw new AppError(422, 'invalid', 'translation must preserve the approved audience and timing');
    }
  }
  if (command.action === 'correct' && source && !command.notify && db.get(`SELECT 1 FROM updates u
    WHERE u.report_id=? AND u.revision=? AND u.notify=1 AND (u.delivery_planned_at IS NULL OR EXISTS (
      SELECT 1 FROM delivery_intents i WHERE i.update_id=u.id AND i.state IN ('pending','dispatching','uncertain')
    ))`, [reportId, source.revision])) {
    throw new AppError(409, 'conflict', 'wait for the approved notice or explicitly notify the correction');
  }
  if (command.action === 'correct' && source && !command.notify &&
      (source.next_at !== timestamp(command.nextAt) || stableKeys(JSON.parse(source.keys_json) as string[]) !== stableKeys(command.keys) ||
       source.impact !== (command.impact ?? null) || source.until_at !== timestamp(command.untilAt) ||
       source.begins_at !== timestamp(command.beginsAt) || source.ends_at !== timestamp(command.endsAt))) {
    throw new AppError(422, 'invalid', 'confirm a corrective notice for the material change');
  }
  if (command.action === 'correct' && MAINTENANCE.has(command.stage) && source &&
      (source.begins_at !== timestamp(command.beginsAt) || source.ends_at !== timestamp(command.endsAt))) {
    throw new AppError(409, 'conflict', 'use an approved schedule or extension to change the interval', {
      detail: { field: 'interval' },
    });
  }
  return source;
}

function validatePublication(command: ValidatedEditorialCommandV1, report: ReportRow | undefined, now: number) {
  const stage = command.stage;
  const stageBefore = report?.current_stage;
  if (command.nextAt !== null && command.nextAt <= now) {
    throw new AppError(422, 'invalid', 'next update must be in the future');
  }
  if (command.untilAt !== undefined) {
    try {
      overrideExpiryAt(now, command.untilAt);
    } catch {
      throw new AppError(422, 'invalid', 'reported impact expiry must be within one hour');
    }
    if (command.impact === 'operational' || (command.reason === 'uncertain-impact' && command.impact === 'down')) {
      throw new AppError(422, 'invalid', 'reported impact must reflect verified disruption or uncertainty');
    }
  }
  if (command.reason === 'uncertain-impact' && stage !== 'investigating') {
    throw new AppError(422, 'invalid', 'uncertain impact must remain under investigation');
  }
  if (command.action !== 'publish') return;
  if ((!stageBefore && stage !== 'investigating' && stage !== 'scheduled') ||
      (stageBefore && !TRANSITIONS[stageBefore]?.includes(stage))) {
    throw new AppError(409, 'conflict', 'editorial stage cannot follow the current stage');
  }
  if (report?.kind === 'maintenance' && report.closed_at !== null) {
    throw new AppError(409, 'conflict', 'use a new report for a separate maintenance window');
  }
  if (stageBefore === 'resolved' && (report?.closed_at == null || now - parseUtc(report.closed_at) > 30 * 60_000)) {
    throw new AppError(409, 'conflict', 'open a separate report for a new incident');
  }
  if (stage === 'scheduled' && command.beginsAt !== undefined && command.beginsAt <= now) {
    throw new AppError(422, 'invalid', 'schedule maintenance before it begins');
  }
}

function countEditorialAttempt(db: Database, pageId: string, actor: string, now: number): void {
  db.transaction(() => {
    db.run('DELETE FROM editorial_attempts WHERE attempted_at<=?', [now - 60_000]);
    const window = db.get<{ oldest: number; n: number }>(`SELECT MIN(attempted_at) AS oldest,COUNT(*) AS n
      FROM editorial_attempts WHERE page_id=? AND actor_id=?`, [pageId, actor]);
    if (window && window.n >= 30) {
      throw new AppError(429, 'throttled', 'editorial rate exceeded', {
        retryAfterSeconds: Math.max(1, Math.ceil((window.oldest + 60_000 - now) / 1_000)),
      });
    }
    db.run('INSERT INTO editorial_attempts VALUES (?,?,?)', [pageId, actor, now]);
  });
}

const latestMasked = `(
  SELECT masked_at FROM updates WHERE report_id=reports.id AND public_visible=1 AND action<>'translate'
  AND logical_event_id=(SELECT logical_event_id FROM updates WHERE report_id=reports.id AND action='publish' ORDER BY revision DESC LIMIT 1)
  ORDER BY revision DESC LIMIT 1
) IS NOT NULL`;

export function closeMaskedReports(db: Database, pageId: string, at: string): void {
  db.run(`UPDATE reports SET status='closed',closed_at=?,updated_at=?
    WHERE page_id=? AND status='open' AND ${latestMasked}`, [at, at, pageId]);
}

export class Editorial {
  constructor(private readonly stores: StoreManager, private readonly staff: Pick<StaffAccess, "requireFresh" | "requireGrant">, private readonly audit: AuditService,
    private readonly files: SnapshotFiles) {}

  mask(session: StaffSession, scope: PageScope, reportKey: string, revision: number, reason: string): void {
    if (!isContractId(reportKey) || !Number.isSafeInteger(revision) || revision < 1 || !isContractId(reason)) {
      throw new AppError(422, 'invalid', 'provide a report, revision and opaque review reason');
    }
    this.stores.registry.transaction(() => {
      const target = pageFor(this.stores, scope.envId, scope.pageId);
      if (!target || target.scope.orgId !== scope.orgId || target.scope.productId !== scope.productId) {
        throw new AppError(403, 'scope', 'page unavailable');
      }
      this.staff.requireFresh(session);
      this.staff.requireGrant(session, scope, ['privacy_reviewer']);
      const db = this.stores.environment(scope.envId);
      db.transaction(() => {
        const row = db.get<{ id: string; report_id: string; action: string; source_revision: number | null }>(`SELECT u.id,u.report_id,u.action,u.source_revision FROM updates u JOIN reports r ON r.id=u.report_id
          WHERE r.key=? AND u.page_id=? AND u.env_id=? AND u.revision=? AND u.public_visible=1`, [reportKey, scope.pageId, scope.envId, revision]);
        if (!row) throw new AppError(404, 'missing', 'public revision unavailable');
        const root = row.action === 'translate' ? row.source_revision ?? revision : revision;
        const at = formatUtc(Math.floor(this.stores.config.clock() / 1_000) * 1_000);
        const affected = db.all<{ revision: number }>(`WITH RECURSIVE descendants(revision) AS (
          SELECT ? UNION SELECT u.revision FROM updates u JOIN descendants d ON u.source_revision=d.revision
          WHERE u.report_id=? AND u.public_visible=1
        ) UPDATE updates SET masked_at=COALESCE(masked_at,?) WHERE report_id=? AND revision IN descendants RETURNING revision`,
        [root, row.report_id, at, row.report_id]);
        closeMaskedReports(db, scope.pageId, at);
        db.run('UPDATE pages SET editorial_version=editorial_version+1 WHERE id=?', [scope.pageId]);
        requestProjection(this.stores, scope, 'privacy-mask');
        this.audit.record({ scope, actor: { type: 'staff', id: session.userId }, action: 'editorial.mask', targetType: 'update',
          targetId: row.id, outcome: 'allowed', detail: { revision, reason } });
        this.files.maskRevisions(scope, reportKey, affected.map((entry) => entry.revision));
      });
    });
  }

  verifyRecovery(session: StaffSession, scope: PageScope, reportKey: string, reference: string, expectedRevision?: number): void {
    if (!isContractId(reference) || !isContractId(reportKey)) throw new AppError(422, 'invalid', 'provide an opaque verification reference');
    const db = this.stores.environment(scope.envId);
    this.stores.registry.transaction(() => {
      const target = pageFor(this.stores, scope.envId, scope.pageId);
      if (!target || target.scope.orgId !== scope.orgId || target.scope.productId !== scope.productId) {
        throw new AppError(403, 'scope', 'page unavailable');
      }
      this.staff.requireGrant(session, scope, ['responder']);
      db.transaction(() => {
        const previous = db.get<{ id: string; revision: number; keys_json: string; stage: string }>(`SELECT r.id,u.revision,u.keys_json,u.stage
          FROM reports r JOIN updates u ON u.report_id = r.id WHERE r.env_id = ? AND r.page_id = ? AND r.key = ?
          AND u.logical_event_id = (SELECT logical_event_id FROM updates WHERE report_id = r.id AND action = 'publish' ORDER BY revision DESC LIMIT 1)
          AND u.public_visible = 1 AND u.action <> 'translate' ORDER BY u.revision DESC LIMIT 1`, [scope.envId, scope.pageId, reportKey]);
        if (!previous || (expectedRevision !== undefined && previous.revision !== expectedRevision) || !['monitoring', 'awaiting-verification'].includes(previous.stage)) {
          throw new AppError(409, 'conflict', 'the active report is not ready for recovery verification');
        }
        const now = Math.floor(this.stores.config.clock() / 1_000) * 1_000;
        const keys = JSON.parse(previous.keys_json) as string[];
        const method = this.checkRecoveryState(scope, keys, now);
        db.run(`INSERT OR REPLACE INTO recovery_verifications VALUES (?,?,?,?,?,?,?)`, [previous.id, previous.revision,
          stableKeys(keys), session.userId, formatUtc(now), method, reference]);
        this.audit.record({ scope, actor: { type: 'staff', id: session.userId }, action: 'report.recovery-verified',
          targetType: 'report', targetId: previous.id, outcome: 'allowed', detail: { revision: previous.revision, reference } });
      });
    });
  }

  private checkRecoveryState(scope: PageScope, keys: string[], now: number): 'manual' | 'measurement' {
    const db = this.stores.environment(scope.envId);
    const items = keys.map((key) => db.get<{ kind: string; state: string | null; last_at: number | null; clean_streak: number | null; watermark: number | null }>(`
      SELECT c.kind,d.state,d.last_at,d.clean_streak,d.watermark FROM page_items p JOIN components c ON c.id = p.component_id
      LEFT JOIN component_display d ON d.component_id = c.id WHERE p.env_id = ? AND p.page_id = ? AND p.public_key = ?
      AND p.active = 1 AND c.active = 1 AND (p.visible_until IS NULL OR p.visible_until>?)`, [scope.envId, scope.pageId, key, now]));
    if (items.some((item) => !item || (item.kind === 'measured' && !hasFreshRecovery(item, now)))) {
      throw new AppError(409, 'conflict', 'fresh qualifying recovery evidence required');
    }
    return items.every((item) => item?.kind === 'manual') ? 'manual' : 'measurement';
  }

  submit(input: { session: StaffSession; envId: string; pageId: string; expected: number; intent: string; body: unknown }): EditorialReceipt {
    const { session, envId, pageId, expected, intent } = input;
    const actor = { type: 'staff' as const, id: session.userId };
    let authorizedScope: PageScope | undefined;
    try {
      return this.stores.registry.transaction(() => {
        const target = pageFor(this.stores, envId, pageId);
        if (!target) throw new AppError(403, 'scope', 'access denied for this page');
        const { scope } = target;
        authorizedScope = scope;
        const editor = this.staff.requireGrant(session, scope, ['responder', 'communications_owner']);
        const db = this.stores.environment(envId);
        countEditorialAttempt(db, pageId, session.userId, this.stores.config.clock());
        if (!isContractId(intent) || !Number.isSafeInteger(expected) || expected < 0) {
          throw new AppError(422, 'invalid', 'editorial intent and version required');
        }
        const command = validateEditorialCommandV1(input.body);
        const digest = sha256Hex(JSON.stringify(command));
        const grant = command.action === 'draft' ? editor : this.staff.requireGrant(session, scope, ['communications_owner']);
        return db.transaction(() => {
          const prior = db.get<{ actor_id: string; payload_digest: string; response_json: string }>(
            'SELECT actor_id, payload_digest, response_json FROM editorial_commands WHERE env_id = ? AND page_id = ? AND command_id = ?',
            [envId, pageId, intent],
          );
          if (prior) {
            if (prior.actor_id !== session.userId || prior.payload_digest !== digest) {
              throw new AppError(409, 'conflict', 'editorial intent already used');
            }
            return JSON.parse(prior.response_json) as EditorialReceipt;
          }
          if (db.run('UPDATE pages SET editorial_version = editorial_version + 1 WHERE env_id = ? AND id = ? AND active = 1 AND editorial_version = ?',
            [envId, pageId, expected]).changes !== 1) {
            throw new AppError(412, 'version', 'page changed since preview');
          }
          const allowedKeys = new Set(db.all<{ public_key: string }>(`SELECT p.public_key FROM page_items p
            JOIN components c ON p.component_id = c.id AND p.env_id = c.env_id
            WHERE p.env_id = ? AND p.page_id = ? AND p.active = 1 AND c.active = 1 AND (p.visible_until IS NULL OR p.visible_until > ?)`,
          [envId, pageId, this.stores.config.clock()]).map((item) => item.public_key));
          if (command.keys.some((key) => !allowedKeys.has(key))) {
            throw new AppError(422, 'invalid', 'select active page components');
          }
          const now = Math.floor(this.stores.config.clock() / 1000) * 1000;
          const at = formatUtc(now);
          const report = db.get<ReportRow>('SELECT * FROM reports WHERE env_id = ? AND page_id = ? AND key = ?',
            [envId, pageId, command.report]);
          const kind = MAINTENANCE.has(command.stage) ? 'maintenance' : 'incident';
          if (report && report.kind !== kind) throw new AppError(409, 'conflict', 'report has a different type');
          if (kind === 'maintenance' && command.beginsAt === undefined) {
            throw new AppError(422, 'invalid', 'maintenance requires a time range');
          }
          if (kind === 'incident' && command.beginsAt !== undefined) {
            throw new AppError(422, 'invalid', 'incident cannot carry a maintenance interval');
          }
          const source = reviewedSource(db, envId, pageId, report?.id ?? '', command);
          if (command.action === 'correct' && command.notify && command.nextAt !== null && command.nextAt <= now)
            throw new AppError(422, 'invalid', 'next update must be in the future');
          if (command.action === 'publish') {
            if (report && db.get(`SELECT 1 FROM reports WHERE id=? AND ${latestMasked}`, [report.id]))
              throw new AppError(409, 'conflict', 'start a new report after a privacy withdrawal');
            validatePublication(command, report, now);
            if (kind === 'maintenance') {
              const previousInterval = report && db.get<{ begins_at: string | null; ends_at: string | null }>(`SELECT begins_at,ends_at FROM updates
                WHERE report_id=? AND public_visible=1 AND action<>'translate' AND logical_event_id=(
                  SELECT logical_event_id FROM updates WHERE report_id=? AND action='publish' ORDER BY revision DESC LIMIT 1
                ) ORDER BY revision DESC LIMIT 1`, [report.id, report.id]);
              if (command.stage === 'awaiting-verification' || (command.stage === 'active' && report?.current_stage !== 'active')) {
                throw new AppError(409, 'conflict', 'maintenance clock controls start and end');
              }
              if ((command.stage === 'cancelled' || (command.stage === 'scheduled' && report?.current_stage === 'scheduled')) &&
                  (!previousInterval?.begins_at || now >= parseUtc(previousInterval.begins_at))) {
                throw new AppError(409, 'conflict', 'maintenance already began');
              }
              if (command.stage === 'active' && (!previousInterval || previousInterval.begins_at !== timestamp(command.beginsAt) ||
                !previousInterval.ends_at || now >= parseUtc(previousInterval.ends_at) || (command.endsAt ?? 0) <= now)) {
                throw new AppError(409, 'conflict', 'amend active work before the approved end');
              }
            }
            if (report && (command.stage === 'resolved' || command.stage === 'completed' || report.current_stage === 'resolved')) {
              const previous = db.get<{ revision: number; keys_json: string }>(`SELECT revision,keys_json FROM updates
                WHERE report_id = ? AND public_visible = 1 AND action <> 'translate' AND logical_event_id = (
                  SELECT logical_event_id FROM updates WHERE report_id = ? AND action = 'publish' ORDER BY revision DESC LIMIT 1
                ) ORDER BY revision DESC LIMIT 1`, [report.id, report.id]);
              if (!previous || stableKeys(JSON.parse(previous.keys_json) as string[]) !== stableKeys(command.keys)) {
                throw new AppError(409, 'conflict', 'verify or reopen the same affected scope');
              }
              if (report.current_stage !== 'resolved') {
                const evidence = db.get<{ responder_id: string; verified_at: string }>(`SELECT responder_id, verified_at FROM recovery_verifications
                  WHERE report_id = ? AND source_revision = ? AND keys_json = ?`, [report.id, previous.revision, stableKeys(command.keys)]);
                if (!evidence || evidence.responder_id === session.userId || now - parseUtc(evidence.verified_at) >= 30 * 60_000) {
                  throw new AppError(409, 'conflict', 'current independent responder verification required');
                }
                this.checkRecoveryState(scope, command.keys, now);
              }
            }
          }
          if (command.action === 'correct' && command.impact !== undefined && command.untilAt !== undefined &&
              (source?.impact !== command.impact || source.until_at !== timestamp(command.untilAt))) {
            validatePublication({ ...command, nextAt: null }, report, now);
          }
          const reportId = report?.id ?? `report-${randomUUID()}`;
          if (!report) {
            db.run('INSERT INTO reports (id, env_id, page_id, key, kind, created_at, updated_at) VALUES (?,?,?,?,?,?,?)',
              [reportId, envId, pageId, command.report, kind, at, at]);
          }
          if (command.action === 'publish') {
            const active = !TERMINAL.has(command.stage);
            const count = db.get<{ count: number }>(`SELECT COUNT(*) AS count FROM reports
              WHERE env_id = ? AND page_id = ? AND id <> ? AND status = 'open' AND current_stage IS NOT NULL`,
            [envId, pageId, reportId])?.count ?? 0;
            if (active && count >= 20) throw new AppError(409, 'conflict', 'page already has 20 active reports');
            db.run('UPDATE reports SET current_stage = ?, status = ?, updated_at = ?, closed_at = ? WHERE id = ?',
              [command.stage, active ? 'open' : 'closed', at, active ? null : at, reportId]);
          }
          const revision = (db.get<{ revision: number }>('SELECT COALESCE(MAX(revision), 0) AS revision FROM updates WHERE report_id = ?', [reportId])?.revision ?? 0) + 1;
          const visible = command.action !== 'draft';
          db.run(`INSERT INTO updates (id,env_id,page_id,report_id,revision,logical_event_id,command_id,action,stage,
            keys_json,lang,text,notify,reason,next_at,begins_at,ends_at,impact,until_at,source_revision,author_id,created_at,
            public_visible,approved_scope_json,authoritative_grant_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, [
            `update-${randomUUID()}`, envId, pageId, reportId, revision, source?.logical_event_id ?? `public-${randomUUID()}`,
            intent, command.action, command.stage, JSON.stringify(command.keys), command.lang, command.text, Number(command.notify),
            command.reason, timestamp(command.nextAt), timestamp(command.beginsAt), timestamp(command.endsAt),
            command.impact ?? null, timestamp(command.untilAt), command.sourceRevision ?? null, session.userId, at, Number(visible),
            visible ? JSON.stringify(scope) : null, grant.id,
          ]);
          if (visible) requestProjection(this.stores, scope, 'editorial');
          this.audit.record({ scope, actor, action: `editorial.${command.action}`, targetType: 'report', targetId: reportId,
            outcome: 'allowed', detail: { revision, intent, notify: command.notify } });
          const receipt = { report: command.report, revision, editorialVersion: expected + 1, projection: visible ? 'pending' : 'private' } as const;
          db.run('INSERT INTO editorial_commands VALUES (?,?,?,?,?,?,?)',
            [envId, pageId, intent, session.userId, digest, JSON.stringify(receipt), at]);
          return receipt;
        });
      });
    } catch (error) {
      this.audit.record({ scope: authorizedScope ?? {}, actor, action: 'editorial.submit', targetType: 'page',
        targetId: authorizedScope?.pageId ?? 'unresolved', outcome: 'denied', detail: { code: error instanceof AppError ? error.code : 'invalid' } },
      'registry');
      throw error;
    }
  }
}
