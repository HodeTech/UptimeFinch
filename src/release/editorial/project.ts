import { readFileSync, statSync } from 'node:fs';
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
  primary: Language | null;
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
  const result: Edition = { ...metadata(c, row.at, row.revision), keys: c.keys, text };
  // Never guess from candidate key order. A prepared language may never have
  // been public. Only the primary of a previously visible revision qualifies.
  if (!row.head && row.seen !== null && !Object.keys(text).length && row.primary && c.text[row.primary]) {
    result.original = row.primary;
    result.text = { [row.primary]: c.text[row.primary] };
  }
  return result;
}
function includeRevision(store: Store, page: string, binding: number, row: Source, reviewed: number[]) {
  // Preserve visible history. An unseen revision still needs current authority.
  if (row.seen !== null) return true;
  const purpose = row.head ? 'visibility' : 'history';
  if (!allowedPublication(store, page, binding, row.notice, row.revision, purpose)) {
    check(!row.head, 409);
    return false;
  }
  reviewed.push(row.seq);
  return true;
}

function updateSummary(summary: Published['data']['reports'][number] | undefined, next: Edition) {
  if (!summary) return;
  const { keys, text: _private, original: _original, ...stage } = next;
  summary.keys = keys;
  summary.story = stage;
  summary.corrected = stage.change === 'correction' ? stage.at : null;
}

export function projectThreads(store: Store, page: string, s: Snapshot, dir: string) {
  const reviewed: number[] = [];
  if (!s.data) return reviewed;
  const reports = new Map(s.data.reports.map((r) => [r.id, r]));
  const ids = new Set([...reports.keys(), ...s.items.map((n) => n.report!)]);
  // Sort only identifiers. Stream each timeline in reverse primary-key
  // order instead of sorting all historical message bodies in temp storage.
  const anchors = store.db.all<{ notice: number; report: string; workflow: string }>(
    `SELECT a.notice,a.report,p.report workflow FROM json_each(?) j
     CROSS JOIN archive_report a ON a.page=? AND a.binding=? AND a.report=j.value
     CROSS JOIN editorial_report p ON p.page=a.page AND p.binding=a.binding AND p.notice=a.notice
     WHERE a.removed IS NULL AND a.compacted IS NULL`,
    [JSON.stringify([...ids]), page, s.binding!]
  );
  const rows = store.db.raw.prepare(`SELECT ? report,t.notice,t.revision,t.at,t.candidate,t.head,t.seq,v.at seen,
    json_extract(r.context,'$[2]') AS "primary" FROM editorial_event t
    CROSS JOIN editorial_revision r ON r.page=t.page AND r.binding=t.binding AND r.report=? AND r.revision=t.revision
    LEFT JOIN editorial_readback v ON v.page=t.page AND v.seq=t.seq
    WHERE t.page=? AND t.binding=? AND t.notice=? AND t.candidate IS NOT NULL
    ORDER BY t.revision DESC`);
  let report = '',
    batch: Edition[] = [];
  const threads: Record<string, string[]> = {};
  function flush() {
    if (!batch.length) return;
    const hash = saveBlock(dir, s.host, JSON.stringify({ page: s.page, binding: s.binding, report, rows: batch }));
    const parts = threads[report] ?? [];
    parts.push(hash);
    threads[report] = parts;
    batch = [];
  }
  for (const anchor of anchors)
    for (const item of rows.iterate(anchor.report, anchor.workflow, page, s.binding!, anchor.notice)) {
      const row = item as Source;
      if (!includeRevision(store, page, s.binding!, row, reviewed)) continue;
      const next = edition(row, s.languages);
      if (row.report !== report) {
        flush();
        report = row.report;
        updateSummary(reports.get(report), next);
      }
      batch.push(next);
      if (batch.length === pageSize) flush();
    }
  flush();
  if (Object.keys(threads).length) s.data.threads = threads;
  return reviewed;
}
// saveBlock compares the complete bytes before every switch. Avoid reading and
// decoding them twice when a previously verified immutable file is unchanged.
// Keep only file identity, validation context and bounds. Recovery always
// decodes every edition to rebuild the exact readback set.
type Verification = { stamp: string; scope: string; first: number; last: number; latest: number };
const verified = new Map<string, Verification>();
function verifyPart(path: string, hash: string, report: string, s: Published, scope: string,
  remember?: (report: string, revision: number) => void) {
  const file = statSync(path, { bigint: true });
  const stamp = [file.dev, file.ino, file.size, file.ctimeNs].join('/');
  const known = verified.get(path);
  if (!remember && known?.stamp === stamp && known.scope === scope && known.latest <= s.data.generated) return known;
  const rows = decodeThread(readFileSync(path, 'utf8'), hash, report, s);
  if (remember) for (const row of rows) remember(report, row.revision);
  const result = {
    stamp, scope, first: rows[0]!.revision, last: rows.at(-1)!.revision,
    latest: Math.max(...rows.map((row) => row.at)),
  };
  if (verified.size >= 2048) verified.delete(verified.keys().next().value!);
  verified.set(path, result);
  return result;
}
export function verifyThreads(dir: string, s: Snapshot, remember?: (report: string, revision: number) => void) {
  if (!s.data?.threads) return;
  const heads = new Map(s.data.reports.map((r) => [r.id, r.story]));
  for (const n of s.items) if (n.report) heads.set(n.report, n.story);
  const context = JSON.stringify([s.page, s.binding, s.languages, s.data.components.map((c) => c.key)]);
  for (const [report, hashes] of Object.entries(s.data.threads)) {
    const revision = heads.get(report)?.revision;
    const scope = JSON.stringify([context, report, revision]);
    let previous = Infinity;
    for (const [part, hash] of hashes.entries()) {
      const bounds = verifyPart(blockPath(dir, s.host, hash), hash, report, s as Published, scope, remember);
      check(bounds.first < previous && (part > 0 || bounds.first === revision), 503);
      previous = bounds.last;
    }
  }
}
