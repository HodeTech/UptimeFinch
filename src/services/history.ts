import { randomUUID } from 'node:crypto';
import type { Database } from '../db/database.ts';
import type { StoreManager } from '../db/stores.ts';
import { computePeriodMetrics, formatPercentOf } from '../domain/m1/metrics.ts';
import type { RawState } from '../domain/m1/types.ts';
import { DAY_MS, formatUtc, parseUtc, utcMonthBounds } from '../domain/time.ts';
import type { AuditService } from './audit.ts';
import type { PublicUpdateRow } from './editorial.ts';
import { pageScope, requestProjection, type PageRow } from './registry.ts';

export interface HistoryWindow {
  componentKey: string;
  period: string;
  state: RawState;
  expected?: number;
  unknown?: number;
  hasGaps: boolean;
  partial: boolean;
  provisional: boolean;
  corrected: boolean;
  amendedAt?: string;
  coverage?: string;
  availability?: string;
  success?: string;
  degraded?: number;
  validVotes?: string;
  insufficientTraffic?: boolean;
}

export interface HistoricalUpdate {
  key: string;
  revision: number;
  correctionOf: number | null;
  translationRevision?: number;
  superseded: boolean;
  stage: string;
  keys: string[];
  text: string;
  lang: 'en' | 'tr';
  published: string;
  begins?: string;
  ends?: string;
}

export interface PageHistory {
  windows: HistoryWindow[];
  updates: HistoricalUpdate[];
}

interface WindowRow {
  componentKey: string;
  label_en: string;
  label_tr: string;
  period: string;
  down: number;
  degraded: number;
  operational: number;
  unknown: number;
  revision: number;
  attempts: number;
  completed: number;
  votes: number;
  probes: number;
  traffic: number;
  amended: number | null;
}

export function publicHistory(db: Database, page: PageRow, lang: 'en' | 'tr', now: number): PageHistory {
  if (db.get('SELECT 1 FROM restore_public_holds WHERE page_id=? AND reviewed_at IS NULL', [page.id])) return { windows: [], updates: [] };
  const start = Math.floor(now / DAY_MS) * DAY_MS - 89 * DAY_MS;
  const granularity = page.numeric_granularity ?? 'day';
  const rows = db.all<WindowRow>(`SELECT p.public_key AS componentKey,p.label_en,p.label_tr,
    substr(m.day,1,?) AS period,SUM(m.down) AS down,SUM(m.degraded) AS degraded,SUM(m.operational) AS operational,
    SUM(m.valid_votes) AS votes,SUM(m.probe_minutes) AS probes,MAX(EXISTS(
      SELECT 1 FROM series_registrations s WHERE s.component_id=m.component_id AND s.kind='traffic'
      AND s.from_slot<(unixepoch(m.day)+86400)*1000 AND (s.to_slot IS NULL OR s.to_slot>unixepoch(m.day)*1000)
    )) AS traffic,SUM(m.unknown) AS unknown,SUM(m.corrected) AS revision,SUM(m.attempts) AS attempts,SUM(m.completed) AS completed,MAX(m.amended_at) AS amended
    FROM page_items p JOIN day_rollups m ON m.component_id=p.component_id
    WHERE p.env_id=? AND p.page_id=? AND p.active=1 AND (p.visible_until IS NULL OR p.visible_until>?) AND m.day>=?
    GROUP BY p.id,period ORDER BY period DESC,p.sort_order,p.public_key`,
  [granularity === 'month' ? 7 : 10, page.env_id, page.id, now, formatUtc(start).slice(0, 10)]);
  const visible = new Set(db.all<{ public_key: string }>(`SELECT public_key FROM page_items WHERE env_id=? AND page_id=? AND active=1
    AND (visible_until IS NULL OR visible_until>?)`, [page.env_id, page.id, now]).map(({ public_key }) => public_key));
  const published = db.all<PublicUpdateRow>(`WITH recent AS (
    SELECT rowid AS rid,report_id,revision FROM updates WHERE env_id=? AND page_id=? AND public_visible=1
    AND masked_at IS NULL AND created_at>=? AND action<>'translate' ORDER BY created_at DESC,rowid DESC LIMIT 300
  ) SELECT u.*, r.key AS report_key FROM updates u JOIN reports r ON r.id=u.report_id
    WHERE u.rowid IN (SELECT rid FROM recent UNION ALL SELECT (
      SELECT t.rowid FROM updates t WHERE t.report_id=c.report_id AND t.source_revision=c.revision AND t.action='translate'
      AND t.lang=? AND t.masked_at IS NULL AND t.public_visible=1 ORDER BY t.revision DESC LIMIT 1
    ) FROM recent c) ORDER BY u.created_at DESC,u.rowid DESC`,
  [page.env_id, page.id, formatUtc(start), lang]);
  const translated = new Map<string, PublicUpdateRow>();
  const superseded = new Set(published.filter((item) => item.action === 'correct').map((item) => `${item.report_key}:${item.source_revision}`));
  for (const item of published) {
    const index = `${item.logical_event_id}:${item.source_revision}`;
    if (item.action === 'translate' && item.lang === lang && !translated.has(index)) translated.set(index, item);
  }
  return {
    windows: rows.map((row) => {
      const metrics = computePeriodMetrics({ D: row.down, G: row.degraded, H: row.operational, U: row.unknown });
      const allowed = page.numeric_public_approved === 1;
      const periodStart = parseUtc(`${row.period}${granularity === 'month' ? '-01' : ''}T00:00:00Z`);
      const periodEnd = granularity === 'month'
        ? utcMonthBounds(Number(row.period.slice(0, 4)), Number(row.period.slice(5, 7)) - 1).end : periodStart + DAY_MS;
      return {
        componentKey: row.componentKey, period: row.period,
        state: row.down > 0 ? 'down' : row.degraded > 0 ? 'degraded' : row.operational > 0 ? 'operational' : 'unknown',
        expected: allowed ? metrics.E : undefined, unknown: allowed ? row.unknown : undefined,
        hasGaps: row.unknown > 0, partial: now < periodEnd || metrics.E !== (periodEnd - periodStart) / 60_000,
        provisional: now < periodEnd + DAY_MS, corrected: row.revision > 0,
        amendedAt: row.amended === null ? undefined : formatUtc(Math.floor(row.amended / 1_000) * 1_000),
        degraded: allowed && metrics.E >= 20 ? metrics.G : undefined,
        validVotes: allowed && row.probes >= 20 ? formatPercentOf(row.votes, 2 * row.probes) : undefined,
        insufficientTraffic: allowed && row.traffic > 0 && row.attempts < 20 ? true : undefined,
        availability: allowed && metrics.K >= 20 ? metrics.observedAvailabilityDisplay : undefined,
        coverage: allowed && metrics.E >= 20 ? metrics.coverageDisplay ?? undefined : undefined,
        success: allowed && row.attempts >= 20 ? formatPercentOf(row.completed, row.attempts) : undefined,
      };
    }),
    updates: published.flatMap((item) => {
      if (item.action === 'translate') return [];
      const keys = JSON.parse(item.keys_json) as string[];
      if (keys.some((key) => !visible.has(key))) return [];
      const copy = translated.get(`${item.logical_event_id}:${item.revision}`) ?? item;
      return [{
        key: item.report_key, revision: item.revision, correctionOf: item.action === 'correct' ? item.source_revision : null,
        translationRevision: copy.action === 'translate' ? copy.revision : undefined, stage: item.stage,
        superseded: superseded.has(`${item.report_key}:${item.revision}`),
        keys, text: copy.text, lang: copy.lang, published: item.created_at,
        begins: item.begins_at ?? undefined, ends: item.ends_at ?? undefined,
      }];
    }),
  };
}

export class MaintenanceClock {
  constructor(private readonly stores: StoreManager, private readonly audit: AuditService) {}

  run(envId: string): void {
    const environment = this.stores.getActiveEnvironmentInfo(envId);
    if (!environment) return;
    const db = this.stores.environment(envId);
    const now = Math.floor(this.stores.config.clock() / 1000) * 1000;
    const at = formatUtc(now);
    db.transaction(() => {
      const schedules = db.all<PublicUpdateRow & { report_id: string; page_id: string; author_id: string; notify: number }>(
        `SELECT u.*,r.key AS report_key FROM reports r JOIN updates u ON r.id=u.report_id
        WHERE r.env_id=? AND r.kind='maintenance' AND r.status='open' AND r.current_stage IN ('scheduled','active')
        AND u.public_visible=1 AND u.masked_at IS NULL AND u.action<>'translate' AND u.logical_event_id=(
          SELECT logical_event_id FROM updates WHERE report_id=r.id AND action='publish' ORDER BY revision DESC LIMIT 1
        ) AND u.revision=(SELECT MAX(v.revision) FROM updates v WHERE v.report_id=r.id AND v.logical_event_id=u.logical_event_id AND v.action<>'translate')
        AND ((r.current_stage='scheduled' AND u.begins_at<=?) OR (r.current_stage='active' AND u.ends_at<=?))
        ORDER BY u.begins_at LIMIT 30`, [envId, at, at],
      );
      for (const item of schedules) {
        if (!item.ends_at || !item.begins_at) continue;
        const stage = parseUtc(item.ends_at) <= now ? 'awaiting-verification' : 'active';
        const next = stage === 'active' ? item.ends_at : formatUtc(now + 30 * 60_000);
        const revision = db.get<{ revision: number }>('SELECT MAX(revision) AS revision FROM updates WHERE report_id=?', [item.report_id])!.revision + 1;
        const scope = pageScope(environment, item.page_id);
        const id = `maintenance-${randomUUID()}`;
        // Only a publisher-approved schedule can preauthorize the exact start.
        // An overdue scheduler never sends an obsolete start. New stages require fresh translations.
        const notify = stage === 'active' && item.notify === 1;
        const override = item.until_at !== null && parseUtc(item.until_at) > now;
        db.run(`INSERT INTO updates (id,env_id,page_id,report_id,revision,logical_event_id,command_id,action,stage,keys_json,lang,text,notify,
          reason,next_at,begins_at,ends_at,author_id,created_at,public_visible,approved_scope_json,impact,until_at,source_revision)
          VALUES (?,?,?,?,?,?,?,'publish',?,?,?,?,?,'maintenance',?,?,?,?,?,1,?,?,?,?)`,
        [id, envId, item.page_id, item.report_id, revision, id, id, stage, item.keys_json, item.lang, item.text, Number(notify),
          next, item.begins_at, item.ends_at, 'system-maintenance', at, JSON.stringify(scope),
          override ? item.impact : null, override ? item.until_at : null, item.revision]);
        db.run('UPDATE reports SET current_stage=?,updated_at=? WHERE id=?', [stage, at, item.report_id]);
        db.run('UPDATE pages SET editorial_version=editorial_version+1 WHERE id=?', [item.page_id]);
        requestProjection(this.stores, scope, 'maintenance-clock');
        this.audit.record({ scope, actor: { type: 'system', id: 'maintenance-clock' }, action: 'maintenance.transition',
          targetType: 'report', targetId: item.report_id, outcome: 'allowed', detail: { stage, revision, notify } });
      }
    });
  }
}
