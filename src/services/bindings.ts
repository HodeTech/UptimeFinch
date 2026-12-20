import fs from 'node:fs';
import { safeDataPath, ensureDirectory } from '../db/stores.ts';
import { isContractId } from '../domain/contracts.ts';
import { canonicalizeHostname } from '../domain/domains.ts';
import { parseUtc } from '../domain/time.ts';
import { atomicFile, fsyncDirectory } from '../lib/atomic-file.ts';
import { sha256Hex } from '../lib/crypto.ts';
import { localFallback, type Binding } from './registry.ts';

export function hostnameFile(input: string): string {
  const hostname = canonicalizeHostname(input);
  return `${hostname.length <= 250 ? hostname : sha256Hex(hostname)}.json`;
}

export function bindingIdentity(binding: Binding): string {
  const identity = [binding.hostname, binding.envId, binding.pageId, binding.id, binding.generation];
  if (binding.trial) identity.push(binding.trial);
  return sha256Hex(JSON.stringify(identity));
}

/** The reader's only routing data. Each record contains public identifiers and fallback information. */
export class PublishedBindings {
  constructor(private readonly directory: string, private readonly clock: () => number) {}

  private file(hostname: string) {
    return safeDataPath(this.directory, hostnameFile(hostname));
  }

  publish(binding: Binding, expires?: string): void {
    if (!isContractId(binding.envId) || !isContractId(binding.pageId) || !isContractId(binding.id) ||
        !isContractId(binding.publicKey) || !Number.isSafeInteger(binding.generation) || binding.generation < 1 ||
        (binding.trial !== undefined && !isContractId(binding.trial))) {
      throw new Error('invalid public binding');
    }
    if (binding.hostname !== canonicalizeHostname(binding.hostname) || this.environmentClosed(binding.envId) ||
        !this.owns(binding.hostname, binding)) throw new Error('unowned public binding');
    const existing = this.read(binding.hostname);
    if (existing && (existing.pageId !== binding.pageId || existing.publicKey !== binding.publicKey ||
        existing.fallbackUrl !== localFallback(binding.fallbackUrl))) throw new Error('public audience changed');
    if (expires !== undefined) parseUtc(expires);
    ensureDirectory(this.directory);
    const file = this.file(binding.hostname);
    const bytes = JSON.stringify({
      id: binding.id, envId: binding.envId, pageId: binding.pageId, hostname: binding.hostname,
      generation: binding.generation, publicKey: binding.publicKey, fallbackUrl: localFallback(binding.fallbackUrl), expires, trial: binding.trial,
    });
    if (fs.existsSync(file) && fs.statSync(file).isFile() && fs.statSync(file).size === Buffer.byteLength(bytes) &&
        fs.readFileSync(file, 'utf8') === bytes) return;
    atomicFile(file, bytes);
  }

  withdraw(hostname: string): void {
    fs.rmSync(this.file(hostname), { force: true });
    if (fs.existsSync(this.directory)) fsyncDirectory(this.directory);
  }

  find(hostname: string): Binding | undefined {
    const record = this.read(hostname);
    if (record?.expiresAt && parseUtc(record.expiresAt) <= this.clock()) return undefined;
    try {
      if (record && this.environmentClosed(record.envId)) return undefined;
    } catch { return undefined; }
    return record;
  }

  owns(hostname: string, binding: { envId: string; id: string; generation: number }): boolean {
    const existing = this.read(hostname);
    return existing ? existing.envId === binding.envId && existing.id === binding.id && existing.generation === binding.generation
      : !this.hasArtifact(hostname);
  }

  hasArtifact(hostname: string): boolean {
    return fs.statSync(this.file(hostname), { throwIfNoEntry: false }) !== undefined;
  }

  private environmentFence(envId: string) {
    return safeDataPath(this.directory, `retired-${envId}`);
  }

  environmentClosed(envId: string): boolean {
    return fs.statSync(this.environmentFence(envId), { throwIfNoEntry: false }) !== undefined;
  }

  closeEnvironment(envId: string): void {
    ensureDirectory(this.directory);
    const file = this.environmentFence(envId);
    if (!fs.statSync(file, { throwIfNoEntry: false })?.isFile()) atomicFile(file, 'retired\n');
  }

  trialFor(hostname: string): string | undefined {
    return this.read(hostname)?.trial;
  }

  private read(hostname: string): Binding | undefined {
    try {
      const file = this.file(hostname);
      if (fs.statSync(file).size > 2_048) return undefined;
      const record = JSON.parse(fs.readFileSync(file, 'utf8')) as Binding & { expires?: string };
      if (record.hostname !== hostname || !isContractId(record.envId) || !isContractId(record.pageId) ||
          !isContractId(record.id) || !isContractId(record.publicKey) || !Number.isSafeInteger(record.generation) ||
          record.generation < 1 || (record.trial !== undefined && !isContractId(record.trial)) ||
          (record.expires !== undefined && !Number.isFinite(parseUtc(record.expires)))) return undefined;
      return { ...record, fallbackUrl: localFallback(record.fallbackUrl), expiresAt: record.expires };
    } catch {
      return undefined;
    }
  }
}
