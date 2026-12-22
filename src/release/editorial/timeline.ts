import { readFile, stat } from 'node:fs/promises';
import { blockPath, blockLimit, digest } from '../reader-data/blocks.ts';
import type { Published } from '../reader-data/types.ts';
import { timelineLabel, validStage, type Edition } from './display.ts';
export const pageSize = 12;
export function validateThreads(s: Published) {
  const records = s.data.threads;
  if (records === undefined) return true;
  const anchors = new Set([
    ...s.items.filter((n) => n.story).map((n) => n.report),
    ...s.data.reports.filter((r) => r.story).map((r) => r.id),
  ]);
  return (
    !!records &&
    typeof records === 'object' &&
    !Array.isArray(records) &&
    Object.entries(records).every(
      ([id, hashes]) =>
        anchors.has(id) &&
        Array.isArray(hashes) &&
        hashes.length &&
        new Set(hashes).size === hashes.length &&
        hashes.every((h) => typeof h === 'string' && /^[a-f0-9]{64}$/u.test(h))
    )
  );
}
export function decodeThread(raw: string, hash: string, report: string, s: Published): Edition[] {
  if (Buffer.byteLength(raw) > blockLimit || digest(raw) !== hash) throw new Error('Bad timeline block');
  const block = JSON.parse(raw);
  if (!block || typeof block !== 'object' || Array.isArray(block)) throw new Error('Invalid timeline block');
  const keys = new Set(s.data.components.map((x) => x.key));
  const validCopy = (v: Edition) => {
    if (!v.text || typeof v.text !== 'object' || Array.isArray(v.text)) return false;
    const entries = Object.entries(v.text);
    if (!entries.length || !entries.every(([, t]) => typeof t === 'string' && t.length <= 1500 && t.trim()))
      return false;
    const enabled: readonly string[] = s.languages;
    if (v.original === undefined) return entries.every(([l]) => enabled.includes(l));
    const head = s.data.reports.find((r) => r.id === report)?.story ?? s.items.find((n) => n.report === report)?.story;
    return (
      head &&
      v.revision < head.revision &&
      entries.length === 1 &&
      entries[0]![0] === v.original &&
      Object.hasOwn(timelineLabel, v.original) &&
      !s.languages.includes(v.original)
    );
  };
  if (
    block.report !== report ||
    block.page !== s.page ||
    block.binding !== s.binding ||
    !Array.isArray(block.rows) ||
    !block.rows.length ||
    block.rows.length > pageSize ||
    !block.rows.every(
      (v: Edition, i: number) =>
        validStage(v) &&
        v.at <= s.data.generated &&
        (!i || block.rows[i - 1].revision > v.revision) &&
        Array.isArray(v.keys) &&
        v.keys.length &&
        v.keys.every((k) => keys.has(k)) &&
        validCopy(v)
    )
  )
    throw new Error('Bad timeline content');
  return block.rows;
}
export async function readThread(directory: string, s: Published, report: string, part: number) {
  const hash = s.data.threads?.[report]?.[part];
  if (!hash) return;
  const path = blockPath(directory, s.host, hash);
  const meta = await stat(path);
  if (!meta.isFile() || meta.size > blockLimit) throw new Error('Oversize timeline block');
  const rows = decodeThread(await readFile(path, 'utf8'), hash, report, s);
  const head = s.data.reports.find((r) => r.id === report)?.story ?? s.items.find((n) => n.report === report)?.story;
  if (!head || (part === 0 ? rows[0]!.revision !== head.revision : rows[0]!.revision >= head.revision))
    throw new Error('Mismatched timeline revision');
  return rows;
}
