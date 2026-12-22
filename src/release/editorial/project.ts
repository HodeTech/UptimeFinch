import type { Store } from '../core.ts';
import type { Language, Snapshot } from '../public.ts';
import type { Candidate } from './types.ts';
import type { Stage, Edition } from './display.ts';
import { pageSize } from './timeline.ts';
import { saveBlock } from '../reader-data/blocks-writer.ts';

type Source = { candidate: string; at: number; revision: number; report: string };
export function metadata(c: Candidate, at: number, revision: number): Stage {
  const { stage, reason, change, next, impact, until } = c;
  return {
    stage,
    reason,
    change,
    at,
    revision,
    next,
    ...(impact ? { impact, until } : {}),
    ...(c.interval ? { begins: c.interval.begins, ends: c.interval.ends } : {}),
  };
}
function edition(row: Source, languages: Language[]): Edition {
  const c = JSON.parse(row.candidate) as Candidate;
  const text = Object.fromEntries(languages.flatMap((l) => (c.text[l] ? [[l, c.text[l]]] : [])));
  return { ...metadata(c, row.at, row.revision), keys: c.keys, text };
}
export function projectThreads(store: Store, page: string, s: Snapshot, dir: string) {
  if (!s.data) return;
  const reports = new Map(s.data.reports.map((r) => [r.id, r]));
  const ids = new Set([...reports.keys(), ...s.items.map((n) => n.report!)]);
  const rows = store.db.raw.prepare(`SELECT a.report,t.revision,t.at,t.candidate FROM json_each(?) j
 CROSS JOIN archive_report a ON a.page=? AND a.binding=? AND a.report=j.value
 CROSS JOIN editorial_event t ON t.page=a.page AND t.binding=a.binding AND t.notice=a.notice
 WHERE a.removed IS NULL AND a.compacted IS NULL AND t.candidate IS NOT NULL
 ORDER BY a.report,t.revision DESC`);
  let report = '',
    batch: Edition[] = [];
  const threads: Record<string, string[]> = {};
  function flush() {
    if (!batch.length) return;
    const hash = saveBlock(dir, s.host, JSON.stringify({ page: s.page, binding: s.binding, report, rows: batch }));
    (threads[report] ??= []).push(hash);
    batch = [];
  }
  for (const item of rows.iterate(JSON.stringify([...ids]), page, s.binding!)) {
    const row = item as Source;
    const next = edition(row, s.languages);
    if (row.report !== report) {
      flush();
      report = row.report;
      const summary = reports.get(report);
      if (summary) {
        const { keys, text: _private, ...stage } = next;
        summary.keys = keys;
        summary.story = stage;
        summary.corrected = stage.change === 'correction' ? stage.at : null;
      }
    }
    batch.push(next);
    if (batch.length === pageSize) flush();
  }
  flush();
  if (Object.keys(threads).length) s.data.threads = threads;
}
