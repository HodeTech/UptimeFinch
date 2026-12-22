import {
  chmodSync,
  closeSync,
  existsSync,
  fsyncSync,
  openSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { variantPrefix } from '../branding/variant.ts';
import type { Snapshot } from '../public.ts';
import { blockLimit, blockPath, chunk, decodeBlock, digest, hydrate, pointers, prefix } from './blocks.ts';

function syncDirectory(dir: string) {
  const fd = openSync(dir, 'r');
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}
export function prune(dir: string, host: string, keep: string[], logo?: string) {
  const retained = new Set(keep);
  const start = prefix(host),
    art = variantPrefix(host);
  for (const name of readdirSync(dir))
    if (
      (name.startsWith(start) && !retained.has(name.slice(start.length))) ||
      (name.startsWith(art) && name.slice(art.length) !== logo)
    )
      rmSync(dir + '/' + name, { force: true });
}
export function invalidate(dir: string, host: string) {
  if (!/^[a-z0-9.-]+$/u.test(host)) throw new Error('Bad projection host');
  rmSync(dir + '/' + host + '.json', { force: true });
  rmSync(dir + '/' + host + '.json.tmp', { force: true });
  prune(dir, host, []);
  syncDirectory(dir);
}
export function saveBlock(dir: string, host: string, value: string) {
  if (Buffer.byteLength(value) > blockLimit) throw new Error('Oversize history block');
  const hash = digest(value),
    path = blockPath(dir, host, hash);
  if (!existsSync(path) || readFileSync(path, 'utf8') !== value) {
    const temp = path + '.tmp';
    rmSync(temp, { force: true });
    writeFileSync(temp, value, { flag: 'wx', mode: 0o600, flush: true });
    chmodSync(temp, 0o640);
    renameSync(temp, path);
    if (readFileSync(path, 'utf8') !== value) throw new Error('Bad block readback');
  }
  return hash;
}
export function detach(dir: string, s: Snapshot) {
  if (s.data?.threads) syncDirectory(dir);
  if (!s.data || s.data.reports.length <= chunk) return s;
  const blocks: string[] = [];
  for (let i = 0; i < s.data.reports.length; i += chunk) {
    const value = JSON.stringify({ page: s.page, binding: s.binding, reports: s.data.reports.slice(i, i + chunk) });
    blocks.push(saveBlock(dir, s.host, value));
  }
  syncDirectory(dir);
  return { ...s, data: { ...s.data, blocks, reports: [] } };
}
export function materialize(dir: string, s: Snapshot) {
  return hydrate(
    s,
    pointers(s).map((hash) => decodeBlock(readFileSync(blockPath(dir, s.host, hash), 'utf8'), hash, s))
  );
}
