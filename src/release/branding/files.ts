import { chmodSync, closeSync, fsyncSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import type { Snapshot } from '../public.ts';
import { checkPng, logoPointer, variantPrefix } from './variant.ts';

export type Variants = { small: Uint8Array; large: Uint8Array };
export function stageLogo(directory: string, s: Snapshot, logo: Variants) {
  const small = checkPng(logo.small, 64),
    large = checkPng(logo.large, 192);
  const bytes = Buffer.concat([Buffer.alloc(4), small, large]);
  bytes.writeUInt32BE(small.length);
  const hash = logoPointer(s, bytes);
  const path = directory + '/' + variantPrefix(s.host) + hash;
  try {
    if (readFileSync(path).equals(bytes)) return hash;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
  }
  const temp = path + '.tmp';
  rmSync(temp, { force: true });
  try {
    writeFileSync(temp, bytes, { flag: 'wx', mode: 0o600, flush: true });
    chmodSync(temp, 0o640);
    renameSync(temp, path);
    const fd = openSync(directory, 'r');
    try {
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    verifyLogo(directory, s, hash);
    return hash;
  } finally {
    rmSync(temp, { force: true });
  }
}
export function verifyLogo(directory: string, s: Snapshot, hash = s.brand?.logo) {
  if (!hash) return;
  if (
    !/^[a-f0-9]{64}$/u.test(hash) ||
    logoPointer(s, readFileSync(directory + '/' + variantPrefix(s.host) + hash)) !== hash
  )
    throw new Error('Logo readback failed');
}
