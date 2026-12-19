import fs from 'node:fs';
import { ensureDirectory, safeDataPath } from '../db/stores.ts';
import { atomicFile } from '../lib/atomic-file.ts';

export function syntheticAddress(value: string): string {
  const split = value.trim().split('@');
  const [local, domain] = split;
  if (split.length !== 2 || !local || !domain || local.length > 64 || value.length > 254 ||
      !/^[A-Za-z0-9_+][A-Za-z0-9_.+-]*$/u.test(local) ||
      !/^[A-Za-z0-9]+(?:[.-][A-Za-z0-9]+)*\.(?:test|example)$/iu.test(domain)) {
    throw new RangeError('use a synthetic email address such as visitor@example.test');
  }
  return `${local}@${domain.toLowerCase()}`;
}

export interface SinkMessage {
  id: string;
  kind: 'verification' | 'notice';
  to: string;
  subject: string;
  text: string;
  verificationUrl?: string;
  preferencesUrl?: string;
  unsubscribeUrl?: string;
  pageUrl?: string;
}

export class LocalMailSink {
  constructor(private readonly directory: string) {}

  put(message: SinkMessage): string {
    syntheticAddress(message.to);
    ensureDirectory(this.directory);
    const destination = safeDataPath(this.directory, `${message.id}.json`);
    const payload = JSON.stringify(message);
    if (fs.existsSync(destination)) {
      if (fs.readFileSync(destination, 'utf8') !== payload) throw new Error('sink message identity conflicts');
    } else {
      atomicFile(destination, payload);
    }
    return `local-${message.id}`;
  }

  remove(id: string): void {
    fs.rmSync(safeDataPath(this.directory, `${id}.json`), { force: true });
  }

  receipt(id: string): string | undefined {
    try {
      const file = safeDataPath(this.directory, `${id}.json`);
      if (fs.statSync(file).size > 16_384) return undefined;
      const copy = JSON.parse(fs.readFileSync(file, 'utf8')) as SinkMessage;
      return copy.id === id && copy.kind === 'notice' ? `local-${id}` : undefined;
    } catch { return undefined; }
  }

  minimize(id: string): void {
    const file = safeDataPath(this.directory, `${id}.json`);
    try {
      const stat = fs.statSync(file);
      if (!stat.isFile() || stat.size > 16_384) throw new Error('notice copy is invalid');
      const copy = JSON.parse(fs.readFileSync(file, 'utf8')) as { id?: string; kind?: string; minimized?: boolean };
      if (copy.id !== id || copy.kind !== 'notice') throw new Error('notice copy identity changed');
      if (copy.minimized === true && Object.keys(copy).length === 3) return;
      atomicFile(file, JSON.stringify({ id, kind: 'notice', minimized: true }));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }
}
