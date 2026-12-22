import { createHash } from 'node:crypto';
import type { Snapshot } from '../public.ts';
import type { PublicReport } from './types.ts';
export const chunk = 32;
export const blockLimit = 1024 * 1024;
export const digest = (value: string) => createHash('sha256').update(value).digest('hex');
export const prefix = (host: string) => '.history-' + digest(host) + '-';
export function blockPath(directory: string, host: string, hash: string) {
  if (!/^[a-f0-9]{64}$/u.test(hash)) throw Error('Bad archive pointer');
  return directory + '/' + prefix(host) + hash;
}
export function pointers(s: Snapshot) {
  const refs = s.data?.blocks ?? [];
  if (
    !Array.isArray(refs) ||
    refs.length > 16 ||
    (refs.length && s.data?.reports.length) ||
    new Set(refs).size !== refs.length
  )
    throw Error('Bad archive directory');
  return refs;
}
export function decodeBlock(text: string, hash: string, s: Snapshot) {
  if (digest(text) !== hash || Buffer.byteLength(text) > blockLimit) throw Error('Invalid archive block');
  const body = JSON.parse(text);
  if (
    !body ||
    body.page !== s.page ||
    body.binding !== s.binding ||
    !Array.isArray(body.reports) ||
    !body.reports.length ||
    body.reports.length > chunk
  )
    throw Error('Invalid archive scope');
  return body.reports as PublicReport[];
}
export function hydrate(s: Snapshot, chunks: PublicReport[][]) {
  if (!s.data || !chunks.length) return s;
  const { blocks: _refs, ...data } = s.data;
  return { ...s, data: { ...data, reports: chunks.flat() } };
}
