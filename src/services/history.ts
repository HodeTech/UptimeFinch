import { randomUUID } from 'node:crypto';
import type { Database } from '../db/database.ts';
import type { StoreManager } from '../db/stores.ts';
import { computePeriodMetrics, formatPercentOf } from '../domain/m1/metrics.ts';
import type { RawState } from '../domain/m1/types.ts';
import { DAY_MS, formatUtc, parseUtc } from '../domain/time.ts';
import type { AuditService } from './audit.ts';
import type { PublicUpdateRow } from './editorial.ts';
import { pageScope, requestProjection, type PageRow } from './registry.ts';

export interface HistoryWindow {
  componentKey: string;
  label: string;
  period: string;
  state: RawState;
  expected: number;
  unknown: number;
  corrected: boolean;
  coverage?: string;
  availability?: string;
  success?: string;
}

export interface HistoricalUpdate {
  key: string;
  revision: number;
  correctionOf: number | null;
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
}

export function publicHistory(db: Database, page: PageRow, lang: 'en' | 'tr', now: number): PageHistory {
  const start = Math.floor(now / DAY_MS) * DAY_MS - 89 * DAY_MS;
  const granularity = page.numeric_granularity ?? 'day';
  const rows = db.all<WindowRow>(`SELECT p.public_key AS componentKey,p.label_en,p.label_tr,
    strftime(?,m.slot/1000,'unixepoch') AS period, SUM(m.state='down') AS down, SUM(m.state='degraded') AS degraded,
    SUM(m.state='operational') AS operational, SUM(m.state='unknown') AS unknown, MAX(m.edition_revision) AS revision,
    COALESCE(SUM(CASE WHEN json_extract(m.detail_json,'$.traffic.complete')=1 THEN json_extract(m.detail_json,'$.traffic.N') END),0) AS attempts,
    COALESCE(SUM(CASE WHEN json_extract(m.detail_json,'$.traffic.complete')=1 THEN json_extract(m.detail_json,'$.traffic.counts.ok') END),0) AS completed
    FROM page_items p JOIN minute_history m ON m.component_id=p.component_id AND m.edition='revised'
    WHERE p.env_id=? AND p.page_id=? AND p.active=1 AND (p.visible_until IS NULL OR p.visible_until>?) AND m.slot>=?
    GROUP BY p.id,period ORDER BY period DESC,p.sort_order,p.public_key`,
  [granularity === 'month' ? '%Y-%m' : '%Y-%m-%d', page.env_id, page.id, now, start]);
  const visible = new Set(db.all<{ public_key: string }>(`SELECT public_key FROM page_items WHERE env_id=? AND page_id=? AND active=1
    AND (visible_until IS NULL OR visible_until>?)`, [page.env_id, page.id, now]).map(({ public_key }) => public_key));
  const published = db.all<PublicUpdateRow>(`SELECT u.*, r.key AS report_key FROM updates u JOIN reports r ON r.id=u.report_id
    WHERE u.env_id=? AND u.page_id=? AND u.public_visible=1 AND u.created_at>=? ORDER BY u.created_at DESC,u.rowid DESC LIMIT 300`,
  [page.env_id, page.id, formatUtc(start)]);
  const translated = new Map(published.filter((item) => item.action === 'translate' && item.lang === lang)
    .map((item) => [`${item.logical_event_id}:${item.source_revision}`, item]));
  return {
    windows: rows.map((row) => {
      const metrics = computePeriodMetrics({ D: row.down, G: row.degraded, H: row.operational, U: row.unknown });
      const allowed = page.numeric_public_approved === 1;
      return {
        componentKey: row.componentKey, label: lang === 'tr' ? row.label_tr : row.label_en, period: row.period,
        state: row.down > 0 ? 'down' : row.degraded > 0 ? 'degraded' : row.operational > 0 ? 'operational' : 'unknown',
        expected: metrics.E, unknown: row.unknown, corrected: row.revision > 1,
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
        key: item.report_key, revision: item.revision, correctionOf: item.source_revision, stage: item.stage,
        keys, text: copy.text, lang: copy.lang, published: item.created_at,
        begins: item.begins_at ?? undefined, ends: item.ends_at ?? undefined,
      }];
    }),
  };
}

export class MaintenanceClock {
  constructor(private readonly stores: StoreManager, private readonly audit: AuditService) {}

  run(envId: string): void {
    const environment = this.stores.getEnvironmentInfo(envId);
    if (!environment) return;
    const db = this.stores.environment(envId);
    const now = Math.floor(this.stores.config.clock() / 1000) * 1000;
    const at = formatUtc(now);
    db.transaction(() => {
      const schedules = db.all<PublicUpdateRow & { report_id: string; page_id: string; author_id: string }>(
        `SELECT u.*,r.key AS report_key FROM reports r JOIN updates u ON r.id=u.report_id
        WHERE r.env_id=? AND r.kind='maintenance' AND r.current_stage IN ('scheduled','active')
        AND u.public_visible=1 AND u.action<>'translate' AND u.logical_event_id=(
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
        db.run(`INSERT INTO updates (id,env_id,page_id,report_id,revision,logical_event_id,command_id,action,stage,keys_json,lang,text,notify,
          reason,next_at,begins_at,ends_at,author_id,created_at,public_visible,approved_scope_json)
          VALUES (?,?,?,?,?,?,?,'publish',?,?,?,?,0,'maintenance',?,?,?,?,?,1,?)`,
        [id, envId, item.page_id, item.report_id, revision, id, id, stage, item.keys_json, item.lang, item.text,
          next, item.begins_at, item.ends_at, 'system-maintenance', at, JSON.stringify(scope)]);
        db.run('UPDATE reports SET current_stage=?,updated_at=? WHERE id=?', [stage, at, item.report_id]);
        db.run('UPDATE pages SET editorial_version=editorial_version+1 WHERE id=?', [item.page_id]);
        requestProjection(this.stores, scope, 'maintenance-clock');
        this.audit.record({ scope, actor: { type: 'system', id: 'maintenance-clock' }, action: 'maintenance.transition',
          targetType: 'report', targetId: item.report_id, outcome: 'allowed', detail: { stage, revision } });
      }
    });
  }
}
