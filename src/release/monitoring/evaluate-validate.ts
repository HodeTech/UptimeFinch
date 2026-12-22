import type { DatabaseSync } from 'node:sqlite';
import {
  computeEffectiveRaw,
  observedCutoff,
  revisedCutoff,
  selectSlotEvidence,
  validateGraph,
  type ComponentRuntime,
  type GraphNode,
  type SlotEvent,
} from '../../domain/m1/index.ts';
import { MINUTE_MS } from '../../domain/time.ts';
import { check } from '../core.ts';
import { includePage } from './metrics.ts';
import type { LiveItem } from './history.ts';

// Offline checkpoints have the complete graph and receipts for retained minutes.
// Compare both decisions to those inputs, except an explicitly pending revision.
export function validateEvaluation(db: DatabaseSync) {
  for (const sql of [
    `SELECT 1 FROM m1_slot s JOIN m1_cursor c USING(page,binding) WHERE s.slot>=c.nextSlot OR c.watermark IS NULL`,
    `SELECT 1 FROM m1_dirty d JOIN m1_cursor c USING(page,binding)
       WHERE d.slot<c.nextSlot AND NOT EXISTS(SELECT 1 FROM m1_slot s
         WHERE s.page=d.page AND s.binding=d.binding AND s.slot=d.slot)`,
    `SELECT 1 FROM m1_day a LEFT JOIN m1_day b ON a.page=b.page AND a.binding=b.binding
       AND a.key=b.key AND a.day=b.day AND a.method=b.method AND a.edition<>b.edition
       WHERE a.D+a.G+a.H+a.U IS NOT b.D+b.G+b.H+b.U OR a.probes IS NOT b.probes`,
    `SELECT 1 FROM m1_minute m LEFT JOIN m1_day d ON m.page=d.page AND m.binding=d.binding AND m.key=d.key
       AND d.day=m.slot-m.slot%86400000 AND d.edition=m.edition AND d.method=m.method WHERE d.day IS NULL`,
    `SELECT 1 FROM m1_day d JOIN m1_cursor c USING(page,binding) WHERE d.day>=c.nextSlot`,
    `WITH counted AS (SELECT page,binding,key,edition,slot-slot%86400000 day,
        sum(json_extract(raw,'$.state')='down') D,sum(json_extract(raw,'$.state')='degraded') G,
        sum(json_extract(raw,'$.state')='operational') H,sum(json_extract(raw,'$.state')='unknown') U,
        sum(coalesce(json_extract(raw,'$.traffic.counts.ok'),0)) ok,sum(coalesce(json_extract(raw,'$.traffic.N'),0)) attempts,
        sum(coalesce(json_extract(raw,'$.traffic.complete'),0)) complete,
        sum(json_type(raw,'$.regions') IS NOT NULL) probes,
        sum(json_extract(raw,'$.validVotes')) votes
        FROM m1_minute GROUP BY page,binding,key,edition,day)
      SELECT 1 FROM m1_day d JOIN m1_cursor r USING(page,binding) LEFT JOIN counted a USING(page,binding,key,edition,day)
      WHERE d.day>coalesce(r.compacted,-1) AND (a.ok IS NOT d.ok OR a.attempts IS NOT d.attempts OR a.complete IS NOT d.complete OR a.probes IS NOT d.probes OR a.votes IS NOT d.votes OR a.D IS NOT d.D OR a.G IS NOT d.G OR a.H IS NOT d.H OR a.U IS NOT d.U)`,
  ])
    check(!db.prepare(sql).get(), 503);
  const slotEvents = db.prepare('SELECT body,received FROM observation WHERE page=? AND binding=? AND slot=?');
  const rawRows = db.prepare('SELECT key,edition,raw FROM m1_minute WHERE page=? AND binding=? AND slot=?');
  const source = db.prepare(`SELECT revision,map,release,source,dependsOn FROM source_registration
    WHERE page=? AND binding=? AND key=? AND starts<=? AND (ends IS NULL OR ends>?)`);
  for (const saved of db
    .prepare(`SELECT s.*,d.slot dirty FROM m1_slot s LEFT JOIN m1_dirty d USING(page,binding,slot)`)
    .iterate()) {
    const slot = Number(saved.slot);
    const scope = [String(saved.page), Number(saved.binding), slot];
    const graph = validateGraph(JSON.parse(String(saved.graph)) as GraphNode[]);
    for (const node of graph.nodes.values()) {
      check(node.kind === 'measured', 503);
      if (node.source.type === 'none') continue;
      const row = source.get(String(saved.page), Number(saved.binding), node.key, slot, slot);
      check(row, 503);
      const stored = JSON.parse(String(row.source));
      check(
        node.registrationRevision === JSON.stringify([row.revision, row.map, row.release, stored.targetRevision]) &&
          node.source.type === stored.kind &&
          node.source.series === stored.series &&
          (node.source.type !== 'traffic' || node.source.region === stored.region) &&
          JSON.stringify(node.dependsOn) === row.dependsOn,
        503
      );
    }
    const events = slotEvents
      .all(...scope)
      .map((row) => ({ ...JSON.parse(String(row.body)), receivedAt: row.received })) as SlotEvent[];
    const rows = rawRows.all(...scope);
    for (const edition of ['observed', 'revised']) {
      const cutoff = edition === 'observed' ? observedCutoff(slot) : revisedCutoff(slot);
      const { inputs, metadata } = selectSlotEvidence(graph, events, slot, cutoff);
      const expected = computeEffectiveRaw(graph, inputs, metadata);
      for (const node of graph.nodes.values())
        if (node.kind === 'measured' && node.source.type === 'none') expected.delete(node.key);
      const minutes = includePage(expected);
      const recorded = rows.filter((row) => row.edition === edition);
      check(minutes.size > 0 && recorded.length === minutes.size, 503);
      for (const row of recorded) {
        const raw = minutes.get(String(row.key));
        check(raw && ((edition === 'revised' && saved.dirty !== null) || JSON.stringify(raw) === row.raw), 503);
      }
    }
  }
  for (const row of db.prepare('SELECT runtime,display,watermark,generation FROM m1_cursor').iterate()) {
    const runtime = new Map(JSON.parse(String(row.runtime)) as [string, ComponentRuntime][]);
    const display = JSON.parse(String(row.display)) as LiveItem[];
    check(
      (row.watermark === null) === (row.generation === 0) && new Set(display.map((x) => x.key)).size === display.length,
      503
    );
    for (const item of display) {
      const state = runtime.get(item.key);
      check(
        state &&
          state.lastSlotStart === Number(row.watermark) - MINUTE_MS &&
          state.lastEvidenceAt === item.evidenceAt &&
          state.display.display === item.state &&
          state.display.recoveryChecks === item.recoveryChecks &&
          Number.isInteger(item.cleanStreak) &&
          item.cleanStreak >= 0 &&
          item.cleanStreak <= 3,
        503
      );
    }
  }
}
