import { readFileSync } from 'node:fs';
import { blockPath } from '../reader-data/blocks.ts';
import type { Published } from '../reader-data/types.ts';
import { allowedPublication } from './engine.ts';
import { check, type Store } from '../core.ts';
import type { Language, Snapshot } from '../public.ts';
import type { Candidate } from './types.ts';
import type { Stage, Edition } from './display.ts';
import { pageSize, decodeThread } from './timeline.ts';
import { saveBlock } from '../reader-data/blocks-writer.ts';

type Source = {
  notice: number;
  head: number;
  seq: number;
  seen: number | null;
  candidate: string;
  at: number;
  revision: number;
  report: string;
};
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
  const reviewed: number[] = [];
  if (!s.data) return reviewed;
  const reports = new Map(s.data.reports.map((r) => [r.id, r]));
  const ids = new Set([...reports.keys(), ...s.items.map((n) => n.report!)]);
  const rows = store.db.raw
    .prepare(`SELECT a.report,t.notice,t.revision,t.at,t.candidate,t.head,t.seq,v.at seen FROM json_each(?) j
 CROSS JOIN archive_report a ON a.page=? AND a.binding=? AND a.report=j.value
 CROSS JOIN editorial_event t ON t.page=a.page AND t.binding=a.binding AND t.notice=a.notice
 LEFT JOIN editorial_readback v ON v.page=t.page AND v.seq=t.seq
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
    if (row.seen === null) {
      // Preserve history that was already visible. A superseded version
      // whose authority lapsed before its first switch stays private.
      if (!allowedPublication(store, page, s.binding!, row.notice, row.revision, !row.head)) {
        check(!row.head, 409);
        continue;
      }
      reviewed.push(row.seq);
    }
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
  return reviewed;
}
export function verifyThreads(dir: string, s: Snapshot) {
  if (!s.data?.threads) return;
  const heads = new Map(s.data.reports.map((r) => [r.id, r.story]));
  for (const n of s.items) if (n.report) heads.set(n.report, n.story);
  for (const [report, hashes] of Object.entries(s.data.threads)) {
    let previous = Infinity;
    for (const [part, hash] of hashes.entries()) {
      const raw = readFileSync(blockPath(dir, s.host, hash), 'utf8');
      const rows = decodeThread(raw, hash, report, s as Published);
      check(rows[0]!.revision < previous && (part > 0 || rows[0]!.revision === heads.get(report)?.revision), 503);
      previous = rows.at(-1)!.revision;
    }
  }
}
