import { pngRaster, maxVariantBytes } from './logo-raster.ts';
import { createHash } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import type { Snapshot } from '../public.ts';

export function variantPrefix(host: string) {
  return '.brand-' + createHash('sha256').update(host).digest('hex') + '-';
}
export function logoPointer(s: Snapshot, bytes: Buffer) {
  return createHash('sha256')
    .update(JSON.stringify([s.host, s.page, s.binding]))
    .update(bytes)
    .digest('hex');
}
export function checkPng(bytes: Uint8Array, limit: number) {
  const image = Buffer.from(bytes);
  if (image.length > maxVariantBytes || !pngRaster(image, limit).bytes.equals(image)) throw new Error('Invalid logo');
  return image;
}
export async function readVariant(directory: string, s: Snapshot, size: 'small' | 'large'): Promise<Buffer> {
  const hash = s.brand?.logo;
  if (!hash || !/^[a-f0-9]{64}$/u.test(hash)) throw new Error('Missing logo');
  const path = directory + '/' + variantPrefix(s.host) + hash;
  const file = await stat(path);
  if (!file.isFile() || file.size > 327684) throw new Error('Unexpected logo size');
  const bytes = await readFile(path);
  if (logoPointer(s, bytes) !== hash) throw new Error('Wrong logo');
  const offset = 4 + bytes.readUInt32BE(0);
  return size === 'small' ? checkPng(bytes.subarray(4, offset), 64) : checkPng(bytes.subarray(offset), 192);
}
